/**
 * Test V11-1 — Snapshot fingerprint (TC-23): dau van du lieu vao
 * market_snapshots (dataSource + range + so nen) de backtest tai lap.
 * Fingerprint luu trong cot quality_flags (JSON) cung co DataQuality.
 */
import { describe, expect, it } from "vitest";
import {
  buildMarketSnapshotRow,
  isValidSnapshotFingerprint,
  parseMarketSnapshotQuality,
  type BuildMarketSnapshotRowInput,
  type DataQuality,
  type MarketSnapshotRow,
  type SnapshotFingerprint,
} from "./index.js";

const MONDAY = Date.UTC(2026, 10, 30, 12, 0, 0); // thu 2, 30/11/2026 12:00 UTC

function validQuality(overrides: Partial<DataQuality> = {}): DataQuality {
  return {
    dataAgeMs: 1200,
    stale: false,
    hasUnpatchedGap: false,
    spread: null,
    spreadAbnormal: false,
    volumeKind: "tick",
    volumeUnusable: false,
    providerDown: false,
    ...overrides,
  };
}

function validFingerprint(overrides: Partial<SnapshotFingerprint> = {}): SnapshotFingerprint {
  return {
    dataSource: "twelvedata",
    fromTs: MONDAY - 119 * 60_000,
    toTs: MONDAY,
    candleCount: 120,
    ...overrides,
  };
}

describe("isValidSnapshotFingerprint", () => {
  it("fingerprint day du -> hop le; thieu truong / sai kieu -> khong hop le", () => {
    expect(isValidSnapshotFingerprint(validFingerprint())).toBe(true);
    expect(isValidSnapshotFingerprint(validFingerprint({ dataSource: "" }))).toBe(false);
    expect(isValidSnapshotFingerprint(validFingerprint({ candleCount: -1 }))).toBe(false);
    expect(isValidSnapshotFingerprint(validFingerprint({ candleCount: 1.5 }))).toBe(false);
    expect(isValidSnapshotFingerprint(validFingerprint({ fromTs: MONDAY, toTs: MONDAY - 1 }))).toBe(
      false,
    );
    expect(isValidSnapshotFingerprint(null)).toBe(false);
    expect(isValidSnapshotFingerprint({ dataSource: "x" })).toBe(false);
  });
});

describe("buildMarketSnapshotRow — xay dong market_snapshots", () => {
  function build(overrides: Partial<BuildMarketSnapshotRowInput> = {}): MarketSnapshotRow {
    return buildMarketSnapshotRow({
      symbol: "XAUUSD",
      provider: "twelvedata",
      timeframe: "1m",
      ts: MONDAY,
      last: 2650.5,
      dataAgeMs: 1200,
      quality: validQuality(),
      fingerprint: validFingerprint(),
      ...overrides,
    });
  }

  it("id xac dinh theo symbol|timeframe|ts; spread null khi khong truyen", () => {
    const row = build();
    expect(row.id).toBe(`XAUUSD|1m|${MONDAY}`);
    expect(row.bid).toBe(null);
    expect(row.ask).toBe(null);
    expect(row.spread).toBe(null); // KHONG tu tinh spread tu bid/ask
    expect(row.provider).toBe("twelvedata");
    expect(row.dataAgeMs).toBe(1200);
  });

  it("bid/ask/spread truyen san duoc giu nguyen; quality_flags chua co + fingerprint", () => {
    const row = build({ bid: 2650.4, ask: 2650.6, spread: 0.2 });
    expect(row.bid).toBe(2650.4);
    expect(row.ask).toBe(2650.6);
    expect(row.spread).toBe(0.2);
    const flags = JSON.parse(row.qualityFlags) as Record<string, unknown>;
    expect(flags["dataSource"]).toBe("twelvedata");
    expect(flags["candleCount"]).toBe(120);
    expect(flags["fromTs"]).toBe(MONDAY - 119 * 60_000);
    expect(flags["stale"]).toBe(false);
  });

  it("fingerprint / quality khong hop le -> nem loi", () => {
    expect(() =>
      buildMarketSnapshotRow({
        symbol: "XAUUSD",
        provider: "twelvedata",
        timeframe: "1m",
        ts: MONDAY,
        dataAgeMs: 1200,
        quality: validQuality(),
        fingerprint: validFingerprint({ candleCount: -1 }),
      }),
    ).toThrow();
    expect(() =>
      buildMarketSnapshotRow({
        symbol: "XAUUSD",
        provider: "twelvedata",
        timeframe: "1m",
        ts: MONDAY,
        dataAgeMs: 1200,
        quality: validQuality({ stale: "khong" as never }),
        fingerprint: validFingerprint(),
      }),
    ).toThrow();
    expect(() => build({ ts: Number.NaN })).toThrow();
    expect(() => build({ dataAgeMs: Number.NaN })).toThrow();
  });
});

describe("parseMarketSnapshotQuality — giai ma quality_flags", () => {
  it("JSON hop le -> tra { quality, fingerprint }; sai dinh dang -> nem loi", () => {
    const row = buildMarketSnapshotRow({
      symbol: "XAUUSD",
      provider: "twelvedata",
      timeframe: "1m",
      ts: MONDAY,
      last: 2650.5,
      dataAgeMs: 1200,
      quality: validQuality(),
      fingerprint: validFingerprint(),
    });
    const parsed = parseMarketSnapshotQuality(row.qualityFlags);
    expect(parsed.quality.stale).toBe(false);
    expect(parsed.quality.dataAgeMs).toBe(1200);
    expect(parsed.fingerprint.candleCount).toBe(120);
    expect(parsed.fingerprint.dataSource).toBe("twelvedata");
    expect(() => parseMarketSnapshotQuality("khong-phai-json")).toThrow();
    expect(() => parseMarketSnapshotQuality("")).toThrow();
    // Thieu fingerprint trong JSON -> nem loi.
    expect(() => parseMarketSnapshotQuality(JSON.stringify(validQuality()))).toThrow();
  });
});
