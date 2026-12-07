/**
 * LocalTransport — transport live qua EA local (S3, ADR-0052 §2).
 *
 * Noi chuyen voi Rust TCP server qua Mt5ServerPort (interface tiem
 * vao — desktop implement bang invoke/listen, test dung FakePort).
 * Transport KHONG biet Tauri, KHONG biet map symbol (service map
 * truoc khi gui — symbol day vao day DA LA broker symbol), KHONG
 * tu retry (chi REQUOTE duoc gui lai 1 lan SAU khi nguoi dung xac
 * nhan lai — o tang service/UI, khong phai o day).
 *
 * - Timeout 5s -> reject Mt5TimeoutError (service map thanh UNKNOWN).
 * - port.send reject EA_NOT_CONNECTED -> reject Mt5NotConnectedError
 *   (service map thanh UNKNOWN — da ghi SENDING, chua ro EA co nhan
 *   khong).
 * - Response ve sau khi da timeout: bo qua + ghi diagnostic
 *   kind "mt5-late-response" (khong doi trang thai intent).
 * - Idempotency: gui lai cung clientOrderId tra ket qua cu, khong
 *   gui broker lan 2 (cache + khoa in-flight cho 2 lan gui dong thoi).
 */

import type { IOrderTransport, OrderResult, TransportOrder } from "@goldpulse/execution";
import {
  createMt5Request,
  MT5_DEFAULT_TIMEOUT_MS,
  parseMt5Line,
  type BrokerAccountPayload,
  type BrokerDealPayload,
  type BrokerPositionPayload,
  type CloseResultPayload,
  type DealsPayload,
  type ModifyResultPayload,
  type Mt5RequestType,
  type OrderResultPayload,
  type PositionsPayload,
  type SymbolSpecPayload,
  type SymbolsPayload,
} from "./protocol.js";
import { orderResultFromOrderResultPayload } from "./retcodes.js";
import { parseMt5TradeMode } from "./trade-mode.js";

/** Do lech gia mac dinh khi gui lenh market (lat cat §2.4). */
export const MT5_DEFAULT_DEVIATION = 10;

/** Gioi han giu thong tin request da timeout (de nhan dien response muon). */
const LATE_RESPONSE_KEEP_MS = 60_000;

/**
 * Cong toi Rust TCP server — desktop implement bang invoke/listen;
 * test dung FakePort. Transport khong biet gi ve Tauri.
 */
export interface Mt5ServerPort {
  /** Gui 1 dong JSON toi EA. Reject EA_NOT_CONNECTED khi chua co EA noi. */
  send(line: string): Promise<void>;
  /** Dang ky nhan dong JSON tu EA. Tra ham huy dang ky. */
  onLine(cb: (line: string) => void): () => void;
  /** Trang thai ket noi hien tai (EA co dang noi khong). */
  isConnected(): boolean;
}

/** Het thoi gian cho EA tra loi — service map thanh UNKNOWN. */
export class Mt5TimeoutError extends Error {
  constructor(
    public readonly requestType: string,
    public readonly timeoutMs: number,
  ) {
    super(`Hết ${timeoutMs}ms chờ EA trả lời ${requestType} — trạng thái chưa xác định`);
    this.name = "Mt5TimeoutError";
  }
}

/** EA chua noi khi gui — service map thanh UNKNOWN. */
export class Mt5NotConnectedError extends Error {
  constructor() {
    super("EA chưa kết nối (EA_NOT_CONNECTED) — trạng thái chưa xác định");
    this.name = "Mt5NotConnectedError";
  }
}

/** Broker khong co symbol (GET_SYMBOL_SPEC tra found: false). */
export class Mt5SymbolNotFoundError extends Error {
  constructor(public readonly symbol: string) {
    super(`Broker không có symbol ${symbol} (SYMBOL_NOT_FOUND)`);
    this.name = "Mt5SymbolNotFoundError";
  }
}

export interface Mt5LateResponseDetail {
  id: string;
  clientOrderId: string | null;
  retcode: number | null;
  delayMs: number;
}

export type Mt5DiagnosticHandler = (entry: {
  kind: "mt5-late-response";
  detail: Mt5LateResponseDetail;
}) => void;

export interface LocalTransportOptions {
  /** Timeout 1 request (ms) — mac dinh 5000 (cau hinh duoc 3–10s o Settings). */
  timeoutMs?: number;
  /** Session token hien tai (frontend sinh, truyen cho Rust khi start server). */
  authToken?: string;
  /** Nhan diagnostic (response muon) — desktop ghi vao diagnostic_events (PR C). */
  onDiagnostic?: Mt5DiagnosticHandler;
  /** Dong ho (test tiem fake now). Mac dinh Date.now. */
  nowMs?: () => number;
}

