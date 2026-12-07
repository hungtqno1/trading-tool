/**
 * OrderRouter — GD8 S2 (R3 §1 duong giao dich, §6.3 hop xac nhan) + S3
 * (ADR-0052 §4.2: them liveTransport tuy chon).
 *
 * Dinh tuyen lenh da xac nhan toi transport dung mode:
 * - PAPER -> PaperBroker (khop mo phong).
 * - LIVE -> liveTransport.send() khi co transport; khong co transport
 *   thi REJECTED sach, KHONG gui di dau (hanh vi GD8).
 *
 * QUY TAC AN TOAN (R3 §6.3, R7 kiem tra bang cach doc code): OrderRouter
 * .send() CHI duoc goi tu confirmIntent() cua tang service SAU KHI nguoi
 * dung bam "Xac nhan dat lenh" trong hop xac nhan. KHONG co duong nao tu
 * RiskGate PASS -> send() ma khong qua confirm; khong co flag/config/env
 * nao tat confirm cho live o GD8. Tang service do parent viet sau.
 * Router KHONG kiem unlock/EA/license — do la viec cua service truoc
 * khi tao Intent + truoc khi goi send(). Router chi dinh tuyen.
 * (MT5-14: paperTransport va liveTransport la 2 object khac nhau;
 * send() re nhanh theo intent.mode — doc code la thay.)
 */

import { GOLD_PULSE_MAGIC, type ExecutionIntent, type OrderResult } from "./types.js";
import type { IOrderTransport } from "./transports.js";

export interface OrderRouterDeps {
  paperTransport: IOrderTransport;
  /**
   * Transport live (LocalTransport -> EA). Tuy chon: khong co = hanh vi
   * GD8 (LIVE -> REJECTED). Paper KHONG BAO GIO goi transport nay.
   */
  liveTransport?: IOrderTransport;
}

export class OrderRouter {
  private readonly paperTransport: IOrderTransport;
  private readonly liveTransport: IOrderTransport | undefined;

  constructor(deps: OrderRouterDeps) {
    this.paperTransport = deps.paperTransport;
    this.liveTransport = deps.liveTransport;
  }

  /**
   * Gui lenh. Chi duoc goi khi intent.state === "SENDING" (da qua hop
   * xac nhan) — state khac -> throw. Paper -> paperTransport.send().
   * Live -> liveTransport.send() neu co; khong co -> REJECTED.
   * Symbol trong TransportOrder phai la broker symbol (service map
   * truoc khi goi — router khong biet map ton tai). Tham so
   * brokerSymbol (S3 §3.2): service truyen symbol broker da map;
   * khong truyen thi dung intent.symbol (Paper khong dung tham so nay).
   */
  async send(intent: ExecutionIntent, brokerSymbol?: string): Promise<OrderResult> {
    if (intent.state !== "SENDING") {
      throw new Error(
        `Chỉ được gửi lệnh từ trạng thái SENDING, intent ${intent.id} đang ở ${intent.state}`,
      );
    }
    if (intent.lot === null || intent.lot <= 0) {
      throw new Error(`Không gửi được lệnh: lot chưa có hoặc không hợp lệ (intent ${intent.id})`);
    }
    if (intent.mode === "LIVE") {
      if (this.liveTransport === undefined) {
        return {
          status: "REJECTED",
          ticket: null,
          fillPrice: null,
          volume: 0,
          reason: "Chưa hỗ trợ đặt lệnh Live ở GD8 — chỉ Paper.",
          retcode: null,
          retcodeText: null,
        };
      }
      return this.liveTransport.send({
        clientOrderId: intent.id,
        symbol: brokerSymbol ?? intent.symbol,
        side: intent.side,
        volume: intent.lot,
        entryPrice: intent.entryPrice,
        stopLoss: intent.stopLoss,
        takeProfit: intent.takeProfit,
        magic: GOLD_PULSE_MAGIC,
      });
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
