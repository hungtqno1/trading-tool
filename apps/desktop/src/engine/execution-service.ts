/**
 * ExecutionService — GD8 S2 (R3 §2, §3, §6.3) + S3 PR C (ADR-0052 §4/§5).
 *
 * Dieu phoi luong lenh Paper + Live (demo):
 *   alert:confirm / decision plan -> Intent (DRAFT) -> RiskGate ->
 *   hop xac nhan (AWAITING_CONFIRM, 30s) -> SENDING -> transport
 *   (PaperBroker / LocalTransport -> EA) -> vi the -> Journal.
 *
 * QUY TAC AN TOAN (R3 §6.3, R7 kiem tra bang cach doc code):
 * - OrderRouter.send() CHI duoc goi tu confirmIntent() SAU KHI nguoi
 *   dung bam "Xac nhan dat lenh". Khong co duong nao tu RiskGate PASS
 *   -> send() ma khong qua confirm; khong co flag/config/env nao tat
 *   confirm cho live. Live unlock S3 CHI tai khoan demo — tien that
 *   chan cung o Mt5LiveService (service nay chi doc context live).
 * - Admin KHONG bypass RiskGate / confirm / kill switch / daily loss
 *   (chi bypass license/thanh toan theo GD7 — bypass do ghi audit vao
 *   risk_events). Du lieu test cua admin gan isAdminTest = 1.
 * - Moi chuyen trang thai ghi order_events; moi su kien rui ro ghi
 *   risk_events. SENDING/SENT flush DB ngay (khong cho debounce 5s).
 * - Transport throw -> UNKNOWN, KHONG gui lai tu dong (chi nguoi dung
 *   tao Intent moi tu alert khac).
 * - Loi R3 §3.4: nguong daily loss = equity DAU NGAY x pct (tracker
 *   limitAmount), khong phai equity hien tai x pct.
 * - TP/SL tu dong chot o Paper (mo phong): tick cham TP/SL -> dong vi
 *   the, ghi journal. Vi the mo KHONG tu dong dong khi kill switch bat.
 * - S3 PR C: vi the LIVE do broker dong (TP/SL that tren MT5) — onTick
 *   KHONG mo phong dong vi the live (chi Paper); dong bo buoc 7 doi
 *   soat. Daily loss Live co tracker rieng (seed tu journal live).
 *
 * Service nay chay trong Node test duoc (khong import React/Tauri):
 * moi phu thuoc ben ngoai (license, session, gia, ATR, market open,
 * reliable, flush, notify) deu qua ExecutionServiceDeps.
 */

import {
  checkRisk,
  DailyLossTracker,
  dayKey,
  KillSwitch,
  validateRiskPolicy,
  type KillSwitchState,
  type KillSwitchStore,
  type PendingPolicyIncrease,
  type RiskContext,
  type RiskPolicy,
  type SymbolSpec,
  type TradingMode,
} from "@goldpulse/risk";
import {
  computeJournalStats,
  CONFIRM_TIMEOUT_MS,
  createClientOrderId,
  estimateMargin,
  filterTrades,
  getPaperSpec,
  isConfirmExpired,
  OrderRouter,
  PaperBroker,
  paperSpecToContractSpec,
  PositionTracker,
  transition,
  type ExecutionIntent,
  type ExecutionStore,
  type IOrderTransport,
  type JournalStats,
  type JournalTrade,
  type OrderResult,
  type Position,
  type TradePlanLike,
} from "@goldpulse/execution";
import { MT5_RETCODE_DONE_PARTIAL, retcodeCode } from "@goldpulse/providers/src/mt5/retcodes.js";
import { roundVolumeDown } from "./mt5-symbol-map.js";
import { suggestSlTpForRule, type AlertRule } from "@goldpulse/alerts";
import { DEFAULT_COST_MODEL, type ContractSpec, type CostModel } from "@goldpulse/core";
import type { AlertBusPayload } from "@goldpulse/core";
import {
  canUse,
  type AdminAuditEntry,
  type AdminAuditLog,
  type LicenseState,
  type Session,
} from "@goldpulse/licensing";
import {
  FxMacroDataCalendarSource,
  MarketContext,
  type EconomicEvent,
} from "@goldpulse/market-context";

/** Tai khoan Paper (mo phong): mac dinh 10.000 USD, sua duoc o Risk Settings. */
export interface PaperAccount {
  equity: number;
  balance: number;
}

export const DEFAULT_PAPER_ACCOUNT: PaperAccount = { equity: 10_000, balance: 10_000 };

/**
 * Tach policy nguoi dung muon luu thanh (a) gia tri HIEN LUC NGAY va
 * (b) gia tri NOI LONG cho duyet tu ngay mai (MT5-19 / R3 §3.4).
 *
 * Quy tac tren 3 truong bao ve (dailyLossLimitPct, maxOpenPositions, maxLot):
 * - SIET (gia tri moi chat hon hieu luc hien tai) -> ap dung NGAY.
 * - NOI (gia tri moi long hon) -> GIU NGUYEN gia tri hieu luc hom nay,
 *   luu gia tri moi vao pendingIncrease, hieu luc tu ngay mai.
 * - Bang nhau -> giu pending cu cua truong do (neu co).
 * Cac truong khac (riskPct, newsPauseMin, allowedSymbols...) ap dung ngay.
 *
 * maxLot = null nghia la khong cap (theo broker) = long nhat; so sanh bang
 * cap hieu luc (null -> +Infinity). Ngay hieu luc chung cho ca bo pending:
 * max(ngay hieu luc cu, ngay mai) — khong bao gio ap dung som hon ngay mai
 * cua lan luu gan nhat (an toan). pendingIncrease cua `desired` (neu UI
 * goi lai nguyen policy da doc) bi BO QUA — service tu tinh lai tu `before`.
 */
export function splitPolicyIncrease(
  before: RiskPolicy,
  desired: RiskPolicy,
  nowMs: number,
): { effective: RiskPolicy; pendingIncrease: PendingPolicyIncrease | null } {
  const tomorrow = dayKey(nowMs + 24 * 60 * 60 * 1000);
  const { pendingIncrease: _ignored, ...rest } = desired;
  const effective: RiskPolicy = { ...rest };
  let pending: PendingPolicyIncrease | null =
    before.pendingIncrease === undefined || before.pendingIncrease === null
      ? null
      : { ...before.pendingIncrease };
  const bumpDay = (day: string | undefined): string =>
    day !== undefined && day > tomorrow ? day : tomorrow;
  const loosen = <K extends keyof PendingPolicyIncrease>(
    field: K,
    value: PendingPolicyIncrease[K],
  ): void => {
    pending = {
      ...(pending ?? { effectiveDay: tomorrow }),
      [field]: value,
      effectiveDay: bumpDay(pending?.effectiveDay),
    };
  };
  const drop = <K extends keyof PendingPolicyIncrease>(field: K): void => {
    if (pending !== null) {
      const { [field]: _dropped, ...kept } = pending;
      pending = kept as PendingPolicyIncrease;
    }
  };

  if (desired.dailyLossLimitPct > before.dailyLossLimitPct) {
    effective.dailyLossLimitPct = before.dailyLossLimitPct;
    loosen("dailyLossLimitPct", desired.dailyLossLimitPct);
  } else if (desired.dailyLossLimitPct < before.dailyLossLimitPct) {
    drop("dailyLossLimitPct");
  }
  if (desired.maxOpenPositions > before.maxOpenPositions) {
    effective.maxOpenPositions = before.maxOpenPositions;
    loosen("maxOpenPositions", desired.maxOpenPositions);
  } else if (desired.maxOpenPositions < before.maxOpenPositions) {
    drop("maxOpenPositions");
  }
  const cap = (v: number | null): number => (v === null ? Number.POSITIVE_INFINITY : v);
  if (cap(desired.maxLot) > cap(before.maxLot)) {
    effective.maxLot = before.maxLot;
    loosen("maxLot", desired.maxLot);
  } else if (cap(desired.maxLot) < cap(before.maxLot)) {
    drop("maxLot");
  }
  if (
    pending !== null &&
    pending.dailyLossLimitPct === undefined &&
    pending.maxOpenPositions === undefined &&
    pending.maxLot === undefined
  ) {
    pending = null;
  }
  return { effective, pendingIncrease: pending };
}

/** Luu tai khoan Paper. Ban localStorage ben vung; fallback memory khi khong co localStorage (test). */
export interface PaperEquityStore {
  load(): PaperAccount | null;
  save(account: PaperAccount): void;
}

const PAPER_ACCOUNT_KEY = "goldpulse.paper-account.v1";

export class LocalStoragePaperEquityStore implements PaperEquityStore {
  private mem: PaperAccount | null = null;

  load(): PaperAccount | null {
    try {
      if (typeof localStorage === "undefined") return this.mem;
      const raw = localStorage.getItem(PAPER_ACCOUNT_KEY);
      if (raw === null) return null;
      const parsed = JSON.parse(raw) as Partial<PaperAccount>;
      if (
        typeof parsed.equity !== "number" ||
        !Number.isFinite(parsed.equity) ||
        parsed.equity <= 0
      ) {
        return null;
      }
      return {
        equity: parsed.equity,
        balance:
          typeof parsed.balance === "number" && Number.isFinite(parsed.balance)
            ? parsed.balance
            : parsed.equity,
      };
    } catch {
      return this.mem;
    }
  }

  save(account: PaperAccount): void {
    this.mem = { ...account };
    try {
      localStorage.setItem(PAPER_ACCOUNT_KEY, JSON.stringify(account));
    } catch {
      // localStorage day / khong co quyen: giu ban memory, khong crash app.
    }
  }
}

/** Nguon tin high-impact cho news pause (R3 §3.3): tra thoi diem het pause (ms) hoac null. */
export interface NewsPauseProvider {
  getPausedUntilMs(symbol: string, nowMs: number, pauseMin: number): Promise<number | null>;
}

/** Timeout cho 1 lan hoi lich tin (fail-open: het timeout coi nhu khong co tin). */
const NEWS_FETCH_TIMEOUT_MS = 2_000;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("Hết thời gian chờ lấy lịch tin")), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

/**
 * News pause qua FxMacroData (keyless, USD) + MarketContext.
 * Cache 1h theo symbol; tin trong cua so [now - pause, now + pause] thi
 * pause toi scheduledAt + pause. Loi mang/timeout -> null (fail-open).
 */
export class FxMacroNewsPause implements NewsPauseProvider {
  private readonly ctx: MarketContext;
  private readonly cacheTtlMs: number;
  private readonly cache = new Map<string, { events: EconomicEvent[]; fetchedAt: number }>();

  constructor(ctx: MarketContext, cacheTtlMs = 60 * 60 * 1000) {
    this.ctx = ctx;
    this.cacheTtlMs = cacheTtlMs;
  }

