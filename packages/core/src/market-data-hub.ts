import { CandleAggregator } from "./candle-aggregator.js";
import type { ServerClock } from "./clock.js";
import { computeAtr } from "./atr.js";
import {
  CREDIT_WARN_REMAINING_DEFAULT,
  CreditLedger,
  TWELVE_DATA_DAILY_CAP,
  creditCost,
  utcDayKey,
  type CreditUsage,
  type CreditUsageStore,
} from "./credit-ledger.js";
import {
  DEFAULT_CONTRACT_SPEC_MAX_AGE_MS,
  isContractSpecFresh,
  type ContractSpec,
} from "./contract-specs.js";
import {
  computeDataQuality,
  computeStaleThresholdMs,
  median,
  type DataQuality,
  type VolumeKind,
} from "./data-quality.js";
import type { EventBus } from "./event-bus.js";
import { goldMarketStatus } from "./gold-market-hours.js";
import {
  HTF_LOAD_COUNT,
  HTF_SHORT_LOAD_COUNT,
  HTF_TIMEFRAMES,
  HTF_WARMUP_MIN_CLOSED,
  htfTimeframeMinutes,
  htfTimeframeMs,
  htfToHistoryTimeframe,
  type HtfTimeframe,
} from "./htf-store.js";
import { buildMarketSnapshotRow, type MarketSnapshotRow } from "./snapshot-fingerprint.js";
import { filterWeekendFillerCandles, isWeekendFillerCandle } from "./weekend-filler.js";
import type {
  Candle,
  CircuitState,
  IMarketDataProvider,
  ProviderStatus,
  SourceLight,
  Tick,
  WsCloseInfo,
} from "./types.js";

/** Re-export de code cu (test, engine) van import tu day duoc. */
export { goldMarketStatus } from "./gold-market-hours.js";

/**
 * Market Data Hub — Giai doan 1 (doc muc 5, 6, 12: TC-01/TC-10/TC-11).
 * Giu nen M1 goc, dung nen theo price mode, tu va gap khi mat mang,
 * theo doi do tre / den trang thai nguon, tam dung canh bao khi thi
 * truong dong cua hoac provider down. Chay trong Node, khong goi mang.
 *
 * V11-1 (D-9, L3): them Data Quality Gate + phat hien stale + hach
 * toan credit + contract specs + snapshot fingerprint (xem ADR-0037).
 */

/** Chu ky poll bac XAG/USD qua REST: 180s/lan = 480 lan/ngay (thiet ke §1.4). */
export const SILVER_POLL_INTERVAL_MS = 180_000;
/**
 * Poll 60s/lan = 1.440 lan/ngay se VO han 800 credits/ngay — CAM.
 * Hang so nay de test / app poller kiem tra, khong phai gia tri dung duoc.
 */
export const SILVER_POLL_INTERVAL_FORBIDDEN_MS = 60_000;
/** Nguong stale mac dinh khi chua co du tick de do trung vi (10s). */
export const DEFAULT_STALE_THRESHOLD_MS = 10_000;
/** So khoang tick toi da giu de tinh trung vi (cua so truot). */
export const MAX_TICK_INTERVAL_SAMPLES = 20;
/** So khoang tick toi thieu moi tinh trung vi (it hon thi dung mac dinh 10s). */
export const MIN_TICK_INTERVAL_SAMPLES = 3;

export type PriceMode = "bid" | "mid" | "last";

/**
 * Trang thai warm-up cua 1 khung HTF (V11-1b §6.1) — Decision
 * Engine (V11-4b) dung de biet khung da du nen chua.
 * Nguong 600 = HTF_WARMUP_MIN_CLOSED (v1.2 §3: toi thieu 600 nen
 * da dong/khung); nen dang chay khong tinh.
 */
export interface WarmupStatus {
  symbol: string;
  tf: HtfTimeframe;
  /** So nen DA DONG dang co (chi dem closed, khong dem nen dang chay). */
  closedCount: number;
  required: number;
  /** true khi closedCount >= required. */
  ready: boolean;
  /** true khi lan tai gan nhat cua khung nay loi (§2.4). */
  failed: boolean;
  /**
   * D-WARM-03: true khi khung da tai xong ma thieu (< required),
   * khong loi — "short", khong phai failed. Chi true sau 1 lan tai
   * xong (htfLoaded); truoc luc tai thi false.
   */
  short: boolean;
  /** D-WARM-03: true khi dang cho 1 lan tu thu lai short sau 5 phut. */
  shortRetryPending: boolean;
  /** Slice H1/D1 §10 (b): ly do loi tai gan nhat (null khi khong loi). */
  lastError: string | null;
}

export interface SourceState {
  symbol: string;
  light: SourceLight;
  latencyMs: number | null;
  lastTickAt: number | null;
  marketClosed: boolean;
  providerStatus: ProviderStatus;
  /**
   * HOTFIX #2 (ADR-0032): true khi lan preload lich su gan nhat that
   * bai (history() throw) — chart chi co nen live tu luc mo app.
   * Engine doc co nay de hien note "chua tai duoc lich su" thay vi
   * im lang; false khi preload thanh cong hoac khong preload.
   */
  historyFailed: boolean;
  /** V11-1: tuoi du lieu (ms) = now - lastTickAt; null khi chua co tick nao. */
  dataAgeMs: number | null;
  /** V11-1: true khi tuoi du lieu vuot nguong stale (D-9). */
  stale: boolean;
  /** V11-1: bid/ask gan nhat tu tick; null khi provider khong cung cap. */
  bid: number | null;
  ask: number | null;
  /** V11-1: mid = (bid+ask)/2 khi co ca 2, null neu thieu 1 ben. */
  mid: number | null;
  /** V11-1: spread = ask-bid khi co ca 2; null khi khong co bid/ask that. */
  spread: number | null;
  /**
   * Hotfix WS (ADR-0050): thong tin dong socket gan nhat ma provider
   * bat duoc (null khi chua dong lan nao hoac provider khong theo doi).
   */
  lastWsClose: WsCloseInfo | null;
  /**
   * Hotfix WS (ADR-0050): trang thai circuit breaker cua provider
   * (null khi provider khong co breaker).
   */
  circuitState: CircuitState | null;
}

/**
 * Trang thai thi truong vang — xem gold-market-hours.ts (GĐ6, ADR-0025).
 * Giu lai day de doc muc 12 (TC-01/TC-10/TC-11) van dung: gio dong cua
 * thi truong vang (XAUUSD/XAGUSD) theo gio UTC, dong cua tu thu Sau
 * 22:00 UTC den Chu nhat 22:00 UTC (quy tac don gian hoa GĐ1).
 */

/** Khoang gap chua va: [from, to] la moc mo nen M1 placeholder (bao gom ca 2 dau). */
interface Gap {
  from: number;
  to: number;
  /**
   * Hotfix WS (ADR-0050): moc som nhat duoc thu va lai (wall clock).
   * Gap va loi duoc ghi nextRetryAtMs = luc loi + 60.000 ms; truoc
   * moc nay patchGaps/patchHtfGaps bo qua (giu trong danh sach,
   * khong goi history). Mac dinh 0 = toi han thu.
   */
  nextRetryAtMs?: number;
}

/** Hotfix WS (ADR-0050): gap va loi cho 60.000 ms moi duoc thu lai. */
export const GAP_RETRY_COOLDOWN_MS = 60_000;

/**
 * Hotfix watchdog im lang WS (§10): socket mo nhung qua 30.000 ms
 * khong co price (luc thi truong mo) thi coi nhu im lang — Hub ep
 * dong qua provider.forceClose("ws-silence"). Nguong 30s do R6
 * quyet: trung nguong on dinh §2/§3 (mot dinh nghia dung chung);
 * tick vang binh thuong ve moi ~1–2s khi thi truong mo, 30s im lang
 * la bat thuong that (vuot do tre feed 18,8s ghi nhan o v0.2.1).
 */
export const WS_SILENCE_THRESHOLD_MS = 30_000;
/** Slice H1/D1 §10 (c): retry tu dong toi da 2 lan/khung/phien start() (T1+T2 chung). */
export const HTF_RETRY_MAX_AUTO = 2;
/** D-WARM-03: 1 lan tu thu lai khung short sau 5 phut (chi 1 lan/khung/phien — ngan sach rieng, khong an ngan sach fail 2 lan). */
export const HTF_SHORT_RETRY_DELAY_MS = 300_000;
/** D-WARM-04: retry M1 tu dong toi da 2 lan/phien start() (60s/180s ke tu luc fail — cung moc T1 HTF). */
export const M1_RETRY_MAX_AUTO = 2;
/** Slice H1/D1 §10 (c) T1: lan retry tu dong 1 sau 60s ke tu luc fail. */
export const HTF_RETRY_DELAY_1_MS = 60_000;
/** Slice H1/D1 §10 (c) T1: lan retry tu dong 2 sau 180s ke tu luc fail. */
export const HTF_RETRY_DELAY_2_MS = 180_000;
/** Slice H1/D1 §10 (b): do dai toi da ly do loi (cat nhu D-55, khong kem URL/key). */
export const HTF_LAST_ERROR_MAX_CHARS = 300;
/**
 * Slice H1/D1 §10.2: symbol co lich su nhieu nam — load HTF tra ve
 * 0 nen da dong thi coi nhu fail (loi parser kieu D1 khong duoc im
 * lang). Khong ap cho symbol that su khong co lich su (khong co
 * trong 4 symbol nay).
 */
export const HTF_ZERO_CANDLES_FAIL_SYMBOLS: readonly string[] = [
  "XAUUSD",
  "XAGUSD",
  "BTCUSDT",
  "ETHUSDT",
];

