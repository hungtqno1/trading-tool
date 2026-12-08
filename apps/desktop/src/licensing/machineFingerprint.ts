/**
 * Mã máy desktop — LIC-HARD lát 1 (ADR-0058, D-LIC-04).
 *
 * Lấy SHA-256 hex của mã máy qua lệnh Rust `machine_fingerprint`
 * (apps/desktop/src-tauri/src/main.rs, O-LIC-4: MachineGuid). Định danh
 * thô không bao giờ rời khỏi Rust — frontend chỉ nhận hash.
 * Kết quả được cache theo phiên (mã máy không đổi khi app đang chạy).
 * Chạy ngoài Tauri (bản web demo) hoặc lệnh thiếu (bản build cũ) → null.
 */

import { isValidMachineHash } from "@goldpulse/licensing";
import { defaultInvoke, type TauriInvokeFn } from "../credentials/tauriCredentialStore.js";

let cached: Promise<string | null> | null = null;

/**
 * SHA-256 hex (64 ký tự) của mã máy, hoặc null khi không đọc được.
 * `invokeFn` chỉ dùng cho test (bản thật dùng defaultInvoke).
 */
export function getMachineFingerprint(
  invokeFn: TauriInvokeFn = defaultInvoke,
): Promise<string | null> {
  if (cached === null) {
    cached = invokeFn("machine_fingerprint", {}).then(
      (value) => (isValidMachineHash(value) ? value : null),
      () => null,
    );
  }
  return cached;
}

/** Xóa cache — chỉ dùng cho test. */
export function resetMachineFingerprintCache(): void {
  cached = null;
}
