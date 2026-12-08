/**
 * Test mã máy — LIC-HARD lát 1 (D-LIC-04, machine.ts).
 * Mã máy thật tính trong Rust (lệnh machine_fingerprint); ở đây chỉ test
 * interface + test double + định dạng hiển thị (logic thuần).
 */
import { describe, expect, it } from "vitest";
import {
  createFixedMachineFingerprintProvider,
  formatMachineCode,
  isValidMachineHash,
} from "./machine.js";

const MID_A = "408f60cd205b03a0ce0fde5965f1c1661e17623618561b59d71c24621449f4f8";

describe("formatMachineCode — 8 ký tự đầu, nhóm 4", () => {
  it("408f60cd… → 408F-60CD", () => {
    expect(formatMachineCode(MID_A)).toBe("408F-60CD");
  });

  it("hash ngắn hơn 8 ký tự thì hiện phần có (không crash)", () => {
    expect(formatMachineCode("abc")).toBe("ABC-");
  });
});

describe("isValidMachineHash — SHA-256 hex thường, 64 ký tự", () => {
  it("hash hợp lệ → true", () => {
    expect(isValidMachineHash(MID_A)).toBe(true);
  });

  it("chữ hoa / ngắn / ký tự lạ / không phải chuỗi → false", () => {
    expect(isValidMachineHash(MID_A.toUpperCase())).toBe(false);
    expect(isValidMachineHash(MID_A.slice(0, 32))).toBe(false);
    expect(isValidMachineHash(`z${MID_A.slice(1)}`)).toBe(false);
    expect(isValidMachineHash(null)).toBe(false);
    expect(isValidMachineHash(123)).toBe(false);
  });
});

describe("createFixedMachineFingerprintProvider — test double", () => {
  it("luôn trả cùng một hash", async () => {
    const provider = createFixedMachineFingerprintProvider(MID_A);
    expect(await provider.getMachineFingerprint()).toBe(MID_A);
    expect(await provider.getMachineFingerprint()).toBe(MID_A);
  });
});