interface SymbolState {
  provider: IMarketDataProvider;
  priceMode: PriceMode;
  m1: Candle[];
  gaps: Gap[];
  providerStatus: ProviderStatus;
  light: SourceLight;
  latencyMs: number | null;
  lastTickAt: number | null;
  unsubscribeTick: (() => void) | null;
  unsubscribeStatus: (() => void) | null;
  /** HOTFIX #2 (ADR-0032): true khi lan preload lich su gan nhat that bai. */
  historyFailed: boolean;
  /** V11-1: khoang giua cac tick lien tiep (tick.ts, toi da 20 mau) — tinh trung vi. */
  tickIntervals: number[];
  /** V11-1: ts cua tick truoc (de tinh khoang). */
  prevTickTs: number | null;
  /** V11-1: bid/ask gan nhat tu tick (null khi tick khong mang bid/ask). */
  lastBid: number | null;
  lastAsk: number | null;
  /** V11-1: stale=true khi tuoi du lieu vuot nguong (danh gia lazy). */
  stale: boolean;
  /** V11-1: true khi tuoi du lieu vuot 2x nguong — coi nhu provider down. */
  staleDown: boolean;
  /** V11-1: spec hop dong da dang ky cho symbol (neu co). */
  contractSpec?: ContractSpec;
  /** V11-1b: nen HTF da dong theo khung (tu provider hoac seed store). */
  htf: Partial<Record<HtfTimeframe, Candle[]>>;
  /** V11-1b: khung HTF nao lan tai gan nhat loi (start khong throw). */
  htfFailed: Set<HtfTimeframe>;
  /** Slice H1/D1 §10 (b): ly do loi tai HTF gan nhat theo khung. */
  htfLastError: Partial<Record<HtfTimeframe, string>>;
  /** Slice H1/D1 §10 (c): so lan retry TU DONG da dung theo khung trong phien start() nay (T1+T2 chung, toi da 2). */
  htfRetryUsed: Partial<Record<HtfTimeframe, number>>;
  /** Slice H1/D1 §10 (c): moc fail (clock.now()) cua dot fail hien tai theo khung — tinh delay T1 (60s/180s ke tu luc fail). */
  htfRetryFailAtMs: Partial<Record<HtfTimeframe, number>>;
  /** Slice H1/D1 §10 (c): timer T1 dang cho theo khung. */
  htfRetryTimers: Partial<Record<HtfTimeframe, ReturnType<typeof setTimeout>>>;
  /** Slice H1/D1 §10 (c): khung dang retry (chong chay trung — auto + thu cong + reconnect). */
  htfRetryInFlight: Set<HtfTimeframe>;
  /**
   * D-WARM-03: khung HTF nao da tai xong 1 lan (thanh cong hoac fail)
   * — de tinh "short" (chi short sau khi tai xong, khong phai luc
   * chua tai). Dat o recordHtfFailure/clearHtfFailure (2 duong ket
   * thuc duy nhat cua loadHtfFrame).
   */
  htfLoaded: Set<HtfTimeframe>;
  /** D-WARM-03: khung nao da dung 1 lan tu thu lai short (toi da 1/khung/phien). */
  htfShortRetryUsed: Partial<Record<HtfTimeframe, boolean>>;
  /** D-WARM-03: timer tu thu lai short dang cho theo khung. */
  htfShortRetryTimers: Partial<Record<HtfTimeframe, ReturnType<typeof setTimeout>>>;
  /** D-WARM-04: so lan retry M1 TU DONG da dung trong phien start() nay (toi da 2). */
  m1RetryUsed: number;
  /** D-WARM-04: moc fail (clock.now()) cua dot M1 fail hien tai — tinh delay 60s/180s (chi dat khi chuyen sang fail). */
  m1RetryFailAtMs: number | null;
  /** D-WARM-04: timer retry M1 tu dong dang cho. */
  m1RetryTimer: ReturnType<typeof setTimeout> | null;
  /** D-WARM-04: true khi dang retry M1 (chong chay trung). */
  m1RetryInFlight: boolean;
  /** D-WARM-04: tham so preload M1 cua lan start() nay — retry tai lai y nhu luc dau. */
  m1PreloadCount: number;
  m1PreloadSeed?: Candle[];
  /** V11-1b: khoang HTF thieu trong vung seed — va khi reconnect (§2.4). */
  htfGaps: Partial<Record<HtfTimeframe, Gap[]>>;
  /** Hotfix WS (ADR-0050): thong tin dong socket gan nhat (de panel hien). */
  lastWsClose: WsCloseInfo | null;
  /**
   * Hotfix watchdog im lang WS (§10): true khi ma nay da tung nhan
   * tick TU WS (callback subscribe) — tick REST (ingestTick, vd.
   * poll bac XAGUSD 180s) khong dem. Watchdog chi kich hoat khi co
   * nay true: WS cua ma chua bao gio dua du lieu thi im lang la
   * dung thiet ke (XAG khong co tren WS trial), khong phai loi.
   */
  receivedWsTick: boolean;
  /**
   * Hotfix watchdog im lang WS (§10): tuoi du lieu (ms) luc watchdog
   * kich hoat gan nhat — onStatus dung lam detail.silenceMs cho
   * diagnostic "ws-silence". Null khi chua kich hoat / da tieu thu.
   */
  lastSilenceMs: number | null;
  /**
   * Moc lan gan nhat provider bao "connected" (clock cua Hub) —
   * watchdog im lang tinh tuoi tu max(lastTickAt, lastConnectedAt)
   * de socket vua noi lai co 30s an han cho tick dau, khong bi ep
   * dong ngay vi lastTickAt cu tu truoc khi rot. Null khi chua noi.
   */
  lastConnectedAt: number | null;
}

const MIN_MS = 60_000;

function defaultPriceMode(symbol: string): PriceMode {
  return symbol === "XAUUSD" || symbol === "XAGUSD" ? "bid" : "last";
}

/** Loai volume cua provider (V11-1, A3): chua khai thi "unknown", KHONG suy doan. */
function providerVolumeKind(provider: IMarketDataProvider): VolumeKind {
  return provider.volumeKind ?? "unknown";
}

export class MarketDataHub {
  private readonly symbols = new Map<string, SymbolState>();
  private readonly historyCount: number;
  private readonly preloadHistory: boolean;
  private readonly priceModeFor?: (symbol: string) => PriceMode;
  /** V11-1: nguong stale ghi de toan cuc (ms); uu tien hon tinh tu trung vi. */
  private readonly staleThresholdMsOpt?: number;
  /** V11-1: ham tinh nguong stale theo symbol/khung (uu tien sau staleThresholdMs). */
  private readonly staleThresholdFor?: (
    symbol: string,
    timeframeMinutes: number,
  ) => number | undefined;
  /** V11-1: han credit/ngay (mac dinh 800 — Twelve Data Basic Free). */
  private readonly creditDailyCap: number;
  /** V11-1: canh bao khi so du uoc tinh con <= so nay (mac dinh 100). */
  private readonly creditWarnRemaining: number;
  /** V11-1: thoi han spec hop dong (mac dinh 7 ngay). */
  private readonly contractSpecMaxAgeMs: number;
  /** V11-1: nhat ky credit theo ngay (L3). */
  private readonly creditLedger: CreditLedger;
  /** V11-1: ngay (UTC) da phat canh bao / vuot han — moi muc chi phat 1 lan/ngay. */
  private readonly creditWarnedDays = new Set<string>();
  private readonly creditExceededDays = new Set<string>();

  constructor(
    private readonly bus: EventBus,
    private readonly clock: ServerClock,
    opts?: {
      priceModeFor?: (symbol: string) => PriceMode;
      historyCount?: number;
      /**
       * Tai lich su M1 truoc khi subscribe (FR-02). Dat false khi chay
       * replay: de tick tu dung toan bo nen, tranh viec lich su tai
       * truoc chua cac phut ma tick replay se phat lai (tick cho phut
       * da co trong lich su se bi bo qua vi "tre").
       * HOTFIX #2 (ADR-0032): gia tri nay la mac dinh cho moi lan
       * start(); start() nhan them opts.preloadHistory de quyet dinh
       * theo tung lan start (engine: live = true, demo replay = false).
       */
      preloadHistory?: boolean;
      /**
       * V11-1 (D-9): nguong stale ghi de (ms) cho moi symbol. Khong
       * truyen thi Hub tinh tu khoang tick trung vi:
       * max(3 x trung vi, 10s) cho M1 (xem computeStaleThresholdMs).
       */
      staleThresholdMs?: number;
      /** V11-1: ham tinh nguong stale theo symbol/khung (sau staleThresholdMs). */
      staleThresholdFor?: (symbol: string, timeframeMinutes: number) => number | undefined;
      /** V11-1: han credit/ngay (mac dinh TWELVE_DATA_DAILY_CAP = 800). */
      creditDailyCap?: number;
      /** V11-1: canh bao khi so du uoc tinh con <= so nay (mac dinh 100). */
      creditWarnRemaining?: number;
      /** V11-1: thoi han spec hop dong (mac dinh 7 ngay). */
      contractSpecMaxAgeMs?: number;
      /**
       * V11-3 (L-07, D-43): store ben cho ledger credit — khi co,
       * so credit da dung song qua restart app (SQLite). Khong co
       * thi ledger chi luu trong bo nho nhu cu (test, ban web).
       */
      creditUsageStore?: CreditUsageStore;
    },
  ) {
    this.priceModeFor = opts?.priceModeFor;
    this.historyCount = opts?.historyCount ?? 5000;
    this.preloadHistory = opts?.preloadHistory ?? true;
    this.staleThresholdMsOpt = opts?.staleThresholdMs;
    this.staleThresholdFor = opts?.staleThresholdFor;
    this.creditDailyCap = opts?.creditDailyCap ?? TWELVE_DATA_DAILY_CAP;
    this.creditWarnRemaining = opts?.creditWarnRemaining ?? CREDIT_WARN_REMAINING_DEFAULT;
    this.contractSpecMaxAgeMs = opts?.contractSpecMaxAgeMs ?? DEFAULT_CONTRACT_SPEC_MAX_AGE_MS;
    this.creditLedger = new CreditLedger({ store: opts?.creditUsageStore });
  }

  /**
   * Khoi dong symbol: connect provider, dong bo clock, tai lich su M1
   * (neu preload), tai lich su HTF H1/H4/D1 noi tiep (neu preload),
   * roi subscribe tick.
   *
   * HOTFIX #2 (ADR-0032): preload duoc quyet dinh theo tung lan start
   * qua opts.preloadHistory (mac dinh = gia tri constructor) — engine
   * truyen true o live, false o demo replay. Loi history thi tiep tuc
   * voi rong, khong throw (TC-10: mat mang luc khoi dong), NHUNG ghi
   * lai state.historyFailed = true de UI hien note "chua tai duoc
   * lich su" thay vi im lang nhu truoc.
   *
   * V11-1b (D-27, D-26): opts.seededM1 / opts.seededHtf dua du lieu
   * da co trong store vao — Hub dung seed lam state, chi va duoi
   * (1 call history/khung); store trong moi tai toan bo. opts.m1Count
   * doi so nen M1 tai (M30/M45 -> 6000, mac dinh = historyCount 5000).
   * HTF tai noi tiep H1 -> H4 -> D1; loi 1 khung khong throw, khong
   * fail ca start — ghi vao state.htfFailed de warmupStatus() bao
   * failed (nguyen tac HOTFIX #2).
   */
  async start(
    symbol: string,
    provider: IMarketDataProvider,
    opts?: {
      preloadHistory?: boolean;
      /** So nen M1 toi da tai luc start (D-26: M30/M45 -> 6000). */
      m1Count?: number;
      /** Nen M1 da co trong store (warm-start D-27) — chi va duoi. */
      seededM1?: Candle[];
      /** Nen HTF da co trong store theo khung (warm-start D-27). */
      seededHtf?: Partial<Record<HtfTimeframe, Candle[]>>;
    },
  ): Promise<void> {
    this.stop(symbol);
    const state: SymbolState = {
      provider,
      priceMode: this.priceModeFor?.(symbol) ?? defaultPriceMode(symbol),
      m1: [],
      gaps: [],
      providerStatus: "down",
      light: "red",
      latencyMs: null,
      lastTickAt: null,
      unsubscribeTick: null,
      unsubscribeStatus: null,
      historyFailed: false,
      tickIntervals: [],
      prevTickTs: null,
      lastBid: null,
      lastAsk: null,
      stale: false,
      staleDown: false,
      htf: {},
      htfFailed: new Set(),
      htfLastError: {},
      htfRetryUsed: {},
      htfRetryFailAtMs: {},
      htfRetryTimers: {},
      htfRetryInFlight: new Set(),
      htfLoaded: new Set(),
      htfShortRetryUsed: {},
      htfShortRetryTimers: {},
      m1RetryUsed: 0,
      m1RetryFailAtMs: null,
      m1RetryTimer: null,
      m1RetryInFlight: false,
      m1PreloadCount: opts?.m1Count ?? this.historyCount,
      m1PreloadSeed: opts?.seededM1,
      htfGaps: {},
      lastWsClose: null,
      receivedWsTick: false,
      lastSilenceMs: null,
      lastConnectedAt: null,
    };
    this.symbols.set(symbol, state);
    // Dang ky status$ TRUOC connect() de khong lo event "connected" dau tien.
    state.unsubscribeStatus = provider.status$.subscribe((s) => {
      void this.onStatus(symbol, s);
    });
    try {
      await provider.connect();
    } catch (err) {
      this.stop(symbol);
      throw err;
    }
    // Dong bo dong ho voi gio server (NFR-07, lech <= 1s). Loi sync
    // khong lam fail start — clock giu offset hien tai (mac dinh 0
    // = gio may). Luu y: Twelve Data serverTime() ton 1 credit/call
    // nen chi dong bo 1 lan luc start, khong dong bo dinh ky.
    // V11-1 (L3): ghi nhan 1 credit /quote khi sync thanh cong.
    try {
      await this.clock.sync(() => provider.serverTime());
      this.recordCredit(provider.id, "quote", symbol);
    } catch {
      // Giu offset hien tai.
    }
    const now = this.clock.now();
    const preload = opts?.preloadHistory ?? this.preloadHistory;
    if (preload) {
      await this.preloadM1(symbol, state, provider, now, state.m1PreloadCount, state.m1PreloadSeed);
      // D-WARM-04: M1 loi luc start -> len lich tu thu lai 2x
      // (60s/180s ke tu luc fail) thay vi im lang tich live.
      if (state.historyFailed) {
        if (state.m1RetryFailAtMs === null) state.m1RetryFailAtMs = this.clock.now();
        this.scheduleAutoM1Retry(symbol, state);
      }
      await this.loadHtf(symbol, state, provider, now, opts?.seededHtf);
      // Slice H1/D1 §10 (c) T1: khung nao fail luc start thi len lich
      // retry tu dong (lan 1 sau 60s, lan 2 sau 180s ke tu luc fail).
      for (const tf of HTF_TIMEFRAMES) {
        if (state.htfFailed.has(tf)) this.scheduleAutoHtfRetry(symbol, state, tf);
      }
    }
    state.unsubscribeTick = provider.subscribe([symbol], (t) => {
      // Hotfix watchdog im lang WS (§10): chi tick TU WS moi danh
      // dau "da nhan du lieu WS" — tick REST (ingestTick, vd. poll
      // bac XAGUSD 180s) khong dem, vi WS cua ma do im lang la dung
      // theo thiet ke (XAG khong co tren WS trial) chu khong phai loi.
      state.receivedWsTick = true;
      this.onTick(symbol, t);
    });
    // V11-1 (L3): WS ton 1 credit/symbol (Twelve Data) moi lan subscribe.
    this.recordCredit(provider.id, "ws-subscribe", symbol);
  }

