import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { BinanceProvider } from "./binance.js";
import { TwelveDataProvider } from "./twelvedata.js";
import { AllTickProvider } from "./alltick.js";
import { OandaProvider } from "./oanda.js";
import { Mt5BridgeProvider } from "./mt5-bridge.js";
import { ReplayProvider } from "./replay.js";
import type { IMarketDataProvider } from "@goldpulse/core";

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "fixtures");

describe("Providers — skeleton Giai doan 0", () => {
  it("Binance / TwelveData: symbols() tra ve danh sach, connect() chua implement", async () => {
    const binance = new BinanceProvider();
    expect(binance.id).toBe("binance");
    expect(await binance.symbols()).toContain("BTCUSDT");
    await expect(binance.connect()).rejects.toThrow("not implemented in Phase 0");

    const td = new TwelveDataProvider();
    expect(td.id).toBe("twelvedata");
    expect(await td.symbols()).toContain("XAUUSD");
    await expect(td.serverTime()).rejects.toThrow("not implemented in Phase 0");
  });

  it("tat ca adapter skeleton: moi phuong thuc mang deu nem 'not implemented in Phase 0'", async () => {
    const providers: IMarketDataProvider[] = [
      new BinanceProvider(),
      new TwelveDataProvider(),
      new AllTickProvider(),
      new OandaProvider(),
      new Mt5BridgeProvider(),
    ];
    for (const p of providers) {
      expect(Array.isArray(await p.symbols())).toBe(true);
      await expect(p.connect()).rejects.toThrow("not implemented in Phase 0");
      expect(() => p.subscribe([p.id], () => undefined)).toThrow("not implemented in Phase 0");
      await expect(p.history("XAUUSD", "1m", 0, 1)).rejects.toThrow("not implemented in Phase 0");
      await expect(p.serverTime()).rejects.toThrow("not implemented in Phase 0");
    }
    expect(new Mt5BridgeProvider().id).toBe("mt5");
  });

  it("ReplayProvider subscribe() phat lai tick va unsubscribe dung phat", async () => {
    const replay = new ReplayProvider(join(fixturesDir, "btcusdt_m1.csv"), "BTCUSDT", 0);
    expect(() => replay.subscribe(["BTCUSDT"], () => undefined)).toThrow("Chua connect()");
    await replay.connect();
    const ticks: number[] = [];
    const off = replay.subscribe(["BTCUSDT"], (t) => ticks.push(t.last));
    await new Promise((r) => setTimeout(r, 100));
    expect(ticks.length).toBe(48);
    expect(ticks.every((v) => v > 0)).toBe(true);
    off();
    expect(await replay.serverTime()).toBeGreaterThan(0);
  });

  it("ReplayProvider doc duoc CSV fixture XAUUSD va tra history() dung khoang", async () => {
    const replay = new ReplayProvider(join(fixturesDir, "xauusd_m1.csv"), "XAUUSD");
    await replay.connect();
    const all = await replay.history("XAUUSD", "1m", 0, Number.MAX_SAFE_INTEGER);
    expect(all.length).toBeGreaterThanOrEqual(30);
    expect(all[0]?.o).toBeGreaterThan(0);
    expect(all.every((c) => c.h >= c.o && c.h >= c.c && c.l <= c.o && c.l <= c.c)).toBe(true);
    const from = all[0]?.ts ?? 0;
    const to = (all[9]?.ts ?? 0) as number;
    const slice = await replay.history("XAUUSD", "1m", from, to);
    expect(slice).toHaveLength(10);
    expect(await replay.history("BTCUSDT", "1m", 0, Number.MAX_SAFE_INTEGER)).toHaveLength(0);
  });
});