/** Spec symbol broker (tu SYMBOL_SPEC — null = broker khong tra truong do). */
export interface BrokerSymbolSpec {
  symbol: string;
  digits: number | null;
  point: number | null;
  tickSize: number | null;
  tickValue: number | null;
  tickValueProfit: number | null;
  tickValueLoss: number | null;
  contractSize: number | null;
  volumeMin: number | null;
  volumeMax: number | null;
  volumeStep: number | null;
  stopsLevel: number | null;
  freezeLevel: number | null;
  tradeMode: string | null;
  currencyBase: string | null;
  currencyProfit: string | null;
  currencyMargin: string | null;
}

export type BrokerPosition = BrokerPositionPayload;
export type BrokerAccount = BrokerAccountPayload;
export type BrokerDeal = BrokerDealPayload;

export interface ClosePositionResult {
  ticket: string;
  retcode: number;
  retcodeText: string | null;
  closedVolume: number | null;
  price: number | null;
}

export interface ModifyOrderResult {
  ticket: string;
  retcode: number;
  retcodeText: string | null;
}

interface PendingRequest {
  resolve: (payload: unknown) => void;
  reject: (error: Error) => void;
}

interface TimedOutRequest {
  clientOrderId: string | null;
  timedOutAtMs: number;
}

function toMt5SendError(error: unknown): Error {
  if (error instanceof Mt5NotConnectedError) return error;
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("EA_NOT_CONNECTED")) return new Mt5NotConnectedError();
  return error instanceof Error ? error : new Error(message);
}

export class LocalTransport implements IOrderTransport {
  private readonly port: Mt5ServerPort;
  private readonly timeoutMs: number;
  private readonly onDiagnostic: Mt5DiagnosticHandler | undefined;
  private readonly nowMs: () => number;
  private readonly unsubscribe: () => void;
  private readonly pending = new Map<string, PendingRequest>();
  private readonly timedOut = new Map<string, TimedOutRequest>();
  private readonly orderResults = new Map<string, OrderResult>();
  private readonly inflightOrders = new Map<string, Promise<OrderResult>>();
  private authToken: string;

  constructor(port: Mt5ServerPort, opts: LocalTransportOptions = {}) {
    if (opts.timeoutMs !== undefined && opts.timeoutMs <= 0) {
      throw new Error(`timeoutMs phải > 0 (nhận ${opts.timeoutMs})`);
    }
    this.port = port;
    this.timeoutMs = opts.timeoutMs ?? MT5_DEFAULT_TIMEOUT_MS;
    this.authToken = opts.authToken ?? "";
    this.onDiagnostic = opts.onDiagnostic;
    this.nowMs = opts.nowMs ?? Date.now;
    this.unsubscribe = port.onLine((line) => this.handleLine(line));
  }

  /** Cap nhat session token moi sau khi server restart (Q-01 — PR C goi). */
  setAuthToken(token: string): void {
    this.authToken = token;
  }

  /** So request dang cho response (test + chan doan). */
  get pendingCount(): number {
    return this.pending.size;
  }

  /** Huy dang ky nhan dong tu port (dung khi huy transport). */
  dispose(): void {
    this.unsubscribe();
    for (const [, pending] of this.pending) {
      pending.reject(new Mt5NotConnectedError());
    }
    this.pending.clear();
  }

  async send(order: TransportOrder): Promise<OrderResult> {
    const cached = this.orderResults.get(order.clientOrderId);
    if (cached !== undefined) return { ...cached };
    const inflight = this.inflightOrders.get(order.clientOrderId);
    if (inflight !== undefined) return inflight;
    const promise = this.placeOrder(order).then(
      (result) => {
        this.orderResults.set(order.clientOrderId, { ...result });
        this.inflightOrders.delete(order.clientOrderId);
        return { ...result };
      },
      (error: unknown) => {
        this.inflightOrders.delete(order.clientOrderId);
        throw error;
      },
    );
    this.inflightOrders.set(order.clientOrderId, promise);
    return promise;
  }

  async getSymbolSpec(brokerSymbol: string): Promise<BrokerSymbolSpec> {
    const payload = await this.request<SymbolSpecPayload>("GET_SYMBOL_SPEC", {
      symbol: brokerSymbol,
    });
    if (!payload.found) {
      throw new Mt5SymbolNotFoundError(brokerSymbol);
    }
    return {
      symbol: payload.symbol,
      digits: payload.digits,
      point: payload.point,
      tickSize: payload.tickSize,
      tickValue: payload.tickValue,
      tickValueProfit: payload.tickValueProfit,
      tickValueLoss: payload.tickValueLoss,
      contractSize: payload.contractSize,
      volumeMin: payload.volumeMin,
      volumeMax: payload.volumeMax,
      volumeStep: payload.volumeStep,
      stopsLevel: payload.stopsLevel,
      freezeLevel: payload.freezeLevel,
      tradeMode: payload.tradeMode,
      currencyBase: payload.currencyBase,
      currencyProfit: payload.currencyProfit,
      currencyMargin: payload.currencyMargin,
    };
  }

  async getSymbols(): Promise<string[]> {
    const payload = await this.request<SymbolsPayload>("GET_SYMBOLS", {});
    return [...payload.symbols];
  }

