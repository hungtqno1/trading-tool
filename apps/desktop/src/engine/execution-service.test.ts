/**
 * Test ExecutionService — GD8 S2.
 *
 * Chay trong Node (vitest). Dung MemoryExecutionLog + MemoryKillSwitchStore,
 * gia/ATR/reliable/market stub. Khong import React/Tauri.
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_RISK_POLICY_LIVE,
  DEFAULT_RISK_POLICY_PAPER,
  MemoryKillSwitchStore,
  type SymbolSpec,
  type TradingMode,
} from "@goldpulse/risk";
import {
  MemoryExecutionLog,
  type ExecutionStore,
  type IOrderTransport,
  type OrderResult,
  type TransportOrder,
} from "@goldpulse/execution";
import {
  ADMIN_SESSION,
  NO_LICENSE,
  USER_SESSION,
  type LicenseState,
  type Session,
} from "@goldpulse/licensing";
import { FxMacroNewsPause, parseTimeframeMinutes } from "./execution-service.js";
import {
  ExecutionService,
  splitPolicyIncrease,
  type ExecutionServiceDeps,
  type LiveOrderContext,
  type NewsPauseProvider,
  type PaperAccount,
  type PaperEquityStore,
} from "./execution-service.js";
import type { AlertRule } from "@goldpulse/alerts";
import type { AlertBusPayload } from "@goldpulse/core";
import { MarketContext, type EconomicEvent, type ICalendarSource } from "@goldpulse/market-context";

/** 2026-11-30 21:00:00 +07 (thu 2). */
const NOW = Date.parse("2026-11-30T21:00:00+07:00");

const PRO_LICENSE: LicenseState = {
  plan: "pro-execution",
  expiresAtMs: NOW + 365 * 24 * 3600 * 1000,
  status: "active",
  // LIC-HARD lat 1 (ADR-0058): license "local" co plan != free da khai tu
  // (LIC-02) — fixture Pro hop le phai la license da ky (source "signed").
  // normalizeLicense khong verify chu ky (chi activateSignedLicense moi
  // verify) nen token o day chi la gia tri gia lap.
  source: "signed",
  keyId: "lic-2026-01",
  machineHash: "408f60cd205b03a0ce0fde5965f1c1661e17623618561b59d71c24621449f4f8",
  token: "test-signed-license-token",
  lastVerifiedAtMs: null,
  lastSeenMs: NOW,
};

function xauRule(overrides: Partial<AlertRule> = {}): AlertRule {
  return {
    id: "rule-1",
    name: "RSI quá bán M9",
    enabled: true,
    symbol: "XAUUSD",
    timeframe: "M9",
    side: "BUY",
    leadTimeSec: 60,
    stabilitySec: 3,
    logic: "AND",
    conditions: [],
    channels: ["popup"],
    cooldownBars: 1,
    ...overrides,
  };
}

function confirmPayload(overrides: Partial<AlertBusPayload> = {}): AlertBusPayload {
  return {
    ruleId: "rule-1",
    symbol: "XAUUSD",
    side: "BUY",
    stage: "CONFIRM",
    price: 3650,
    barTs: NOW - 60_000,
    ...overrides,
  };
}

class MemoryPaperEquityStore implements PaperEquityStore {
  private account: PaperAccount | null = null;
  load(): PaperAccount | null {
    return this.account === null ? null : { ...this.account };
  }
  save(account: PaperAccount): void {
    this.account = { ...account };
  }
}

interface Harness {
  service: ExecutionService;
  store: ExecutionStore;
  notifies: string[];
  killSwitchChanges: boolean[];
  flushRef: { count: number };
  nowRef: { now: number };
  atrRef: { atr: number | null };
  reliableRef: { reliable: boolean };
  marketRef: { open: boolean };
  /** S3 PR C: doi mode live/paper trong test (mac dinh PAPER). */
  modeRef: { mode: TradingMode };
  /** S3 PR C: context live hien tai (mac dinh null = chua co live). */
  liveCtxRef: { ctx: LiveOrderContext | null };
  licenseRef: { license: LicenseState };
  sessionRef: { session: Session };
}

function makeService(
  opts: {
    license?: LicenseState;
    session?: Session;
    newsPause?: NewsPauseProvider;
    atr?: number | null;
    store?: ExecutionStore;
    isDemoSymbol?: (symbol: string) => boolean;
    paperSlippage?: number;
    paperFeePerTrade?: number;
    getTradePlanByDecisionId?: (
      decisionId: string,
    ) => import("@goldpulse/execution").TradePlanLike | null;
    /** Transport live gia (S3) — tiem FakeTransport; khong co = hanh vi GD8. */
    liveTransport?: IOrderTransport;
    /** S3 PR C: mode ban dau (mac dinh PAPER). */
    mode?: TradingMode;
    /** S3 PR C: context live ban dau (mac dinh null). */
    liveCtx?: LiveOrderContext | null;
  } = {},
): Harness {
  const store = opts.store ?? new MemoryExecutionLog();
  const notifies: string[] = [];
  const killSwitchChanges: boolean[] = [];
  const nowRef = { now: NOW };
  const atrRef: { atr: number | null } = { atr: opts.atr === undefined ? 10 : opts.atr };
  const reliableRef = { reliable: true };
  const marketRef = { open: true };
  const modeRef: { mode: TradingMode } = { mode: opts.mode ?? "PAPER" };
  const liveCtxRef: { ctx: LiveOrderContext | null } = { ctx: opts.liveCtx ?? null };
  const licenseRef: { license: LicenseState } = { license: opts.license ?? PRO_LICENSE };
  const sessionRef: { session: Session } = { session: opts.session ?? USER_SESSION };
  let snapshots = 0;
  const flushRef = { count: 0 };
  const deps: ExecutionServiceDeps = {
    store,
    killSwitchStore: new MemoryKillSwitchStore(),
    paperEquityStore: new MemoryPaperEquityStore(),
    newsPause: opts.newsPause,
    getLicense: () => licenseRef.license,
    getSession: () => sessionRef.session,
    getLastPrice: (symbol) => (symbol === "XAUUSD" ? 3650 : symbol === "BTCUSDT" ? 97000 : null),
    getAtr14: () => atrRef.atr,
    isReliable: () => reliableRef.reliable,
    marketOpen: () => marketRef.open,
    isDemoSymbol: opts.isDemoSymbol,
    flush: async () => {
      flushRef.count++;
    },
    notify: (msg) => {
      notifies.push(msg);
    },
    onSnapshot: () => {
      snapshots++;
    },
    onKillSwitchChange: (on) => {
      killSwitchChanges.push(on);
    },
    nowMs: () => nowRef.now,
    paperSlippage: opts.paperSlippage,
    paperFeePerTrade: opts.paperFeePerTrade,
    getTradePlanByDecisionId: opts.getTradePlanByDecisionId,
    liveTransport: opts.liveTransport,
    getTradingMode: () => modeRef.mode,
    getLiveContext: () => liveCtxRef.ctx,
  };
  const service = new ExecutionService(deps);
  service.init(NOW);
  void snapshots;
  return {
    service,
    store,
    notifies,
    killSwitchChanges,
    flushRef,
    nowRef,
    atrRef,
    reliableRef,
    marketRef,
    modeRef,
    liveCtxRef,
    licenseRef,
    sessionRef,
  };
}

/** Dat 1 lenh Paper day du: alert -> confirm -> FILLED. Tra intent da fill. */
async function fillOne(h: Harness, price = 3650, eventId = "evt-1") {
  const out = await h.service.onAlertConfirm(confirmPayload({ price }), xauRule(), eventId, NOW);
  expect(out.kind).toBe("pending-confirm");
  if (out.kind !== "pending-confirm") throw new Error("expected pending-confirm");
  const confirmed = await h.service.confirmIntent(out.intentId, undefined, NOW + 1000);
  expect(confirmed.ok).toBe(true);
  if (!confirmed.ok) throw new Error(`confirm that bai: ${confirmed.reason}`);
  return confirmed.intent;
}

/** Spec broker gia cho test Live (XAUUSD.r). */
const LIVE_SPEC: SymbolSpec = {
  symbol: "XAUUSD",
  tickSize: 0.01,
  tickValue: 1,
  volumeMin: 0.01,
  volumeMax: 10,
  volumeStep: 0.01,
  digits: 2,
  stopsLevel: 30,
  contractSize: 100,
};

/**
 * S3 PR C: context live gia — EA noi, account demo da mo khoa, equity
 * 10000, don bay 100, da map XAUUSD -> XAUUSD.r, spec con han.
 * Dung cho ca test PR A (confirmIntent live can context tu PR C) lan
 * test PR C.
 */
function liveCtxFixture(overrides: Partial<LiveOrderContext> = {}): LiveOrderContext {
  return {
    accountLogin: 123456,
    accountId: "123456@MetaQuotes-Demo",
    server: "MetaQuotes-Demo",
    unlocked: true,
    eaConnected: true,
    equity: 10000,
    leverage: 100,
    getSpec: () => ({ ...LIVE_SPEC }),
    getBrokerSymbol: () => "XAUUSD.r",
    checkStopsLevel: () => null,
    ...overrides,
  };
}