  stop(symbol: string): void {
    const state = this.symbols.get(symbol);
    if (!state) return;
    // Slice H1/D1 §10 (c): huy timer retry T1 dang cho — khong retry
    // vao state da huy.
    for (const tf of HTF_TIMEFRAMES) {
      this.clearHtfRetryTimer(state, tf);
      this.clearShortHtfRetryTimer(state, tf);
    }
    // D-WARM-04: huy timer retry M1 tu dong dang cho.
    this.clearM1RetryTimer(state);
    state.unsubscribeTick?.();
    state.unsubscribeStatus?.();
    this.symbols.delete(symbol);
  }

  // ---- Warm-up HTF (V11-1b §6.1) ----

  /**
   * Trang thai warm-up cua 1 khung HTF. Tra null khi symbol chua
   * start(). `ready` = du >= 600 nen da dong; `failed` = lan tai
   * gan nhat cua khung nay loi. D-WARM-03: `short` = da tai xong ma
   * thieu (< 600), khong loi — khung short khong phai failed (0 nen
   * cua symbol ngoai 4 GoldPulse cung la short vi khong bi fail).
   */
  warmupStatus(symbol: string, tf: HtfTimeframe): WarmupStatus | null {
    const state = this.symbols.get(symbol);
    if (!state) return null;
    const closedCount = (state.htf[tf] ?? []).filter((c) => c.closed === true).length;
    const ready = closedCount >= HTF_WARMUP_MIN_CLOSED;
    const failed = state.htfFailed.has(tf);
    const short =
      state.htfLoaded.has(tf) &&
      !ready &&
      !failed &&
      (closedCount > 0 || !HTF_ZERO_CANDLES_FAIL_SYMBOLS.includes(symbol));
    return {
      symbol,
      tf,
      closedCount,
      required: HTF_WARMUP_MIN_CLOSED,
      ready,
      failed,
      short,
      shortRetryPending: state.htfShortRetryTimers[tf] !== undefined,
      lastError: state.htfLastError[tf] ?? null,
    };
  }

  /**
   * Slice H1/D1 §10 (c): true khi co khung HTF cua symbol dang retry
   * (de UI disable nut "Tai lai"). False khi symbol chua start().
   */
  htfRetryInFlight(symbol: string): boolean {
    const state = this.symbols.get(symbol);
    return state !== undefined && state.htfRetryInFlight.size > 0;
  }

  /**
   * Slice H1/D1 §10 (c) T3: retry thu cong tat ca khung HTF dang fail
   * cua symbol — VUOT ngan sach tu dong (nguoi dung chu dong yeu cau).
   * Tuan tu theo thu tu H1 -> H4 -> D1. Khong throw, khong fail start.
   */
  async retryFailedHtf(symbol: string): Promise<void> {
    const state = this.symbols.get(symbol);
    if (!state) return;
    for (const tf of HTF_TIMEFRAMES) {
      if (!state.htfFailed.has(tf)) continue;
      await this.attemptHtfRetry(symbol, state, tf, true);
    }
  }

  /**
   * D-WARM-03 (T3 cho short): tai lai TOAN BO cac khung HTF dang
   * short cua symbol bang cua so mo rong 1000 bucket (khong dung
   * duong seed — seed chi va duoi, khong sua duoc thieu). Vuot ngan
   * sach tu dong nhu retryFailedHtf. Khong throw.
   */
  async reloadShortHtf(symbol: string): Promise<void> {
    const state = this.symbols.get(symbol);
    if (!state) return;
    for (const tf of HTF_TIMEFRAMES) {
      const w = this.warmupStatus(symbol, tf);
      if (w === null || !w.short) continue;
      await this.attemptHtfShortReload(symbol, state, tf, HTF_LOAD_COUNT);
    }
  }

  /**
   * D-WARM-04 (T3 cho M1): retry thu cong lich su M1 khi preload loi
   * — vuot ngan sach tu dong (nguoi dung chu dong yeu cau). Khong throw.
   */
  async retryFailedM1(symbol: string): Promise<void> {
    const state = this.symbols.get(symbol);
    if (!state || !state.historyFailed) return;
    await this.attemptM1Retry(symbol, state, true);
  }

  /**
   * D-WARM-04: true khi M1 cua symbol dang retry (de UI disable nut
   * "Tai lai lich su M1"). False khi symbol chua start().
   */
  m1RetryInFlight(symbol: string): boolean {
    const state = this.symbols.get(symbol);
    return state !== undefined && state.m1RetryInFlight;
  }

  /**
   * D-WARM-04 (R5 §4): true khi con luot tu thu lai M1 dang cho
   * (timer tu thu da len lich) HOAC dang chay — de UI chon cau note
   * M1 ("dang thu tai lai" chi dung khi con luot). False khi symbol
   * chua start() hoac da het ngan sach tu dong va khong luot nao
   * dang chay. Luot tay dang chay cung tinh la dang chay (cau "dang
   * thu tai lai" dung vi dang retry that).
   */
  m1AutoRetryPending(symbol: string): boolean {
    const state = this.symbols.get(symbol);
    return state !== undefined && (state.m1RetryTimer !== null || state.m1RetryInFlight);
  }

  /**
   * Ban sao nen HTF DA DONG cua khung (tu provider hoac seed store).
   * Nen dang chay KHONG co o day — consumer dung
   * hub.candles(symbol, 60/240/1440) (gop M1) de lay bucket chay.
   */
  htfCandles(symbol: string, tf: HtfTimeframe): Candle[] {
    const state = this.symbols.get(symbol);
    if (!state) return [];
    return (state.htf[tf] ?? []).filter((c) => c.closed === true).map((c) => ({ ...c }));
  }

  /**
   * Nen M1 da luu gop thanh khung N phut (gom ca nen dang chay).
   * Rieng M1 tra truc tiep ban sao nen da luu de giu co missing /
   * gapFilled / closed — CandleAggregator.aggregate tao nen moi va
   * danh mat cac co nay.
   */
  candles(symbol: string, timeframeMinutes: number): Candle[] {
    const state = this.symbols.get(symbol);
    if (!state) return [];
    if (timeframeMinutes === 1) return state.m1.map((c) => ({ ...c }));
    const out = CandleAggregator.aggregate(state.m1, timeframeMinutes);
    // Lan co missing / gapFilled tu nen M1 thanh phan sang nen gop:
    // nen gop chua bat ky phut nao thieu du lieu thi danh dau missing,
    // neu cac phut thieu da duoc va xong thi danh dau gapFilled.
    const bucketMs = timeframeMinutes * MIN_MS;
    for (const agg of out) {
      const parts = state.m1.filter((c) => c.ts >= agg.ts && c.ts < agg.ts + bucketMs);
      if (parts.some((c) => c.missing === true && c.gapFilled !== true)) {
        agg.missing = true;
      } else if (parts.some((c) => c.gapFilled === true)) {
        agg.gapFilled = true;
      }
    }
    const lastM1 = state.m1[state.m1.length - 1];
    const lastOut = out[out.length - 1];
    if (lastM1 && !lastM1.closed && lastOut) lastOut.closed = false;
    return out;
  }

  currentCandle(symbol: string, timeframeMinutes: number): Candle | null {
    const all = this.candles(symbol, timeframeMinutes);
    const last = all[all.length - 1];
    return last ? { ...last } : null;
  }

  getSourceState(symbol: string, nowMs?: number): SourceState {
    const now = nowMs ?? this.clock.now();
    const state = this.symbols.get(symbol);
    const marketClosed = goldMarketStatus(symbol, now) === "closed";
    if (!state) {
      return {
        symbol,
        light: "red",
        latencyMs: null,
        lastTickAt: null,
        marketClosed,
        providerStatus: "down",
        historyFailed: false,
        dataAgeMs: null,
        stale: false,
        bid: null,
        ask: null,
        mid: null,
        spread: null,
        lastWsClose: null,
        circuitState: null,
      };
    }
    this.refreshStale(symbol, state, now);
    return {
      symbol,
      light: state.light,
      latencyMs: state.latencyMs,
      lastTickAt: state.lastTickAt,
      marketClosed,
      providerStatus: this.effectiveProviderStatus(state),
      historyFailed: state.historyFailed,
      dataAgeMs: state.lastTickAt === null ? null : Math.max(0, now - state.lastTickAt),
      stale: state.stale,
      bid: state.lastBid,
      ask: state.lastAsk,
      mid:
        state.lastBid !== null && state.lastAsk !== null
          ? (state.lastBid + state.lastAsk) / 2
          : null,
      spread:
        state.lastBid !== null && state.lastAsk !== null ? state.lastAsk - state.lastBid : null,
      lastWsClose: state.lastWsClose,
      circuitState: state.provider.circuitState?.() ?? null,
    };
  }

