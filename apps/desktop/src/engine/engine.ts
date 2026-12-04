import {
  CreditQueue,
  EventBus,
  HTF_TIMEFRAMES,
  InMemoryCandleStore,
  MarketDataHub,
  SILVER_POLL_INTERVAL_MS,
  ServerClock,
  SwitchableCreditUsageStore,
  SwitchableDiagnosticEventsStore,
  htfTimeframeMinutes,
  htfTimeframeMs,
  isValidContractSpec,
  migrateCandleStore,
  parseMarketSnapshotQuality,
  timeframeToMs,
  type AlertBusPayload,
  type Candle,
  type CandleStore,
  type ContractSpec,
  type DiagnosticEventKind,
  type DiagnosticEventPayload,
  type HtfTimeframe,
  type IMarketDataProvider,
  type IndicatorDef,
} from "@goldpulse/core";
import type {
  AlertEvent,
  AlertEventStage,
  AlertRule,
  AlertState as AlertStateType,
  DataGate,
  IndicatorSnapshot,
  IndicatorValuesProvider,
} from "@goldpulse/alerts";
import {
  AlertEngine,
  NotificationDispatcher,
  RuleStore,
  SwitchableAlertLog,
  TelegramChannel,
  defaultPreStaleMs,
} from "@goldpulse/alerts";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { createIndicatorEngine, getDef } from "@goldpulse/indicators";
import type { IndicatorEngine } from "@goldpulse/indicators";
// Import truc tiep tu file module (KHONG dung barrel "@goldpulse/providers"):
// barrel export ca replay.ts — module chi chay Node vi import "node:fs" —
// lam hong build browser (Vite). Chi 2 provider nay duoc dung o desktop.
import { BinanceProvider } from "@goldpulse/providers/src/binance.js";
import { TwelveDataProvider } from "@goldpulse/providers/src/twelvedata.js";
import { MemoryReplayProvider } from "@goldpulse/providers/src/memory-replay.js";
import { HttpError, createThrottledFetch } from "@goldpulse/providers/src/base.js";
import {
  createApiKeyStore,
  createTelegramCredentialStore,
} from "@goldpulse/providers/src/credentials.js";
import { getCredentialStore, isTauriRuntime } from "../credentials/tauriCredentialStore.js";
import { useAppStore, readPersistedSourceMode, type SourceMode } from "../store.js";
import { formatDemoDateLabel, loadDemoCandles } from "./demo-data.js";
import { openDesktopStorage, type DesktopStorage } from "./sqlite-store.js";
import type { DecisionPanelView } from "./decision-panel-view.js";
import { createFxMacroNewsPause, ExecutionService } from "./execution-service.js";
import { bindExecutionService, useExecutionStore } from "./executionStore.js";
import { loadLicenseState, loadSessionState } from "../licensing/licenseStore.js";
import { createTauriFetch } from "../settings/tauriHttp.js";

/**
 * Engine GD3 muc 2 — noi store <-> Hub/provider, singleton.
 * Demo: MemoryReplayProvider + fixture (4 tick/nen M1, ohlcTicks — xem
 * DEMO_SPEED_MS_PER_TICK), Hub KHONG preload lich su (replay tu dung
 * nen), toc do ~48 ms/nen.
 * Live: Binance cho coin; vang/bac (XAUUSD/XAGUSD) qua Twelve Data KHI
 * CO KEY — key nhap o man Cai dat GD5, luu Windows Credential Manager
 * (NFR-08). Live PRELOAD 5000 nen M1 khi start symbol (FR-02, HOTFIX
 * #2 bo sung, ADR-0032) — truoc day engine tao Hub voi
 * preloadHistory: false nen chart live chi co nen dang chay. Chua co
 * key thi vang live bao thieu key (den do + note), KHONG tu dung du
 * lieu khac ma khong ghi ro.
 *
 * GD4 (nhom D): noi AlertEngine + NotificationDispatcher cua
 * packages/alerts vao engine — xem ADR-0015.
 * GD5 (nhom D): Telegram + Twelve Data lay key tu CredentialStore
 * (ADR-0020); goi refreshCredentialStatus() sau khi luu/xoa key o
 * man Cai dat de engine mo/dong nguon vang live.
 */

export const MISSING_TWELVE_DATA_KEY_NOTE =
  "Chưa có key Twelve Data — vàng chưa lấy được dữ liệu live";
export const DEMO_NOTE = "Dữ liệu mẫu (demo) — không phải giá thật";
/**
 * V11-3b (D-41): ghi chu tam dung canh bao cho ma demo — song ngu (moi
 * theo spec §5 muc 11; cac note cu nhu DEMO_NOTE van chi co tieng Viet).
 */
export const ALERT_PAUSED_NOTE_VI = "Cảnh báo tạm dừng (dữ liệu demo)";
export const ALERT_PAUSED_NOTE_EN = "Alerts paused (demo data)";
/** HOTFIX #2 bo sung (ADR-0032): preload lich su live that bai — chart chi co nen live tu luc mo app. */
export const HISTORY_LOAD_FAILED_NOTE =
  "Chưa tải được lịch sử — chart chỉ có nến live từ lúc mở app; kiểm tra mạng/key rồi mở lại mã này";

const GOLD_SYMBOLS = new Set(["XAUUSD", "XAGUSD"]);
/**
 * Toc do demo: 12 ms/tick (tich hop GD4). Demo phat 4 tick/nen M1
 * (ohlcTicks, xem MemoryReplayProvider) nen ~48 ms/nen — gan bang 50 ms/nen
 * truoc day; phat het fixture 1440 nen het ~69s (test GD3 cho 72s).
 */
const DEMO_SPEED_MS_PER_TICK = 12;

/**
 * Cooldown sau loi poll bac tam thoi (V11-3 §1.4): 429 / loi mang /
 * tick khong hop le → thu lai sau 30s, khong spam moi giay.
 */
const SILVER_POLL_COOLDOWN_MS = 30_000;
/** So nen dong gan nhat dung de tinh ti le volume = 0 (R5 §2.3: >= 20% -> khong kha dung). */
const PANEL_VOLUME_WINDOW = 100;
/** Nguong ti le nen volume = 0 de nhom Volume "Khong kha dung" (R5 §2.3). */
const PANEL_VOLUME_ZERO_SHARE = 0.2;

/**
 * Snapshot gia tri phuc vu danh gia rule (GD4, nhom D).
 * `values` dung dia chi "<defId>.<output>", vd. "ema-cloud.fast",
 * "rsi.value", "atr.value". `atr14` la ATR(14) hien tai.
 */
export interface AlertIndicatorSnapshot {
  symbol: string;
  timeframe: string;
  price: number;
  prevPrice: number | null;
  barTs: number;
  atr14: number | null;
  values: Record<string, number | null>;
}

export interface EngineHandle {
  hub: MarketDataHub;
  bus: EventBus;
  clock: ServerClock;
  startSymbol(symbol: string): Promise<void>;
  stopSymbol(symbol: string): void;
  candles(symbol: string, timeframeMinutes: number): Candle[];
  /**
   * Gio hien tai de tinh dem nguoc: live = clock.now(), demo = gio mo phong
   * cua replay. Co symbol thi tra theo nguon cua ma do (V11-3b: o vang demo
   * trong mode ready van dung gio mo phong, o coin live dung clock).
   */
  nowMs(symbol?: string): number;
  /**
   * Demo da phat het fixture chua. Co symbol thi chi xet ma do (V11-3b:
   * o vang demo trong mode ready); khong co thi xet moi ma demo dang chay.
   */
  demoFinished(symbol?: string): boolean;
  /** Phat lai demo tu dau (V11-3b: chi phat lai ma demo; co symbol thi chi ma do). */
  replayDemo(symbol?: string): void;
  /** Nhan demo co ngay fixture (V11-3b, spec §2.2): "DEMO — du lieu mau ngay 27/11/2026, ...". */
  demoDateLabel(): string;
  setSourceMode(mode: SourceMode): Promise<void>;
  /** Kiem tra lai key Twelve Data trong CredentialStore (GD5, nhom D):
   * goi sau khi luu/xoa key o man Cai dat — mo/dong nguon vang live. */
  refreshCredentialStatus(): Promise<void>;
  /**
   * Luu spec hop dong (V11-1b §7.3): validate truoc, ghi store ben
   * + dua vao Hub (bo nho). Spec khong hop le thi throw, khong ghi.
   */
  saveContractSpec(spec: ContractSpec): void;
  onCandlesChanged(cb: () => void): () => void; // goi khi candle:update/close/patched
  /** Snapshot chi bao hien tai cho 1 ma/khung (gia + ATR(14) + cac output). */
  indicatorSnapshot(symbol: string, timeframeMinutes: number): AlertIndicatorSnapshot | null;
  /** Trang thai may canh bao cua 1 rule (undefined neu chua co rule). */
  alertStateOf(ruleId: string): AlertStateType | undefined;
  /** View-model Decision Panel cho 1 ma (V11-3 §4.2) — luon tra view (co the rong), khong null. */
  buildDecisionPanelView(symbol: string): DecisionPanelView;
  /**
   * Ghi 1 su kien chan doan vao diagnostic_events (hotfix WS, ADR-0050
   * §5.2) — ChartCell log "chart-refill"/"chart-cleared". Khong throw.
   */
  logDiagnostic(kind: DiagnosticEventKind, detail: Record<string, unknown>): void;
  /** Kho luu tru dang dung: ben (SQLite) hay tam (bo nho) + ghi chu. */
  storageInfo(): { durable: boolean; note: string };
  /** Service lenh Paper GD8 (null truoc khi storage mo xong). */
  executionService: ExecutionService | null;
  dispose(): void;
}

// ---- Canh bao GD4 (nhom D): noi AlertEngine + Dispatcher ----

