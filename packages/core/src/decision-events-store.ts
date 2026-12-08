/**
 * Store cho decision_events + trade_plans — V11-4b §4/§5.
 *
 * Dat o packages/core (cung cho voi ContractSpecStore/CreditUsageStore)
 * de tranh phu thuoc vong: packages/decision phu thuoc core, core KHONG
 * duoc phu thuoc decision. Vi vay record dung kieu don gian (string /
 * number) thay vi kieu Decision/TradePlan cua decision package — service
 * o decision package chuyen doi khi ghi (TradePlan tuong thich cau truc
 * voi TradePlanRecord).
 *
 * Quy tac ghi (service dam bao, xem decision-service.ts):
 * - 1 record moi lan chuyen trang thai (PRE/CONFIRM/CANCEL) + 1 record
 *   moi nen dong cua khung vao lenh (khi service chay o nen dong do).
 * - reasons[0] = loai su kien ("PRE" | "CONFIRM" | "CANCEL" | "CLOSE"),
 *   cac phan tu sau la ma ly do cua Gate ("MTF_CONFLICT", "GATE_DATA",
 *   "RISK_DAILY_LOSS", "SCORE_DROP", "RR_FAILED", ...). Luu DB duoi
 *   dang reasons_json (JSON array).
 * - buy_score/sell_score la NOT NULL trong schema G1: service luon
 *   dien diem — diem da chan tran cua Gate khi Gate vuot cong 3,
 *   neu khong thi diem tho tu ScoreCalculator (xac dinh, cung
 *   ScoreCalculator o ca 2 phia so khop TC-36 o V11-5). Cot decision
 *   + reasons cho biet co phai quyet dinh giao dich hay khong.
 *
 * trade_plans: bang G1 khong co cot side/invalidation/strategyVersion
 * — 3 truong nay duoc dong goi vao entry_json dang JSON
 * {price, side, invalidation, strategyVersion}. Dong cu (neu co)
 * chi co so tho trong entry_json se bi bo qua khi doc (tra null),
 * khong doan side.
 */

export interface DecisionEventRecord {
  id: string;
  symbol: string;
  /** Khung vao lenh, vd. "M15". */
  timeframe: string;
  /** Epoch ms: PRE/CONFIRM/CANCEL = luc su kien; CLOSE = luc dong nen. */
  ts: number;
  /** "BUY" | "SELL" | "WAIT" | "NO_TRADE" | "INSUFFICIENT_DATA". */
  decision: string;
  buyScore: number;
  sellScore: number;
  /** Regime khung vao lenh ("UPTREND" | "DOWNTREND" | "RANGE" | ...). */
  regime: string;
  /** reasons[0] = loai su kien (PRE/CONFIRM/CANCEL/CLOSE). */
  reasons: string[];
  strategyVersion: string;
  dataSnapshotId: string | null;
}

export interface TradePlanRecord {
  id: string;
  decisionId: string;
  side: string;
  entry: number;
  sl: number;
  tp1: number;
  tp2: number;
  /** TP3 (TPO, D-TPO-01); null voi ke hoach cu truoc TPO (doc tu DB). */
  tp3: number | null;
  rr: number;
  riskAmount: number | null;
  size: number | null;
  sizeMissingReason: string | null;
  invalidation: number | null;
  expiryTs: number;
  assumptions: {
    spreadUsd: number | null;
    slippageUsd: number;
    feeUsd: number;
    method: string;
    spreadNote: string | null;
  };
  strategyVersion: string;
}

export interface DecisionEventsStore {
  saveDecisionEvent(record: DecisionEventRecord): void;
  listDecisionEvents(symbol: string, fromTs: number, toTs: number): DecisionEventRecord[];
  saveTradePlan(plan: TradePlanRecord): void;
  getTradePlan(id: string): TradePlanRecord | null;
  listTradePlansByDecision(decisionId: string): TradePlanRecord[];
  /** TPO §3.3: ghi su kien cham muc (upsert theo id — ghi trung an toan). */
  savePlanHitEvent(record: PlanHitEventRecord): void;
  /** TPO §3.3: cac su kien cham cua 1 ke hoach (tang dan theo hitCandleTs). */
  listPlanHitEvents(planId: string): PlanHitEventRecord[];
}

/**
 * Su kien cham muc Trade Plan (TPO §3.3) — bang plan_hit_events.
 * Append-only: moi muc chi ghi 1 lan (cham dau tien); ket qua cua
 * ke hoach suy ra luc doc tu cac su kien (khong co cot outcome).
 */
export interface PlanHitEventRecord {
  /** `${planId}|${level}` — duy nhat moi muc / ke hoach. */
  id: string;
  planId: string;
  decisionId: string;
  symbol: string;
  /** Khung vao lenh, vd. "M15". */
  timeframe: string;
  /** "TP1" | "TP2" | "TP3" | "SL". */
  level: string;
  /** ts nen dong da cham (moc mo nen, ms). */
  hitCandleTs: number;
  /** Gia cham: high (TP) / low (SL) cua nen cham. */
  hitPrice: number;
  /** true khi nen cham ca SL va TP (SL-first — D-TPO-03). */
  ambiguous: boolean;
  /** Moc ghi su kien (ms). */
  createdAt: number;
}

/** id su kien cham: `${planId}|${level}`. */
export function planHitEventId(planId: string, level: string): string {
  return `${planId}|${level}`;
}

/** id record: `${symbol}|${timeframe}|${ts}|${kind}` — duy nhat moi nen + moi su kien. */
export function decisionEventId(
  symbol: string,
  timeframe: string,
  ts: number,
  kind: string,
): string {
  return `${symbol}|${timeframe}|${ts}|${kind}`;
}

/** Store in-memory — dung cho test + desktop khi chua mo SQLite. */
export class InMemoryDecisionEventsStore implements DecisionEventsStore {
  private readonly events: DecisionEventRecord[] = [];
  private readonly plans = new Map<string, TradePlanRecord>();
  private readonly hitEvents = new Map<string, PlanHitEventRecord>();

  saveDecisionEvent(record: DecisionEventRecord): void {
    const i = this.events.findIndex((e) => e.id === record.id);
    if (i >= 0) this.events[i] = record;
    else this.events.push(record);
  }

  listDecisionEvents(symbol: string, fromTs: number, toTs: number): DecisionEventRecord[] {
    return this.events
      .filter((e) => e.symbol === symbol && e.ts >= fromTs && e.ts <= toTs)
      .sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id));
  }

  saveTradePlan(plan: TradePlanRecord): void {
    this.plans.set(plan.id, plan);
  }

  getTradePlan(id: string): TradePlanRecord | null {
    return this.plans.get(id) ?? null;
  }

  listTradePlansByDecision(decisionId: string): TradePlanRecord[] {
    return [...this.plans.values()].filter((p) => p.decisionId === decisionId);
  }

  savePlanHitEvent(record: PlanHitEventRecord): void {
    this.hitEvents.set(record.id, record);
  }

  listPlanHitEvents(planId: string): PlanHitEventRecord[] {
    return [...this.hitEvents.values()]
      .filter((e) => e.planId === planId)
      .sort((a, b) => a.hitCandleTs - b.hitCandleTs || a.id.localeCompare(b.id));
  }
}
