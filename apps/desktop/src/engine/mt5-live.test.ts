/**
 * Test Mt5LiveService (S3 PR C, buoc 6, ADR-0052 §5).
 * FakePort + LocalTransport + InMemory stores — khong can Tauri/EA that.
 */

import { describe, expect, it } from "vitest";
import { InMemoryContractSpecStore } from "@goldpulse/core";
import { MemoryExecutionLog } from "@goldpulse/execution";
import { DEFAULT_RISK_POLICY_LIVE } from "@goldpulse/risk";
import { FakePort } from "@goldpulse/providers/src/mt5/fake-port.js";
import { LocalTransport } from "@goldpulse/providers/src/mt5/local-transport.js";
import type { Mt5Envelope } from "@goldpulse/providers/src/mt5/protocol.js";
import { InMemoryMt5Store, mt5AccountId } from "./mt5-store.js";
import type { Mt5StatusPayload } from "./mt5-port.js";
import { Mt5SymbolMap } from "./mt5-symbol-map.js";
import { MT5_DISCLAIMER_VERSION, Mt5LiveService, type Mt5LiveServiceDeps } from "./mt5-live.js";

const NOW = 1_769_000_000_000;
const ACCOUNT_ID = mt5AccountId(123456, "MetaQuotes-Demo");

function helloLine(login = 123456, tradeMode: number | null = 0): string {
  const env: Mt5Envelope = {
    protocol: 1,
    id: "ea-hello-1",
    type: "HELLO",
    auth: "token",
    payload: {
      eaVersion: "1.0.0",
      accountLogin: login,
      terminalBuild: 5420,
      port: 17342,
      tradeMode,
    },
  };
  return JSON.stringify(env);
}

function accountPayload(tradeMode: number | null = 0, currency = "USD"): Record<string, unknown> {
  return {
    login: 123456,
    server: "MetaQuotes-Demo",
    balance: 10000,
    equity: 10000,
    margin: 0,
    freeMargin: 10000,
    profit: 0,
    currency,
    leverage: 100,
    tradeMode,
  };
}

/** Responder ACCOUNT voi tradeMode tuy chon (null = EA cu / field thieu — parser coi la null). */
function accountResponder(
  tradeMode: number | null,
  currency = "USD",
): (req: Mt5Envelope) => Mt5Envelope | null {
  return (req) => {
    if (req.type === "GET_ACCOUNT") {
      return {
        protocol: 1,
        id: req.id,
        type: "ACCOUNT",
        auth: "",
        payload: accountPayload(tradeMode, currency),
      };
    }
    return autoRespond(req);
  };
}

/** autoRespond tra ACCOUNT cho GET_ACCOUNT, SYMBOL_SPEC cho GET_SYMBOL_SPEC. */
function autoRespond(request: Mt5Envelope): Mt5Envelope | null {
  if (request.type === "GET_ACCOUNT") {
    return { protocol: 1, id: request.id, type: "ACCOUNT", auth: "", payload: accountPayload() };
  }
  if (request.type === "GET_SYMBOL_SPEC") {
    return {
      protocol: 1,
      id: request.id,
      type: "SYMBOL_SPEC",
      auth: "",
      payload: {
        found: true,
        symbol: "XAUUSD.r",
        tickSize: 0.01,
        tickValue: 1,
        contractSize: 100,
        volumeMin: 0.01,
        volumeMax: 10,
        volumeStep: 0.01,
        digits: 2,
        stopsLevel: 30,
        point: 0.01,
        currencyBase: "XAU",
        currencyProfit: "USD",
      },
    };
  }
  return null;
}

/** FakePort + onStatus (nhu TauriMt5ServerPort) de test diagnostic ngat EA. */
class StatusPort extends FakePort {
  private readonly statusListeners = new Set<(s: Mt5StatusPayload) => void>();
  onStatus(cb: (s: Mt5StatusPayload) => void): () => void {
    this.statusListeners.add(cb);
    return () => {
      this.statusListeners.delete(cb);
    };
  }
  emitStatus(s: Mt5StatusPayload): void {
    for (const cb of [...this.statusListeners]) cb(s);
  }
}