  async getPausedUntilMs(symbol: string, nowMs: number, pauseMin: number): Promise<number | null> {
    if (pauseMin <= 0) return null;
    const cached = this.cache.get(symbol);
    let events =
      cached !== undefined && nowMs - cached.fetchedAt < this.cacheTtlMs ? cached.events : null;
    if (events === null) {
      try {
        events = await withTimeout(
          this.ctx.getHighImpactEvents({
            symbols: [symbol],
            from: nowMs - pauseMin * 60_000,
            to: nowMs + 6 * 3600 * 1000,
          }),
          NEWS_FETCH_TIMEOUT_MS,
        );
        this.cache.set(symbol, { events, fetchedAt: nowMs });
      } catch {
        return null;
      }
    }
    const windowMs = pauseMin * 60_000;
    let until: number | null = null;
    for (const event of events) {
      if (Math.abs(event.scheduledAt - nowMs) <= windowMs) {
        until = Math.max(until ?? 0, event.scheduledAt + windowMs);
      }
    }
    return until;
  }
}

/** Tao NewsPauseProvider mac dinh (engine truyen fetchImpl phu hop moi truong: Tauri http_fetch hoac fetch). */
export function createFxMacroNewsPause(fetchImpl: typeof fetch): NewsPauseProvider {
  const ctx = new MarketContext({
    calendarSources: [new FxMacroDataCalendarSource({ fetchImpl })],
  });
  return new FxMacroNewsPause(ctx);
}

/** "M9" -> 9, "H1" -> 60, "D1" -> 1440; khong parse duoc -> null. */
export function parseTimeframeMinutes(tf: string): number | null {
  const m = /^([MHDW])(\d+)$/.exec(tf.trim().toUpperCase());
  if (m === null) return null;
  const n = Number(m[2]);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (m[1] === "M") return n;
  if (m[1] === "H") return n * 60;
  if (m[1] === "D") return n * 1440;
  return n * 10080;
}

/** Du lieu hop xac nhan hien len UI (pending confirm view). */
export interface PendingConfirmView {
  intent: ExecutionIntent;
  ruleName: string;
  timeframe: string;
  checks: string[];
  dailyLossUsed: number;
  dailyLossLimit: number;
  equity: number;
  needsManualSl: boolean;
  slSuggestion: { stopLoss: number; takeProfit: number } | null;
  expiresAtMs: number;
  accountLabel: string;
  /**
   * V11-3b (D-37): true khi gia khop lay tu du lieu demo — dialog xac
   * nhan hien nhan DEMO (spec §2.6). Lay tu deps.isDemoSymbol luc tao view.
   */
  demo: boolean;
  /**
   * Ky quy uoc tinh (USD, MT5-15P) = lot x contractSize x gia vao /
   * leverage mo phong; null = khong uoc tinh duoc (thieu spec/don bay).
   * marginLeverage la don bay da dung de tinh (vd. 100 = 1:100).
   */
  estimatedMargin: number | null;
  marginLeverage: number | null;
}

/** Snapshot day du de UI store (zustand) hien thi Orders / Journal / Risk. */
export interface ExecutionSnapshot {
  intents: ExecutionIntent[];
  positions: Position[];
  journalTrades: JournalTrade[];
  statsPaper: JournalStats;
  statsLive: JournalStats;
  killSwitchOn: boolean;
  killSwitch: KillSwitchState | null;
  policies: Record<TradingMode, RiskPolicy>;
  paperAccount: PaperAccount;
  dailyLossPaper: { used: number; limit: number; dayKey: string | null };
  pendingConfirm: PendingConfirmView | null;
  /** S3 §5.2: che do giao dich hien tai (TopBar badge PAPER/LIVE). */
  mode: TradingMode;
  /** S3 §5.2: tai khoan MT5 live dang chon (null = dang Paper / chua chon). */
  liveAccount: { login: number; server: string } | null;
}

/**
 * Context live ma ExecutionService can de gate + gui lenh LIVE (S3 §5).
 * Do Mt5LiveService cung cap (engine noi qua deps); service CHI DOC,
 * khong tu quan ly EA/unlock/mode. Moi truong doc tuoi moi lan dung.
 */
export interface LiveOrderContext {
  /** Login MT5 cua tai khoan live dang chon (null = chua chon). */
  accountLogin: number | null;
  /** Id account dang chon (login@server, khoa cua live_unlocks). */
  accountId: string | null;
  /** Server MT5 cua tai khoan dang chon. */
  server: string | null;
  /** Tai khoan hien tai da mo khoa live (§5.1) chua. */
  unlocked: boolean;
  /** EA dang ket noi (HELLO da nhan, heartbeat con song). */
  eaConnected: boolean;
  /** Equity live tu GET_ACCOUNT gan nhat (null = chua dong bo). */
  equity: number | null;
  /** Don bay tai khoan live tu GET_ACCOUNT (null = chua dong bo). */
  leverage: number | null;
  /** Spec broker cho ma GoldPulse (null = chua map / spec het han). */
  getSpec(symbol: string): SymbolSpec | null;
  /** Symbol broker da map (null = chua map). */
  getBrokerSymbol(symbol: string): string | null;
  /** Kiem stopsLevel (§3.3): tra ly do khi SL/TP qua gan gia vao, null neu dat. */
  checkStopsLevel(
    symbol: string,
    entryPrice: number,
    stopLoss: number | null,
    takeProfit: number | null,
  ): string | null;
}

/** Du lieu live da resolve xong cho 1 Intent (dung chung gate + send). */
export interface LiveOrderData {
  ctx: LiveOrderContext;
  spec: SymbolSpec;
  brokerSymbol: string;
}

export interface ExecutionServiceDeps {
  store: ExecutionStore;
  killSwitchStore: KillSwitchStore;
  paperEquityStore?: PaperEquityStore;
  newsPause?: NewsPauseProvider;
  getLicense: () => LicenseState;
  getSession: () => Session;
  /** Gia tick cuoi cua GoldPulse (PaperBroker khop tai gia nay). */
  getLastPrice: (symbol: string) => number | null;
  /**
   * Transport live (LocalTransport -> EA) — S3 (ADR-0052 §4.2). Tuy
   * chon: khong co = hanh vi GD8 (LIVE -> REJECTED o router). Production
   * chua truyen (PR B/C moi noi day du); test tiem FakeTransport.
   */
  liveTransport?: IOrderTransport;
  /** ATR(14) hien tai cho symbol/khung (qua engine.indicatorSnapshot). */
  getAtr14: (symbol: string, timeframeMinutes: number) => number | null;
  /** Gate isReliable() cua AlertEngine cho candle cua alert. */
  isReliable: (symbol: string, candleTs: number) => boolean;
  /** V11-3b (D-37): true khi symbol dang o nguon demo — lenh Paper tren ma demo duoc ghi nhan DEMO. */
  isDemoSymbol?: (symbol: string) => boolean;
  marketOpen: (symbol: string, nowMs?: number) => boolean;
  /** Flush DB ngay (bo qua debounce 5s) — goi sau SENDING/SENT. */
  flush: () => Promise<void>;
  notify: (message: string) => void;
  onSnapshot: (snapshot: ExecutionSnapshot) => void;
  /** Engine dung de pause AlertEngine khi kill switch bat/tat. */
  onKillSwitchChange: (on: boolean) => void;
  nowMs?: () => number;
  paperSlippage?: number;
  /**
   * Phi moi vong giao dich Paper (USD/vong) — V11-5 §8.1: fee tru o luc
   * dong lenh. Truong nhap o Paper Settings (buoc 9); truoc do mac dinh 0.
   */
  paperFeePerTrade?: number;
  /**
   * Tra Trade Plan D-63 theo decisionId — V11-5 §8.3: de ExecutionService
   * tinh followedPlan luc dong lenh Paper. Engine noi vao decision_events
   * store (listTradePlansByDecision); khong co = lenh khong xuat phat tu
   * CONFIRM (followedPlan null).
   */
  getTradePlanByDecisionId?: (decisionId: string) => TradePlanLike | null;
  /**
   * S3 PR C (d): che do giao dich hien tai — engine noi Mt5LiveService.
   * Khong co = luon PAPER (hanh vi GD8; test paper-only khong can tiem).
   */
  getTradingMode?: () => TradingMode;
  /**
   * S3 PR C (d): context live hien tai (EA/account/unlock/equity/spec)
   * — engine noi Mt5LiveService. Khong co / null = chua co live.
   */
  getLiveContext?: () => LiveOrderContext | null;
}

/** Ket qua xu ly alert:confirm. */
export type AlertConfirmOutcome =
  | { kind: "pending-confirm"; intentId: string }
  | { kind: "needs-sl"; intentId: string }
  | { kind: "deferred"; intentId: string; deferUntilMs: number }
  | { kind: "rejected"; intentId: string; code: string; reason: string }
  | { kind: "ignored"; reason: string };

/**
 * Dau vao dat lenh tu Trade Plan (V11-5 §8.3, buoc 9) — dang rut gon
 * cua TradePlan (D-63), chi cac truong producer can; khong import
 * @goldpulse/decision vao execution (xem plan-adherence.ts).
 */
export interface DecisionPlanOrderInput {
  decisionId: string;
  side: "BUY" | "SELL";
  entry: number;
  sl: number;
  tp1: number;
  /** Moc het han: luc dong nen vao lenh tiep theo sau nen CONFIRM. */
  expiryTs: number;
}

export type ConfirmOutcome = { ok: true; intent: ExecutionIntent } | { ok: false; reason: string };

/** Adapter: admin bypass license (GD7) -> ghi audit vao risk_events. */
class RiskEventAuditLog implements AdminAuditLog {
  private readonly entries: AdminAuditEntry[] = [];

  constructor(
    private readonly store: ExecutionStore,
    private readonly actor: string,
  ) {}

  record(entry: AdminAuditEntry): void {
    this.entries.push(entry);
    if (entry.action !== "admin-bypass-license") return;
    this.store.logRiskEvent("ADMIN_BYPASS", JSON.stringify(entry), this.actor, entry.atMs);
  }

  list(): AdminAuditEntry[] {
    return [...this.entries];
  }

  clear(): void {
    this.entries.length = 0;
  }
}

const RETCODE_DONE = 10009;

/** Cac state Intent duoc tinh la "da gui gan day" cho rate limit 5/phut. */
const RECENT_SEND_STATES: readonly string[] = ["SENDING", "SENT", "FILLED", "PARTIALLY_FILLED"];

export class ExecutionService {
  private readonly store: ExecutionStore;
  private readonly deps: ExecutionServiceDeps;
  private readonly killSwitch: KillSwitch;
  private readonly paperEquityStore: PaperEquityStore;
  private readonly router: OrderRouter;
  private readonly tracker: PositionTracker;
  private readonly auditLog: RiskEventAuditLog;
  private dailyLossTracker: DailyLossTracker;
  /**
   * S3 PR C (d): tracker lo ngay RIENG cho Live — seed tu journal live
   * hom nay + equity GET_ACCOUNT (khong tron voi Paper). Tao lazy khi
   * gate lenh Live dau tien (can equity live); null = chua co lenh Live.
   */
  private liveDailyLossTracker: DailyLossTracker | null = null;
  /**
   * S3 PR C (e): intent goc da retry REQUOTE 1 lan (toi da 1 lan/lenh,
   * theo §2.4) — retry dung clientOrderId MOI (intent moi) de khong
   * bi cache idempotency cua LocalTransport chan.
   */
  private readonly requoteRetried = new Set<string>();
  private readonly pendingBarTs = new Map<string, number>();
  /**
   * Khoa gui trung MT5-28 (S3 §4.3): clientOrderId dang trong cua so
   * SENDING (tu luc qua xac nhan toi khi co ket qua cuoi). Gui 2 lan
   * cung intent -> lan 2 tra "dang gui". Chi chong CUNG 1 intent gui
   * 2 lan; 2 intent khac id van la 2 lenh khac nhau.
   */
  private readonly sendingIntents = new Set<string>();
  /** rule name/timeframe cua Intent dang cho (de retry sau news pause can hien lai dung ten rule). */
  private readonly pendingRules = new Map<string, { name: string; timeframe: string }>();
  private readonly deferredTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private expireTimer: ReturnType<typeof setInterval> | null = null;
  private seq = 1;
  private paperAccount: PaperAccount;
  private pendingConfirm: PendingConfirmView | null = null;
  private started = false;

