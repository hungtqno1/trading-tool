/**
 * Protocol message v1 App <-> EA — S3 (ADR-0052 §2.2).
 *
 * Envelope chung moi message 2 chieu: { protocol: 1, id, type, auth,
 * payload }. `id` = `req-<uuid v4>` (sinh o TS, duy nhat moi request);
 * EA tra lai dung `id` trong response de TS route. `auth` la session
 * token (frontend sinh, Rust chi so khop — KHONG ghi token vao log).
 * Logic thuan, test duoc trong Node (khong import React/Tauri/node:*).
 */

/** Phien ban protocol — EA lech version -> VERSION_MISMATCH. */
export const MT5_PROTOCOL_VERSION = 1;

/** Cong mac dinh Rust TCP server (127.0.0.1) — cau hinh duoc o MT5 Settings. */
export const MT5_DEFAULT_PORT = 17342;

/** Timeout mac dinh cho 1 request qua EA (ms) — cau hinh duoc 3–10s. */
export const MT5_DEFAULT_TIMEOUT_MS = 5000;

/** Loai message App -> EA (request). */
export type Mt5RequestType =
  | "PLACE_ORDER"
  | "GET_SYMBOL_SPEC"
  | "GET_SYMBOLS"
  | "GET_POSITIONS"
  | "GET_ACCOUNT"
  | "CLOSE_POSITION"
  | "MODIFY_ORDER"
  | "GET_DEALS";

/** Loai message EA -> App (response + su kien khong yeu cau). */
export type Mt5ResponseType =
  | "ORDER_RESULT"
  | "SYMBOL_SPEC"
  | "SYMBOLS"
  | "POSITIONS"
  | "ACCOUNT"
  | "CLOSE_RESULT"
  | "MODIFY_RESULT"
  | "DEALS"
  | "HELLO"
  | "BYE"
  | "ERROR";

export type Mt5MessageType = Mt5RequestType | Mt5ResponseType;

/** Envelope chung — moi dong JSON qua socket deu co dang nay. */
export interface Mt5Envelope<TPayload = Record<string, unknown>> {
  protocol: 1;
  id: string;
  type: string;
  auth: string;
  payload: TPayload;
}

