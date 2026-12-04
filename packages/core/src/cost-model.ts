import type { ContractSpec } from "./contract-specs.js";

/**
 * Cost model — V11-5 §1 (D-3), dung chung cho backtest + paper.
 *
 * 3 chi phi, khong bia so:
 * - Spread: spread that tu provider (bid/ask) khi co; null khi khong
 *   co (Twelve Data Basic trial khong co bid/ask — v1.1 da chot spread
 *   = null, khong suy ra tu OHLC). Spread null -> chi phi spread = 0,
 *   kem dong gia dinh D-21 "không cộng spread (không có dữ liệu spread)".
 * - Slippage: nguoi dung cau hinh, don vi gia (vd. 0,10 USD cho
 *   XAUUSD). Mac dinh 0 (giong PaperBroker GD8).
 * - Fee: nguoi dung cau hinh, USD / 1 vong giao dich (vao + ra).
 *   Mac dinh 0 (khop feeUsd: 0 trong assumptions cua TradePlan V11-4b).
 *
 * KHONG co phi funding/overnight o V11-5 — bao cao ghi ro "chưa mô hình
 * hóa funding/overnight" thay vi bia so (them vao khi co spec broker that).
 *
 * Cach ap (§1.2 — 1 cong thuc duy nhat, 2 noi dung): gia nen la gia
 * mid/last; khi co spread, ask = mid + spread/2, bid = mid - spread/2.
 * - Vao BUY: fillEntry = nextPrice + slippage + spread/2 (spread null
 *   -> +0). SELL doi xung.
 * - Thoat o SL/TP (BUY): fillExit = level - slippage - spread/2 (thoat
 *   luon bat loi hon muc SL/TP — ban ra o bid). SELL doi xung.
 * - Thoat END: fillExit = lastClose ∓ slippage ∓ spread/2 (cung chieu
 *   bat loi).
 * - Fee: tru 1 lan feePerTrade (USD) khoi PnL tien cua lenh luc dong.
 *
 * PnL tien (dung cong thuc RiskGate, TC-31 da kiem 0,10 lot): so tick =
 * (gia ra - gia vao) / tickSize; pnlMoney = ticks x tickValue x volume.
 * R-multiple: pnlR = pnlMoney / riskAmount (null khi khong co
 * riskAmount > 0).
 *
 * Module thuan, deterministic, khong Date.now/Math.random, khong doc
 * Hub/store — chay duoc trong Node tren CI va trong browser.
 */

export type CostSide = "BUY" | "SELL";

export interface CostModel {
  /** Spread theo don vi gia; null = khong co du lieu spread (chi phi 0). */
  spread: number | null;
  /** Truot gia moi lenh, don vi gia (>= 0). */
  slippage: number;
  /** Phi USD / 1 vong giao dich (vao + ra), tru 1 lan luc dong (>= 0). */
  feePerTrade: number;
  version: "v11.5.0";
}

/** Mac dinh V11-5 (O-V11-5-1 da chot): spread null, slippage 0, fee 0. */
export const DEFAULT_COST_MODEL: CostModel = {
  spread: null,
  slippage: 0,
  feePerTrade: 0,
  version: "v11.5.0",
};

/** Cau D-21, dung khi spread null (ca cost model + TradePlan + journal). */
export const SPREAD_NOTE_NO_DATA = "không cộng spread (không có dữ liệu spread)";

/** Chi phi tien cua 1 vong giao dich (da quy ra account currency). */
export interface TradeCosts {
  /** Tien spread: spread x tickValue/tickSize x volume (0 khi spread null). */
  spreadCost: number;
  /** Tien truot gia: 2 x slippage x tickValue/tickSize x volume. */
  slippageCost: number;
  /** Phi: feePerTrade (1 lan / vong). */
  fee: number;
  /** Tong chi phi tien = spreadCost + slippageCost + fee. */
  total: number;
  /** Ghi chu spread: null khi co spread that; cau D-21 khi spread null. */
  spreadNote: string | null;
}

function reqNonNegativeFinite(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`[cost-model] ${name} phai la so huu han >= 0 (nhan duoc ${value})`);
  }
}

/** Kiem tra CostModel (gia tri nguoi dung nhap o UI buoc 9 phai qua ham nay). */
export function validateCostModel(model: CostModel): void {
  if (model.version !== "v11.5.0") {
    throw new RangeError(`[cost-model] version khong ho tro: ${String(model.version)}`);
  }
  if (model.spread !== null) reqNonNegativeFinite(model.spread, "spread");
  reqNonNegativeFinite(model.slippage, "slippage");
  reqNonNegativeFinite(model.feePerTrade, "feePerTrade");
}

function spreadHalf(model: CostModel): number {
  return model.spread === null ? 0 : model.spread / 2;
}

/**
 * Gia khop luc vao lenh (§1.2): BUY tra cao hon (ask + truot), SELL
 * tra thap hon (bid - truot). Spread null -> chi cong truot gia.
 */
