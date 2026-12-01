import { describe, expect, it } from "vitest";
import { isValidContractSpec, parseContractSpec, type ContractSpec } from "./index.js";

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
    currency: "USD",
    source: "broker",
    fetchedAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe("isValidContractSpec / parseContractSpec", () => {
  it("spec du 10 truong hop le (ca 3 nguon broker/provider/manual)", () => {
    expect(isValidContractSpec(validSpec())).toBe(true);
    expect(isValidContractSpec(validSpec({ source: "provider" }))).toBe(true);
    expect(isValidContractSpec(validSpec({ source: "manual", brokerSymbol: "XAUUSD.r" }))).toBe(
      true,
    );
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
    expect(isValidContractSpec(validSpec({ currency: "" }))).toBe(false);
    const { fetchedAt, ...missing } = validSpec();
    void fetchedAt;
    expect(isValidContractSpec(missing)).toBe(false);
    expect(isValidContractSpec(null)).toBe(false);
    expect(isValidContractSpec("spec")).toBe(false);
  });

  it("nguon phai la 1 trong 3 gia tri", () => {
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