  constructor(deps: ExecutionServiceDeps) {
    this.deps = deps;
    this.store = deps.store;
    this.killSwitch = new KillSwitch(deps.killSwitchStore);
    this.paperEquityStore = deps.paperEquityStore ?? new LocalStoragePaperEquityStore();
    this.paperAccount = this.paperEquityStore.load() ?? { ...DEFAULT_PAPER_ACCOUNT };
    this.auditLog = new RiskEventAuditLog(deps.store, "system");
    const paperPolicy = this.store.getRiskPolicy("PAPER");
    this.dailyLossTracker = new DailyLossTracker(
      this.paperAccount.equity,
      paperPolicy.dailyLossLimitPct,
    );
    this.tracker = new PositionTracker((symbol) => getPaperSpec(symbol));
    this.router = new OrderRouter({
      paperTransport: new PaperBroker({
        getLastPrice: deps.getLastPrice,
        slippage: deps.paperSlippage ?? 0,
      }),
      liveTransport: deps.liveTransport,
    });
  }

  private now(): number {
    return this.deps.nowMs?.() ?? Date.now();
  }

  private actor(): string {
    return this.deps.getSession().role === "admin" ? "admin" : "user";
  }

  /**
   * Cost model Paper (V11-5 §8.1, D-3): spread null (khong co du lieu
   * spread) + slippage tu Paper Settings + fee/vong tu Paper Settings
   * (buoc 9 moi co truong nhap — truoc do mac dinh 0). Dung chung 1
   * module cost model voi backtest (§1.3).
   */
  private paperCostModel(): CostModel {
    return {
      ...DEFAULT_COST_MODEL,
      slippage: this.deps.paperSlippage ?? 0,
      feePerTrade: this.deps.paperFeePerTrade ?? 0,
    };
  }

  /** Spec hop dong Paper (de doi chi phi/PnL ra tien) — null khi symbol la. */
  private paperContractSpec(symbol: string): ContractSpec | null {
    const paperSpec = getPaperSpec(symbol);
    return paperSpec === null ? null : paperSpecToContractSpec(paperSpec);
  }

  /** Trade Plan D-63 cua 1 decisionId (null khi khong co / khong tim thay). */
  private planForDecisionId(decisionId: string | null | undefined): TradePlanLike | null {
    if (decisionId === null || decisionId === undefined) return null;
    return this.deps.getTradePlanByDecisionId?.(decisionId) ?? null;
  }

  /** Khoi dong service (goi 1 lan sau khi storage mo): seed daily loss, khoi phuc vi the, het han confirm cu. */
  init(nowMs?: number): void {
    const now = nowMs ?? this.now();
    this.store.ensureSchema();
    this.seq = this.store.listIntents().length + 1;
    this.seedDailyLoss(now);
    // Khoi phuc vi the Paper dang mo tu DB (NFR-E07).
    for (const pos of this.store.listOpenPositions(true)) {
      const intent = this.store.getIntent(pos.clientOrderId);
      this.tracker.restorePosition(pos, {
        riskAmount: intent?.riskAmount ?? null,
        isAdminTest: intent?.isAdminTest ?? false,
        ruleId: intent?.ruleId ?? "",
        // V11-5 §8.3: gan lai decisionId + plan de close() sau restart
        // van tinh duoc followedPlan (plan lay tu decision_events store).
        decisionId: intent?.decisionId ?? null,
        plan: this.planForDecisionId(intent?.decisionId),
      });
    }
    // Confirm cu tu phien truoc da het 30s -> EXPIRED (khong cho xac nhan lai).
    for (const intent of this.store.listIntents({ state: "AWAITING_CONFIRM" })) {
      const expired = transition(intent, "EXPIRED", now);
      this.store.saveIntent(expired);
      this.logEvent(expired, intent.state, "Hết 30 giây xác nhận (khôi phục sau khởi động)");
    }
    // Intent dang hoan tin tu phien truoc (PENDING_RISK): xet lai ngay.
    for (const intent of this.store.listIntents({ state: "PENDING_RISK" })) {
      this.scheduleDeferredRetry(intent.id, now, now);
    }
    this.pushSnapshot();
  }

