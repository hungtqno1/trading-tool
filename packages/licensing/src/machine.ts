/**
 * Mã máy — LIC-HARD lát 1 (ADR-0058, D-LIC-04).
 *
 * Mã máy = SHA-256 hex của định danh máy ổn định, tính trong Rust (lệnh
 * `machine_fingerprint` ở apps/desktop/src-tauri/src/main.rs, O-LIC-4:
 * MachineGuid trong registry Windows). Định danh thô KHÔNG BAO GIỜ rời
 * khỏi Rust — TypeScript chỉ nhận hash.
 *
 * File này chỉ chứa interface + bản test double (hash cố định cho test)
 * + định dạng hiển thị; không gọi Tauri trực tiếp (impl desktop ở
 * apps/desktop/src/licensing/machineFingerprint.ts).
 */

/** Nguồn mã máy: bản thật (Rust) hoặc bản test double. */
export interface MachineFingerprintProvider {
  /** SHA-256 hex (64 ký tự) của mã máy, hoặc null khi không đọc được. */
  getMachineFingerprint(): Promise<string | null>;
}

/** Test double: luôn trả cùng một hash cố định. */
export function createFixedMachineFingerprintProvider(hash: string): MachineFingerprintProvider {
  return {
    async getMachineFingerprint(): Promise<string | null> {
      return hash;
    },
  };
}

/** Chuỗi có đúng định dạng SHA-256 hex (64 ký tự hex thường) không. */
export function isValidMachineHash(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

/**
 * Mã máy hiển thị: 8 ký tự đầu của hash, nhóm 4, in hoa — "XXXX-XXXX"
 * (§4.2: chỉ hiện 8 ký tự đầu để đối soát; nút Sao chép sao chép hash
 * đầy đủ để Founder phát hành license — xem ADR-0058).
 */
export function formatMachineCode(fullHash: string): string {
  const head = fullHash.slice(0, 8).toUpperCase();
  return `${head.slice(0, 4)}-${head.slice(4)}`;
}