/** Nhan giai doan bus thanh nhan hien thi ngan cho popup/toast. */
function alertStageLabel(stage: AlertEventStage): string {
  if (stage === "PRE") return "Sớm";
  if (stage === "CONFIRM") return "Xác nhận";
  return "Hủy";
}

/**
 * Text popup ngan cho 1 event (1 dong, kem disclaimer bat buoc).
 * Dung chung cho sender popup cua Dispatcher va test wiring.
 *
 * V11-4a §2 (D-51/D-52): 2 nhanh theo event.kind (thieu kind thi mac
 * dinh "condition"):
 * - condition: "Cảnh báo điều kiện (Sớm): {tên rule} — {mã} ({khung}) @ {giá}"
 *   + PRE them " — còn {n} giây". Khong MUA/BAN.
 * - decision (chi format, chua co producer): "Thiết lập MUA/BÁN đạt chuẩn
 *   ({giai đoạn}): {tên rule} — ...".
 */
export function formatAlertPopup(event: AlertEvent, rule: AlertRule): string {
  const kind = event.kind ?? "condition";
  const stage = alertStageLabel(event.stage);
  const where = `${rule.symbol} (${rule.timeframe}) @ ${event.price}`;
  if (kind === "decision") {
    const sideWord = rule.side === "BUY" ? "MUA" : "BÁN";
    return (
      `Thiết lập ${sideWord} đạt chuẩn (${stage}): ${rule.name} — ${where}` +
      " — Không phải khuyến nghị đầu tư."
    );
  }
  const remaining = event.payload?.["remainingSec"];
  const remainingPart =
    event.stage === "PRE" && typeof remaining === "number"
      ? ` — còn ${Math.round(remaining)} giây`
      : "";
  return (
    `Cảnh báo điều kiện (${stage}): ${rule.name} — ${where}${remainingPart}` +
    " — Không phải khuyến nghị đầu tư."
  );
}

/** "M9" | "H1" | "H4" | "D1" tu so phut; dung cho nhan timeframe. */
function timeframeLabel(minutes: number): string {
  if (minutes === 60) return "H1";
  if (minutes === 240) return "H4";
  if (minutes === 1440) return "D1";
  return `M${minutes}`;
}

/** Nhan nguon hien thi cho Decision Panel (V11-3 §4.3 muc 1 + K-U7). */
function providerDisplayLabel(providerId: string | null, source: "demo" | "live"): string {
  if (source === "demo") return "Demo";
  if (providerId === "twelvedata") return "Twelve Data";
  if (providerId === "binance") return "Binance";
  return providerId ?? "—";
}

/** Cac defId can tinh cho 1 tap rule (tu ref "<defId>.<output>" + ATR). */
function collectDefIds(rules: readonly AlertRule[]): string[] {
  const out = new Set<string>(["atr"]);
  const collectRef = (ref: string): void => {
    const dot = ref.indexOf(".");
    if (dot > 0) out.add(ref.slice(0, dot));
  };
  for (const rule of rules) {
    for (const c of rule.conditions) {
      if (typeof c.left === "string") collectRef(c.left);
      if (typeof c.right === "string") collectRef(c.right);
    }
    if (rule.proximity) collectRef(rule.proximity.zone);
    if (rule.projected) {
      collectRef(rule.projected.left);
      collectRef(rule.projected.right);
    }
  }
  return [...out];
}

/**
 * Provider gia tri chi bao cho 1 (symbol, timeframe) — dua cho AlertEngine.
 * Dung engine chi bao tang dan (ADR-0010): advance() chi tinh diem moi;
 * khong co diem moi thi giu gia tri cu. Snapshot truoc phuc vu
 * crossAbove/crossBelow va du phong giao cat.
 * Export de test wiring dung truc tiep (khong qua singleton desktop).
 */
export class AlertValuesProvider implements IndicatorValuesProvider {
  private readonly engines = new Map<string, IndicatorEngine>();
  private readonly kept: IndicatorSnapshot = {};
  private lastIndicators: IndicatorSnapshot = {};
  private prevIndicators: IndicatorSnapshot = {};
  private lastPrice = 0;
  private prevPrice: number | null = null;
  private hasLast = false;

  /** Cap nhat snapshot tu nen hien tai + gia tick; goi truoc moi onCandleUpdate/Close. */
  refresh(candles: readonly Candle[], price: number, defIds: readonly string[]): void {
    const indicators = this.compute(candles, defIds);
    if (this.hasLast) {
      this.prevIndicators = this.lastIndicators;
      this.prevPrice = this.lastPrice;
    } else {
      this.prevIndicators = {};
      this.prevPrice = null;
      this.hasLast = true;
    }
    this.lastIndicators = indicators;
    this.lastPrice = price;
  }

  getSnapshot(): {
    indicators: IndicatorSnapshot;
    prevIndicators: IndicatorSnapshot;
    price: number;
    prevPrice: number | null;
    atr: number | null;
  } {
    return {
      indicators: this.lastIndicators,
      prevIndicators: this.prevIndicators,
      price: this.lastPrice,
      prevPrice: this.prevPrice,
      atr: this.lastIndicators["atr"]?.["value"] ?? null,
    };
  }

  private compute(candles: readonly Candle[], defIds: readonly string[]): IndicatorSnapshot {
    const out: IndicatorSnapshot = { ...this.kept };
    for (const defId of defIds) {
      const def = getDef(defId);
      if (!def) continue;
      const typedDef = def as unknown as IndicatorDef<Record<string, number | string>>;
      let engine = this.engines.get(defId);
      if (!engine) {
        engine = createIndicatorEngine(typedDef, { ...typedDef.defaults });
        this.engines.set(defId, engine);
      }
      const { points } = engine.advance(candles);
      const point = points[points.length - 1];
      const prev = this.kept[defId] ?? {};
      const values: Record<string, number | null> = { ...prev };
      if (point) {
        for (const [key, value] of Object.entries(point.values)) values[key] = value;
      }
      this.kept[defId] = values;
      out[defId] = values;
    }
    return out;
  }
}

function isTauri(): boolean {
  try {
    return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  } catch {
    return false;
  }
}

class Engine implements EngineHandle {
  readonly hub: MarketDataHub;
  readonly bus = new EventBus();
  readonly clock = new ServerClock();
  private mode: SourceMode;
  private readonly running = new Map<string, IMarketDataProvider>();
  private readonly replays = new Map<string, MemoryReplayProvider>();
  private demoCandles: Candle[] | null = null;
  private readonly candleChangedCbs = new Set<() => void>();
  private readonly unsubscribes: (() => void)[] = [];
  private readonly timer: ReturnType<typeof setInterval>;
  private syncChain: Promise<void> = Promise.resolve();
  private lastSyncKey = "";
  private disposed = false;
  // ---- Canh bao GD4 (nhom D) ----
  /**
   * Nhat ky dung chung cho AlertEngine + Dispatcher (nhom B).
   * GD6 (nhom C): log uy quyen — luc dau bo nho, chuyen sang SQLite
   * khi mo xong (initStorage) ma khong doi tham chieu cua engine/
   * dispatcher; entry ghi truoc khi doi duoc migration sang kho ben.
   */
  private readonly alertLog = new SwitchableAlertLog();
  /** Kho nen M1: luc dau bo nho, chuyen sang SQLite khi mo xong (GD6). */
  private candleStore: CandleStore = new InMemoryCandleStore();
  /** Kho ben da mo (null khi dang mo hoac mo that bai -> fallback bo nho). */
  private storage: DesktopStorage | null = null;
  /** Service lenh Paper GD8 (tao sau khi storage mo xong). */
  executionService: ExecutionService | null = null;
  /** Kill switch GD8 dang BAT (gate AlertEngine doc — pause canh bao moi). */
  private killSwitchOn = false;
  /** Gia tick cuoi theo symbol (PaperBroker khop mo phong tai gia nay). */
  private readonly lastTickPrice = new Map<string, number>();
  /** Moc nen M1 moi nhat da luu vao kho ben theo symbol. */
  private readonly lastSavedCandleTs = new Map<string, number>();
  /** Moc nen HTF moi nhat da luu vao kho ben theo `${symbol}|${tf}` (V11-1b §4.3). */
  private readonly lastSavedHtfTs = new Map<string, number>();
  /** Hang doi credit dung chung cho Twelve Data (V11-1b §5.1, D-29: 8/phut). */
  private creditQueue: CreditQueue | null = null;
  /** Kho credit chuyen doi duoc (V11-3 §3.2, L-07): bo nho -> SQLite khi storage mo xong. */
  private readonly creditUsageStore = new SwitchableCreditUsageStore();
  /**
   * Kho chan doan chuyen doi duoc (hotfix WS §5.2, ADR-0050): bo nho
   * -> SQLite khi storage mo xong (mau creditUsageStore). Ghi qua
   * logDiagnostic() — khong bao gio throw (chan doan khong duoc
   * lam hong luong chinh).
   */
  private readonly diagnosticEvents = new SwitchableDiagnosticEventsStore();
  /** Moc poll bac thanh cong gan nhat (ms, null = chua poll bao gio). */
  private lastSilverPollAt: number | null = null;
  /** Poll bac dang chay (chong 2 call chong nhau, §1.4 dieu kien 6). */
  private silverPollInFlight = false;
  /** 401/403: key loi — dung poll han toi khi key doi (§1.4). */
  private silverPollKeyError = false;
  /** 404: bac khong co trong goi Basic — dung poll han toi khi khoi dong lai / nhap lai key (P1, D-54). */
  private silverPollPlanError = false;
  /** Moc som nhat duoc poll lai sau loi tam thoi (cooldown 30s). */
  private nextSilverPollNotBefore = 0;
  /** Engine chi bao volume (OBV/MFI) cho Decision Panel — cache theo `${symbol}|${defId}` (tang dan). */
  private readonly panelVolumeEngines = new Map<string, IndicatorEngine>();
  /** Kenh Telegram — lay token/chatId tu CredentialStore (GD5, ADR-0020).
   * Chua nhap thi store tra null -> kenh tat, khong goi mang (ADR-0014). */
  private readonly telegramChannel: TelegramChannel;
  /** true khi CredentialStore co key Twelve Data (vang live mo duoc). */
  private hasTwelveDataKey = false;
  private readonly dispatcher: NotificationDispatcher;
  /** 1 AlertEngine + 1 RuleStore + 1 provider cho moi (symbol, timeframe). */
  private readonly alertEngines = new Map<string, AlertEngine>();
  private readonly alertRuleStores = new Map<string, RuleStore>();
  private readonly alertProviders = new Map<string, AlertValuesProvider>();
  /** Moc mo nen da thay gan nhat theo key (phat hien rollover -> dong nen). */
  private readonly alertPumpBarTs = new Map<string, number | null>();

