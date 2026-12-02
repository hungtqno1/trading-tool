import { describe, expect, it } from "vitest";
import { InMemoryContractSpecStore } from "./index.js";
import type { ContractSpec } from "./index.js";

function spec(symbol: string, overrides: Partial<ContractSpec> = {}): ContractSpec {
  return {
    symbol,
    brokerSymbol: "GOLD",
    tickSize: 0.01,
    tickValue: 1,
    contractSize: 100,
    volumeMin: 0.01,
    volumeMax: 100,
    volumeStep: 0.01,
    quoteCurrency: "USD",
    accountCurrency: "USD",
    source: "manual",
    verifiedByUser: true,
    fetchedAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe("contract-spec-store — InMemoryContractSpecStore (V11-1b §7.3)", () => {
  it("CRUD: save ghi de theo symbol; get tra null khi chua co; list sap xep theo symbol", () => {
    const store = new InMemoryContractSpecStore();
    expect(store.get("XAUUSD")).toBeNull();
    expect(store.list()).toEqual([]);
    store.save(spec("XAUUSD"));
    store.save(spec("BTCUSDT", { quoteCurrency: "USDT", brokerSymbol: "BTCUSDT" }));
    expect(store.get("XAUUSD")?.brokerSymbol).toBe("GOLD");
    expect(store.list().map((s) => s.symbol)).toEqual(["BTCUSDT", "XAUUSD"]);
    store.save(spec("XAUUSD", { tickSize: 0.02 }));
    expect(store.get("XAUUSD")?.tickSize).toBe(0.02);
    expect(store.list()).toHaveLength(2);
  });

  it("giu nguyen verifiedByUser + source enum (ke ca preset chua xac nhan)", () => {
    const store = new InMemoryContractSpecStore();
    store.save(spec("XAUUSD", { source: "preset", verifiedByUser: false }));
    const got = store.get("XAUUSD");
    expect(got?.source).toBe("preset");
    expect(got?.verifiedByUser).toBe(false);
    store.save(spec("XAUUSD", { source: "provider", verifiedByUser: true }));
    expect(store.get("XAUUSD")?.source).toBe("provider");
    expect(store.get("XAUUSD")?.verifiedByUser).toBe(true);
  });

  it("get tra ban sao — sua object tra ve khong anh huong store", () => {
    const store = new InMemoryContractSpecStore();
    store.save(spec("XAUUSD"));
    const got = store.get("XAUUSD");
    if (got !== null) got.tickSize = 999;
    expect(store.get("XAUUSD")?.tickSize).toBe(0.01);
  });
});
