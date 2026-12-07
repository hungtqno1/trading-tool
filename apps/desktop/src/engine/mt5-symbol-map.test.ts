/**
 * Mt5SymbolMap — S3 PR C §3: resolve theo account, fetchAndSet ghi
 * map + contract_specs (source broker), het han 7 ngay, lam tron
 * gia/volume, kiem stopsLevel.
 */
import { describe, expect, it } from "vitest";
import { InMemoryContractSpecStore } from "@goldpulse/core";
import { FakePort } from "@goldpulse/providers/src/mt5/fake-port.js";
import {
  LocalTransport,
  Mt5SymbolNotFoundError,
} from "@goldpulse/providers/src/mt5/local-transport.js";
import type { Mt5Envelope, SymbolSpecPayload } from "@goldpulse/providers/src/mt5/protocol.js";
import { InMemoryMt5Store, mt5AccountId } from "./mt5-store.js";
import { Mt5SymbolMap, roundPriceToTick, roundVolumeDown } from "./mt5-symbol-map.js";

const TOKEN = "tok-test-32byte-session";
const ACCOUNT = mt5AccountId(123456, "MetaQuotes-Demo");
const NOW = 1_700_000_000_000;
const SEVEN_DAYS_MS = 7 * 24 * 3_600_000;

function specPayload(overrides: Partial<SymbolSpecPayload> = {}): SymbolSpecPayload {
  return {
    symbol: "XAUUSD.r",
    found: true,
    digits: 2,
    point: 0.01,
    tickSize: 0.01,
    tickValue: 1,
    tickValueProfit: 1,
    tickValueLoss: 1,
    contractSize: 100,
    volumeMin: 0.01,
    volumeMax: 10,
    volumeStep: 0.01,
    stopsLevel: 30,
    freezeLevel: 0,
    tradeMode: "FULL",
    currencyBase: "XAU",
    currencyProfit: "USD",
    currencyMargin: "USD",
    ...overrides,
  };
}

/** EA gia lap: tra SYMBOL_SPEC / SYMBOLS theo cau hinh. */
function eaResponder(spec: SymbolSpecPayload, symbols: string[] = ["XAUUSD.r", "EURUSD"]) {
  return (req: Mt5Envelope): Mt5Envelope | null => {
    if (req.type === "GET_SYMBOL_SPEC") {
      return {
        protocol: 1,
        id: req.id,
        type: "SYMBOL_SPEC",
        auth: TOKEN,
        payload: { ...spec } as Record<string, unknown>,
      };
    }
    if (req.type === "GET_SYMBOLS") {
      return { protocol: 1, id: req.id, type: "SYMBOLS", auth: TOKEN, payload: { symbols } };
    }
    return null;
  };
}

function makeMap(spec: SymbolSpecPayload = specPayload(), now: number = NOW) {
  const port = new FakePort();
  port.autoRespond = eaResponder(spec);
  const transport = new LocalTransport(port, { authToken: TOKEN });
  const store = new InMemoryMt5Store();
  const specStore = new InMemoryContractSpecStore();
  const map = new Mt5SymbolMap({ store, specStore, transport, nowMs: () => now });
  return { map, store, specStore, transport, port };
}

describe("Mt5SymbolMap.fetchAndSet", () => {
  it("found:true -> luu map + contract_specs (source broker, verifiedByUser false); resolve/getSpec dung", async () => {
    const { map, specStore } = makeMap();
    const row = await map.fetchAndSet("XAUUSD", "XAUUSD.r", ACCOUNT, "USD");
    expect(row.brokerSymbol).toBe("XAUUSD.r");
    expect(row.updatedAt).toBe(NOW);
    expect(map.resolve("XAUUSD", ACCOUNT)).toBe("XAUUSD.r");
    const spec = map.getSpec("XAUUSD", ACCOUNT);
    expect(spec).toMatchObject({
      symbol: "XAUUSD",
      tickSize: 0.01,
      volumeStep: 0.01,
      digits: 2,
      stopsLevel: 30,
      contractSize: 100,
    });
    const saved = specStore.get("XAUUSD");
    expect(saved).toMatchObject({
      brokerSymbol: "XAUUSD.r",
      source: "broker",
      verifiedByUser: false,
      quoteCurrency: "USD",
      accountCurrency: "USD",
    });
  });

  it("found:false -> Mt5SymbolNotFoundError, khong luu gi", async () => {
    const { map, store, specStore } = makeMap(specPayload({ found: false }));
    await expect(map.fetchAndSet("XAUUSD", "XAUUSD.zzz", ACCOUNT, "USD")).rejects.toBeInstanceOf(
      Mt5SymbolNotFoundError,
    );
    expect(map.resolve("XAUUSD", ACCOUNT)).toBeNull();
    expect(specStore.get("XAUUSD")).toBeNull();
    expect(store.listSymbolMaps(ACCOUNT)).toHaveLength(0);
  });

  it("spec thieu truong bat buoc (tickSize null) -> throw, khong luu nua chung", async () => {
    const { map, store, specStore } = makeMap(specPayload({ tickSize: null }));
    await expect(map.fetchAndSet("XAUUSD", "XAUUSD.r", ACCOUNT, "USD")).rejects.toThrow(
      "thieu truong bat buoc",
    );
    expect(store.listSymbolMaps(ACCOUNT)).toHaveLength(0);
    expect(specStore.get("XAUUSD")).toBeNull();
  });

  it("listBrokerSymbols tra danh sach Market Watch", async () => {
    const { map } = makeMap(specPayload(), NOW);
    await expect(map.listBrokerSymbols()).resolves.toEqual(["XAUUSD.r", "EURUSD"]);
  });
});

