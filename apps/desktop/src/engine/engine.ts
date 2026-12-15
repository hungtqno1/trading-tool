import {
  CreditQueue,
  DEFAULT_CONTRACT_SPEC_MAX_AGE_MS,
  DEFAULT_PAPER_CAPITAL_USD,
  EventBus,
  HTF_LOAD_COUNT,
  HTF_TIMEFRAMES,
  InMemoryCandleStore,
  MarketDataHub,
  SILVER_POLL_INTERVAL_MS,
  ServerClock,
  SwitchableCreditUsageStore,
  SwitchableDiagnosticEventsStore,
  htfTimeframeMinutes,
  htfTimeframeMs,
  isSpecConfirmedForSizing,
  isValidContractSpec,
  migrateCandleStore,
  parseMarketSnapshotQuality,
  timeframeToMs,
  type AlertBusPayload,
  type Candle,
  type CandleStore,
  type ContractSpec,
  type DecisionEventRecord,
  type DiagnosticEventKind,
  type DiagnosticEventPayload,
  type HtfTimeframe,
  type IMarketDataProvider,
  type IndicatorDef,
  type PlanHitEventRecord,
  type TradePlanRecord,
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
import type { AlertChannel } from "@goldpulse/alerts";
import {
  AlertEngine,
  alertDirectionPhrase,
  formatAlertDistance,
  formatAlertDistancePct,
  formatAlertPrice,
  formatAlertThreshold,
  NotificationDispatcher,
  priceThresholdCondition,
  RuleStore,
  SwitchableAlertLog,
  TelegramChannel,
} from "@goldpulse/alerts";
import {
  applyRegimeCap,
  calculateScores,
  checkRiskAccountLimits,
  createDefaultStrategyConfig,
  decisionParamsOf,
  DecisionService,
  explainDecision,
  invalidationCondition,
  nearestResistanceLevelAbove,
  nearestResistanceTop,
  nearestSupportBottom,
  nearestSupportLevelBelow,
  skillCostContext,
  skillMacroContext,
  skillMarketContext,
  skillRegimeContext,
  skillRiskContext,
  thresholdsOf,
  weightsOf,
  type DecisionRunOutput,
  type DecisionSnapshot,
  type OpenPositionInput,
  type RiskAccountCheckResult,
  type RiskAccountSource,
  type ScoreCandle,
  type ScoreInput,
  type TradePlan,
} from "@goldpulse/decision";
import { detectRegime, type Regime, type RegimeInput } from "@goldpulse/regime";
import { analyzeMtf, mtfRequiredTimeframes, mtfRowFor } from "@goldpulse/mtf";
import { canUse } from "@goldpulse/licensing";
import { DEFAULT_RISK_POLICY_PAPER, VN_UTC_OFFSET_MS } from "@goldpulse/risk";
import {
  bollingerBandwidth,
  createOrderBlockZoneTracker,
  ma9Rsi,
  percentileRank,
  rvol,
  type OrderBlockZone,
  type OrderBlockZoneTracker,
} from "@goldpulse/indicators";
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
import { STRINGS } from "../i18n.js";
import { useAppStore, readPersistedSourceMode, type SourceMode } from "../store.js";
import { formatDemoDateLabel, loadDemoCandles } from "./demo-data.js";
import { openDesktopStorage, type DesktopStorage } from "./sqlite-store.js";
import type { BacktestReportStore } from "@goldpulse/backtest";
import type { DecisionPanelView } from "./decision-panel-view.js";
import { FredMacroContextSource } from "@goldpulse/market-context";
import { FredMacroService } from "./fred-macro-service.js";
import { GoldApiProvider } from "@goldpulse/providers/src/goldapi.js";
import { CoinGeckoProvider } from "@goldpulse/providers/src/coingecko.js";
import { SpotCheckService } from "./spot-check-service.js";
import { buildDiagnosticsExportJson } from "./diagnostic-export.js";
import { BinanceFundingService } from "./binance-funding-service.js";
import {
  buildPlanOverlayView,
  buildPlanStatsInput,
  findRestorableOverlayPlan,
  planOverlayEquals,
} from "./plan-overlay-view.js";
import {
  createFxMacroNewsPause,
  ExecutionService,
  parseTimeframeMinutes,
} from "./execution-service.js";
import type { AlertConfirmOutcome, ExecutionServiceDeps } from "./execution-service.js";
import { bindExecutionService, useExecutionStore } from "./executionStore.js";
import { loadLicenseState, loadSessionState } from "../licensing/licenseStore.js";
import { createTauriFetch } from "../settings/tauriHttp.js";
import { LocalTransport } from "@goldpulse/providers/src/mt5/local-transport.js";
import { Mt5LiveService } from "./mt5-live.js";
import { bindMt5LiveService, useMt5LiveStore } from "./mt5LiveStore.js";
import { TauriMt5ServerPort } from "./mt5-port.js";
import { Mt5SymbolMap } from "./mt5-symbol-map.js";
import { mt5AccountId } from "./mt5-store.js";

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

export const MISSING_TWELVE_DATA_KEY_NOTE_VI =
  "Chưa có key Twelve Data — vàng chưa lấy được dữ liệu live";
export const MISSING_TWELVE_DATA_KEY_NOTE_EN =
  "No Twelve Data key yet — gold can't fetch live data";
/** Alias giu tuong thich (test/code cu so sanh note tieng Viet). */
export const MISSING_TWELVE_DATA_KEY_NOTE = MISSING_TWELVE_DATA_KEY_NOTE_VI;
export const DEMO_NOTE_VI = "Dữ liệu mẫu (demo) — không phải giá thật";
export const DEMO_NOTE_EN = "Sample data (demo) — not real prices";
export const DEMO_NOTE = DEMO_NOTE_VI;
/**
 * V11-3b (D-41): ghi chu tam dung canh bao cho ma demo — song ngu (moi
 * theo spec §5 muc 11). Bug 2 (v0.2.1): cac note con lai cung song ngu.
 */
export const ALERT_PAUSED_NOTE_VI = "Cảnh báo tạm dừng (dữ liệu demo)";
export const ALERT_PAUSED_NOTE_EN = "Alerts paused (demo data)";
/** HOTFIX #2 bo sung (ADR-0032): preload lich su live that bai — chart chi co nen live tu luc mo app. */
export const HISTORY_LOAD_FAILED_NOTE_VI =
  "Chưa tải được lịch sử — chart chỉ có nến live từ lúc mở app; kiểm tra mạng/key rồi mở lại mã này";
export const HISTORY_LOAD_FAILED_NOTE_EN =
  "Couldn't load history — the chart only has live candles since the app opened; check network/key then reopen this symbol";
export const HISTORY_LOAD_FAILED_NOTE = HISTORY_LOAD_FAILED_NOTE_VI;
/** Ghi chu loi key / goi Basic khi poll bac (noteFor) — song ngu. */
export const SILVER_KEY_ERROR_NOTE_VI =
  "Key Twelve Data lỗi — poll bạc đã dừng, kiểm tra key ở Cài đặt";
export const SILVER_KEY_ERROR_NOTE_EN =
  "Twelve Data key error — silver polling stopped, check the key in Settings";
export const SILVER_PLAN_NOTE_VI =
  "Bạc không có trong gói Basic — giá bạc đứng yên, cảnh báo bạc tạm dừng";
export const SILVER_PLAN_NOTE_EN =
  "Silver is not in the Basic plan — silver price is frozen, silver alerts paused";
/** WS circuit-open: template, {sec} = so giay con lai. */
export const WS_CIRCUIT_NOTE_VI =
  "WS tạm dừng {sec} giây — quá nhiều lần rớt liên tiếp, thử lại tự động";
export const WS_CIRCUIT_NOTE_EN =
  "WS paused for {sec}s — too many consecutive drops, retrying automatically";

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
  /**
   * Doi nguon tai khoan rui ro (V11-4b §6, D-59): reset bo dem ngay +
   * ghi log risk_config_log; candidate PRE dang chay khong bi huy
   * (Gate danh gia lai o lan chay 1 giay tiep theo). Chi goi tu
   * Settings — khong goi truc tiep store.setRiskAccountSource.
   */
  setRiskAccountSource(source: RiskAccountSource): void;
  /** Von tu khai cho source manual (USD, > 0); ghi log manual-capital. */
  setManualCapital(capitalUsd: number): void;
  /** Von tu khai da luu (null khi chua nhap hoac storage chua mo). */
  getManualCapital(): number | null;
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
  /**
   * Xuat JSON chan doan: chi diagnostic_events (500 dong gan nhat),
   * detail da khu nhay cam — khong settings/credential/key.
   */
  exportDiagnosticsJson(): string;
  /**
   * Slice H1/D1 §10 (c) T3: retry thu cong cac khung HTF dang fail
   * cua 1 ma (nut "Tai lai lich su" o Decision Panel) — vuot ngan
   * sach tu dong. Khong throw. Xong thi refresh Decision Panel ngay.
   */
  retryFailedHtf(symbol: string): Promise<void>;
  /**
   * D-WARM-03 (T3 cho short): tai lai toan bo cac khung HTF dang
   * short cua 1 ma (nut "Tai lai lich su" khi co khung short) —
   * vuot ngan sach tu dong. Khong throw. Xong thi refresh Decision
   * Panel ngay.
   */
  reloadShortHtf(symbol: string): Promise<void>;
  /**
   * D-WARM-04 (T3 cho M1): retry thu cong lich su M1 khi preload loi
   * (nut "Tai lai lich su M1" o Decision Panel) — vuot ngan sach tu
   * dong. Khong throw. Xong thi refresh Decision Panel ngay.
   */
  retryFailedM1(symbol: string): Promise<void>;
  /** Kho luu tru dang dung: ben (SQLite) hay tam (bo nho) + ghi chu. */
  storageInfo(): { durable: boolean; note: string };
  /** Kho lich su backtest (V11-5 §4.4, buoc 9) — null truoc khi storage mo xong. */
  backtestReportStore(): BacktestReportStore | null;
  /** Phi moi vong giao dich Paper (USD/vong) — Paper Settings, V11-5 buoc 9. */
  getPaperFeePerTrade(): number;
  setPaperFeePerTrade(value: number): void;
  /** Dat lenh Paper tu Trade Plan cua quyet dinh CONFIRM (V11-5 buoc 9). */
  orderFromDecisionPlan(
    plan: TradePlan,
    symbol: string,
    entryTimeframe: string,
  ): Promise<AlertConfirmOutcome>;
  /** Service lenh Paper GD8 (null truoc khi storage mo xong). */
  executionService: ExecutionService | null;
  dispose(): void;
}

// ---- Canh bao GD4 (nhom D): noi AlertEngine + Dispatcher ----

/** Key localStorage luu phi moi vong giao dich Paper (V11-5 buoc 9). */
const PAPER_FEE_KEY = "goldpulse.paper.feePerTrade.v1";

/** Doc phi Paper da luu (mac dinh 0); gia tri luu hong -> 0, khong crash app. */
function loadPaperFeePerTrade(): number {
  try {
    if (typeof localStorage === "undefined") return 0;
    const raw = localStorage.getItem(PAPER_FEE_KEY);
    const v = raw === null ? 0 : Number(raw);
    return Number.isFinite(v) && v >= 0 ? v : 0;
  } catch {
    return 0;
  }
}

/** Nhan giai doan bus thanh nhan hien thi ngan cho popup/toast. */
/**
 * Doc chuoi i18n theo ngon ngu hien tai cua store — popup/toast khong
 * qua React nen khong dung useT(). Key thieu thi dung fallback.
 */
function engineTx(key: string, fallback: string): string {
  const lang = useAppStore.getState().language;
  const v = STRINGS[lang]?.[key];
  return v === undefined ? fallback : v;
}

function alertStageLabel(stage: AlertEventStage): string {
  if (stage === "PRE") return engineTx("alert.stagePre", "Sớm");
  if (stage === "CONFIRM") return engineTx("alert.stageConfirm", "Xác nhận");
  return engineTx("alert.stageCancel", "Hủy");
}

/**
 * Text popup ngan cho 1 event (1 dong, kem disclaimer bat buoc).
 * Dung chung cho sender popup cua Dispatcher va test wiring.
 *
 * V11-4a §2 (D-51/D-52): 2 nhanh theo event.kind (thieu kind thi mac
 * dinh "condition"):
 * - condition: "Cảnh báo điều kiện (Sớm): {tên rule} — {mã} ({khung}) @ {giá}"
 *   + PRE them " — còn {n} giây". Khong MUA/BAN.
 * - decision (co producer emitDecisionEvents, §10.3): "Thiết lập {tăng/giảm} đạt chuẩn
 *   ({giai đoạn}): {tên rule} — ..." (D-51: side Tang/Giam, khong MUA/BAN).
 *
 * Mau R5 2026-12-11 §4: rule gia-nguong (1 dieu kien price vs so) ghi
 * huong + nguong + gia hien tai + khoang cach gon; cac nhanh con lai
 * chi dinh dang so gia theo ngon ngu.
 */