describe("parseTimeframeMinutes", () => {
  it("M9 -> 9, H1 -> 60, H4 -> 240, D1 -> 1440; sai -> null", () => {
    expect(parseTimeframeMinutes("M9")).toBe(9);
    expect(parseTimeframeMinutes("H1")).toBe(60);
    expect(parseTimeframeMinutes("H4")).toBe(240);
    expect(parseTimeframeMinutes("D1")).toBe(1440);
    expect(parseTimeframeMinutes("xx")).toBeNull();
    expect(parseTimeframeMinutes("")).toBeNull();
  });
});

describe("onAlertConfirm — luong chinh", () => {
  it("alert CONFIRM -> AWAITING_CONFIRM, lot 0.03, risk 50 USD, SL 3635 / TP 3680", async () => {
    const h = makeService();
    const out = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-1", NOW);
    expect(out.kind).toBe("pending-confirm");
    if (out.kind !== "pending-confirm") return;
    const intent = h.store.getIntent(out.intentId);
    expect(intent?.state).toBe("AWAITING_CONFIRM");
    expect(intent?.lot).toBeCloseTo(0.03, 6);
    // riskAmount theo contract cua packages/risk (calcLot): = equity x riskPct
    // (ngan sach rui ro 50 USD — D-2: paper 0,5%), KHONG phai lot x riskPer1Lot
    // (45 USD sau khi lam tron lot xuong). Hop xac nhan hien 50 USD = 0,5% equity.
    expect(intent?.riskAmount).toBeCloseTo(50, 6);
    expect(intent?.stopLoss).toBe(3635);
    expect(intent?.takeProfit).toBe(3680);
    expect(intent?.isPaper).toBe(true);
    const snap = h.service.getSnapshot();
    expect(snap.pendingConfirm?.intent.id).toBe(out.intentId);
    expect(snap.pendingConfirm?.needsManualSl).toBe(false);
    expect(snap.pendingConfirm?.expiresAtMs).toBe(NOW + 30_000);
    expect(snap.pendingConfirm?.dailyLossLimit).toBeCloseTo(200, 6);
    // order_events: DRAFT -> PENDING_RISK -> AWAITING_CONFIRM.
    const events = h.store.listOrderEvents(out.intentId);
    expect(events.map((e) => e.toState)).toEqual(["DRAFT", "PENDING_RISK", "AWAITING_CONFIRM"]);
  });

  it("MT5-15P: hop xac nhan du 8 truong — ky quy uoc tinh 109,5 USD (lot 0.03 x 100 oz x 3650 / don bay mo phong 100)", async () => {
    const h = makeService();
    const out = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-1", NOW);
    expect(out.kind).toBe("pending-confirm");
    const view = h.service.getSnapshot().pendingConfirm;
    expect(view).not.toBeNull();
    if (view === null) throw new Error("expected pendingConfirm");
    // 8 truong MT5-15P: ma, huong, lot, gia vao, SL, TP, ky quy uoc tinh, rui ro.
    expect(view.intent.symbol).toBe("XAUUSD");
    expect(view.intent.side).toBe("BUY");
    expect(view.intent.lot).toBeCloseTo(0.03, 6);
    expect(view.intent.entryPrice).toBe(3650);
    expect(view.intent.stopLoss).toBe(3635);
    expect(view.intent.takeProfit).toBe(3680);
    expect(view.marginLeverage).toBe(100);
    expect(view.estimatedMargin).toBeCloseTo(109.5, 6);
    expect(view.intent.riskAmount).toBeCloseTo(50, 6);
  });

  it("stage PRE -> ignored, khong tao Intent", async () => {
    const h = makeService();
    const out = await h.service.onAlertConfirm(
      confirmPayload({ stage: "PRE" }),
      xauRule(),
      "evt-1",
      NOW,
    );
    expect(out.kind).toBe("ignored");
    expect(h.store.listIntents()).toHaveLength(0);
  });

  it("Free + user thuong -> REJECTED FEATURE_NOT_ALLOWED, co notify", async () => {
    const h = makeService({ license: NO_LICENSE, session: USER_SESSION });
    const out = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-1", NOW);
    expect(out.kind).toBe("rejected");
    if (out.kind !== "rejected") return;
    expect(out.code).toBe("FEATURE_NOT_ALLOWED");
    const intent = h.store.getIntent(out.intentId);
    expect(intent?.state).toBe("REJECTED");
    expect(intent?.rejectCode).toBe("FEATURE_NOT_ALLOWED");
    expect(h.notifies.join(" ")).toContain("Không đặt được lệnh Paper");
  });

  it("Admin + Free -> duoc bypass license (audit risk_events), isAdminTest = true", async () => {
    const h = makeService({ license: NO_LICENSE, session: ADMIN_SESSION });
    const out = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-1", NOW);
    expect(out.kind).toBe("pending-confirm");
    if (out.kind !== "pending-confirm") return;
    const intent = h.store.getIntent(out.intentId);
    expect(intent?.isAdminTest).toBe(true);
    const riskEvents = h.store.listRiskEvents(10);
    expect(riskEvents.some((e) => e.kind === "ADMIN_BYPASS")).toBe(true);
  });

  it("Admin KHONG bypass kill switch: kill switch bat -> REJECTED KILL_SWITCH_ON", async () => {
    const h = makeService({ license: NO_LICENSE, session: ADMIN_SESSION });
    h.service.enableKillSwitch("admin", "test", NOW);
    const out = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-1", NOW);
    expect(out.kind).toBe("rejected");
    if (out.kind !== "rejected") return;
    expect(out.code).toBe("KILL_SWITCH_ON");
  });

  it("ATR null -> needs-sl; confirm khong SL -> loi; confirm SL tay 3640 -> FILLED", async () => {
    const h = makeService({ atr: null });
    const out = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-1", NOW);
    expect(out.kind).toBe("needs-sl");
    if (out.kind !== "needs-sl") return;
    const intent = h.store.getIntent(out.intentId);
    expect(intent?.stopLoss).toBeNull();
    expect(h.service.getSnapshot().pendingConfirm?.needsManualSl).toBe(true);
    const noSl = await h.service.confirmIntent(out.intentId, undefined, NOW + 1000);
    expect(noSl.ok).toBe(false);
    const withSl = await h.service.confirmIntent(out.intentId, { stopLoss: 3640 }, NOW + 1000);
    expect(withSl.ok).toBe(true);
    if (!withSl.ok) return;
    expect(withSl.intent.state).toBe("FILLED");
    expect(withSl.intent.fillPrice).toBe(3650);
    expect(withSl.intent.lot).toBeCloseTo(0.05, 6);
    expect(withSl.intent.riskAmount).toBeCloseTo(50, 6);
    expect(h.store.listOpenPositions(true)).toHaveLength(1);
  });

  it("SL tay sai huong (BUY ma SL > entry) -> loi, intent VAN AWAITING_CONFIRM de sua lai", async () => {
    const h = makeService({ atr: null });
    const out = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-1", NOW);
    expect(out.kind).toBe("needs-sl");
    if (out.kind !== "needs-sl") return;
    const res = await h.service.confirmIntent(out.intentId, { stopLoss: 3660 }, NOW + 1000);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toContain("Stop Loss");
    // State machine khong co AWAITING_CONFIRM -> REJECTED: dialog van mo.
    expect(h.store.getIntent(out.intentId)?.state).toBe("AWAITING_CONFIRM");
    // Sua lai SL dung -> FILLED binh thuong.
    const fixed = await h.service.confirmIntent(out.intentId, { stopLoss: 3640 }, NOW + 2000);
    expect(fixed.ok).toBe(true);
  });

  it("het 30s -> EXPIRED, confirm sau do that bai", async () => {
    const h = makeService();
    const out = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-1", NOW);
    expect(out.kind).toBe("pending-confirm");
    if (out.kind !== "pending-confirm") return;
    h.service.expireStaleConfirms(NOW + 30_001);
    expect(h.store.getIntent(out.intentId)?.state).toBe("EXPIRED");
    const res = await h.service.confirmIntent(out.intentId, undefined, NOW + 31_000);
    expect(res.ok).toBe(false);
  });

  it("cancel -> CANCELLED_BY_USER, xoa pending view", async () => {
    const h = makeService();
    const out = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-1", NOW);
    expect(out.kind).toBe("pending-confirm");
    if (out.kind !== "pending-confirm") return;
    const res = h.service.cancelIntent(out.intentId, NOW + 1000);
    expect(res.ok).toBe(true);
    expect(h.store.getIntent(out.intentId)?.state).toBe("CANCELLED_BY_USER");
    expect(h.service.getSnapshot().pendingConfirm).toBeNull();
  });

  it("data khong reliable -> REJECTED DATA_NOT_RELIABLE", async () => {
    const h = makeService();
    h.reliableRef.reliable = false;
    const out = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-1", NOW);
    expect(out.kind).toBe("rejected");
    if (out.kind !== "rejected") return;
    expect(out.code).toBe("DATA_NOT_RELIABLE");
  });
});

