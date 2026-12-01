import { isValidDataQuality, type DataQuality } from "@goldpulse/core";
import { isRegime, type Regime } from "@goldpulse/regime";

/**
 * Contract Decision — V11-0 (thiet ke R3 §1.2, doc v1.1 §B/§C).
 *
 * Chi dinh nghia KIEU + validate o V11-0. Logic scoring, Decision
 * Gate, giai thich thuoc V11-4 — khong co o day.
 *
 * QUY TAC QUAN TRONG (doc §C, §L): score KHONG PHAI xac suat
 * thang — moi UI/report dung DecisionSnapshot phai ghi ro day la
 * diem phu hop tin hieu (0-100), khong bao gio viet "chac thang"
 * hay "dam bao loi nhuan".
 */

/** Ket qua quyet dinh: mua / ban / cho / khong giao dich. */
export type Decision = "BUY" | "SELL" | "WAIT" | "NO_TRADE";

/** Tat ca gia tri Decision hop le (dung de validate chuoi tu DB). */
export const DECISIONS: readonly Decision[] = ["BUY", "SELL", "WAIT", "NO_TRADE"];

/** Type guard: true khi value la 1 trong 4 quyet dinh hop le. */
export function isDecision(value: unknown): value is Decision {
  return value === "BUY" || value === "SELL" || value === "WAIT" || value === "NO_TRADE";
}

/**
 * Diem thanh phan theo nhom (moi nhom 0-100). BUY va SELL co
 * breakdown doc lap (tinh rieng, khong phai 100 - nhau).
 */
export interface ScoreBreakdown {
  trend: number;
  momentum: number;
  volume: number;
  structure: number;
  volatility: number;
  mtf: number;
  dataQuality: number;
}

/** Kiem tra cau truc ScoreBreakdown: du 7 nhom, moi nhom la so huu han 0-100. */
export function isValidScoreBreakdown(value: unknown): value is ScoreBreakdown {
  if (typeof value !== "object" || value === null) return false;
  const b = value as Record<string, unknown>;
  const keys = ["trend", "momentum", "volume", "structure", "volatility", "mtf", "dataQuality"];
  for (const key of keys) {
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