  /**
   * Co chat luong du lieu hien tai cua symbol (V11-1, §1.1).
   * Tra null khi symbol chua start(). nowMs mac dinh = clock.now();
   * goi voi gio mo phong (tick time) khi chay replay/demo.
   */
  dataQuality(symbol: string, candleTs?: number, nowMs?: number): DataQuality | null {
    const now = nowMs ?? this.clock.now();
    const state = this.symbols.get(symbol);
    if (!state) return null;
    this.refreshStale(symbol, state, now);
    const candle =
      candleTs !== undefined
        ? state.m1.find((x) => x.ts === candleTs)
        : state.m1[state.m1.length - 1];
    const spread =
      state.lastBid !== null && state.lastAsk !== null ? state.lastAsk - state.lastBid : null;
    return computeDataQuality({
      dataAgeMs: state.lastTickAt === null ? null : Math.max(0, now - state.lastTickAt),
      staleThresholdMs: this.staleThresholdMs(symbol),
      hasUnpatchedGap: state.gaps.length > 0,
      providerDown: this.effectiveProviderStatus(state) === "down",
      spread,
      volumeKind: providerVolumeKind(state.provider),
      volume: candle?.v ?? 0,
    });
  }

  /**
   * Nguong stale hien tai cua symbol (ms) — uu tien: cau hinh ghi de
   * -> ham staleThresholdFor -> tinh tu khoang tick trung vi
   * (max(3 x trung vi, 10s), M1) -> mac dinh 10s.
   * V11-3: ham staleThresholdFor duoc phep tra undefined (khong ghi
   * de cho symbol nay) — roi xuong tinh tu trung vi nhu cu.
   */
  staleThresholdMs(symbol: string): number {
    if (this.staleThresholdMsOpt !== undefined) return this.staleThresholdMsOpt;
    if (this.staleThresholdFor !== undefined) {
      const override = this.staleThresholdFor(symbol, 1);
      if (override !== undefined) return override;
    }
    const state = this.symbols.get(symbol);
    if (state !== undefined && state.tickIntervals.length >= MIN_TICK_INTERVAL_SAMPLES) {
      return computeStaleThresholdMs(median(state.tickIntervals), 1);
    }
    return DEFAULT_STALE_THRESHOLD_MS;
  }

  isDataReliable(symbol: string, candleTs: number, nowMs?: number): boolean {
    const now = nowMs ?? this.clock.now();
    const state = this.symbols.get(symbol);
    // GD4 (ghi chu GD1): symbol chua tung start() thi khong co du lieu that
    // nao de tin — tra false thay vi true (truoc day mac dinh true).
    if (!state) return false;
    // V11-1 (D-9, A2 dieu kien 5): stale hoac provider down (ke ca
    // down do stale) thi khong tin duoc — chan PRE + Decision Gate.
    this.refreshStale(symbol, state, now);
    if (state.stale) return false;
    if (this.effectiveProviderStatus(state) === "down") return false;
    const c = state.m1.find((x) => x.ts === candleTs);
    if (c && c.missing === true && c.gapFilled !== true) return false;
    return true;
  }

  marketStatus(symbol: string, nowMs?: number): "open" | "closed" {
    return goldMarketStatus(symbol, nowMs ?? this.clock.now());
  }

  alertsPaused(symbol: string, nowMs?: number): boolean {
    const now = nowMs ?? this.clock.now();
    const state = this.symbols.get(symbol);
    // V11-1: stale qua 2x nguong coi nhu provider down -> tam dung canh bao.
    if (state !== undefined) {
      this.refreshStale(symbol, state, now);
      if (this.effectiveProviderStatus(state) === "down") return true;
    }
    return this.marketStatus(symbol, now) === "closed";
  }

  // ---- Credit (V11-1, L3) ----

  /**
   * Ghi nhan credit da dung (goi cong khai de app/provider bao cao
   * them; Hub tu ghi o start()/patchGaps). Tra ve tong da dung cua
   * provider trong ngay (UTC) sau khi ghi.
   */
  recordCreditUse(
    providerId: string,
    kind: "ws-subscribe" | "history" | "quote",
    symbol: string,
    atMs?: number,
  ): number {
    const now = atMs ?? this.clock.now();
    const credits = creditCost(providerId, kind);
    if (credits <= 0) return this.creditLedger.usedToday(providerId, now);
    const used = this.creditLedger.record(providerId, symbol, credits, now);
    this.checkCreditCap(providerId, now);
    return used;
  }

  /** Tong hop credit Twelve Data trong ngay — dung cho UI trang thai (V11-3). */
  creditUsage(nowMs?: number): CreditUsage & { silverPollingStopped: boolean } {
    const now = nowMs ?? this.clock.now();
    const usage = this.creditLedger.usageToday(
      "twelvedata",
      this.creditDailyCap,
      this.creditWarnRemaining,
      now,
    );
    return { ...usage, silverPollingStopped: usage.exceeded };
  }

  /**
   * true khi duoc phep poll bac XAG/USD qua REST (chua vuot han).
   * Vuot han -> dung poll bac va bao ro (khong am tham bo qua) —
   * app doc co nay truoc moi lan poll (xem SILVER_POLL_INTERVAL_MS).
   */
  silverPollingAllowed(nowMs?: number): boolean {
    return !this.creditUsage(nowMs).exceeded;
  }

  /** true khi den ky poll bac: chua poll bao gio, hoac da qua 180s ke tu lan truoc. */
  silverPollDue(lastPollAtMs: number | null, nowMs?: number): boolean {
    const now = nowMs ?? this.clock.now();
    if (lastPollAtMs === null) return true;
    return now - lastPollAtMs >= SILVER_POLL_INTERVAL_MS;
  }

  // ---- Contract specs (V11-1, §1.5) ----

  /** Dang ky spec hop dong cho symbol (tu provider/manual config — ghi ro source/fetchedAt). */
  setContractSpec(spec: ContractSpec): void {
    const state = this.symbols.get(spec.symbol);
    if (state !== undefined) state.contractSpec = spec;
  }

  /** Spec da dang ky (ke ca het han); null khi chua co. */
  contractSpec(symbol: string): ContractSpec | null {
    return this.symbols.get(symbol)?.contractSpec ?? null;
  }

  /**
   * Spec chi dung de tinh size khi con han (qua isContractSpecFresh).
   * Het han -> null: KHONG tinh size tu spec cu.
   */
  usableContractSpec(symbol: string, nowMs?: number): ContractSpec | null {
    const spec = this.contractSpec(symbol);
    if (spec === null) return null;
    const now = nowMs ?? this.clock.now();
    return isContractSpecFresh(spec, this.contractSpecMaxAgeMs, now) ? spec : null;
  }

  // ---- Snapshot fingerprint (V11-1, TC-23) ----

  /**
   * Dung 1 dong market_snapshots tu trang thai Hub hien tai (dataSource
   * + khoang thoi gian + so nen de backtest tai lap). Tra null khi
   * symbol chua start hoac chua co nen nao. Ghi xuong SQLite do app
   * dam nhiem (SqlJsCandleStore.saveMarketSnapshot) — Hub khong cam DB.
   */
  snapshotFingerprint(
    symbol: string,
    timeframeMinutes: number,
    nowMs?: number,
  ): MarketSnapshotRow | null {
    const now = nowMs ?? this.clock.now();
    const state = this.symbols.get(symbol);
    if (!state) return null;
    const candles = this.candles(symbol, timeframeMinutes);
    if (candles.length === 0) return null;
    const first = candles[0] as Candle;
    const lastCandle = candles[candles.length - 1] as Candle;
    const quality = this.dataQuality(symbol, lastCandle.ts, now);
    if (quality === null) return null;
    const src = this.getSourceState(symbol, now);
    return buildMarketSnapshotRow({
      symbol,
      provider: state.provider.id,
      timeframe: `M${timeframeMinutes}`,
      ts: now,
      bid: src.bid,
      ask: src.ask,
      last: lastCandle.c,
      spread: src.spread,
      dataAgeMs: quality.dataAgeMs,
      quality,
      fingerprint: {
        dataSource: state.provider.id,
        fromTs: first.ts,
        toTs: lastCandle.ts,
        candleCount: candles.length,
      },
    });
  }

  // ---- Preload M1 + HTF (V11-1b §4, §2.4) ----

  /**
   * Tai lich su M1: seed (neu co) lam state, chi va duoi; seed
   * trong thi tai toan bo nhu cu. Loi history thi tiep tuc voi
   * rong/seed, khong throw (HOTFIX #2) — danh dau historyFailed.
   */
  private async preloadM1(
    symbol: string,
    state: SymbolState,
    provider: IMarketDataProvider,
    now: number,
    m1Count: number,
    seededM1?: Candle[],
  ): Promise<void> {
    const vk = providerVolumeKind(provider);
    const validated =
      seededM1 !== undefined && seededM1.length > 0 ? this.validateSeed(seededM1) : null;
    if (validated !== null) {
      // Warm-start D-27: seed lam state, chi va duoi.
      state.m1 = validated.candles;
      state.gaps = this.findSeedGaps(validated.candles, MIN_MS);
      const lastTs = validated.candles[validated.candles.length - 1]?.ts ?? 0;
      try {
        const tail = await provider.history(symbol, "1m", lastTs + MIN_MS, now);
        // V11-1 (L3): ghi nhan 1 credit/lan goi history (Twelve Data) — V12-04.
        this.recordCredit(provider.id, "history", symbol);
        const { kept } = filterWeekendFillerCandles(symbol, tail);
        const fresh = kept
          .filter((c) => c.ts > lastTs)
          .sort((a, b) => a.ts - b.ts)
          .map((c) => ({ ...c, closed: true, volumeKind: c.volumeKind ?? vk }));
        const byTs = new Map(state.m1.map((c) => [c.ts, c] as const));
        for (const c of fresh) byTs.set(c.ts, c);
        state.m1 = [...byTs.values()].sort((a, b) => a.ts - b.ts);
        state.historyFailed = false;
      } catch {
        // Va duoi loi: giu seed, danh dau de UI biet lich su chua du.
        state.historyFailed = true;
      }
      return;
    }
    try {
      const hist = await provider.history(symbol, "1m", now - m1Count * MIN_MS, now);
      // V11-1 (L3): ghi nhan 1 credit/lan goi history (Twelve Data) — V12-04.
      this.recordCredit(provider.id, "history", symbol);
      // Loc nen filler cuoi tuan cua vang truoc khi dua vao chi bao
      // (GĐ6, ADR-0025 — weekend-filler.ts): nen filler trong lich su
      // troi nhu nen that, lam lech chi bao de quy.
      const { kept } = filterWeekendFillerCandles(symbol, hist);
      // V11-1: gan nhan volumeKind cho nen lich su (provider khai
      // thi giu, chua khai thi mac dinh "unknown" — KHONG suy doan).
      state.m1 = [...kept]
        .sort((a, b) => a.ts - b.ts)
        .map((c) => ({ ...c, closed: true, volumeKind: c.volumeKind ?? vk }));
      state.historyFailed = false;
    } catch {
      // Loi history thi tiep tuc voi rong, khong throw (TC-10: mat mang luc khoi dong).
      // HOTFIX #2 (ADR-0032): danh dau that bai de UI hien note, dung im lang.
      state.m1 = [];
      state.historyFailed = true;
    }
  }