describe("confirmIntent — khop Paper + vi the", () => {
  it("confirm -> FILLED @ gia tick 3650, mo vi the, flush DB", async () => {
    const h = makeService();
    const out = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-1", NOW);
    expect(out.kind).toBe("pending-confirm");
    if (out.kind !== "pending-confirm") return;
    const before = h.flushRef.count;
    const res = await h.service.confirmIntent(out.intentId, undefined, NOW + 1000);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.intent.state).toBe("FILLED");
    expect(res.intent.fillPrice).toBe(3650);
    expect(res.intent.brokerTicket?.startsWith("paper-")).toBe(true);
    expect(res.intent.retcode).toBe(10009);
    expect(h.flushRef.count).toBeGreaterThan(before);
    const positions = h.store.listOpenPositions(true);
    expect(positions).toHaveLength(1);
    expect(positions[0]?.ticket).toBe(res.intent.brokerTicket);
    expect(positions[0]?.volume).toBeCloseTo(0.03, 6);
    expect(h.service.getSnapshot().pendingConfirm).toBeNull();
  });

  it("khong co gia live -> PaperBroker REJECTED, intent REJECTED", async () => {
    const h = makeService();
    const out = await h.service.onAlertConfirm(
      confirmPayload({ symbol: "ETHUSDT" }),
      xauRule({ symbol: "ETHUSDT" }),
      "evt-1",
      NOW,
    );
    // ETHUSDT khong co trong bang gia stub -> getPaperSpec co, nhung getLastPrice null.
    expect(out.kind).toBe("pending-confirm");
    if (out.kind !== "pending-confirm") return;
    const res = await h.service.confirmIntent(out.intentId, undefined, NOW + 1000);
    expect(res.ok).toBe(false);
    expect(h.store.getIntent(out.intentId)?.state).toBe("REJECTED");
  });
});

describe("onTick — TP/SL tu dong chot + daily loss", () => {
  it("cham TP 3680 -> dong vi the, journal PnL +90 USD, pnlR 1.8, intent CLOSED", async () => {
    const h = makeService();
    const filled = await fillOne(h);
    const closed = h.service.onTick("XAUUSD", 3680, NOW + 2000);
    expect(closed).toHaveLength(1);
    expect(closed[0]?.pnl).toBeCloseTo(90, 6);
    // pnlR = 90 / riskAmount(50) = 1.8 (riskAmount = equity x riskPct — D-2: paper 0,5%).
    expect(closed[0]?.pnlR).toBeCloseTo(1.8, 6);
    expect(closed[0]?.isPaper).toBe(true);
    expect(h.store.getIntent(filled.id)?.state).toBe("CLOSED");
    expect(h.store.listOpenPositions(true)).toHaveLength(0);
    const stats = h.service.getJournalStats("PAPER");
    expect(stats.count).toBe(1);
    expect(stats.wins).toBe(1);
    expect(stats.winRate).toBe(1);
    expect(stats.totalPnl).toBeCloseTo(90, 6);
    // Dang lai 90 -> daily loss am (khong cham nguong).
    expect(h.service.getSnapshot().dailyLossPaper.used).toBeCloseTo(-90, 6);
  });

  it("cham SL 3635 -> dong vi the, PnL -45 USD, daily loss 45", async () => {
    const h = makeService();
    await fillOne(h);
    const closed = h.service.onTick("XAUUSD", 3635, NOW + 2000);
    expect(closed).toHaveLength(1);
    expect(closed[0]?.pnl).toBeCloseTo(-45, 6);
    expect(h.service.getSnapshot().dailyLossPaper.used).toBeCloseTo(45, 6);
    expect(h.service.getSnapshot().dailyLossPaper.limit).toBeCloseTo(200, 6);
  });

  it("tick chua cham TP/SL -> vi the van mo, floating cap nhat", async () => {
    const h = makeService();
    await fillOne(h);
    const closed = h.service.onTick("XAUUSD", 3655, NOW + 2000);
    expect(closed).toHaveLength(0);
    const pos = h.service.getSnapshot().positions[0];
    expect(pos?.profit).toBeCloseTo(15, 6); // (3655-3650)/0.01*1*0.03 = 15
  });

  it("daily loss vuot nguong -> alert moi bi REJECTED DAILY_LOSS_LIMIT", async () => {
    const h = makeService();
    // Ha nguong daily loss xuong 0.5% (50 USD). D-2: paper 0,5% -> lot
    // 0.03, 1 lenh thua SL chi lo 45 USD (< 50) nen can 2 lenh thua
    // (2 x 45 = 90 USD) moi vuot nguong.
    const policy = h.service.getPolicy("PAPER");
    const saved = h.service.savePolicy({ ...policy, dailyLossLimitPct: 0.005 }, "user", NOW);
    expect(saved.ok).toBe(true);
    await fillOne(h);
    await fillOne(h, 3650, "evt-1b");
    h.service.onTick("XAUUSD", 3635, NOW + 2000); // -90 USD (2 lenh)
    expect(h.service.getSnapshot().dailyLossPaper.used).toBeCloseTo(90, 6);
    const out = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-2", NOW + 3000);
    expect(out.kind).toBe("rejected");
    if (out.kind !== "rejected") return;
    expect(out.code).toBe("DAILY_LOSS_LIMIT");
  });
});

describe("V11-3b (D-37) — nhan DEMO cho lenh Paper tren ma demo", () => {
  it("ma demo -> hop xac nhan demo=true, journal trade note DEMO", async () => {
    const h = makeService({ isDemoSymbol: (s) => s === "XAUUSD" });
    const out = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-1", NOW);
    expect(out.kind).toBe("pending-confirm");
    if (out.kind !== "pending-confirm") throw new Error("expected pending-confirm");
    expect(h.service.getSnapshot().pendingConfirm?.demo).toBe(true);
    const confirmed = await h.service.confirmIntent(out.intentId, undefined, NOW + 1000);
    expect(confirmed.ok).toBe(true);
    const closed = h.service.onTick("XAUUSD", 3680, NOW + 2000);
    expect(closed).toHaveLength(1);
    expect(closed[0]?.note).toBe("DEMO");
    expect(h.store.listJournalTrades()[0]?.note).toBe("DEMO");
  });

  it("ma live -> demo=false, journal trade note null", async () => {
    const h = makeService({ isDemoSymbol: () => false });
    const out = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-1", NOW);
    expect(out.kind).toBe("pending-confirm");
    if (out.kind !== "pending-confirm") throw new Error("expected pending-confirm");
    expect(h.service.getSnapshot().pendingConfirm?.demo).toBe(false);
    const confirmed = await h.service.confirmIntent(out.intentId, undefined, NOW + 1000);
    expect(confirmed.ok).toBe(true);
    const closed = h.service.onTick("XAUUSD", 3680, NOW + 2000);
    expect(closed).toHaveLength(1);
    expect(closed[0]?.note).toBeNull();
    expect(h.store.listJournalTrades()[0]?.note).toBeNull();
  });
});

describe("news pause — hoan Intent, xet lai sau", () => {
  class FlakyNews implements NewsPauseProvider {
    calls = 0;
    constructor(private readonly deferUntil: number) {}
    async getPausedUntilMs(): Promise<number | null> {
      this.calls++;
      return this.calls === 1 ? this.deferUntil : null;
    }
  }

  it("tin high-impact -> deferred (giu PENDING_RISK); het pause -> pending-confirm", async () => {
    const news = new FlakyNews(NOW + 15 * 60_000);
    const h = makeService({ newsPause: news });
    const out = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-1", NOW);
    expect(out.kind).toBe("deferred");
    if (out.kind !== "deferred") return;
    expect(out.deferUntilMs).toBe(NOW + 15 * 60_000);
    expect(h.store.getIntent(out.intentId)?.state).toBe("PENDING_RISK");
    await h.service.retryDeferredIntent(out.intentId, NOW + 15 * 60_000);
    const intent = h.store.getIntent(out.intentId);
    expect(intent?.state).toBe("AWAITING_CONFIRM");
    expect(news.calls).toBe(2);
  });
});

describe("kill switch", () => {
  it("bat -> onKillSwitchChange(true), RiskGate REJECT; tat phai co checkbox", async () => {
    const h = makeService();
    h.service.enableKillSwitch("user", "test tay", NOW);
    expect(h.service.isKillSwitchOn()).toBe(true);
    expect(h.killSwitchChanges).toEqual([true]);
    expect(h.store.listRiskEvents(5).some((e) => e.kind === "KILL_SWITCH_ON")).toBe(true);
    const out = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-1", NOW);
    expect(out.kind).toBe("rejected");
    const noCheck = h.service.disableKillSwitch(false, "user", NOW + 1000);
    expect(noCheck.ok).toBe(false);
    expect(h.service.isKillSwitchOn()).toBe(true);
    const withCheck = h.service.disableKillSwitch(true, "user", NOW + 1000);
    expect(withCheck.ok).toBe(true);
    expect(h.service.isKillSwitchOn()).toBe(false);
    expect(h.killSwitchChanges).toEqual([true, false]);
  });

  it("kill switch bat KHONG dong vi the dang mo (chi chan lenh moi)", async () => {
    const h = makeService();
    await fillOne(h);
    h.service.enableKillSwitch("user", undefined, NOW + 2000);
    expect(h.store.listOpenPositions(true)).toHaveLength(1);
    expect(h.service.getSnapshot().positions).toHaveLength(1);
  });
});

