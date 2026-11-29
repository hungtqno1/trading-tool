import { describe, expect, it } from "vitest";
import { BinanceProvider } from "./binance.js";
import { TwelveDataProvider } from "./twelvedata.js";
import { AllTickProvider } from "./alltick.js";
import { OandaProvider } from "./oanda.js";
import { Mt5BridgeProvider } from "./mt5-bridge.js";
import type { IMarketDataProvider } from "@goldpulse/core";

/**
 * Providers — Giai doan 1: Binance + Twelve Data la adapter that
 * (test chi tiet bang mock nam o binance.test.ts / twelvedata.test.ts);
 * AllTick / OANDA / MT5 van la skeleton. Test ReplayProvider chi tiet
 * nam o replay.test.ts.
 */
describe("Providers — Giai doan 1", () => {
  it("Binance: khoi tao khong tham so, symbols() mac dinh co BTCUSDT", async () => {
    const binance = new BinanceProvider();
    expect(binance.id).toBe("binance");
    expect(await binance.symbols()).toContain("BTCUSDT");
    expect(binance.lastLatencyMs).toBe(0);
    expect(binance.lastTickAt).toBe(0);
  });

  it("TwelveData: khoi tao khong tham so; thieu key thi connect/history/serverTime/subscribe deu bao loi ro rang, khong goi mang", async () => {
    const td = new TwelveDataProvider();
    expect(td.id).toBe("twelvedata");
    expect(await td.symbols()).toContain("XAUUSD");
    await expect(td.connect()).rejects.toThrow("Chua cau hinh API key Twelve Data");
    await expect(td.history("XAUUSD", "1m", 0, 1)).rejects.toThrow(
      "Chua cau hinh API key Twelve Data",
    );
    await expect(td.serverTime()).rejects.toThrow("Chua cau hinh API key Twelve Data");
    expect(() => td.subscribe(["XAUUSD"], () => undefined)).toThrow(
      "Chua cau hinh API key Twelve Data",
    );
  });

  it("AllTick / OANDA / MT5 van la skeleton: moi phuong thuc mang deu nem 'not implemented in Phase 0'", async () => {
    const providers: IMarketDataProvider[] = [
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
});