  /** Bat vong lap het han confirm 1s (engine goi sau init). */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.expireTimer = setInterval(() => {
      this.expireStaleConfirms();
    }, 1000);
  }

  /** Dung vong lap + timer retry (khi dispose engine). */
  stop(): void {
    this.started = false;
    if (this.expireTimer !== null) {
      clearInterval(this.expireTimer);
      this.expireTimer = null;
    }
    for (const timer of this.deferredTimers.values()) clearTimeout(timer);
    this.deferredTimers.clear();
  }

  // ------------------------------------------------------------------ snapshot

  getSnapshot(): ExecutionSnapshot {
    const trades = this.store.listJournalTrades();
    const liveCtx = this.deps.getLiveContext?.() ?? null;
    return {
      intents: this.store.listIntents(),
      positions: this.tracker.getOpen(),
      journalTrades: trades,
      statsPaper: computeJournalStats(filterTrades(trades, "PAPER")),
      statsLive: computeJournalStats(filterTrades(trades, "LIVE")),
      killSwitchOn: this.killSwitch.isOn(),
      killSwitch: this.killSwitch.getState(),
      policies: {
        PAPER: this.store.getRiskPolicy("PAPER"),
        LIVE: this.store.getRiskPolicy("LIVE"),
      },
      paperAccount: { ...this.paperAccount },
      dailyLossPaper: {
        used: this.dailyLossTracker.dailyLoss(),
        limit: this.dailyLossTracker.limitAmount(),
        dayKey: this.dailyLossTracker.getCurrentDayKey(),
      },
      pendingConfirm: this.pendingConfirm,
      mode: this.deps.getTradingMode?.() ?? "PAPER",
      liveAccount:
        liveCtx !== null && liveCtx.accountLogin !== null
          ? { login: liveCtx.accountLogin, server: liveCtx.server ?? "" }
          : null,
    };
  }

  private pushSnapshot(): void {
    this.deps.onSnapshot(this.getSnapshot());
  }

  private async flushStorage(): Promise<void> {
    try {
      await this.deps.flush();
    } catch {
      // DB trong bo nho van co du lieu; lan flush sau se ghi tiep.
      console.warn("[ExecutionService] flush DB thất bại (sẽ thử lại lần sau)");
    }
  }

  private logEvent(
    intent: ExecutionIntent,
    fromState: ExecutionIntent["state"] | null,
    reason: string | null,
  ): void {
    this.store.logOrderEvent({
      intentId: intent.id,
      fromState,
      toState: intent.state,
      ts: intent.updatedAt,
      reason,
      actor: this.actor(),
    });
  }

  private logRisk(kind: string, detail: unknown, nowMs?: number): void {
    this.store.logRiskEvent(kind, JSON.stringify(detail), this.actor(), nowMs ?? this.now());
  }

  // ------------------------------------------------------------- daily loss

  /** Seed tracker luc khoi dong: realized hom nay (theo gio VN) + floating vi the mo. */
  private seedDailyLoss(nowMs: number): void {
    // Ap dung pending da den han truoc khi seed (vd. app mo lai vao ngay
    // moi sau khi nguoi dung tang gioi han hom qua) — MT5-19.
    this.applyPendingIncreases(nowMs);
    this.dailyLossTracker.resetForDay(nowMs, this.paperAccount.equity);
    const today = dayKey(nowMs);
    const realized = this.store
      .listJournalTrades({ isPaper: true })
      .filter((t) => t.exitTs !== null && t.pnl !== null && dayKey(t.exitTs) === today)
      .sort((a, b) => (a.exitTs ?? 0) - (b.exitTs ?? 0));
    for (const trade of realized) {
      this.dailyLossTracker.recordRealized(trade.pnl ?? 0, trade.exitTs ?? nowMs);
    }
    const floating = this.store.listOpenPositions(true).reduce((sum, pos) => sum + pos.profit, 0);
    this.dailyLossTracker.setFloating(floating);
  }

  /** Sang ngay moi (00:00 VN) trong luc app chay: reset tracker ve equity hien tai. */
  private ensureDay(nowMs: number): void {
    const current = this.dailyLossTracker.getCurrentDayKey();
    if (current !== null && current !== dayKey(nowMs)) {
      // Ap dung pending truoc resetForDay: tracker moi dung pct moi, roi
      // resetForDay dat ngay + equity dau ngay moi — MT5-19.
      this.applyPendingIncreases(nowMs);
      this.dailyLossTracker.resetForDay(nowMs, this.paperAccount.equity);
    }
    // S3 PR C: tracker Live cung doi ngay — reset ve equity live dau
    // ngay moi (chi khi co equity GET_ACCOUNT; khong co thi giu tracker
    // cu, recordRealized se tu rollover ngay theo luat cua no).
    const live = this.liveDailyLossTracker;
    if (live !== null) {
      const liveDay = live.getCurrentDayKey();
      if (liveDay !== null && liveDay !== dayKey(nowMs)) {
        this.applyPendingIncreases(nowMs);
        const equity = this.deps.getLiveContext?.()?.equity;
        if (equity !== null && equity !== undefined) {
          live.resetForDay(nowMs, equity);
        }
      }
    }
  }

  /**
   * S3 PR C (d): tracker lo ngay Live (lazy — can equity live de lam
   * equity dau ngay). Seed giong tracker Paper: realized live hom nay
   * (journal isPaper=false) + floating vi the live dang mo.
   */
  private getLiveDailyLossTracker(equity: number, nowMs: number): DailyLossTracker {
    const existing = this.liveDailyLossTracker;
    if (existing !== null) return existing;
    const policy = this.store.getRiskPolicy("LIVE");
    const tracker = new DailyLossTracker(equity, policy.dailyLossLimitPct);
    tracker.resetForDay(nowMs, equity);
    const today = dayKey(nowMs);
    const realized = this.store
      .listJournalTrades({ isPaper: false })
      .filter((t) => t.exitTs !== null && t.pnl !== null && dayKey(t.exitTs) === today)
      .sort((a, b) => (a.exitTs ?? 0) - (b.exitTs ?? 0));
    for (const trade of realized) {
      tracker.recordRealized(trade.pnl ?? 0, trade.exitTs ?? nowMs);
    }
    const floating = this.store.listOpenPositions(false).reduce((sum, pos) => sum + pos.profit, 0);
    tracker.setFloating(floating);
    this.liveDailyLossTracker = tracker;
    return tracker;
  }

  // ------------------------------------------------------------- risk context

  /**
   * S3 PR C (d): resolve du lieu can de gate/gui lenh LIVE cho 1 Intent.
   * Kiem tra theo thu tu: EA noi -> da chon account -> da map symbol ->
   * spec con han -> da co equity live. Unlock KHONG kiem o day —
   * RiskGate kiem `mode === "LIVE" && !liveUnlocked` (LIVE_NOT_UNLOCKED).
   */
  private getLiveOrderData(
    intent: ExecutionIntent,
  ): { ok: true; data: LiveOrderData } | { ok: false; reason: string } {
    const ctx = this.deps.getLiveContext?.() ?? null;
    if (ctx === null || !ctx.eaConnected) {
      return { ok: false, reason: "EA chưa kết nối — kiểm tra MT5 + EA đã gắn" };
    }
    if (ctx.accountLogin === null || ctx.accountId === null) {
      return { ok: false, reason: "Chưa chọn tài khoản MT5 live" };
    }
    const brokerSymbol = ctx.getBrokerSymbol(intent.symbol);
    if (brokerSymbol === null) {
      return {
        ok: false,
        reason: "Chưa map symbol — vào MT5 Settings để chọn symbol broker",
      };
    }
    const spec = ctx.getSpec(intent.symbol);
    if (spec === null) {
      return {
        ok: false,
        reason: "Chưa có spec broker (hoặc spec đã hết hạn 7 ngày) — vào MT5 Settings để làm mới",
      };
    }
    if (ctx.equity === null) {
      return {
        ok: false,
        reason: "Chưa lấy được số dư tài khoản live (GET_ACCOUNT) — kiểm tra kết nối EA",
      };
    }
    return { ok: true, data: { ctx, spec, brokerSymbol } };
  }

  /**
   * S3 PR C — MT5-17: gia live lech qua 0,5% so voi gia vao lenh luc
   * tao Intent thi hop xac nhan het hieu luc (khong gui gia cu).
   * Khong co gia live -> chan (fail-closed) thay vi doan.
   */
  private checkLivePriceDeviation(intent: ExecutionIntent): string | null {
    const price = this.deps.getLastPrice(intent.symbol);
    if (price === null) {
      return "Chưa có giá live cho symbol này — kiểm tra nguồn dữ liệu";
    }
    const deviation = Math.abs(price - intent.entryPrice) / intent.entryPrice;
    if (deviation > 0.005) {
      return `Giá đã lệch ${(deviation * 100).toFixed(2)}% so với giá vào lệnh (> 0,5%) — lệnh hết hiệu lực, chờ tín hiệu mới`;
    }
    return null;
  }

  private async buildRiskContext(
    intent: ExecutionIntent,
    barTs: number,
    nowMs: number,
    liveData: LiveOrderData | null = null,
  ): Promise<RiskContext | { error: string }> {
    const isLive = intent.mode === "LIVE";
    let live: LiveOrderData | null = liveData;
    if (isLive && live === null) {
      const resolved = this.getLiveOrderData(intent);
      if (!resolved.ok) return { error: resolved.reason };
      live = resolved.data;
    }
    const policy = this.store.getRiskPolicy(intent.mode);
    const session = this.deps.getSession();
    const license = this.deps.getLicense();
    const ent = canUse(
      isLive ? "execution.live" : "execution.paper",
      license,
      session,
      nowMs,
      this.auditLog,
    );
    let newsPausedUntilMs: number | null = null;
    if (this.deps.newsPause !== undefined) {
      try {
        newsPausedUntilMs = await this.deps.newsPause.getPausedUntilMs(
          intent.symbol,
          nowMs,
          policy.newsPauseMin,
        );
      } catch {
        newsPausedUntilMs = null;
      }
    }
    const recentSends = this.store
      .listIntents()
      .filter((i) => RECENT_SEND_STATES.includes(i.state) && i.updatedAt >= nowMs - 60_000).length;
    // S3 PR C: gioi han vi the / intent cho theo MODE (Paper chi dem
    // Paper, Live chi dem Live) — truoc PR C moi vi the deu la Paper
    // nen so dem khong doi voi duong Paper.
    const openPositions = this.tracker
      .getOpen()
      .filter((p) => (isLive ? !p.isPaper : p.isPaper)).length;
    const liveEquity = live?.ctx.equity ?? null;
    const dailyLossTracker =
      isLive && live !== null && liveEquity !== null
        ? this.getLiveDailyLossTracker(liveEquity, nowMs)
        : this.dailyLossTracker;
    return {
      nowMs,
      killSwitchOn: this.killSwitch.isOn(),
      featureAllowed: ent.allowed,
      featureReason: ent.reason,
      mode: intent.mode,
      liveUnlocked: live?.ctx.unlocked ?? false,
      marketOpen: this.deps.marketOpen(intent.symbol, nowMs),
      isReliable: this.deps.isReliable(intent.symbol, barTs),
      symbolSpec: live?.spec ?? getPaperSpec(intent.symbol),
      newsPausedUntilMs,
      openPositions,
      maxOpenPositions: policy.maxOpenPositions,
      // Khong dem chinh Intent dang xet (no dang AWAITING_CONFIRM khi
      // re-gate o confirm) — chi dem cac Intent CHO KHAC cung symbol,
      // cung mode.
      pendingIntentsForSymbol: this.store
        .listIntents({ state: "AWAITING_CONFIRM", symbol: intent.symbol })
        .filter((i) => i.id !== intent.id && i.mode === intent.mode).length,
      ordersLastMinute: recentSends,
      dailyLossUsed: dailyLossTracker.dailyLoss(),
      dailyLossLimit: dailyLossTracker.limitAmount(),
      equity: live?.ctx.equity ?? this.paperAccount.equity,
      policy,
    };
  }

  // ------------------------------------------------------------- alert:confirm

  /**
   * Nhan alert:confirm tu AlertEngine (engine goi sau khi dispatch, khong
   * chan luong canh bao). Tao Intent DRAFT -> chay RiskGate -> mo hop xac
   * nhan (hoac reject / hoan tin / doi nhap SL tay).
   */
  async onAlertConfirm(
    payload: AlertBusPayload,
    rule: AlertRule,
    alertEventId: string | null,
    nowMs?: number,
  ): Promise<AlertConfirmOutcome> {
    const now = nowMs ?? this.now();
    if (payload.stage !== "CONFIRM") {
      return { kind: "ignored", reason: "Chỉ xử lý alert stage CONFIRM" };
    }
    if (payload.side !== "BUY" && payload.side !== "SELL") {
      return { kind: "ignored", reason: "Side cảnh báo không hợp lệ" };
    }
    this.ensureDay(now);
    const tfMin = parseTimeframeMinutes(rule.timeframe);
    const atr = tfMin === null ? null : this.deps.getAtr14(payload.symbol, tfMin);
    const suggestion = suggestSlTpForRule(rule, payload.price, atr);
    const session = this.deps.getSession();
    // S3 PR C (d): mode lay tu Mt5LiveService (mac dinh PAPER); lenh
    // Live van qua RiskGate + hop xac nhan nhu Paper (khong bypass).
    const mode = this.deps.getTradingMode?.() ?? "PAPER";
    const intent: ExecutionIntent = {
      id: createClientOrderId(this.seq++),
      ruleId: rule.id,
      alertEventId,
      symbol: payload.symbol,
      side: payload.side,
      mode,
      state: "DRAFT",
      entryPrice: payload.price,
      stopLoss: suggestion?.stopLoss ?? null,
      takeProfit: suggestion?.takeProfit ?? null,
      lot: null,
      riskAmount: null,
      riskPct: null,
      retcode: null,
      brokerTicket: null,
      fillPrice: null,
      rejectCode: null,
      rejectReason: null,
      isPaper: mode === "PAPER",
      isAdminTest: session.role === "admin",
      createdAt: now,
      updatedAt: now,
    };
    this.store.saveIntent(intent);
    this.logEvent(intent, null, `Alert confirm: rule ${rule.name} (${rule.timeframe})`);
    this.pendingBarTs.set(intent.id, payload.barTs);
    this.pendingRules.set(intent.id, { name: rule.name, timeframe: rule.timeframe });
    const pending = transition(intent, "PENDING_RISK", now);
    this.store.saveIntent(pending);
    this.logEvent(pending, "DRAFT", "Chuyển sang xét RiskGate");
    return this.gateAndPresent(pending, payload.barTs, rule.name, rule.timeframe, suggestion, now);
  }

  /**
   * Dat lenh Paper tu Trade Plan cua quyet dinh CONFIRM — V11-5 §8.3
   * (buoc 9, producer decisionId). Nhan plan dang rut gon (khong
   * import @goldpulse/decision — execution chi phu thuoc core + risk).
   * - Chi nhan plan CONFIRM (DecisionPanel chi hien nut khi
   *   setupState === "CONFIRMED"); plan het han -> ignored.
   * - Intent mang decisionId (plumbing PR3: intent -> tracker ->
   *   journal -> DB); ruleId = "decision-plan" (khong xuat phat tu
   *   rule canh bao — hien ro o bang Orders/Journal).
   * - PAPER mode nhu duong alert; qua RiskGate + hop xac nhan nhu
   *   lenh canh bao (khong bypass).
   */
  async onDecisionPlanOrder(
    plan: DecisionPlanOrderInput,
    symbol: string,
    timeframeMin: number,
    decisionTs: number,
    nowMs?: number,
  ): Promise<AlertConfirmOutcome> {
    const now = nowMs ?? this.now();
    if (now > plan.expiryTs) {
      return {
        kind: "ignored",
        reason: "Kế hoạch đã hết hạn (quá thời điểm đóng nến vào lệnh tiếp theo)",
      };
    }
    this.ensureDay(now);
    const session = this.deps.getSession();
    // S3 PR C (d): giong onAlertConfirm — mode tu Mt5LiveService.
    const mode = this.deps.getTradingMode?.() ?? "PAPER";
    const intent: ExecutionIntent = {
      id: createClientOrderId(this.seq++),
      ruleId: "decision-plan",
      alertEventId: null,
      decisionId: plan.decisionId,
      symbol,
      side: plan.side,
      mode,
      state: "DRAFT",
      entryPrice: plan.entry,
      stopLoss: plan.sl,
      takeProfit: plan.tp1,
      lot: null,
      riskAmount: null,
      riskPct: null,
      retcode: null,
      brokerTicket: null,
      fillPrice: null,
      rejectCode: null,
      rejectReason: null,
      isPaper: mode === "PAPER",
      isAdminTest: session.role === "admin",
      createdAt: now,
      updatedAt: now,
    };
    this.store.saveIntent(intent);
    this.logEvent(intent, null, `Đặt lệnh theo kế hoạch quyết định ${plan.decisionId}`);
    this.pendingBarTs.set(intent.id, decisionTs);
    this.pendingRules.set(intent.id, {
      name: `Kế hoạch ${plan.decisionId}`,
      timeframe: `M${timeframeMin}`,
    });
    const pending = transition(intent, "PENDING_RISK", now);
    this.store.saveIntent(pending);
    this.logEvent(pending, "DRAFT", "Chuyển sang xét RiskGate");
    return this.gateAndPresent(
      pending,
      decisionTs,
      `Kế hoạch ${plan.decisionId}`,
      `M${timeframeMin}`,
      { stopLoss: plan.sl, takeProfit: plan.tp1 },
      now,
    );
  }

  /**
   * Chay RiskGate cho 1 Intent PENDING_RISK va dua ra ket qua:
   * allowed -> AWAITING_CONFIRM + mo hop xac nhan;
   * needs-sl -> AWAITING_CONFIRM (doi nhap SL tay);
   * deferred -> giu PENDING_RISK + hen gio xet lai;
   * rejected -> REJECTED + notify.
   */
  private async gateAndPresent(
    intent: ExecutionIntent,
    barTs: number,
    ruleName: string,
    timeframe: string,
    suggestion: { stopLoss: number; takeProfit: number } | null,
    nowMs: number,
  ): Promise<AlertConfirmOutcome> {
    // S3 PR C (d): lenh Live resolve du lieu live truoc — thieu EA/map/
    // spec/equity thi REJECTED ro ly do (khong mo hop xac nhan).
    let liveData: LiveOrderData | null = null;
    if (intent.mode === "LIVE") {
      const resolved = this.getLiveOrderData(intent);
      if (!resolved.ok) {
        return this.rejectIntent(intent, "LIVE_UNAVAILABLE", resolved.reason, nowMs);
      }
      liveData = resolved.data;
    }
    const ctx = await this.buildRiskContext(intent, barTs, nowMs, liveData);
    if ("error" in ctx) {
      return this.rejectIntent(intent, "LIVE_UNAVAILABLE", ctx.error, nowMs);
    }
    const result = checkRisk(
      {
        symbol: intent.symbol,
        side: intent.side,
        entryPrice: intent.entryPrice,
        stopLoss: intent.stopLoss,
        takeProfit: intent.takeProfit ?? undefined,
      },
      ctx,
    );
    if (result.outcome === "allowed") {
      // S3 PR C (§3.3, R-05): lenh Live kiem stopsLevel truoc khi mo
      // hop xac nhan — SL/TP qua gan gia vao thi reject luon.
      if (intent.mode === "LIVE" && liveData !== null) {
        const stopsReason = liveData.ctx.checkStopsLevel(
          intent.symbol,
          intent.entryPrice,
          intent.stopLoss,
          intent.takeProfit,
        );
        if (stopsReason !== null) {
          return this.rejectIntent(intent, "STOPS_LEVEL", stopsReason, nowMs);
        }
      }
      const withLot: ExecutionIntent = {
        ...intent,
        lot: result.lot,
        riskAmount: result.riskAmount,
        riskPct: this.store.getRiskPolicy(intent.mode).riskPct,
        updatedAt: nowMs,
      };
      const awaiting = transition(withLot, "AWAITING_CONFIRM", nowMs);
      this.store.saveIntent(awaiting);
      this.logEvent(awaiting, "PENDING_RISK", "RiskGate PASS");
      this.setPendingConfirm(
        awaiting,
        ruleName,
        timeframe,
        result.checks,
        suggestion,
        false,
        liveData,
      );
      this.pushSnapshot();
      return { kind: "pending-confirm", intentId: awaiting.id };
    }
    if (result.outcome === "needs-sl") {
      const awaiting = transition(intent, "AWAITING_CONFIRM", nowMs);
      this.store.saveIntent(awaiting);
      this.logEvent(awaiting, "PENDING_RISK", "Chưa có SL — chờ nhập SL tay");
      this.setPendingConfirm(awaiting, ruleName, timeframe, [], null, true, liveData);
      this.pushSnapshot();
      return { kind: "needs-sl", intentId: awaiting.id };
    }
    if (result.outcome === "deferred") {
      this.logRisk("NEWS_DEFER", {
        intentId: intent.id,
        symbol: intent.symbol,
        reason: result.reason,
        deferUntilMs: result.deferUntilMs,
      });
      this.scheduleDeferredRetry(intent.id, result.deferUntilMs, nowMs);
      this.pushSnapshot();
      return { kind: "deferred", intentId: intent.id, deferUntilMs: result.deferUntilMs };
    }
    // rejected
    return this.rejectIntent(intent, result.code, result.reason, nowMs);
  }

  /** Chuyen Intent PENDING_RISK -> REJECTED + log + notify (dung chung gate + live-unavailable). */
  private rejectIntent(
    intent: ExecutionIntent,
    code: string,
    reason: string,
    nowMs: number,
  ): AlertConfirmOutcome {
    const rejected: ExecutionIntent = {
      ...transition(intent, "REJECTED", nowMs),
      rejectCode: code,
      rejectReason: reason,
    };
    this.store.saveIntent(rejected);
    this.logEvent(rejected, "PENDING_RISK", reason);
    this.logRisk("RISK_REJECT", {
      intentId: intent.id,
      symbol: intent.symbol,
      code,
      reason,
    });
    this.pendingBarTs.delete(intent.id);
    this.pendingRules.delete(intent.id);
    const modeLabel = intent.mode === "LIVE" ? "Live" : "Paper";
    this.deps.notify(`Không đặt được lệnh ${modeLabel} ${intent.symbol}: ${reason}`);
    this.pushSnapshot();
    return { kind: "rejected", intentId: intent.id, code, reason };
  }

  private setPendingConfirm(
    intent: ExecutionIntent,
    ruleName: string,
    timeframe: string,
    checks: string[],
    suggestion: { stopLoss: number; takeProfit: number } | null,
    needsManualSl: boolean,
    liveData: LiveOrderData | null = null,
  ): void {
    // Ky quy uoc tinh (MT5-15P): Paper dung don bay mo phong tu Paper
    // spec; Live dung don bay that tu GET_ACCOUNT + spec broker.
    // Khong co spec/don bay thi null — dialog hien "—" thay vi so sai.
    const isLive = intent.mode === "LIVE";
    const spec = isLive && liveData !== null ? liveData.spec : getPaperSpec(intent.symbol);
    const marginLeverage =
      isLive && liveData !== null ? (liveData.ctx.leverage ?? null) : (spec?.leverage ?? null);
    const equity =
      isLive && liveData !== null && liveData.ctx.equity !== null
        ? liveData.ctx.equity
        : this.paperAccount.equity;
    const dailyLossTracker =
      isLive && liveData !== null && liveData.ctx.equity !== null
        ? this.getLiveDailyLossTracker(liveData.ctx.equity, intent.updatedAt)
        : this.dailyLossTracker;
    this.pendingConfirm = {
      intent,
      ruleName,
      timeframe,
      checks,
      dailyLossUsed: dailyLossTracker.dailyLoss(),
      dailyLossLimit: dailyLossTracker.limitAmount(),
      equity,
      needsManualSl,
      slSuggestion: suggestion,
      expiresAtMs: intent.updatedAt + CONFIRM_TIMEOUT_MS,
      accountLabel:
        isLive && liveData !== null
          ? `Live — MT5 ${liveData.ctx.accountLogin} (${equity.toLocaleString("vi-VN")} USD)`
          : `Paper — Giả lập (${this.paperAccount.equity.toLocaleString("vi-VN")} USD)`,
      // V11-3b (D-37): lenh Paper tren ma demo — dialog xac nhan ghi nhan DEMO.
      // Len h Live khong phai du lieu demo (khop that tu broker) -> demo false.
      demo: !isLive && (this.deps.isDemoSymbol?.(intent.symbol) ?? false),
      estimatedMargin:
        spec === null
          ? null
          : estimateMargin(
              intent.lot,
              spec.contractSize,
              intent.entryPrice,
              isLive ? (liveData?.ctx.leverage ?? undefined) : spec.leverage,
            ),
      marginLeverage,
    };
  }

  private scheduleDeferredRetry(intentId: string, deferUntilMs: number, nowMs: number): void {
    const existing = this.deferredTimers.get(intentId);
    if (existing !== undefined) clearTimeout(existing);
    const delay = Math.max(0, deferUntilMs - nowMs);
    const timer = setTimeout(() => {
      this.deferredTimers.delete(intentId);
      void this.retryDeferredIntent(intentId);
    }, delay);
    this.deferredTimers.set(intentId, timer);
  }

  /** Xet lai Intent bi hoan tin sau khi het pause (chi chay khi van PENDING_RISK). */
  async retryDeferredIntent(intentId: string, nowMs?: number): Promise<void> {
    const now = nowMs ?? this.now();
    const intent = this.store.getIntent(intentId);
    if (intent === null || intent.state !== "PENDING_RISK") return;
    const barTs = this.pendingBarTs.get(intentId) ?? now;
    // Ten rule/timeframe luu luc tao Intent; sau restart khong con thi dung ruleId/M1.
    const ruleInfo = this.pendingRules.get(intentId) ?? { name: intent.ruleId, timeframe: "M1" };
    // SL/TP giu nguyen tu luc tao (khong tinh lai theo ATR moi — nguoi dung
    // se thay gia SL/TP cu trong hop xac nhan).
    await this.gateAndPresent(
      intent,
      barTs,
      ruleInfo.name,
      ruleInfo.timeframe,
      intent.stopLoss !== null && intent.takeProfit !== null
        ? { stopLoss: intent.stopLoss, takeProfit: intent.takeProfit }
        : null,
      now,
    );
  }

  // ------------------------------------------------------------- confirm / cancel

  /**
   * Nguoi dung bam "Xac nhan dat lenh" trong hop xac nhan.
   * - Neu needs-sl (chua co SL): bat buoc truyen manualSl; chay lai
   *   checkRisk day du voi SL tay truoc khi SENDING.
   * - Luu SENDING + flush DB NGAY truoc khi goi OrderRouter.send().
   * - Transport throw -> UNKNOWN, KHONG gui lai tu dong.
   * - S3 PR C (d): lenh Live resolve lai du lieu live (EA/map/spec/
   *   equity) + kiem lech gia MT5-17 + stopsLevel truoc khi gui.
   */
  async confirmIntent(
    intentId: string,
    manual?: { stopLoss: number; takeProfit?: number | null },
    nowMs?: number,
  ): Promise<ConfirmOutcome> {
    const now = nowMs ?? this.now();
    const intent = this.store.getIntent(intentId);
    if (intent === null) return { ok: false, reason: "Không tìm thấy lệnh" };
    if (intent.state !== "AWAITING_CONFIRM") {
      return { ok: false, reason: "Lệnh không còn chờ xác nhận" };
    }
    if (isConfirmExpired(intent, now)) {
      this.expireIntent(intent, now, "Hết 30 giây xác nhận");
      return { ok: false, reason: "Đã hết 30 giây xác nhận, lệnh tự hủy" };
    }
    // Khoa gui trung MT5-28 (S3 §4.3): lay khoa TRUOC khi await
    // buildRiskContext (nhanh manual) — neu khong, 2 lan confirm dong
    // thoi deu vuot qua check state (van AWAITING_CONFIRM trong store)
    // roi gui trung 1 intent.
    if (this.sendingIntents.has(intentId)) {
      return { ok: false, reason: "Lệnh đang gửi, không gửi lại" };
    }
    // L-02 (PR C): TOAN BO than sau add() nam trong try/finally — truoc
    // day add() chay truoc try, buildRiskContext/checkRisk throw thi
    // lock ro (intent het han sau 30s nen hep, nhung van sua).
    this.sendingIntents.add(intentId);
    try {
      return await this.confirmIntentLocked(intent, manual, now);
    } finally {
      this.sendingIntents.delete(intentId);
    }
  }

  /** Phan than cua confirmIntent (da giu khoa sendingIntents). */
  private async confirmIntentLocked(
    intent: ExecutionIntent,
    manual: { stopLoss: number; takeProfit?: number | null } | undefined,
    now: number,
  ): Promise<ConfirmOutcome> {
    const intentId = intent.id;
    // S3 PR C (d): lenh Live resolve lai du lieu live ngay truoc khi
    // gui (EA co the ngat / map doi tu luc mo hop xac nhan).
    let liveData: LiveOrderData | null = null;
    if (intent.mode === "LIVE") {
      const resolved = this.getLiveOrderData(intent);
      if (!resolved.ok) return { ok: false, reason: resolved.reason };
      liveData = resolved.data;
      // MT5-17: gia lech qua 0,5% -> het hieu luc (khong gui gia cu).
      const deviationReason = this.checkLivePriceDeviation(intent);
      if (deviationReason !== null) {
        this.expireIntent(intent, now, "Giá lệch quá 0,5% (MT5-17)");
        return { ok: false, reason: deviationReason };
      }
    }
    let toSend = intent;
    if (manual !== undefined) {
      if (!Number.isFinite(manual.stopLoss) || manual.stopLoss <= 0) {
        return { ok: false, reason: "Stop loss nhập tay không hợp lệ" };
      }
      const withSl: ExecutionIntent = {
        ...intent,
        stopLoss: manual.stopLoss,
        takeProfit: manual.takeProfit ?? intent.takeProfit,
        updatedAt: now,
      };
      const barTs = this.pendingBarTs.get(intentId) ?? now;
      const ctx = await this.buildRiskContext(withSl, barTs, now, liveData);
      if ("error" in ctx) return { ok: false, reason: ctx.error };
      const result = checkRisk(
        {
          symbol: withSl.symbol,
          side: withSl.side,
          entryPrice: withSl.entryPrice,
          stopLoss: withSl.stopLoss,
          takeProfit: withSl.takeProfit ?? undefined,
        },
        ctx,
      );
      if (result.outcome === "rejected") {
        // State machine khong co AWAITING_CONFIRM -> REJECTED: giu nguyen
        // AWAITING_CONFIRM de nguoi dung sua SL / huy; het 30s se EXPIRED.
        // Chi ghi log + tra loi, khong doi state.
        this.logRisk("RISK_REJECT", {
          intentId,
          symbol: withSl.symbol,
          code: result.code,
          reason: result.reason,
          at: "confirm",
        });
        return { ok: false, reason: result.reason };
      }
      if (result.outcome === "deferred") {
        // State machine khong co AWAITING_CONFIRM -> PENDING_RISK; cua so
        // xac nhan 30s cung het hieu luc khi het pause tin -> het han
        // Intent, alert moi se tao Intent moi (khong tu dong gui lai).
        const expired = transition(withSl, "EXPIRED", now);
        this.store.saveIntent(expired);
        this.logEvent(expired, "AWAITING_CONFIRM", `Hoãn vì tin: ${result.reason}`);
        this.logRisk("NEWS_DEFER", {
          intentId,
          symbol: withSl.symbol,
          reason: result.reason,
          deferUntilMs: result.deferUntilMs,
        });
        this.clearPendingConfirm(intentId);
        this.pushSnapshot();
        const modeLabel = withSl.mode === "LIVE" ? "Live" : "Paper";
        this.deps.notify(
          `Lệnh ${modeLabel} ${withSl.symbol} hoãn vì tin high-impact — hết hiệu lực, chờ tín hiệu mới.`,
        );
        return { ok: false, reason: result.reason };
      }
      if (result.outcome === "needs-sl") {
        return { ok: false, reason: "Chưa có stop loss hợp lệ" };
      }
      toSend = {
        ...withSl,
        lot: result.lot,
        riskAmount: result.riskAmount,
        riskPct: this.store.getRiskPolicy(withSl.mode).riskPct,
      };
    } else if (intent.stopLoss === null) {
      return { ok: false, reason: "Chưa nhập stop loss — nhập SL tay hoặc hủy lệnh" };
    }
    // S3 PR C (§3.3, R-05): kiem lai stopsLevel voi SL/TP hieu luc
    // (ke ca SL nhap tay) truoc khi gui; giu AWAITING_CONFIRM de sua.
    if (liveData !== null) {
      const stopsReason = liveData.ctx.checkStopsLevel(
        toSend.symbol,
        toSend.entryPrice,
        toSend.stopLoss,
        toSend.takeProfit,
      );
      if (stopsReason !== null) return { ok: false, reason: stopsReason };
      // S3 PR C (§3.2): lam tron volume XUONG theo volumeStep broker
      // truoc khi gui (RiskGate da tinh theo spec; day la luoi an toan).
      if (toSend.lot !== null) {
        const floored = roundVolumeDown(
          toSend.lot,
          liveData.spec.volumeStep,
          liveData.spec.volumeMin,
          liveData.spec.volumeMax,
        );
        if (floored === null) {
          return { ok: false, reason: "Lot sau làm tròn nhỏ hơn volume tối thiểu của broker" };
        }
        toSend = { ...toSend, lot: floored };
      }
    }
    // Chi co 1 duong duy nhat tu AWAITING_CONFIRM -> SENDING -> send().
    const sending = transition(toSend, "SENDING", now);
    this.store.saveIntent(sending);
    this.logEvent(
      sending,
      "AWAITING_CONFIRM",
      `Người dùng xác nhận đặt lệnh ${sending.mode === "LIVE" ? "Live" : "Paper"}`,
    );
    // Giu lai rule/barTs cho retry REQUOTE (clearPendingConfirm xoa map).
    const retryInfo = {
      ruleName: this.pendingRules.get(intentId)?.name ?? sending.ruleId,
      timeframe: this.pendingRules.get(intentId)?.timeframe ?? "M1",
      barTs: this.pendingBarTs.get(intentId) ?? now,
    };
    this.clearPendingConfirm(intentId);
    await this.flushStorage();
    return this.settleSend(sending, now, {
      brokerSymbol: liveData?.brokerSymbol,
      ...retryInfo,
    });
  }

  /**
   * Gui lenh qua router + map ket qua ve Intent (S3 §4.3). Chi goi sau
   * khi Intent da SENDING (confirmIntent giu khoa sendingIntents).
   * - Transport throw -> SENT -> UNKNOWN, KHONG gui lai tu dong (GD8).
   * - FILLED: retcode that tu transport (live) hoac RETCODE_DONE (paper).
   * - PARTIALLY_FILLED (chi live): mo vi the voi volume DA KHOP (intent
   *   giu lot yeu cau ban dau); journal ghi volume da khop + note o luc
   *   dong lenh (xem onTick — intent goc PARTIALLY_FILLED). Khong tu
   *   gui them phan con lai.
   * - UNKNOWN (transport tra ve, vd retcode 10011/10012): giong nhanh throw.
   * - REJECTED: ghi rejectCode (ten ma retcode) + rejectReason (dien giai vi).
   */
  private async settleSend(
    sending: ExecutionIntent,
    now: number,
    opts: {
      brokerSymbol?: string;
      ruleName?: string;
      timeframe?: string;
      barTs?: number;
    } = {},
  ): Promise<ConfirmOutcome> {
    const modeLabel = sending.mode === "LIVE" ? "Live" : "Paper";
    let result: OrderResult;
    try {
      result = await this.router.send(sending, opts.brokerSymbol);
    } catch (error) {
      // Transport loi khong ro ket qua: SENT (da gui) -> UNKNOWN, KHONG gui lai.
      return this.markUnknown(
        sending,
        now,
        "Đã gửi, chưa rõ kết quả (transport lỗi)",
        error instanceof Error ? error.message : "Lỗi transport không xác định",
      );
    }
    if (result.status === "FILLED") {
      const sent = transition(sending, "SENT", now);
      this.logEvent(
        sent,
        "SENDING",
        `Đã gửi tới ${sending.mode === "LIVE" ? "broker" : "PaperBroker"}`,
      );
      const filled: ExecutionIntent = {
        ...transition(sent, "FILLED", now),
        brokerTicket: result.ticket,
        fillPrice: result.fillPrice,
        // Live: retcode that tu transport; Paper: gan RETCODE_DONE nhu cu.
        retcode: result.retcode ?? RETCODE_DONE,
      };
      this.store.saveIntent(filled);
      this.logEvent(filled, "SENT", `Khớp ${modeLabel} @ ${result.fillPrice}`);
      if (result.ticket !== null && result.fillPrice !== null && filled.lot !== null) {
        // V11-5 §8.3: truyen plan cua CONFIRM (neu co) de tracker tinh
        // followedPlan luc dong lenh; khong co plan -> null (lenh canh bao/tay).
        const position = this.tracker.openFromFill(
          filled,
          {
            ticket: result.ticket,
            fillPrice: result.fillPrice,
            filledAtMs: now,
          },
          this.planForDecisionId(filled.decisionId),
        );
        this.store.savePosition(position);
      }
      await this.flushStorage();
      this.deps.notify(
        `Đã khớp lệnh ${modeLabel} ${filled.symbol} ${filled.side} ${filled.lot} lot @ ${result.fillPrice}`,
      );
      this.pushSnapshot();
      return { ok: true, intent: filled };
    }
    if (result.status === "PARTIALLY_FILLED") {
      const sent = transition(sending, "SENT", now);
      this.logEvent(sent, "SENDING", "Đã gửi tới broker");
      const matchedVolume = result.volume;
      const partial: ExecutionIntent = {
        ...transition(sent, "PARTIALLY_FILLED", now),
        brokerTicket: result.ticket,
        fillPrice: result.fillPrice,
        retcode: result.retcode ?? MT5_RETCODE_DONE_PARTIAL,
      };
      this.store.saveIntent(partial);
      this.logEvent(
        partial,
        "SENT",
        `Khớp 1 phần ${matchedVolume} lot @ ${result.fillPrice} — phần còn lại không tự gửi thêm`,
      );
      if (result.ticket !== null && result.fillPrice !== null && matchedVolume > 0) {
        // Vi the mo voi volume DA KHOP (lot yeu cau ban dau van giu tren intent).
        const position = this.tracker.openFromFill(
          { ...partial, lot: matchedVolume },
          {
            ticket: result.ticket,
            fillPrice: result.fillPrice,
            filledAtMs: now,
          },
          this.planForDecisionId(partial.decisionId),
        );
        this.store.savePosition(position);
      }
      await this.flushStorage();
      this.deps.notify(
        `Lệnh ${modeLabel} ${partial.symbol} ${partial.side} khớp 1 phần ${matchedVolume} lot @ ${result.fillPrice} — phần còn lại không tự gửi thêm.`,
      );
      this.pushSnapshot();
      return { ok: true, intent: partial };
    }
    if (result.status === "UNKNOWN") {
      return this.markUnknown(
        sending,
        now,
        "Đã gửi, chưa rõ kết quả (broker trả UNKNOWN)",
        `Broker trả UNKNOWN (retcode ${result.retcode ?? "?"}) — đồng bộ vị thế để xác định`,
      );
    }
    // REJECTED (Paper: ly do PaperBroker; Live: dien giai vi + comment broker).
    const rejected: ExecutionIntent = {
      ...transition(sending, "REJECTED", now),
      rejectCode: result.retcode === null ? null : retcodeCode(result.retcode),
      rejectReason:
        result.reason ??
        (sending.mode === "LIVE" ? "Broker từ chối lệnh" : "PaperBroker từ chối lệnh"),
    };
    this.store.saveIntent(rejected);
    this.logEvent(rejected, "SENDING", rejected.rejectReason);
    await this.flushStorage();
    this.deps.notify(`Lệnh ${modeLabel} ${sending.symbol} bị từ chối: ${rejected.rejectReason}`);
    this.pushSnapshot();
    // S3 PR C (e): REQUOTE (10004) — retry TOI DA 1 lan, chi sau khi
    // user xac nhan LAI voi gia moi. Retry la Intent MOI (clientOrderId
    // moi) de khong bi cache idempotency cua LocalTransport chan; neu
    // retry cung REQUOTE thi dung (khong retry lan 2).
    if (
      sending.mode === "LIVE" &&
      result.retcode !== null &&
      retcodeCode(result.retcode) === "REQUOTE" &&
      !this.requoteRetried.has(sending.id)
    ) {
      this.requoteRetried.add(sending.id);
      const marketPrice =
        sending.side === "BUY"
          ? (result.ask ?? this.deps.getLastPrice(sending.symbol))
          : (result.bid ?? this.deps.getLastPrice(sending.symbol));
      if (marketPrice !== null && marketPrice !== sending.entryPrice) {
        const retryIntent: ExecutionIntent = {
          ...sending,
          id: createClientOrderId(this.seq++),
          state: "DRAFT",
          entryPrice: marketPrice,
          lot: null,
          riskAmount: null,
          riskPct: null,
          retcode: null,
          brokerTicket: null,
          fillPrice: null,
          rejectCode: null,
          rejectReason: null,
          createdAt: now,
          updatedAt: now,
        };
        this.store.saveIntent(retryIntent);
        this.logEvent(
          retryIntent,
          null,
          `Thử lại sau REQUOTE với giá mới ${marketPrice} (lệnh gốc ${sending.id})`,
        );
        this.pendingBarTs.set(retryIntent.id, opts.barTs ?? now);
        this.pendingRules.set(retryIntent.id, {
          name: opts.ruleName ?? sending.ruleId,
          timeframe: opts.timeframe ?? "M1",
        });
        const pending = transition(retryIntent, "PENDING_RISK", now);
        this.store.saveIntent(pending);
        this.logEvent(pending, "DRAFT", "Chuyển sang xét RiskGate");
        await this.flushStorage();
        this.deps.notify(
          `Broker báo giá đã đổi (REQUOTE) — xác nhận lại lệnh ${retryIntent.symbol} với giá mới ${marketPrice}.`,
        );
        // Gate intent moi (mo hop xac nhan moi neu RiskGate pass) —
        // khong doi ket qua REJECTED cua lenh goc ben duoi.
        // O-a (delta is_demo tren PR C): .catch de khong unhandled
        // rejection neu gate throw ben trong (intent retry khi do ket
        // o PENDING_RISK, khong mo dialog — khong crash app).
        void this.gateAndPresent(
          pending,
          opts.barTs ?? now,
          opts.ruleName ?? sending.ruleId,
          opts.timeframe ?? "M1",
          retryIntent.stopLoss !== null && retryIntent.takeProfit !== null
            ? { stopLoss: retryIntent.stopLoss, takeProfit: retryIntent.takeProfit }
            : null,
          now,
        ).catch(() => undefined);
      }
    }
    return { ok: false, reason: rejected.rejectReason ?? "Lệnh bị từ chối" };
  }

  /**
   * Dua Intent ve UNKNOWN (SENT -> UNKNOWN) + log ORDER_UNKNOWN + bao
   * nguoi dung — dung chung cho ca 2 duong: transport throw va transport
   * tra ve UNKNOWN. KHONG gui lai tu dong; dong bo vi the (buoc 7) moi
   * duoc xac dinh lai trang thai.
   */
  private async markUnknown(
    sending: ExecutionIntent,
    now: number,
    sentLog: string,
    unknownDetail: string,
  ): Promise<ConfirmOutcome> {
    const modeLabel = sending.mode === "LIVE" ? "Live" : "Paper";
    const sent = transition(sending, "SENT", now);
    this.store.saveIntent(sent);
    this.logEvent(sent, "SENDING", sentLog);
    const unknown = transition(sent, "UNKNOWN", now);
    this.store.saveIntent(unknown);
    this.logEvent(unknown, "SENT", unknownDetail);
    this.logRisk("ORDER_UNKNOWN", { intentId: sending.id, error: unknownDetail });
    await this.flushStorage();
    this.deps.notify(
      `Lệnh ${modeLabel} ${sending.symbol} KHÔNG RÕ trạng thái — không gửi lại tự động, kiểm tra Orders.`,
    );
    this.pushSnapshot();
    return { ok: false, reason: "Không rõ trạng thái lệnh — không gửi lại tự động" };
  }

  /** Nguoi dung bam "Huy" trong hop xac nhan. */
  cancelIntent(intentId: string, nowMs?: number): ConfirmOutcome {
    const now = nowMs ?? this.now();
    const intent = this.store.getIntent(intentId);
    if (intent === null) return { ok: false, reason: "Không tìm thấy lệnh" };
    if (intent.state !== "AWAITING_CONFIRM") {
      return { ok: false, reason: "Lệnh không còn chờ xác nhận" };
    }
    const cancelled = transition(intent, "CANCELLED_BY_USER", now);
    this.store.saveIntent(cancelled);
    this.logEvent(cancelled, "AWAITING_CONFIRM", "Người dùng hủy lệnh");
    this.clearPendingConfirm(intentId);
    this.pushSnapshot();
    return { ok: true, intent: cancelled };
  }

  private expireIntent(intent: ExecutionIntent, nowMs: number, reason: string): void {
    const expired = transition(intent, "EXPIRED", nowMs);
    this.store.saveIntent(expired);
    this.logEvent(expired, "AWAITING_CONFIRM", reason);
    this.clearPendingConfirm(intent.id);
    this.pushSnapshot();
  }

  /** Quet het han 30s cho moi confirm dang cho (goi moi 1s khi start()). */
  expireStaleConfirms(nowMs?: number): void {
    const now = nowMs ?? this.now();
    for (const intent of this.store.listIntents({ state: "AWAITING_CONFIRM" })) {
      if (isConfirmExpired(intent, now)) {
        this.expireIntent(intent, now, "Hết 30 giây xác nhận");
      }
    }
  }

  private clearPendingConfirm(intentId: string): void {
    if (this.pendingConfirm?.intent.id === intentId) {
      this.pendingConfirm = null;
    }
    this.pendingBarTs.delete(intentId);
    this.pendingRules.delete(intentId);
  }

  // ------------------------------------------------------------- tick / TP-SL

  /**
   * Tick gia moi cho symbol: cap nhat floating PnL + daily loss, tu dong
   * chot vi the Paper cham TP/SL (mo phong). Kill switch bat KHONG dong
   * vi the dang mo. Tra ve cac journal trade vua dong (neu co).
   */
  onTick(symbol: string, price: number, nowMs?: number): JournalTrade[] {
    const now = nowMs ?? this.now();
    this.ensureDay(now);
    this.tracker.updatePrice(symbol, price);
    const open = this.tracker.getOpen(symbol);
    const closed: JournalTrade[] = [];
    for (const pos of open) {
      // S3 PR C: vi the LIVE do broker dong (TP/SL that tren MT5) —
      // KHONG mo phong dong bang cost model Paper (dong bo buoc 7 doi
      // soat; neu khong co guard, onTick se dong nham vi the live +
      // ghi journal sai gia/phi).
      if (!pos.isPaper) continue;
      const hitTp =
        pos.takeProfit !== null &&
        ((pos.side === "BUY" && price >= pos.takeProfit) ||
          (pos.side === "SELL" && price <= pos.takeProfit));
      const hitSl =
        pos.stopLoss !== null &&
        ((pos.side === "BUY" && price <= pos.stopLoss) ||
          (pos.side === "SELL" && price >= pos.stopLoss));
      if (!hitTp && !hitSl) continue;
      // V11-5 §8.1: dong lenh Paper qua cost model — gia thoat net,
      // fee tru o luc dong, journal PnL net-of-cost.
      const result = this.tracker.close(pos.ticket, price, now, {
        costModel: this.paperCostModel(),
        contractSpec: this.paperContractSpec(pos.symbol),
      });
      if (result === null) continue;
      // V11-3b (D-37): lenh Paper tren ma demo — nhat ky ghi nhan DEMO
      // (note da co san trong JournalTrade + cot note o SQLite, khong
      // doi schema). Nhan theo nguon luc dong lenh. Giu lai note §8.3
      // (ly do khong theo plan) neu co — noi them "— DEMO" thay vi ghi de.
      if (this.deps.isDemoSymbol?.(result.journalTrade.symbol) === true) {
        result.journalTrade.note =
          result.journalTrade.note === null ? "DEMO" : `${result.journalTrade.note} — DEMO`;
      }
      // S3 §4.3: lenh goc chi khop 1 phan -> journal ghi ro phan con lai
      // KHONG tu gui them (volume trong journal la volume DA KHOP cua vi the).
      const originIntent = this.store.getIntent(pos.clientOrderId);
      if (originIntent?.state === "PARTIALLY_FILLED") {
        result.journalTrade.note =
          result.journalTrade.note === null
            ? "Khớp 1 phần, phần còn lại không tự gửi thêm"
            : `${result.journalTrade.note} — Khớp 1 phần, phần còn lại không tự gửi thêm`;
      }
      this.store.savePosition(result.position);
      this.store.saveJournalTrade(result.journalTrade);
      // pnl cua trade do tracker dong luon la number; null chi xay ra voi
      // trade import tu ben ngoai (khong co o GD8) — khi do bo qua daily loss.
      if (result.journalTrade.pnl !== null) {
        this.dailyLossTracker.recordRealized(result.journalTrade.pnl, now);
      }
      this.logRisk(hitTp ? "TP_HIT" : "SL_HIT", {
        ticket: pos.ticket,
        symbol: pos.symbol,
        side: pos.side,
        price,
        pnl: result.journalTrade.pnl,
      });
      // Intent goc -> CLOSED (FILLED -> CLOSED hop le theo state machine).
      const intent = originIntent;
      if (intent !== null && (intent.state === "FILLED" || intent.state === "PARTIALLY_FILLED")) {
        const closedIntent = transition(intent, "CLOSED", now);
        this.store.saveIntent(closedIntent);
        this.logEvent(closedIntent, intent.state, hitTp ? "Chạm TP (Paper)" : "Chạm SL (Paper)");
      }
      closed.push(result.journalTrade);
    }
    // S3 PR C: floating tach theo mode (Paper chi tinh vi the Paper,
    // Live chi tinh vi the Live). Truoc PR C moi vi the deu Paper nen
    // tong Paper khong doi.
    const openAll = this.tracker.getOpen();
    this.dailyLossTracker.setFloating(
      openAll.filter((p) => p.isPaper).reduce((sum, pos) => sum + pos.profit, 0),
    );
    if (this.liveDailyLossTracker !== null) {
      this.liveDailyLossTracker.setFloating(
        openAll.filter((p) => !p.isPaper).reduce((sum, pos) => sum + pos.profit, 0),
      );
    }
    if (closed.length > 0) {
      this.deps.notify(
        closed
          .map(
            (t) =>
              `Chốt Paper ${t.symbol} ${t.side}: PnL ${(t.pnl ?? 0) >= 0 ? "+" : ""}${(t.pnl ?? 0).toFixed(2)} USD`,
          )
          .join("; "),
      );
      void this.flushStorage();
      this.pushSnapshot();
    } else if (open.length > 0) {
      // Chi day snapshot khi co vi the mo (cap nhat PnL live); tick khong
      // vi the khong can re-render Orders/Journal.
      this.pushSnapshot();
    }
    return closed;
  }

  // ------------------------------------------------------------- kill switch

  isKillSwitchOn(): boolean {
    return this.killSwitch.isOn();
  }

  /** Bat kill switch: 1 click, khong hoi them. Chan Intent moi + pause AlertEngine (qua onKillSwitchChange). */
  enableKillSwitch(by = "user", reason?: string, nowMs?: number): void {
    const now = nowMs ?? this.now();
    this.killSwitch.enable(by, reason, now);
    this.logRisk("KILL_SWITCH_ON", { by, reason: reason ?? null }, now);
    this.deps.onKillSwitchChange(true);
    this.deps.notify("Đã bật DỪNG KHẨN — chặn lệnh mới và tạm dừng cảnh báo.");
    this.pushSnapshot();
  }

  /**
   * Tat kill switch (resume). UI bat buoc checkbox "Tôi đã kiểm tra trạng
   * thái tài khoản" truoc khi goi; service kiem tra lai lan nua.
   */
  disableKillSwitch(
    accountChecked: boolean,
    by = "user",
    nowMs?: number,
  ): {
    ok: boolean;
    reason?: string;
  } {
    if (!accountChecked) {
      return {
        ok: false,
        reason: 'Phải tick "Tôi đã kiểm tra trạng thái tài khoản" trước khi tiếp tục',
      };
    }
    const now = nowMs ?? this.now();
    this.killSwitch.disable(by, now);
    this.logRisk("KILL_SWITCH_OFF", { by }, now);
    this.deps.onKillSwitchChange(false);
    this.deps.notify("Đã tắt DỪNG KHẨN — giao dịch Paper hoạt động lại.");
    this.pushSnapshot();
    return { ok: true };
  }

  // ------------------------------------------------------------- policy / account

  getPolicy(mode: TradingMode): RiskPolicy {
    return this.store.getRiskPolicy(mode);
  }

  /**
   * Luu RiskPolicy (Settings). Chi gate bang canUse(execution.paper/live) o
   * tang UI; o day validate + ghi risk_events (ca Admin sua cung ghi log).
   *
   * MT5-19: gia tri NOI LONG (dailyLossLimitPct / maxOpenPositions / maxLot
   * tang) KHONG co hieu luc trong ngay — chi luu vao pendingIncrease, ap
   * dung tu ngay mai (xem splitPolicyIncrease). Gia tri SIET ap dung ngay:
   * doi dailyLossLimitPct cua Paper -> dung lai tracker voi pct moi (giu
   * realized/floating hom nay).
   */
  savePolicy(
    policy: RiskPolicy,
    actor = "user",
    nowMs?: number,
  ): { ok: boolean; errors: string[] } {
    const errors = validateRiskPolicy(policy);
    if (errors.length > 0) return { ok: false, errors };
    const now = nowMs ?? this.now();
    // Ap dung pending da den han truoc, de `before` la gia tri hieu luc that.
    this.applyPendingIncreases(now);
    const before = this.store.getRiskPolicy(policy.mode);
    const { effective, pendingIncrease } = splitPolicyIncrease(before, policy, now);
    // S3 §8.3 (Q-02): chi duong Save o Risk Settings moi set timestamp
    // moi (sau khi validate pass) — seed/pending khong bao gio set
    // (store giu gia tri cu khi save khong mang timestamp).
    const toStore: RiskPolicy = { ...effective, pendingIncrease, userSavedAt: now };
    this.store.saveRiskPolicy(toStore);
    this.store.logRiskEvent(
      "POLICY_CHANGE",
      JSON.stringify({ mode: policy.mode, before, after: toStore }),
      actor,
      now,
    );
    if (policy.mode === "PAPER" && effective.dailyLossLimitPct !== before.dailyLossLimitPct) {
      // Chi truong hop GIAM pct (siet) moi toi day — dung lai tracker: giu
      // equity dau ngay + ngay hien tai, doi pct.
      const dayStartEquity = this.dailyLossTracker.getDayStartEquity();
      const currentDay = this.dailyLossTracker.getCurrentDayKey();
      // S3 PR C: floating Paper chi tinh vi the Paper (truoc PR C moi
      // vi the deu Paper nen tong khong doi).
      const floating = this.tracker
        .getOpen()
        .filter((p) => p.isPaper)
        .reduce((sum, pos) => sum + pos.profit, 0);
      const replacement = new DailyLossTracker(dayStartEquity, effective.dailyLossLimitPct);
      if (currentDay !== null) {
        // Seed lai realized hom nay tu journal (tracker moi bat dau trong).
        const today = currentDay;
        const trades = this.store
          .listJournalTrades({ isPaper: true })
          .filter((t) => t.exitTs !== null && t.pnl !== null && dayKey(t.exitTs) === today)
          .sort((a, b) => (a.exitTs ?? 0) - (b.exitTs ?? 0));
        for (const trade of trades) replacement.recordRealized(trade.pnl ?? 0, trade.exitTs ?? now);
      }
      replacement.setFloating(floating);
      this.dailyLossTracker = replacement;
    }
    if (
      policy.mode === "LIVE" &&
      effective.dailyLossLimitPct !== before.dailyLossLimitPct &&
      this.liveDailyLossTracker !== null
    ) {
      // S3 PR C: giong nhanh Paper — chi truong hop GIAM pct (siet) moi
      // toi day; dung lai tracker Live (giu equity dau ngay + ngay hien
      // tai + realized live hom nay + floating vi the live).
      const liveTracker = this.liveDailyLossTracker;
      const dayStartEquity = liveTracker.getDayStartEquity();
      const currentDay = liveTracker.getCurrentDayKey();
      const floating = this.tracker
        .getOpen()
        .filter((p) => !p.isPaper)
        .reduce((sum, pos) => sum + pos.profit, 0);
      const replacement = new DailyLossTracker(dayStartEquity, effective.dailyLossLimitPct);
      if (currentDay !== null) {
        const today = currentDay;
        const trades = this.store
          .listJournalTrades({ isPaper: false })
          .filter((t) => t.exitTs !== null && t.pnl !== null && dayKey(t.exitTs) === today)
          .sort((a, b) => (a.exitTs ?? 0) - (b.exitTs ?? 0));
        for (const trade of trades) replacement.recordRealized(trade.pnl ?? 0, trade.exitTs ?? now);
      }
      replacement.setFloating(floating);
      this.liveDailyLossTracker = replacement;
    }
    this.pushSnapshot();
    return { ok: true, errors: [] };
  }

  /**
   * Ap dung cac gia tri noi long da den ngay hieu luc (MT5-19). Goi o dau
   * ngay moi (ensureDay/seedDailyLoss) va truoc khi luu policy moi. Chi ap
   * dung khi hom nay >= pendingIncrease.effectiveDay; neu chua den han thi
   * giu nguyen (an toan ca khi app restart giua ngay).
   */
  private applyPendingIncreases(nowMs: number): void {
    const today = dayKey(nowMs);
    for (const mode of ["PAPER", "LIVE"] as const) {
      const stored = this.store.getRiskPolicy(mode);
      const pending = stored.pendingIncrease;
      if (pending === undefined || pending === null) continue;
      if (today < pending.effectiveDay) continue;
      const next: RiskPolicy = { ...stored, pendingIncrease: null };
      if (pending.dailyLossLimitPct !== undefined) {
        next.dailyLossLimitPct = pending.dailyLossLimitPct;
      }
      if (pending.maxOpenPositions !== undefined) {
        next.maxOpenPositions = pending.maxOpenPositions;
      }
      if (pending.maxLot !== undefined) {
        next.maxLot = pending.maxLot;
      }
      this.store.saveRiskPolicy(next);
      this.store.logRiskEvent(
        "POLICY_PENDING_APPLIED",
        JSON.stringify({ mode, applied: pending }),
        "system",
        nowMs,
      );
      if (
        mode === "PAPER" &&
        pending.dailyLossLimitPct !== undefined &&
        pending.dailyLossLimitPct !== stored.dailyLossLimitPct
      ) {
        // Dung lai tracker voi pct moi cho ngay moi (realized hom nay = 0;
        // resetForDay o ensureDay/seedDailyLoss se dat ngay + equity sau).
        this.dailyLossTracker = new DailyLossTracker(
          this.paperAccount.equity,
          pending.dailyLossLimitPct,
        );
      }
    }
  }

  getPaperAccount(): PaperAccount {
    return { ...this.paperAccount };
  }

  /**
   * Trang thai lo ngay cua Paper (V11-4b §6: Decision driver can
   * dailyLossUsd + dayStartEquity de chay Gate cong 7).
   */
  getDailyLossState(): {
    used: number;
    limit: number;
    dayKey: string | null;
    dayStartEquity: number;
  } {
    return {
      used: this.dailyLossTracker.dailyLoss(),
      limit: this.dailyLossTracker.limitAmount(),
      dayKey: this.dailyLossTracker.getCurrentDayKey(),
      dayStartEquity: this.dailyLossTracker.getDayStartEquity(),
    };
  }

  /**
   * Reset bo dem lo ngay ve dau ngay moi (D-59: doi
   * risk_account_source -> reset bo dem ngay duoi von moi; hoac sang
   * ngay moi). Chi goi tu engine khi doi nguon / sang ngay.
   */
  resetDailyLossDay(equityAtDayStart: number, nowMs?: number): void {
    this.dailyLossTracker.resetForDay(nowMs ?? this.now(), equityAtDayStart);
    this.pushSnapshot();
  }

  /**
   * Doi equity tai khoan Paper (mo phong). Equity dau ngay cho daily loss
   * KHONG doi trong ngay (R3 §3.4); chi dung cho tinh lot cua lenh moi va
   * lam equity dau ngay moi khi sang ngay.
   */
  setPaperAccount(equity: number, balance?: number): { ok: boolean; reason?: string } {
    if (!Number.isFinite(equity) || equity <= 0) {
      return { ok: false, reason: "Equity tài khoản Paper phải > 0" };
    }
    this.paperAccount = {
      equity,
      balance: balance !== undefined && Number.isFinite(balance) && balance >= 0 ? balance : equity,
    };
    this.paperEquityStore.save(this.paperAccount);
    this.logRisk("PAPER_ACCOUNT_CHANGE", { ...this.paperAccount });
    this.pushSnapshot();
    return { ok: true };
  }

  /** Stats journal theo mode (UI dung truc tiep tu snapshot; ham nay cho test). */
  getJournalStats(mode: TradingMode): JournalStats {
    return computeJournalStats(filterTrades(this.store.listJournalTrades(), mode));
  }
}