  constructor() {
    // HOTFIX #2 bo sung (ADR-0032): preload lich su duoc quyet dinh
    // theo tung lan startSymbol (live = true, demo replay = false) —
    // khong khoa cung o constructor nua. Truoc day Hub duoc tao voi
    // preloadHistory: false nen chart live chi co nen dang chay.
    // (this.mode duoc gan ngay sau day; startSymbol doc mode luc goi.)
    this.hub = new MarketDataHub(this.bus, this.clock, {
      // V11-3 §1.5: bac chi co tick moi 180s — dat ro nguong stale
      // 540s (3x180s) de tranh cua so stale gia ~9 phut luc cold
      // start (nguong mac dinh 10s khi chua du 3 mau tick).
      staleThresholdFor: (symbol) =>
        symbol === "XAGUSD" ? 3 * SILVER_POLL_INTERVAL_MS : undefined,
      // V11-3 §3.2 (L-07): ledger ghi qua store chuyen doi duoc
      // (bo nho -> SQLite khi storage mo xong).
      creditUsageStore: this.creditUsageStore,
    });
    // V11-3b (D-40, R3 §3.4 + spec §2.7): lua chon mode da luu duoc giu
    // nguyen; lan dau: desktop (Tauri) mac dinh "ready" ("Dung ngay"),
    // web demo mac dinh "demo".
    this.mode = readPersistedSourceMode() ?? (isTauri() ? "ready" : "demo");
    if (useAppStore.getState().sourceMode !== this.mode) {
      useAppStore.getState().setSourceMode(this.mode);
    }

    this.telegramChannel = new TelegramChannel({
      store: createTelegramCredentialStore(getCredentialStore()),
    });
    this.dispatcher = new NotificationDispatcher({
      senders: {
        popup: (e) => {
          const store = useAppStore.getState();
          const rule = store.rules.find((r) => r.id === e.ruleId);
          if (!rule) throw new Error("rule not found");
          // V11-3 §4.4: popup canh bao dieu kien = xanh (kind "condition").
          store.setNotice(formatAlertPopup(e, rule), "condition");
        },
        sound: (e) => {
          const store = useAppStore.getState();
          // Tat am thanh hoac khong bip duoc -> throw de Dispatcher
          // khong tinh la delivered (khong lam gia da gui).
          if (!store.soundEnabled) throw new Error("sound off");
          if (!this.beep(e.stage === "CONFIRM" ? 2 : 1)) {
            throw new Error("sound unavailable");
          }
        },
        toast: async (e) => {
          const store = useAppStore.getState();
          const rule = store.rules.find((r) => r.id === e.ruleId);
          if (!rule) throw new Error("rule not found");
          const ok = await this.sendToast(
            `GoldPulse — Cảnh báo ${alertStageLabel(e.stage)}`,
            this.dispatcher.formatText(e, rule),
          );
          if (!ok) throw new Error("toast unavailable");
        },
        telegram: this.telegramChannel,
      },
      log: this.alertLog,
    });

    this.unsubscribes.push(
      this.bus.on("tick", (t) => {
        useAppStore.getState().setWatchTick(t.symbol, t.last, t.ts);
      }),
      // GD8: tick moi -> ExecutionService cap nhat floating PnL + chot TP/SL Paper.
      this.bus.on("tick", (t) => {
        this.lastTickPrice.set(t.symbol, t.last);
        this.executionService?.onTick(t.symbol, t.last, t.ts);
      }),
      this.bus.on("source:status", (p) => {
        this.refreshSourceState(p.symbol);
      }),
      // Hotfix WS (ADR-0050 §5.2): Hub phat diagnostic khi socket
      // rot — ghi ben vao diagnostic_events (khong them event bus moi).
      this.bus.on("diagnostic", (p) => this.persistDiagnostic(p)),
      this.bus.on("candle:update", () => this.notifyCandlesChanged()),
      this.bus.on("candle:close", () => this.notifyCandlesChanged()),
      this.bus.on("candle:patched", () => this.notifyCandlesChanged()),
      // V11-3 §4.2: nen dong -> lam moi Decision Panel (cung timer 1s).
      this.bus.on("candle:close", () => this.refreshDecisionPanels()),
      // Canh bao GD6 (nhom C): luu nen M1 da dong vao kho ben (chi live).
      this.bus.on("candle:close", () => this.persistClosedCandles()),
      this.bus.on("candle:patched", () => this.persistClosedCandles()),
      // Canh bao GD4: bom tick/nen vao AlertEngine theo (symbol, timeframe).
      this.bus.on("tick", (t) => this.pumpAlertsFor(t.symbol, t.last)),
      // candle:close khong mang symbol — chi dung de bat rollover con sot.
      this.bus.on("candle:close", () => this.pumpAlertsOnClose()),
      // AlertEngine phat event len bus -> Dispatcher gui di cac kenh.
      this.bus.on("alert:pre", (p) => void this.onAlertBus(p, "PRE")),
      this.bus.on("alert:confirm", (p) => void this.onAlertBus(p, "CONFIRM")),
      this.bus.on("alert:cancel", (p) => void this.onAlertBus(p, "CANCEL")),
    );
    this.unsubscribes.push(
      useAppStore.subscribe(() => {
        void this.requestSync();
        this.syncAlertEngines();
      }),
    );

    this.timer = setInterval(() => {
      if (this.disposed) return;
      useAppStore.getState().setServerNow(this.clock.now());
      for (const symbol of this.wantedSymbols()) this.refreshSourceState(symbol);
      // V11-3 §1.4: poll bac tren timer 1s hien co (khong tao timer rieng).
      void this.pollSilver();
      // V11-3 §4.2: lam moi Decision Panel 1 lan/giay (khong can tick-by-tick).
      this.refreshDecisionPanels();
    }, 1000);

    // GD6 (nhom C): mo kho ben SQLite (bat dong bo, fallback bo nho
    // neu loi — khong chan khoi dong engine).
    void this.initStorage();
    // GD5 (nhom D): kiem tra key Twelve Data luc khoi dong de note
    // thieu key chinh xac ngay tu dau (khong doi toi luc startSymbol).
    void this.refreshCredentialStatus();
    void this.requestSync();
  }

  /**
   * Mo kho ben SQLite (GD6, nhom C). Mo xong: migration du lieu da
   * ghi trong phien (truoc khi SQLite mo xong) sang kho ben, roi doi
   * log/kho sang ban ben; dong bo lai nhat ky vao store de thong ke
   * GD5 hien du lieu cu. Mo that bai thi giu fallback bo nho
   * (openDesktopStorage da ghi chu ro) — khong throw.
   */
  private async initStorage(): Promise<void> {
    const storage = await openDesktopStorage();
    if (this.disposed) {
      storage.close();
      return;
    }
    this.storage = storage;
    // GD8: kho execution mo cung storage (ca ban ben lan fallback bo nho).
    this.initExecutionService();
    if (!storage.durable) return;
    migrateCandleStore(this.candleStore, storage.candles);
    this.alertLog.switchTo(storage.alertLog);
    this.candleStore = storage.candles;
    // V11-3 §3.2 (L-07): chuyen ledger sang SQLite ben — gia tri da
    // ghi trong phien (bo nho) duoc migration sang; tu day ghi thang
    // SQLite. Prune 30 ngay chay trong openDesktopStorage.
    this.creditUsageStore.switchTo(storage.creditUsage);
    // Hotfix WS (ADR-0050 §5.2): chuyen kho chan doan sang SQLite ben
    // — event ghi trong phien truoc khi kho mo xong duoc migration sang.
    this.diagnosticEvents.switchTo(storage.diagnosticEvents);
    this.syncAlertStore();
  }

  /**
   * Tao ExecutionService GD8 (1 lan, sau khi storage mo xong).
   * FeatureGate doc license/session TUOI moi lan confirm (khong cache);
   * tin high-impact qua FxMacroData (keyless) bang Tauri http_fetch khi
   * chay desktop, fetch thuong khi chay web; loi mang -> fail-open.
   */
  private initExecutionService(): void {
    const storage = this.storage;
    if (storage === null || this.executionService !== null) return;
    const service = new ExecutionService({
      store: storage.execution,
      killSwitchStore: storage.killSwitchStore,
      getLicense: () => loadLicenseState(),
      getSession: () => loadSessionState(),
      getLastPrice: (symbol) => this.lastTickPrice.get(symbol) ?? this.lastM1Close(symbol),
      getAtr14: (symbol, tfMin) => this.indicatorSnapshot(symbol, tfMin)?.atr14 ?? null,
      // V11-1 (D-9): truyen gio hien tai (live = clock, demo = gio mo phong)
      // de Hub danh gia stale — khong truyen thi Hub dung wall-clock,
      // du lieu demo (fixture qua khu) se luon bi coi la stale.
      // V11-3b: gio theo tung ma (vang demo trong mode ready dung gio mo phong).
      isReliable: (s, ts) => this.hub.isDataReliable(s, ts, this.nowMs(s)),
      marketOpen: (s, nowMs) => this.hub.marketStatus(s, nowMs) === "open",
      // V11-3b (D-37): lenh Paper tren ma demo duoc ghi nhan DEMO o nhat ky.
      isDemoSymbol: (s) => this.sourceFor(s) === "demo",
      flush: () => this.storage?.flush() ?? Promise.resolve(),
      notify: (msg) => useAppStore.getState().setNotice(msg),
      onSnapshot: (snap) => useExecutionStore.getState().applySnapshot(snap),
      onKillSwitchChange: (on) => {
        this.killSwitchOn = on;
      },
      newsPause: createFxMacroNewsPause(isTauriRuntime() ? createTauriFetch() : fetch),
    });
    service.init();
    service.start();
    bindExecutionService(service);
    this.executionService = service;
  }

