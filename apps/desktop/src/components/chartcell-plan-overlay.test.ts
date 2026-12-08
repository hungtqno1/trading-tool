import { describe, expect, it } from "vitest";
import type { IPriceLine, ISeriesApi } from "lightweight-charts";
import {
  buildPlanMarkers,
  type PlanPriceLineSpec,
  buildPlanOverlayView,
  buildPlanPriceLines,
  buildTradePlanView,
  syncPlanPriceLines,
  toSeriesMarker,
} from "../engine/plan-overlay-view.js";
import type { TradePlan } from "@goldpulse/decision";

const T0 = 1_700_000_000_000;
const TF_MS = 15 * 60_000;

/**
 * TPO-13 — ChartCell overlay o tang logic (vitest chay node, khong
 * render React — nhu chartcell-indicator-draw.test.ts): dong bo price
 * line + marker qua ham thuan syncPlanPriceLines / buildPlanMarkers
 * (dung ham ChartCell goi). Phan render/effect do Founder kiem tay
 * tren .msi moi.
 *
 * Mock series dem so lan tao/xoa/cap nhat line — chung minh:
 * CONFIRM -> tao dung 5 line; goi lai cung spec -> khong tao lai
 * (khong tao moi giay); SL cham -> xoa du 5 line; expiry -> chi
 * applyOptions (doi mau/nhan Entry), khong tao lai.
 */

interface MockLine extends IPriceLine {
  price: number;
  color: string;
  title: string;
  applyCalls: { price: number; color: string; title: string }[];
}

type MockSeries = Pick<
  ISeriesApi<"Candlestick" | "Line">,
  "createPriceLine" | "removePriceLine"
> & {
  created: MockLine[];
  removed: MockLine[];
};

function mockSeries(): MockSeries {
  const created: MockLine[] = [];
  const removed: MockLine[] = [];
  const series = {
    created,
    removed,
    createPriceLine(options: { price: number; color: string; title?: string }): MockLine {
      const line = {
        price: options.price,
        color: options.color,
        title: options.title ?? "",
        applyCalls: [],
        applyOptions(next: { price: number; color: string; title: string }): void {
          line.price = next.price;
          line.color = next.color;
          line.title = next.title;
          line.applyCalls.push(next);
        },
      } as unknown as MockLine;
      created.push(line);
      return line;
    },
    removePriceLine(line: MockLine): void {
      removed.push(line);
    },
  } as unknown as MockSeries;
  return series;
}

function buyPlan(): TradePlan {
  return {
    id: "plan-dec-1",
    decisionId: "dec-1",
    side: "BUY",
    entry: 3650,
    sl: 3635,
    tp1: 3670,
    tp2: 3690,
    tp3: 3710,
    rr: 1.29,
    riskAmount: 50,
    size: 0.03,
    sizeMissingReason: null,
    invalidation: 3640,
    expiryTs: T0 + 60 * TF_MS,
    assumptions: { spreadUsd: 0.3, slippageUsd: 0, feeUsd: 0, method: "zone", spreadNote: null },
    strategyVersion: "v1.2.0",
  };
}