interface Harness {
  service: Mt5LiveService;
  port: FakePort;
  store: InMemoryMt5Store;
  execStore: MemoryExecutionLog;
  symbolMap: Mt5SymbolMap;
  specStore: InMemoryContractSpecStore;
  diagnostics: Array<{ kind: string; detail: Record<string, unknown> }>;
  invokes: Array<{ cmd: string; args: Record<string, unknown> | undefined }>;
  nowRef: { now: number };
  killRef: { on: boolean };
}

function makeService(
  opts: Partial<Mt5LiveServiceDeps> & {
    port?: FakePort;
    autoRespond?: (req: Mt5Envelope) => Mt5Envelope | null;
  } = {},
): Harness {
  const port = opts.port ?? new FakePort();
  port.autoRespond = opts.autoRespond ?? autoRespond;
  const transport = new LocalTransport(port, { timeoutMs: 100 });
  const store = new InMemoryMt5Store();
  const execStore = new MemoryExecutionLog();
  const specStore = new InMemoryContractSpecStore();
  const symbolMap = new Mt5SymbolMap({ store, specStore, transport, nowMs: () => NOW });
  const diagnostics: Harness["diagnostics"] = [];
  const invokes: Harness["invokes"] = [];
  const nowRef = { now: NOW };
  const killRef = { on: false };
  const service = new Mt5LiveService({
    port,
    transport,
    store,
    executionStore: execStore,
    specStore,
    symbolMap,
    nowMs: () => nowRef.now,
    logDiagnostic: (kind, detail) => diagnostics.push({ kind, detail }),
    invokeTauri: async (cmd, args) => {
      invokes.push({ cmd, args });
      return { path: "C:\\Users\\test\\AppData\\Roaming\\GoldPulse\\GoldPulseBridge.mq5" };
    },
    isKillSwitchOn: () => killRef.on,
    ...opts,
  });
  service.start();
  return {
    service,
    port,
    store,
    execStore,
    symbolMap,
    specStore,
    diagnostics,
    invokes,
    nowRef,
    killRef,
  };
}

/** Dua HELLO vao + cho registerAccount (GET_ACCOUNT) chay xong. */
async function connectEa(h: Harness, login = 123456, tradeMode: number | null = 0): Promise<void> {
  h.port.emitLine(helloLine(login, tradeMode));
  await new Promise((r) => setTimeout(r, 10));
}

/** Map XAUUSD -> XAUUSD.r cho account hien tai (qua FakePort). */
async function mapSymbol(h: Harness): Promise<void> {
  await h.symbolMap.fetchAndSet("XAUUSD", "XAUUSD.r", ACCOUNT_ID, "USD");
}

/** Chen 5 lenh Paper FILLED (buoc 1 mo khoa). */
function seedPaperFilled(h: Harness, count = 5): void {
  for (let i = 0; i < count; i++) {
    h.execStore.saveIntent({
      id: `gp-paper-${i}`,
      ruleId: "rule-1",
      alertEventId: null,
      symbol: "XAUUSD",
      side: "BUY",
      mode: "PAPER",
      state: "FILLED",
      entryPrice: 3650,
      stopLoss: 3645,
      takeProfit: 3660,
      lot: 0.1,
      riskAmount: 50,
      riskPct: 0.005,
      retcode: 10009,
      brokerTicket: null,
      fillPrice: 3650,
      rejectCode: null,
      rejectReason: null,
      decisionId: null,
      isPaper: true,
      isAdminTest: false,
      createdAt: NOW,
      updatedAt: NOW,
    });
  }
}

