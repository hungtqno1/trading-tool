/**
 * PositionTracker — GD8 S2 (R3 §2.8 dong bo vi the).
 *
 * Theo doi vi the mo tu ket qua khop (FILLED) va cap nhat lai/lo noi
 * theo gia live. KHONG tu dong vi the — chi mo tu fill, dong khi tang
 * service goi close() (tay / TP / SL / CLOSE_POSITION o S3).
 * Cong thuc PnL (R3 §3.2): profit = (gia - giaMo) x huong x volume /
 * tickSize x tickValue, huong BUY +1 / SELL -1.
 *
 * V11-5 §8.1 (Paper + Journal): close() nhan them tuy chon chi phi —
 * gia thoat ap applyExitCost, fee tru o luc dong, JournalTrade luon
 * net-of-cost (pnl = pnlMoney - fee, fees = tong chi phi). §8.3:
 * fillMeta giu decisionId + Trade Plan de tinh followedPlan luc dong.
 */

import { randomUuid } from "./client-order-id.js";
import type { SymbolSpec } from "@goldpulse/risk";
import { applyExitCost, computeTradeCosts, pnlMoney } from "@goldpulse/core";
import type { ContractSpec, CostModel } from "@goldpulse/core";
import { checkFollowedPlan, type TradePlanLike } from "./plan-adherence.js";
import {
  GOLD_PULSE_MAGIC,
  type ExecutionIntent,
  type JournalTrade,
  type Position,
} from "./types.js";

/** Ket qua khop truyen vao khi mo vi the. */
export interface FillInfo {
  ticket: string;
  fillPrice: number;
  filledAtMs: number;
}

/** Tuy chon chi phi luc dong lenh (V11-5 §8.1) — chi paper truyen vao. */
export interface CloseCostOptions {
  /** Cost model (slippage/fee/spread); mac dinh o tang service. */
  costModel: CostModel;
  /** Spec hop dong de doi ra tien; null = khong tinh duoc chi phi tien. */
  contractSpec: ContractSpec | null;
}

/** Meta cua Intent goc — Position khong luu (de khoi phuc sau restart). */
export interface FillMeta {
  riskAmount: number | null;
  isAdminTest: boolean;
  ruleId: string;
  /** Id quyet dinh CONFIRM sinh ra lenh nay; null = lenh tay / lenh canh bao. */
  decisionId?: string | null;
  /** Trade Plan D-63 (neu lenh xuat phat tu 1 CONFIRM) — de tinh followedPlan. */
  plan?: TradePlanLike | null;
}

export class PositionTracker {
  private readonly getSpec: (symbol: string) => SymbolSpec | null;
  private readonly open = new Map<string, Position>();
  private readonly closed: Position[] = [];
  /** riskAmount / isAdminTest / ruleId / decisionId / plan cua Intent goc — Position khong luu. */
  private readonly fillMeta = new Map<string, FillMeta>();

  constructor(getSpec: (symbol: string) => SymbolSpec | null) {
    this.getSpec = getSpec;
  }

  /**
   * Mo vi the tu ket qua khop. Lot lay tu intent.lot (RiskGate da tinh);
   * lot null/khong hop le -> throw (khong mo vi the volume 0).
   * Ticket trung (da co vi the mo) -> throw.
   * `plan` (tuy chon): Trade Plan D-63 cua CONFIRM sinh ra lenh — giu
   * trong fillMeta de close() tinh followedPlan (§8.3).
   */
  openFromFill(intent: ExecutionIntent, fill: FillInfo, plan?: TradePlanLike | null): Position {
    if (intent.lot === null || intent.lot <= 0) {
      throw new Error(`Không mở được vị thế: lot chưa có hoặc không hợp lệ (intent ${intent.id})`);
    }
    if (this.open.has(fill.ticket)) {
      throw new Error(`Vị thế đã tồn tại: ticket ${fill.ticket}`);
    }
    const position: Position = {
      ticket: fill.ticket,
      clientOrderId: intent.id,
      symbol: intent.symbol,
      side: intent.side,
      volume: intent.lot,
      priceOpen: fill.fillPrice,
      priceCurrent: fill.fillPrice,
      stopLoss: intent.stopLoss,
      takeProfit: intent.takeProfit,
      profit: 0,
      magic: GOLD_PULSE_MAGIC,
      isPaper: intent.isPaper,
      isExternal: false,
      openedAt: fill.filledAtMs,
      closedAt: null,
      updatedAt: fill.filledAtMs,
    };
    this.open.set(fill.ticket, position);
    this.fillMeta.set(fill.ticket, {
      riskAmount: intent.riskAmount,
      isAdminTest: intent.isAdminTest,
      ruleId: intent.ruleId,
      decisionId: intent.decisionId ?? null,
      plan: plan ?? null,
    });
    return { ...position };
  }