describe("Mt5SymbolMap.getSpec — het han 7 ngay", () => {
  it("spec qua 7 ngay -> null (fail-closed); trong han -> spec", async () => {
    const { map } = makeMap();
    await map.fetchAndSet("XAUUSD", "XAUUSD.r", ACCOUNT, "USD");
    expect(map.getSpec("XAUUSD", ACCOUNT, NOW + SEVEN_DAYS_MS)).not.toBeNull();
    expect(map.getSpec("XAUUSD", ACCOUNT, NOW + SEVEN_DAYS_MS + 1)).toBeNull();
  });

  it("refreshStaleSpecs: spec het han duoc lam moi; EA loi -> giu spec cu + dem failed", async () => {
    const { map, store } = makeMap();
    await map.fetchAndSet("XAUUSD", "XAUUSD.r", ACCOUNT, "USD");
    // Gia lap thoi gian troi qua + EA tra spec moi (stopsLevel doi).
    const lateNow = NOW + SEVEN_DAYS_MS + 1000;
    const port2 = new FakePort();
    port2.autoRespond = eaResponder(specPayload({ stopsLevel: 50 }));
    const lateMap = new Mt5SymbolMap({
      store,
      specStore: new InMemoryContractSpecStore(),
      transport: new LocalTransport(port2, { authToken: TOKEN }),
      nowMs: () => lateNow,
    });
    const ok = await lateMap.refreshStaleSpecs(ACCOUNT);
    expect(ok).toEqual({ refreshed: 1, failed: 0 });
    expect(store.getSymbolMap("XAUUSD", ACCOUNT)?.stopsLevel).toBe(50);
    // EA loi (khong tra dong nao -> timeout) -> failed 1, giu spec cu.
    const port3 = new FakePort();
    port3.autoRespond = () => null;
    const stale = new Mt5SymbolMap({
      store,
      specStore: new InMemoryContractSpecStore(),
      transport: new LocalTransport(port3, { authToken: TOKEN, timeoutMs: 50 }),
      nowMs: () => lateNow + SEVEN_DAYS_MS + 1000,
    });
    const fail = await stale.refreshStaleSpecs(ACCOUNT);
    expect(fail).toEqual({ refreshed: 0, failed: 1 });
    expect(store.getSymbolMap("XAUUSD", ACCOUNT)?.stopsLevel).toBe(50);
  });
});

describe("Mt5SymbolMap — lam tron + stopsLevel", () => {
  it("roundPriceToTick: ve buoc tick, tranh float dust", () => {
    expect(roundPriceToTick(3650.127, 0.01, 2)).toBe(3650.13);
    expect(roundPriceToTick(3650.123, 0.01, 2)).toBe(3650.12);
    expect(roundPriceToTick(3650.125, 0.01, 2)).toBe(3650.13);
  });

  it("roundVolumeDown: xuong theo step; nho hon min -> null; kep max", () => {
    expect(roundVolumeDown(0.257, 0.01, 0.01, 10)).toBe(0.25);
    expect(roundVolumeDown(0.005, 0.01, 0.01, 10)).toBeNull();
    expect(roundVolumeDown(12, 0.01, 0.01, 10)).toBe(10);
    expect(roundVolumeDown(0.2, 0.01, 0.01, 10)).toBe(0.2);
  });

  it("checkStopsLevel: SL/TP gan hon stopsLevel*point -> ly do; du xa -> null", async () => {
    const { map } = makeMap();
    const row = await map.fetchAndSet("XAUUSD", "XAUUSD.r", ACCOUNT, "USD");
    // stopsLevel 30 * point 0.01 = 0.30 toi thieu.
    expect(map.checkStopsLevel(row, 3650, 3649.9, null)).not.toBeNull();
    expect(map.checkStopsLevel(row, 3650, 3649.7, null)).toBeNull();
    expect(map.checkStopsLevel(row, 3650, null, 3650.2)).not.toBeNull();
    expect(map.checkStopsLevel(row, 3650, null, 3650.3)).toBeNull();
    expect(map.checkStopsLevel(row, 3650, null, null)).toBeNull();
  });
});
