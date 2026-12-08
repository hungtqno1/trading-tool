import { isValidDataQuality, type DataQuality } from "@goldpulse/core";
import { isRegime, type Regime } from "@goldpulse/regime";

/**
 * Contract Decision — V11-0 (thiet ke R3 §1.2, doc v1.1 §B/§C),
 * cap nhat V11-4b (ADR-0049, D-16/D-56).
 *
 * Chi dinh nghia KIEU + validate o V11-0. Logic scoring, Decision
 * Gate, giai thich thuoc V11-4 — khong co o day.
 *
 * QUY TAC QUAN TRONG (doc §C, §L): score KHONG PHAI xac suat
 * thang — moi UI/report dung DecisionSnapshot phai ghi ro day la
 * diem phu hop tin hieu (0-100), khong bao gio viet "chac thang"
 * hay "dam bao loi nhuan".
 *
 * D-16 (V11-4b): bo `dataQuality` khoi ScoreBreakdown (6 nhom).
 * Data quality khong bien mat — no chuyen thanh cong chan o
 * Decision Gate (du lieu loi/stale/gap/provider down -> NO TRADE).
 */

/** Ket qua quyet dinh: mua / ban / cho / khong giao dich / chua du du lieu. */
export type Decision = "BUY" | "SELL" | "WAIT" | "NO_TRADE" | "INSUFFICIENT_DATA";

/** Tat ca gia tri Decision hop le (dung de validate chuoi tu DB). */
export const DECISIONS: readonly Decision[] = [
  "BUY",
  "SELL",
  "WAIT",
  "NO_TRADE",
  "INSUFFICIENT_DATA",
];

/** Type guard: true khi value la 1 trong 5 quyet dinh hop le. */
export function isDecision(value: unknown): value is Decision {
  return (
    value === "BUY" ||
    value === "SELL" ||
    value === "WAIT" ||
    value === "NO_TRADE" ||
    value === "INSUFFICIENT_DATA"
  );
}

/**
 * Diem thanh phan theo nhom (moi nhom 0-100). BUY va SELL co
 * breakdown doc lap (tinh rieng, khong phai 100 - nhau).
 * V11-4b (D-16): 6 nhom — dataQuality da bo.
 */
export interface ScoreBreakdown {
  trend: number;
  momentum: number;
  volume: number;
  structure: number;
  volatility: number;
  mtf: number;
}

/** Cac nhom diem (D-16: 6 nhom, khong co dataQuality). */
export const SCORE_GROUPS: readonly (keyof ScoreBreakdown)[] = [
  "trend",
  "momentum",
  "volume",
  "structure",
  "volatility",
  "mtf",
];

/** Kiem tra cau truc ScoreBreakdown: du 6 nhom, moi nhom la so huu han 0-100. */
export function isValidScoreBreakdown(value: unknown): value is ScoreBreakdown {
  if (typeof value !== "object" || value === null) return false;
  const b = value as Record<string, unknown>;
  for (const key of SCORE_GROUPS) {
    const v = b[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 100) return false;
  }
  return true;
}

/**
 * Anh chup 1 quyet dinh (luu vao decision_events de truy vet,
 * NFR-13). `strategyVersion` la version cua strategy_configs tai
 * thoi diem phat; `dataSnapshotId` tro toi market_snapshots.id.
 */
export interface DecisionSnapshot {
  id: string;
  symbol: string;
  timeframe: string;
  /** Epoch ms — moc dong nen / moc phat quyet dinh. */
  ts: number;
  decision: Decision;
  /** Diem BUY 0-100 (doc lap voi SELL). KHONG PHAI xac suat thang. */
  buyScore: number;
  /** Diem SELL 0-100 (doc lap voi BUY). KHONG PHAI xac suat thang. */
  sellScore: number;
  breakdownBuy: ScoreBreakdown;
  breakdownSell: ScoreBreakdown;
  regime: Regime;
  /** Do tin cay cua regime 0-100; null khi khong xac dinh duoc. */
  regimeConfidence: number | null;
  reasonsFor: string[];
  reasonsAgainst: string[];
  /** Dieu kien lam setup mat hieu luc; null khi khong co. */
  invalidation: string | null;
  /** strategy_configs.version tai thoi diem phat. */
  strategyVersion: string;
  /** -> market_snapshots.id (du lieu dung de ra quyet dinh). */
  dataSnapshotId: string;
  quality: DataQuality;
}

