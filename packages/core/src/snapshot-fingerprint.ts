import { isValidDataQuality, type DataQuality } from "./data-quality.js";

/**
 * Dau van du lieu — TC-23 (doc v1.1 §F1, thiet ke R3 V11-1 §1.6).
 *
 * Moi snapshot ghi vao bang market_snapshots (§G1) phai mang du thong
 * tin de backtest sau nay tai lap duoc: nguon du lieu nao, khoang
 * thoi gian nao, bao nhieu nen. Fingerprint luu trong cot
 * quality_flags (JSON) cung voi co DataQuality — bang §G1 khong co
 * cot rieng cho so nen / khoang thoi gian.
 */

/** Thong tin tai lap du lieu cua 1 snapshot. */
export interface SnapshotFingerprint {
  /** Nguon du lieu, vd. "twelvedata" / "binance" / "replay". */
  dataSource: string;
  /** Moc mo nen M1 dau tien trong cua so (epoch ms). */
  fromTs: number;
  /** Moc mo nen M1 cuoi cung trong cua so (epoch ms). */
  toTs: number;
  /** So nen M1 trong cua so. */
  candleCount: number;
}

/** 1 dong bang market_snapshots (§G1) — khop DDL o sqlite-migrations.ts. */
export interface MarketSnapshotRow {
  /** Khoa chinh: `${symbol}|${timeframe}|${ts}` — ghi lai la ghi de, khong trung lap. */
  id: string;
  symbol: string;
  /** Provider tao snapshot (cung la dataSource cua fingerprint). */
  provider: string;
  timeframe: string;
  /** Moc thoi gian snapshot (epoch ms). */
  ts: number;
  bid: number | null;
  ask: number | null;
  last: number | null;
  /** Spread hien tai; null khi khong co bid/ask that. */
  spread: number | null;
  /** Tuoi du lieu (ms) luc chup snapshot. */
  dataAgeMs: number;
  /** JSON: co DataQuality + SnapshotFingerprint. */
  qualityFlags: string;
}

export interface BuildMarketSnapshotRowInput {
  /** Id tuy chon; mac dinh `${symbol}|${timeframe}|${ts}`. */
  id?: string;
  symbol: string;
  provider: string;
  timeframe: string;
  ts: number;
  bid?: number | null;
  ask?: number | null;
  last?: number | null;
  spread?: number | null;
  dataAgeMs: number;
  quality: DataQuality;
  fingerprint: SnapshotFingerprint;
}

/** Kiem tra cau truc SnapshotFingerprint. */
export function isValidSnapshotFingerprint(value: unknown): value is SnapshotFingerprint {
  if (typeof value !== "object" || value === null) return false;
  const f = value as Record<string, unknown>;
  return (
    typeof f["dataSource"] === "string" &&
    f["dataSource"] !== "" &&
    typeof f["fromTs"] === "number" &&
    Number.isFinite(f["fromTs"]) &&
    typeof f["toTs"] === "number" &&
    Number.isFinite(f["toTs"]) &&
    (f["fromTs"] as number) <= (f["toTs"] as number) &&
    typeof f["candleCount"] === "number" &&
    Number.isInteger(f["candleCount"]) &&
    (f["candleCount"] as number) >= 0
  );
}

/** Dung 1 dong market_snapshots tu trang thai Hub + fingerprint. */
export function buildMarketSnapshotRow(input: BuildMarketSnapshotRowInput): MarketSnapshotRow {
  if (!isValidSnapshotFingerprint(input.fingerprint)) {
    throw new Error("SnapshotFingerprint khong hop le: thieu truong hoac sai kieu");
  }
  if (!isValidDataQuality(input.quality)) {
    throw new Error("DataQuality khong hop le");
  }
  if (!Number.isFinite(input.ts) || !Number.isFinite(input.dataAgeMs)) {
    throw new Error("ts / dataAgeMs phai la so huu han");
  }
  const flags = {
    ...input.quality,
    dataSource: input.fingerprint.dataSource,
    fromTs: input.fingerprint.fromTs,
    toTs: input.fingerprint.toTs,
    candleCount: input.fingerprint.candleCount,
  };
  return {
    id: input.id ?? `${input.symbol}|${input.timeframe}|${input.ts}`,
    symbol: input.symbol,
    provider: input.provider,
    timeframe: input.timeframe,
    ts: input.ts,
    bid: input.bid ?? null,
    ask: input.ask ?? null,
    last: input.last ?? null,
    spread: input.spread ?? null,
    dataAgeMs: input.dataAgeMs,
    qualityFlags: JSON.stringify(flags),
  };
}

/** Doc lai co DataQuality + fingerprint tu quality_flags JSON cua 1 dong snapshot. */
export function parseMarketSnapshotQuality(json: string): {
  quality: DataQuality;
  fingerprint: SnapshotFingerprint;
} {
  const parsed: unknown = JSON.parse(json);
  if (!isValidDataQuality(parsed)) {
    throw new Error("quality_flags khong hop le: thieu truong DataQuality hoac sai kieu");
  }
  if (!isValidSnapshotFingerprint(parsed)) {
    throw new Error(
      "quality_flags khong hop le: thieu fingerprint (dataSource/fromTs/toTs/candleCount)",
    );
  }
  return { quality: parsed, fingerprint: parsed };
}
