/**
 * Trade Plan writer — V11-4b §5 (D-63).
 *
 * Ham thuan, deterministic: cung input -> cung output. KHONG doc
 * Hub/store, khong Date.now/Math.random. D-62: R:R chi kiem o CONFIRM —
 * writer luon tinh R:R that (ke ca < 1,5); Gate moi quyet dinh chan.
 *
 * Chi phi tinh theo DON VI GIA (price units), giong PaperBroker:
 * cost = (spread ?? 0) + slippage + 0 (phi = 0 o v1.x — khong co mo
 * hinh phi, ghi ro trong assumptions, khong bia).
 * - spread null -> 0 + ghi chu D-21 (spreadNote).
 * - spreadUsd = spread x contractSize khi co spec + spread; null neu
 *   thieu 1 trong 2. slippageUsd = slippage x contractSize khi co spec,
 *   neu khong thi gia tri gia goc (slippage mac dinh 0 nen goc nay
 *   thuc te khong xay ra — ghi lai de khoi quen).
 *
 * Size: tai su dung calcLot (RiskGate) — KHONG viet lai cong thuc size.
 * calcLot REJECT (vuot min/max lot) -> size null, sizeMissingReason
 * "SIZE_REJECTED" (them o V11-4b — lech §5.4, xem ADR-0049). Thieu spec
 * (SPEC_MISSING, D-20) -> size + riskAmount null, plan van co day du
 * Entry/SL/TP/R:R.
 *
 * Tra ve null khi khong tinh duoc SL/TP (atr14 null) — service chuyen
 * thanh NO_TRADE GATE_DATA. Thuc te khong xay ra o quyet dinh that:
 * warm-up 600 nen >> 15 nen can cho ATR14.
 */

import { calcLot, type SymbolSpec } from "@goldpulse/risk";
import type { ContractSpec } from "@goldpulse/core";
import type { TradePlan } from "./types.js";

/** Ghi chu D-21 (nguyen van thiet ke §5.4): spread null. */
export const SPREAD_MISSING_NOTE = "không cộng spread (không có dữ liệu spread)";

/** Buffer SL quanh muc invalidation: 0,5 x ATR14 (D-63). */
export const SL_BUFFER_ATR = 0.5;
/** SL fallback khi khong co vung: entry - 1,5 x ATR14 (D-63). */
export const SL_FALLBACK_ATR = 1.5;
/** TP1 fallback khi khong co khang cu/ho tro phia tren/duoi: entry +/- 2,0 x ATR14 (D-63). */
export const TP1_FALLBACK_ATR = 2.0;
/** TP2 = entry +/- 2 x (TP1 - entry) (D-63). */
export const TP2_MULTIPLIER = 2;
/** TP3 = entry +/- 3 x (TP1 - entry) (TPO, D-TPO-01 — nối tiếp thang TP2). */
export const TP3_MULTIPLIER = 3;

export interface TradePlanInput {
  decisionId: string;
  side: "BUY" | "SELL";
  /** PRE: gia live; CONFIRM: gia dong. */
  entry: number;
  /** ATR14 cua khung vao lenh; null -> khong lap duoc plan (tra null). */
  atr14: number | null;
  /**
   * Muc invalidation: BUY = day vung ho tro gan nhat; SELL = dinh vung
   * khang cu gan nhat; null = khong co vung (dung fallback ATR).
   */
  invalidation: number | null;
  /**
   * Muc TP1: BUY = khang cu gan nhat phia tren entry; SELL = ho tro gan
   * nhat phia duoi entry; null = khong co muc (dung fallback ATR).
   */
  nearestTarget: number | null;
  /** Moc het han: luc dong nen vao lenh tiep theo sau nen CONFIRM. */
  expiryTs: number;
  /** Spread theo don vi gia; null = khong co du lieu spread (D-21). */
  spread: number | null;
  /** Slippage theo don vi gia (mac dinh 0, theo PaperBroker). */
  slippage: number;
  /**
   * Spec hop dong DA KIEM TRA dung duoc (tuoi <= 7 ngay, da xac nhan
   * theo broker) — null = SPEC_MISSING (D-20): plan van co Entry/SL/
   * TP/R:R, chi an size + riskAmount.
   */
  spec: ContractSpec | null;
  /** Von cua tai khoan rui ro dang chon (USD). */
  equity: number;
  /** % von rui ro moi lenh (paper 0,005 — D-2). */
  riskPct: number;
  strategyVersion: string;
}