/** Kiem tra cau truc DecisionSnapshot (dung khi doc tu decision_events). */
export function isValidDecisionSnapshot(value: unknown): value is DecisionSnapshot {
  if (typeof value !== "object" || value === null) return false;
  const s = value as Record<string, unknown>;
  if (
    typeof s["id"] !== "string" ||
    s["id"] === "" ||
    typeof s["symbol"] !== "string" ||
    s["symbol"] === "" ||
    typeof s["timeframe"] !== "string" ||
    s["timeframe"] === "" ||
    typeof s["ts"] !== "number" ||
    !Number.isFinite(s["ts"]) ||
    !isDecision(s["decision"]) ||
    typeof s["buyScore"] !== "number" ||
    !Number.isFinite(s["buyScore"]) ||
    s["buyScore"] < 0 ||
    s["buyScore"] > 100 ||
    typeof s["sellScore"] !== "number" ||
    !Number.isFinite(s["sellScore"]) ||
    s["sellScore"] < 0 ||
    s["sellScore"] > 100 ||
    !isValidScoreBreakdown(s["breakdownBuy"]) ||
    !isValidScoreBreakdown(s["breakdownSell"]) ||
    !isRegime(s["regime"]) ||
    (s["regimeConfidence"] !== null &&
      (typeof s["regimeConfidence"] !== "number" ||
        !Number.isFinite(s["regimeConfidence"]) ||
        s["regimeConfidence"] < 0 ||
        s["regimeConfidence"] > 100)) ||
    !isStringArray(s["reasonsFor"]) ||
    !isStringArray(s["reasonsAgainst"]) ||
    (s["invalidation"] !== null && typeof s["invalidation"] !== "string") ||
    typeof s["strategyVersion"] !== "string" ||
    s["strategyVersion"] === "" ||
    typeof s["dataSnapshotId"] !== "string" ||
    s["dataSnapshotId"] === "" ||
    !isValidDataQuality(s["quality"])
  ) {
    return false;
  }
  return true;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

/**
 * Ke hoach giao dich (V11-4b §5.1, D-63) — tinh Entry/SL/TP/R:R
 * va invalidation; KHONG gui lenh. Moi con so phai truy vet duoc
 * (assumptions ghi ro phuong phap + chi phi).
 */
export interface TradePlan {
  id: string;
  decisionId: string;
  side: "BUY" | "SELL";
  entry: number;
  sl: number;
  tp1: number;
  tp2: number;
  /** TP3 = entry ± 3×(TP1 − entry) (TPO, D-TPO-01 — nối tiếp thang TP2 hệ số 2). */
  tp3: number;
  /** R:R sau chi phi ((TP1 - entry - chi phi) / (entry - SL + chi phi)). */
  rr: number;
  /** = equity x riskPct; null khi thieu spec (SPEC_MISSING). */
  riskAmount: number | null;
  /** Lot (lam tron xuong theo lot step, kep [min, max]); null khi SPEC_MISSING. */
  size: number | null;
  /**
   * Ly do size null: "SPEC_MISSING" (thieu spec — D-20) hoac
   * "SIZE_REJECTED" (co spec nhung calcLot tu choi — vuot min/max lot
   * cua broker; them o V11-4b, lech so voi thiet ke §5.4 — xem ADR-0049).
   */
  sizeMissingReason: "SPEC_MISSING" | "SIZE_REJECTED" | null;
  /** Muc gia lam kich ban mat hieu luc (muc invalidation dung cho SL, tru buffer). */
  invalidation: number | null;
  /** Moc het han: luc dong nen vao lenh tiep theo sau nen CONFIRM. */
  expiryTs: number;
  assumptions: {
    /** Spread USD/lot khi co; null khi khong co du lieu spread (D-21). */
    spreadUsd: number | null;
    slippageUsd: number;
    /** Phi = 0 o v1.x (chua co mo hinh phi — ghi ro, khong bia). */
    feeUsd: 0;
    /** "zone" = SL tu vung ho tro/khang cu; "atr-fallback" = SL tu ATR. */
    method: "zone" | "atr-fallback";
    /** Ghi chu ve spread (vd. "không cộng spread (không có dữ liệu spread)"). */
    spreadNote: string | null;
  };
  strategyVersion: string;
}

/** Kiem tra cau truc TradePlan. */
export function isValidTradePlan(value: unknown): value is TradePlan {
  if (typeof value !== "object" || value === null) return false;
  const p = value as Record<string, unknown>;
  const a = p["assumptions"] as Record<string, unknown> | null;
  if (typeof a !== "object" || a === null) return false;
  const num = (key: string): boolean =>
    typeof p[key] === "number" && Number.isFinite(p[key] as number);
  return (
    typeof p["id"] === "string" &&
    p["id"] !== "" &&
    typeof p["decisionId"] === "string" &&
    p["decisionId"] !== "" &&
    (p["side"] === "BUY" || p["side"] === "SELL") &&
    num("entry") &&
    num("sl") &&
    num("tp1") &&
    num("tp2") &&
    num("tp3") &&
    num("rr") &&
    (p["riskAmount"] === null || num("riskAmount")) &&
    (p["size"] === null || num("size")) &&
    (p["sizeMissingReason"] === null ||
      p["sizeMissingReason"] === "SPEC_MISSING" ||
      p["sizeMissingReason"] === "SIZE_REJECTED") &&
    (p["invalidation"] === null || num("invalidation")) &&
    num("expiryTs") &&
    (a["spreadUsd"] === null ||
      (typeof a["spreadUsd"] === "number" && Number.isFinite(a["spreadUsd"] as number))) &&
    typeof a["slippageUsd"] === "number" &&
    Number.isFinite(a["slippageUsd"] as number) &&
    a["feeUsd"] === 0 &&
    (a["method"] === "zone" || a["method"] === "atr-fallback") &&
    (a["spreadNote"] === null || typeof a["spreadNote"] === "string") &&
    typeof p["strategyVersion"] === "string" &&
    p["strategyVersion"] !== ""
  );
}

/**
 * Ket qua 1 lan chay Decision (Gate + scoring) — dung cho panel,
 * producer thong bao va ghi decision_events.
 */
export interface DecisionResult {
  decision: Decision;
  /** Phia candidate (BUY/SELL) khi decision la BUY/SELL; null neu khong co. */
  candidateSide: "BUY" | "SELL" | null;
  /** Diem 0-100; null khi chua tinh duoc (INSUFFICIENT_DATA / NO_TRADE som). */
  buyScore: number | null;
  sellScore: number | null;
  breakdownBuy: ScoreBreakdown | null;
  breakdownSell: ScoreBreakdown | null;
  /** Nhom co du lieu (A) — dung de chuan hoa diem. */
  applicableGroups: (keyof ScoreBreakdown)[];
  regime: Regime;
  regimeConfidence: number | null;
  /** Ma ly do + cau chu (R5) — panel luon giai thich duoc "vi sao". */
  reasons: string[];
  /** Ma chan (GATE_DATA / MTF_CONFLICT / SCORE_DROP / RR_FAILED / RISK_*...); null khi khong bi chan. */
  code: string | null;
  /** true khi spread null nen bo qua dieu kien spread (D-28) — ghi vao event, khong log moi giay. */
  spreadSkipped: boolean;
  /** Muc gia vo hieu (dung cho SL); null khi khong xac dinh duoc. */
  invalidation: number | null;
}

/** Nguon tai khoan rui ro (V11-4b §6.1). */
export type RiskAccountSource = "paper" | "manual" | "mt5" | "none";

/** Tat ca gia tri RiskAccountSource hop le. */
export const RISK_ACCOUNT_SOURCES: readonly RiskAccountSource[] = [
  "paper",
  "manual",
  "mt5",
  "none",
];

/** Type guard cho RiskAccountSource. */
export function isRiskAccountSource(value: unknown): value is RiskAccountSource {
  return value === "paper" || value === "manual" || value === "mt5" || value === "none";
}
