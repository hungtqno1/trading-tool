import { describe, expect, it } from "vitest";
import { formatDemoDateLabel, parseCsvCandles } from "./demo-data.js";
import type { Candle } from "@goldpulse/core";

function candlesAt(ts: number): Candle[] {
  return [{ ts, o: 3660, h: 3660, l: 3660, c: 3660, v: 1, closed: true }];
}

describe("parseCsvCandles", () => {
  it("parse dung CSV hop le, bo header va dong trong", () => {
    const text = [
      "ts,open,high,low,close,volume",
      "1700000000000,100,101,99,100.5,10",
      "",
      "1700000060000,100.5,102,100,101,12",
    ].join("\n");
    const out = parseCsvCandles(text);
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual({
      ts: 1700000000000,
      o: 100,
      h: 101,
      l: 99,
      c: 100.5,
      v: 10,
      closed: true,
    });
    expect(out[1]?.ts).toBe(1700000060000);
  });

  it("dong thieu cot thi throw kem so dong", () => {
    const text = [
      "ts,open,high,low,close,volume",
      "1700000000000,100,101,99,100.5,10",
      "1700000060000,100.5,102,100",
    ].join("\n");
    expect(() => parseCsvCandles(text)).toThrow(/Dong 3/);
  });

  it("dong chua so khong hop le thi throw kem so dong", () => {
    const text = ["ts,open,high,low,close,volume", "1700000000000,100,101,99,abc,10"].join("\n");
    expect(() => parseCsvCandles(text)).toThrow(/Dong 2/);
  });
});

describe("formatDemoDateLabel — N1 (V11-4a)", () => {
  it("27/11/2026 -> en '27 Nov 2026', vi '27/11/2026'", () => {
    const candles = candlesAt(Date.UTC(2026, 10, 27, 12, 0, 0));
    expect(formatDemoDateLabel(candles, "en")).toBe(
      "DEMO — sample data from 27 Nov 2026, not live prices",
    );
    expect(formatDemoDateLabel(candles, "vi")).toBe(
      "DEMO — dữ liệu mẫu ngày 27/11/2026, không phải giá live",
    );
  });

  it("05/06/2026 -> en '5 Jun 2026' (khong doc nguoc ngay/thang), vi '05/06/2026'", () => {
    const candles = candlesAt(Date.UTC(2026, 5, 5, 12, 0, 0));
    expect(formatDemoDateLabel(candles, "en")).toBe(
      "DEMO — sample data from 5 Jun 2026, not live prices",
    );
    expect(formatDemoDateLabel(candles, "vi")).toBe(
      "DEMO — dữ liệu mẫu ngày 05/06/2026, không phải giá live",
    );
  });

  it("khong co nen -> ngay '—' ca hai ngon ngu", () => {
    expect(formatDemoDateLabel([], "en")).toBe("DEMO — sample data from —, not live prices");
    expect(formatDemoDateLabel([], "vi")).toBe("DEMO — dữ liệu mẫu ngày —, không phải giá live");
  });
});