describe("Mt5LiveService — HELLO + account", () => {
  it("HELLO -> dang ky account (server that tu GET_ACCOUNT) + eaConnected", async () => {
    const h = makeService();
    await connectEa(h);
    expect(h.service.getStatus().eaConnected).toBe(true);
    expect(h.service.getLiveAccount()).toEqual({
      login: 123456,
      server: "MetaQuotes-Demo",
      tradeMode: 0,
    });
    const row = h.store.getAccount(ACCOUNT_ID);
    expect(row?.login).toBe(123456);
    expect(row?.eaVersionLastSeen).toBe("1.0.0");
    expect(row?.isDemo).toBe(true);
    expect(row?.tradeMode).toBe(0);
    const ctx = h.service.getLiveOrderContext();
    expect(ctx?.accountLogin).toBe(123456);
    expect(ctx?.equity).toBe(10000);
    expect(ctx?.leverage).toBe(100);
  });

  it("Chua co HELLO -> getLiveOrderContext null", () => {
    const h = makeService();
    expect(h.service.getLiveOrderContext()).toBeNull();
    expect(h.service.getStatus().eaConnected).toBe(false);
  });
});

describe("Mt5LiveService — unlock 5 buoc (§5)", () => {
  it("Du 5 buoc -> unlocked true; thieu 1 buoc -> false", async () => {
    const h = makeService();
    await connectEa(h);
    await mapSymbol(h);
    seedPaperFilled(h);
    // Thieu buoc 3 (disclaimer) + buoc 4 (toggle).
    let state = h.service.getUnlockState(ACCOUNT_ID);
    expect(state.paperFilled).toBe(5);
    expect(state.eaConnected).toBe(true);
    expect(state.hasMappedSpec).toBe(true);
    expect(state.disclaimerAccepted).toBe(false);
    expect(state.liveToggle).toBe(false);
    expect(state.unlocked).toBe(false);

    h.service.acceptDisclaimer(ACCOUNT_ID);
    state = h.service.getUnlockState(ACCOUNT_ID);
    expect(state.disclaimerAccepted).toBe(true);
    expect(state.disclaimerVersion).toBe(MT5_DISCLAIMER_VERSION);
    expect(state.unlocked).toBe(false);

    const toggled = h.service.setLiveToggle(ACCOUNT_ID, true);
    expect(toggled.ok).toBe(true);
    state = h.service.getUnlockState(ACCOUNT_ID);
    expect(state.liveToggle).toBe(true);
    expect(state.unlocked).toBe(true);
    expect(h.service.getLiveOrderContext()?.unlocked).toBe(true);
  });

  it("Thieu Paper FILLED -> toggle bi chan, dung ly do", async () => {
    const h = makeService();
    await connectEa(h);
    await mapSymbol(h);
    seedPaperFilled(h, 4);
    h.service.acceptDisclaimer(ACCOUNT_ID);
    const res = h.service.setLiveToggle(ACCOUNT_ID, true);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toContain("5 lệnh Paper");
    expect(h.service.getUnlockState(ACCOUNT_ID).unlocked).toBe(false);
  });

  it("Tai khoan live (is_demo=0) -> toggle bi chan cung", async () => {
    const h = makeService();
    await connectEa(h);
    await mapSymbol(h);
    seedPaperFilled(h);
    h.service.acceptDisclaimer(ACCOUNT_ID);
    // Doi account thanh live that (isDemo false, tradeMode 2).
    h.store.upsertAccount(
      {
        id: ACCOUNT_ID,
        login: 123456,
        server: "MetaQuotes-Demo",
        broker: null,
        isDemo: false,
        tradeMode: 2,
        eaPort: 17342,
        eaVersionLastSeen: "1.0.0",
      },
      NOW,
    );
    const res = h.service.setLiveToggle(ACCOUNT_ID, true);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toContain("tiền thật");
  });

  it("Tat toggle -> revoke + ve Paper (MT5-11: khong tu dong dong vi the)", async () => {
    const h = makeService();
    await connectEa(h);
    await mapSymbol(h);
    seedPaperFilled(h);
    h.service.acceptDisclaimer(ACCOUNT_ID);
    expect(h.service.setLiveToggle(ACCOUNT_ID, true).ok).toBe(true);
    expect(h.service.setLiveToggle(ACCOUNT_ID, false).ok).toBe(true);
    const state = h.service.getUnlockState(ACCOUNT_ID);
    expect(state.liveToggle).toBe(false);
    expect(state.unlocked).toBe(false);
    expect(h.store.getUnlock(ACCOUNT_ID)?.revokedAt).toBe(NOW);
  });
});