describe("policy + tai khoan Paper", () => {
  it("savePolicy sai -> errors tieng Viet; dung -> ok + ghi POLICY_CHANGE", () => {
    const h = makeService();
    const policy = h.service.getPolicy("PAPER");
    const bad = h.service.savePolicy({ ...policy, riskPct: 0.5 }, "user", NOW);
    expect(bad.ok).toBe(false);
    expect(bad.errors.length).toBeGreaterThan(0);
    const good = h.service.savePolicy({ ...policy, riskPct: 0.02 }, "user", NOW);
    expect(good.ok).toBe(true);
    expect(h.service.getPolicy("PAPER").riskPct).toBe(0.02);
    expect(h.store.listRiskEvents(5).some((e) => e.kind === "POLICY_CHANGE")).toBe(true);
  });

  it("doi dailyLossLimitPct -> snapshot limit doi theo (tracker dung lai, giu realized)", async () => {
    const h = makeService();
    await fillOne(h);
    h.service.onTick("XAUUSD", 3635, NOW + 2000); // -45 (D-2: lot 0.03)
    const policy = h.service.getPolicy("PAPER");
    h.service.savePolicy({ ...policy, dailyLossLimitPct: 0.01 }, "user", NOW + 3000);
    const snap = h.service.getSnapshot();
    expect(snap.dailyLossPaper.limit).toBeCloseTo(100, 6);
    expect(snap.dailyLossPaper.used).toBeCloseTo(45, 6);
  });

  it("setPaperAccount: 5000 ok; 0 hoac am -> loi", () => {
    const h = makeService();
    expect(h.service.setPaperAccount(5000).ok).toBe(true);
    expect(h.service.getPaperAccount().equity).toBe(5000);
    expect(h.service.setPaperAccount(0).ok).toBe(false);
    expect(h.service.setPaperAccount(-100).ok).toBe(false);
    expect(h.service.getPaperAccount().equity).toBe(5000);
  });
});

describe("MT5-19 — noi gioi han chi co hieu luc tu ngay mai", () => {
  /** 2026-12-01 09:00:00 +07 (thu 3, ngay sau NOW). */
  const NEXT_DAY = Date.parse("2026-12-01T09:00:00+07:00");

  it("tang dailyLossLimitPct khi dang bi chan -> van REJECTED trong ngay; sang ngay moi moi co hieu luc", async () => {
    const h = makeService();
    const base = h.service.getPolicy("PAPER");
    // Siet gioi han xuong 0.5% (50 USD) — ap dung ngay. (D-2: lot 0.03
    // nen 1 lenh thua SL chi lo 45 USD — can 2 lenh (2 x 45 = 90) moi
    // vuot nguong 50 USD.)
    expect(h.service.savePolicy({ ...base, dailyLossLimitPct: 0.005 }, "user", NOW).ok).toBe(true);
    // Gay lo 90 USD: mo 2 lenh roi tick cham SL 3635 (dong ca 2).
    await fillOne(h);
    await fillOne(h, 3650, "evt-1b");
    h.service.onTick("XAUUSD", 3635, NOW + 2000);
    expect(h.service.getSnapshot().dailyLossPaper.used).toBeCloseTo(90, 6);
    expect(h.service.getSnapshot().dailyLossPaper.limit).toBeCloseTo(50, 6);
    // Dang bi chan vi cham gioi han lo ngay.
    const blocked = await h.service.onAlertConfirm(
      confirmPayload(),
      xauRule(),
      "evt-2",
      NOW + 3000,
    );
    expect(blocked.kind).toBe("rejected");
    if (blocked.kind !== "rejected") throw new Error("expected rejected");
    expect(blocked.code).toBe("DAILY_LOSS_LIMIT");
    // Tang gioi han 0.5% -> 5%: luu ok NHUNG hieu luc van 0.5% hom nay.
    const raised = h.service.savePolicy(
      { ...h.service.getPolicy("PAPER"), dailyLossLimitPct: 0.05 },
      "user",
      NOW + 4000,
    );
    expect(raised.ok).toBe(true);
    const policy = h.service.getPolicy("PAPER");
    expect(policy.dailyLossLimitPct).toBeCloseTo(0.005, 6);
    expect(policy.pendingIncrease?.dailyLossLimitPct).toBeCloseTo(0.05, 6);
    expect(policy.pendingIncrease?.effectiveDay).toBe("2026-12-01");
    expect(h.service.getSnapshot().dailyLossPaper.limit).toBeCloseTo(50, 6);
    // Van bi chan trong ngay.
    const stillBlocked = await h.service.onAlertConfirm(
      confirmPayload(),
      xauRule(),
      "evt-3",
      NOW + 5000,
    );
    expect(stillBlocked.kind).toBe("rejected");
    if (stillBlocked.kind !== "rejected") throw new Error("expected rejected");
    expect(stillBlocked.code).toBe("DAILY_LOSS_LIMIT");
    // Sang ngay moi 01/12: gioi han moi co hieu luc, lenh qua gate.
    const next = await h.service.onAlertConfirm(
      confirmPayload({ barTs: NEXT_DAY - 60_000 }),
      xauRule(),
      "evt-4",
      NEXT_DAY,
    );
    expect(next.kind).toBe("pending-confirm");
    const policy2 = h.service.getPolicy("PAPER");
    expect(policy2.dailyLossLimitPct).toBeCloseTo(0.05, 6);
    expect(policy2.pendingIncrease).toBeNull();
    expect(h.service.getSnapshot().dailyLossPaper.limit).toBeCloseTo(500, 6);
    expect(h.service.getSnapshot().dailyLossPaper.used).toBeCloseTo(0, 6);
  });

  it("tang maxOpenPositions -> van chan o muc cu trong ngay; sang ngay moi moi mo rong", async () => {
    const h = makeService();
    const base = h.service.getPolicy("PAPER");
    expect(h.service.savePolicy({ ...base, maxOpenPositions: 1 }, "user", NOW).ok).toBe(true);
    await fillOne(h); // 1 vi the mo
    const blocked = await h.service.onAlertConfirm(
      confirmPayload(),
      xauRule(),
      "evt-2",
      NOW + 3000,
    );
    expect(blocked.kind).toBe("rejected");
    if (blocked.kind !== "rejected") throw new Error("expected rejected");
    expect(blocked.code).toBe("MAX_POSITIONS");
    // Tang 1 -> 3: cho duyet den ngay mai.
    const raised = h.service.savePolicy(
      { ...h.service.getPolicy("PAPER"), maxOpenPositions: 3 },
      "user",
      NOW + 4000,
    );
    expect(raised.ok).toBe(true);
    expect(h.service.getPolicy("PAPER").maxOpenPositions).toBe(1);
    expect(h.service.getPolicy("PAPER").pendingIncrease?.maxOpenPositions).toBe(3);
    expect(h.service.getPolicy("PAPER").pendingIncrease?.effectiveDay).toBe("2026-12-01");
    const stillBlocked = await h.service.onAlertConfirm(
      confirmPayload(),
      xauRule(),
      "evt-3",
      NOW + 5000,
    );
    expect(stillBlocked.kind).toBe("rejected");
    if (stillBlocked.kind !== "rejected") throw new Error("expected rejected");
    expect(stillBlocked.code).toBe("MAX_POSITIONS");
    // Sang ngay moi: mo rong len 3, lenh qua gate (con 1 vi the mo tu hom qua).
    const next = await h.service.onAlertConfirm(
      confirmPayload({ barTs: NEXT_DAY - 60_000 }),
      xauRule(),
      "evt-4",
      NEXT_DAY,
    );
    expect(next.kind).toBe("pending-confirm");
    expect(h.service.getPolicy("PAPER").maxOpenPositions).toBe(3);
    expect(h.service.getPolicy("PAPER").pendingIncrease).toBeNull();
  });

  it("khoi dong lai giua ngay khong lam mat pending cung khong ap dung som", async () => {
    const store = new MemoryExecutionLog();
    const h1 = makeService({ store });
    const base = h1.service.getPolicy("PAPER");
    h1.service.savePolicy({ ...base, dailyLossLimitPct: 0.005 }, "user", NOW);
    await fillOne(h1);
    await fillOne(h1, 3650, "evt-1b");
    h1.service.onTick("XAUUSD", 3635, NOW + 2000); // -90 USD (2 lenh x 45)
    h1.service.savePolicy(
      { ...h1.service.getPolicy("PAPER"), dailyLossLimitPct: 0.05 },
      "user",
      NOW + 3000,
    );
    expect(h1.service.getPolicy("PAPER").pendingIncrease?.dailyLossLimitPct).toBeCloseTo(0.05, 6);
    // Service moi, cung store, van trong ngay 30/11: van bi chan, pending con nguyen.
    const h2 = makeService({ store });
    const blocked = await h2.service.onAlertConfirm(
      confirmPayload(),
      xauRule(),
      "evt-2",
      NOW + 4000,
    );
    expect(blocked.kind).toBe("rejected");
    if (blocked.kind !== "rejected") throw new Error("expected rejected");
    expect(blocked.code).toBe("DAILY_LOSS_LIMIT");
    expect(h2.service.getPolicy("PAPER").dailyLossLimitPct).toBeCloseTo(0.005, 6);
    expect(h2.service.getPolicy("PAPER").pendingIncrease?.dailyLossLimitPct).toBeCloseTo(0.05, 6);
    // Sang ngay moi tren service moi: ap dung.
    const next = await h2.service.onAlertConfirm(
      confirmPayload({ barTs: NEXT_DAY - 60_000 }),
      xauRule(),
      "evt-3",
      NEXT_DAY,
    );
    expect(next.kind).toBe("pending-confirm");
    expect(h2.service.getPolicy("PAPER").dailyLossLimitPct).toBeCloseTo(0.05, 6);
    expect(h2.service.getPolicy("PAPER").pendingIncrease).toBeNull();
  });

  it("splitPolicyIncrease: ma tran tang/giam/pending/maxLot null", () => {
    const before = DEFAULT_RISK_POLICY_PAPER; // 2%, 3 vi the, maxLot null
    // Tang pct 2% -> 5%: hieu luc giu 2%, pending 5% tu 01/12.
    const r1 = splitPolicyIncrease(before, { ...before, dailyLossLimitPct: 0.05 }, NOW);
    expect(r1.effective.dailyLossLimitPct).toBe(0.02);
    expect(r1.pendingIncrease).toEqual({ effectiveDay: "2026-12-01", dailyLossLimitPct: 0.05 });
    // Giam pct 2% -> 1%: ap dung ngay, khong pending.
    const r2 = splitPolicyIncrease(before, { ...before, dailyLossLimitPct: 0.01 }, NOW);
    expect(r2.effective.dailyLossLimitPct).toBe(0.01);
    expect(r2.pendingIncrease).toBeNull();
    // maxLot: null (khong cap) -> 0.5 la SIET, ap dung ngay.
    const r3 = splitPolicyIncrease(before, { ...before, maxLot: 0.5 }, NOW);
    expect(r3.effective.maxLot).toBe(0.5);
    expect(r3.pendingIncrease).toBeNull();
    // maxLot: 0.5 -> null la NOI, cho duyet.
    const beforeLot = { ...before, maxLot: 0.5 };
    const r4 = splitPolicyIncrease(beforeLot, { ...beforeLot, maxLot: null }, NOW);
    expect(r4.effective.maxLot).toBe(0.5);
    expect(r4.pendingIncrease).toEqual({ effectiveDay: "2026-12-01", maxLot: null });
    // Pending cu duoc giu khi truong khong doi; bi huy khi siet.
    const beforePending = {
      ...before,
      pendingIncrease: { effectiveDay: "2026-12-01", dailyLossLimitPct: 0.05 },
    };
    const r5 = splitPolicyIncrease(beforePending, { ...beforePending, riskPct: 0.02 }, NOW);
    expect(r5.pendingIncrease).toEqual({ effectiveDay: "2026-12-01", dailyLossLimitPct: 0.05 });
    const r6 = splitPolicyIncrease(
      beforePending,
      { ...beforePending, dailyLossLimitPct: 0.01 },
      NOW,
    );
    expect(r6.effective.dailyLossLimitPct).toBe(0.01);
    expect(r6.pendingIncrease).toBeNull();
    // Ngay hieu luc lay max (khong ap dung som hon ngay mai cua lan luu moi).
    const beforeLate = {
      ...before,
      pendingIncrease: { effectiveDay: "2026-12-03", dailyLossLimitPct: 0.05 },
    };
    const r7 = splitPolicyIncrease(beforeLate, { ...beforeLate, maxOpenPositions: 5 }, NOW);
    expect(r7.pendingIncrease?.effectiveDay).toBe("2026-12-03");
    expect(r7.pendingIncrease?.maxOpenPositions).toBe(5);
    expect(r7.pendingIncrease?.dailyLossLimitPct).toBe(0.05);
    expect(r7.effective.maxOpenPositions).toBe(3);
  });
});