  /**
   * Cap nhat gia live cho moi vi the mo cua symbol: priceCurrent + profit
   * tinh lai theo SymbolSpec. Symbol chua co spec -> van cap nhat gia,
   * giu nguyen profit cu (khong doan tickSize/tickValue).
   */
  updatePrice(symbol: string, price: number): void {
    const spec = this.getSpec(symbol);
    for (const position of this.open.values()) {
      if (position.symbol !== symbol) continue;
      position.priceCurrent = price;
      if (spec !== null) {
        position.profit = calcProfit(position, price, spec);
      }
    }
  }

  /**
   * Dong vi the: tinh PnL chot tai `price`, chuyen sang danh sach da dong
   * va tra JournalTrade (pnl + pnlR = pnl / riskAmount neu riskAmount > 0).
   * Ticket khong co vi the mo -> null.
   *
   * V11-5 §8.1: khi truyen `costs` (paper), gia thoat = applyExitCost
   * (slippage + spread/2), fee tru o luc dong, JournalTrade luon
   * net-of-cost: pnl = pnlMoney(gia vao, gia thoat net) - fee,
   * fees = tong chi phi (spread + slippage + fee), exitPrice luu = gia
   * thoat net (nhat quan voi backtest). Slippage luc vao lenh da nam
   * trong gia khop cua PaperBroker — KHONG tru 2 lan (chi phi slippage
   * trong breakdown la tong tron vong, dung de bao cao).
   * Khong truyen `costs` (duong cu / MT5): giu hanh vi cu — pnl gop theo
   * calcProfit, fees = 0, exitPrice = gia truyen vao.
   * §8.3: followedPlan tinh tu plan trong fillMeta (null neu khong co plan).
   */
  close(
    ticket: string,
    price: number,
    closedAtMs: number,
    costs?: CloseCostOptions,
  ): { position: Position; journalTrade: JournalTrade } | null {
    const position = this.open.get(ticket);
    if (position === undefined) return null;
    const spec = this.getSpec(position.symbol);
    const meta = this.fillMeta.get(ticket);
    this.fillMeta.delete(ticket);

    // Gia thoat net + chi phi (§8.1) — chi khi co du spec de doi ra tien.
    let exitPrice = price;
    let profit: number;
    let fees = 0;
    let costsBreakdown: JournalTrade["costs"] = null;
    if (costs !== undefined && costs.contractSpec !== null) {
      exitPrice = applyExitCost(position.side, price, costs.costModel);
      const grossMoney = pnlMoney(
        position.priceOpen,
        exitPrice,
        position.side,
        position.volume,
        costs.contractSpec,
      );
      profit = grossMoney - costs.costModel.feePerTrade;
      const breakdown = computeTradeCosts(
        position.priceOpen,
        exitPrice,
        position.side,
        position.volume,
        costs.contractSpec,
        costs.costModel,
      );
      fees = breakdown.total;
      costsBreakdown = {
        spread: breakdown.spreadCost,
        slippage: breakdown.slippageCost,
        fee: breakdown.fee,
      };
    } else {
      profit = spec !== null ? calcProfit(position, price, spec) : position.profit;
    }
    position.priceCurrent = exitPrice;
    position.profit = profit;
    position.closedAt = closedAtMs;
    position.updatedAt = closedAtMs;
    this.open.delete(ticket);
    this.closed.push(position);

    const riskAmount = meta?.riskAmount ?? null;
    // §8.3: tuan thu plan — fillPrice = gia khop thuc te (priceOpen),
    // SL/TP = muc da dat luc mo lenh, volumeStep tu SymbolSpec.
    const adherence =
      meta?.plan !== null && meta?.plan !== undefined
        ? checkFollowedPlan(meta.plan, {
            fillPrice: position.priceOpen,
            stopLoss: position.stopLoss,
            takeProfit: position.takeProfit,
            volume: position.volume,
            volumeStep: spec?.volumeStep ?? 0,
          })
        : null;
    const journalTrade: JournalTrade = {
      id: `jt-${randomUuid()}`,
      clientOrderId: position.clientOrderId,
      ticket: position.ticket,
      symbol: position.symbol,
      side: position.side,
      entryTs: position.openedAt,
      exitTs: closedAtMs,
      entryPrice: position.priceOpen,
      exitPrice,
      volume: position.volume,
      pnl: profit,
      pnlR: riskAmount !== null && riskAmount > 0 ? profit / riskAmount : null,
      fees,
      decisionId: meta?.decisionId ?? null,
      costs: costsBreakdown,
      followedPlan: adherence === null ? null : adherence.followed,
      sl: position.stopLoss,
      tp: position.takeProfit,
      isPaper: position.isPaper,
      isAdminTest: meta?.isAdminTest ?? false,
      isExternal: position.isExternal,
      ruleId: meta?.ruleId ?? null,
      note:
        adherence !== null && !adherence.followed
          ? `Không theo plan: ${adherence.reasons.join("; ")}`
          : null,
      createdAt: closedAtMs,
    };
    return { position: { ...position }, journalTrade };
  }