  /** Gia dong nen M1 moi nhat (fallback gia Paper khi chua co tick). */
  private lastM1Close(symbol: string): number | null {
    const candles = this.hub.candles(symbol, 1);
    const last = candles[candles.length - 1];
    return last ? last.c : null;
  }

  /**
   * Luu nen M1 da dong vao kho ben (GD6, nhom C).
   * Chi che do live: demo phat lai fixture — khong ghi du lieu mau
   * vao kho that. Chi luu nen that da dong (closed, khong missing):
   * placeholder missing khong duoc luu vi findGaps() coi "da co dong"
   * la khong thieu, se lam mat gap can va. candle:close khong mang
   * symbol nen quet nen moi nhat cua cac symbol dang chay.
   *
   * V11-1b §4.3: sau khi luu M1, voi moi khung H1/H4/D1, tinh nen HTF
   * da dong tu hub.candles(symbol, 60/240/1440) (gop M1 — da co san,
   * dung dung ham nay, khong viet lai), luu nhung nen co ts >
   * lastSavedHtfTs vao htf store bang INSERT OR IGNORE (saveIfAbsent)
   * — nen gop KHONG BAO GIO ghi de nen provider that da co.
   */
  private persistClosedCandles(): void {
    if (this.disposed) return;
    for (const symbol of this.running.keys()) {
      // V11-3b: chi luu nen live theo tung ma — vang demo trong mode ready
      // khong ghi du lieu mau vao kho that (nhu che do demo toan cuc).
      if (this.sourceFor(symbol) !== "live") continue;
      const m1 = this.hub.candles(symbol, 1);
      const lastSaved = this.lastSavedCandleTs.get(symbol) ?? -Infinity;
      const fresh = m1.filter((c) => c.closed === true && c.missing !== true && c.ts > lastSaved);
      if (fresh.length > 0) {
        this.candleStore.save(symbol, fresh);
        const last = fresh[fresh.length - 1];
        if (last) this.lastSavedCandleTs.set(symbol, last.ts);
      }
      // V11-1b §4.3: persist nen HTF gop tu M1 (chi live, chi nen dong).
      const provider = this.running.get(symbol);
      const htfStore = this.storage?.htf;
      if (provider === undefined || htfStore === undefined) continue;
      for (const tf of HTF_TIMEFRAMES) {
        const key = `${symbol}|${tf}`;
        const lastSavedHtf = this.lastSavedHtfTs.get(key) ?? -Infinity;
        const htfFresh = this.hub
          .candles(symbol, htfTimeframeMinutes(tf))
          .filter((c) => c.closed === true && c.missing !== true && c.ts > lastSavedHtf);
        if (htfFresh.length === 0) continue;
        htfStore.saveIfAbsent(symbol, provider.id, tf, htfFresh);
        const last = htfFresh[htfFresh.length - 1];
        if (last) this.lastSavedHtfTs.set(key, last.ts);
      }
    }
  }

  /**
   * Luu spec hop dong (V11-1b §7.3): validate truoc, ghi store ben
   * + dua vao Hub (bo nho). Spec khong hop le thi throw, khong ghi.
   */
  saveContractSpec(spec: ContractSpec): void {
    if (!isValidContractSpec(spec)) {
      throw new Error("ContractSpec khong hop le — tu choi luu");
    }
    this.storage?.contractSpecs.save(spec);
    this.hub.setContractSpec(spec);
  }

  /** Hang doi credit dung chung cho Twelve Data (V11-1b §5.1) — tao 1 lan. */
  private sharedCreditQueue(): CreditQueue {
    if (this.creditQueue === null) {
      this.creditQueue = new CreditQueue({ creditsPerMinute: 8 });
    }
    return this.creditQueue;
  }

  // ---- Poller bac V11-3 (D-33) + Decision Panel V11-3 (§4.2) ----

  /**
   * Poll gia bac XAG/USD qua REST /quote (V11-3 §1.4, D-33).
   * Thu tu gate (dung o dieu kien dau tien khong thoa): live,
   * XAGUSD dang chay + provider co latestQuote + co key, key khong
   * loi, chua het cooldown 30s, thi truong mo, den ky 180s, credit
   * chua vuot, khong co poll dang chay. Chi ghi ledger khi poll
   * thanh cong. 401/403 dung han (key loi); 429/mang/tick loi
   * cooldown 30s roi thu lai. Khong throw, khong spam log (1 dong/
   * lan loi). Chay tren timer 1s hien co (khong await).
   */
  private async pollSilver(): Promise<void> {
    // V11-3b: poller chi chay khi bac dang o nguon live — mode ready + key
    // thi live (poll nhu live), ready khong key / demo thi demo (khong poll).
    if (this.disposed || this.sourceFor("XAGUSD") !== "live") return;
    const provider = this.running.get("XAGUSD");
    if (provider === undefined || typeof provider.latestQuote !== "function") return;
    if (!this.hasTwelveDataKey) return;
    if (this.silverPollKeyError) return;
    if (this.silverPollPlanError) return;
    const now = this.clock.now();
    if (now < this.nextSilverPollNotBefore) return;
    if (this.hub.marketStatus("XAGUSD", now) !== "open") return;
    if (!this.hub.silverPollDue(this.lastSilverPollAt, now)) return;
    if (!this.hub.silverPollingAllowed(now)) return;
    if (this.silverPollInFlight) return;
    this.silverPollInFlight = true;
    try {
      const tick = await provider.latestQuote("XAGUSD");
      if (this.disposed) return;
      this.hub.ingestTick("XAGUSD", tick);
      this.hub.recordCreditUse("twelvedata", "quote", "XAGUSD", now);
      this.lastSilverPollAt = now;
    } catch (err) {
      if (err instanceof HttpError && (err.status === 401 || err.status === 403)) {
        // Key sai/het han: dung poll han toi khi key doi (§1.4).
        this.silverPollKeyError = true;
        console.warn(`[V11-3] Poll bac dung han: key Twelve Data loi (HTTP ${err.status}).`);
        this.refreshSourceState("XAGUSD");
      } else if (err instanceof HttpError && err.status === 404) {
        // P1 (D-54): bac khong co trong goi Basic — 404 la loi vinh vien
        // voi key nay, retry khong giup gi. Dung han trong phien.
        this.silverPollPlanError = true;
        console.warn(
          `[V11-3] Poll bạc dừng hẳn: bạc không có trong gói Basic (HTTP 404) — nâng gói Grow/Venture rồi khởi động lại app để thử lại.`,
        );
        this.refreshSourceState("XAGUSD");
      } else {
        // 429 / loi mang / tick khong hop le (latestQuote throw khi
        // thieu close/timestamp): cooldown 30s roi thu lai. Khong
        // cap nhat lastSilverPollAt (chua phai poll thanh cong).
        this.nextSilverPollNotBefore = this.clock.now() + SILVER_POLL_COOLDOWN_MS;
        console.warn("[V11-3] Poll bac loi, thu lai sau 30s:", err);
      }
    } finally {
      this.silverPollInFlight = false;
    }
  }