  /**
   * Tai lich su HTF noi tiep H1 -> H4 -> D1 (§2.4): vua ton trong
   * hang doi credit (§5), vua de loi khung nao khong chan khung khac.
   * Moi khung: seed (neu co) + va duoi, hoac tai toan bo 600 nen.
   * Loi 1 khung: khong throw — ghi vao state.htfFailed, giu seed
   * (neu co) de chart van co du lieu.
   */
  private async loadHtf(
    symbol: string,
    state: SymbolState,
    provider: IMarketDataProvider,
    now: number,
    seededHtf?: Partial<Record<HtfTimeframe, Candle[]>>,
  ): Promise<void> {
    for (const tf of HTF_TIMEFRAMES) {
      await this.loadHtfFrame(symbol, state, provider, now, tf, seededHtf?.[tf]);
    }
  }

  /**
   * Tai 1 khung HTF (tach tu loadHtf de retry theo khung — slice
   * H1/D1 §10 (c)): seed (neu co) + va duoi, hoac tai toan bo 1000 nen.
   * Khong throw. Thanh cong: xoa failed/lastError + don trang thai
   * retry cua khung. That bai (throw hoac 0 nen dong — §10.2): ghi
   * htfFailed + htfLastError + diagnostic "htf-load-failed". Tai xong
   * ma thieu (< 600), khong loi: diagnostic "htf-load-short" + len
   * lich 1 lan tu thu lai (D-WARM-03). `loadCount` chi dung cho duong
   * tai toan bo (mac dinh HTF_LOAD_COUNT = 1000; leo thang 1500 cho
   * tu thu lai short) — duong seed khong dung so nay.
   */
  private async loadHtfFrame(
    symbol: string,
    state: SymbolState,
    provider: IMarketDataProvider,
    now: number,
    tf: HtfTimeframe,
    seed?: Candle[],
    loadCount: number = HTF_LOAD_COUNT,
  ): Promise<void> {
    const vk = providerVolumeKind(provider);
    const bucketMs = htfTimeframeMs(tf);
    const validated = seed !== undefined && seed.length > 0 ? this.validateSeed(seed) : null;
    if (validated !== null) {
      state.htf[tf] = validated.candles;
      state.htfGaps[tf] = this.findSeedGaps(validated.candles, bucketMs);
      const lastTs = validated.candles[validated.candles.length - 1]?.ts ?? 0;
      try {
        const tail = await provider.history(
          symbol,
          htfToHistoryTimeframe(tf),
          lastTs + bucketMs,
          now,
        );
        this.recordCredit(provider.id, "history", symbol);
        const fresh = this.prepareHtfCandles(symbol, tf, tail, vk);
        const byTs = new Map(state.htf[tf]?.map((c) => [c.ts, c] as const) ?? []);
        for (const c of fresh) {
          if (c.ts > lastTs) byTs.set(c.ts, c);
        }
        state.htf[tf] = [...byTs.values()].sort((a, b) => a.ts - b.ts);
        if (this.isHtfZeroCandlesFail(symbol, state.htf[tf] ?? [])) {
          this.recordHtfFailure(symbol, state, tf, new Error("không có nến nào trả về"));
          return;
        }
        this.clearHtfFailure(state, tf);
        this.afterHtfLoad(symbol, state, tf);
        this.checkHtfDivergence(symbol, state, tf, fresh);
      } catch (err) {
        this.recordHtfFailure(symbol, state, tf, err);
      }
      return;
    }
    try {
      const fetched = await provider.history(
        symbol,
        htfToHistoryTimeframe(tf),
        now - loadCount * bucketMs,
        now,
      );
      this.recordCredit(provider.id, "history", symbol);
      const candles = this.prepareHtfCandles(symbol, tf, fetched, vk);
      state.htf[tf] = candles;
      state.htfGaps[tf] = [];
      if (this.isHtfZeroCandlesFail(symbol, candles)) {
        this.recordHtfFailure(symbol, state, tf, new Error("không có nến nào trả về"));
        return;
      }
      this.clearHtfFailure(state, tf);
      this.afterHtfLoad(symbol, state, tf);
      this.checkHtfDivergence(symbol, state, tf, candles);
    } catch (err) {
      state.htf[tf] = [];
      state.htfGaps[tf] = [];
      this.recordHtfFailure(symbol, state, tf, err);
    }
  }

  /**
   * Slice H1/D1 §10.2: load HTF tra ve 0 nen da dong cho 1 trong 4
   * symbol GoldPulse (deu co lich su nhieu nam) thi coi nhu fail —
   * loi parser kieu D1 khong duoc im lang.
   */
  private isHtfZeroCandlesFail(symbol: string, candles: readonly Candle[]): boolean {
    if (!HTF_ZERO_CANDLES_FAIL_SYMBOLS.includes(symbol)) return false;
    return candles.filter((c) => c.closed === true).length === 0;
  }

  /**
   * Slice H1/D1 §10 (b): ghi 1 khung HTF fail — htfFailed +
   * htfLastError (cat 300 ky tu nhu D-55, khong kem URL/key — thong
   * diep loi tu fetchJson da cat san, khong chua URL) + diagnostic
   * "htf-load-failed" {tf, error} de engine ghi ben. Moc fail
   * (failAtMs) chi dat khi khung CHUYEN sang fail (dot fail hien
   * tai) — retry that bai giu nguyen moc de tinh delay T1 60s/180s
   * ke tu luc fail dau.
   */
  private recordHtfFailure(
    symbol: string,
    state: SymbolState,
    tf: HtfTimeframe,
    err: unknown,
  ): void {
    const message = (err instanceof Error ? err.message : String(err)).slice(
      0,
      HTF_LAST_ERROR_MAX_CHARS,
    );
    if (!state.htfFailed.has(tf)) {
      state.htfRetryFailAtMs[tf] = this.clock.now();
    }
    state.htfFailed.add(tf);
    state.htfLastError[tf] = message;
    // D-WARM-03: khung da tai xong (du fail) — danh dau loaded de
    // warmupStatus() tinh "short" dung; huy timer tu thu lai short
    // dang cho (khung gio la failed, may retry fail T1 tiep quan).
    state.htfLoaded.add(tf);
    this.clearShortHtfRetryTimer(state, tf);
    this.bus.emit("diagnostic", {
      kind: "htf-load-failed",
      symbol,
      detail: { tf, error: message },
    });
  }

  /**
   * Slice H1/D1 §10 (b)/(c): khung tai thanh cong — xoa failed +
   * lastError + don sach trang thai retry cua khung (ngan sach, moc
   * fail, timer cho).
   */
  private clearHtfFailure(state: SymbolState, tf: HtfTimeframe): void {
    state.htfFailed.delete(tf);
    delete state.htfLastError[tf];
    delete state.htfRetryUsed[tf];
    delete state.htfRetryFailAtMs[tf];
    this.clearHtfRetryTimer(state, tf);
    // D-WARM-03: khung da tai xong — danh dau loaded; neu tai xong
    // ma ready thi huy timer tu thu lai short dang cho (khong can nua).
    state.htfLoaded.add(tf);
    this.clearShortHtfRetryTimer(state, tf);
  }

  /** Slice H1/D1 §10 (c): huy timer T1 dang cho cua 1 khung (neu co). */
  private clearHtfRetryTimer(state: SymbolState, tf: HtfTimeframe): void {
    const timer = state.htfRetryTimers[tf];
    if (timer !== undefined) {
      clearTimeout(timer);
      delete state.htfRetryTimers[tf];
    }
  }

  /**
   * Slice H1/D1 §10 (c): 1 lan retry khung HTF — dung chung cho
   * T1 (timer), T2 (reconnect) va T3 (thu cong). `manual=true`
   * (T3) vuot ngan sach tu dong; `manual=false` tieu 1 luot tu dong
   * (T1+T2 chung, toi da 2/khung/phien start()). Khung dang retry
   * thi bo qua (chong chay trung). That bai van fail → len lich lan
   * tu dong ke tiep neu con ngan sach. Khong throw.
   */
  private async attemptHtfRetry(
    symbol: string,
    state: SymbolState,
    tf: HtfTimeframe,
    manual: boolean,
  ): Promise<void> {
    // Lan retry nay thay the timer T1 dang cho (neu co) — lich moi
    // duoc tinh lai sau lan thu nay (neu van fail + con ngan sach).
    this.clearHtfRetryTimer(state, tf);
    if (state.htfRetryInFlight.has(tf)) return;
    if (!manual) {
      const used = state.htfRetryUsed[tf] ?? 0;
      if (used >= HTF_RETRY_MAX_AUTO) return;
      state.htfRetryUsed[tf] = used + 1;
    }
    state.htfRetryInFlight.add(tf);
    try {
      const seed = (state.htf[tf] ?? []).length > 0 ? state.htf[tf] : undefined;
      await this.loadHtfFrame(symbol, state, state.provider, this.clock.now(), tf, seed);
    } finally {
      state.htfRetryInFlight.delete(tf);
    }
    if (state.htfFailed.has(tf)) this.scheduleAutoHtfRetry(symbol, state, tf);
  }

  /**
   * Slice H1/D1 §10 (c) T1: len lich lan retry tu dong ke tiep cho
   * 1 khung. Lan 1 sau 60s ke tu luc fail, lan 2 sau 180s ke tu luc
   * fail (tinh tu moc failAtMs — T2 tieu som 1 luot thi lan sau van
   * dung moc goc). Het ngan sach thi khong len lich nua.
   */
  private scheduleAutoHtfRetry(symbol: string, state: SymbolState, tf: HtfTimeframe): void {
    const used = state.htfRetryUsed[tf] ?? 0;
    if (used >= HTF_RETRY_MAX_AUTO) return;
    const failAtMs = state.htfRetryFailAtMs[tf] ?? this.clock.now();
    const targetDelay = used + 1 === 1 ? HTF_RETRY_DELAY_1_MS : HTF_RETRY_DELAY_2_MS;
    const delay = Math.max(0, failAtMs + targetDelay - this.clock.now());
    this.clearHtfRetryTimer(state, tf);
    state.htfRetryTimers[tf] = setTimeout(() => {
      delete state.htfRetryTimers[tf];
      // State co the da bi thay (start() moi) hoac stop() — chi chay
      // khi state nay van la state hien tai cua symbol.
      if (this.symbols.get(symbol) !== state) return;
      void this.attemptHtfRetry(symbol, state, tf, false);
    }, delay);
  }

  /**
   * Slice H1/D1 §10 (c) T2: retry tu dong cac khung HTF con fail
   * (tieu ngan sach nhu T1 — goi sau khi reconnect thanh cong).
   */
  private async retryFailedHtfAuto(symbol: string): Promise<void> {
    const state = this.symbols.get(symbol);
    if (!state) return;
    for (const tf of HTF_TIMEFRAMES) {
      if (!state.htfFailed.has(tf)) continue;
      await this.attemptHtfRetry(symbol, state, tf, false);
    }
  }

  /** D-WARM-03: huy timer tu thu lai short dang cho cua 1 khung (neu co). */
  private clearShortHtfRetryTimer(state: SymbolState, tf: HtfTimeframe): void {
    const timer = state.htfShortRetryTimers[tf];
    if (timer !== undefined) {
      clearTimeout(timer);
      delete state.htfShortRetryTimers[tf];
    }
  }