/** UUID v4 (uu tien crypto.randomUUID; fallback nhu client-order-id). */
export function randomMt5Uuid(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj !== undefined && typeof cryptoObj.randomUUID === "function") {
    return cryptoObj.randomUUID();
  }
  const hex = (n: number): string => {
    let out = "";
    for (let i = 0; i < n; i += 1) {
      out += Math.floor(Math.random() * 16).toString(16);
    }
    return out;
  };
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${["8", "9", "a", "b"][Math.floor(Math.random() * 4)]}${hex(3)}-${hex(12)}`;
}

/** Id request duy nhat moi lan gui (doi moi lan gui lai — khac clientOrderId). */
export function createMt5RequestId(): string {
  return `req-${randomMt5Uuid()}`;
}

/** Dung 1 request moi (id moi, protocol 1, auth kem theo). */
export function createMt5Request<TPayload>(
  type: Mt5RequestType,
  auth: string,
  payload: TPayload,
): Mt5Envelope<TPayload> {
  return { protocol: 1, id: createMt5RequestId(), type, auth, payload };
}

/** Parse 1 dong JSON tu EA: tra envelope hop le, hoac null khi sai dang. */
export function parseMt5Line(line: string): Mt5Envelope | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line) as unknown;
  } catch {
    return null;
  }
  if (!isMt5Envelope(parsed)) return null;
  return parsed;
}

/** Type guard cho envelope (chi kiem dang khung, khong kiem noi dung lenh). */
export function isMt5Envelope(value: unknown): value is Mt5Envelope {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v["protocol"] === MT5_PROTOCOL_VERSION &&
    typeof v["id"] === "string" &&
    v["id"] !== "" &&
    typeof v["type"] === "string" &&
    v["type"] !== "" &&
    typeof v["auth"] === "string" &&
    typeof v["payload"] === "object" &&
    v["payload"] !== null
  );
}

// ------------------------------------------------------------- payloads

/** PLACE_ORDER — symbol DA LA broker symbol (service map truoc khi gui). */
export interface PlaceOrderPayload {
  clientOrderId: string;
  symbol: string;
  side: "BUY" | "SELL";
  volume: number;
  orderType: "MARKET";
  stopLoss: number | null;
  takeProfit: number | null;
  deviation: number;
  magic: number;
  comment: string;
}

/** ORDER_RESULT — ket qua PLACE_ORDER (retcodeText = ten ma + comment broker). */
export interface OrderResultPayload {
  clientOrderId: string;
  retcode: number;
  retcodeText: string | null;
  ticket: string | null;
  volume: number | null;
  price: number | null;
  bid: number | null;
  ask: number | null;
  comment: string | null;
}

/** GET_SYMBOL_SPEC / SYMBOL_SPEC — found false = broker khong co symbol. */
export interface SymbolSpecPayload {
  symbol: string;
  found: boolean;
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

export interface SymbolsPayload {
  symbols: string[];
}

export interface BrokerPositionPayload {
  ticket: string;
  symbol: string;
  type: "BUY" | "SELL";
  volume: number;
  priceOpen: number;
  priceCurrent: number;
  sl: number | null;
  tp: number | null;
  profit: number;
  magic: number;
  comment: string | null;
  time: number;
}

export interface PositionsPayload {
  positions: BrokerPositionPayload[];
}

export interface PositionsRequestPayload {
  magic?: number;
}

export interface BrokerAccountPayload {
  login: number;
  server: string;
  balance: number;
  equity: number;
  margin: number;
  freeMargin: number;
  profit: number;
  currency: string;
  leverage: number;
  /**
   * So nguyen tho ACCOUNT_TRADE_MODE (0 DEMO / 1 CONTEST / 2 REAL) —
   * nguon that lien tuc cho is_demo (§5.1, quyet R3 07/12, delta
   * is_demo tren PR C). Thieu / khong hop le -> parser coi la null
   * (chua biet, chan mo khoa) — khong bao gio mac dinh demo.
   */
  tradeMode?: number | null;
}

export interface ClosePositionRequestPayload {
  ticket: string;
  /** null/0 = dong toan bo; < volume vi the = dong 1 phan. */
  volume: number | null;
}

export interface CloseResultPayload {
  ticket: string;
  retcode: number;
  retcodeText: string | null;
  closedVolume: number | null;
  price: number | null;
}

export interface ModifyOrderRequestPayload {
  ticket: string;
  stopLoss: number | null;
  takeProfit: number | null;
}

export interface ModifyResultPayload {
  ticket: string;
  retcode: number;
  retcodeText: string | null;
}

export interface BrokerDealPayload {
  ticket: string;
  positionId: string;
  symbol: string;
  type: "BUY" | "SELL";
  volume: number;
  price: number;
  profit: number;
  magic: number;
  comment: string | null;
  time: number;
}

export interface DealsRequestPayload {
  from: number;
  to: number;
}

export interface DealsPayload {
  deals: BrokerDealPayload[];
  /** true khi cửa sổ còn deal BUY/SELL chưa trả (EA cắt ở 200 deal) — bước 7 phân trang khi true (thiết kế §2.2 hàng 8, §7.1; lệch PR B #4). */
  truncated: boolean;
}

/** HELLO — EA gui khi noi (khong phai response cua request nao). */
export interface HelloPayload {
  eaVersion: string;
  accountLogin: number;
  terminalBuild: number;
  port: number;
  /**
   * So nguyen tho ACCOUNT_TRADE_MODE (0 DEMO / 1 CONTEST / 2 REAL) —
   * registerAccount dung ngay luc noi (§5.1, quyet R3 07/12, delta
   * is_demo tren PR C). Thieu -> null (chua biet, chan mo khoa).
   */
  tradeMode?: number | null;
}

/** ERROR — Rust/EA bao loi khung (AUTH_FAILED / VERSION_MISMATCH / ALREADY_CONNECTED). */
export interface Mt5ErrorPayload {
  code: string;
  message: string;
}
