/**
 * Hoi quy: them Volume tren vang Live (XAUUSD M9, 1 pane, PAPER, chart
 * trong) lam sap cell (ErrorBoundary, Retry khong het).
 *
 * Nguyen nhan da tai hien bang lightweight-charts that (headless
 * Chromium, ban standalone development): volume vang Live co
 * volumeKind "unknown"/"none", v null/0 -> moi diem Volume null ->
 * histogram setData([]), duong SMA setData(toan whitespace). Series
 * neo crosshair cua pane la histogram rong do; moi lan chuot di tren
 * chart chinh, dong bo crosshair goi setCrosshairPosition(price, time,
 * anchor) va lightweight-charts nem Error "Value is null"
 * (ChartModel._internal_setAndSaveSyntheticPosition). Ca anchor line
 * toan whitespace cung nem tuong tu. setData/fitContent/update
 * whitespace thi khong nem.
 *
 * Test nay khoa 2 lop: (1) du lieu Volume vang M9 dung la toan null
 * (histogram rong, SMA whitespace, moc thoi gian tang nghiem ngat);
 * (2) safeSetCrosshairPosition nuot loi "Value is null" thay vi nem
 * len lam sap cell.
 */
import { describe, expect, it } from "vitest";
import type { IChartApi, ISeriesApi, Time } from "lightweight-charts";
import type { Candle } from "@goldpulse/core";
import { createIndicatorEngine, getDef, getIndicator } from "@goldpulse/indicators";
import { safeSetCrosshairPosition, toHistogramData, toLineData } from "./ChartCell.js";

/** Nen vang M9 Live: volumeKind unknown, v = 0 (Twelve Data khong co volume). */
function makeGoldM9Candles(n: number): Candle[] {
  const t0 = Date.UTC(2026, 11, 14, 0, 0, 0);
  const out: Candle[] = [];
  for (let i = 0; i < n; i++) {
    const p = 4200 + i * 0.1;
    out.push({
      ts: t0 + i * 9 * 60_000,
      o: p,
      h: p + 1,
      l: p - 1,
      c: p + 0.5,
      v: 0,
      volumeKind: "unknown",
      closed: i < n - 1,
    });
  }
  return out;
}

describe("Volume vang Live M9 — du lieu toan null", () => {
  it("histogram rong, SMA toan whitespace, thoi gian tang nghiem ngat", () => {
    const candles = makeGoldM9Candles(300);
    const meta = getIndicator("volume");
    const def = getDef("volume");
    expect(meta?.placement).toBe("pane");
    const engine = createIndicatorEngine(
      def as Parameters<typeof createIndicatorEngine>[0],
      meta?.defaults as Record<string, number | string>,
    );
    const { points } = engine.advance(candles);
    expect(points.length).toBe(300);
    expect(points.every((p) => p.values["value"] === null && p.values["sma"] === null)).toBe(true);
    // Dung du lieu ChartCell nap vao lightweight-charts:
    expect(toHistogramData(points, "value")).toEqual([]);
    const line = toLineData(points, "sma");
    expect(line.length).toBe(300);
    expect(line.every((d) => !("value" in d))).toBe(true);
    const times = line.map((d) => d.time as number);
    for (let i = 1; i < times.length; i++) {
      expect(times[i] as number).toBeGreaterThan(times[i - 1] as number);
    }
  });

  it("volumeKind none + v=0 cung toan null; tick moi khong nem", () => {
    const candles = makeGoldM9Candles(50).map((c) => ({ ...c, volumeKind: "none" as const }));
    const meta = getIndicator("volume");
    const def = getDef("volume");
    const engine = createIndicatorEngine(
      def as Parameters<typeof createIndicatorEngine>[0],
      meta?.defaults as Record<string, number | string>,
    );
    expect(engine.advance(candles).points.every((p) => p.values["value"] === null)).toBe(true);
    const last = candles[candles.length - 1] as Candle;
    const tick = [...candles.slice(0, -1), { ...last, c: last.c + 0.3 }];
    expect(() => engine.advance(tick)).not.toThrow();
  });
});

describe("safeSetCrosshairPosition — anchor rong khong lam sap cell", () => {
  const series = {} as ISeriesApi<"Histogram">;
  const time = 1_700_000_000 as Time;

  it("chart nem 'Value is null' (anchor histogram rong) -> tra false, khong nem", () => {
    const chart = {
      setCrosshairPosition: () => {
        throw new Error("Value is null");
      },
    } as unknown as IChartApi;
    expect(safeSetCrosshairPosition(chart, 4200, time, series)).toBe(false);
  });

  it("anchor co du lieu -> goi dung tham so, tra true", () => {
    const calls: unknown[][] = [];
    const chart = {
      setCrosshairPosition: (...args: unknown[]) => {
        calls.push(args);
      },
    } as unknown as IChartApi;
    expect(safeSetCrosshairPosition(chart, 4200, time, series)).toBe(true);
    expect(calls).toEqual([[4200, time, series]]);
  });
});