  /**
   * D-WARM-03: hook sau 1 lan tai HTF thanh cong — tai xong ma thieu
   * (< 600), khong loi: ghi diagnostic "htf-load-short" {tf,
   * closedCount, required} + len lich 1 lan tu thu lai sau 5 phut
   * (cua so leo thang 1500). Chi chay khi warmupStatus() bao short.
   */
  private afterHtfLoad(symbol: string, state: SymbolState, tf: HtfTimeframe): void {
    const w = this.warmupStatus(symbol, tf);
    if (w === null || !w.short) return;
    this.bus.emit("diagnostic", {
      kind: "htf-load-short",
      symbol,
      detail: { tf, closedCount: w.closedCount, required: w.required },
    });
    this.scheduleShortHtfRetry(symbol, state, tf);
  }

  /**
   * D-WARM-03: len lich 1 lan tu thu lai khung short sau 5 phut voi
   * cua so 1500 bucket. Ngan sach rieng (1 lan/khung/phien) — khong
   * chung voi ngan sach fail 2 lan cua §10, khong an ngan sach cua nhau.
   */
  private scheduleShortHtfRetry(symbol: string, state: SymbolState, tf: HtfTimeframe): void {
    if (state.htfShortRetryUsed[tf] === true) return;
    if (state.htfShortRetryTimers[tf] !== undefined) return;
    state.htfShortRetryUsed[tf] = true;
    state.htfShortRetryTimers[tf] = setTimeout(() => {
      delete state.htfShortRetryTimers[tf];
      // State co the da bi thay (start() moi) hoac stop() — chi chay
      // khi state nay van la state hien tai cua symbol.
      if (this.symbols.get(symbol) !== state) return;
      void this.attemptHtfShortReload(symbol, state, tf, HTF_SHORT_LOAD_COUNT);
    }, HTF_SHORT_RETRY_DELAY_MS);
  }

  /**
   * D-WARM-03: 1 lan tai lai TOAN BO khung short (seed = undefined —
   * duong seed chi va duoi, khong sua duoc thieu), voi cua so
   * `loadCount` (1500 cho tu thu lai, 1000 cho thu cong). Khung dang
   * reload thi bo qua (chong chay trung — dung chung tap in-flight
   * voi retry fail de UI disable nut). That bai -> di vao may retry
   * fail (T1) nhu cu. Van short sau lan tu thu lai -> khong tu thu
   * nua (ngan sach 1 lan da dung), chi con nut tay. Khong throw.
   */
  private async attemptHtfShortReload(
    symbol: string,
    state: SymbolState,
    tf: HtfTimeframe,
    loadCount: number,
  ): Promise<void> {
    // Lan tai lai nay thay the timer tu thu lai short dang cho (neu
    // co) — thu cong thay the luot tu dong dang cho, khong len lich
    // lai (ngan sach 1 lan/khung/phien da dung luc len lich).
    this.clearShortHtfRetryTimer(state, tf);
    if (state.htfRetryInFlight.has(tf)) return;
    state.htfRetryInFlight.add(tf);
    try {
      await this.loadHtfFrame(
        symbol,
        state,
        state.provider,
        this.clock.now(),
        tf,
        undefined,
        loadCount,
      );
    } finally {
      state.htfRetryInFlight.delete(tf);
    }
    if (state.htfFailed.has(tf)) this.scheduleAutoHtfRetry(symbol, state, tf);
  }

  /** D-WARM-04: huy timer retry M1 tu dong dang cho (neu co). */
  private clearM1RetryTimer(state: SymbolState): void {
    if (state.m1RetryTimer !== null) {
      clearTimeout(state.m1RetryTimer);
      state.m1RetryTimer = null;
    }
  }

  /**
   * D-WARM-04 (T1 cho M1): len lich lan retry M1 tu dong ke tiep.
   * Lan 1 sau 60s ke tu luc fail, lan 2 sau 180s ke tu luc fail
   * (tinh tu moc failAtMs — T2 tieu som 1 luot thi lan sau van dung
   * moc goc). Het ngan sach (2 lan) thi khong len lich nua.
   */
  private scheduleAutoM1Retry(symbol: string, state: SymbolState): void {
    const used = state.m1RetryUsed;
    if (used >= M1_RETRY_MAX_AUTO) return;
    const failAtMs = state.m1RetryFailAtMs ?? this.clock.now();
    const targetDelay = used + 1 === 1 ? HTF_RETRY_DELAY_1_MS : HTF_RETRY_DELAY_2_MS;
    const delay = Math.max(0, failAtMs + targetDelay - this.clock.now());
    this.clearM1RetryTimer(state);
    state.m1RetryTimer = setTimeout(() => {
      state.m1RetryTimer = null;
      if (this.symbols.get(symbol) !== state) return;
      void this.attemptM1Retry(symbol, state, false);
    }, delay);
  }

  /**
   * D-WARM-04: 1 lan retry lich su M1 — dung chung cho T1 (timer),
   * T2 (reconnect) va T3 (thu cong). `manual=true` (T3) vuot ngan
   * sach tu dong; `manual=false` tieu 1 luot tu dong (T1+T2 chung,
   * toi da 2/phien). M1 dang retry thi bo qua (chong chay trung).
   * Thanh cong: don sach ngan sach/moc fail (dot fail moi sau nay
   * co ngan sach moi — nhu clearHtfFailure). That bai: moc fail giu
   * nguyen + len lich lan tu dong ke tiep neu con ngan sach.
   * Khong throw (preloadM1 khong throw).
   */
  private async attemptM1Retry(symbol: string, state: SymbolState, manual: boolean): Promise<void> {
    this.clearM1RetryTimer(state);
    if (state.m1RetryInFlight) return;
    if (!manual) {
      if (state.m1RetryUsed >= M1_RETRY_MAX_AUTO) return;
      state.m1RetryUsed += 1;
    }
    state.m1RetryInFlight = true;
    try {
      await this.preloadM1(
        symbol,
        state,
        state.provider,
        this.clock.now(),
        state.m1PreloadCount,
        state.m1PreloadSeed,
      );
    } finally {
      state.m1RetryInFlight = false;
    }
    if (!state.historyFailed) {
      state.m1RetryUsed = 0;
      state.m1RetryFailAtMs = null;
      return;
    }
    if (state.m1RetryFailAtMs === null) state.m1RetryFailAtMs = this.clock.now();
    if (!manual) this.scheduleAutoM1Retry(symbol, state);
  }

  /**
   * Validate seed tu store (phong thu, khong tin mu store — §4.2):
   * bo nen co OHLC/volume khong huu han, nen chua dong, nen missing
   * (store khong bao gio luu missing — neu lot vao thi bo).
   * Tra ve nen giu lai (sap xep tang dan) + so nen da bo.
   * GHI CHU (ADR-0041): core khong co kenh log — so nen bo chi duoc
   * kiem chung qua test, chua ghi log dong nao.
   */
  private validateSeed(candles: readonly Candle[]): { candles: Candle[]; dropped: number } {
    let dropped = 0;
    const kept: Candle[] = [];
    for (const c of candles) {
      if (
        c.closed !== true ||
        c.missing === true ||
        !Number.isFinite(c.o) ||
        !Number.isFinite(c.h) ||
        !Number.isFinite(c.l) ||
        !Number.isFinite(c.c) ||
        !Number.isFinite(c.v)
      ) {
        dropped += 1;
        continue;
      }
      kept.push({ ...c });
    }
    kept.sort((a, b) => a.ts - b.ts);
    return { candles: kept, dropped };
  }

  /** Cac khoang bucket thieu giua nen dau va nen cuoi cua seed (§4.2). */
  private findSeedGaps(candles: readonly Candle[], bucketMs: number): Gap[] {
    if (candles.length === 0) return [];
    const have = new Set(candles.map((c) => c.ts));
    const first = candles[0]?.ts ?? 0;
    const last = candles[candles.length - 1]?.ts ?? 0;
    return this.missingBuckets(have, first, last, bucketMs);
  }

  /** Cac khoang bucket thieu trong [from, to] (moc mo bucket, bao gom ca 2 dau). */
  private missingBuckets(have: Set<number>, from: number, to: number, bucketMs: number): Gap[] {
    const gaps: Gap[] = [];
    let start: number | null = null;
    let prev = -1;
    for (let ts = from; ts <= to; ts += bucketMs) {
      if (!have.has(ts)) {
        if (start === null) start = ts;
        prev = ts;
      } else if (start !== null) {
        gaps.push({ from: start, to: prev });
        start = null;
      }
    }
    if (start !== null) gaps.push({ from: start, to: prev });
    return gaps;
  }

  /**
   * Chuan hoa nen HTF vua tai: loc filler cuoi tuan (vang) theo
   * quy tac M-01 (V11-4b §7, ADR-0049): nen HTF nao toan bo nam
   * trong cua so dong cua (thu Sau 22:00 UTC -> Chu nhat 22:00
   * UTC) thi loai; nen choi giua 2 cua so thi giu. Chi giu nen da
   * dong, sap xep tang dan, gan nhan volumeKind. Crypto 24/7
   * khong loc.
   */
  private prepareHtfCandles(
    symbol: string,
    tf: HtfTimeframe,
    fetched: readonly Candle[],
    vk: VolumeKind,
  ): Candle[] {
    const tfMs = htfTimeframeMs(tf);
    return [...fetched]
      .filter((c) => !isWeekendFillerCandle(symbol, c.ts, tfMs))
      .filter((c) => c.closed === true && c.missing !== true)
      .sort((a, b) => a.ts - b.ts)
      .map((c) => ({ ...c, closed: true, volumeKind: c.volumeKind ?? vk }));
  }

  /**
   * Log lech gia dong HTF (§8): voi moi bucket HTF vua tai ma M1
   * da du (du so phut trong bucket, khong missing):
   * |close_provider - close_gop-tu-M1| > 0,1 x ATR14 -> phat event
   * bus `htf:divergence` (symbol, tf, ts, 2 gia dong, ATR14).
   * KHONG throw, KHONG chan tai, KHONG sua nen. Bucket nao M1 con
   * thieu thi bo qua (khong log sai).
   */
  private checkHtfDivergence(
    symbol: string,
    state: SymbolState,
    tf: HtfTimeframe,
    fetched: readonly Candle[],
  ): void {
    const minutes = htfTimeframeMinutes(tf);
    const series = state.htf[tf] ?? [];
    if (series.length === 0 || fetched.length === 0) return;
    const fetchedTs = new Set(fetched.map((c) => c.ts));
    const closedM1 = state.m1.filter((c) => c.closed === true && c.missing !== true);
    if (closedM1.length === 0) return;
    const aggregated = CandleAggregator.aggregate(closedM1, minutes);
    const aggByTs = new Map(aggregated.map((c) => [c.ts, c] as const));
    const m1CountByBucket = new Map<number, number>();
    for (const c of closedM1) {
      const b = CandleAggregator.bucketStart(c.ts, minutes);
      m1CountByBucket.set(b, (m1CountByBucket.get(b) ?? 0) + 1);
    }
    for (let i = 0; i < series.length; i++) {
      const candle = series[i];
      if (candle === undefined || !fetchedTs.has(candle.ts)) continue;
      const agg = aggByTs.get(candle.ts);
      if (agg === undefined) continue;
      if ((m1CountByBucket.get(candle.ts) ?? 0) < minutes) continue;
      const atr = computeAtr(series.slice(0, i + 1), 14);
      if (atr === null || atr <= 0) continue;
      if (Math.abs(candle.c - agg.c) > 0.1 * atr) {
        this.bus.emit("htf:divergence", {
          symbol,
          tf,
          ts: candle.ts,
          providerClose: candle.c,
          aggregatedClose: agg.c,
          atr14: atr,
        });
      }
    }
  }