describe("Mt5LiveService — mode switch (§5.2)", () => {
  async function unlockedHarness(): Promise<Harness> {
    const h = makeService();
    await connectEa(h);
    await mapSymbol(h);
    seedPaperFilled(h);
    h.service.acceptDisclaimer(ACCOUNT_ID);
    expect(h.service.setLiveToggle(ACCOUNT_ID, true).ok).toBe(true);
    return h;
  }

  it("Paper -> Live: can checkbox tien that + MT5-23 (da Save LIVE)", async () => {
    const h = await unlockedHarness();
    // Chua Save LIVE policy -> chan (MT5-23).
    let res = await h.service.setMode("LIVE", { confirmedRealMoney: true });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toContain("Risk Settings");
    expect(h.service.getMode()).toBe("PAPER");
    // Save LIVE policy -> duoc.
    h.execStore.saveRiskPolicy({ ...DEFAULT_RISK_POLICY_LIVE, userSavedAt: NOW });
    res = await h.service.setMode("LIVE", { confirmedRealMoney: true });
    expect(res.ok).toBe(true);
    expect(h.service.getMode()).toBe("LIVE");
    expect(h.service.getStatus().liveAccount).toEqual({
      login: 123456,
      server: "MetaQuotes-Demo",
      tradeMode: 0,
    });
  });

  it("Paper -> Live khong tick checkbox -> chan", async () => {
    const h = await unlockedHarness();
    h.execStore.saveRiskPolicy({ ...DEFAULT_RISK_POLICY_LIVE, userSavedAt: NOW });
    const res = await h.service.setMode("LIVE", {});
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toContain("tiền thật");
    expect(h.service.getMode()).toBe("PAPER");
  });

  it("Kill switch bat -> chan vao Live", async () => {
    const h = await unlockedHarness();
    h.execStore.saveRiskPolicy({ ...DEFAULT_RISK_POLICY_LIVE, userSavedAt: NOW });
    h.killRef.on = true;
    const res = await h.service.setMode("LIVE", { confirmedRealMoney: true });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toContain("Kill switch");
  });

  it("Live -> Paper ngay lap tuc + ghi MODE_SWITCH", async () => {
    const h = await unlockedHarness();
    h.execStore.saveRiskPolicy({ ...DEFAULT_RISK_POLICY_LIVE, userSavedAt: NOW });
    expect((await h.service.setMode("LIVE", { confirmedRealMoney: true })).ok).toBe(true);
    expect((await h.service.setMode("PAPER")).ok).toBe(true);
    expect(h.service.getMode()).toBe("PAPER");
    const events = h.execStore.listRiskEvents();
    expect(events.some((e) => e.kind === "MODE_SWITCH")).toBe(true);
  });
});