describe("ChartCell overlay — TPO-13 (mock ISeriesApi)", () => {
  it("CONFIRM -> tao 5 price line dung gia/nhan; goi lai cung spec -> khong tao lai", () => {
    const series = mockSeries();
    const current = new Map<PlanPriceLineSpec["level"], IPriceLine>();
    const view = buildTradePlanView(buyPlan(), T0, T0 + TF_MS, 0.01, "vi");
    const specs = buildPlanPriceLines(view);
    expect(specs).toHaveLength(5);
    syncPlanPriceLines(series, current, specs);
    expect(series.created).toHaveLength(5);
    expect(current.size).toBe(5);
    expect(series.created.map((l) => l.price)).toEqual([3650, 3635, 3670, 3690, 3710]);
    expect(series.created.map((l) => l.title)).toEqual([
      "Entry 3650.00",
      "SL 3635.00",
      "TP1 3670.00",
      "TP2 3690.00",
      "TP3 3710.00",
    ]);
    // Goi lai cung spec (nhu tick 1 giay cua engine) -> khong tao moi,
    // chi applyOptions len line cu.
    syncPlanPriceLines(series, current, specs);
    expect(series.created).toHaveLength(5);
    expect(series.removed).toHaveLength(0);
    for (const line of series.created) expect(line.applyCalls).toHaveLength(1);
  });

  it("SL cham (overlay null) -> xoa du 5 line; marker ★SL dung nen", () => {
    const series = mockSeries();
    const current = new Map<PlanPriceLineSpec["level"], IPriceLine>();
    const view = buildTradePlanView(buyPlan(), T0, T0 + TF_MS, 0.01, "vi");
    syncPlanPriceLines(series, current, buildPlanPriceLines(view));
    expect(current.size).toBe(5);
    syncPlanPriceLines(series, current, []);
    expect(current.size).toBe(0);
    expect(series.removed).toHaveLength(5);
    const markers = buildPlanMarkers(
      buyPlan(),
      T0,
      [
        { level: "TP1", hitCandleTs: T0 + TF_MS, hitPrice: 3670, ambiguous: false },
        { level: "SL", hitCandleTs: T0 + 2 * TF_MS, hitPrice: 3635, ambiguous: false },
      ],
      "vi",
    ).map((m) => toSeriesMarker(m));
    // Marker CONFIRM + ★TP1 + SL (ke hoach ket thuc thi overlay xoa ca
    // marker — o day kiem marker duoc tinh dung truoc khi xoa).
    expect(markers).toHaveLength(3);
    expect(markers[2]?.text).toBe("SL");
    expect(markers[2]?.position).toBe("belowBar");
    expect(markers[2]?.time).toBe((T0 + 2 * TF_MS) / 1000);
  });

  it("expiry -> Entry doi mau mo + nhan 'het han' bang applyOptions, khong tao lai line", () => {
    const series = mockSeries();
    const current = new Map<PlanPriceLineSpec["level"], IPriceLine>();
    const plan = buyPlan();
    const fresh = buildTradePlanView(plan, T0, T0 + TF_MS, 0.01, "vi");
    syncPlanPriceLines(series, current, buildPlanPriceLines(fresh));
    expect(series.created).toHaveLength(5);
    const expired = buildTradePlanView(plan, T0, plan.expiryTs + 1, 0.01, "vi");
    syncPlanPriceLines(series, current, buildPlanPriceLines(expired));
    expect(series.created).toHaveLength(5);
    expect(series.removed).toHaveLength(0);
    const entryLine = series.created[0];
    expect(entryLine?.color).toBe("rgba(41, 98, 255, 0.5)");
    expect(entryLine?.title).toBe("Entry (hết hạn vào lệnh)");
    expect(entryLine?.applyCalls).toHaveLength(1);
  });

  it("ke hoach cu (khong TP3) -> chi tao 4 line; overlay null -> khong line nao", () => {
    const series = mockSeries();
    const current = new Map<PlanPriceLineSpec["level"], IPriceLine>();
    const legacy = buildTradePlanView(buyPlan(), T0, T0 + TF_MS, 0.01, "vi", false);
    syncPlanPriceLines(series, current, buildPlanPriceLines(legacy));
    expect(series.created).toHaveLength(4);
    expect(series.created.map((l) => l.title)).toEqual([
      "Entry 3650.00",
      "SL 3635.00",
      "TP1 3670.00",
      "TP2 3690.00",
    ]);
    const empty = buildPlanOverlayView({
      overlay: null,
      stats: null,
      nowMs: T0,
      tickSize: 0.01,
      symbol: "XAUUSD",
      timeframe: "M15",
      lang: "vi",
    });
    expect(empty.plan).toBeNull();
    expect(empty.hitMarkers).toEqual([]);
  });
});
