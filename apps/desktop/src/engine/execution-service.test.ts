/**
 * Test ExecutionService — GD8 S2.
 *
 * Chay trong Node (vitest). Dung MemoryExecutionLog + MemoryKillSwitchStore,
 * gia/ATR/reliable/market stub. Khong import React/Tauri.
 */
import { describe, expect, it } from "vitest";
import { MemoryKillSwitchStore } from "@goldpulse/risk";
import { MemoryExecutionLog, type ExecutionStore } from "@goldpulse/execution";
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
  type ExecutionServiceDeps,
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
  plan: "pro",
  expiresAtMs: NOW + 365 * 24 * 3600 * 1000,
  status: "active",
  source: "local",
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
  } = {},
): Harness {
  const store = opts.store ?? new MemoryExecutionLog();
  const notifies: string[] = [];
  const killSwitchChanges: boolean[] = [];
  const nowRef = { now: NOW };
  const atrRef: { atr: number | null } = { atr: opts.atr === undefined ? 10 : opts.atr };
  const reliableRef = { reliable: true };
  const marketRef = { open: true };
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
    licenseRef,
    sessionRef,
  };
}

/** Dat 1 lenh Paper day du: alert -> confirm -> FILLED. Tra intent da fill. */
async function fillOne(h: Harness, price = 3650) {
  const out = await h.service.onAlertConfirm(confirmPayload({ price }), xauRule(), "evt-1", NOW);
  expect(out.kind).toBe("pending-confirm");
  if (out.kind !== "pending-confirm") throw new Error("expected pending-confirm");
  const confirmed = await h.service.confirmIntent(out.intentId, undefined, NOW + 1000);
  expect(confirmed.ok).toBe(true);
  if (!confirmed.ok) throw new Error(`confirm that bai: ${confirmed.reason}`);
  return confirmed.intent;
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
  it("alert CONFIRM -> AWAITING_CONFIRM, lot 0.06, risk 100 USD, SL 3635 / TP 3680", async () => {
    const h = makeService();
    const out = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-1", NOW);
    expect(out.kind).toBe("pending-confirm");
    if (out.kind !== "pending-confirm") return;
    const intent = h.store.getIntent(out.intentId);
    expect(intent?.state).toBe("AWAITING_CONFIRM");
    expect(intent?.lot).toBeCloseTo(0.06, 6);
    // riskAmount theo contract cua packages/risk (calcLot): = equity x riskPct
    // (ngan sach rui ro 100 USD), KHONG phai lot x riskPer1Lot (90 USD sau
    // khi lam tron lot xuong). Hop xac nhan hien 100 USD = 1% equity.
    expect(intent?.riskAmount).toBeCloseTo(100, 6);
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
    expect(withSl.intent.lot).toBeCloseTo(0.1, 6);
    expect(withSl.intent.riskAmount).toBeCloseTo(100, 6);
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
    expect(positions[0]?.volume).toBeCloseTo(0.06, 6);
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
  it("cham TP 3680 -> dong vi the, journal PnL +180 USD, pnlR 1.8, intent CLOSED", async () => {
    const h = makeService();
    const filled = await fillOne(h);
    const closed = h.service.onTick("XAUUSD", 3680, NOW + 2000);
    expect(closed).toHaveLength(1);
    expect(closed[0]?.pnl).toBeCloseTo(180, 6);
    // pnlR = 180 / riskAmount(100) = 1.8 (riskAmount = equity x riskPct).
    expect(closed[0]?.pnlR).toBeCloseTo(1.8, 6);
    expect(closed[0]?.isPaper).toBe(true);
    expect(h.store.getIntent(filled.id)?.state).toBe("CLOSED");
    expect(h.store.listOpenPositions(true)).toHaveLength(0);
    const stats = h.service.getJournalStats("PAPER");
    expect(stats.count).toBe(1);
    expect(stats.wins).toBe(1);
    expect(stats.winRate).toBe(1);
    expect(stats.totalPnl).toBeCloseTo(180, 6);
    // Dang lai 180 -> daily loss am (khong cham nguong).
    expect(h.service.getSnapshot().dailyLossPaper.used).toBeCloseTo(-180, 6);
  });

  it("cham SL 3635 -> dong vi the, PnL -90 USD, daily loss 90", async () => {
    const h = makeService();
    await fillOne(h);
    const closed = h.service.onTick("XAUUSD", 3635, NOW + 2000);
    expect(closed).toHaveLength(1);
    expect(closed[0]?.pnl).toBeCloseTo(-90, 6);
    expect(h.service.getSnapshot().dailyLossPaper.used).toBeCloseTo(90, 6);
    expect(h.service.getSnapshot().dailyLossPaper.limit).toBeCloseTo(200, 6);
  });

  it("tick chua cham TP/SL -> vi the van mo, floating cap nhat", async () => {
    const h = makeService();
    await fillOne(h);
    const closed = h.service.onTick("XAUUSD", 3655, NOW + 2000);
    expect(closed).toHaveLength(0);
    const pos = h.service.getSnapshot().positions[0];
    expect(pos?.profit).toBeCloseTo(30, 6); // (3655-3650)/0.01*1*0.06 = 30
  });

  it("daily loss vuot nguong -> alert moi bi REJECTED DAILY_LOSS_LIMIT", async () => {
    const h = makeService();
    // Ha nguong daily loss xuong 0.5% (50 USD) de 1 lenh thua SL (-90) la vuot.
    const policy = h.service.getPolicy("PAPER");
    const saved = h.service.savePolicy({ ...policy, dailyLossLimitPct: 0.005 }, "user", NOW);
    expect(saved.ok).toBe(true);
    await fillOne(h);
    h.service.onTick("XAUUSD", 3635, NOW + 2000); // -90 USD
    expect(h.service.getSnapshot().dailyLossPaper.used).toBeCloseTo(90, 6);
    const out = await h.service.onAlertConfirm(confirmPayload(), xauRule(), "evt-2", NOW + 3000);
    expect(out.kind).toBe("rejected");
    if (out.kind !== "rejected") return;
    expect(out.code).toBe("DAILY_LOSS_LIMIT");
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
    h.service.onTick("XAUUSD", 3635, NOW + 2000); // -90
    const policy = h.service.getPolicy("PAPER");
    h.service.savePolicy({ ...policy, dailyLossLimitPct: 0.01 }, "user", NOW + 3000);
    const snap = h.service.getSnapshot();
    expect(snap.dailyLossPaper.limit).toBeCloseTo(100, 6);
    expect(snap.dailyLossPaper.used).toBeCloseTo(90, 6);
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
    expect(closed[0]?.pnl).toBeCloseTo(180, 6);
  });
});

describe("rate limit — 5 lenh/phut", () => {
  it("5 lenh fill trong 1 phut -> alert thu 6 bi REJECTED RATE_LIMIT", async () => {
    const h = makeService();
    const policy = h.service.getPolicy("PAPER");
    h.service.savePolicy({ ...policy, maxOpenPositions: 10 }, "user", NOW);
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