  /**
   * View-model Decision Panel cho 1 ma (V11-3 §4.2) — caller dau tien
   * cua snapshotFingerprint (L-03). Luon tra view (ke ca khi ma chua
   * chay: cac muc phu thuoc du lieu ve null, hien trang thai trong);
   * component chi doc store, khong cham Hub. V11-3 chi co WAIT —
   * khong diem so, khong MUA/BAN, khong Trade Plan.
   */
  buildDecisionPanelView(symbol: string): DecisionPanelView {
    const now = this.nowMs(symbol);
    const store = useAppStore.getState();
    const visible = store.cells.slice(0, store.layout);
    const cell = visible.find((c) => c.symbol === symbol);
    const entryTimeframe = cell?.timeframe ?? "M1";
    const running = this.running.has(symbol);
    const src = this.hub.getSourceState(symbol, now);
    const quality = running ? this.hub.dataQuality(symbol, undefined, now) : null;
    const snap = running ? this.hub.snapshotFingerprint(symbol, 1, now) : null;
    const m1 = running ? this.hub.candles(symbol, 1) : [];
    const lastCandle = m1[m1.length - 1] ?? null;
    const price = this.lastTickPrice.get(symbol) ?? (lastCandle !== null ? lastCandle.c : null);
    const warmup = (["H1", "H4", "D1"] as const).map((tf) => {
      const w = running ? this.hub.warmupStatus(symbol, tf) : null;
      return {
        tf,
        closedCount: w?.closedCount ?? 0,
        required: w?.required ?? 600,
        ready: w?.ready ?? false,
        failed: w?.failed ?? false,
      };
    });
    const usage = this.hub.creditUsage(now);
    const execState = useExecutionStore.getState();
    const paperPolicy = execState.policies?.PAPER ?? null;
    const spec = this.hub.contractSpec(symbol);
    const usableSpec = this.hub.usableContractSpec(symbol, now);
    // Hotfix WS (ADR-0050): dong breaker chi hien khi provider dang
    // o trang thai "circuit-open" (tham do mo socket thi status ve
    // "connected" — khong hien "tam dung" trong luc dang tham do).
    const circuitBreaker =
      src.providerStatus === "circuit-open" &&
      src.circuitState !== null &&
      src.circuitState.open &&
      src.circuitState.openedAtMs !== null
        ? {
            remainingSec: Math.max(
              0,
              Math.ceil((src.circuitState.openedAtMs + src.circuitState.cooldownMs - now) / 1000),
            ),
          }
        : null;
    return {
      symbol,
      entryTimeframe,
      running,
      price,
      light: src.light,
      sourceLabel: providerDisplayLabel(
        this.running.get(symbol)?.id ?? null,
        this.sourceFor(symbol),
      ),
      lastWsClose: src.lastWsClose,
      circuitBreaker,
      marketClosed: src.marketClosed,
      decision: "WAIT",
      dataQuality:
        quality === null
          ? null
          : {
              provider: this.running.get(symbol)?.id ?? "",
              dataAgeSec:
                quality.dataAgeMs === 0 && src.lastTickAt === null
                  ? null
                  : Math.round(quality.dataAgeMs / 1000),
              stale: quality.stale,
              hasUnpatchedGap: quality.hasUnpatchedGap,
              providerDown: quality.providerDown,
              spread: quality.spread,
              spreadAbnormal: quality.spreadAbnormal,
              volumeKind: quality.volumeKind,
              volumeUnusable: quality.volumeUnusable,
            },
      fingerprint:
        snap === null
          ? null
          : (() => {
              try {
                const { fingerprint } = parseMarketSnapshotQuality(snap.qualityFlags);
                return {
                  dataSource: fingerprint.dataSource,
                  fromTs: fingerprint.fromTs,
                  toTs: fingerprint.toTs,
                  candleCount: fingerprint.candleCount,
                };
              } catch {
                // qualityFlags khong parse duoc — hien muc fingerprint trong, khong vo panel.
                return null;
              }
            })(),
      warmup,
      volume: running ? this.buildPanelVolume(symbol, m1, quality) : null,
      credit: {
        hasKey: this.hasTwelveDataKey,
        used: usage.used,
        remaining: usage.remaining,
        cap: usage.cap,
        nearCap: usage.nearCap,
        exceeded: usage.exceeded,
        silverPoll: {
          lastPollAtMs: this.lastSilverPollAt,
          nextPollAtMs:
            this.lastSilverPollAt === null
              ? null
              : Math.max(
                  this.lastSilverPollAt + SILVER_POLL_INTERVAL_MS,
                  this.nextSilverPollNotBefore,
                ),
          stoppedReason: this.silverPollStoppedReason(now),
        },
      },
      risk:
        paperPolicy === null
          ? null
          : {
              riskPct: paperPolicy.riskPct,
              dailyLossLimitPct: paperPolicy.dailyLossLimitPct,
              maxOpenPositions: paperPolicy.maxOpenPositions,
              newsPauseMin: paperPolicy.newsPauseMin,
              killSwitchOn: execState.killSwitchOn,
            },
      contractSpec: {
        present: usableSpec !== null,
        source: spec?.source ?? null,
        verifiedByUser: spec?.verifiedByUser ?? false,
      },
      conditionAlerts: store.rules
        .filter((r) => r.symbol === symbol)
        .map((r) => ({
          ruleId: r.id,
          ruleName: r.name,
          state: store.alertStates[r.id] ?? "IDLE",
          enabled: r.enabled,
        })),
    };
  }

  /** Ly do poll bac dang dung (de panel hien note dung) — "none" khi van poll binh thuong. */
  private silverPollStoppedReason(
    now: number,
  ): DecisionPanelView["credit"]["silverPoll"]["stoppedReason"] {
    if (this.silverPollPlanError) return "plan-error";
    if (this.silverPollKeyError) return "key-error";
    if (this.hub.creditUsage(now).exceeded) return "exceeded";
    if (now < this.nextSilverPollNotBefore) return "cooldown";
    return "none";
  }

  /** Muc Volume cua panel (V11-3 §4.3 muc 4 + R5 §2.3). */
  private buildPanelVolume(
    symbol: string,
    m1: readonly Candle[],
    quality: ReturnType<MarketDataHub["dataQuality"]>,
  ): NonNullable<DecisionPanelView["volume"]> {
    const kind = quality?.volumeKind ?? "unknown";
    const last = m1[m1.length - 1] ?? null;
    // Ti le nen volume=0 trong 100 nen dong gan nhat (R5 §2.3).
    const recentClosed = m1.filter((c) => c.closed === true).slice(-PANEL_VOLUME_WINDOW);
    const zeroVolumeShare =
      recentClosed.length > 0
        ? recentClosed.filter((c) => c.v === 0).length / recentClosed.length
        : null;
    const unusable =
      quality?.volumeUnusable === true ||
      (zeroVolumeShare !== null && zeroVolumeShare >= PANEL_VOLUME_ZERO_SHARE);
    let obv: number | null = null;
    let mfi: number | null = null;
    if (!unusable && m1.length > 0) {
      obv = this.panelIndicatorLast(symbol, "obv", m1);
      mfi = this.panelIndicatorLast(symbol, "mfi", m1);
    }
    return {
      kind,
      lastVolume: last?.v ?? null,
      zeroVolumeShare,
      unusable,
      obv,
      mfi,
      // CMF luon "Không khả dụng" o V11-3 (chi hien thi, D-24).
      cmf: null,
    };
  }

  /** Gia tri "value" moi nhat cua 1 chi bao volume (tang dan, cache theo symbol). */
  private panelIndicatorLast(
    symbol: string,
    defId: "obv" | "mfi",
    candles: readonly Candle[],
  ): number | null {
    const def = getDef(defId) as IndicatorDef<Record<string, number | string>> | undefined;
    if (!def) return null;
    const key = `${symbol}|${defId}`;
    let held = this.panelVolumeEngines.get(key);
    if (!held) {
      held = createIndicatorEngine(def, { ...def.defaults });
      this.panelVolumeEngines.set(key, held);
    }
    const { points } = held.advance(candles);
    const last = points[points.length - 1];
    if (!last) return null;
    const value = last.values["value"];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }

  /** Lam moi Decision Panel cho ma cua o dang chon (timer 1s + nen dong). */
  private refreshDecisionPanels(): void {
    if (this.disposed) return;
    const state = useAppStore.getState();
    const activeCell = state.cells.find((c) => c.id === state.activeCellId);
    if (!activeCell) return;
    state.setDecisionPanel(activeCell.symbol, this.buildDecisionPanelView(activeCell.symbol));
  }

  /**
   * Kiem tra lai key Twelve Data trong CredentialStore (GD5, nhom D).
   * Goi sau khi luu/xoa key o man Cai dat. Co key moi thi dong bo lai
   * de mo nguon vang live; mat key thi dong bo lai de dong nguon.
   *
   * V11-3b (D-40, R3 §3.3): key doi chi dong bo lai vang/bac (xem
   * resyncGoldSymbols) — coin khong gian doan.
   */
  async refreshCredentialStatus(): Promise<void> {
    const hadKey = this.hasTwelveDataKey;
    try {
      this.hasTwelveDataKey = (await getCredentialStore().get("twelvedata")) !== null;
    } catch {
      this.hasTwelveDataKey = false;
    }
    // V11-3 §1.4: key da duoc nhap lai o Cai dat (moi hoac giong cu)
    // thi cho poll bac thu lai — lan 401/403 sau se dung nua neu key
    // van sai. Khong co key thi gate 2 cua pollSilver chan san.
    if (this.hasTwelveDataKey) {
      this.silverPollKeyError = false;
      this.silverPollPlanError = false;
      this.nextSilverPollNotBefore = 0;
    }
    for (const symbol of this.wantedSymbols()) {
      if (GOLD_SYMBOLS.has(symbol)) this.refreshSourceState(symbol);
    }
    if (hadKey !== this.hasTwelveDataKey) {
      await this.resyncGoldSymbols();
    }
  }

  /**
   * Dong bo lai CHI vang/bac khi key Twelve Data doi (V11-3b, R3 §3.3 —
   * diem rui ro nhat): dung + start lai 2 ma do, coin giu nguyen provider
   * / nen / lastTickAt. Mode demo: key khong doi nguon cua ma nao nen
   * khong can resync (tranh phat lai fixture vo ich).
   */
  private async resyncGoldSymbols(): Promise<void> {
    if (this.mode === "demo") return;
    for (const symbol of [...this.running.keys()]) {
      if (GOLD_SYMBOLS.has(symbol)) this.stopSymbol(symbol);
    }
    this.lastSyncKey = "";
    await this.requestSync();
  }