describe("init — khoi phuc sau restart", () => {
  it("khoi phuc vi the mo + het han confirm cu", async () => {
    const store = new MemoryExecutionLog();
    const h1 = makeService({ store });
    await fillOne(h1);
    // Them 1 confirm dang cho (se het han khi restart).
    const out = await h1.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-2", NOW + 5000);
    expect(out.kind).toBe("pending-confirm");
    // "Restart": service moi tren cung store.
    const h2 = makeService({ store });
    expect(h2.service.getSnapshot().positions).toHaveLength(1);
    if (out.kind === "pending-confirm") {
      expect(h2.store.getIntent(out.intentId)?.state).toBe("EXPIRED");
    }
    // Vi the khoi phuc van chot TP/SL duoc.
    const closed = h2.service.onTick("XAUUSD", 3680, NOW + 6000);
    expect(closed).toHaveLength(1);
    expect(closed[0]?.pnl).toBeCloseTo(90, 6);
  });
});

describe("rate limit — 5 lenh/phut", () => {
  it("5 lenh fill trong 1 phut -> alert thu 6 bi REJECTED RATE_LIMIT", async () => {
    // MT5-19: tang maxOpenPositions qua savePolicy chi co hieu luc tu ngay
    // mai, nen test nay seed truc tiep policy 10 vi the vao store truoc khi
    // tao service (fixture), khong di qua savePolicy.
    const store = new MemoryExecutionLog();
    store.saveRiskPolicy({ ...DEFAULT_RISK_POLICY_PAPER, maxOpenPositions: 10 });
    const h = makeService({ store });
    for (let i = 0; i < 5; i++) {
      const out = await h.service.onAlertConfirm(
        confirmPayload({ price: 3650 }),
        xauRule(),
        `evt-${i}`,
        NOW,
      );
      expect(out.kind).toBe("pending-confirm");
      if (out.kind !== "pending-confirm") return;
      const res = await h.service.confirmIntent(out.intentId, undefined, NOW + 1000);
      expect(res.ok).toBe(true);
    }
    const sixth = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-6", NOW + 2000);
    expect(sixth.kind).toBe("rejected");
    if (sixth.kind !== "rejected") return;
    expect(sixth.code).toBe("RATE_LIMIT");
  });
});

describe("FxMacroNewsPause", () => {
  function eventAt(scheduledAt: number): EconomicEvent {
    return {
      id: "evt-cpi",
      title: "CPI m/m",
      country: "US",
      currency: "USD",
      indicator: "cpi",
      scheduledAt,
      impact: "high",
      symbols: ["XAUUSD"],
    };
  }

  it("tin trong cua so +-15 phut -> pause toi scheduledAt + 15 phut; ngoai cua so -> null", async () => {
    const source: ICalendarSource = {
      id: "stub-cpi",
      fetchEvents: async () => [eventAt(NOW + 10 * 60_000), eventAt(NOW + 2 * 3600_000)],
    };
    const pause = new FxMacroNewsPause(new MarketContext({ calendarSources: [source] }));
    expect(await pause.getPausedUntilMs("XAUUSD", NOW, 15)).toBe(NOW + 25 * 60_000);
    // Cache: lan 2 dung ket qua cu (khong goi lai source).
    expect(await pause.getPausedUntilMs("XAUUSD", NOW + 60_000, 15)).toBe(NOW + 25 * 60_000);
  });

  it("source loi -> null (fail-open, khong chan lenh)", async () => {
    const source: ICalendarSource = {
      id: "stub-fail",
      fetchEvents: async () => {
        throw new Error("mang loi");
      },
    };
    const pause = new FxMacroNewsPause(new MarketContext({ calendarSources: [source] }));
    expect(await pause.getPausedUntilMs("XAUUSD", NOW, 15)).toBeNull();
  });

  it("pauseMin = 0 -> null ngay, khong hoi lich", async () => {
    let calls = 0;
    const source: ICalendarSource = {
      id: "stub-empty",
      fetchEvents: async () => {
        calls++;
        return [];
      },
    };
    const pause = new FxMacroNewsPause(new MarketContext({ calendarSources: [source] }));
    expect(await pause.getPausedUntilMs("XAUUSD", NOW, 0)).toBeNull();
    expect(calls).toBe(0);
  });
});

