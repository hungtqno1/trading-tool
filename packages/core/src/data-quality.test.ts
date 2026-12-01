import { describe, expect, it } from "vitest";
import {
  VOLUME_KINDS,
  candleVolumeKind,
  isValidDataQuality,
  isVolumeKind,
  parseDataQuality,
  type Candle,
  type DataQuality,
} from "./index.js";

function validQuality(overrides: Partial<DataQuality> = {}): DataQuality {
  return {
    dataAgeMs: 1200,
    stale: false,
    hasUnpatchedGap: false,
    providerDown: false,
    spread: 0.35,
    spreadAbnormal: false,
    volumeKind: "tick",
    volumeUnusable: false,
    ...overrides,
  };
}

function candle(overrides: Partial<Candle> = {}): Candle {
  return { ts: 1000, o: 4000, h: 4001, l: 3999, c: 4000.5, v: 10, closed: true, ...overrides };
}

describe("VolumeKind", () => {
  it("co dung 3 loai: tick / exchange / unknown", () => {
    expect([...VOLUME_KINDS]).toEqual(["tick", "exchange", "unknown"]);
  });

  it("isVolumeKind chap nhan 3 loai, tu choi gia tri khac", () => {
    expect(isVolumeKind("tick")).toBe(true);
    expect(isVolumeKind("exchange")).toBe(true);
    expect(isVolumeKind("unknown")).toBe(true);
    expect(isVolumeKind("volume")).toBe(false);
    expect(isVolumeKind("TICK")).toBe(false);
    expect(isVolumeKind(null)).toBe(false);
    expect(isVolumeKind(123)).toBe(false);
  });
});

describe("candleVolumeKind — du lieu cu khong suy doan", () => {
  it("nen co volumeKind thi tra dung loai", () => {
    expect(candleVolumeKind(candle({ volumeKind: "tick" }))).toBe("tick");
    expect(candleVolumeKind(candle({ volumeKind: "exchange" }))).toBe("exchange");
    expect(candleVolumeKind(candle({ volumeKind: "unknown" }))).toBe("unknown");
  });

  it("nen cu khong co volumeKind thi mac dinh 'unknown' (khong doan tick/exchange)", () => {
    const old = candle();
    expect("volumeKind" in old).toBe(false);
    expect(candleVolumeKind(old)).toBe("unknown");
  });
});

describe("isValidDataQuality / parseDataQuality", () => {
  it("quality du 8 truong hop le; spread duoc null hoac so", () => {
    expect(isValidDataQuality(validQuality())).toBe(true);
    expect(isValidDataQuality(validQuality({ spread: null }))).toBe(true);
    expect(isValidDataQuality(validQuality({ volumeKind: "exchange", volumeUnusable: true }))).toBe(
      true,
    );
  });

  it("thieu truong hoac sai kieu thi khong hop le", () => {
    expect(isValidDataQuality({ ...validQuality(), stale: "no" })).toBe(false);
    expect(isValidDataQuality({ ...validQuality(), dataAgeMs: "1200" })).toBe(false);
    expect(isValidDataQuality({ ...validQuality(), spread: "0.35" })).toBe(false);
    expect(isValidDataQuality({ ...validQuality(), volumeKind: "volume" })).toBe(false);
    const { volumeUnusable, ...missing } = validQuality();
    void volumeUnusable;
    expect(isValidDataQuality(missing)).toBe(false);
    expect(isValidDataQuality(null)).toBe(false);
    expect(isValidDataQuality("quality")).toBe(false);
    expect(isValidDataQuality([])).toBe(false);
  });

  it("parseDataQuality: JSON hop le thi tra object; sai cau truc hoac JSON vo thi nem loi", () => {
    const q = validQuality();
    expect(parseDataQuality(JSON.stringify(q))).toEqual(q);
    expect(() => parseDataQuality(JSON.stringify({ ...q, stale: 1 }))).toThrow();
    expect(() => parseDataQuality("{khong phai json")).toThrow();
    expect(() => parseDataQuality("null")).toThrow();
  });
});