  async startSymbol(symbol: string): Promise<void> {
    if (this.disposed || this.running.has(symbol)) return;
    if (GOLD_SYMBOLS.has(symbol)) {
      // GD5 (nhom D): doc lai key truoc khi tao provider — sourceFor
      // (D-40) phu thuoc key nay; doc o day de lan start dau tien sau
      // khi nhap key khong bi dung key cu (refreshCredentialStatus chay
      // bat dong bo o constructor).
      try {
        this.hasTwelveDataKey = (await getCredentialStore().get("twelvedata")) !== null;
      } catch {
        this.hasTwelveDataKey = false;
      }
    }
    if (this.mode === "live" && GOLD_SYMBOLS.has(symbol) && !this.hasTwelveDataKey) {
      // GD5 (nhom D): vang live mo duoc khi co key Twelve Data trong
      // CredentialStore; chua co key thi bao thieu key, khong khoi provider.
      // Mode ready khong chan o day — vang chua key roi ve demo (D-40).
      this.refreshSourceState(symbol);
      return;
    }
    const provider = this.createProvider(symbol);
    try {
      // HOTFIX #2 bo sung (ADR-0032): live preload 5000 nen M1 (FR-02);
      // demo replay KHONG preload (tick replay tu dung nen, preload se
      // lam tick cho phut da co trong lich su bi bo qua vi "tre").
      // Chuyen Demo<->Live di qua syncNow: stop het symbol cu roi
      // startSymbol lai nen preload luon dung theo mode moi.
      //
      // V11-1b (D-27, D-26): live doc store truoc roi seed Hub — M1
      // (m1Count: khung vao lenh M30/M45 -> 6000, con lai 5000) +
      // HTF 600 nen/khung theo provider dang dung; demo khong doc
      // store (fixture, khong phai store). Hub dung seed lam state,
      // chi va duoi; store trong moi tai toan bo.
      //
      // V11-3b: preload/seed theo nguon cua tung ma, khong theo mode
      // toan cuc — vang live trong mode ready cung preload nhu live.
      const live = this.sourceFor(symbol) === "live";
      const nowMs = this.clock.now();
      const m1Count = live && this.entryTimeframeIsM30OrM45(symbol) ? 6000 : 5000;
      const seededM1 = live
        ? this.candleStore.get(symbol, nowMs - m1Count * 60_000, nowMs)
        : undefined;
      const seededHtf: Partial<Record<HtfTimeframe, Candle[]>> | undefined = live
        ? Object.fromEntries(
            HTF_TIMEFRAMES.map((tf) => [
              tf,
              this.storage?.htf.get(
                symbol,
                provider.id,
                tf,
                nowMs - 600 * htfTimeframeMs(tf),
                nowMs,
              ) ?? [],
            ]),
          )
        : undefined;
      await this.hub.start(symbol, provider, {
        preloadHistory: live,
        m1Count,
        seededM1,
        seededHtf,
      });
      if (live) {
        // V11-1b §4.3 (luong tai truc tiep): luu nen HTF vua tai tu
        // provider vao store (INSERT OR REPLACE) de lan sau warm-start
        // duoc bang nen that; persist gop tu M1 (INSERT OR IGNORE)
        // se khong ghi de chung.
        const htfStore = this.storage?.htf;
        if (htfStore !== undefined) {
          for (const tf of HTF_TIMEFRAMES) {
            const candles = this.hub.htfCandles(symbol, tf);
            if (candles.length > 0) htfStore.save(symbol, provider.id, tf, candles);
          }
        }
        // V11-1b §7.3: nap spec hop dong da luu vao Hub (bo nho).
        const spec = this.storage?.contractSpecs.get(symbol);
        if (spec !== undefined && spec !== null) this.hub.setContractSpec(spec);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Lỗi kết nối";
      useAppStore.getState().setSourceState(symbol, {
        light: "red",
        latencyMs: null,
        providerStatus: "down",
        marketClosed: this.hub.marketStatus(symbol) === "closed",
        note: `Lỗi kết nối — ${message}`,
        source: this.sourceFor(symbol),
      });
      return;
    }
    this.running.set(symbol, provider);
    if (provider instanceof MemoryReplayProvider) this.replays.set(symbol, provider);
    this.refreshSourceState(symbol);
  }

  stopSymbol(symbol: string): void {
    if (!this.running.has(symbol)) return;
    this.hub.stop(symbol);
    this.running.delete(symbol);
    this.replays.delete(symbol);
    // V11-3 §4.2: xoa view panel + engine volume cua ma (lam moi khi chay lai).
    for (const key of [...this.panelVolumeEngines.keys()]) {
      if (key.startsWith(`${symbol}|`)) this.panelVolumeEngines.delete(key);
    }
    useAppStore.getState().setDecisionPanel(symbol, null);
    // Huy engine canh bao cua ma nay (reset may ve IDLE khi chay lai).
    for (const key of [...this.alertEngines.keys()]) {
      if (!key.startsWith(`${symbol}|`)) continue;
      this.alertEngines.get(key)?.stop();
      this.alertEngines.delete(key);
      this.alertRuleStores.delete(key);
      this.alertProviders.delete(key);
      this.alertPumpBarTs.delete(key);
    }
    const store = useAppStore.getState();
    for (const rule of store.rules) {
      if (rule.symbol === symbol) store.setAlertState(rule.id, "IDLE");
    }
  }

  candles(symbol: string, timeframeMinutes: number): Candle[] {
    return this.hub.candles(symbol, timeframeMinutes);
  }

  nowMs(symbol?: string): number {
    // V11-3b: gio theo nguon cua tung ma. Ma demo (ke ca vang demo trong
    // mode ready) dung gio mo phong cua replay cua ma do; ma live dung clock.
    if (symbol !== undefined && this.sourceFor(symbol) === "demo") {
      const replay = this.replays.get(symbol);
      return replay ? replay.getSimulatedTime() : this.clock.now();
    }
    if (this.mode !== "demo") return this.clock.now();
    const first = this.replays.values().next().value as MemoryReplayProvider | undefined;
    return first ? first.getSimulatedTime() : this.clock.now();
  }

  demoFinished(symbol?: string): boolean {
    // V11-3b: chi xet ma demo. Khong co symbol: moi ma demo dang chay
    // phai phat het (o che do demo toan cuc thi giong hanh vi cu).
    const symbols = symbol !== undefined ? [symbol] : [...this.replays.keys()];
    const demoSymbols = symbols.filter((s) => this.sourceFor(s) === "demo" && this.replays.has(s));
    if (demoSymbols.length === 0) return false;
    for (const s of demoSymbols) {
      const p = this.replays.get(s);
      if (!p || p.getTotalTicks() === 0 || p.getEmittedCount() < p.getTotalTicks()) return false;
    }
    return true;
  }

  replayDemo(symbol?: string): void {
    // V11-3b: chi phat lai ma demo — o coin live trong mode ready khong
    // duoc phat lai. Khong co symbol: phat lai moi ma demo dang chay.
    const targets = symbol !== undefined ? [symbol] : [...this.running.keys()];
    for (const s of targets) {
      if (this.sourceFor(s) !== "demo") continue;
      this.stopSymbol(s);
    }
    void this.requestSync();
  }

  demoDateLabel(): string {
    if (!this.demoCandles) this.demoCandles = loadDemoCandles();
    return formatDemoDateLabel(this.demoCandles, useAppStore.getState().language);
  }

  async setSourceMode(mode: SourceMode): Promise<void> {
    if (this.mode === mode && useAppStore.getState().sourceMode === mode) return;
    useAppStore.getState().setSourceMode(mode);
    await this.requestSync();
  }

  indicatorSnapshot(symbol: string, timeframeMinutes: number): AlertIndicatorSnapshot | null {
    const provider = this.alertProviders.get(`${symbol}|${timeframeLabel(timeframeMinutes)}`);
    if (!provider) return null;
    const candles = this.hub.candles(symbol, timeframeMinutes);
    const last = candles[candles.length - 1];
    if (!last) return null;
    const snap = provider.getSnapshot();
    const values: Record<string, number | null> = {};
    for (const [defId, outs] of Object.entries(snap.indicators)) {
      for (const [key, value] of Object.entries(outs)) values[`${defId}.${key}`] = value;
    }
    const tick = useAppStore.getState().watchlist[symbol];
    const price = snap.price !== 0 ? snap.price : (tick?.price ?? last.c);
    return {
      symbol,
      timeframe: timeframeLabel(timeframeMinutes),
      price,
      prevPrice: snap.prevPrice,
      barTs: last.ts,
      atr14: snap.atr,
      values,
    };
  }

  alertStateOf(ruleId: string): AlertStateType | undefined {
    const store = useAppStore.getState();
    const rule = store.rules.find((r) => r.id === ruleId);
    if (rule) {
      const engine = this.alertEngines.get(`${rule.symbol}|${rule.timeframe}`);
      if (engine) return engine.stateOf(ruleId);
    }
    return store.alertStates[ruleId];
  }

  storageInfo(): { durable: boolean; note: string } {
    if (!this.storage) return { durable: false, note: "Đang mở kho lưu trữ…" };
    return { durable: this.storage.durable, note: this.storage.note };
  }

  onCandlesChanged(cb: () => void): () => void {
    this.candleChangedCbs.add(cb);
    return () => {
      this.candleChangedCbs.delete(cb);
    };
  }

  dispose(): void {
    this.disposed = true;
    clearInterval(this.timer);
    // GD8: dung service truoc (het han confirm + timer retry), roi moi flush DB.
    this.executionService?.stop();
    this.executionService = null;
    bindExecutionService(null);
    // GD6 (nhom C): ghi ngay du lieu dang cho truoc khi dong DB.
    void this.storage?.flush();
    this.storage?.close();
    for (const unsub of this.unsubscribes) unsub();
    this.unsubscribes.length = 0;
    for (const symbol of [...this.running.keys()]) this.stopSymbol(symbol);
    this.candleChangedCbs.clear();
    for (const engine of this.alertEngines.values()) engine.stop();
    this.alertEngines.clear();
    this.alertRuleStores.clear();
    this.alertProviders.clear();
    this.alertPumpBarTs.clear();
  }

  // ---- Canh bao GD4 (nhom D): dong bo engine theo rule trong store ----

  /** Dong bo AlertEngine/RuleStore theo rule trong zustand store. */
  private syncAlertEngines(): void {
    if (this.disposed) return;
    const { rules } = useAppStore.getState();
    const byKey = new Map<string, AlertRule[]>();
    for (const rule of rules) {
      const key = `${rule.symbol}|${rule.timeframe}`;
      const list = byKey.get(key) ?? [];
      list.push(rule);
      byKey.set(key, list);
    }
    // Huy engine khong con rule nao.
    for (const key of [...this.alertEngines.keys()]) {
      if (byKey.has(key)) continue;
      this.alertEngines.get(key)?.stop();
      this.alertEngines.delete(key);
      this.alertRuleStores.delete(key);
      this.alertProviders.delete(key);
      this.alertPumpBarTs.delete(key);
    }
    for (const [key, keyRules] of byKey) {
      let engine = this.alertEngines.get(key);
      if (!engine) {
        const ruleStore = new RuleStore();
        const provider = new AlertValuesProvider();
        const gate: DataGate = {
          // V11-1 (D-9): truyen gio hien tai (live = clock, demo = gio
          // mo phong) de Hub danh gia stale — nhu paused() ben duoi.
          // V11-3b: gio theo tung ma.
          isReliable: (s, ts) => this.hub.isDataReliable(s, ts, this.nowMs(s)),
          // GD8: kill switch BAT -> pause AlertEngine (dung trang thai PAUSED
          // da co, khong xoa rule); tat thi tro lai binh thuong.
          // V11-3b (D-41): tam dung them ma dang o nguon demo — ap cho CA
          // ma demo trong mode ready VA che do Demo toan cuc (1 luat duy
          // nhat theo nguon tung ma, khong theo mode). D-46 (R6 02/12):
          // GIU mo rong, khong thu hep.
          paused: (s) =>
            this.killSwitchOn ||
            this.sourceFor(s) === "demo" ||
            this.hub.alertsPaused(s, this.nowMs(s)),
          hasRealData: (s) => this.hub.candles(s, 1).some((c) => c.missing !== true),
        };
        engine = new AlertEngine({
          rules: ruleStore,
          bus: this.bus,
          values: provider,
          gate,
          log: this.alertLog,
          // V11-4a (D-22): wall-clock rieng cho kiem stale PRE — live =
          // gio server (clock), demo = gio mo phong cua replay. Ma demo
          // da bi D-41 tam dung nen kiem nay khong chay o demo; truyen
          // theo tung key (symbol cua key nay).
          now: () => this.nowMs(keyRules[0]?.symbol ?? ""),
          staleMsFor: defaultPreStaleMs,
        });
        engine.start();
        this.alertEngines.set(key, engine);
        this.alertRuleStores.set(key, ruleStore);
        this.alertProviders.set(key, provider);
        this.alertPumpBarTs.set(key, null);
      }
      // Dong bo noi dung RuleStore voi rule cua key nay.
      const rs = this.alertRuleStores.get(key);
      if (!rs) continue;
      const have = new Map(rs.list().map((r) => [r.id, r]));
      for (const rule of keyRules) {
        const cur = have.get(rule.id);
        if (!cur) {
          try {
            rs.add(rule);
          } catch {
            // Rule khong hop le / trung id — bo qua, khong lam hong engine.
          }
        } else if (JSON.stringify(cur) !== JSON.stringify(rule)) {
          try {
            rs.update(rule.id, rule);
          } catch {
            // Patch khong hop le — giu ban cu.
          }
        }
        have.delete(rule.id);
      }
      for (const id of have.keys()) rs.remove(id);
    }
  }

  /**
   * Bom 1 tick vao cac AlertEngine cua symbol do: phat hien rollover
   * (nen truoc vua dong) -> onCandleClose(nen truoc), roi
   * onCandleUpdate(nen dang chay). Candle khong mang symbol nen desktop
   * tu dinh tuyen theo key (symbol, timeframe).
   */
  private pumpAlertsFor(symbol: string, price: number): void {
    if (this.disposed) return;
    this.syncAlertEngines();
    for (const [key, engine] of this.alertEngines) {
      if (!key.startsWith(`${symbol}|`)) continue;
      const tfLabel = key.slice(symbol.length + 1);
      let tfMin: number;
      try {
        tfMin = timeframeToMs(tfLabel) / 60_000;
      } catch {
        continue; // Khung khong nhan dang duoc — bo qua rule nay.
      }
      const candles = this.hub.candles(symbol, tfMin);
      const last = candles[candles.length - 1];
      if (!last) continue;
      const provider = this.alertProviders.get(key);
      const ruleStore = this.alertRuleStores.get(key);
      if (!provider || !ruleStore) continue;
      const defIds = collectDefIds(ruleStore.list());
      const prevBarTs = this.alertPumpBarTs.get(key) ?? null;
      if (prevBarTs !== null && prevBarTs !== last.ts) {
        const prev = candles[candles.length - 2];
        if (prev) {
          provider.refresh(candles, prev.c, defIds);
          engine.onCandleClose(prev);
        }
      }
      this.alertPumpBarTs.set(key, last.ts);
      provider.refresh(candles, price, defIds);
      engine.onCandleUpdate(last);
    }
    this.syncAlertStates();
  }

  /** Bat rollover con sot khi bus phat candle:close (khong co symbol). */
  private pumpAlertsOnClose(): void {
    if (this.disposed) return;
    this.syncAlertEngines();
    for (const [key, engine] of this.alertEngines) {
      const sep = key.indexOf("|");
      if (sep < 0) continue;
      const symbol = key.slice(0, sep);
      const tfLabel = key.slice(sep + 1);
      let tfMin: number;
      try {
        tfMin = timeframeToMs(tfLabel) / 60_000;
      } catch {
        continue;
      }
      const candles = this.hub.candles(symbol, tfMin);
      const last = candles[candles.length - 1];
      if (!last) continue;
      const prevBarTs = this.alertPumpBarTs.get(key) ?? null;
      if (prevBarTs === null || prevBarTs === last.ts) continue;
      const prev = candles[candles.length - 2];
      if (!prev) continue;
      const provider = this.alertProviders.get(key);
      const ruleStore = this.alertRuleStores.get(key);
      if (!provider || !ruleStore) continue;
      provider.refresh(candles, prev.c, collectDefIds(ruleStore.list()));
      engine.onCandleClose(prev);
      this.alertPumpBarTs.set(key, last.ts);
    }
    this.syncAlertStates();
  }

  /** Bus alert:pre/confirm/cancel -> Dispatcher gui di cac kenh + sync store. */
  private async onAlertBus(payload: AlertBusPayload, stage: AlertEventStage): Promise<void> {
    const store = useAppStore.getState();
    const rule = store.rules.find((r) => r.id === payload.ruleId);
    if (!rule) return;
    const entry = this.alertLog
      .list()
      .find((e) => e.ruleId === payload.ruleId && e.stage === stage && e.barTs === payload.barTs);
    if (!entry) return;
    store.recordAlertEvent({ ...entry, deliveredChannels: [...entry.deliveredChannels] });
    await this.dispatcher.dispatch(
      { ...entry, deliveredChannels: [...entry.deliveredChannels] },
      rule,
    );
    // GD8: alert:confirm -> Intent Paper (sau dispatch, khong chan luong
    // canh bao; loi chi log, khong vo app). AlertEngine khong doi.
    if (stage === "CONFIRM") {
      void this.executionService?.onAlertConfirm(payload, rule, entry.id).catch((err: unknown) => {
        console.warn("[GD8] onAlertConfirm lỗi:", err);
      });
    }
    this.syncAlertStore();
  }

  /** Dong bo nhat ky + trang thai may tu AlertEngine vao zustand store. */
  private syncAlertStore(): void {
    const store = useAppStore.getState();
    const entries = this.alertLog.list();
    store.setAlertLog([...entries].reverse());
    this.syncAlertStates();
  }

  /** Dong bo trang thai may (ARMED/PRE_ALERT/...) vao store — no-op neu khong doi. */
  private syncAlertStates(): void {
    const store = useAppStore.getState();
    for (const rule of store.rules) {
      const engine = this.alertEngines.get(`${rule.symbol}|${rule.timeframe}`);
      store.setAlertState(rule.id, engine?.stateOf(rule.id) ?? "IDLE");
    }
  }

  /** Beep WebAudio (1 tieng PRE, 2 tieng CONFIRM). Tra false neu khong bip duoc. */
  private beep(times: number): boolean {
    try {
      if (typeof window === "undefined") return false;
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return false;
      const ctx = new AC();
      const now = ctx.currentTime;
      for (let i = 0; i < times; i++) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = 880;
        const start = now + i * 0.25;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.2, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.2);
      }
      window.setTimeout(
        () => {
          void ctx.close().catch(() => undefined);
        },
        times * 250 + 300,
      );
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Windows toast qua plugin notification (Tauri 2) — TOAST THAT (tich hop
   * GD4): `@tauri-apps/plugin-notification` 2.8.1 da cai (package.json +
   * lockfile), `tauri-plugin-notification = "2"` trong Cargo.toml,
   * `.plugin(...)` trong main.rs, quyen `notification:default` trong
   * capabilities/default.json. Import TINH (khong dung import dong +
   * @vite-ignore nua: import dong giu bare specifier trong bundle
   * production nen webview khong resolve duoc, toast khong bao gio gui
   * duoc du plugin da cai). Chi goi khi chay Tauri that (isTauri());
   * tren web artifact / chua cap quyen thi tra false -> sender toast
   * throw -> Dispatcher khong tinh la delivered (khong lam gia).
   * Rust chua bien dich tren VM nay (khong co cargo): CI Windows la noi
   * kiem chung build Tauri — xem ADR-0016.
   */
  private async sendToast(title: string, body: string): Promise<boolean> {
    if (!isTauri()) return false;
    try {
      if (!(await isPermissionGranted())) {
        const permission = await requestPermission();
        if (permission !== "granted") return false;
      }
      sendNotification({ title, body });
      return true;
    } catch {
      return false;
    }
  }

  // ---- noi bo ----

  /**
   * true khi co cell dang hien cua symbol dung khung vao lenh M30/M45
   * (V11-1b §5.3, D-26: can 6000 nen M1 cho EMA200 thay vi 5000).
   */
  private entryTimeframeIsM30OrM45(symbol: string): boolean {
    const state = useAppStore.getState();
    const visible = state.cells.slice(0, state.layout);
    return visible.some(
      (cell) => cell.symbol === symbol && (cell.timeframe === "M30" || cell.timeframe === "M45"),
    );
  }

  /**
   * Nguon suy ra theo tung ma (V11-3b, D-40): luat duy nhat, khong them
   * state theo tung ma. demo -> demo tat ca; live -> live tat ca (vang
   * khong key bi chan o startSymbol, khong roi ve demo); ready -> vang/
   * bac live neu co key Twelve Data, demo neu chua co key; coin live
   * Binance ngay (khong can key).
   */
  private sourceFor(symbol: string): "demo" | "live" {
    if (this.mode === "demo") return "demo";
    if (this.mode === "live") return "live";
    if (GOLD_SYMBOLS.has(symbol)) return this.hasTwelveDataKey ? "live" : "demo";
    return "live";
  }

  private createProvider(symbol: string): IMarketDataProvider {
    if (this.sourceFor(symbol) === "demo") {
      if (!this.demoCandles) this.demoCandles = loadDemoCandles();
      // ohlcTicks (tich hop GD4): 4 tick/nen trai trong phut (+0/+15/+30/+45s)
      // de AlertEngine do duoc on dinh >= 3 tick + >= 3 giay trong cung 1
      // nen — che do 1 tick/nen cu khong bao gio PRE/CONFIRM (ADR-0015 muc 7).
      return new MemoryReplayProvider(this.demoCandles, symbol, DEMO_SPEED_MS_PER_TICK, {
        ohlcTicks: true,
      });
    }
    if (GOLD_SYMBOLS.has(symbol)) {
      // GD5 (nhom D): vang live qua Twelve Data voi key tu CredentialStore.
      // hub.start() goi provider.connect() (kiem tra key) + serverTime()
      // (dong bo dong ho NFR-07, ton 1 credit/lan start); loi thi
      // startSymbol bat va bao den do + note loi chung chung (khong kem key).
      // V11-1b §5.1 (D-29): fetch cua Twelve Data di qua hang doi credit
      // dung chung (8 credits/phut) — Binance khong throttle.
      return new TwelveDataProvider({
        apiKeyStore: createApiKeyStore(getCredentialStore()),
        fetchImpl: createThrottledFetch(fetch, this.sharedCreditQueue()),
      });
    }
    return new BinanceProvider({ symbols: [symbol] });
  }

  /** Symbol cua cac cell dang hien (theo layout). */
  private wantedSymbols(): string[] {
    const state = useAppStore.getState();
    const visible = state.cells.slice(0, state.layout);
    const out: string[] = [];
    for (const cell of visible) {
      if (!out.includes(cell.symbol)) out.push(cell.symbol);
    }
    return out;
  }

  /** Ghi chu tam dung canh bao (D-41) theo ngon ngu hien tai. */
  private alertPausedText(): string {
    return useAppStore.getState().language === "en" ? ALERT_PAUSED_NOTE_EN : ALERT_PAUSED_NOTE_VI;
  }

  private noteFor(symbol: string): string {
    // V11-3b (D-40): ma demo (ke ca vang demo trong mode ready) hien note
    // demo + ghi tam dung canh bao (D-41); khong hien note thieu key vi
    // demo la hanh vi dung, khong phai loi.
    if (this.sourceFor(symbol) === "demo") {
      return `${DEMO_NOTE} · ${this.alertPausedText()}`;
    }
    if (GOLD_SYMBOLS.has(symbol) && !this.hasTwelveDataKey) {
      return MISSING_TWELVE_DATA_KEY_NOTE;
    }
    // V11-3 §1.4: key loi (401/403) dung poll bac han — bao o cell bac
    // ngay vi nguoi dung co the khong mo tab Quyet dinh.
    if (symbol === "XAGUSD" && this.silverPollKeyError) {
      return "Key Twelve Data lỗi — poll bạc đã dừng, kiểm tra key ở Cài đặt";
    }
    // P1 (D-54): bac khong co trong goi Basic (404) — nguyen nhan goc,
    // hien truoc historyFailed (lich su bac cung 404 vi cung ly do).
    if (symbol === "XAGUSD" && this.silverPollPlanError) {
      return "Bạc không có trong gói Basic — giá bạc đứng yên, cảnh báo bạc tạm dừng";
    }
    const src = this.hub.getSourceState(symbol);
    // Hotfix WS (ADR-0050): breaker mo — bao ro "tam dung + so giay
    // con lai" o StatusBar (note nay) + Decision Panel. Trang thai
    // song (refreshSourceState chay theo timer 1s) nen so giay dem
    // nguoc theo. Uu tien hon historyFailed (trang thai ket noi
    // hien tai thang trieu chung tai lich su cu).
    if (
      src.providerStatus === "circuit-open" &&
      src.circuitState !== null &&
      src.circuitState.open &&
      src.circuitState.openedAtMs !== null
    ) {
      const remainingSec = Math.max(
        0,
        Math.ceil((src.circuitState.openedAtMs + src.circuitState.cooldownMs - Date.now()) / 1000),
      );
      return `WS tạm dừng ${remainingSec} giây — quá nhiều lần rớt liên tiếp, thử lại tự động`;
    }
    // HOTFIX #2 bo sung (ADR-0032): preload lich su that bai thi bao
    // ro cho nguoi dung thay vi im lang (hub van chay voi nen live).
    if (src.historyFailed) {
      return HISTORY_LOAD_FAILED_NOTE;
    }
    return "";
  }

  /**
   * Ghi 1 su kien chan doan vao diagnostic_events (hotfix WS, ADR-0050
   * §5.2) — ChartCell goi de log "chart-refill"/"chart-cleared";
   * event bus "diagnostic" cua Hub (ws-close) di qua persistDiagnostic.
   * KHONG bao gio throw: chan doan khong duoc lam hong luong chinh
   * (render chart / xu ly tick). detail khong chua key/secret/token.
   */
  logDiagnostic(kind: DiagnosticEventKind, detail: Record<string, unknown>): void {
    try {
      this.diagnosticEvents.record({ ts: Date.now(), kind, detail: JSON.stringify(detail) });
    } catch {
      // Bo qua lang le — chan doan that bai khong duoc vo app.
    }
  }

  /** Ghi event "diagnostic" tu Hub (ws-close) vao kho ben (kem symbol). */
  private persistDiagnostic(p: DiagnosticEventPayload): void {
    this.logDiagnostic(p.kind, { ...p.detail, symbol: p.symbol });
  }

  private refreshSourceState(symbol: string): void {
    const hubState = this.hub.getSourceState(symbol);
    let light = hubState.light;
    let latencyMs = hubState.latencyMs;
    // V11-3b: nhanh demo theo tung ma (vang demo trong mode ready dung luat
    // demo nhu che do demo toan cuc).
    if (this.sourceFor(symbol) === "demo") {
      // Demo: tick.ts la gio gia lap (fixture qua khu) nen do tre wall-clock
      // (Date.now() - tick.ts) vo nghia — luon > 1000 ms -> den vang sai.
      // Do tre demo = null (StatusBar hien "—"); den xanh khi replay dang
      // chay, vang khi da phat het fixture (du lieu cu, phat lai de xem tiep).
      latencyMs = null;
      const replay = this.replays.get(symbol);
      if (hubState.providerStatus === "down") {
        light = "red";
      } else if (
        replay !== undefined &&
        replay.getTotalTicks() > 0 &&
        replay.getEmittedCount() >= replay.getTotalTicks()
      ) {
        light = "yellow";
      } else {
        light = "green";
      }
    }
    useAppStore.getState().setSourceState(symbol, {
      light,
      latencyMs,
      providerStatus: hubState.providerStatus,
      marketClosed: hubState.marketClosed,
      note: this.noteFor(symbol),
      source: this.sourceFor(symbol),
    });
  }

  private notifyCandlesChanged(): void {
    for (const cb of [...this.candleChangedCbs]) cb();
  }

  private requestSync(): Promise<void> {
    const run = this.syncChain.then(() => this.syncNow());
    this.syncChain = run.catch(() => undefined);
    return run;
  }

  private async syncNow(): Promise<void> {
    if (this.disposed) return;
    const state = useAppStore.getState();
    const wanted = this.wantedSymbols();
    // GD5 (nhom D): key Twelve Data doi thi phai dong bo lai (mo/dong
    // nguon vang live) du sourceMode + symbol khong doi.
    const key = `${state.sourceMode}|${wanted.join(",")}|${this.hasTwelveDataKey ? "key" : "nokey"}`;
    if (key === this.lastSyncKey) return;
    this.lastSyncKey = key;
    if (state.sourceMode !== this.mode) {
      this.mode = state.sourceMode;
      for (const symbol of [...this.running.keys()]) this.stopSymbol(symbol);
    }
    for (const symbol of [...this.running.keys()]) {
      if (!wanted.includes(symbol)) this.stopSymbol(symbol);
    }
    for (const symbol of wanted) {
      if (!this.running.has(symbol)) {
        await this.startSymbol(symbol);
      }
    }
    // Vang live: lam moi note thieu key cho cac ma vang trong cell.
    // V11-3b: ca mode ready (vang demo/live doi theo key).
    if (this.mode !== "demo") {
      for (const symbol of wanted) {
        if (GOLD_SYMBOLS.has(symbol)) this.refreshSourceState(symbol);
      }
    }
  }
}

let instance: EngineHandle | null = null;

/** Tao singleton engine (goi 1 lan o main.tsx). Goi lai tra ve instance cu. */
export function createEngine(): EngineHandle {
  if (instance) return instance;
  instance = new Engine();
  return instance;
}

/** Tra singleton; throw neu chua createEngine() — nhom D dung de goi setSourceMode/replayDemo. */
export function getEngine(): EngineHandle {
  if (!instance) throw new Error("Engine chua duoc tao — goi createEngine() o main.tsx truoc");
  return instance;
}
