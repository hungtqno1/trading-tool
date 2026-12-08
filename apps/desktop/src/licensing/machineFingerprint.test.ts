/**
 * Test machineFingerprint desktop — LIC-HARD lát 1 (D-LIC-04).
 * Lệnh Rust thật chỉ có trên Windows (CI kiểm); ở đây test wrapper
 * invoke bằng hàm giả lập (inject invokeFn) + cache.
 */
import { afterEach, describe, expect, it } from "vitest";
import { getMachineFingerprint, resetMachineFingerprintCache } from "./machineFingerprint.js";

const MID_A = "408f60cd205b03a0ce0fde5965f1c1661e17623618561b59d71c24621449f4f8";

afterEach(() => {
  resetMachineFingerprintCache();
});

describe("getMachineFingerprint", () => {
  it("lệnh Rust trả hash hợp lệ → trả hash, cache theo phiên", async () => {
    let calls = 0;
    const fakeInvoke = async (): Promise<unknown> => {
      calls += 1;
      return MID_A;
    };
    expect(await getMachineFingerprint(fakeInvoke)).toBe(MID_A);
    expect(await getMachineFingerprint(fakeInvoke)).toBe(MID_A);
    expect(calls).toBe(1);
  });

  it("lệnh trả chuỗi không phải hash → null", async () => {
    const fakeInvoke = async (): Promise<unknown> => "khong-phai-hash";
    expect(await getMachineFingerprint(fakeInvoke)).toBeNull();
  });

  it("invoke lỗi (bản web / lệnh thiếu) → null, không throw", async () => {
    const fakeInvoke = async (): Promise<unknown> => {
      throw new Error("no tauri");
    };
    expect(await getMachineFingerprint(fakeInvoke)).toBeNull();
  });
});
