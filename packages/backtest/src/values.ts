import type { Candle, IndicatorDef } from "@goldpulse/core";
import type { AlertRule } from "@goldpulse/alerts";
import type { IndicatorValuesProvider } from "@goldpulse/alerts";
import type { IndicatorSnapshot } from "@goldpulse/alerts";
import { createIndicatorEngine, getDef } from "@goldpulse/indicators";
import type { IndicatorEngine } from "@goldpulse/indicators";

/**
 * Provider gia tri chi bao cho backtest (FR-18) — ban thu gon cua
 * AlertValuesProvider o apps/desktop/src/engine/engine.ts, dat trong
 * packages/backtest de runner chay duoc trong Node KHONG phu thuoc app.
 *
 * KHONG look-ahead: refresh() chi nhan cac nen toi thoi diem hien tai cua
 * mo phong (cac nen da dong + nen dang chay o dang partial, closed=false);
 * IndicatorEngine.advance() chi commit nen da dong, update() nen dang chay.
 * ATR(14) lay tu indicators["atr"].value, giong desktop (collectDefIds
 * luon them "atr").
 */

/** Cac defId can tinh cho 1 rule (tu ref "<defId>.<output>" + ATR). */
export function collectDefIds(rule: AlertRule): string[] {
  const out = new Set<string>(["atr"]);
  const collectRef = (ref: string): void => {
    const dot = ref.indexOf(".");
    if (dot > 0) out.add(ref.slice(0, dot));
  };
  for (const c of rule.conditions) {
    if (typeof c.left === "string") collectRef(c.left);
    if (typeof c.right === "string") collectRef(c.right);
  }
  if (rule.proximity) collectRef(rule.proximity.zone);
  if (rule.projected) {
    collectRef(rule.projected.left);
    collectRef(rule.projected.right);
  }
  return [...out];
}

export class BacktestValuesProvider implements IndicatorValuesProvider {
  private readonly engines = new Map<string, IndicatorEngine>();
  private readonly defIds: readonly string[];
  private readonly kept: IndicatorSnapshot = {};
  private lastIndicators: IndicatorSnapshot = {};
  private prevIndicators: IndicatorSnapshot = {};
  private lastPrice = 0;
  private prevPrice: number | null = null;
  private hasLast = false;

  constructor(rule: AlertRule) {
    this.defIds = collectDefIds(rule);
  }

  /**
   * Cap nhat snapshot tu cac nen toi hien tai + gia tick; goi truoc moi
   * onCandleUpdate/onCandleClose cua AlertEngine (giong desktop).
   */
  refresh(candles: readonly Candle[], price: number): void {
    const indicators = this.compute(candles);
    if (this.hasLast) {
      this.prevIndicators = this.lastIndicators;
      this.prevPrice = this.lastPrice;
    } else {
      this.prevIndicators = {};
      this.prevPrice = null;
      this.hasLast = true;
    }
    this.lastIndicators = indicators;
    this.lastPrice = price;
  }

  getSnapshot(): {
    indicators: IndicatorSnapshot;
    prevIndicators: IndicatorSnapshot;
    price: number;
    prevPrice: number | null;
    atr: number | null;
  } {
    return {
      indicators: this.lastIndicators,
      prevIndicators: this.prevIndicators,
      price: this.lastPrice,
      prevPrice: this.prevPrice,
      atr: this.lastIndicators["atr"]?.["value"] ?? null,
    };
  }

  private compute(candles: readonly Candle[]): IndicatorSnapshot {
    const out: IndicatorSnapshot = { ...this.kept };
    for (const defId of this.defIds) {
      const def = getDef(defId);
      if (!def) continue; // DefId la: evaluator giai null -> dieu kien false.
      const typedDef = def as unknown as IndicatorDef<Record<string, number | string>>;
      let engine = this.engines.get(defId);
      if (!engine) {
        engine = createIndicatorEngine(typedDef, { ...typedDef.defaults });
        this.engines.set(defId, engine);
      }
      const { points } = engine.advance(candles);
      const point = points[points.length - 1];
      const prev = this.kept[defId] ?? {};
      const values: Record<string, number | null> = { ...prev };
      if (point) {
        for (const [key, value] of Object.entries(point.values)) values[key] = value;
      }
      this.kept[defId] = values;
      out[defId] = values;
    }
    return out;
  }
}
