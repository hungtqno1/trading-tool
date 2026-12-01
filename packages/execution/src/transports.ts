/**
 * Transport gui lenh — GD8 S2 (R3 §2.2/§2.4).
 *
 * `IOrderTransport` la interface duy nhat OrderRouter goi: doi A -> B
 * (EA local / hosted REST) sau nay khong sua Execution/Risk. GD8 chi co
 * PaperBroker + FakeTransport (test) — KHONG co transport live, khong
 * EA, khong TCP, khong MT5.
 */

import type { OrderResult, OrderSide } from "./types.js";

/** 1 lenh market gui qua transport. Gia/lot da chuan hoa truoc khi gui. */
export interface TransportOrder {
  clientOrderId: string;
  symbol: string;
  side: OrderSide;
  volume: number;
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  magic: number;
}

/**
 * Gui 1 lenh market. Tra FILLED kem ticket + gia khop, hoac REJECTED kem
 * ly do. Gui lai cung clientOrderId PHAI tra ket qua cu (idempotency,
 * R3 §2.5) — khong gui broker lan 2.
 */
export interface IOrderTransport {
  send(order: TransportOrder): Promise<OrderResult>;
}

/**
 * Transport gia cho test: tra ket qua dinh san hoac ket qua do ham goi
 * lai quyet dinh. Ghi lai moi order da nhan qua `sentOrders`.
 * Idempotency: gui lai cung clientOrderId tra ket qua cu, khong ghi them.
 */
export class FakeTransport implements IOrderTransport {
  private readonly results = new Map<string, OrderResult>();
  private readonly orders: TransportOrder[] = [];
  private readonly resolveResult: OrderResult | ((order: TransportOrder) => OrderResult);

  constructor(resolveResult: OrderResult | ((order: TransportOrder) => OrderResult)) {
    this.resolveResult = resolveResult;
  }

  /** Moi order (khac clientOrderId) da nhan, theo thu tu gui. */
  get sentOrders(): readonly TransportOrder[] {
    return this.orders;
  }

  async send(order: TransportOrder): Promise<OrderResult> {
    const cached = this.results.get(order.clientOrderId);
    if (cached !== undefined) return { ...cached };
    const result =
      typeof this.resolveResult === "function"
        ? this.resolveResult(order)
        : { ...this.resolveResult };
    this.results.set(order.clientOrderId, { ...result });
    this.orders.push({ ...order });
    return { ...result };
  }
}
