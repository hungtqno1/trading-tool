/**
 * PaperBroker — GD8 S2 (R3 §6.1 Paper mac dinh).
 *
 * Khop lenh MO PHONG tai gia tick cuoi cua GoldPulse + truot gia mo hinh
 * (mac dinh 0, cau hinh duoc trong Settings Paper). KHONG goi EA/broker/
 * MT5, khong ton tien that. Paper van chay qua day du RiskGate + hop
 * xac nhan nhu live — chi khac buoc khop cuoi.
 */

import { randomUuid } from "./client-order-id.js";
import type { IOrderTransport, TransportOrder } from "./transports.js";
import type { OrderResult } from "./types.js";

export interface PaperBrokerOptions {
  /** Gia tick cuoi cua GoldPulse cho symbol; null = khong co gia live. */
  getLastPrice: (symbol: string) => number | null;
  /** Truot gia mo hinh, don vi gia (mac dinh 0). */
  slippage?: number;
}

export class PaperBroker implements IOrderTransport {
  private readonly getLastPrice: (symbol: string) => number | null;
  private readonly slippage: number;
  private readonly results = new Map<string, OrderResult>();

  constructor(opts: PaperBrokerOptions) {
    this.getLastPrice = opts.getLastPrice;
    this.slippage = opts.slippage ?? 0;
  }

  async send(order: TransportOrder): Promise<OrderResult> {
    // Idempotency (R3 §2.5): gui lai cung clientOrderId tra ket qua cu,
    // KHONG khop them lan nua.
    const cached = this.results.get(order.clientOrderId);
    if (cached !== undefined) return { ...cached };

    const price = this.getLastPrice(order.symbol);
    if (price === null) {
      const rejected: OrderResult = {
        status: "REJECTED",
        ticket: null,
        fillPrice: null,
        volume: 0,
        reason: "Không có giá live cho symbol",
        // Paper khong phai ma broker that (S3 §4.1).
        retcode: null,
        retcodeText: null,
      };
      this.results.set(order.clientOrderId, { ...rejected });
      return { ...rejected };
    }

    // BUY khop cao hon gia tick (truot len), SELL khop thap hon (truot xuong).
    const fillPrice = order.side === "BUY" ? price + this.slippage : price - this.slippage;
    const filled: OrderResult = {
      status: "FILLED",
      ticket: `paper-${randomUuid()}`,
      fillPrice,
      volume: order.volume,
      reason: null,
      retcode: null,
      retcodeText: null,
    };
    this.results.set(order.clientOrderId, { ...filled });
    return { ...filled };
  }
}