describe("Mt5LiveService — server + checklist + disconnect", () => {
  it("startServer sinh token + goi mt5_start_server; stopServer goi mt5_stop_server", async () => {
    const h = makeService();
    const out = await h.service.startServer(17342);
    expect(out.port).toBe(17342);
    expect(h.service.getStatus().serverStarted).toBe(true);
    expect(h.invokes[0]?.cmd).toBe("mt5_start_server");
    const token = (h.invokes[0]?.args as { token?: unknown } | undefined)?.token;
    expect(typeof token).toBe("string");
    expect((token as string).length).toBe(64);
    await h.service.stopServer();
    expect(h.service.getStatus().serverStarted).toBe(false);
    expect(h.invokes[1]?.cmd).toBe("mt5_stop_server");
  });

  it("exportEa tra path tu mt5_export_ea", async () => {
    const h = makeService();
    const path = await h.service.exportEa();
    expect(path).toContain("GoldPulseBridge.mq5");
  });

  it("Checklist §5.3: chua co gi -> tat ca ❌; du dieu kien -> ✅", async () => {
    const h = makeService();
    let items = h.service.getChecklist();
    expect(items).toHaveLength(6);
    expect(items.every((i) => i.ok === false)).toBe(true);
    await connectEa(h);
    await mapSymbol(h);
    seedPaperFilled(h);
    h.service.acceptDisclaimer(ACCOUNT_ID);
    h.service.setLiveToggle(ACCOUNT_ID, true);
    h.execStore.saveRiskPolicy({ ...DEFAULT_RISK_POLICY_LIVE, userSavedAt: NOW });
    await h.service.startServer();
    items = h.service.getChecklist();
    expect(items.every((i) => i.ok === true)).toBe(true);
  });

  it("Checklist heartbeat: status PING moi lam tuoi lai sau 15s (regression 15/12)", async () => {
    const port = new StatusPort();
    const h = makeService({ port });
    await connectEa(h);
    const connectedStatus = (lastPingAtMs: number): Mt5StatusPayload => ({
      connected: true,
      eaVersion: "1.0.0",
      accountLogin: "123456",
      lastPingAtMs,
      reason: null,
    });
    port.emitStatus(connectedStatus(NOW));
    const eaItem = () => h.service.getChecklist().find((i) => i.id === "ea-connected");
    expect(eaItem()?.ok).toBe(true);
    // 16s sau HELLO ma khong co status moi -> heartbeat do (bug cu:
    // Rust khong emit status khi PING nen lastPingAtMs dong bang).
    h.nowRef.now = NOW + 16_000;
    expect(eaItem()?.ok).toBe(false);
    // Rust emit status moi tren PING -> xanh lai, van connected.
    port.emitStatus(connectedStatus(NOW + 16_000));
    expect(eaItem()?.ok).toBe(true);
    expect(h.service.getStatus().eaConnected).toBe(true);
    expect(h.diagnostics).toHaveLength(0);
  });

  it("EA ngat sau khi noi -> diagnostic mt5-ea-disconnect; ngat khi chua tung noi -> khong ghi", async () => {
    const port = new StatusPort();
    const h = makeService({ port });
    // Disconnect khi chua tung noi: khong ghi diagnostic.
    port.emitStatus({
      connected: false,
      eaVersion: null,
      accountLogin: null,
      lastPingAtMs: null,
      reason: "HEARTBEAT_TIMEOUT",
    });
    expect(h.diagnostics).toHaveLength(0);
    await connectEa(h);
    expect(h.service.getStatus().eaConnected).toBe(true);
    port.emitStatus({
      connected: false,
      eaVersion: "1.0.0",
      accountLogin: "123456",
      lastPingAtMs: NOW,
      reason: "HEARTBEAT_TIMEOUT",
    });
    expect(h.diagnostics).toHaveLength(1);
    expect(h.diagnostics[0]?.kind).toBe("mt5-ea-disconnect");
    expect(h.diagnostics[0]?.detail.reason).toBe("HEARTBEAT_TIMEOUT");
    expect(h.service.getStatus().eaConnected).toBe(false);
  });
});