export function formatAlertPopup(event: AlertEvent, rule: AlertRule): string {
  const kind = event.kind ?? "condition";
  const stage = alertStageLabel(event.stage);
  const lang = useAppStore.getState().language;
  const where = `${rule.symbol} (${rule.timeframe}) @ ${formatAlertPrice(event.price, lang)}`;
  if (kind === "decision") {
    // D-51: popup quyet dinh dung huong Tang/Giam, khong MUA/BAN.
    const sideKey = rule.side === "BUY" ? "alert.popupSideUp" : "alert.popupSideDown";
    const side = engineTx(sideKey, rule.side === "BUY" ? "tăng" : "giảm");
    return engineTx(
      "alert.popupDecision",
      "Thiết lập {side} đạt chuẩn ({stage}): {name} — {where} — Không phải khuyến nghị đầu tư.",
    )
      .replace("{side}", side)
      .replace("{stage}", stage)
      .replace("{name}", rule.name)
      .replace("{where}", where);
  }
  const remaining = event.payload?.["remainingSec"];
  const remainingPart =
    event.stage === "PRE" && typeof remaining === "number"
      ? engineTx("alert.popupRemaining", " — còn {sec} giây").replace(
          "{sec}",
          String(Math.round(remaining)),
        )
      : "";
  const priceThreshold = priceThresholdCondition(rule);
  if (priceThreshold !== null) {
    const { op, threshold } = priceThreshold;
    const diff = event.price - threshold;
    const distance = formatAlertDistance(diff, event.price, lang);
    const pct = formatAlertDistancePct(diff, threshold, lang);
    const directionKey =
      op === ">=" || op === ">"
        ? "alert.popupAboveThreshold"
        : op === "<=" || op === "<"
          ? "alert.popupBelowThreshold"
          : op === "crossAbove"
            ? "alert.popupCrossedAboveThreshold"
            : op === "crossBelow"
              ? "alert.popupCrossedBelowThreshold"
              : "alert.popupAtThreshold";
    return engineTx(
      "alert.popupPriceThreshold",
      "Cảnh báo điều kiện ({stage}): {name} — {direction} {threshold}, hiện tại {price} ({distance}; {pct}){remaining} — Không phải khuyến nghị đầu tư.",
    )
      .replace("{stage}", stage)
      .replace("{name}", rule.name)
      .replace("{direction}", engineTx(directionKey, alertDirectionPhrase(op, "vi")))
      .replace("{threshold}", formatAlertThreshold(threshold, lang))
      .replace("{price}", formatAlertPrice(event.price, lang))
      .replace("{distance}", distance)
      .replace("{pct}", pct ?? "—")
      .replace("{remaining}", remainingPart);
  }
  return engineTx(
    "alert.popupCondition",
    "Cảnh báo điều kiện ({stage}): {name} — {where}{remaining} — Không phải khuyến nghị đầu tư.",
  )
    .replace("{stage}", stage)
    .replace("{name}", rule.name)
    .replace("{where}", where)
    .replace("{remaining}", remainingPart);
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

// ---------------------------------------------------------------------------
// Decision Engine (V11-4b, ADR-0049) — helper thuan, dung chung cho driver.
// ---------------------------------------------------------------------------

/** Phut cua khung vao lenh ("M9" -> 9, "H1" -> 60, "D1" -> 1440). */
function tfMinutesOf(timeframe: string): number {
  return Math.round(timeframeToMs(timeframe) / 60_000);
}

/** Nhan khung theo phut (60 -> "H1", 240 -> "H4", 1440 -> "D1"). */
function tfLabelOf(minutes: number): string {
  if (minutes === 60) return "H1";
  if (minutes === 240) return "H4";
  if (minutes === 1440) return "D1";
  return `M${minutes}`;
}

/** So huu han hoac null (khong bao gio NaN/Infinity vao ScoreInput). */
function numOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Fingerprint O(1) cua 1 mang nen (V11-4b, hieu nang): do dai + nen
 * dau + nen giua + nen cuoi (day du OHLCV + closed). Dung de bo qua
 * IndicatorEngine.advance() khi mang nen khong doi ke tu lan goi
 * truoc — advance() chay checksum 2 lan tren toan bo nen dong nen
 * goi thua rat dat. Khong thay the checksum cua engine (checksum van
 * chay moi khi advance that su chay, va bat moi thay doi lich su ma
 * fingerprint bo sot); fingerprint chi tranh goi advance khi chac
 * chan khong co gi doi: them nen (length), nen chay doi gia tri
 * (last), cat bot (first/mid), va gap (candle:patched xoa engine).
 */
function decisionCandlesFingerprint(candles: readonly Candle[]): string {
  if (candles.length === 0) return "empty";
  const first = candles[0] as Candle;
  const mid = candles[Math.floor(candles.length / 2)] as Candle;
  const last = candles[candles.length - 1] as Candle;
  return (
    `${candles.length}|${first.ts}|${first.c}|${mid.ts}|${mid.c}|` +
    `${last.ts}|${last.o}|${last.h}|${last.l}|${last.c}|${last.v}|${last.closed === true}`
  );
}

/**
 * EMA tren 1 chuoi so (khop cong thuc ema.ts: seed = SMA(period),
 * k = 2/(period+1)). Dung cho EMA20(OBV) — OBV khong phai nen nen
 * khong qua duoc IndicatorEngine.
 *
 * `committed` = cac gia tri da dong (theo thu tu thoi gian); `live` =
 * gia tri cua nen dang chay (neu co) — ap dung 1 buoc EMA nua ma
 * khong doi trang thai. Seed lay SMA(period) cua `period` gia tri
 * dau tien trong cua so 200 gia tri gan nhat roi chay tiep — sai so
 * so voi EMA that (seed tu dau lich su) giam theo (1-k)^n, voi n=180
 * buoc thi ~1e-8, khong anh huong phep so sanh OBV > EMA20.
 * Null khi chua du `period` gia tri da dong.
 */
function emaOfSeries(
  committed: readonly (number | null)[],
  period: number,
  live: number | null,
): number | null {
  if (!Number.isInteger(period) || period < 1) return null;
  const vals: number[] = [];
  for (const v of committed) {
    if (v === null || v === undefined || !Number.isFinite(v)) continue;
    vals.push(v);
  }
  const win = vals.slice(-200);
  if (win.length < period) return null;
  const k = 2 / (period + 1);
  let ema = 0;
  for (let i = 0; i < period; i++) ema += win[i] as number;
  ema /= period;
  for (let i = period; i < win.length; i++) {
    ema = (win[i] as number) * k + ema * (1 - k);
  }
  if (live !== null && Number.isFinite(live)) {
    ema = live * k + ema * (1 - k);
  }
  return ema;
}

/** Chuoi i18n theo ngon ngu (fallback vi khi thieu key). */
function decisionStrings(lang: string): Record<string, string> {
  return lang === "en" ? STRINGS.en : STRINGS.vi;
}

/**
 * Cau giai thich F4 (§10.2, nguyen van R5) theo phia + giai doan.
 * Tra null khi khong phai PRE/CONFIRM.
 */
function decisionExplanationFor(
  side: "BUY" | "SELL",
  stage: "PRE" | "CONFIRM",
  lang: string,
): string | null {
  const key =
    stage === "PRE"
      ? side === "BUY"
        ? "decision.explanationBuyPre"
        : "decision.explanationSellPre"
      : side === "BUY"
        ? "decision.explanationBuyConfirmed"
        : "decision.explanationSellConfirmed";
  const dict = decisionStrings(lang);
  const v = dict[key];
  if (typeof v === "string" && v !== "") return v;
  const fallback = STRINGS.vi[key];
  return typeof fallback === "string" && fallback !== "" ? fallback : null;
}

/**
 * Dong giai thich duoi canh bao (R5 2026-12-06, Founder duyet huong (a):
 * giu Tang/Giam, them dong giai thich bang tieng thuong) theo phia +
 * giai doan. Tra null khi khong phai PRE/CONFIRM.
 * Giong decisionExplanationFor (F4) nhung hien NGAY DUOI tieu de thiet
 * lap, tren cac dong diem so — F4 giu nguyen o vi tri cu (duoi diem so).
 */
function decisionSetupExplainFor(
  side: "BUY" | "SELL",
  stage: "PRE" | "CONFIRM",
  lang: string,
): string | null {
  const key =
    stage === "PRE"
      ? side === "BUY"
        ? "decision.explainPreUp"
        : "decision.explainPreDown"
      : side === "BUY"
        ? "decision.explainConfirmedUp"
        : "decision.explainConfirmedDown";
  const dict = decisionStrings(lang);
  const v = dict[key];
  if (typeof v === "string" && v !== "") return v;
  const fallback = STRINGS.vi[key];
  return typeof fallback === "string" && fallback !== "" ? fallback : null;
}

/**
 * Ly do huy (tieng Viet) cho payload dispatcher — dich ma CANCEL cua
 * DecisionService sang chu R5 (decision.cancel*). Ma la tra nguyen ma.
 */
function decisionCancelReasonVi(code: string | null): string | null {
  if (code === null) return null;
  const dict = STRINGS.vi;
  const key =
    code === "SCORE_DROP"
      ? "decision.cancelScoreDrop"
      : code === "GATE_DATA"
        ? "decision.cancelGateData"
        : code === "RR_FAILED"
          ? "decision.cancelRrFailed"
          : code === "MTF_CONFLICT"
            ? "decision.cancelMtfConflict"
            : code === "RISK_DAILY_LOSS"
              ? "decision.cancelRiskDailyLoss"
              : code === "RISK_OPEN_EXPOSURE"
                ? "decision.cancelRiskOpenExposure"
                : code === "RISK_DRAWDOWN"
                  ? "decision.cancelRiskDrawdown"
                  : code === "RISK_MAX_POSITIONS"
                    ? "decision.cancelRiskMaxPositions"
                    : null;
  if (key === null) return code;
  const v = dict[key];
  return typeof v === "string" && v !== "" ? v : code;
}

/** Nhan tai khoan rui ro (R5 §2.4, nguyen van) theo nguon. */
function riskAccountLabel(source: RiskAccountSource, lang: string): string {
  const dict = decisionStrings(lang);
  const key =
    source === "paper"
      ? "risk.sourcePaper"
      : source === "manual"
        ? "risk.sourceManual"
        : source === "mt5"
          ? "risk.sourceMt5"
          : "risk.sourceNone";
  const v = dict[key];
  if (typeof v === "string" && v !== "") return v;
  const fallback = STRINGS.vi[key];
  return typeof fallback === "string" && fallback !== "" ? fallback : source;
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
  // --- Throttle chong bao hoa main thread khi replay demo nhanh (Bug 1, v0.2.1) ---
  /** Moc refreshDecisionPanels gan nhat do nen dong kich (guard 1000 ms). */
  private lastDecisionRefreshMs = 0;
  /** Moc setWatchTick gan nhat theo symbol (guard 200 ms/symbol). */
  private readonly lastWatchTickMs = new Map<string, number>();
  /** Moc emit onCandlesChanged gan nhat (guard 100 ms) + timer trailing. */
  private lastCandlesChangedMs = 0;
  private candlesChangedTrailing: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  // --- Decision Engine (V11-4b, ADR-0049) ---
  /** Cau hinh chien luoc duy nhat o desktop: mac dinh v1.2.0 (chua co UI sua weights/thresholds — xem ADR-0049). */
  private readonly decisionConfig = createDefaultStrategyConfig(
    "default",
    "Mặc định v1.2.0",
    Date.now(),
  );
  private readonly decisionService = new DecisionService(this.decisionConfig);
  /** IndicatorEngine rieng cua driver, theo `${symbol}|${tf}|${defId}|${paramsJson}`. */
  private readonly decisionEngines = new Map<string, IndicatorEngine>();
  /** Fingerprint mang nen o lan advance gan nhat cua tung engine (xem decisionCandlesFingerprint). */
  private readonly decisionEngineFingerprints = new Map<string, string>();
  /** Chuoi diem cua tung engine (cap 600 diem moi nhat) — dung cho percentile + OBV EMA20 + MACD prev. */
  private readonly decisionEngineSeries = new Map<
    string,
    { time: number; closed: boolean; values: Record<string, number | null> }[]
  >();
  /** Rule gia cua Dispatcher cho decision events, theo `${symbol}|${tf}|${side}` (khong ghi vao store). */
  private readonly decisionRules = new Map<string, AlertRule>();
  /** Moc dong (ts + tfMs) cua nen vao lenh da dong gan nhat ma driver da thay, theo `${symbol}|${tf}`. */
  private readonly decisionLastClosedTs = new Map<string, number>();
  /** Ket qua lan chay Decision gan nhat theo symbol (panel doc). */
  private readonly decisionLastRun = new Map<
    string,
    {
      output: DecisionRunOutput;
      entryTfMinutes: number;
      setupRegime: Regime | null;
      trendRegime: Regime | null;
      mtfConflict: { tfLabel: string; dir: "up" | "down"; side: "BUY" | "SELL" } | null;
      hysteresisApplied: boolean;
      explanation: string | null;
      /** Dong giai thich duoi canh bao (R5 2026-12-06, huong (a)) — hien ngay duoi tieu de thiet lap; null khi khong co. */
      setupExplain: string | null;
      /**
       * AI-ADV giai doan A (§2.2): DecisionSnapshot cua lan chay nay
       * (xay tu ket qua run + field da co — xem runDecisionInner) de
       * buildDecisionPanelView goi explainDecision; null khi khong co
       * du lieu chat luong (quality null) de lap snapshot.
       */
      snapshot: DecisionSnapshot | null;
    }
  >();
  /** Cache regime HTF theo `${symbol}|${tf}` — tinh lai chi khi nen HTF dong moi (thiet ke §2). */
  private readonly decisionHtfRegime = new Map<string, { closeTs: number; regime: Regime }>();
  /** Tracker vung order-block tang dan theo `${symbol}|${tf}` (D-57) — chi step nen moi, khong replay lich su (xem order-block.ts). */
  private readonly decisionZoneTrackers = new Map<string, OrderBlockZoneTracker>();
  /**
   * true khi Hub vua va gap (candle:patched) — nen cu da doi gia tri
   * nen tracker phai reset + replay o lan goi sau (neu khong, vung
   * tinh tu nen cu se sai).
   */
  private decisionZonesDirty = false;
  /** Dinh von (peak equity) da thay theo nguon — ghi DB chi khi dinh moi tang. */
  private readonly decisionRiskPeak = new Map<string, number>();
  /** Records/plan chua ghi duoc vi storage chua mo (flush o initStorage). */
  private readonly decisionPendingRecords: DecisionEventRecord[] = [];
  private readonly decisionPendingPlans: TradePlanRecord[] = [];
  private readonly decisionPendingHitEvents: PlanHitEventRecord[] = [];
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
  /** Dich vu live MT5 S3 (tao sau ExecutionService — can store + context). */
  mt5LiveService: Mt5LiveService | null = null;
  /** Deps cua ExecutionService — giu tham chieu de cap nhat paperFeePerTrade tai cho (buoc 9). */
  private executionServiceDeps: ExecutionServiceDeps | null = null;
  /** Phi moi vong giao dich Paper (USD/vong) — Paper Settings, V11-5 buoc 9; mac dinh 0. */
  private paperFeePerTrade = loadPaperFeePerTrade();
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
  /** SRC-MAP lat 1 (FRED): poll boi canh vi mo 4 req/ngay, cache snapshot. */
  private readonly fredMacro: FredMacroService;
  /** SRC-MAP lat 2: doi chieu spot goldApi/CoinGecko, canh bao lech nguon. */
  private readonly spotCheck: SpotCheckService;
  /** SRC-MAP lat 5: funding/OI Binance mo ta, poll 5 phut. */
  private readonly binanceFunding: BinanceFundingService;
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
      // Telegram (slice telegram-tauri-fetch): POST JSON qua browser fetch
      // cua WebView2 bi preflight CORS chan (api.telegram.org tra 501 cho
      // OPTIONS) nen gui that bai im lang; chay trong Tauri thi di qua
      // Rust http_fetch (khong chiu CORS), web thi giu fetch trinh duyet.
      fetchImpl: isTauriRuntime() ? createTauriFetch() : fetch,
    });
    this.dispatcher = new NotificationDispatcher({
      senders: {
        popup: (e) => {
          const store = useAppStore.getState();
          // V11-4b: rule gia cua Decision khong co trong store —
          // fallback vao decisionRules (chi dung de dinh dang + gui).
          const rule =
            store.rules.find((r) => r.id === e.ruleId) ?? this.decisionRules.get(e.ruleId);
          if (!rule) throw new Error("rule not found");
          // V11-3 §4.4: popup canh bao dieu kien = xanh (kind "condition");
          // V11-4b: decision PRE = vang (kind "decision").
          store.setNotice(
            formatAlertPopup(e, rule),
            e.kind === "decision" ? "decision" : "condition",
          );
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
          // V11-4b: fallback rule gia cua Decision nhu popup.
          const rule =
            store.rules.find((r) => r.id === e.ruleId) ?? this.decisionRules.get(e.ruleId);
          if (!rule) throw new Error("rule not found");
          const ok = await this.sendToast(
            engineTx("alert.toastTitle", "GoldPulse — Cảnh báo {stage}").replace(
              "{stage}",
              alertStageLabel(e.stage),
            ),
            this.dispatcher.formatText(e, rule),
          );
          if (!ok) throw new Error("toast unavailable");
        },
        telegram: this.telegramChannel,
      },
      log: this.alertLog,
      // Mau text R5 2026-12-11 §6: Telegram/toast theo ngon ngu app
      // tai thoi diem gui (doc store nhu popup sender).
      language: () => useAppStore.getState().language,
      // Telegram (slice telegram-tauri-fetch): gui loi thi ghi diagnostic
      // (chi channel + retryable — KHONG ghi token/chatId/noi dung tin)
      // thay vi nuot im lang nhu truoc.
      onChannelError: (channel, info) => {
        if (channel === "telegram") {
          this.logDiagnostic("telegram-send-failed", {
            channel,
            retryable: info.retryable,
          });
        }
      },
    });

    // Canh bao he thong SRC-MAP (so lieu moi FRED, lech nguon spot):
    // popup notice + TelegramChannel.send truc tiep, khong qua
    // Dispatcher rule-based, khong ghi nhat ky canh bao dieu kien.
    const notifySystem = (text: string): void => {
      useAppStore.getState().setNotice(text, "info");
      void this.telegramChannel
        .send(text)
        .then((r) => {
          if (!r.ok && r.retryable) {
            this.logDiagnostic("telegram-send-failed", {
              channel: "telegram",
              retryable: r.retryable,
            });
          }
        })
        .catch(() => {
          // Gui Telegram loi khong duoc lam hong engine (D-SRC-03).
        });
    };

    // SRC-MAP lat 1 (phan FRED, R3 §3.2): nguon vi mo FRED — key qua
    // ApiKeyStore, fetch qua Tauri khi chay desktop (CORS, nhu Telegram).
    // Poll 1 lan/ngay/series o FredMacroService; loi/khong key thi an
    // the, khong chan engine (D-SRC-03).
    this.fredMacro = new FredMacroService({
      source: new FredMacroContextSource({
        apiKeyStore: createApiKeyStore(getCredentialStore()),
        fetchImpl: isTauriRuntime() ? createTauriFetch() : fetch,
      }),
      hasKey: async () => (await getCredentialStore().get("fred")) !== null,
      language: () => useAppStore.getState().language,
      notify: notifySystem,
    });

    // SRC-MAP lat 2 (R3 §3.3/§3.4): doi chieu spot goldApi.dev
    // (vang/bac, 60s, chi khi live + symbol mo + thi truong mo + co
    // key) va CoinGecko (BTC/ETH, 5 phut, key Demo tuy chon). Provider
    // tao moi moi lan poll de key vua doi o Cai dat co hieu luc ngay;
    // fetch qua Tauri khi chay desktop (CORS). Bac: nguon chinh chet
    // han (404 goi Basic / key loi) thi mainPrice null -> khong poll,
    // khong hien dong bac (khong so voi gia cu).
    this.spotCheck = new SpotCheckService({
      fetchMetalSpot: (symbol) =>
        new GoldApiProvider({
          apiKeyStore: createApiKeyStore(getCredentialStore()),
          fetchImpl: isTauriRuntime() ? createTauriFetch() : fetch,
        }).fetchSpot(symbol),
      fetchCryptoSpot: (symbols) =>
        new CoinGeckoProvider({
          apiKeyStore: createApiKeyStore(getCredentialStore()),
          fetchImpl: isTauriRuntime() ? createTauriFetch() : fetch,
        }).fetchSpot(symbols),
      hasGoldApiKey: async () => (await getCredentialStore().get("goldapi")) !== null,
      wantedSymbols: () => this.wantedSymbols(),
      context: (symbol) => ({
        live: this.sourceFor(symbol) === "live" && this.running.has(symbol),
        marketOpen: this.hub.marketStatus(symbol, this.clock.now()) === "open",
        mainPrice:
          symbol === "XAGUSD" && (this.silverPollPlanError || this.silverPollKeyError)
            ? null
            : (this.lastTickPrice.get(symbol) ?? this.lastM1Close(symbol)),
      }),
      language: () => useAppStore.getState().language,
      notify: notifySystem,
    });

    // SRC-MAP lat 5 (R3 §3.7): funding + open interest Binance
    // futures, API cong khai khong key, poll 5 phut chi khi
    // BTC/ETH/vang dang mo + live. Mo ta thuan — khong vao diem
    // so/cong/canh bao. Dieu khoan: dung ca nhan truoc, truoc khi
    // ban thuong mai phai co giay phep Binance hoac go/gate muc
    // nay (Founder 2026-12-13). Fetch qua Tauri khi desktop (CORS).
    this.binanceFunding = new BinanceFundingService({
      fetchImpl: isTauriRuntime() ? createTauriFetch() : fetch,
      wantedSymbols: () => this.wantedSymbols(),
      isLive: (symbol) => this.sourceFor(symbol) === "live" && this.running.has(symbol),
    });

    this.unsubscribes.push(
      this.bus.on("tick", (t) => {
        // Bug 1 (v0.2.1): replay demo phat 83 tick/giay; setWatchTick moi
        // tick -> RightPanel (subscribe ca store, khong selector) re-render
        // lien tuc. Gia hien thi khong can nhanh hon 5 lan/giay (chi hien
        // thi: watchlist + gia tick o AlertDialog + fallback snapshot).
        const now = Date.now();
        const last = this.lastWatchTickMs.get(t.symbol) ?? -Infinity;
        if (now - last >= 200) {
          this.lastWatchTickMs.set(t.symbol, now);
          useAppStore.getState().setWatchTick(t.symbol, t.last, t.ts);
        }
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
      this.bus.on("candle:patched", () => {
        this.notifyCandlesChanged();
        // V11-4b: Hub vua va gap — nen cu da doi gia tri: tracker
        // order-block phai reset + replay, cache regime HTF phai xoa
        // (ts HTF dong gan nhat suy tu nen M1 co the khong con dung).
        this.decisionZonesDirty = true;
        this.decisionHtfRegime.clear();
        // V11-4b: lich su nen da doi — engine chi bao phai replay tu
        // dau (fingerprint cu khong con dung; xoa ca series cache).
        this.decisionEngines.clear();
        this.decisionEngineSeries.clear();
        this.decisionEngineFingerprints.clear();
      }),
      // V11-3 §4.2: nen dong -> lam moi Decision Panel (cung timer 1s).
      this.bus.on("candle:close", () => this.refreshDecisionPanelsThrottled()),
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
      // SRC-MAP lat 2: doi chieu spot tu gate chu ky trong service.
      void this.spotCheck.tick();
      // SRC-MAP lat 5: funding/OI tu gate chu ky trong service.
      void this.binanceFunding.tick();
      // V11-3 §4.2: lam moi Decision Panel 1 lan/giay (khong can tick-by-tick).
      this.refreshDecisionPanels();
    }, 1000);

    // GD6 (nhom C): mo kho ben SQLite (bat dong bo, fallback bo nho
    // neu loi — khong chan khoi dong engine).
    void this.initStorage();
    // GD5 (nhom D): kiem tra key Twelve Data luc khoi dong de note
    // thieu key chinh xac ngay tu dau (khong doi toi luc startSymbol).
    void this.refreshCredentialStatus();
    // SRC-MAP lat 1 (FRED): fetch luc start + timer ngay (khong chan
    // khoi dong; chua co key thi service tu bo qua, khong goi mang).
    this.fredMacro.start();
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
    // S3 PR C: dich vu live MT5 (sau ExecutionService — can store + context).
    this.initMt5Live();
    // V11-4b: tao dong risk_accounts mac dinh + ghi cac decision_events
    // da cho doi tu truoc khi storage mo xong.
    this.ensureRiskAccountRows();
    this.flushPendingDecisionRecords();
    // TPO §4.2: khoi phuc overlay ACTIVE tu DB (sau khi flush xong).
    this.restorePlanOverlays();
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
    const deps: ExecutionServiceDeps = {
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
      // V11-5 §8.1: phi moi vong Paper tu Paper Settings (buoc 9) —
      // mac dinh 0; doi qua setPaperFeePerTrade (cap nhat deps tai cho).
      paperFeePerTrade: this.paperFeePerTrade,
      // V11-5 §8.3: Trade Plan D-63 theo decisionId (de tinh followedPlan
      // luc dong lenh Paper).
      getTradePlanByDecisionId: (decisionId) => {
        const plans = this.storage?.decisionEvents?.listTradePlansByDecision(decisionId) ?? [];
        const p = plans[0];
        return p === undefined ? null : { entry: p.entry, sl: p.sl, tp1: p.tp1, size: p.size };
      },
      // S3 PR C: mode + context live (doc tu Mt5LiveService khi co;
      // chua co -> mac dinh PAPER / null, fail-closed o service).
      getTradingMode: () => this.mt5LiveService?.getMode() ?? "PAPER",
      getLiveContext: () => this.mt5LiveService?.getLiveOrderContext() ?? null,
    };
    this.executionServiceDeps = deps;
    const service = new ExecutionService(deps);
    service.init();
    service.start();
    bindExecutionService(service);
    this.executionService = service;
  }

  /**
   * Tao Mt5LiveService S3 (1 lan, sau khi storage + ExecutionService
   * mo xong). Port Tauri that; chay web (khong co Tauri) thi invoke
   * that bai khi start server — UI hien loi, khong vo app.
   */
  private initMt5Live(): void {
    const storage = this.storage;
    if (storage === null || this.mt5LiveService !== null) return;
    const port = new TauriMt5ServerPort();
    const transport = new LocalTransport(port);
    const symbolMap = new Mt5SymbolMap({
      store: storage.mt5,
      specStore: storage.contractSpecs,
      transport,
    });
    const service = new Mt5LiveService({
      port,
      transport,
      store: storage.mt5,
      executionStore: storage.execution,
      specStore: storage.contractSpecs,
      symbolMap,
      logDiagnostic: (kind, detail) => {
        this.logDiagnostic(kind, detail);
      },
      logRiskEvent: (kind, detail, actor) => {
        try {
          storage.execution.logRiskEvent(kind, JSON.stringify(detail), actor);
        } catch {
          // Bo qua — log that bai khong duoc vo luong live.
        }
      },
      invokeTauri: async (cmd, args) => {
        const { invoke } = await import("@tauri-apps/api/core");
        return invoke(cmd, args);
      },
      isKillSwitchOn: () => this.killSwitchOn,
      getSessionRole: () => loadSessionState().role,
      onSnapshot: () => {
        const s = this.mt5LiveService;
        if (s === null) return;
        const status = s.getStatus();
        const account = status.liveAccount;
        const unlock =
          account === null ? null : s.getUnlockState(mt5AccountId(account.login, account.server));
        useMt5LiveStore.getState().applyStatus(status, unlock, s.getChecklist());
      },
    });
    service.start();
    // Chi dang ky listen Tauri khi chay desktop that — chay web/test
    // Node (khong co window) thi @tauri-apps/api/event listen se
    // throw; port van dung duoc o muc state (mode/unlock), chi khong
    // noi EA. Catch de loi listen khong thanh unhandled rejection.
    if (isTauriRuntime()) {
      void port.start().catch(() => undefined);
    }
    bindMt5LiveService(service);
    this.mt5LiveService = service;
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
        // D-WARM-03: khung tai xong ma thieu (< 600), khong loi.
        short: w?.short ?? false,
        shortRetryPending: w?.shortRetryPending ?? false,
        lastError: w?.lastError ?? null,
      };
    });
    const warmupRetrying = running ? this.hub.htfRetryInFlight(symbol) : false;
    // D-WARM-04: lich su M1 preload loi (de Decision tab hien note +
    // nut tai lai) + M1 dang retry (de disable nut) + con luot tu thu
    // dang cho/chay (de chon cau note — R5 §4).
    const historyFailed = src.historyFailed;
    const m1Retrying = running ? this.hub.m1RetryInFlight(symbol) : false;
    const m1AutoRetryPending = running ? this.hub.m1AutoRetryPending(symbol) : false;
    const usage = this.hub.creditUsage(now);
    const execState = useExecutionStore.getState();
    const paperPolicy = execState.policies?.PAPER ?? null;
    // V11-6 §2.3: spread/ATR khung vao lenh (ATR tu indicatorSnapshot;
    // hub.dataQuality khong nhan ATR nen spreadAbnormal luon false
    // trong production — tinh ti le o day thay vi sua hub).
    const entryTfMin = parseTimeframeMinutes(entryTimeframe);
    const entryAtr =
      running && entryTfMin !== null
        ? (this.indicatorSnapshot(symbol, entryTfMin)?.atr14 ?? null)
        : null;
    const spec = this.hub.contractSpec(symbol);
    const usableSpec = this.hub.usableContractSpec(symbol, now);
    // V11-4b: ket qua Decision lan chay gan nhat (runDecision da chay
    // truoc khi build view — xem refreshDecisionPanels).
    const lastRun = this.decisionLastRun.get(symbol);
    // AI-ADV giai doan A: trang thai tai khoan rui ro — dung chung cho
    // muc riskAccount + skill S2 (chi goi 1 lan / lan build view).
    const riskState = this.decisionRiskState(symbol, now);
    // V11-6 §2.3: so vi the dang mo cung huong voi quyet dinh hien tai.
    const decisionSide =
      lastRun?.output.result.decision === "BUY" || lastRun?.output.result.decision === "SELL"
        ? lastRun.output.result.decision
        : null;
    const openPositionsSameDirection =
      decisionSide === null
        ? 0
        : execState.positions.filter((p) => p.closedAt === null && p.side === decisionSide).length;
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
      // V11-4b: dien cac truong Decision tu lan chay gan nhat
      // (decisionLastRun); chua chay thi WAIT + null (khong mock).
      decision: lastRun?.output.result.decision ?? "WAIT",
      buyScore: lastRun?.output.result.buyScore ?? null,
      sellScore: lastRun?.output.result.sellScore ?? null,
      breakdownBuy: lastRun?.output.result.breakdownBuy ?? null,
      breakdownSell: lastRun?.output.result.breakdownSell ?? null,
      breakdownAllowed: this.isProFull(),
      applicableGroups: lastRun?.output.result.applicableGroups ?? [],
      regime: {
        entry: lastRun?.output.result.regime ?? null,
        setup: lastRun?.setupRegime ?? null,
        trend: lastRun?.trendRegime ?? null,
      },
      reasons: lastRun?.output.result.reasons ?? [],
      invalidation: lastRun?.output.result.invalidation ?? null,
      tradePlan: lastRun?.output.plan ?? null,
      explanation: lastRun?.explanation ?? null,
      // AI-ADV giai doan A (§2.2 + §2.4): dong AI giai thich + skill
      // S1–S4 — gop tu snapshot lan chay gan nhat + field da tinh san.
      // Null khi chua co lan chay / khong lap duoc snapshot.
      aiExplanation: (() => {
        const snap = lastRun?.snapshot ?? null;
        if (snap === null) return null;
        const lang = store.language;
        const aiPlan = lastRun?.output.plan ?? null;
        return [
          ...explainDecision(snap, aiPlan, lang),
          ...skillRegimeContext({
            entry: lastRun?.output.result.regime ?? null,
            setup: lastRun?.setupRegime ?? null,
            trend: lastRun?.trendRegime ?? null,
            decision: snap.decision,
            lang,
          }),
          ...skillRiskContext({
            riskPct: paperPolicy?.riskPct ?? riskState.riskPct,
            dailyLossLimitPct: paperPolicy?.dailyLossLimitPct ?? 0.02,
            drawdownLimitPct: paperPolicy?.maxDrawdownPct ?? 0.1,
            maxOpenPositions: paperPolicy?.maxOpenPositions ?? 3,
            dailyLossPctUsed: riskState.risk?.dailyLossPctUsed ?? null,
            openRiskPct: riskState.risk?.openRiskPct ?? null,
            drawdownPct: riskState.risk?.drawdownPct ?? null,
            openPositionsCount: execState.positions.filter((p) => p.closedAt === null).length,
            plan: aiPlan,
            equity: riskState.equity,
            lang,
          }),
          // S3: giai doan A chua co luong su kien kinh te da xac minh
          // (events rong — xem O-AI-7 o ADR-0057); chi co dong phien.
          ...skillMarketContext({ nowMs: now, events: [], lang }),
          // S6 (SRC-MAP lat 1, FRED): dong so vi mo mo ta thuan; chua
          // co snapshot (khong key/loi) thi skill tra [] — khong bia so.
          ...skillMacroContext({
            treasury10y: this.fredMacro.current()?.treasury10y ?? null,
            cpi12m: this.fredMacro.current()?.cpi12m ?? null,
            lang,
          }),
          ...skillCostContext({ plan: aiPlan, lang }),
        ];
      })(),
      setupExplain: lastRun?.setupExplain ?? null,
      setupState:
        lastRun === undefined
          ? "NONE"
          : lastRun.output.machineState === "PRE"
            ? "PRE"
            : lastRun.output.machineState === "CONFIRMED"
              ? "CONFIRMED"
              : "NONE",
      hysteresisApplied: lastRun?.hysteresisApplied ?? false,
      mtfConflict: lastRun?.mtfConflict ?? null,
      riskAccount: {
        source: riskState.source,
        label: riskState.label,
        warning: riskState.warning,
        enforced: riskState.enforced,
      },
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
              spreadAtrRatio:
                quality.spread === null || entryAtr === null || entryAtr === 0
                  ? null
                  : quality.spread / entryAtr,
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
      warmupRetrying,
      historyFailed,
      m1Retrying,
      m1AutoRetryPending,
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
              drawdownLimitPct: paperPolicy.maxDrawdownPct ?? 0.1,
              maxOpenPositions: paperPolicy.maxOpenPositions,
              newsPauseMin: paperPolicy.newsPauseMin,
              killSwitchOn: execState.killSwitchOn,
            },
      openPositionsSameDirection,
      // SRC-MAP lat 1 (FRED): the Boi canh vi mo doc tu cache poll;
      // null (chua co key/loi/429) -> panel an the (D-SRC-03).
      macro: this.fredMacro.current(),
      // SRC-MAP lat 2: dong doi chieu spot cua ma dang xem doc tu
      // cache poll; null (demo/dong/thieu key/loi) -> an (D-SRC-03).
      spotCheck: this.spotCheck.current(symbol),
      // SRC-MAP lat 5: funding/OI doc tu cache poll; rong -> an muc.
      fundingOi: this.binanceFunding.current(),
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

  // ==========================================================================
  // Decision Engine driver (V11-4b, ADR-0049 §10)
  // ==========================================================================

  /** D-22: staleMs cho AlertEngine lay tu StrategyConfig (thay defaultPreStaleMs). */
  private decisionStaleMsFor(symbol: string): number {
    const params = decisionParamsOf(this.decisionConfig);
    return GOLD_SYMBOLS.has(symbol) ? params.preStaleMs.gold : params.preStaleMs.crypto;
  }

  /**
   * "Pro Full" theo D-64: khong co feature decision.* trong licensing
   * (khong duoc sua packages/licensing) nen dung "scanner.realtime" —
   * feature Pro Full hien co — lam dai dien. Khi tach tang
   * pro-execution/pro-full o v2.0 GĐ1 (Q2) thi thay bang feature
   * decision rieng. Day la phep doc quyen chi hien thi/cuong che
   * (khong phai hanh dong dat lenh) nen khong ghi audit; cong rui ro
   * van ap dung cho ca admin (GD7: admin bypass license, khong
   * bypass cong rui ro/an toan).
   */
  private isProFull(): boolean {
    try {
      return canUse("scanner.realtime", loadLicenseState(), loadSessionState(), Date.now()).allowed;
    } catch {
      return false;
    }
  }

  /**
   * Chuoi diem cua 1 chi bao cho 1 ma/khung (tang dan, cache theo
   * engine). advance() chi tra diem moi/thay doi nen driver giu lai
   * chuoi (cap 600 diem) de tinh percentile, OBV EMA20, MACD prev.
   */
  private decisionIndicatorSeries(
    symbol: string,
    tfMinutes: number,
    defId: string,
    params: Record<string, number | string>,
    candles: readonly Candle[],
  ): { time: number; closed: boolean; values: Record<string, number | null> }[] {
    const key = `${symbol}|${tfMinutes}|${defId}|${JSON.stringify(params)}`;
    const def = getDef(defId) as unknown as
      IndicatorDef<Record<string, number | string>> | undefined;
    if (!def) return [];
    // Fingerprint O(1) cua mang nen: neu giong lan advance truoc thi
    // bo qua advance() (advance chay checksum 2 lan tren toan bo nen
    // dong — dat nhat khi runDecision goi cung engine 2 lan / lan chay:
    // regime inputs roi khoi chi bao). An toan vi lich su chi doi bang
    // 3 cach: them nen moi (length doi), nen chay doi gia tri (last
    // doi), va gap (candle:patched — xoa engine, xem subscription).
    // Cat bot lich su doi firstTs/mid; doi khung/ma doi key.
    const cachedSeries = this.decisionEngineSeries.get(key);
    const fp = decisionCandlesFingerprint(candles);
    if (cachedSeries !== undefined && this.decisionEngineFingerprints.get(key) === fp) {
      return cachedSeries;
    }
    let engine = this.decisionEngines.get(key);
    if (!engine) {
      engine = createIndicatorEngine(def, { ...params });
      this.decisionEngines.set(key, engine);
    }
    const { points } = engine.advance(candles);
    this.decisionEngineFingerprints.set(key, fp);
    // closed cua 1 diem suy truc tiep tu nen cuoi: diem chi co the la
    // nen chay (time == ts nen cuoi + chua dong -> closed=false) hoac
    // nen da dong (closed=true) — khong can Map tra cuu O(n) nhu truoc
    // (xay Map 1440 entry moi lan goi chi de tra 1-2 diem la phan lon
    // chi phi merge: do duoc 4,1s / 21376 lan goi).
    const lastCandle = candles.length > 0 ? (candles[candles.length - 1] as Candle) : null;
    let series = this.decisionEngineSeries.get(key) ?? [];
    for (const p of points) {
      const closed =
        lastCandle !== null && p.time === lastCandle.ts ? lastCandle.closed === true : true;
      const last = series[series.length - 1];
      if (last !== undefined && last.time === p.time) {
        last.values = { ...p.values };
        last.closed = closed;
      } else {
        series.push({ time: p.time, closed, values: { ...p.values } });
      }
    }
    // Lich su bi cat bot (doi khung/ma, patch) -> bo diem cu hon nen dau tien.
    // Chi filter khi that su co diem cu (truoc day filter 600 diem moi lan goi).
    const firstTs = candles.length > 0 ? (candles[0] as Candle).ts : null;
    if (firstTs !== null && series.length > 0 && (series[0] as { time: number }).time < firstTs) {
      series = series.filter((p) => p.time >= firstTs);
    }
    if (series.length > 600) series = series.slice(-600);
    this.decisionEngineSeries.set(key, series);
    return series;
  }

  private decisionSeriesLastValue(
    series: readonly { values: Record<string, number | null> }[],
    outputKey: string,
  ): number | null {
    const last = series[series.length - 1];
    if (!last) return null;
    return numOrNull(last.values[outputKey]);
  }

  private decisionSeriesValues(
    series: readonly { values: Record<string, number | null> }[],
    outputKey: string,
  ): (number | null)[] {
    return series.map((p) => numOrNull(p.values[outputKey]));
  }

  private decisionIndicatorValue(
    symbol: string,
    tfMinutes: number,
    defId: string,
    params: Record<string, number | string>,
    candles: readonly Candle[],
    outputKey: string,
  ): number | null {
    const series = this.decisionIndicatorSeries(symbol, tfMinutes, defId, params, candles);
    return this.decisionSeriesLastValue(series, outputKey);
  }

  /**
   * Dau vao Regime detector cho 1 khung (entry hoac HTF). `close` la
   * gia dong cua nen DA DONG gan nhat (khong phai gia live).
   */
  private decisionRegimeInputs(
    symbol: string,
    tfMinutes: number,
    candles: readonly Candle[],
    close: number | null,
    spread: number | null,
  ): {
    regime: Regime;
    confidence: number | null;
    atr14: number | null;
  } {
    const ema50 = this.decisionIndicatorValue(
      symbol,
      tfMinutes,
      "ema",
      { period: 50 },
      candles,
      "value",
    );
    const ema200 = this.decisionIndicatorValue(
      symbol,
      tfMinutes,
      "ema",
      { period: 200 },
      candles,
      "value",
    );
    const adxSeries = this.decisionIndicatorSeries(
      symbol,
      tfMinutes,
      "adx",
      { period: 14, threshold: 20 },
      candles,
    );
    const adx14 = this.decisionSeriesLastValue(adxSeries, "adx");
    const diPlus = this.decisionSeriesLastValue(adxSeries, "plusDi");
    const diMinus = this.decisionSeriesLastValue(adxSeries, "minusDi");
    const atrSeries = this.decisionIndicatorSeries(
      symbol,
      tfMinutes,
      "atr",
      { period: 14 },
      candles,
    );
    const atr14 = this.decisionSeriesLastValue(atrSeries, "value");
    const atrPercentile = percentileRank(this.decisionSeriesValues(atrSeries, "value"), 100);
    const bbSeries = this.decisionIndicatorSeries(
      symbol,
      tfMinutes,
      "bollinger",
      { period: 20, stdDev: 2 },
      candles,
    );
    const bbBandwidths = bbSeries.map((p) =>
      bollingerBandwidth(
        numOrNull(p.values["upper"]),
        numOrNull(p.values["middle"]),
        numOrNull(p.values["lower"]),
      ),
    );
    const bbPercentile = percentileRank(bbBandwidths, 100);
    const input: RegimeInput = {
      close,
      ema50,
      ema200,
      adx14,
      diPlus,
      diMinus,
      atrPercentile,
      bollingerBandwidthPercentile: bbPercentile,
      spread,
      atr14,
    };
    const { regime, confidence } = detectRegime(input);
    return { regime, confidence, atr14 };
  }

  /** Regime 1 khung HTF — tinh lai chi khi nen HTF dong moi (thiet ke §2). */
  private decisionHtfRegimeFor(
    symbol: string,
    tfMinutes: number,
    spread: number | null,
    /** Cuoi nen vao lenh dong gan nhat (ts + do dai khung vao lenh). */
    closedThroughMs: number,
  ): Regime | null {
    const key = `${symbol}|${tfMinutes}`;
    const tfMs = tfMinutes * 60_000;
    // Nen HTF dong gan nhat: bucket truoc bucket chua dong hien tai.
    // Tap nen HTF dong chi doi khi 1 nen HTF dong moi nen neu ts nay
    // trung cache thi tra ngay, KHONG aggregate Hub (hub.candles gop
    // toan bo M1 moi lan goi — 2 lan / runDecision). Dung khi bucket
    // HTF can lich epoch (Hub gop theo epoch) va M1 lien tuc; nen cu
    // bi va (candle:patched) thi cache da bi xoa (xem subscription).
    const lastHtfCloseTs = Math.floor(closedThroughMs / tfMs) * tfMs - tfMs;
    const cached = this.decisionHtfRegime.get(key);
    if (lastHtfCloseTs > 0 && cached && cached.closeTs === lastHtfCloseTs) {
      return cached.regime;
    }
    const candles = this.hub.candles(symbol, tfMinutes).filter((c) => c.closed === true);
    if (candles.length === 0) return null;
    const last = candles[candles.length - 1] as Candle;
    if (cached && cached.closeTs === last.ts) return cached.regime;
    const { regime } = this.decisionRegimeInputs(symbol, tfMinutes, candles, last.c, spread);
    this.decisionHtfRegime.set(key, { closeTs: last.ts, regime });
    return regime;
  }

  /**
   * Vung order-block (D-57) — tracker tang dan: chi step nen dong moi
   * ke tu lan goi truoc (khong replay lich su). Reset + replay tu dau
   * khi: lich su bi cat/reset (khong thay nen cuoi da nap), hoac Hub
   * vua va gap (candle:patched — nen cu da doi gia tri).
   */
  private decisionZonesFor(
    symbol: string,
    tfMinutes: number,
    closedCandles: readonly Candle[],
  ): { buy: OrderBlockZone[]; sell: OrderBlockZone[] } {
    const key = `${symbol}|${tfMinutes}`;
    let tracker = this.decisionZoneTrackers.get(key);
    if (!tracker) {
      tracker = createOrderBlockZoneTracker({ displacementAtr: 1.5 });
      this.decisionZoneTrackers.set(key, tracker);
    }
    if (this.decisionZonesDirty) {
      tracker.reset();
      this.decisionZonesDirty = false;
    }
    const lastFedTs = tracker.lastTs();
    let startIdx = 0;
    if (lastFedTs > 0) {
      const idx = closedCandles.findIndex((c) => c.ts === lastFedTs);
      if (idx === -1) {
        // Lich su bi cat/reset — replay tu dau.
        tracker.reset();
      } else {
        startIdx = idx + 1;
      }
    }
    for (let i = startIdx; i < closedCandles.length; i++) {
      tracker.add(closedCandles[i] as Candle);
    }
    return tracker.zones();
  }

  /** Gia hien tai cua 1 ma (tick moi nhat, fallback gia dong nen M1 cuoi). */
  private decisionCurrentPrice(symbol: string): number | null {
    const tick = this.lastTickPrice.get(symbol);
    if (tick !== undefined && Number.isFinite(tick)) return tick;
    const m1 = this.hub.candles(symbol, 1);
    const last = m1[m1.length - 1];
    return last ? last.c : null;
  }

  /** Vi the mo -> OpenPositionInput; vi the thieu spec thi bo qua + bao co (khong bia rui ro). */
  private decisionOpenPositions(
    positions: readonly {
      symbol: string;
      entry: number;
      stopLoss: number | null;
      size: number;
    }[],
  ): { list: OpenPositionInput[]; missingSpec: boolean } {
    const list: OpenPositionInput[] = [];
    let missingSpec = false;
    for (const p of positions) {
      const spec = this.hub.contractSpec(p.symbol);
      if (spec === null) {
        missingSpec = true;
        continue;
      }
      list.push({
        entry: p.entry,
        stopLoss: p.stopLoss,
        size: p.size,
        tickSize: spec.tickSize,
        tickValue: spec.tickValue,
      });
    }
    return { list, missingSpec };
  }

  /**
   * Trang thai tai khoan rui ro cho Gate cong 7 + panel (§6).
   * - paper: equity = PaperAccount, lo ngay = DailyLossTracker cua
   *   ExecutionService, vi the mo = PositionTracker.
   * - manual: equity = von nhap + Σ P&L dong (journal, isPaper=false)
   *   + Σ P&L noi cua vi the mo (gia hien tai; thieu spec -> 0, ghi
   *   ADR); lo ngay theo cong thuc DailyLossTracker (realized hom nay
   *   theo gio VN + floating am); dayStartEquity = von + P&L dong
   *   truoc 00:00 hom nay (xap xi — khong biet P&L noi luc 00:00,
   *   ghi ADR).
   * - mt5: Gate coi nhu none (warning MT5); none: cong tat.
   * - Size van can equity khi source none/mt5 -> dung von Paper lam
   *   co so tinh size (cong rui ro tat, chi hien thi) — ghi ADR.
   */
  private decisionRiskState(
    symbol: string,
    nowMs: number,
  ): {
    source: RiskAccountSource;
    equity: number;
    riskPct: number;
    risk: RiskAccountCheckResult | null;
    spec: ContractSpec | null;
    label: string;
    warning: string | null;
    enforced: boolean;
  } {
    const lang = useAppStore.getState().language;
    const source = useAppStore.getState().riskAccountSource;
    const execState = useExecutionStore.getState();
    const policy = execState.policies?.PAPER ?? DEFAULT_RISK_POLICY_PAPER;
    const riskPct = policy.riskPct;
    const specRaw = this.hub.contractSpec(symbol);
    const spec =
      specRaw !== null && isSpecConfirmedForSizing(specRaw, DEFAULT_CONTRACT_SPEC_MAX_AGE_MS, nowMs)
        ? specRaw
        : null;
    const enforced = (source === "paper" || source === "manual") && this.isProFull();
    const label = riskAccountLabel(source, lang);

    // Co so tinh size khi khong co tai khoan rui ro (none/mt5): von Paper.
    const paperEquity =
      this.executionService?.getPaperAccount().equity ?? DEFAULT_PAPER_CAPITAL_USD;

    let equity = paperEquity;
    let dailyLossUsd = 0;
    let dayStartEquity = paperEquity;
    let openPositions: OpenPositionInput[] = [];
    let missingSpecPositions = false;
    let manualCapital = 0;

    const row = this.storage?.riskAccounts.getRiskAccount(source) ?? null;

    if (source === "paper" && this.executionService !== null) {
      const account = this.executionService.getPaperAccount();
      equity = account.equity;
      const dl = this.executionService.getDailyLossState();
      dailyLossUsd = dl.used;
      dayStartEquity = dl.dayStartEquity;
      const mapped = this.decisionOpenPositions(
        execState.positions.map((p) => ({
          symbol: p.symbol,
          entry: p.priceOpen,
          stopLoss: p.stopLoss,
          size: p.volume,
        })),
      );
      openPositions = mapped.list;
      missingSpecPositions = mapped.missingSpec;
    } else if (source === "manual") {
      const capital = row?.capitalUsd ?? 0;
      manualCapital = capital;
      const trades = execState.journalTrades.filter((t) => t.isPaper === false);
      const closed = trades.filter((t) => t.exitTs !== null);
      const open = trades.filter((t) => t.exitTs === null);
      const dayStartMs =
        Math.floor((nowMs + VN_UTC_OFFSET_MS) / 86_400_000) * 86_400_000 - VN_UTC_OFFSET_MS;
      let unrealized = 0;
      let floating = 0;
      const mapped = this.decisionOpenPositions(
        open.map((t) => ({
          symbol: t.symbol,
          entry: t.entryPrice,
          stopLoss: t.sl,
          size: t.volume,
        })),
      );
      openPositions = mapped.list;
      missingSpecPositions = mapped.missingSpec;
      for (const t of open) {
        const specT = this.hub.contractSpec(t.symbol);
        const price = this.decisionCurrentPrice(t.symbol);
        if (specT === null || price === null || specT.tickSize <= 0) continue;
        const dir = t.side === "BUY" ? 1 : -1;
        const pnl = ((dir * (price - t.entryPrice)) / specT.tickSize) * specT.tickValue * t.volume;
        unrealized += pnl;
        floating += pnl;
      }
      const closedPnl = closed.reduce((sum, t) => sum + (t.pnl ?? 0), 0);
      equity = capital + closedPnl + unrealized;
      const closedBeforeToday = closed
        .filter((t) => (t.exitTs as number) < dayStartMs)
        .reduce((sum, t) => sum + (t.pnl ?? 0), 0);
      dayStartEquity = capital + closedBeforeToday;
      const realizedToday = closed
        .filter((t) => (t.exitTs as number) >= dayStartMs)
        .reduce((sum, t) => sum + (t.pnl ?? 0), 0);
      dailyLossUsd = -realizedToday + Math.max(0, -floating);
    }

    // Dinh von: max(dinh da luu, von hien tai); manual lay tu von nhap,
    // khong lay dinh tu von Paper.
    const basePeak =
      row !== null ? row.peakEquityUsd : source === "manual" ? manualCapital : equity;
    const peakEquity = Math.max(basePeak, equity);

    // Cap nhat dinh von (chi ghi DB khi dinh moi tang).
    if ((source === "paper" || source === "manual") && row !== null) {
      const knownPeak = this.decisionRiskPeak.get(source) ?? row.peakEquityUsd;
      if (peakEquity > knownPeak) {
        this.decisionRiskPeak.set(source, peakEquity);
        try {
          this.storage?.riskAccounts.saveRiskAccount({
            source,
            capitalUsd: row.capitalUsd,
            peakEquityUsd: peakEquity,
            updatedAt: nowMs,
          });
        } catch {
          // Ghi dinh von loi thi bo qua — khong vo Decision.
        }
      } else {
        this.decisionRiskPeak.set(source, knownPeak);
      }
    }

    const risk =
      source === "paper" || source === "manual"
        ? checkRiskAccountLimits({
            source,
            equity,
            peakEquity,
            dailyLossUsd,
            dayStartEquity,
            openPositions,
            policy,
          })
        : checkRiskAccountLimits({
            source,
            equity,
            peakEquity,
            dailyLossUsd: 0,
            dayStartEquity: equity,
            openPositions: [],
            policy,
          });
    let warning = risk.warning;
    if (missingSpecPositions) {
      const suffix =
        lang === "vi"
          ? "có vị thế mở chưa có thông số hợp đồng — tổng rủi ro có thể tính thiếu"
          : "some open positions have no contract specs — total risk may be understated";
      warning = warning === null ? suffix : `${warning} ${suffix}`;
    }
    return { source, equity, riskPct, risk, spec, label, warning, enforced };
  }

  /**
   * Rule gia cho decision events (§10.3): KHONG ghi vao store (de
   * AlertEngine khoi danh gia no) — chi de popup/toast sender tim
   * duoc rule khi Dispatcher gui. Kênh = hop cac kênh cua rule dieu
   * kien dang bat cua ma do, mac dinh ["popup", "toast"].
   */
  private decisionRuleFor(symbol: string, timeframe: string, side: "BUY" | "SELL"): AlertRule {
    const key = `${symbol}|${timeframe}|${side}`;
    const store = useAppStore.getState();
    const channels = new Set<AlertChannel>();
    for (const r of store.rules) {
      if (r.symbol === symbol && r.enabled) {
        for (const c of r.channels) channels.add(c);
      }
    }
    const list: AlertChannel[] = channels.size > 0 ? [...channels] : ["popup", "toast"];
    const existing = this.decisionRules.get(key);
    if (existing && JSON.stringify(existing.channels) === JSON.stringify(list)) {
      return existing;
    }
    const rule: AlertRule = {
      id: `decision:${key}`,
      name: `Thiết lập ${side === "BUY" ? "MUA" : "BÁN"} ${symbol} (${timeframe})`,
      enabled: true,
      symbol,
      timeframe,
      side,
      leadTimeSec: 60,
      stabilitySec: 3,
      logic: "AND",
      conditions: [],
      channels: list,
      cooldownBars: 0,
    };
    this.decisionRules.set(key, rule);
    return rule;
  }

  /** Ghi records + plan cua 1 lan chay vao decision_events (SQLite, fallback cho doi storage mo). */
  private persistDecisionOutput(output: DecisionRunOutput): void {
    const store = this.storage?.decisionEvents;
    for (const record of output.records) {
      if (store) {
        try {
          store.saveDecisionEvent(record);
        } catch {
          // Ghi event loi thi bo qua — khong vo Decision.
        }
      } else {
        this.decisionPendingRecords.push(record);
      }
    }
    const plan = output.plan;
    if (plan !== null) {
      const record: TradePlanRecord = {
        id: plan.id,
        decisionId: plan.decisionId,
        side: plan.side,
        entry: plan.entry,
        sl: plan.sl,
        tp1: plan.tp1,
        tp2: plan.tp2,
        tp3: plan.tp3,
        rr: plan.rr,
        riskAmount: plan.riskAmount,
        size: plan.size,
        sizeMissingReason: plan.sizeMissingReason,
        invalidation: plan.invalidation,
        expiryTs: plan.expiryTs,
        assumptions: {
          spreadUsd: plan.assumptions.spreadUsd,
          slippageUsd: plan.assumptions.slippageUsd,
          feeUsd: plan.assumptions.feeUsd,
          method: plan.assumptions.method,
          spreadNote: plan.assumptions.spreadNote,
        },
        strategyVersion: plan.strategyVersion,
      };
      if (store) {
        try {
          store.saveTradePlan(record);
        } catch {
          // Ghi plan loi thi bo qua — khong vo Decision.
        }
      } else {
        this.decisionPendingPlans.push(record);
      }
    }
    // TPO §3.3/§4.3: ghi su kien cham muc (upsert theo id — ghi trung
    // an toan). Ghi loi thi bo qua — khong vo Decision.
    for (const hit of output.hitEvents) {
      if (store) {
        try {
          store.savePlanHitEvent(hit);
        } catch {
          // Ghi hit loi thi bo qua — khong vo Decision.
        }
      } else {
        this.decisionPendingHitEvents.push(hit);
      }
    }
  }

  /**
   * Phat thong bao PRE/CONFIRM/CANCEL qua Dispatcher (producer §10.3).
   * Ghi vao alertLog + store truoc khi dispatch (giong onAlertBus) de
   * nhat ky + popup/toast dong bo. WAIT/NO_TRADE/INSUFFICIENT_DATA
   * khong gui (service chi emit khi chuyen trang thai).
   */
  private async emitDecisionEvents(
    output: DecisionRunOutput,
    symbol: string,
    entryTfLabel: string,
    price: number,
    timeToCloseMs: number,
    nowMs: number,
  ): Promise<void> {
    if (output.emitted.length === 0) return;
    const store = useAppStore.getState();
    for (const ev of output.emitted) {
      const rule = this.decisionRuleFor(symbol, entryTfLabel, ev.side);
      const stage = ev.kind;
      const score = ev.side === "BUY" ? output.result.buyScore : output.result.sellScore;
      const payload: Record<string, string | number | boolean> = {};
      if (score !== null) {
        if (ev.side === "BUY") payload["buyScore"] = score;
        else payload["sellScore"] = score;
      }
      if (stage === "PRE" || stage === "CONFIRM") {
        const explanation = decisionExplanationFor(ev.side, stage, "vi");
        if (explanation !== null) payload["explanation"] = explanation;
        if (ev.plan !== null) {
          payload["tradeEntry"] = ev.plan.entry;
          payload["tradeSl"] = ev.plan.sl;
          payload["tradeTp"] = ev.plan.tp1;
          payload["tradeRr"] = ev.plan.rr;
        }
        if (stage === "PRE") {
          // R5 §3.4: PRE ghi "còn N giây tới khi nến đóng".
          payload["remainingSec"] = Math.max(0, Math.round(timeToCloseMs / 1000));
        }
      } else {
        const reason = decisionCancelReasonVi(ev.code);
        if (reason !== null) payload["cancelReason"] = reason;
      }
      const event: AlertEvent = {
        id: `decision:${symbol}|${entryTfLabel}|${ev.side}|${stage}|${nowMs}`,
        ruleId: rule.id,
        stage,
        kind: "decision",
        barTs: nowMs,
        firedAt: nowMs,
        price,
        deliveredChannels: [],
        payload,
      };
      // Ghi log truoc khi dispatch (Dispatcher chi markDelivered).
      this.alertLog.add({ ...event, deliveredChannels: [] });
      store.recordAlertEvent({ ...event, deliveredChannels: [] });
      await this.dispatcher.dispatch(event, rule);
      // Ghi chu: payload thong bao luon dung cau R5 tieng Viet
      // (Dispatcher dinh dang tieng Viet); explanation cho panel lay
      // theo ngon ngu hien tai — xem decisionExplanationFor(lang).
      this.syncAlertStore();
    }
  }

  /**
   * Lan chay Decision cho ma cua o dang chon (timer 1 giay + luc dong
   * nen). Ghi decision_events + phat thong bao + luu ket qua cho panel.
   * Khong throw: loi o 1 buoc thi bo lan chay nay, giu ket qua cu.
   */
  private runDecision(symbol: string): void {
    if (this.disposed) return;
    try {
      this.runDecisionInner(symbol);
    } catch (err) {
      console.warn("[Decision] lan chay loi, giu ket qua cu:", err);
    }
  }

  private runDecisionInner(symbol: string): void {
    const store = useAppStore.getState();
    const visible = store.cells.slice(0, store.layout);
    const cell = visible.find((c) => c.symbol === symbol);
    if (!cell) return;
    if (!this.running.has(symbol)) return;
    const entryTfMinutes = tfMinutesOf(cell.timeframe);
    const entryTfLabel = cell.timeframe;
    const now = this.nowMs(symbol);
    const entryCandles = this.hub.candles(symbol, entryTfMinutes);
    if (entryCandles.length === 0) return;
    const closed = entryCandles.filter((c) => c.closed === true);
    const running = entryCandles[entryCandles.length - 1] ?? null;
    const lastClosed = closed[closed.length - 1] ?? null;
    if (lastClosed === null) return;
    const tfMs = entryTfMinutes * 60_000;
    const key = `${symbol}|${entryTfMinutes}`;
    const lastClosedCloseTs = lastClosed.ts + tfMs;
    const prevClosedCloseTs = this.decisionLastClosedTs.get(key);
    // Lan chay dau tien sau khi mo app: chua biet nen nao vua dong
    // (khong duoc coi nen dong cuoi la "vua dong") — chay tick, chi ghi moc.
    const isCandleClose =
      prevClosedCloseTs !== undefined && lastClosedCloseTs !== prevClosedCloseTs;
    this.decisionLastClosedTs.set(key, lastClosedCloseTs);
    const closeGapFilled = lastClosed.gapFilled === true;
    const candleCloseTs = isCandleClose || running === null ? lastClosedCloseTs : running.ts + tfMs;
    const timeToCloseMs = Math.max(0, candleCloseTs - now);
    const price = this.decisionCurrentPrice(symbol) ?? lastClosed.c;
    const low = running !== null ? running.l : lastClosed.l;

    const quality = this.hub.dataQuality(symbol, undefined, now);
    const spread = quality?.spread ?? null;
    const src = this.hub.getSourceState(symbol, now);

    // --- Regime 3 khung (entry live; setup/trend chi tinh lai khi dong nen) ---
    const entryRegime = this.decisionRegimeInputs(
      symbol,
      entryTfMinutes,
      entryCandles,
      lastClosed.c,
      spread,
    );
    const row = mtfRowFor(entryTfMinutes);
    const setupRegime =
      row.setupTfMinutes === null
        ? null
        : this.decisionHtfRegimeFor(symbol, row.setupTfMinutes, spread, lastClosedCloseTs);
    const trendRegime =
      row.trendTfMinutes === null
        ? null
        : this.decisionHtfRegimeFor(symbol, row.trendTfMinutes, spread, lastClosedCloseTs);

    // --- Warm-up: entry >= 200 nen dong + HTF trong ma tran du 600 nen ---
    let warmupReady = closed.length >= 200;
    if (warmupReady) {
      for (const tfMin of mtfRequiredTimeframes(entryTfMinutes)) {
        const htf: HtfTimeframe | null =
          tfMin === 60 ? "H1" : tfMin === 240 ? "H4" : tfMin === 1440 ? "D1" : null;
        if (htf === null) continue;
        const w = this.hub.warmupStatus(symbol, htf);
        if (w === null || !w.ready) {
          warmupReady = false;
          break;
        }
      }
    }

    // --- Chi bao khung vao lenh ---
    const weights = weightsOf(this.decisionConfig);
    const ema50 = this.decisionIndicatorValue(
      symbol,
      entryTfMinutes,
      "ema",
      { period: 50 },
      entryCandles,
      "value",
    );
    const ema200 = this.decisionIndicatorValue(
      symbol,
      entryTfMinutes,
      "ema",
      { period: 200 },
      entryCandles,
      "value",
    );
    const ema21 = this.decisionIndicatorValue(
      symbol,
      entryTfMinutes,
      "ema",
      { period: 21 },
      entryCandles,
      "value",
    );
    const ema55 = this.decisionIndicatorValue(
      symbol,
      entryTfMinutes,
      "ema",
      { period: 55 },
      entryCandles,
      "value",
    );
    const supertrendDir = this.decisionIndicatorValue(
      symbol,
      entryTfMinutes,
      "supertrend",
      { atrPeriod: 10, multiplier: 3 },
      entryCandles,
      "dir",
    );
    const adxSeries = this.decisionIndicatorSeries(
      symbol,
      entryTfMinutes,
      "adx",
      { period: 14, threshold: 20 },
      entryCandles,
    );
    const adx14 = this.decisionSeriesLastValue(adxSeries, "adx");
    const diPlus = this.decisionSeriesLastValue(adxSeries, "plusDi");
    const diMinus = this.decisionSeriesLastValue(adxSeries, "minusDi");
    const rsiSeries = this.decisionIndicatorSeries(
      symbol,
      entryTfMinutes,
      "rsi",
      { period: 14, overbought: 70, oversold: 30, signalMa: 9 },
      entryCandles,
    );
    const rsi14 = this.decisionSeriesLastValue(rsiSeries, "value");
    const ma9RsiValue = ma9Rsi(this.decisionSeriesValues(rsiSeries, "value"));
    const macdSeries = this.decisionIndicatorSeries(
      symbol,
      entryTfMinutes,
      "macd",
      { fast: 12, slow: 26, signal: 9 },
      entryCandles,
    );
    const macdHist = this.decisionSeriesLastValue(macdSeries, "histogram");
    const macdHistPrev =
      macdSeries.length >= 2
        ? numOrNull(macdSeries[macdSeries.length - 2]?.values["histogram"])
        : null;
    const stochSeries = this.decisionIndicatorSeries(
      symbol,
      entryTfMinutes,
      "stochastic",
      { kPeriod: 14, dPeriod: 3, smooth: 3, overbought: 80, oversold: 20 },
      entryCandles,
    );
    const stochK = this.decisionSeriesLastValue(stochSeries, "k");
    const stochD = this.decisionSeriesLastValue(stochSeries, "d");
    const atrSeries = this.decisionIndicatorSeries(
      symbol,
      entryTfMinutes,
      "atr",
      { period: 14 },
      entryCandles,
    );
    const atr14 = this.decisionSeriesLastValue(atrSeries, "value");
    const atrPercentile = percentileRank(this.decisionSeriesValues(atrSeries, "value"), 100);
    // VolumeKind cua core co them "unknown" (chua biet loai volume);
    // ScoreCalculator chi biet tick/exchange/none — "unknown" map
    // thanh "none" (nhom Volume bi loai cho toi khi biet loai that).
    const volumeKind = quality?.volumeKind === "unknown" ? "none" : (quality?.volumeKind ?? "none");
    const volumes = entryCandles.map((c) => c.v);
    // "none" (da map tu "unknown") -> khong co rvol; calculator cung
    // loai nhom Volume khi rvol null.
    const rvolValue = volumeKind === "none" ? null : rvol(volumes, 20);
    const recentClosed = closed.slice(-100);
    const volumeZeroShare =
      recentClosed.length > 0
        ? recentClosed.filter((c) => c.v === 0).length / recentClosed.length
        : 0;
    const obvSeries = this.decisionIndicatorSeries(symbol, entryTfMinutes, "obv", {}, entryCandles);
    const obvCommitted = obvSeries.filter((p) => p.closed).map((p) => numOrNull(p.values["value"]));
    const obvLive =
      obvSeries.length > 0 && obvSeries[obvSeries.length - 1]?.closed === false
        ? numOrNull(obvSeries[obvSeries.length - 1]?.values["value"])
        : null;
    const obvEma20 = emaOfSeries(obvCommitted, 20, obvLive);
    const obvLast = this.decisionSeriesLastValue(obvSeries, "value");
    const obvAboveEma20 = obvLast === null || obvEma20 === null ? null : obvLast > obvEma20;
    const mfi14 = this.decisionIndicatorValue(
      symbol,
      entryTfMinutes,
      "mfi",
      { period: 14 },
      entryCandles,
      "value",
    );
    const zones = this.decisionZonesFor(symbol, entryTfMinutes, closed);
    const pivotSeries = this.decisionIndicatorSeries(
      symbol,
      entryTfMinutes,
      "pivot",
      { type: "classic", timeframe: "daily" },
      entryCandles,
    );
    const pivotLast = pivotSeries[pivotSeries.length - 1];
    const pivot =
      pivotLast !== undefined
        ? (() => {
            const s1 = numOrNull(pivotLast.values["s1"]);
            const s2 = numOrNull(pivotLast.values["s2"]);
            const r1 = numOrNull(pivotLast.values["r1"]);
            const r2 = numOrNull(pivotLast.values["r2"]);
            return s1 !== null && s2 !== null && r1 !== null && r2 !== null
              ? { s1, s2, r1, r2 }
              : null;
          })()
        : null;
    const closedCandles: ScoreCandle[] = closed.slice(-15).map((c) => ({
      ts: c.ts,
      o: c.o,
      h: c.h,
      l: c.l,
      c: c.c,
      volume: c.v,
    }));

    const scoreInput: ScoreInput = {
      symbol,
      entryTfMinutes,
      weights,
      close: price,
      low,
      closedCandles,
      warmupReady,
      ema50,
      ema200,
      ema21,
      ema55,
      supertrendDirection: supertrendDir === 1 ? "up" : supertrendDir === -1 ? "down" : null,
      adx14,
      diPlus,
      diMinus,
      rsi14,
      ma9Rsi: ma9RsiValue,
      macdHist,
      macdHistPrev,
      stochK,
      stochD,
      atr14,
      atrPercentile,
      spread,
      volumeKind,
      rvol: rvolValue,
      obvAboveEma20,
      mfi14,
      volumeZeroShare,
      zonesBuy: zones.buy,
      zonesSell: zones.sell,
      pivot,
      setupRegime,
      trendRegime,
    };
    const scores = calculateScores(scoreInput);

    // --- Phia dan dau (de tinh MTF conflict + invalidation/TP1) ---
    const thresholds = thresholdsOf(this.decisionConfig);
    const capped = applyRegimeCap(scores.buyScore, scores.sellScore, entryRegime.regime);
    const leadingSide: "BUY" | "SELL" = capped.buy >= capped.sell ? "BUY" : "SELL";
    const mtf = analyzeMtf(row, setupRegime, trendRegime, leadingSide);
    // Muc pivot + swing high/low (5 nen dong gan nhat) cho nearest*
    // (S1–S3 dung cung dinh nghia — xem score-calculator).
    const pivotLevels = pivot !== null ? [pivot.r1, pivot.r2, pivot.s1, pivot.s2] : [];
    const lastFiveClosed = closed.slice(-5);
    const swingHigh =
      lastFiveClosed.length > 0 ? Math.max(...lastFiveClosed.map((c) => c.h)) : null;
    const swingLow = lastFiveClosed.length > 0 ? Math.min(...lastFiveClosed.map((c) => c.l)) : null;
    const invalidation =
      leadingSide === "BUY"
        ? nearestSupportBottom(price, zones.buy, pivotLevels, swingLow)
        : nearestResistanceTop(price, zones.sell, pivotLevels, swingHigh);
    const nearestTarget =
      leadingSide === "BUY"
        ? nearestResistanceLevelAbove(price, zones.sell, pivotLevels, swingHigh)
        : nearestSupportLevelBelow(price, zones.buy, pivotLevels, swingLow);

    // --- Tai khoan rui ro ---
    const riskState = this.decisionRiskState(symbol, now);

    const output = this.decisionService.run({
      symbol,
      timeframeMinutes: entryTfMinutes,
      nowMs: now,
      candleCloseTs,
      timeToCloseMs,
      isCandleClose,
      // TPO §3.1: chi phat hien cham tren nen vua dong (lastClosed
      // chinh la nen do khi isCandleClose); lan tick truyen null.
      closedCandle: isCandleClose
        ? { ts: lastClosed.ts, high: lastClosed.h, low: lastClosed.l }
        : null,
      closeGapFilled,
      price,
      scores,
      entryRegime: entryRegime.regime,
      // DecisionRunInput/Gate lay Regime khong-null; khung HTF chua
      // biet thi map sang UNCERTAIN (tu vung regime tu co gia tri
      // "khong biet" — analyzeMtf map no ve F=0, khong gay conflict
      // gia; panel van hien null (—) tu gia tri goc o decisionLastRun).
      setupRegime: setupRegime ?? "UNCERTAIN",
      trendRegime: trendRegime ?? "UNCERTAIN",
      regimeConfidence: entryRegime.confidence,
      mtfConflict: mtf.conflict,
      marketOpen: !src.marketClosed,
      providerDown: quality?.providerDown ?? false,
      timeSyncOk: this.clock.isSynced(),
      dataStale: quality?.stale ?? false,
      gapUnpatched: quality?.hasUnpatchedGap ?? false,
      risk: riskState.risk,
      riskEnforce: riskState.enforced,
      spread,
      atr14,
      invalidation,
      nearestTarget,
      spec: riskState.spec,
      equity: riskState.equity,
      riskPct: riskState.riskPct,
      config: this.decisionConfig,
    });

    // --- Hysteresis: candidate ton tai nho luat giu 70/10 (khong dat nguong moi) ---
    let hysteresisApplied = false;
    const candidateSide = output.result.candidateSide;
    if (candidateSide !== null && !scores.insufficientData) {
      if (candidateSide === "BUY") {
        hysteresisApplied =
          capped.buy < thresholds.buyMin || capped.buy - capped.sell < thresholds.minDiff;
      } else {
        hysteresisApplied =
          capped.sell < thresholds.sellMin || capped.sell - capped.buy < thresholds.minDiff;
      }
    }

    // --- Chi tiet MTF conflict cho panel (khung doi chieu + huong) ---
    let mtfConflict: {
      tfLabel: string;
      dir: "up" | "down";
      side: "BUY" | "SELL";
    } | null = null;
    if (output.result.reasons.includes("MTF_CONFLICT")) {
      const oppositeSetup =
        setupRegime !== null &&
        ((leadingSide === "BUY" && setupRegime === "DOWNTREND") ||
          (leadingSide === "SELL" && setupRegime === "UPTREND"));
      const oppositeTrend =
        trendRegime !== null &&
        ((leadingSide === "BUY" && trendRegime === "DOWNTREND") ||
          (leadingSide === "SELL" && trendRegime === "UPTREND"));
      if (oppositeSetup && row.setupTfMinutes !== null) {
        mtfConflict = {
          tfLabel: tfLabelOf(row.setupTfMinutes),
          dir: leadingSide === "BUY" ? "down" : "up",
          side: leadingSide,
        };
      } else if (oppositeTrend && row.trendTfMinutes !== null) {
        mtfConflict = {
          tfLabel: tfLabelOf(row.trendTfMinutes),
          dir: leadingSide === "BUY" ? "down" : "up",
          side: leadingSide,
        };
      }
    }

    // --- Giai thich F4 cho panel (theo ngon ngu hien tai) ---
    const lang = store.language;
    let explanation: string | null = null;
    if (output.machineState === "PRE" && candidateSide !== null) {
      explanation = decisionExplanationFor(candidateSide, "PRE", lang);
    } else if (output.machineState === "CONFIRMED" && candidateSide !== null) {
      explanation = decisionExplanationFor(candidateSide, "CONFIRM", lang);
    } else if (output.machineState === "CONFIRMED" && output.plan !== null) {
      explanation = decisionExplanationFor(output.plan.side, "CONFIRM", lang);
    }

    // --- Dong giai thich duoi canh bao (R5 2026-12-06, huong (a)) ---
    // Cung dieu kien nhu F4: chi khi PRE/CONFIRM co phia xac dinh.
    let setupExplain: string | null = null;
    if (output.machineState === "PRE" && candidateSide !== null) {
      setupExplain = decisionSetupExplainFor(candidateSide, "PRE", lang);
    } else if (output.machineState === "CONFIRMED" && candidateSide !== null) {
      setupExplain = decisionSetupExplainFor(candidateSide, "CONFIRM", lang);
    } else if (output.machineState === "CONFIRMED" && output.plan !== null) {
      setupExplain = decisionSetupExplainFor(output.plan.side, "CONFIRM", lang);
    }

    // --- AI-ADV giai doan A (§2.2): DecisionSnapshot cho explainer ---
    // Xay tu ket qua lan chay + field da co trong runDecisionInner.
    // - Diem / breakdown: lay diem quyet dinh cua Gate; khi Gate chan
    //   som (diem null) thi lay diem tho cua ScoreCalculator — cung
    //   quy tac nhu decision_events records (recordScores o
    //   decision-service). Explainer CHI in diem khi quyet dinh co
    //   diem (BUY/SELL/WAIT) nen diem tho khong bao gio hien khi bi chan.
    // - reasonsFor: Gate khong phat ly do ung ho — phan ung ho nam o
    //   diem nhom (explainer in dong nhom); reasonsAgainst = ma Gate.
    // - id / dataSnapshotId: tham chieu xac dinh toi lan chay + cua so
    //   du lieu (khong phai id DB — snapshot nay chi dung cho panel).
    // - quality null (rat hiem khi dang chay ma khong co du lieu) thi
    //   khong lap snapshot — panel an muc AI giai thich, khong bia.
    const decisionSnapshot: DecisionSnapshot | null =
      quality === null
        ? null
        : {
            id: `${symbol}|${entryTfLabel}|${now}|PANEL`,
            symbol,
            timeframe: entryTfLabel,
            ts: now,
            decision: output.result.decision,
            buyScore: output.result.buyScore ?? scores.buyScore,
            sellScore: output.result.sellScore ?? scores.sellScore,
            breakdownBuy: output.result.breakdownBuy ?? scores.breakdownBuy,
            breakdownSell: output.result.breakdownSell ?? scores.breakdownSell,
            regime: output.result.regime,
            regimeConfidence: output.result.regimeConfidence,
            reasonsFor: [],
            reasonsAgainst: output.result.reasons,
            // DecisionSnapshot.invalidation la CHUOI dieu kien (types.ts),
            // khong phai gia — chuyen muc gia thanh chuoi dieu kien
            // (huong vuot muc theo D-63 — xem invalidationCondition).
            invalidation:
              output.result.invalidation === null
                ? null
                : invalidationCondition(output.result.invalidation, output.result.decision, lang),
            strategyVersion: this.decisionConfig.version,
            dataSnapshotId: `${symbol}|${entryTfLabel}|${candleCloseTs}`,
            quality,
          };

    this.decisionLastRun.set(symbol, {
      output,
      entryTfMinutes,
      setupRegime,
      trendRegime,
      mtfConflict,
      hysteresisApplied,
      explanation,
      setupExplain,
      snapshot: decisionSnapshot,
    });

    this.persistDecisionOutput(output);
    void this.emitDecisionEvents(output, symbol, entryTfLabel, price, timeToCloseMs, now);
  }

  /**
   * Tao dong risk_accounts mac dinh khi storage mo xong (§6.1):
   * paper = von Paper hien tai (mac dinh 10.000 USD). Manual chi tao
   * khi nguoi dung nhap von (setManualCapital) — khong tao dong 0.
   */
  private ensureRiskAccountRows(): void {
    const store = this.storage?.riskAccounts;
    if (!store) return;
    try {
      if (store.getRiskAccount("paper") === null) {
        const capital =
          this.executionService?.getPaperAccount().equity ?? DEFAULT_PAPER_CAPITAL_USD;
        store.saveRiskAccount({
          source: "paper",
          capitalUsd: capital,
          peakEquityUsd: capital,
          updatedAt: Date.now(),
        });
      }
    } catch {
      // Tao dong paper loi thi bo qua — decisionRiskState dung gia tri live.
    }
  }

  /** Ghi cac decision_events/plan da cho doi tu truoc khi storage mo xong. */
  private flushPendingDecisionRecords(): void {
    const store = this.storage?.decisionEvents;
    if (!store) return;
    for (const record of this.decisionPendingRecords) {
      try {
        store.saveDecisionEvent(record);
      } catch {
        // Ghi event loi thi bo qua — khong vo Decision.
      }
    }
    this.decisionPendingRecords.splice(0);
    for (const plan of this.decisionPendingPlans) {
      try {
        store.saveTradePlan(plan);
      } catch {
        // Ghi plan loi thi bo qua — khong vo Decision.
      }
    }
    this.decisionPendingPlans.splice(0);
    for (const hit of this.decisionPendingHitEvents) {
      try {
        store.savePlanHitEvent(hit);
      } catch {
        // Ghi hit loi thi bo qua — khong vo Decision.
      }
    }
    this.decisionPendingHitEvents.splice(0);
  }

  /**
   * Doi nguon tai khoan rui ro (D-59): reset bo dem ngay + ghi log;
   * candidate PRE dang chay KHONG bi huy. Chi goi tu Settings — khong
   * goi truc tiep store.setRiskAccountSource.
   */
  setRiskAccountSource(source: RiskAccountSource): void {
    const store = useAppStore.getState();
    const oldSource = store.riskAccountSource;
    if (oldSource === source) return;
    const nowMs = Date.now();
    const accounts = this.storage?.riskAccounts;
    try {
      accounts?.logRiskConfig({
        id: `src-${nowMs}`,
        ts: nowMs,
        kind: "source-change",
        oldValue: oldSource,
        newValue: source,
        note: "người dùng đổi nguồn",
      });
    } catch {
      // Ghi log loi thi bo qua — van doi nguon.
    }
    // Re-baseline dinh von = von cua nguon moi (paper: von Paper live;
    // manual: von tu khai da nhap; none/mt5: khong luu dong).
    if (accounts && (source === "paper" || source === "manual")) {
      try {
        const equity =
          source === "paper"
            ? (this.executionService?.getPaperAccount().equity ?? DEFAULT_PAPER_CAPITAL_USD)
            : (accounts.getRiskAccount("manual")?.capitalUsd ?? 0);
        const existing = accounts.getRiskAccount(source);
        accounts.saveRiskAccount({
          source,
          capitalUsd: existing?.capitalUsd ?? equity,
          peakEquityUsd: equity,
          updatedAt: nowMs,
        });
        this.decisionRiskPeak.set(source, equity);
      } catch {
        // Re-baseline loi thi bo qua — Gate dung dinh hien tai.
      }
    }
    // Reset bo dem lo ngay cua Paper ve von moi (D-59).
    if (source === "paper" && this.executionService !== null) {
      const equity = this.executionService.getPaperAccount().equity;
      this.executionService.resetDailyLossDay(equity, nowMs);
    }
    store.setRiskAccountSource(source);
    this.refreshDecisionPanels();
  }

  /** Von tu khai cho source manual (USD, > 0); ghi log manual-capital. */
  setManualCapital(capitalUsd: number): void {
    if (!Number.isFinite(capitalUsd) || capitalUsd <= 0) {
      throw new Error("manual capital must be a positive number");
    }
    const accounts = this.storage?.riskAccounts;
    if (!accounts) throw new Error("storage not ready");
    const nowMs = Date.now();
    const existing = accounts.getRiskAccount("manual");
    accounts.saveRiskAccount({
      source: "manual",
      capitalUsd,
      peakEquityUsd: Math.max(existing?.peakEquityUsd ?? 0, capitalUsd),
      updatedAt: nowMs,
    });
    try {
      accounts.logRiskConfig({
        id: `cap-${nowMs}`,
        ts: nowMs,
        kind: "manual-capital",
        oldValue: existing === null ? "" : String(existing.capitalUsd),
        newValue: String(capitalUsd),
        note: "người dùng nhập vốn tự khai",
      });
    } catch {
      // Ghi log loi thi bo qua.
    }
    this.refreshDecisionPanels();
  }

  /** Von tu khai da luu (null khi chua nhap hoac storage chua mo). */
  getManualCapital(): number | null {
    return this.storage?.riskAccounts.getRiskAccount("manual")?.capitalUsd ?? null;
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

  /**
   * TPO §7: day overlay view-model vao ChartCellState cua 1 cell.
   * Goi sau moi lan runDecision (CONFIRM/cham/CANCEL) + khi doi
   * cell — khong them vong lap polling rieng. Bo qua set khi view
   * khong doi (planOverlayEquals) de tranh re-render moi giay.
   */
  private refreshPlanOverlayForCell(cell: { id: string; symbol: string; timeframe: string }): void {
    const state = useAppStore.getState();
    const tfMinutes = tfMinutesOf(cell.timeframe);
    const nowMs = this.nowMs(cell.symbol);
    const overlay = this.decisionService.overlayState(cell.symbol, tfMinutes);
    const decisionEvents = this.storage?.decisionEvents ?? null;
    const stats =
      decisionEvents === null
        ? null
        : buildPlanStatsInput(decisionEvents, cell.symbol, tfMinutes, nowMs, state.language);
    const tickSize = this.hub.contractSpec(cell.symbol)?.tickSize ?? null;
    const view = buildPlanOverlayView({
      overlay,
      stats,
      nowMs,
      tickSize,
      symbol: cell.symbol,
      timeframe: cell.timeframe,
      lang: state.language,
    });
    const current = state.cells.find((c) => c.id === cell.id)?.planOverlay ?? null;
    if (planOverlayEquals(current, view)) return;
    state.setPlanOverlay(cell.id, view);
  }

  /**
   * TPO §4.2/TPO-08: khoi phuc overlay ACTIVE khi storage mo xong
   * (ke hoach CONFIRM gan nhat chua SL/TP3/CANCEL). Goi 1 lan sau
   * flushPendingDecisionRecords trong initStorage.
   */
  private restorePlanOverlays(): void {
    const decisionEvents = this.storage?.decisionEvents;
    if (!decisionEvents) return;
    const state = useAppStore.getState();
    const visible = state.cells.slice(0, state.layout);
    const nowMs = Date.now();
    for (const cell of visible) {
      try {
        const restored = findRestorableOverlayPlan(
          decisionEvents,
          cell.symbol,
          tfMinutesOf(cell.timeframe),
          nowMs,
        );
        if (restored !== null) {
          this.decisionService.restoreOverlayPlan(
            cell.symbol,
            tfMinutesOf(cell.timeframe),
            restored.plan,
            restored.confirmTs,
            restored.hits,
            restored.hasTp3,
          );
        }
      } catch {
        // Khoi phuc loi thi bo qua cell do — khong vo khoi dong.
      }
      this.refreshPlanOverlayForCell(cell);
    }
  }

  /**
   * Lam moi Decision Panel khi nen dong, toi da 1 lan/giay (Bug 1, v0.2.1:
   * replay demo dong ~21 nen/giay -> runDecision + setDecisionPanel +
   * re-render DecisionPanel/RightPanel lien tuc, bao hoa main thread).
   * Live: nen dong 1 lan/phut nen guard luon mo; timer 1s + goi truc tiep
   * (doi von, doi nguon) khong qua guard.
   */
  private refreshDecisionPanelsThrottled(): void {
    const now = Date.now();
    if (now - this.lastDecisionRefreshMs < 1000) return;
    this.lastDecisionRefreshMs = now;
    this.refreshDecisionPanels();
  }

  /** Lam moi Decision Panel cho ma cua o dang chon (timer 1s + nen dong). */
  private refreshDecisionPanels(): void {
    if (this.disposed) return;
    const state = useAppStore.getState();
    const activeCell = state.cells.find((c) => c.id === state.activeCellId);
    if (!activeCell) return;
    // V11-4b: chay Decision truoc khi build view (1 giay/lan + luc dong nen).
    this.runDecision(activeCell.symbol);
    state.setDecisionPanel(activeCell.symbol, this.buildDecisionPanelView(activeCell.symbol));
    // TPO §7: day overlay view-model vao cell dang chon.
    this.refreshPlanOverlayForCell(activeCell);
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
    // SRC-MAP lat 1 (FRED): key FRED vua luu/xoa o Cai dat -> co key
    // ma chua co snapshot thi fetch ngay, mat key thi an the ngay.
    // Khong throw (service tu nuot loi — D-SRC-03).
    await this.fredMacro.onCredentialChanged();
    // SRC-MAP lat 2: key goldapi/CoinGecko vua luu/xoa -> mat key
    // goldapi thi an dong kim loai ngay, co key thi poll som.
    await this.spotCheck.onCredentialChanged();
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
      // HTF 1000 bucket/khung theo provider dang dung (D-WARM-01:
      // cung hang HTF_LOAD_COUNT voi duong tai truc tiep — lech nhau
      // la tai hien bug warm-up khong bao gio xong); demo khong doc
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
                nowMs - HTF_LOAD_COUNT * htfTimeframeMs(tf),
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

  /** Kho lich su backtest (V11-5 §4.4, buoc 9) — null truoc khi storage mo xong. */
  backtestReportStore(): BacktestReportStore | null {
    return this.storage?.backtestReports ?? null;
  }

  /** Phi moi vong giao dich Paper (USD/vong) — Paper Settings, V11-5 buoc 9. */
  getPaperFeePerTrade(): number {
    return this.paperFeePerTrade;
  }

  setPaperFeePerTrade(value: number): void {
    if (!Number.isFinite(value) || value < 0) return;
    this.paperFeePerTrade = value;
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(PAPER_FEE_KEY, String(value));
      }
    } catch {
      // localStorage day / khong co quyen — giu ban memory, khong crash app.
    }
    // Service doc deps.paperFeePerTrade truc tiep moi lan dong lenh
    // (paperCostModel) — cap nhat tai cho, khong can khoi tao lai.
    if (this.executionServiceDeps !== null) {
      this.executionServiceDeps.paperFeePerTrade = value;
    }
  }

  /**
   * Dat lenh Paper tu Trade Plan cua quyet dinh CONFIRM (V11-5 §8.3,
   * buoc 9 — producer decisionId). expiryTs = luc dong nen vao lenh
   * tiep theo sau nen CONFIRM -> nen CONFIRM dong o expiryTs - tfMs.
   */
  async orderFromDecisionPlan(
    plan: TradePlan,
    symbol: string,
    entryTimeframe: string,
  ): Promise<AlertConfirmOutcome> {
    const service = this.executionService;
    if (service === null) {
      return { kind: "ignored", reason: "Dịch vụ lệnh chưa sẵn sàng" };
    }
    const tfMin = parseTimeframeMinutes(entryTimeframe);
    if (tfMin === null) {
      return { kind: "ignored", reason: `Khung thời gian không hợp lệ: ${entryTimeframe}` };
    }
    return service.onDecisionPlanOrder(plan, symbol, tfMin, plan.expiryTs - tfMin * 60_000);
  }

  onCandlesChanged(cb: () => void): () => void {
    this.candleChangedCbs.add(cb);
    return () => {
      this.candleChangedCbs.delete(cb);
    };
  }

  dispose(): void {
    this.disposed = true;
    this.fredMacro.dispose();
    this.spotCheck.dispose();
    this.binanceFunding.dispose();
    clearInterval(this.timer);
    if (this.candlesChangedTrailing !== null) {
      clearTimeout(this.candlesChangedTrailing);
      this.candlesChangedTrailing = null;
    }
    // GD8: dung service truoc (het han confirm + timer retry), roi moi flush DB.
    this.executionService?.stop();
    this.executionService = null;
    this.executionServiceDeps = null;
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
          // V11-4b (D-22): staleMs lay tu StrategyConfig v1.2.0
          // (gold 5000ms / crypto 3000ms — giong default cu, khong doi
          // hanh vi); config doi thi closure doc gia tri moi.
          now: () => this.nowMs(keyRules[0]?.symbol ?? ""),
          staleMsFor: (s) => this.decisionStaleMsFor(s),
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
        // Subscribe-status WS (thanh cong/that bai + message) ghi
        // diagnostic thay vi bi nuot im lang; message da khu key o
        // provider truoc khi toi day.
        onSubscribeStatus: (status) =>
          this.logDiagnostic("ws-subscribe-status", {
            provider: "twelvedata",
            status: status.status,
            success: status.success,
            fails: status.fails,
            message: status.message,
            atMs: status.atMs,
          }),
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
    return this.noteLang(ALERT_PAUSED_NOTE_VI, ALERT_PAUSED_NOTE_EN);
  }

  /** Chuoi note theo ngon ngu hien tai (mau alertPausedText, D-41). */
  private noteLang(vi: string, en: string): string {
    return useAppStore.getState().language === "en" ? en : vi;
  }

  private noteFor(symbol: string): string {
    // V11-3b (D-40): ma demo (ke ca vang demo trong mode ready) hien note
    // demo + ghi tam dung canh bao (D-41); khong hien note thieu key vi
    // demo la hanh vi dung, khong phai loi.
    if (this.sourceFor(symbol) === "demo") {
      return `${this.noteLang(DEMO_NOTE_VI, DEMO_NOTE_EN)} · ${this.alertPausedText()}`;
    }
    if (GOLD_SYMBOLS.has(symbol) && !this.hasTwelveDataKey) {
      return this.noteLang(MISSING_TWELVE_DATA_KEY_NOTE_VI, MISSING_TWELVE_DATA_KEY_NOTE_EN);
    }
    // V11-3 §1.4: key loi (401/403) dung poll bac han — bao o cell bac
    // ngay vi nguoi dung co the khong mo tab Quyet dinh.
    if (symbol === "XAGUSD" && this.silverPollKeyError) {
      return this.noteLang(SILVER_KEY_ERROR_NOTE_VI, SILVER_KEY_ERROR_NOTE_EN);
    }
    // P1 (D-54): bac khong co trong goi Basic (404) — nguyen nhan goc,
    // hien truoc historyFailed (lich su bac cung 404 vi cung ly do).
    if (symbol === "XAGUSD" && this.silverPollPlanError) {
      return this.noteLang(SILVER_PLAN_NOTE_VI, SILVER_PLAN_NOTE_EN);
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
      return this.noteLang(WS_CIRCUIT_NOTE_VI, WS_CIRCUIT_NOTE_EN).replace(
        "{sec}",
        String(remainingSec),
      );
    }
    // HOTFIX #2 bo sung (ADR-0032): preload lich su that bai thi bao
    // ro cho nguoi dung thay vi im lang (hub van chay voi nen live).
    if (src.historyFailed) {
      return this.noteLang(HISTORY_LOAD_FAILED_NOTE_VI, HISTORY_LOAD_FAILED_NOTE_EN);
    }
    return "";
  }

  /**
   * Ghi 1 su kien chan doan vao diagnostic_events (hotfix WS, ADR-0050
   * §5.2) — ChartCell goi de log "chart-refill"/"chart-cleared";
   * event bus "diagnostic" cua Hub (ws-close/ws-silence/htf-load-failed) di qua persistDiagnostic.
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

  /** Xuat JSON chan doan (chi diagnostic_events, da khu nhay cam). */
  exportDiagnosticsJson(): string {
    return buildDiagnosticsExportJson(this.diagnosticEvents.recent(500));
  }

  /** Ghi event "diagnostic" tu Hub (ws-close/ws-silence/htf-load-failed) vao kho ben (kem symbol). */
  private persistDiagnostic(p: DiagnosticEventPayload): void {
    this.logDiagnostic(p.kind, { ...p.detail, symbol: p.symbol });
  }

  /**
   * Slice H1/D1 §10 (c) T3: retry thu cong cac khung HTF dang fail
   * cua 1 ma (nut "Tai lai lich su" o Decision Panel). Hub retry
   * khong throw; refresh panel ngay de nut + ly do cap nhat ma khong
   * cho timer 1s.
   */
  async retryFailedHtf(symbol: string): Promise<void> {
    await this.hub.retryFailedHtf(symbol);
    this.refreshDecisionPanels();
  }

  /**
   * D-WARM-03 (T3 cho short): tai lai toan bo cac khung HTF dang
   * short cua 1 ma (nut "Tai lai lich su" khi co khung short).
   */
  async reloadShortHtf(symbol: string): Promise<void> {
    await this.hub.reloadShortHtf(symbol);
    this.refreshDecisionPanels();
  }

  /**
   * D-WARM-04 (T3 cho M1): retry thu cong lich su M1 khi preload loi
   * (nut "Tai lai lich su M1" o Decision Panel).
   */
  async retryFailedM1(symbol: string): Promise<void> {
    await this.hub.retryFailedM1(symbol);
    this.refreshDecisionPanels();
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

  /**
   * Thong bao doi nen cho ChartCell/RightPanel, gop toi da 10 lan/giay
   * (Bug 1, v0.2.1: demo 83 tick/giay -> ChartCell load() + setCandles +
   * re-render moi tick). Luon co 1 lan gui cuoi (trailing) de chart khong
   * ket o nen cu; nen dong/patch cung chi cham toi da 100 ms.
   */
  private notifyCandlesChanged(): void {
    if (this.disposed) return;
    const now = Date.now();
    if (now - this.lastCandlesChangedMs >= 100) {
      this.lastCandlesChangedMs = now;
      this.emitCandlesChanged();
      return;
    }
    if (this.candlesChangedTrailing !== null) return;
    const delay = 100 - (now - this.lastCandlesChangedMs);
    this.candlesChangedTrailing = setTimeout(() => {
      this.candlesChangedTrailing = null;
      this.lastCandlesChangedMs = Date.now();
      if (!this.disposed) this.emitCandlesChanged();
    }, delay);
  }

  private emitCandlesChanged(): void {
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
