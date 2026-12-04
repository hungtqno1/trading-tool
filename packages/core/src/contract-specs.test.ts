import { describe, expect, it } from "vitest";
import {
  DEFAULT_CONTRACT_SPEC_MAX_AGE_MS,
  isContractSpecFresh,
  isSpecConfirmedForSizing,
  isValidContractSpec,
  parseContractSpec,
  presetContractSpec,
  usableContractSpec,
  type ContractSpec,
} from "./index.js";

function validSpec(overrides: Partial<ContractSpec> = {}): ContractSpec {
  return {
    symbol: "XAUUSD",
    brokerSymbol: "GOLD",
    tickSize: 0.01,
    tickValue: 1,
    contractSize: 100,
    volumeMin: 0.01,
    volumeMax: 100,
    volumeStep: 0.01,
    quoteCurrency: "USD",
    accountCurrency: "USD",
    source: "broker",
    verifiedByUser: true,
    fetchedAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe("isValidContractSpec / parseContractSpec", () => {
  it("spec du 13 truong hop le (ca 4 nguon broker/provider/manual/preset)", () => {
    expect(isValidContractSpec(validSpec())).toBe(true);
    expect(isValidContractSpec(validSpec({ source: "provider" }))).toBe(true);
    expect(isValidContractSpec(validSpec({ source: "manual", brokerSymbol: "XAUUSD.r" }))).toBe(
      true,
    );
    expect(isValidContractSpec(validSpec({ source: "preset", verifiedByUser: false }))).toBe(true);
  });

  it("brokerSymbol la cau hinh: khong co code tu doan — spec phai ghi ro ma that", () => {
    // Chi kiem tra hop dong: 2 symbol khac nhau deu hop le neu duoc cau hinh ro.
    expect(isValidContractSpec(validSpec({ symbol: "XAUUSD", brokerSymbol: "GOLD" }))).toBe(true);
    expect(isValidContractSpec(validSpec({ symbol: "XAUUSD", brokerSymbol: "XAUUSD.r" }))).toBe(
      true,
    );
    expect(isValidContractSpec(validSpec({ brokerSymbol: "" }))).toBe(false);
  });

  it("thieu truong hoac rong thi khong hop le", () => {
    expect(isValidContractSpec(validSpec({ symbol: "" }))).toBe(false);
    expect(isValidContractSpec(validSpec({ quoteCurrency: "" }))).toBe(false);
    expect(isValidContractSpec(validSpec({ accountCurrency: "" }))).toBe(false);
    const { fetchedAt, ...missing } = validSpec();
    void fetchedAt;
    expect(isValidContractSpec(missing)).toBe(false);
    expect(isValidContractSpec(null)).toBe(false);
    expect(isValidContractSpec("spec")).toBe(false);
  });

  it("V11-1b §7.1: dang cu (co truong currency, thieu 2 truong moi) bi reject", () => {
    const oldShape = {
      symbol: "XAUUSD",
      brokerSymbol: "GOLD",
      tickSize: 0.01,
      tickValue: 1,
      contractSize: 100,
      volumeMin: 0.01,
      volumeMax: 100,
      volumeStep: 0.01,
      currency: "USD",
      source: "broker",
      fetchedAt: 1_700_000_000_000,
    };
    expect(isValidContractSpec(oldShape)).toBe(false);
    // Ke ca khi du 2 truong moi, con sot truong currency cu cung reject.
    expect(
      isValidContractSpec({ ...validSpec(), currency: "USD" } as unknown as ContractSpec),
    ).toBe(false);
    expect(isValidContractSpec(validSpec({ quoteCurrency: undefined }))).toBe(false);
    expect(isValidContractSpec(validSpec({ verifiedByUser: undefined }))).toBe(false);
  });

  it("nguon phai la 1 trong 4 gia tri", () => {
    expect(isValidContractSpec(validSpec({ source: "guess" as ContractSpec["source"] }))).toBe(
      false,
    );
  });

  it("gia tri so vo ly thi khong hop le", () => {
    expect(isValidContractSpec(validSpec({ tickSize: 0 }))).toBe(false);
    expect(isValidContractSpec(validSpec({ tickSize: -0.01 }))).toBe(false);
    expect(isValidContractSpec(validSpec({ tickValue: -1 }))).toBe(false);
    expect(isValidContractSpec(validSpec({ contractSize: 0 }))).toBe(false);
    expect(isValidContractSpec(validSpec({ volumeMin: -0.01 }))).toBe(false);
    expect(isValidContractSpec(validSpec({ volumeMax: 0.01 }))).toBe(false); // = volumeMin -> khong hop le
    expect(isValidContractSpec(validSpec({ volumeStep: 0 }))).toBe(false);
    expect(isValidContractSpec(validSpec({ fetchedAt: -1 }))).toBe(false);
    expect(isValidContractSpec(validSpec({ tickSize: Number.NaN }))).toBe(false);
  });

  it("parseContractSpec: JSON hop le thi tra object; sai thi nem loi", () => {
    const s = validSpec();
    expect(parseContractSpec(JSON.stringify(s))).toEqual(s);
    expect(() => parseContractSpec(JSON.stringify(validSpec({ tickSize: 0 })))).toThrow();
    expect(() => parseContractSpec("{khong phai json")).toThrow();
    expect(() => parseContractSpec("[]")).toThrow();
  });
});

describe("isContractSpecFresh / usableContractSpec — V11-1", () => {
  const NOW = 1_700_000_000_000;
  const WEEK = 7 * 24 * 60 * 60 * 1000;

  it("mac dinh han 7 ngay; spec moi -> tuoi, qua 7 ngay -> het han", () => {
    expect(DEFAULT_CONTRACT_SPEC_MAX_AGE_MS).toBe(WEEK);
    const fresh = validSpec({ fetchedAt: NOW - 60_000 });
    expect(isContractSpecFresh(fresh, DEFAULT_CONTRACT_SPEC_MAX_AGE_MS, NOW)).toBe(true);
    expect(
      isContractSpecFresh(
        validSpec({ fetchedAt: NOW - WEEK }),
        DEFAULT_CONTRACT_SPEC_MAX_AGE_MS,
        NOW,
      ),
    ).toBe(true);
    expect(
      isContractSpecFresh(
        validSpec({ fetchedAt: NOW - WEEK - 1 }),
        DEFAULT_CONTRACT_SPEC_MAX_AGE_MS,
        NOW,
      ),
    ).toBe(false);
    expect(
      isContractSpecFresh(
        validSpec({ fetchedAt: NOW - 8 * 24 * 60 * 60 * 1000 }),
        DEFAULT_CONTRACT_SPEC_MAX_AGE_MS,
        NOW,
      ),
    ).toBe(false);
  });

  it("fetchedAt o tuong lai (sai dong ho) -> KHONG tuoi (khong tin spec tuong lai)", () => {
    expect(
      isContractSpecFresh(
        validSpec({ fetchedAt: NOW + 60_000 }),
        DEFAULT_CONTRACT_SPEC_MAX_AGE_MS,
        NOW,
      ),
    ).toBe(false);
  });

  it("han tuy chinh duoc; han sai -> false (khong nem loi)", () => {
    const spec = validSpec({ fetchedAt: NOW - 2 * 24 * 60 * 60 * 1000 });
    expect(isContractSpecFresh(spec, 3 * 24 * 60 * 60 * 1000, NOW)).toBe(true);
    expect(isContractSpecFresh(spec, 24 * 60 * 60 * 1000, NOW)).toBe(false);
    expect(isContractSpecFresh(spec, 0, NOW)).toBe(false);
    expect(isContractSpecFresh(spec, Number.NaN, NOW)).toBe(false);
  });

  it("usableContractSpec: null khi khong co spec / spec het han (tinh hop le kiem tra luc nhap, khong phai luc dung)", () => {
    const fresh = validSpec({ fetchedAt: NOW - 60_000 });
    expect(usableContractSpec(fresh, DEFAULT_CONTRACT_SPEC_MAX_AGE_MS, NOW)).toBe(fresh);
    expect(usableContractSpec(null, DEFAULT_CONTRACT_SPEC_MAX_AGE_MS, NOW)).toBeNull();
    expect(usableContractSpec(undefined, DEFAULT_CONTRACT_SPEC_MAX_AGE_MS, NOW)).toBeNull();
    expect(
      usableContractSpec(
        validSpec({ fetchedAt: NOW - 8 * 24 * 60 * 60 * 1000 }),
        DEFAULT_CONTRACT_SPEC_MAX_AGE_MS,
        NOW,
      ),
    ).toBeNull();
  });
});

const PRESET_NOW = 1_700_000_000_000;

describe("presetContractSpec / isSpecConfirmedForSizing — V11-4b §8 (D-60, D-20)", () => {
  it("preset XAUUSD dung so lieu mau D-60, chua xac nhan", () => {
    const preset = presetContractSpec("XAUUSD", PRESET_NOW);
    expect(preset).not.toBeNull();
    expect(preset?.contractSize).toBe(100);
    expect(preset?.tickSize).toBe(0.01);
    expect(preset?.tickValue).toBe(1);
    expect(preset?.volumeMin).toBe(0.01);
    expect(preset?.volumeStep).toBe(0.01);
    expect(preset?.volumeMax).toBe(10);
    expect(preset?.quoteCurrency).toBe("USD");
    expect(preset?.accountCurrency).toBe("USD");
    expect(preset?.source).toBe("preset");
    expect(preset?.verifiedByUser).toBe(false);
    expect(preset?.fetchedAt).toBe(PRESET_NOW);
    expect(isValidContractSpec(preset)).toBe(true);
  });

  it("preset XAGUSD: contract 5.000 oz, tick value 5 USD", () => {
    const preset = presetContractSpec("XAGUSD", PRESET_NOW);
    expect(preset?.contractSize).toBe(5000);
    expect(preset?.tickValue).toBe(5);
    expect(preset?.source).toBe("preset");
    expect(preset?.verifiedByUser).toBe(false);
  });

  it("khong co preset cho crypto (BTC/ETH) — nhap tay qua form (O-V11-4b-1)", () => {
    expect(presetContractSpec("BTCUSDT", PRESET_NOW)).toBeNull();
    expect(presetContractSpec("ETHUSDT", PRESET_NOW)).toBeNull();
  });

  it("preset chua xac nhan -> KHONG dung de tinh size (D-20 SPEC_MISSING)", () => {
    const preset = presetContractSpec("XAUUSD", PRESET_NOW);
    expect(isSpecConfirmedForSizing(preset, DEFAULT_CONTRACT_SPEC_MAX_AGE_MS, PRESET_NOW)).toBe(
      false,
    );
  });

  it("preset sau khi user xac nhan + con han -> dung de tinh size", () => {
    const preset = presetContractSpec("XAUUSD", PRESET_NOW);
    if (preset === null) throw new Error("preset XAUUSD phai ton tai");
    const confirmed = { ...preset, verifiedByUser: true };
    expect(isValidContractSpec(confirmed)).toBe(true);
    expect(isSpecConfirmedForSizing(confirmed, DEFAULT_CONTRACT_SPEC_MAX_AGE_MS, PRESET_NOW)).toBe(
      true,
    );
  });

  it("spec da xac nhan nhung het han 7 ngay -> khong dung de tinh size", () => {
    const preset = presetContractSpec("XAUUSD", PRESET_NOW);
    if (preset === null) throw new Error("preset XAUUSD phai ton tai");
    const confirmed = { ...preset, verifiedByUser: true };
    const old = PRESET_NOW + 8 * 24 * 3_600_000;
    expect(isSpecConfirmedForSizing(confirmed, DEFAULT_CONTRACT_SPEC_MAX_AGE_MS, old)).toBe(false);
    expect(isSpecConfirmedForSizing(null, DEFAULT_CONTRACT_SPEC_MAX_AGE_MS, PRESET_NOW)).toBe(
      false,
    );
  });
});