  /**
   * Va gap HTF khi reconnect (§2.4): gap trong HTF da luu chi duoc
   * va bang history(tf) dung khung do — KHONG va bang gop M1
   * (gop M1 de lap HTF se tao nen mang nhan provider nhung thuc
   * chat la du lieu suy ra). Gap nao history khong tra ve thi giu lai.
   */
  private async patchHtfGaps(symbol: string, state: SymbolState): Promise<void> {
    const vk = providerVolumeKind(state.provider);
    for (const tf of HTF_TIMEFRAMES) {
      const gaps = state.htfGaps[tf] ?? [];
      if (gaps.length === 0) continue;
      // Hotfix WS (ADR-0050): gap chua toi han giu lai, khong goi history.
      const now = Date.now();
      const due = gaps.filter((g) => (g.nextRetryAtMs ?? 0) <= now);
      const waiting = gaps.filter((g) => (g.nextRetryAtMs ?? 0) > now);
      state.htfGaps[tf] = waiting;
      const remaining: Gap[] = [];
      const bucketMs = htfTimeframeMs(tf);
      for (const gap of due) {
        let fetched: Candle[];
        try {
          fetched = await state.provider.history(
            symbol,
            htfToHistoryTimeframe(tf),
            gap.from,
            gap.to,
          );
          this.recordCredit(state.provider.id, "history", symbol);
        } catch {
          // Hotfix WS (ADR-0050): va loi → cho 60s moi thu lai.
          remaining.push({ ...gap, nextRetryAtMs: Date.now() + GAP_RETRY_COOLDOWN_MS });
          continue;
        }
        const candles = this.prepareHtfCandles(symbol, tf, fetched, vk);
        const byTs = new Map((state.htf[tf] ?? []).map((c) => [c.ts, c] as const));
        for (const c of candles) byTs.set(c.ts, c);
        state.htf[tf] = [...byTs.values()].sort((a, b) => a.ts - b.ts);
        this.checkHtfDivergence(symbol, state, tf, candles);
        const have = new Set((state.htf[tf] ?? []).map((c) => c.ts));
        // Hotfix WS (ADR-0050): bucket con thieu sau va cung mang
        // nextRetryAtMs nhu gap thuong (cung ban ghi — khong tach
        // loai gap moi) de khong thu lai ngay vong "connected" sau.
        for (const g of this.missingBuckets(have, gap.from, gap.to, bucketMs)) {
          remaining.push({ ...g, nextRetryAtMs: Date.now() + GAP_RETRY_COOLDOWN_MS });
        }
      }
      state.htfGaps[tf] = [...waiting, ...remaining];
    }
  }

  // ---- Tick / nen ----

  private priceForTick(tick: Tick, mode: PriceMode): number {
    if (mode === "bid") return tick.bid ?? tick.last;
    if (mode === "mid") {
      return tick.bid !== undefined && tick.ask !== undefined
        ? (tick.bid + tick.ask) / 2
        : tick.last;
    }
    return tick.last;
  }

  private computeLight(state: SymbolState): SourceLight {
    if (this.effectiveProviderStatus(state) === "down") return "red";
    // Hotfix WS (ADR-0050): "circuit-open" = suy giam co chu y
    // (app chu dong tam dung), khong phai chet — den vang.
    if (state.providerStatus === "reconnecting" || state.providerStatus === "circuit-open")
      return "yellow";
    if (state.latencyMs !== null && state.latencyMs > 1000) return "yellow";
    return "green";
  }

  /**
   * V11-1 (D-9): trang thai provider hieu dung — provider bao "down"
   * hoac tuoi du lieu vuot 2x nguong stale (staleDown) deu coi nhu down.
   * Trang thai goc tu status$ van giu nguyen trong state.providerStatus.
   */
  private effectiveProviderStatus(state: SymbolState): ProviderStatus {
    if (state.providerStatus === "down" || state.staleDown) return "down";
    return state.providerStatus;
  }

  /**
   * V11-1 (D-9): danh gia lai stale theo moc nowMs (lazy — khong
   * dung timer). Thi truong dong cua thi khong danh stale (vang nghi
   * cuoi tuan khong co tick la binh thuong). Chua co tick nao thi
   * chua danh gia duoc (cold start grace).
   */
  private refreshStale(symbol: string, state: SymbolState, nowMs: number): void {
    if (goldMarketStatus(symbol, nowMs) === "closed") {
      state.stale = false;
      state.staleDown = false;
      state.light = this.computeLight(state);
      return;
    }
    if (state.lastTickAt === null) {
      state.stale = false;
      state.staleDown = false;
      return;
    }
    const age = Math.max(0, nowMs - state.lastTickAt);
    const threshold = this.staleThresholdMs(symbol);
    const wasDown = state.staleDown;
    const wasStale = state.stale;
    state.stale = age > threshold;
    state.staleDown = age > 2 * threshold;
    if (state.staleDown !== wasDown || state.stale !== wasStale) {
      const prevLight = state.light;
      state.light = this.computeLight(state);
      if (state.light !== prevLight) this.emitSourceStatus(symbol, state);
    }
    // Hotfix watchdog im lang WS (§10): kiem tra im lang sau khi
    // tinh stale (xem checkSilence). Tuoi im lang tinh tu moc moi
    // hon trong (tick cuoi, lan noi gan nhat): socket vua reconnect
    // duoc an han tron nguong 30s cho tick dau thay vi bi ep dong
    // ngay vi lastTickAt cu. Stale van tinh theo lastTickAt nhu cu.
    const silenceBase = Math.max(state.lastTickAt, state.lastConnectedAt ?? 0);
    this.checkSilence(state, Math.max(0, nowMs - silenceBase));
  }

  /**
   * Hotfix watchdog im lang WS (§10): kiem tra im lang WS moi lan
   * refreshStale chay — refreshStale chay tren duong timer 1s cua
   * engine (getSourceState <- refreshSourceState, moi giay cho moi
   * ma dang subscribe) + duong query (dataQuality/isDataReliable).
   * Tai dung tuoi du lieu san co (age = now - lastTickAt) — khong
   * them nguon truth moi, khong them timer moi.
   *
   * Dieu kien kich hoat (du ca 3): thi truong MO (refreshStale da
   * return som khi dong) VA provider status == "connected" VA tuoi
   * du lieu > 30.000 ms. Khong kich hoat khi chua co tick nao
   * (cold start grace — lastTickAt null da return som) hay khi
   * status da la reconnecting/circuit-open. Chi kich hoat khi ma
   * da tung nhan tick WS (receivedWsTick) — tick REST (poll bac
   * XAGUSD) khong dem: WS im lang cua ma do la dung thiet ke.
   *
   * Nguong SO SANH DUNG (`>` khong phai `>=`): test cu "mo, song
   * 31s" dung dung moc 30s — `>=` se dong nham socket vua tron 30s.
   */
  private checkSilence(state: SymbolState, ageMs: number): void {
    if (ageMs <= WS_SILENCE_THRESHOLD_MS) return;
    if (!state.receivedWsTick) return;
    if (state.providerStatus !== "connected") return;
    if (state.provider.forceClose === undefined) return;
    state.lastSilenceMs = ageMs;
    // Goi dang method (khong tach ra bien) de giu `this` cua provider.
    state.provider.forceClose("ws-silence");
  }

  /** V11-1 (L3): ghi credit theo bang chi phi + kiem tra han (phat event 1 lan/ngay). */
  private recordCredit(
    providerId: string,
    kind: "ws-subscribe" | "history" | "quote",
    symbol: string,
  ): void {
    const credits = creditCost(providerId, kind);
    if (credits <= 0) return;
    const now = this.clock.now();
    this.creditLedger.record(providerId, symbol, credits, now);
    this.checkCreditCap(providerId, now);
  }

  private checkCreditCap(providerId: string, nowMs: number): void {
    if (providerId !== "twelvedata") return;
    const day = utcDayKey(nowMs);
    const usage = this.creditLedger.usageToday(
      providerId,
      this.creditDailyCap,
      this.creditWarnRemaining,
      nowMs,
    );
    if (usage.exceeded) {
      if (!this.creditExceededDays.has(day)) {
        this.creditExceededDays.add(day);
        this.bus.emit("credit:exceeded", {
          provider: providerId,
          used: usage.used,
          cap: usage.cap,
        });
      }
      return;
    }
    if (usage.nearCap && !this.creditWarnedDays.has(day)) {
      this.creditWarnedDays.add(day);
      this.bus.emit("credit:warning", {
        provider: providerId,
        used: usage.used,
        remaining: usage.remaining,
        cap: usage.cap,
      });
    }
  }

  private emitSourceStatus(symbol: string, state: SymbolState): void {
    this.bus.emit("source:status", {
      symbol,
      light: state.light,
      latencyMs: state.latencyMs,
    });
  }

  /**
   * V11-3 (D-33): dua 1 tick tu nguon khong phai WS (poll bac REST)
   * vao dung duong xu ly cua onTick — cap nhat latency, reset stale,
   * cap nhat nen M1 dang chay, emit bus nhu tick WS. Khong co duong
   * xu ly thu hai. Poll tick chi cap nhat GIA, khong cap nhat
   * volume: volume /quote la tich luy ngay, KHONG phai volume phut
   * — khong bao gio cong vao `candle.v`. Vi vay `volume` luon bi
   * cat o day (du caller co truyen); onTick nhan vol = 0, nen poll
   * giu volumeKind "unknown" cua TwelveDataProvider. Tick WS khong
   * qua day (di thang subscribe -> onTick).
   * Tick khong hop le (ts khong huu han hoac gia khong huu han) thi
   * bo, khong crash, khong ghi ledger. GHI CHU: core khong co kenh
   * log (ADR-0041 §3.6) nen tick bi bo chi duoc kiem chung qua test,
   * nhu validateSeed — xem ADR-0045 §3.
   */
  ingestTick(symbol: string, tick: Tick): void {
    const state = this.symbols.get(symbol);
    if (!state) return;
    if (!Number.isFinite(tick.ts)) return;
    if (!Number.isFinite(this.priceForTick(tick, state.priceMode))) return;
    this.onTick(symbol, { ...tick, volume: undefined });
  }