describe("Mt5LiveService — tradeMode / is_demo (delta is_demo, R3 07/12, §5.1)", () => {
  it("HELLO tradeMode 1 (contest) -> isDemo true, tradeMode 1, mo khoa duoc", async () => {
    const h = makeService({ autoRespond: accountResponder(1) });
    await connectEa(h, 123456, 1);
    await mapSymbol(h);
    seedPaperFilled(h);
    h.service.acceptDisclaimer(ACCOUNT_ID);
    const state = h.service.getUnlockState(ACCOUNT_ID);
    expect(state.isDemo).toBe(true);
    expect(state.tradeMode).toBe(1);
    expect(h.store.getAccount(ACCOUNT_ID)?.tradeMode).toBe(1);
    expect(h.service.setLiveToggle(ACCOUNT_ID, true).ok).toBe(true);
    expect(h.service.getUnlockState(ACCOUNT_ID).unlocked).toBe(true);
  });

  it("HELLO tradeMode 2 (REAL) -> isDemo false, toggle chan tien that", async () => {
    const h = makeService({ autoRespond: accountResponder(2) });
    await connectEa(h, 123456, 2);
    await mapSymbol(h);
    seedPaperFilled(h);
    h.service.acceptDisclaimer(ACCOUNT_ID);
    const state = h.service.getUnlockState(ACCOUNT_ID);
    expect(state.isDemo).toBe(false);
    expect(state.tradeMode).toBe(2);
    expect(state.unlocked).toBe(false);
    const res = h.service.setLiveToggle(ACCOUNT_ID, true);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toContain("tiền thật");
  });

  it("HELLO + ACCOUNT tradeMode null -> NULL, toggle chan 'Chua xac dinh'", async () => {
    // null o day tuong duong field vang (EA cu): parser coi ca hai la null
    // (xem trade-mode.test.ts + local-transport.test.ts cho truong hop field vang that).
    const h = makeService({ autoRespond: accountResponder(null) });
    await connectEa(h, 123456, null);
    await mapSymbol(h);
    seedPaperFilled(h);
    h.service.acceptDisclaimer(ACCOUNT_ID);
    const row = h.store.getAccount(ACCOUNT_ID);
    expect(row?.isDemo).toBeNull();
    expect(row?.tradeMode).toBeNull();
    const state = h.service.getUnlockState(ACCOUNT_ID);
    expect(state.isDemo).toBe(false);
    expect(state.tradeMode).toBeNull();
    expect(state.unlocked).toBe(false);
    const res = h.service.setLiveToggle(ACCOUNT_ID, true);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toContain("Chưa xác định được loại tài khoản");
  });

  it("GET_ACCOUNT thang khi xung dot HELLO (HELLO 0, ACCOUNT 2 -> isDemo false)", async () => {
    const h = makeService({ autoRespond: accountResponder(2) });
    await connectEa(h, 123456, 0);
    const row = h.store.getAccount(ACCOUNT_ID);
    expect(row?.isDemo).toBe(false);
    expect(row?.tradeMode).toBe(2);
  });

  it("HELLO tradeMode 2 thang khi GET_ACCOUNT null (HELLO 2, ACCOUNT null -> false)", async () => {
    const h = makeService({ autoRespond: accountResponder(null) });
    await connectEa(h, 123456, 2);
    const row = h.store.getAccount(ACCOUNT_ID);
    expect(row?.isDemo).toBe(false);
    expect(row?.tradeMode).toBe(2);
  });

  it("tradeMode doi cung login (0 -> 2) -> thu hoi unlock + diagnostic + journal + ve Paper", async () => {
    const h = makeService();
    await connectEa(h, 123456, 0);
    await mapSymbol(h);
    seedPaperFilled(h);
    h.service.acceptDisclaimer(ACCOUNT_ID);
    expect(h.service.setLiveToggle(ACCOUNT_ID, true).ok).toBe(true);
    h.execStore.saveRiskPolicy({ ...DEFAULT_RISK_POLICY_LIVE, userSavedAt: NOW });
    expect((await h.service.setMode("LIVE", { confirmedRealMoney: true })).ok).toBe(true);
    expect(h.service.getMode()).toBe("LIVE");
    // EA noi lai, cung login, tradeMode doi 0 -> 2 (GET_ACCOUNT cung 2).
    h.port.autoRespond = accountResponder(2);
    await connectEa(h, 123456, 2);
    const row = h.store.getAccount(ACCOUNT_ID);
    expect(row?.isDemo).toBe(false);
    expect(row?.tradeMode).toBe(2);
    expect(h.service.getUnlockState(ACCOUNT_ID).unlocked).toBe(false);
    expect(h.store.getUnlock(ACCOUNT_ID)?.revokedAt).toBe(NOW);
    expect(h.store.getUnlock(ACCOUNT_ID)?.revokeReason).toBe("trade mode changed");
    expect(h.service.getMode()).toBe("PAPER");
    const diag = h.diagnostics.find((d) => d.kind === "mt5-trade-mode-changed");
    expect(diag).toBeDefined();
    expect(diag?.detail["fromTradeMode"]).toBe(0);
    expect(diag?.detail["toTradeMode"]).toBe(2);
    const events = h.execStore.listRiskEvents();
    expect(events.some((e) => e.kind === "MT5_TRADE_MODE_CHANGED")).toBe(true);
  });

  it("tradeMode doi nhung chua mo khoa -> van ghi diagnostic (khong crash)", async () => {
    const h = makeService();
    await connectEa(h, 123456, 0);
    expect(h.service.getUnlockState(ACCOUNT_ID).unlocked).toBe(false);
    h.port.autoRespond = accountResponder(2);
    await connectEa(h, 123456, 2);
    expect(h.store.getAccount(ACCOUNT_ID)?.tradeMode).toBe(2);
    expect(h.diagnostics.some((d) => d.kind === "mt5-trade-mode-changed")).toBe(true);
    expect(h.service.getMode()).toBe("PAPER");
  });
});