describe("V11-5 §8 — TC-20 paper broker + cost model + fee at close + net-of-cost", () => {
  it("TC-20: slippage 0,10 + fee 5 USD -> journal fees = 5,6, pnl = gross - fees, costs phan tach", async () => {
    const h = makeService({ paperSlippage: 0.1, paperFeePerTrade: 5 });
    const filled = await fillOne(h);
    expect(filled.fillPrice).toBeCloseTo(3650.1, 9); // PaperBroker: gia tick + slippage.
    expect(filled.lot).toBeCloseTo(0.03, 6);
    // Tick len 3680 -> cham TP 3680 -> dong lenh.
    const closed = h.service.onTick("XAUUSD", 3680, NOW + 2000);
    expect(closed).toHaveLength(1);
    const jt = closed[0] as NonNullable<(typeof closed)[number]>;
    // Gia thoat net = 3680 - 0,10 = 3679,90; gross = (3679,90-3650,10)/0,01*0,03 = 89,40.
    expect(jt.exitPrice).toBeCloseTo(3679.9, 9);
    expect(jt.pnl).toBeCloseTo(84.4, 9); // 89,40 - fee 5.
    // fees = slippage tron vong 2*0,10*(1/0,01)*0,03 = 0,60 + fee 5 = 5,60.
    expect(jt.fees).toBeCloseTo(5.6, 9);
    expect(jt.costs?.spread).toBe(0);
    expect(jt.costs?.slippage).toBeCloseTo(0.6, 9);
    expect(jt.costs?.fee).toBe(5);
    expect(jt.pnlR).toBeCloseTo(84.4 / 50, 9);
    // Lenh canh bao (khong co decisionId/plan) -> followedPlan null.
    expect(jt.decisionId).toBeNull();
    expect(jt.followedPlan).toBeNull();
    // Journal da luu xuong store voi du truong moi.
    const saved = h.store.listJournalTrades();
    expect(saved).toHaveLength(1);
    expect(saved[0]?.fees).toBeCloseTo(5.6, 9);
    expect(saved[0]?.costs?.spread).toBe(0);
    expect(saved[0]?.costs?.slippage).toBeCloseTo(0.6, 9);
    expect(saved[0]?.costs?.fee).toBe(5);
  });

  it("TC-20 (mac dinh): khong set slippage/fee -> giu hanh vi cu (fees 0, pnl gop)", async () => {
    const h = makeService();
    await fillOne(h);
    const closed = h.service.onTick("XAUUSD", 3680, NOW + 2000);
    expect(closed).toHaveLength(1);
    const jt = closed[0] as NonNullable<(typeof closed)[number]>;
    expect(jt.exitPrice).toBe(3680);
    expect(jt.pnl).toBeCloseTo(90, 9); // (3680-3650)/0,01*0,03.
    expect(jt.fees).toBe(0);
    expect(jt.costs).toEqual({ spread: 0, slippage: 0, fee: 0 });
  });

  it("§8.3: intent co decisionId + plan tra ve tu store -> dong lenh co followedPlan=true", async () => {
    const plan = { entry: 3650, sl: 3635, tp1: 3680, size: 0.03 };
    const h = makeService({
      paperSlippage: 0.1,
      paperFeePerTrade: 5,
      getTradePlanByDecisionId: (id) => (id === "dec-XAUUSD-1000-BUY" ? plan : null),
    });
    // Tao intent qua alert flow, gan decisionId vao intent dang cho xac
    // nhan (mo phong producer o Decision Panel — buoc 9), roi confirm.
    const out = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-1", NOW);
    expect(out.kind).toBe("pending-confirm");
    if (out.kind !== "pending-confirm") throw new Error("expected pending-confirm");
    const pending = h.store.getIntent(out.intentId);
    expect(pending).not.toBeNull();
    if (pending === null) throw new Error("expected pending intent");
    h.store.saveIntent({ ...pending, decisionId: "dec-XAUUSD-1000-BUY" });
    const confirmed = await h.service.confirmIntent(out.intentId, undefined, NOW + 1000);
    expect(confirmed.ok).toBe(true);
    const closed = h.service.onTick("XAUUSD", 3680, NOW + 2000);
    expect(closed).toHaveLength(1);
    const jt = closed[0] as NonNullable<(typeof closed)[number]>;
    expect(jt.decisionId).toBe("dec-XAUUSD-1000-BUY");
    // Fill 3650,10 lech 0,0027% so voi plan entry 3650; SL/TP/size khop plan.
    expect(jt.followedPlan).toBe(true);
    expect(jt.note).toBeNull();
    expect(jt.fees).toBeCloseTo(5.6, 9);
  });
});

describe("S3 — confirmIntent live (PR A, ADR-0052 §4.3)", () => {
  /** Transport gia: tra ket qua cau hinh san, dem so lan send. */
  class FakeTransport implements IOrderTransport {
    sends = 0;
    lastOrder: TransportOrder | null = null;
    constructor(private readonly result: OrderResult | Error) {}
    async send(order: TransportOrder): Promise<OrderResult> {
      this.sends++;
      this.lastOrder = order;
      if (this.result instanceof Error) throw this.result;
      return { ...this.result };
    }
  }

  /** Chen truc tiep 1 intent LIVE dang AWAITING_CONFIRM (production PR A
   * chua tao duoc intent LIVE — createIntent van ep PAPER; buoc 6 moi mo). */
  function insertLiveIntent(
    h: Harness,
    id = "gp-live-1",
    overrides: Partial<import("@goldpulse/execution").ExecutionIntent> = {},
  ): string {
    h.store.saveIntent({
      id,
      ruleId: "rule-1",
      alertEventId: null,
      symbol: "XAUUSD",
      side: "BUY",
      mode: "LIVE",
      state: "AWAITING_CONFIRM",
      entryPrice: 3650,
      stopLoss: 3645,
      takeProfit: 3660,
      lot: 0.2,
      riskAmount: 100,
      riskPct: 0.01,
      retcode: null,
      brokerTicket: null,
      fillPrice: null,
      rejectCode: null,
      rejectReason: null,
      decisionId: null,
      isPaper: false,
      isAdminTest: false,
      createdAt: NOW,
      updatedAt: NOW,
      ...overrides,
    });
    return id;
  }

  function filledResult(overrides: Partial<OrderResult> = {}): OrderResult {
    return {
      status: "FILLED",
      ticket: "777001",
      fillPrice: 3650.2,
      volume: 0.2,
      retcode: 10009,
      retcodeText: "TRADE_RETCODE_DONE",
      reason: null,
      ...overrides,
    };
  }

  it("PARTIALLY_FILLED -> intent PARTIALLY_FILLED, vi the mo voi volume DA KHOP, journal ghi note", async () => {
    const live = new FakeTransport({
      status: "PARTIALLY_FILLED",
      ticket: "777001",
      fillPrice: 3650.2,
      volume: 0.1,
      retcode: 10010,
      retcodeText: "TRADE_RETCODE_DONE_PARTIAL",
      reason: null,
    });
    const h = makeService({ liveTransport: live, liveCtx: liveCtxFixture() });
    const id = insertLiveIntent(h);
    const res = await h.service.confirmIntent(id, undefined, NOW + 1000);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.intent.state).toBe("PARTIALLY_FILLED");
    expect(res.intent.brokerTicket).toBe("777001");
    expect(res.intent.fillPrice).toBe(3650.2);
    expect(res.intent.retcode).toBe(10010);
    // Intent giu lot yeu cau ban dau (0.2); vi the chi mo 0.1 da khop.
    expect(res.intent.lot).toBe(0.2);
    expect(live.sends).toBe(1);
    const positions = h.store.listOpenPositions(false);
    expect(positions).toHaveLength(1);
    expect(positions[0]?.volume).toBe(0.1);
    expect(positions[0]?.ticket).toBe("777001");
    // S3 PR C: onTick KHONG mo phong dong vi the LIVE (TP/SL that do
    // broker dong; dong bo buoc 7 doi soat) — gia cham TP van giu vi the
    // mo, khong ghi journal.
    const closed = h.service.onTick("XAUUSD", 3660, NOW + 2000);
    expect(closed).toHaveLength(0);
    expect(h.store.listOpenPositions(false)).toHaveLength(1);
    expect(h.store.getIntent(id)?.state).toBe("PARTIALLY_FILLED");
  });

  it("UNKNOWN (retcode 10011) -> intent UNKNOWN + log ORDER_UNKNOWN, khong gui lai", async () => {
    const live = new FakeTransport({
      status: "UNKNOWN",
      ticket: null,
      fillPrice: null,
      volume: 0,
      retcode: 10011,
      retcodeText: "TRADE_RETCODE_ERROR",
      reason: "Lỗi không xác định từ server giao dịch",
    });
    const h = makeService({ liveTransport: live, liveCtx: liveCtxFixture() });
    const id = insertLiveIntent(h);
    const res = await h.service.confirmIntent(id, undefined, NOW + 1000);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toContain("Không rõ trạng thái");
    expect(h.store.getIntent(id)?.state).toBe("UNKNOWN");
    expect(live.sends).toBe(1);
    const events = h.store.listRiskEvents();
    expect(events.some((e) => e.kind === "ORDER_UNKNOWN")).toBe(true);
    expect(h.notifies.join(" ")).toContain("KHÔNG RÕ trạng thái");
  });

  it("FILLED live giu retcode that tu transport (10008 PLACED), khong ep ve 10009", async () => {
    const live = new FakeTransport(
      filledResult({ retcode: 10008, retcodeText: "TRADE_RETCODE_PLACED" }),
    );
    const h = makeService({ liveTransport: live, liveCtx: liveCtxFixture() });
    const id = insertLiveIntent(h);
    const res = await h.service.confirmIntent(id, undefined, NOW + 1000);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.intent.state).toBe("FILLED");
    expect(res.intent.retcode).toBe(10008);
    expect(live.sends).toBe(1);
  });

  it("REJECTED live (10019) -> rejectCode = ten ma + rejectReason = dien giai vi", async () => {
    const live = new FakeTransport({
      status: "REJECTED",
      ticket: null,
      fillPrice: null,
      volume: 0,
      retcode: 10019,
      retcodeText: "TRADE_RETCODE_NO_MONEY",
      reason: "Không đủ tiền để thực hiện giao dịch",
    });
    const h = makeService({ liveTransport: live, liveCtx: liveCtxFixture() });
    const id = insertLiveIntent(h);
    const res = await h.service.confirmIntent(id, undefined, NOW + 1000);
    expect(res.ok).toBe(false);
    const intent = h.store.getIntent(id);
    expect(intent?.state).toBe("REJECTED");
    expect(intent?.rejectCode).toBe("NO_MONEY");
    expect(intent?.rejectReason).toBe("Không đủ tiền để thực hiện giao dịch");
    expect(live.sends).toBe(1);
  });

  it("transport throw (EA_NOT_CONNECTED) -> UNKNOWN, khong gui lai (GD8)", async () => {
    const live = new FakeTransport(new Error("EA_NOT_CONNECTED"));
    const h = makeService({ liveTransport: live, liveCtx: liveCtxFixture() });
    const id = insertLiveIntent(h);
    const res = await h.service.confirmIntent(id, undefined, NOW + 1000);
    expect(res.ok).toBe(false);
    expect(h.store.getIntent(id)?.state).toBe("UNKNOWN");
    expect(live.sends).toBe(1);
    expect(h.store.listRiskEvents().some((e) => e.kind === "ORDER_UNKNOWN")).toBe(true);
  });

  it("MT5-09 (S): confirm Paper KHONG BAO GIO goi liveTransport", async () => {
    const live = new FakeTransport(filledResult());
    const h = makeService({ liveTransport: live, liveCtx: liveCtxFixture() });
    const filled = await fillOne(h);
    expect(filled.state).toBe("FILLED");
    expect(filled.retcode).toBe(10009);
    expect(live.sends).toBe(0);
  });

  it("MT5-28 (N): 2 confirm dong thoi (SL tay) cung intent -> chi 1 send", async () => {
    const live = new FakeTransport(filledResult());
    const h = makeService({ liveTransport: live, liveCtx: liveCtxFixture() });
    const id = insertLiveIntent(h);
    const [a, b] = await Promise.all([
      h.service.confirmIntent(id, { stopLoss: 3645 }, NOW + 1000),
      h.service.confirmIntent(id, { stopLoss: 3645 }, NOW + 1000),
    ]);
    expect(live.sends).toBe(1);
    const oks = [a, b].filter(
      (r): r is { ok: true; intent: import("@goldpulse/execution").ExecutionIntent } => r.ok,
    );
    const fails = [a, b].filter((r): r is { ok: false; reason: string } => !r.ok);
    expect(oks).toHaveLength(1);
    expect(fails).toHaveLength(1);
    expect(fails[0]?.reason).toBe("Lệnh đang gửi, không gửi lại");
    expect(h.store.getIntent(id)?.state).toBe("FILLED");
  });

  it("MT5-28: confirm lan 2 SAU khi gui xong (intent da FILLED) -> tu choi vi het cho xac nhan", async () => {
    const live = new FakeTransport(filledResult());
    const h = makeService({ liveTransport: live, liveCtx: liveCtxFixture() });
    const id = insertLiveIntent(h);
    const first = await h.service.confirmIntent(id, undefined, NOW + 1000);
    expect(first.ok).toBe(true);
    const second = await h.service.confirmIntent(id, undefined, NOW + 2000);
    expect(second.ok).toBe(false);
    expect(live.sends).toBe(1);
  });
});

