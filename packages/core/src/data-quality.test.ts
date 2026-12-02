import { describe, expect, it } from "vitest";
import {
  VOLUME_KINDS,
  candleVolumeKind,
  computeDataQuality,
  computeStaleThresholdMs,
  isValidDataQuality,
  isVolumeKind,
  isVolumeValueUsable,
  median,
  parseDataQuality,
  volumeKindLabel,
  type Candle,
  type ComputeDataQualityInput,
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
  it("co dung 4 loai: tick / exchange / unknown / none (D-18, V11-1b)", () => {
    expect([...VOLUME_KINDS]).toEqual(["tick", "exchange", "unknown", "none"]);
  });

  it("isVolumeKind chap nhan 4 loai, tu choi gia tri khac", () => {
    expect(isVolumeKind("tick")).toBe(true);
    expect(isVolumeKind("exchange")).toBe(true);
    expect(isVolumeKind("unknown")).toBe(true);
    expect(isVolumeKind("none")).toBe(true);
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

describe("median — khoang tick trung vi", () => {
  it("mang rong -> 0; mang le/lay chan dung", () => {
    expect(median([])).toBe(0);
    expect(median([1800])).toBe(1800);
    expect(median([1000, 3000, 2000])).toBe(2000);
    expect(median([1000, 2000, 3000, 4000])).toBe(2500);
    expect(median([5000, 1000, 2000])).toBe(2000);
  });

  it("khong sua mang goc", () => {
    const values = [3000, 1000, 2000];
    median(values);
    expect(values).toEqual([3000, 1000, 2000]);
  });
});

describe("computeStaleThresholdMs — D-9, gia tri khoi tao", () => {
  it("M1: max(3 x trung vi, 10s) — trung vi 1.8s -> 10s (san 10s thang)", () => {
    expect(computeStaleThresholdMs(1800, 1)).toBe(10_000);
    expect(computeStaleThresholdMs(1000, 1)).toBe(10_000);
  });

  it("M1: trung vi lon thi 3x thang — trung vi 5s -> 15s", () => {
    expect(computeStaleThresholdMs(5000, 1)).toBe(15_000);
  });

  it("khung cang lon nguong cang lon theo ti le: M5 = 5x M1", () => {
    expect(computeStaleThresholdMs(1800, 5)).toBe(50_000);
    expect(computeStaleThresholdMs(5000, 5)).toBe(75_000);
  });

  it("trung vi khong hop le / khung sai -> mac dinh 10s x khung", () => {
    expect(computeStaleThresholdMs(0, 1)).toBe(10_000);
    expect(computeStaleThresholdMs(-100, 1)).toBe(10_000);
    expect(computeStaleThresholdMs(Number.NaN, 1)).toBe(10_000);
    expect(computeStaleThresholdMs(1800, 0)).toBe(10_000);
  });
});

describe("computeDataQuality — V11-1", () => {
  function input(overrides: Partial<ComputeDataQualityInput> = {}): ComputeDataQualityInput {
    return {
      dataAgeMs: 1200,
      staleThresholdMs: 10_000,
      hasUnpatchedGap: false,
      providerDown: false,
      spread: 0.35,
      volumeKind: "tick",
      volume: 12,
      ...overrides,
    };
  }

  it("du lieu tuoi -> khong stale; qua nguong -> stale", () => {
    expect(computeDataQuality(input({ dataAgeMs: 9_999 })).stale).toBe(false);
    expect(computeDataQuality(input({ dataAgeMs: 10_000 })).stale).toBe(false);
    expect(computeDataQuality(input({ dataAgeMs: 10_001 })).stale).toBe(true);
  });

  it("chua co tick (dataAgeMs null) -> stale=false, dataAgeMs=0 (cold start grace)", () => {
    const q = computeDataQuality(input({ dataAgeMs: null }));
    expect(q.stale).toBe(false);
    expect(q.dataAgeMs).toBe(0);
  });

  it("gap chua va / provider down duoc giu nguyen trong co", () => {
    const q = computeDataQuality(input({ hasUnpatchedGap: true, providerDown: true }));
    expect(q.hasUnpatchedGap).toBe(true);
    expect(q.providerDown).toBe(true);
  });

  it("spreadAbnormal=false khi chua co nguong cau hinh (V11-4 moi cau hinh)", () => {
    expect(computeDataQuality(input({ spread: 999 })).spreadAbnormal).toBe(false);
  });

  it("spreadAbnormal=true khi vuot spreadThreshold hoac vuot ATR x ti le", () => {
    expect(computeDataQuality(input({ spread: 1.2, spreadThreshold: 1.0 })).spreadAbnormal).toBe(
      true,
    );
    expect(computeDataQuality(input({ spread: 0.8, spreadThreshold: 1.0 })).spreadAbnormal).toBe(
      false,
    );
    expect(computeDataQuality(input({ spread: 6, atr: 5, spreadAtrRatio: 1 })).spreadAbnormal).toBe(
      true,
    );
    expect(computeDataQuality(input({ spread: 4, atr: 5, spreadAtrRatio: 1 })).spreadAbnormal).toBe(
      false,
    );
    expect(computeDataQuality(input({ spread: null, spreadThreshold: 0 })).spreadAbnormal).toBe(
      false,
    );
  });

  it("volumeUnusable: tick volume = 0 (AllTick) -> true; exchange volume = 0 van dung duoc", () => {
    expect(computeDataQuality(input({ volumeKind: "tick", volume: 0 })).volumeUnusable).toBe(true);
    expect(computeDataQuality(input({ volumeKind: "tick", volume: 3 })).volumeUnusable).toBe(false);
    expect(computeDataQuality(input({ volumeKind: "exchange", volume: 0 })).volumeUnusable).toBe(
      false,
    );
  });

  it("volumeUnusable: 'unknown' ma feature yeu cau exchange volume -> true (TC-26)", () => {
    expect(
      computeDataQuality(input({ volumeKind: "unknown", volume: 5, requiresExchangeVolume: true }))
        .volumeUnusable,
    ).toBe(true);
    expect(
      computeDataQuality(input({ volumeKind: "unknown", volume: 5, requiresExchangeVolume: false }))
        .volumeUnusable,
    ).toBe(false);
    expect(
      computeDataQuality(input({ volumeKind: "exchange", volume: 5, requiresExchangeVolume: true }))
        .volumeUnusable,
    ).toBe(false);
  });
});

describe("volumeKindLabel + isVolumeValueUsable (V11-2)", () => {
  it("nhan hien thi: tick -> 'Tick volume', exchange -> khoi luong khop lenh, none -> 'Khong co volume'", () => {
    expect(volumeKindLabel("tick")).toBe("Tick volume");
    expect(volumeKindLabel("exchange")).toBe("Khối lượng khớp lệnh");
    expect(volumeKindLabel("unknown")).toBe("Không rõ loại volume");
    expect(volumeKindLabel("none")).toBe("Không có volume");
  });

  it("chi dung volume khi kind tick/exchange va volume hop le (TC-26); none khong dung duoc", () => {
    expect(isVolumeValueUsable("tick", 100)).toBe(true);
    expect(isVolumeValueUsable("tick", 0)).toBe(false);
    expect(isVolumeValueUsable("tick", -1)).toBe(false);
    expect(isVolumeValueUsable("exchange", 0)).toBe(true);
    expect(isVolumeValueUsable("exchange", 100)).toBe(true);
    expect(isVolumeValueUsable("exchange", -1)).toBe(false);
    expect(isVolumeValueUsable("unknown", 100)).toBe(false);
    expect(isVolumeValueUsable("none", 100)).toBe(false);
    expect(isVolumeValueUsable("none", 0)).toBe(false);
    expect(isVolumeValueUsable(undefined, 100)).toBe(false);
    expect(isVolumeValueUsable("tick", Number.NaN)).toBe(false);
  });
});