describe("Mt5LiveService — O-b/O-d (follow-up PR #45)", () => {
  it("O-b: mapSymbol lay currency tu GET_ACCOUNT (EUR), khong hard-code USD", async () => {
    const h = makeService({ autoRespond: accountResponder(0, "EUR") });
    await connectEa(h);
    const row = await h.service.mapSymbol("XAUUSD", "XAUUSD.r");
    expect(row).not.toBeNull();
    const spec = h.specStore.get("XAUUSD");
    expect(spec?.accountCurrency).toBe("EUR");
    // quoteCurrency van lay tu spec broker (USD), doc lap voi account currency.
    expect(spec?.quoteCurrency).toBe("USD");
  });

  it("O-b: GET_ACCOUNT loi -> mapSymbol dung fallback USD", async () => {
    const h = makeService({
      autoRespond: (req) => (req.type === "GET_ACCOUNT" ? null : autoRespond(req)),
    });
    await connectEa(h);
    // GET_ACCOUNT timeout 100ms (transport) -> doi registerAccount xu ly xong.
    await new Promise((r) => setTimeout(r, 200));
    expect(h.service.getStatus().eaConnected).toBe(true);
    const row = await h.service.mapSymbol("XAUUSD", "XAUUSD.r");
    expect(row).not.toBeNull();
    expect(h.specStore.get("XAUUSD")?.accountCurrency).toBe("USD");
  });

  it("O-d: Admin mo khoa -> unlockedBy 'admin'; mac dinh -> 'user'", async () => {
    const admin = makeService({ getSessionRole: () => "admin" });
    await connectEa(admin);
    await mapSymbol(admin);
    seedPaperFilled(admin);
    admin.service.acceptDisclaimer(ACCOUNT_ID);
    expect(admin.store.getUnlock(ACCOUNT_ID)?.unlockedBy).toBe("admin");
    expect(admin.service.setLiveToggle(ACCOUNT_ID, true).ok).toBe(true);
    expect(admin.store.getUnlock(ACCOUNT_ID)?.unlockedBy).toBe("admin");

    const user = makeService();
    await connectEa(user);
    await mapSymbol(user);
    seedPaperFilled(user);
    user.service.acceptDisclaimer(ACCOUNT_ID);
    expect(user.store.getUnlock(ACCOUNT_ID)?.unlockedBy).toBe("user");
    expect(user.service.setLiveToggle(ACCOUNT_ID, true).ok).toBe(true);
    expect(user.store.getUnlock(ACCOUNT_ID)?.unlockedBy).toBe("user");
  });
});