  private onTick(symbol: string, tick: Tick): void {
    const state = this.symbols.get(symbol);
    if (!state) return;
    this.bus.emit("tick", tick);
    state.latencyMs = Math.max(0, Date.now() - tick.ts);
    // V11-1: tick moi ve -> het stale (ca staleDown); khoang tick
    // dung de tinh nguong stale dong (trung vi).
    if (state.prevTickTs !== null) {
      const gap = tick.ts - state.prevTickTs;
      if (gap > 0) {
        state.tickIntervals.push(gap);
        if (state.tickIntervals.length > MAX_TICK_INTERVAL_SAMPLES) {
          state.tickIntervals.shift();
        }
      }
    }
    state.prevTickTs = tick.ts;
    state.lastTickAt = tick.ts;
    state.stale = false;
    state.staleDown = false;
    // V11-1: giu bid/ask gan nhat tu tick (de tinh mid/spread).
    // Tick khong mang bid/ask (vd. Twelve Data WS) thi giu gia tri cu.
    if (tick.bid !== undefined) state.lastBid = tick.bid;
    if (tick.ask !== undefined) state.lastAsk = tick.ask;
    const prevLight = state.light;
    state.light = this.computeLight(state);
    if (state.light !== prevLight) this.emitSourceStatus(symbol, state);

    const price = this.priceForTick(tick, state.priceMode);
    const bucket = Math.floor(tick.ts / MIN_MS) * MIN_MS;
    const vol = tick.volume ?? 0;
    // V11-1: nen live mang nhan volumeKind cua provider.
    const vk = providerVolumeKind(state.provider);
    const last = state.m1[state.m1.length - 1];
    if (!last) {
      const cur: Candle = {
        ts: bucket,
        o: price,
        h: price,
        l: price,
        c: price,
        v: vol,
        closed: false,
        volumeKind: vk,
      };
      state.m1.push(cur);
      this.bus.emit("candle:update", { ...cur });
      return;
    }
    if (bucket === last.ts) {
      // Cung bucket: cap nhat nen dang chay (nen lich su vua tai ve
      // cho phut hien tai duoc mo lai thanh nen chay).
      if (last.missing === true) {
        last.o = price;
        last.h = price;
        last.l = price;
        last.c = price;
        last.v = vol;
        last.missing = undefined;
      } else {
        last.h = Math.max(last.h, price);
        last.l = Math.min(last.l, price);
        last.c = price;
        last.v += vol;
      }
      last.closed = false;
      if (last.volumeKind === undefined) last.volumeKind = vk;
      this.bus.emit("candle:update", { ...last });
      return;
    }
    if (bucket < last.ts) return; // Tick tre, da qua bucket hien tai: bo qua.
    if (!last.closed) {
      last.closed = true;
      this.bus.emit("candle:close", { ...last });
    }
    if (bucket > last.ts + MIN_MS) {
      const prevClose = last.c;
      for (let b = last.ts + MIN_MS; b < bucket; b += MIN_MS) {
        const ph: Candle = {
          ts: b,
          o: prevClose,
          h: prevClose,
          l: prevClose,
          c: prevClose,
          v: 0,
          closed: true,
          missing: true,
          volumeKind: vk,
        };
        state.m1.push(ph);
        this.bus.emit("candle:close", { ...ph });
      }
      this.recordGap(state, last.ts + MIN_MS, bucket - MIN_MS);
    }
    const cur: Candle = {
      ts: bucket,
      o: price,
      h: price,
      l: price,
      c: price,
      v: vol,
      closed: false,
      volumeKind: vk,
    };
    state.m1.push(cur);
    this.bus.emit("candle:update", { ...cur });
  }

  private recordGap(state: SymbolState, from: number, to: number): void {
    const lastGap = state.gaps[state.gaps.length - 1];
    if (lastGap && lastGap.to + MIN_MS === from) {
      lastGap.to = to;
    } else {
      state.gaps.push({ from, to });
    }
  }

  // ---- Trang thai provider / va gap ----

  private async onStatus(symbol: string, status: ProviderStatus): Promise<void> {
    const state = this.symbols.get(symbol);
    if (!state) return;
    const prevStatus = state.providerStatus;
    const prevLight = state.light;
    state.providerStatus = status;
    if (status === "connected" && prevStatus !== "connected") {
      state.lastConnectedAt = this.clock.now();
    }
    state.light = this.computeLight(state);
    if (state.light !== prevLight || status !== prevStatus) {
      this.emitSourceStatus(symbol, state);
    }
    // Hotfix WS (ADR-0050): socket rot (reconnecting / circuit-open)
    // thi giu thong tin dong gan nhat tu provider + phat diagnostic
    // event de engine ghi ben. Provider khong theo doi thi lastClose
    // undefined — giu lastWsClose cu (khong xoa lich su da co).
    // Hotfix watchdog im lang WS: dong do watchdog ep dong thi kind
    // "ws-silence" thay vi "ws-close" (phan biet tren SQLite).
    if (status === "reconnecting" || status === "circuit-open") {
      const lastClose = state.provider.lastClose ?? null;
      if (lastClose !== null) {
        state.lastWsClose = lastClose;
        // Hotfix watchdog im lang WS (§10): dong do watchdog ep dong
        // thi kind "ws-silence" voi detail {silenceMs, atMs} (tuoi
        // du lieu luc kich hoat + moc dong); rot thuong giu detail
        // {code, reason, atMs, attempt} nhu cu. Tieu thu lastSilenceMs
        // sau khi doc (ca 2 kind) de gia tri cu khong rot sang lan sau.
        const silenceMs = state.lastSilenceMs;
        state.lastSilenceMs = null;
        if (lastClose.silence === true) {
          this.bus.emit("diagnostic", {
            kind: "ws-silence",
            symbol,
            detail: {
              silenceMs:
                silenceMs ??
                (state.lastTickAt === null ? 0 : Math.max(0, this.clock.now() - state.lastTickAt)),
              atMs: lastClose.atMs,
            },
          });
        } else {
          this.bus.emit("diagnostic", {
            kind: "ws-close",
            symbol,
            detail: {
              code: lastClose.code,
              reason: lastClose.reason,
              atMs: lastClose.atMs,
              attempt: lastClose.attempt,
            },
          });
        }
      }
    }
    if (status === "connected" && prevStatus !== "connected") {
      // V11-3 (D-34, L-06): reconnect that ton 1 WS subscribe = 1
      // credit (do M5). Connect dau co prevStatus === "down" nen
      // khong ghi o day — start() da ghi 1 lan o subscribe, tong
      // sau connect dau = 1, khong dem trung. Ap cho moi provider:
      // recordCreditUse + creditCost chi tinh phi twelvedata (tra 0
      // cho Binance/AllTick) nen reconnect cua Binance ghi 0.
      // Hotfix WS (ADR-0050): tham do thanh cong sau breaker
      // (prevStatus "circuit-open") cung la 1 subscribe moi — phai ghi.
      if (prevStatus === "reconnecting" || prevStatus === "circuit-open") {
        this.recordCreditUse(state.provider.id, "ws-subscribe", symbol);
      }
      if (state.gaps.length > 0) await this.patchGaps(symbol, state);
      // V11-1b (§2.4): va gap HTF bang history(tf) dung khung.
      await this.patchHtfGaps(symbol, state);
      // Slice H1/D1 §10 (c) T2: reconnect THANH CONG (tu reconnecting
      // / circuit-open — khong phai connect dau, luc do prevStatus la
      // "down" va loadHtf vua chay o start()) → retry ngay khung HTF
      // con fail neu con ngan sach tu dong. Khong thay the T1.
      if (prevStatus === "reconnecting" || prevStatus === "circuit-open") {
        await this.retryFailedHtfAuto(symbol);
        // D-WARM-04 (T2 cho M1): reconnect thanh cong ma M1 van fail
        // (preload loi luc start) thi thu tai lai M1 ngay — tieu 1
        // luot ngan sach tu dong nhu T2 cua HTF.
        if (state.historyFailed) await this.attemptM1Retry(symbol, state, false);
      }
    }
  }

  private async patchGaps(symbol: string, state: SymbolState): Promise<void> {
    // Hotfix WS (ADR-0050): gap va loi cho du 60s moi thu lai —
    // gap chua toi han giu trong danh sach, khong goi history.
    const now = Date.now();
    const due = state.gaps.filter((g) => (g.nextRetryAtMs ?? 0) <= now);
    state.gaps = state.gaps.filter((g) => (g.nextRetryAtMs ?? 0) > now);
    const gaps = due;
    const patched: Candle[] = [];
    // V11-1: nen va gap mang nhan volumeKind cua provider.
    const vk = providerVolumeKind(state.provider);
    for (const gap of gaps) {
      let real: Candle[];
      try {
        const fetched = await state.provider.history(symbol, "1m", gap.from, gap.to);
        // V11-1 (L3): ghi nhan 1 credit/lan goi history (Twelve Data) — V12-04.
        this.recordCredit(state.provider.id, "history", symbol);
        // Cung loc filler nhu luc preload (GĐ6, ADR-0025): nen filler
        // trong khoang va khong duoc tro thanh nen "that" da va.
        real = filterWeekendFillerCandles(symbol, fetched).kept;
      } catch {
        // Hotfix WS (ADR-0050): va loi → cho 60s moi thu lai
        // (khong thu ngay vong "connected" sau). Khong gioi han so
        // lan thu — gap van hien "gap chua va" o data quality.
        state.gaps.push({ ...gap, nextRetryAtMs: Date.now() + GAP_RETRY_COOLDOWN_MS });
        continue;
      }
      const byTs = new Map(real.map((c) => [c.ts, c] as const));
      for (let i = 0; i < state.m1.length; i++) {
        const c = state.m1[i];
        if (!c || c.ts < gap.from || c.ts > gap.to || c.missing !== true) continue;
        const r = byTs.get(c.ts);
        if (!r) continue;
        const fixed: Candle = {
          ts: r.ts,
          o: r.o,
          h: r.h,
          l: r.l,
          c: r.c,
          v: r.v,
          closed: true,
          gapFilled: true,
          volumeKind: r.volumeKind ?? vk,
        };
        state.m1[i] = fixed;
        patched.push(fixed);
      }
      // V11-1b (§4.2): seed co the thieu han phut (khong co placeholder
      // missing nhu tick-gap live) — chen nen that vua tai vao cho trong
      // trong khoang gap, roi sap lai. Truoc day chi thay placeholder
      // nen du lieu tai ve cho lo seed bi bo (lo khong bao gio duoc va).
      const haveTs = new Set(state.m1.map((c) => c.ts));
      for (const r of real) {
        if (r.ts < gap.from || r.ts > gap.to || haveTs.has(r.ts)) continue;
        const inserted: Candle = {
          ts: r.ts,
          o: r.o,
          h: r.h,
          l: r.l,
          c: r.c,
          v: r.v,
          closed: true,
          gapFilled: true,
          volumeKind: r.volumeKind ?? vk,
        };
        state.m1.push(inserted);
        haveTs.add(r.ts);
        patched.push(inserted);
      }
      state.m1.sort((a, b) => a.ts - b.ts);
      // Gap nao history khong tra ve: placeholder giu nguyen, ghi lai gap con.
      for (const g of this.remainingGaps(state, gap.from, gap.to)) state.gaps.push(g);
    }
    if (patched.length > 0) {
      this.bus.emit("candle:patched", { symbol, timeframe: "M1", candles: patched });
    }
  }

  private remainingGaps(state: SymbolState, from: number, to: number): Gap[] {
    const out: Gap[] = [];
    let start: number | null = null;
    let prev = -1;
    for (const c of state.m1) {
      if (c.ts < from || c.ts > to) continue;
      if (c.missing === true) {
        if (start === null) start = c.ts;
        prev = c.ts;
      } else if (start !== null) {
        out.push({ from: start, to: prev });
        start = null;
      }
    }
    if (start !== null) out.push({ from: start, to: prev });
    return out;
  }
}
