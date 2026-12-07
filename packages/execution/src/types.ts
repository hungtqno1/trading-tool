/**
 * Kieu du lieu execution — GD8 S2 (Paper Execution + RiskGate + Journal).
 *
 * Theo R3 §2.5 (state machine), §5 (schema SQLite), §6.1/§6.4 (Paper mac
 * dinh, tach Paper/Live). Brief GD8 thang khi mau thuan voi R3.
 * Khong import React/Tauri — logic thuan, test duoc trong Node.
 */

/** Trang thai cua 1 ExecutionIntent (R3 §2.5; brief thang). */
export type IntentState =
  | "DRAFT"
  | "PENDING_RISK"
  | "AWAITING_CONFIRM"
  | "SENDING"
  | "SENT"
  | "FILLED"
  | "PARTIALLY_FILLED"
  | "REJECTED"
  | "EXPIRED"
  | "CANCELLED_BY_USER"
  | "UNKNOWN"
  | "CLOSED"
  | "PARTIALLY_CLOSED";

/** Che do giao dich: giay lap hoac tien that. GD8 chi lam PAPER. */
export type ExecutionMode = "PAPER" | "LIVE";

/** Huong lenh. */
export type OrderSide = "BUY" | "SELL";

/**
 * Y dinh dat lenh. `id` CHINH LA `clientOrderId` (`gp-<uuid>-<seq>`) —
 * sinh 1 lan, retry dung lai id cu (R3 §2.5 idempotency).
 */
export interface ExecutionIntent {
  /** Cung la clientOrderId, duy nhat cho moi Intent. */
  id: string;
  ruleId: string;
  alertEventId: string | null;
  symbol: string;
  side: OrderSide;
  mode: ExecutionMode;
  state: IntentState;
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  lot: number | null;
  riskAmount: number | null;
  riskPct: number | null;
  retcode: number | null;
  brokerTicket: string | null;
  fillPrice: number | null;
  rejectCode: string | null;
  rejectReason: string | null;
  /** Id quyet dinh CONFIRM sinh ra lenh nay (V11-5 §8.3); null = lenh tay / lenh canh bao. */
  decisionId?: string | null;
  isPaper: boolean;
  isAdminTest: boolean;
  createdAt: number;
  updatedAt: number;
}

/** 1 buoc chuyen trang thai cua Intent — audit log (ghi moi lan doi state). */
export interface OrderEvent {
  id: string;
  intentId: string;
  fromState: IntentState | null;
  toState: IntentState;
  ts: number;
  reason: string | null;
  actor: string;
}

/** Vi the dang mo (tu MT5 dong bo hoac PaperBroker) hoac da dong. */
export interface Position {
  /** Ticket broker, hoac `paper-<uuid>` cho Paper. */
  ticket: string;
  clientOrderId: string;
  symbol: string;
  side: OrderSide;
  volume: number;
  priceOpen: number;
  priceCurrent: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  /** Lai/lo dang noi (tien tai khoan), tinh theo SymbolSpec. */
  profit: number;
  magic: number;
  isPaper: boolean;
  /** true = lenh tay (magic khac), chi hien thi, khong quan ly. */
  isExternal: boolean;
  openedAt: number;
  closedAt: number | null;
  updatedAt: number;
}

/** 1 giao dich da dong trong nhat ky — co so tinh win rate / profit factor. */
export interface JournalTrade {
  id: string;
  clientOrderId: string | null;
  ticket: string | null;
  symbol: string;
  side: OrderSide;
  entryTs: number;
  exitTs: number | null;
  entryPrice: number;
  exitPrice: number | null;
  volume: number;
  pnl: number | null;
  /** PnL / riskAmount (R-multiple); null khi khong co riskAmount > 0. */
  pnlR: number | null;
  /** Tong chi phi net-of-cost (spread + slippage + fee, don vi tien) — bang `fees`. */
  fees: number;
  /** Id quyet dinh CONFIRM sinh ra lenh nay (V11-5 §8.2); null = lenh tay / lenh cu. */
  decisionId?: string | null;
  /** Chi phi phan tach theo tien (spread/slippage/fee); null khi chua co du lieu chi phi. */
  costs?: { spread: number; slippage: number; fee: number } | null;
  /**
   * Co tuan thu Trade Plan khong (V11-5 §8.3): true/false khi co plan;
   * null khi khong co plan (lenh tay / lenh cu) — null KHONG phai ket luan.
   */
  followedPlan?: boolean | null;
  sl: number | null;
  tp: number | null;
  isPaper: boolean;
  isAdminTest: boolean;
  isExternal: boolean;
  ruleId: string | null;
  note: string | null;
  createdAt: number;
}

/**
 * Ket qua gui lenh qua 1 transport (PaperBroker / FakeTransport / EA sau nay).
 *
 * S3 (ADR-0052, §4.1): mo rong them 2 trang thai + retcode. PaperBroker /
 * FakeTransport tiep tuc tra FILLED / REJECTED voi retcode null (khong
 * phai ma broker that); service gan RETCODE_DONE (10009) cho FILLED
 * Paper o confirmIntent nhu cu. Live: retcode/retcodeText la ma that
 * tu broker (LocalTransport map theo bang §2.4).
 */
export interface OrderResult {
  status: "FILLED" | "PARTIALLY_FILLED" | "REJECTED" | "UNKNOWN";
  ticket: string | null;
  fillPrice: number | null;
  /** Volume da khop (PARTIALLY_FILLED: phan da khop; REJECTED/UNKNOWN: 0). */
  volume: number;
  /** Ly do tu choi / dien giai (live: dien giai tieng Viet + comment broker). */
  reason: string | null;
  /** Ma MQL5 (10009...) — null khi khong phai ma broker that (Paper). */
  retcode: number | null;
  /** Ten ma + comment broker (vd. "TRADE_RETCODE_REQUOTE — ...") — null khi khong co. */
  retcodeText: string | null;
  /**
   * Gia BID/ASK broker luc tra ket qua (chi live, tu ORDER_RESULT cua
   * EA; Paper khong co). S3 PR C dung cho retry REQUOTE: gia moi de
   * xac nhan lai = ask (BUY) / bid (SELL). Tuy chon de khong pha cac
   * transport cu (PaperBroker/FakeTransport khong tra 2 truong nay).
   */
  bid?: number | null;
  ask?: number | null;
}

/** Thong ke nhat ky — LUON tinh rieng Paper/Live, khong tron (R3 §6.4). */
export interface JournalStats {
  /** Tong so giao dich dua vao thong ke. */
  count: number;
  wins: number;
  losses: number;
  /** wins / so giao dich co pnl (null neu khong co giao dich nao co pnl). */
  winRate: number | null;
  /** grossWin / grossLoss (null neu khong co pnl; Infinity neu chi co win). */
  profitFactor: number | null;
  totalPnl: number;
  totalPnlR: number;
  /** Trung binh pnl cua lenh thang (null neu khong co lenh thang). */
  avgWin: number | null;
  /** Trung binh DO LON pnl cua lenh thua, so duong (null neu khong co lenh thua). */
  avgLoss: number | null;
}

/** Magic number gan lenh cua GoldPulse — phan biet lenh app voi lenh tay. */
export const GOLD_PULSE_MAGIC = 20261130;

/** Hop xac nhan het han sau 30 s khong bam (R3 §6.3). */
export const CONFIRM_TIMEOUT_MS = 30_000;