describe("S3 PR C — mode Live + live context + REQUOTE retry + L-02 (ADR-0052 §4/§5)", () => {
  /** Transport gia: tra ket qua theo hang doi, dem send, ghi order cuoi. */
  class FakeTransport implements IOrderTransport {
    sends = 0;
    lastOrder: TransportOrder | null = null;
    constructor(private readonly results: (OrderResult | Error)[]) {}
    async send(order: TransportOrder): Promise<OrderResult> {
      this.sends++;
      this.lastOrder = order;
      const r = this.results[Math.min(this.sends - 1, this.results.length - 1)];
      if (r === undefined) throw new Error("FakeTransport: het ket qua");
      if (r instanceof Error) throw r;
      return { ...r };
    }
  }

  function filledResult(overrides: Partial<OrderResult> = {}): OrderResult {
    return {
      status: "FILLED",
      ticket: "777001",
      fillPrice: 3650.2,
      volume: 0.2,
      retcode: 10009,
      retcodeText: "TRADE_RETCODE_DONE",
      reason: null,
      ...overrides,
    };
  }

  /** Chen truc tiep 1 intent LIVE dang AWAITING_CONFIRM (nhu test PR A). */
  function insertLiveIntent(
    h: Harness,
    id = "gp-live-1",
    overrides: Partial<import("@goldpulse/execution").ExecutionIntent> = {},
  ): string {
    h.store.saveIntent({
      id,
      ruleId: "rule-1",
      alertEventId: null,
      symbol: "XAUUSD",
      side: "BUY",
      mode: "LIVE",
      state: "AWAITING_CONFIRM",
      entryPrice: 3650,
      stopLoss: 3645,
      takeProfit: 3680,
      lot: 0.2,
      riskAmount: 100,
      riskPct: 0.01,
      retcode: null,
      brokerTicket: null,
      fillPrice: null,
      rejectCode: null,
      rejectReason: null,
      decisionId: null,
      isPaper: false,
      isAdminTest: false,
      createdAt: NOW,
      updatedAt: NOW,
      ...overrides,
    });
    return id;
  }

  it("Live end-to-end: alert tao intent LIVE -> confirm FILLED qua liveTransport, symbol broker", async () => {
    const live = new FakeTransport([filledResult()]);
    const h = makeService({
      mode: "LIVE",
      liveCtx: liveCtxFixture(),
      liveTransport: live,
    });
    const out = await h.service.onAlertConfirm(
      confirmPayload({ price: 3650 }),
      xauRule(),
      "evt-live-1",
      NOW,
    );
    expect(out.kind).toBe("pending-confirm");
    if (out.kind !== "pending-confirm") return;
    const intent = h.store.getIntent(out.intentId);
    expect(intent?.mode).toBe("LIVE");
    expect(intent?.isPaper).toBe(false);
    expect(h.service.getSnapshot().pendingConfirm?.accountLabel).toContain("Live — MT5 123456");
    const res = await h.service.confirmIntent(out.intentId, undefined, NOW + 1000);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.intent.state).toBe("FILLED");
    expect(res.intent.brokerTicket).toBe("777001");
    expect(res.intent.retcode).toBe(10009);
    expect(live.sends).toBe(1);
    expect(live.lastOrder?.symbol).toBe("XAUUSD.r");
    expect(h.store.listOpenPositions(false)).toHaveLength(1);
    const snap = h.service.getSnapshot();
    expect(snap.mode).toBe("LIVE");
    expect(snap.liveAccount).toEqual({ login: 123456, server: "MetaQuotes-Demo" });
  });

  it("Chua mo khoa -> RiskGate LIVE_NOT_UNLOCKED", async () => {
    const h = makeService({
      mode: "LIVE",
      liveCtx: liveCtxFixture({ unlocked: false }),
      liveTransport: new FakeTransport([filledResult()]),
    });
    const out = await h.service.onAlertConfirm(
      confirmPayload({ price: 3650 }),
      xauRule(),
      "evt-live-2",
      NOW,
    );
    expect(out.kind).toBe("rejected");
    if (out.kind !== "rejected") return;
    expect(out.code).toBe("LIVE_NOT_UNLOCKED");
    expect(h.notifies.join(" ")).toContain("chưa được mở khóa");
  });

  it("Khong co live context -> LIVE_UNAVAILABLE (EA chua ket noi)", async () => {
    const h = makeService({
      mode: "LIVE",
      liveTransport: new FakeTransport([filledResult()]),
    });
    const out = await h.service.onAlertConfirm(
      confirmPayload({ price: 3650 }),
      xauRule(),
      "evt-live-3",
      NOW,
    );
    expect(out.kind).toBe("rejected");
    if (out.kind !== "rejected") return;
    expect(out.code).toBe("LIVE_UNAVAILABLE");
    expect(out.reason).toContain("EA chưa kết nối");
  });

  it("Chua map symbol -> LIVE_UNAVAILABLE, dung ly do", async () => {
    const h = makeService({
      mode: "LIVE",
      liveCtx: liveCtxFixture({ getBrokerSymbol: () => null }),
      liveTransport: new FakeTransport([filledResult()]),
    });
    const out = await h.service.onAlertConfirm(
      confirmPayload({ price: 3650 }),
      xauRule(),
      "evt-live-4",
      NOW,
    );
    expect(out.kind).toBe("rejected");
    if (out.kind !== "rejected") return;
    expect(out.code).toBe("LIVE_UNAVAILABLE");
    expect(out.reason).toContain("Chưa map symbol");
  });

  it("Spec het han (getSpec null) -> LIVE_UNAVAILABLE", async () => {
    const h = makeService({
      mode: "LIVE",
      liveCtx: liveCtxFixture({ getSpec: () => null }),
      liveTransport: new FakeTransport([filledResult()]),
    });
    const out = await h.service.onAlertConfirm(
      confirmPayload({ price: 3650 }),
      xauRule(),
      "evt-live-5",
      NOW,
    );
    expect(out.kind).toBe("rejected");
    if (out.kind !== "rejected") return;
    expect(out.code).toBe("LIVE_UNAVAILABLE");
    expect(out.reason).toContain("hết hạn");
  });

  it("Khong co equity live -> LIVE_UNAVAILABLE", async () => {
    const h = makeService({
      mode: "LIVE",
      liveCtx: liveCtxFixture({ equity: null }),
      liveTransport: new FakeTransport([filledResult()]),
    });
    const out = await h.service.onAlertConfirm(
      confirmPayload({ price: 3650 }),
      xauRule(),
      "evt-live-6",
      NOW,
    );
    expect(out.kind).toBe("rejected");
    if (out.kind !== "rejected") return;
    expect(out.code).toBe("LIVE_UNAVAILABLE");
    expect(out.reason).toContain("số dư");
  });

  it("MT5-17: gia lech >0,5% luc confirm -> intent het hieu luc, khong gui", async () => {
    const live = new FakeTransport([filledResult()]);
    const h = makeService({ liveTransport: live, liveCtx: liveCtxFixture() });
    // Gia thi truong 3650, entry 3600 -> lech 1,39% > 0,5%.
    const id = insertLiveIntent(h, "gp-live-mt517", {
      entryPrice: 3600,
      stopLoss: 3595,
      takeProfit: 3630,
    });
    const res = await h.service.confirmIntent(id, undefined, NOW + 1000);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toContain("Giá đã lệch");
    expect(h.store.getIntent(id)?.state).toBe("EXPIRED");
    expect(live.sends).toBe(0);
  });

  it("stopsLevel: SL qua gan -> gate reject STOPS_LEVEL", async () => {
    const h = makeService({
      mode: "LIVE",
      liveCtx: liveCtxFixture({
        checkStopsLevel: () => "Stop Loss cách giá vào chưa đủ 0,30 USD (stops level 30)",
      }),
      liveTransport: new FakeTransport([filledResult()]),
    });
    const out = await h.service.onAlertConfirm(
      confirmPayload({ price: 3650 }),
      xauRule(),
      "evt-live-8",
      NOW,
    );
    expect(out.kind).toBe("rejected");
    if (out.kind !== "rejected") return;
    expect(out.code).toBe("STOPS_LEVEL");
    expect(out.reason).toContain("stops level");
  });

  it("REQUOTE retry: reject 10004 -> intent moi voi gia moi + id moi; confirm retry -> FILLED", async () => {
    const requote: OrderResult = {
      status: "REJECTED",
      ticket: null,
      fillPrice: null,
      volume: 0,
      retcode: 10004,
      retcodeText: "TRADE_RETCODE_REQUOTE",
      reason: "Giá đã thay đổi, cần báo giá lại",
      bid: 3650.1,
      ask: 3650.3,
    };
    const live = new FakeTransport([requote, filledResult()]);
    const h = makeService({
      mode: "LIVE",
      liveCtx: liveCtxFixture(),
      liveTransport: live,
    });
    const out = await h.service.onAlertConfirm(
      confirmPayload({ price: 3650 }),
      xauRule(),
      "evt-live-9",
      NOW,
    );
    expect(out.kind).toBe("pending-confirm");
    if (out.kind !== "pending-confirm") return;
    const firstId = out.intentId;
    const res = await h.service.confirmIntent(firstId, undefined, NOW + 1000);
    expect(res.ok).toBe(false);
    expect(h.store.getIntent(firstId)?.state).toBe("REJECTED");
    expect(h.notifies.join(" ")).toContain("REQUOTE");
    // Cho gate chay xong (retry goi gateAndPresent bat dong bo).
    await new Promise((r) => setTimeout(r, 20));
    const pending = h.service.getSnapshot().pendingConfirm;
    expect(pending).not.toBeNull();
    expect(pending?.intent.id).not.toBe(firstId);
    expect(pending?.intent.entryPrice).toBe(3650.3);
    expect(pending?.intent.state).toBe("AWAITING_CONFIRM");
    const retry = await h.service.confirmIntent(pending?.intent.id ?? "", undefined, NOW + 2000);
    expect(retry.ok).toBe(true);
    if (!retry.ok) return;
    expect(retry.intent.state).toBe("FILLED");
    expect(live.sends).toBe(2);
  });

  it("REQUOTE lan 2 tren intent retry -> khong retry nua", async () => {
    const requote: OrderResult = {
      status: "REJECTED",
      ticket: null,
      fillPrice: null,
      volume: 0,
      retcode: 10004,
      retcodeText: "TRADE_RETCODE_REQUOTE",
      reason: "Giá đã thay đổi, cần báo giá lại",
      bid: 3650.1,
      ask: 3650.3,
    };
    const live = new FakeTransport([requote, requote]);
    const h = makeService({
      mode: "LIVE",
      liveCtx: liveCtxFixture(),
      liveTransport: live,
    });
    const out = await h.service.onAlertConfirm(
      confirmPayload({ price: 3650 }),
      xauRule(),
      "evt-live-10",
      NOW,
    );
    expect(out.kind).toBe("pending-confirm");
    if (out.kind !== "pending-confirm") return;
    await h.service.confirmIntent(out.intentId, undefined, NOW + 1000);
    await new Promise((r) => setTimeout(r, 20));
    const pending = h.service.getSnapshot().pendingConfirm;
    expect(pending).not.toBeNull();
    const retry = await h.service.confirmIntent(pending?.intent.id ?? "", undefined, NOW + 2000);
    expect(retry.ok).toBe(false);
    await new Promise((r) => setTimeout(r, 20));
    expect(h.service.getSnapshot().pendingConfirm).toBeNull();
    expect(live.sends).toBe(2);
  });

  it("O-a: REQUOTE retry gate throw -> khong unhandled rejection, khong mo dialog", async () => {
    const requote: OrderResult = {
      status: "REJECTED",
      ticket: null,
      fillPrice: null,
      volume: 0,
      retcode: 10004,
      retcodeText: "TRADE_RETCODE_REQUOTE",
      reason: "Giá đã thay đổi, cần báo giá lại",
      bid: 3650.1,
      ask: 3650.3,
    };
    const live = new FakeTransport([requote, filledResult()]);
    // getSpec goi 2 lan o luong goc (gate luc tao intent + resolve lai
    // luc confirm); lan 3 la gate cua intent retry — chi lan 3 throw.
    // Neu thieu .catch o void gateAndPresent, rejection khong xu ly se
    // lam fail suite (vitest bat unhandled rejection).
    let specCalls = 0;
    const h = makeService({
      mode: "LIVE",
      liveCtx: liveCtxFixture({
        getSpec: () => {
          specCalls += 1;
          if (specCalls >= 3) throw new Error("spec boom (retry gate)");
          return { ...LIVE_SPEC };
        },
      }),
      liveTransport: live,
    });
    const out = await h.service.onAlertConfirm(
      confirmPayload({ price: 3650 }),
      xauRule(),
      "evt-live-oa",
      NOW,
    );
    expect(out.kind).toBe("pending-confirm");
    if (out.kind !== "pending-confirm") return;
    const res = await h.service.confirmIntent(out.intentId, undefined, NOW + 1000);
    expect(res.ok).toBe(false);
    expect(h.store.getIntent(out.intentId)?.state).toBe("REJECTED");
    expect(specCalls).toBe(3);
    await new Promise((r) => setTimeout(r, 20));
    expect(h.service.getSnapshot().pendingConfirm).toBeNull();
    expect(live.sends).toBe(1);
  });

  it("L-02: buildRiskContext throw giua confirm -> lock duoc tra, confirm lan 2 khong bao 'dang gui'", async () => {
    const live = new FakeTransport([filledResult()]);
    const h = makeService({
      liveTransport: live,
      liveCtx: liveCtxFixture({
        getSpec: () => {
          throw new Error("spec boom");
        },
      }),
    });
    const id = insertLiveIntent(h, "gp-live-l02");
    await expect(h.service.confirmIntent(id, undefined, NOW + 1000)).rejects.toThrow("spec boom");
    await expect(h.service.confirmIntent(id, undefined, NOW + 2000)).rejects.toThrow("spec boom");
    expect(live.sends).toBe(0);
  });

  it("Q-02/MT5-23: savePolicy set userSavedAt cho LIVE; luu PAPER khong mo LIVE", async () => {
    const h = makeService();
    expect(h.store.getRiskPolicy("LIVE").userSavedAt).toBeUndefined();
    const saved = await h.service.savePolicy(
      { ...DEFAULT_RISK_POLICY_LIVE, riskPct: 0.02 },
      "user",
      NOW,
    );
    expect(saved.errors).toHaveLength(0);
    expect(h.store.getRiskPolicy("LIVE").userSavedAt).toBe(NOW);
    expect(h.store.getRiskPolicy("PAPER").userSavedAt).toBeUndefined();
  });

  it("onTick: khong dong vi the Live, van dong vi the Paper", async () => {
    const live = new FakeTransport([filledResult()]);
    const h = makeService({ liveTransport: live, liveCtx: liveCtxFixture() });
    await fillOne(h);
    h.modeRef.mode = "LIVE";
    const id = insertLiveIntent(h, "gp-live-tick");
    const res = await h.service.confirmIntent(id, undefined, NOW + 1000);
    expect(res.ok).toBe(true);
    expect(h.store.listOpenPositions(true)).toHaveLength(1);
    expect(h.store.listOpenPositions(false)).toHaveLength(1);
    const closed = h.service.onTick("XAUUSD", 3680, NOW + 2000);
    expect(closed).toHaveLength(1);
    expect(closed[0]?.isPaper).toBe(true);
    expect(h.store.listOpenPositions(true)).toHaveLength(0);
    expect(h.store.listOpenPositions(false)).toHaveLength(1);
  });
});