/** Chuyen ContractSpec (core) sang SymbolSpec (risk/calcLot). */
export function contractSpecToSymbolSpec(spec: ContractSpec): SymbolSpec {
  const digits = tickSizeDigits(spec.tickSize);
  return {
    symbol: spec.symbol,
    tickSize: spec.tickSize,
    tickValue: spec.tickValue,
    volumeMin: spec.volumeMin,
    volumeMax: spec.volumeMax,
    volumeStep: spec.volumeStep,
    digits,
    // stopsLevel: khong co du lieu broker — calcLot chi dung de kiem tra
    // SL du xa; 0 = khong kiem tra them o Trade Plan (RiskGate kiem tra
    // lai day du khi dat lenh that).
    stopsLevel: 0,
    contractSize: spec.contractSize,
  };
}

/** So chu so thap phan cua tickSize (0,01 -> 2; 0,1 -> 1; 1 -> 0). */
export function tickSizeDigits(tickSize: number): number {
  if (!Number.isFinite(tickSize) || tickSize <= 0) return 2;
  let digits = 0;
  let v = tickSize;
  while (v < 1 && digits < 10) {
    v *= 10;
    digits += 1;
  }
  return digits;
}

/**
 * Lap Trade Plan theo D-63. Tra null khi atr14 null (khong tinh duoc
 * SL/TP) — service chuyen thanh NO_TRADE GATE_DATA.
 */
export function buildTradePlan(input: TradePlanInput): TradePlan | null {
  const { side, entry, atr14, invalidation, nearestTarget } = input;
  if (atr14 === null || atr14 <= 0 || !Number.isFinite(entry) || !Number.isFinite(atr14)) {
    return null;
  }

  const isBuy = side === "BUY";
  const sign = isBuy ? 1 : -1;

  // SL (D-63): co vung -> invalidation +/- 0,5xATR; khong co -> entry -/+ 1,5xATR.
  const method: "zone" | "atr-fallback" = invalidation !== null ? "zone" : "atr-fallback";
  const sl =
    invalidation !== null
      ? invalidation - sign * SL_BUFFER_ATR * atr14
      : entry - sign * SL_FALLBACK_ATR * atr14;

  // TP1 (D-63): muc gan nhat phia tren/duoi; khong co -> entry +/- 2,0xATR.
  const tp1 = nearestTarget !== null ? nearestTarget : entry + sign * TP1_FALLBACK_ATR * atr14;
  // TP2 = entry +/- 2 x (TP1 - entry).
  const tp2 = entry + sign * TP2_MULTIPLIER * Math.abs(tp1 - entry);
  // TP3 = entry +/- 3 x (TP1 - entry) (TPO, D-TPO-01). TP1 fallback
  // (entry +/- 2,0xATR) thi TP3 = entry +/- 6,0xATR — cong thuc chung tu cho ra.
  const tp3 = entry + sign * TP3_MULTIPLIER * Math.abs(tp1 - entry);

  // R:R sau chi phi (don vi gia): (khoang lai - chi phi) / (khoang lo + chi phi).
  const cost = (input.spread ?? 0) + input.slippage;
  const winDist = Math.abs(tp1 - entry);
  const lossDist = Math.abs(entry - sl);
  const rr = lossDist > 0 ? (winDist - cost) / (lossDist + cost) : 0;

  // Size + riskAmount (D-20): thieu spec -> null, ly do SPEC_MISSING.
  let size: number | null = null;
  let riskAmount: number | null = null;
  let sizeMissingReason: TradePlan["sizeMissingReason"] = null;
  if (input.spec === null) {
    sizeMissingReason = "SPEC_MISSING";
  } else {
    riskAmount = input.equity * input.riskPct;
    const sized = calcLot({
      equity: input.equity,
      riskPct: input.riskPct,
      entryPrice: entry,
      stopLoss: sl,
      spec: contractSpecToSymbolSpec(input.spec),
      side,
    });
    if (sized.ok) {
      size = sized.lot;
    } else {
      // Co spec nhung calcLot tu choi (vuot min/max lot broker):
      // size null, ly do SIZE_REJECTED — khong phai SPEC_MISSING.
      sizeMissingReason = "SIZE_REJECTED";
    }
  }

  return {
    id: `plan-${input.decisionId}`,
    decisionId: input.decisionId,
    side,
    entry,
    sl,
    tp1,
    tp2,
    tp3,
    rr,
    riskAmount,
    size,
    sizeMissingReason,
    invalidation,
    expiryTs: input.expiryTs,
    assumptions: {
      spreadUsd:
        input.spread !== null && input.spec !== null
          ? input.spread * input.spec.contractSize
          : null,
      slippageUsd: input.spec !== null ? input.slippage * input.spec.contractSize : input.slippage,
      feeUsd: 0,
      method,
      spreadNote: input.spread === null ? SPREAD_MISSING_NOTE : null,
    },
    strategyVersion: input.strategyVersion,
  };
}