export function applyEntryCost(side: CostSide, price: number, model: CostModel): number {
  validateCostModel(model);
  if (!Number.isFinite(price)) {
    throw new RangeError(`[cost-model] gia vao phai la so huu han (nhan duoc ${price})`);
  }
  const shift = model.slippage + spreadHalf(model);
  return side === "BUY" ? price + shift : price - shift;
}

/**
 * Gia khop luc thoat lenh (§1.2): BUY ban ra thap hon (bid - truot),
 * SELL mua vao cao hon (ask + truot). Dung cho ca thoat SL/TP lan END.
 */
export function applyExitCost(side: CostSide, price: number, model: CostModel): number {
  validateCostModel(model);
  if (!Number.isFinite(price)) {
    throw new RangeError(`[cost-model] gia thoat phai la so huu han (nhan duoc ${price})`);
  }
  const shift = model.slippage + spreadHalf(model);
  return side === "BUY" ? price - shift : price + shift;
}

function reqSpec(spec: ContractSpec): void {
  if (!Number.isFinite(spec.tickSize) || spec.tickSize <= 0) {
    throw new RangeError(`[cost-model] tickSize phai > 0 (nhan duoc ${spec.tickSize})`);
  }
  if (!Number.isFinite(spec.tickValue) || spec.tickValue <= 0) {
    throw new RangeError(`[cost-model] tickValue phai > 0 (nhan duoc ${spec.tickValue})`);
  }
}

function reqVolume(volume: number): void {
  if (!Number.isFinite(volume) || volume <= 0) {
    throw new RangeError(`[cost-model] volume phai > 0 (nhan duoc ${volume})`);
  }
}

/**
 * Breakdown chi phi tien cua 1 vong giao dich (§1.2):
 * - spread: ap 1 nua luc vao + 1 nua luc ra -> tong 1 x spread (gia).
 * - slippage: ap 1 lan luc vao + 1 lan luc ra -> tong 2 x slippage (gia).
 * - fee: 1 lan / vong.
 * Ca 3 quy ra tien theo tickValue/tickSize x volume (cong thuc RiskGate).
 * fillEntry/fillExit la gia khop DA ap chi phi — ham nhan chung de giu
 * dung chu ky §1.3 (va de caller truyen dung bo tham so cua 1 lenh);
 * cac thanh phan chi phi chi phu thuoc model + volume + spec, khong
 * phu thuoc gia khop cu the. Tra ve total = spreadCost + slippageCost
 * + fee — journal ghi fees = total nay, pnl = pnlGross - total (§8.1).
 */
export function computeTradeCosts(
  fillEntry: number,
  fillExit: number,
  _side: CostSide,
  volume: number,
  spec: ContractSpec,
  model: CostModel,
): TradeCosts {
  validateCostModel(model);
  if (!Number.isFinite(fillEntry) || !Number.isFinite(fillExit)) {
    throw new RangeError(
      `[cost-model] gia khop phai la so huu han (nhan duoc ${fillEntry} / ${fillExit})`,
    );
  }
  reqVolume(volume);
  reqSpec(spec);
  const perLot = (spec.tickValue / spec.tickSize) * volume;
  const spreadCost = (model.spread === null ? 0 : model.spread) * perLot;
  const slippageCost = 2 * model.slippage * perLot;
  const fee = model.feePerTrade;
  return {
    spreadCost,
    slippageCost,
    fee,
    total: spreadCost + slippageCost + fee,
    spreadNote: model.spread === null ? SPREAD_NOTE_NO_DATA : null,
  };
}

/**
 * PnL tien cua 1 lenh theo cong thuc RiskGate (§1.2): so tick =
 * (gia ra - gia vao) / tickSize (doi dau khi SELL); pnlMoney =
 * ticks x tickValue x volume. Gia vao/ra la gia khop DA ap chi phi —
 * pnl tra ve la pnl NET (da tru spread + slippage; fee tru rieng 1 lan
 * luc dong — xem computeTradeCosts).
 */
export function pnlMoney(
  fillEntry: number,
  fillExit: number,
  side: CostSide,
  volume: number,
  spec: ContractSpec,
): number {
  if (!Number.isFinite(fillEntry) || !Number.isFinite(fillExit)) {
    throw new RangeError(
      `[cost-model] gia khop phai la so huu han (nhan duoc ${fillEntry} / ${fillExit})`,
    );
  }
  reqVolume(volume);
  reqSpec(spec);
  const direction = side === "BUY" ? 1 : -1;
  const ticks = ((fillExit - fillEntry) / spec.tickSize) * direction;
  return ticks * spec.tickValue * volume;
}

/**
 * R-multiple: pnlMoney / riskAmount. null khi khong co riskAmount > 0
 * (vd. SPEC_MISSING — khong co size chinh xac nen khong co riskAmount).
 */
export function pnlR(pnlMoneyValue: number, riskAmount: number | null): number | null {
  if (!Number.isFinite(pnlMoneyValue)) {
    throw new RangeError(`[cost-model] pnlMoney phai la so huu han (nhan duoc ${pnlMoneyValue})`);
  }
  if (riskAmount === null || !(riskAmount > 0)) return null;
  return pnlMoneyValue / riskAmount;
}