  async getPositions(magic?: number): Promise<BrokerPosition[]> {
    const payload = await this.request<PositionsPayload>(
      "GET_POSITIONS",
      magic === undefined ? {} : { magic },
    );
    return [...payload.positions];
  }

  /**
   * GET_ACCOUNT — tra tradeMode tho da chuan hoa (0/1/2 hoac null).
   * Transport chi tra so tho, KHONG map thanh isDemo — service map
   * khi ghi account (delta is_demo, R3 07/12: 1 ham map dung chung).
   */
  async getAccount(): Promise<BrokerAccount> {
    const payload = await this.request<BrokerAccountPayload>("GET_ACCOUNT", {});
    return { ...payload, tradeMode: parseMt5TradeMode(payload.tradeMode) };
  }

  async closePosition(ticket: string, volume?: number): Promise<ClosePositionResult> {
    const payload = await this.request<CloseResultPayload>("CLOSE_POSITION", {
      ticket,
      volume: volume ?? null,
    });
    return {
      ticket: payload.ticket,
      retcode: payload.retcode,
      retcodeText: payload.retcodeText,
      closedVolume: payload.closedVolume,
      price: payload.price,
    };
  }

  async modifyOrder(
    ticket: string,
    stopLoss: number | null,
    takeProfit: number | null,
  ): Promise<ModifyOrderResult> {
    const payload = await this.request<ModifyResultPayload>("MODIFY_ORDER", {
      ticket,
      stopLoss,
      takeProfit,
    });
    return {
      ticket: payload.ticket,
      retcode: payload.retcode,
      retcodeText: payload.retcodeText,
    };
  }

  async getDeals(
    fromMs: number,
    toMs: number,
  ): Promise<{ deals: BrokerDeal[]; truncated: boolean }> {
    const payload = await this.request<DealsPayload>("GET_DEALS", {
      from: fromMs,
      to: toMs,
    });
    return { deals: [...payload.deals], truncated: payload.truncated };
  }

  private async placeOrder(order: TransportOrder): Promise<OrderResult> {
    const payload = await this.request<OrderResultPayload>("PLACE_ORDER", {
      clientOrderId: order.clientOrderId,
      symbol: order.symbol,
      side: order.side,
      volume: order.volume,
      orderType: "MARKET",
      stopLoss: order.stopLoss,
      takeProfit: order.takeProfit,
      deviation: MT5_DEFAULT_DEVIATION,
      magic: order.magic,
      // comment = clientOrderId; EA cat giu 31 ky tu dau (lat cat §6.4).
      comment: order.clientOrderId,
    });
    return orderResultFromOrderResultPayload(order, payload);
  }

  private request<TPayload>(
    type: Mt5RequestType,
    payload: Record<string, unknown>,
  ): Promise<TPayload> {
    const envelope = createMt5Request(type, this.authToken, payload);
    const line = JSON.stringify(envelope);
    return new Promise<TPayload>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(envelope.id);
        this.recordTimedOut(envelope.id, payload["clientOrderId"]);
        reject(new Mt5TimeoutError(type, this.timeoutMs));
      }, this.timeoutMs);
      this.pending.set(envelope.id, {
        resolve: (responsePayload: unknown) => {
          clearTimeout(timer);
          resolve(responsePayload as TPayload);
        },
        reject: (error: Error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      void this.port.send(line).catch((error: unknown) => {
        if (!this.pending.has(envelope.id)) return;
        this.pending.delete(envelope.id);
        clearTimeout(timer);
        reject(toMt5SendError(error));
      });
    });
  }

  private recordTimedOut(id: string, clientOrderId: unknown): void {
    const now = this.nowMs();
    for (const [oldId, old] of this.timedOut) {
      if (now - old.timedOutAtMs > LATE_RESPONSE_KEEP_MS) {
        this.timedOut.delete(oldId);
      }
    }
    this.timedOut.set(id, {
      clientOrderId: typeof clientOrderId === "string" ? clientOrderId : null,
      timedOutAtMs: now,
    });
  }

  private handleLine(line: string): void {
    const envelope = parseMt5Line(line);
    if (envelope === null) return;
    const pending = this.pending.get(envelope.id);
    if (pending !== undefined) {
      this.pending.delete(envelope.id);
      pending.resolve(envelope.payload);
      return;
    }
    // Response ve sau khi da timeout: bo qua + ghi diagnostic.
    // HELLO/BYE/ERROR khong co request doi: bo qua o transport (PR C xu ly HELLO).
    const timedOut = this.timedOut.get(envelope.id);
    if (timedOut === undefined) return;
    this.timedOut.delete(envelope.id);
    const payload = envelope.payload as { retcode?: unknown };
    this.onDiagnostic?.({
      kind: "mt5-late-response",
      detail: {
        id: envelope.id,
        clientOrderId: timedOut.clientOrderId,
        retcode: typeof payload.retcode === "number" ? payload.retcode : null,
        delayMs: this.nowMs() - timedOut.timedOutAtMs,
      },
    });
  }
}
