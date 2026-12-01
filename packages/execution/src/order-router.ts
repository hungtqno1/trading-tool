/**
 * OrderRouter — GD8 S2 (R3 §1 duong giao dich, §6.3 hop xac nhan).
 *
 * Dinh tuyen lenh da xac nhan toi transport dung mode:
 * - PAPER -> PaperBroker (khop mo phong).
 * - LIVE -> REJECTED sach, KHONG gui di dau (GD8 chua co transport live,
 *   khong EA/TCP/MT5). Live mo o S3 (GD9) sau khi demo pass + phe duyet.
 *
 * QUY TAC AN TOAN (R3 §6.3, R7 kiem tra bang cach doc code): OrderRouter
 * .send() CHI duoc goi tu confirmIntent() cua tang service SAU KHI nguoi
 * dung bam "Xac nhan dat lenh" trong hop xac nhan. KHONG co duong nao tu
 * RiskGate PASS -> send() ma khong qua confirm; khong co flag/config/env
 * nao tat confirm cho live o GD8. Tang service do parent viet sau.
 */

import { GOLD_PULSE_MAGIC, type ExecutionIntent, type OrderResult } from "./types.js";
import type { IOrderTransport } from "./transports.js";

export interface OrderRouterDeps {
  paperTransport: IOrderTransport;
}

export class OrderRouter {
  private readonly paperTransport: IOrderTransport;

  constructor(deps: OrderRouterDeps) {
    this.paperTransport = deps.paperTransport;
  }

  /**
   * Gui lenh. Chi duoc goi khi intent.state === "SENDING" (da qua hop
   * xac nhan) — state khac -> throw. Live -> REJECTED (khong goi
   * transport). Paper -> paperTransport.send().
   */
  async send(intent: ExecutionIntent): Promise<OrderResult> {
    if (intent.state !== "SENDING") {
      throw new Error(
        `Chỉ được gửi lệnh từ trạng thái SENDING, intent ${intent.id} đang ở ${intent.state}`,
      );
    }
    if (intent.mode === "LIVE") {
      return {
        status: "REJECTED",
        ticket: null,
        fillPrice: null,
        volume: 0,
        reason: "Chưa hỗ trợ đặt lệnh Live ở GD8 — chỉ Paper.",
      };
    }
    if (intent.lot === null || intent.lot <= 0) {
      throw new Error(`Không gửi được lệnh: lot chưa có hoặc không hợp lệ (intent ${intent.id})`);
    }
    return this.paperTransport.send({
      clientOrderId: intent.id,
      symbol: intent.symbol,
      side: intent.side,
      volume: intent.lot,
      entryPrice: intent.entryPrice,
      stopLoss: intent.stopLoss,
      takeProfit: intent.takeProfit,
      magic: GOLD_PULSE_MAGIC,
    });
  }
}