  /**
   * Khoi phuc vi the dang mo tu DB (tang service goi luc khoi dong — R3
   * §10 NFR-E07: Orders/positions/journal khoi phuc tu SQLite). Chi dung
   * cho vi the chua dong (closedAt = null); vi the da dong khong khoi
   * phuc vao map mo (da co trong journal). Ticket da co -> tra ban sao
   * hien co (idempotent, khoi dong lai an toan). Meta goc (riskAmount /
   * isAdminTest / ruleId / decisionId / plan) lay tu Intent goc de close()
   * build JournalTrade dung; khong co meta thi pnlR = null, isAdminTest
   * = false, decisionId = null, followedPlan = null.
   */
  restorePosition(pos: Position, meta?: FillMeta): Position {
    const existing = this.open.get(pos.ticket);
    if (existing !== undefined) return { ...existing };
    if (pos.closedAt !== null) {
      throw new Error(`Không khôi phục được vị thế đã đóng: ticket ${pos.ticket}`);
    }
    this.open.set(pos.ticket, { ...pos });
    this.fillMeta.set(pos.ticket, {
      riskAmount: meta?.riskAmount ?? null,
      isAdminTest: meta?.isAdminTest ?? false,
      ruleId: meta?.ruleId ?? "",
      decisionId: meta?.decisionId ?? null,
      plan: meta?.plan ?? null,
    });
    return { ...pos };
  }

  /** Vi the dang mo (loc theo symbol neu co). Tra ban sao. */
  getOpen(symbol?: string): Position[] {
    const out: Position[] = [];
    for (const position of this.open.values()) {
      if (symbol === undefined || position.symbol === symbol) out.push({ ...position });
    }
    return out;
  }

  /** Vi the da dong. Tra ban sao. */
  getClosed(): Position[] {
    return this.closed.map((position) => ({ ...position }));
  }
}

/** PnL = (gia - giaMo) x huong x volume / tickSize x tickValue. */
function calcProfit(position: Position, price: number, spec: SymbolSpec): number {
  const direction = position.side === "BUY" ? 1 : -1;
  return (
    (((price - position.priceOpen) * direction * position.volume) / spec.tickSize) * spec.tickValue
  );
}
