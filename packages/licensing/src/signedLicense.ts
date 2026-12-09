/**
 * License đã ký Ed25519 — LIC-HARD lát 1 (ADR-0058, D-LIC-02/03).
 *
 * Hợp đồng (thiết kế §2.2 — KHÔNG tự đổi field):
 * - Payload canonical, thứ tự field cố định:
 *   {v:2, kid, keyHash, plan, exp, mid, iat, maxMachines}
 *   (không dùng JSON.stringify tùy ý — canonical hóa là nguồn bug chữ ký).
 * - Chữ ký = Ed25519 ký trên bytes UTF-8 của payload canonical
 *   (RFC 8032, chữ ký thô 64 byte, base64url).
 * - Token = base64url(payload).base64url(signature) — 2 phần, giống JWT
 *   nhưng không dùng thư viện JWT (không cần header JOSE).
 * - `keyHash` = SHA-256 hex của key ngắn (chữ hoa, không khoảng trắng).
 *   App lát 1 KHÔNG lưu key thô nên không đối chiếu keyHash với key đã
 *   kích hoạt — chỉ kiểm tra định dạng (đối chiếu là việc của máy chủ,
 *   lát 2). `mid = null` chỉ dành cho license chưa gắn máy — LIC-HARD
 *   không phát hành license như vậy (mọi license đều gắn máy).
 *
 * Verify chạy bằng WebCrypto của webview (crypto.subtle, Ed25519) — xem
 * ADR-0058 § "Cơ chế verify": KHÔNG thêm dependency mới; WebView2
 * (Chromium ≥137) và Node ≥22 đều hỗ trợ Ed25519 trong SubtleCrypto.
 * Runtime nào không hỗ trợ thì verify fail-closed với lý do rõ
 * (không bao giờ fail-open thành Pro). Script phát hành (Node .mjs)
 * ký bằng node:crypto có sẵn — xem scripts/licensing/issue-license.mjs.
 *
 * KHÓA NHÚNG LÀ KEY THẬT của Founder (thay placeholder ngày 09/12/2026,
 * trước khi bán Pro lần đầu): public key do Founder sinh bằng
 * scripts/licensing/issue-license.mjs (--gen-key), seed chỉ Founder giữ,
 * không commit seed/khóa riêng nào. Hằng PLACEHOLDER_PUBLIC_KEY_B64URL
 * chỉ còn để nhận diện trạng thái placeholder (isPlaceholderPublicKey)
 * — app không còn nhúng placeholder. Test dùng cặp khóa sinh tạm trong
 * test (ephemeral), không commit key test nào.
 */

import type { LicenseState } from "./entitlement.js";
import type { Plan } from "./plans.js";

/** kid của khóa Founder thế hệ đầu (lát 1, §2.3/§3.3). */
export const FOUNDER_KEY_ID = "lic-2026-01" as const;

/** Public key nhúng trong app: kid → base64url của 32 byte public key thô. */
export type EmbeddedPublicKeys = Readonly<Record<string, string>>;

/**
 * 32 byte 0, base64url — PLACEHOLDER, KHÔNG PHẢI KEY THẬT.
 * Chỉ còn để nhận diện trạng thái placeholder (isPlaceholderPublicKey);
 * app không còn nhúng giá trị này (xem FOUNDER_PUBLIC_KEY_B64URL).
 */
export const PLACEHOLDER_PUBLIC_KEY_B64URL = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" as const;

/**
 * Public key thật của Founder (kid lic-2026-01), base64url của 32 byte
 * public key thô — sinh bằng scripts/licensing/issue-license.mjs
 * (--gen-key), thay placeholder ngày 09/12/2026 trước khi bán Pro lần đầu.
 * Chỉ public key được commit; seed/khóa riêng chỉ Founder giữ.
 */
export const FOUNDER_PUBLIC_KEY_B64URL = "LCMOjWZzcwF7N0GFROEH88RtqXKKcemMBedPMseNxNo" as const;

export function isPlaceholderPublicKey(b64url: string): boolean {
  return b64url === PLACEHOLDER_PUBLIC_KEY_B64URL;
}

/**
 * Public key nhúng trong app (key thật của Founder, kid lic-2026-01).
 * App nhúng tối đa 2 public key mỗi thế hệ (hiện tại + trước đó) để xoay
 * khóa không vô hiệu license cũ (LIC-15); lát 1 chỉ có 1 kid.
 */
export const EMBEDDED_PUBLIC_KEYS: EmbeddedPublicKeys = {
  [FOUNDER_KEY_ID]: FOUNDER_PUBLIC_KEY_B64URL,
} as const;

/** Payload license đã ký (chuẩn §2.2 — KHÔNG tự đổi field). */
export interface SignedLicensePayload {
  v: 2;
  kid: string;
  /** SHA-256 hex (64 ký tự) của key ngắn. */
  keyHash: string;
  plan: Exclude<Plan, "free">;
  /** Epoch ms hết hạn. */
  exp: number;
  /** SHA-256 hex của mã máy, hoặc null (license chưa gắn máy — không dùng ở LIC-HARD). */
  mid: string | null;
  /** Epoch ms phát hành. */
  iat: number;
  maxMachines: 2 | 3;
}

/** License đã ký sau khi parse xong (payload + chữ ký + dạng canonical). */
export interface SignedLicense {
  payload: SignedLicensePayload;
  signatureB64Url: string;
  canonical: string;
  token: string;
}

/**
 * Dựng payload canonical — thứ tự field CỐ ĐỊNH (§2.2).
 * JSON.stringify chỉ dùng để escape từng chuỗi (an toàn cho ASCII);
 * thứ tự và dấu phân cách do hàm này quyết, không phụ thuộc thứ tự key
 * của object truyền vào.
 */
export function canonicalLicensePayload(p: SignedLicensePayload): string {
  return (
    `{"v":${p.v},"kid":${JSON.stringify(p.kid)},` +
    `"keyHash":${JSON.stringify(p.keyHash)},` +
    `"plan":${JSON.stringify(p.plan)},"exp":${p.exp},` +
    `"mid":${p.mid === null ? "null" : JSON.stringify(p.mid)},` +
    `"iat":${p.iat},"maxMachines":${p.maxMachines}}`
  );
}

/** base64url (không padding) của bytes — dùng cho token license. */
export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Giải base64url; trả null khi chuỗi không hợp lệ. */
export function base64UrlDecode(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) return null;
  const padded =
    value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export type SignedLicenseParse =
  { ok: true; license: SignedLicense } | { ok: false; reason: string };

const TOKEN_PATTERN = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/;

function formatLicenseDate(expMs: number): string {
  return new Date(expMs).toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

type PayloadCheck = { ok: true; payload: SignedLicensePayload } | { ok: false; reason: string };

function checkPayloadShape(raw: unknown): PayloadCheck {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, reason: "License không đúng định dạng (payload phải là object)." };
  }
  const o = raw as Record<string, unknown>;
  if (o["v"] !== 2) {
    return { ok: false, reason: "License không đúng phiên bản (cần v2)." };
  }
  if (typeof o["kid"] !== "string" || o["kid"].length === 0) {
    return { ok: false, reason: "License thiếu mã khóa (kid)." };
  }
  if (typeof o["keyHash"] !== "string" || !/^[0-9a-f]{64}$/.test(o["keyHash"])) {
    return { ok: false, reason: "License thiếu mã key (keyHash)." };
  }
  if (o["plan"] !== "pro-execution" && o["plan"] !== "pro-full" && o["plan"] !== "vip") {
    return { ok: false, reason: "License có gói không hợp lệ." };
  }
  if (typeof o["exp"] !== "number" || !Number.isFinite(o["exp"])) {
    return { ok: false, reason: "License thiếu hạn dùng (exp)." };
  }
  if (o["mid"] !== null && (typeof o["mid"] !== "string" || !/^[0-9a-f]{64}$/.test(o["mid"]))) {
    return { ok: false, reason: "License có mã máy không hợp lệ." };
  }
  if (typeof o["iat"] !== "number" || !Number.isFinite(o["iat"])) {
    return { ok: false, reason: "License thiếu thời điểm phát hành (iat)." };
  }
  if (o["maxMachines"] !== 2 && o["maxMachines"] !== 3) {
    return { ok: false, reason: "License có giới hạn máy không hợp lệ." };
  }
  return {
    ok: true,
    payload: {
      v: 2,
      kid: o["kid"],
      keyHash: o["keyHash"],
      plan: o["plan"],
      exp: o["exp"],
      mid: o["mid"],
      iat: o["iat"],
      maxMachines: o["maxMachines"],
    },
  };
}

/**
 * Tách token thành payload + chữ ký, kiểm tra hình dạng payload và tính
 * canonical của nó. Chưa verify chữ ký — xem verifySignedLicense().
 */
export function parseSignedLicenseToken(token: string): SignedLicenseParse {
  const trimmed = token.trim();
  const match = TOKEN_PATTERN.exec(trimmed);
  if (match === null) {
    return {
      ok: false,
      reason: "License không đúng định dạng (cần 2 phần, dán lại license đã ký).",
    };
  }
  const payloadBytes = base64UrlDecode(match[1] ?? "");
  const signatureBytes = base64UrlDecode(match[2] ?? "");
  if (payloadBytes === null || signatureBytes === null) {
    return { ok: false, reason: "License không đọc được (mã base64url sai)." };
  }
  if (signatureBytes.length !== 64) {
    return { ok: false, reason: "Chữ ký license không đúng độ dài (cần 64 byte)." };
  }
  let payloadText: string;
  try {
    payloadText = new TextDecoder("utf-8", { fatal: true }).decode(payloadBytes);
  } catch {
    return { ok: false, reason: "License không đọc được (payload không phải UTF-8)." };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(payloadText) as unknown;
  } catch {
    return { ok: false, reason: "License không đọc được (payload không phải JSON)." };
  }
  const checked = checkPayloadShape(raw);
  if (!checked.ok) return checked;
  const payload = checked.payload;
  // Payload phải đúng canonical — chữ ký được ký trên đúng bytes này.
  if (canonicalLicensePayload(payload) !== payloadText) {
    return {
      ok: false,
      reason: "License không đúng định dạng canonical — dán lại license đã ký.",
    };
  }
  return {
    ok: true,
    license: {
      payload,
      signatureB64Url: match[2] ?? "",
      canonical: payloadText,
      token: trimmed,
    },
  };
}

/** Mã lý do verify (để UI/test phân biệt, reason là câu chữ cho người dùng). */
export type VerifyCode =
  | "bad-format"
  | "unknown-kid"
  | "placeholder-key"
  | "bad-signature"
  | "expired"
  | "machine-mismatch"
  | "machine-unreadable"
  | "crypto-unavailable";

export type VerifySignedLicenseResult =
  | { ok: true; license: SignedLicense }
  | { ok: false; code: VerifyCode; reason: string; expiresAtMs?: number };

function subtleCrypto(): SubtleCrypto | null {
  try {
    const cryptoObj = globalThis.crypto;
    if (cryptoObj === undefined || cryptoObj.subtle === undefined) return null;
    return cryptoObj.subtle;
  } catch {
    return null;
  }
}

/**
 * Verify license đã ký (offline, §2.2): tách 2 phần → kid có trong public
 * key nhúng không → verify chữ ký Ed25519 → plan hợp lệ (đã kiểm ở
 * parse) → exp chưa qua → mid khớp mã máy local. Hỏng bước nào → Free +
 * lý do cụ thể. Không bao giờ throw vì input xấu.
 *
 * @param machineHash — SHA-256 hex của mã máy local (lệnh Rust
 *   machine_fingerprint); null khi không đọc được mã máy (vd. bản web) —
 *   license gắn máy sẽ bị từ chối, license mid=null vẫn qua.
 * @param publicKeys — map kid → public key (mặc định key nhúng trong app;
 *   test truyền map khóa tạm).
 * @param opts.skipMachineCheck — chỉ bỏ qua so sánh mid (QC-6: refresh
 *   khi không đọc được mã máy vẫn verify chữ ký, không cần mã máy).
 *   Không bỏ qua bất kỳ bước nào khác.
 */
export async function verifySignedLicense(
  token: string,
  machineHash: string | null,
  nowMs: number,
  publicKeys: EmbeddedPublicKeys = EMBEDDED_PUBLIC_KEYS,
  opts: { skipMachineCheck?: boolean } = {},
): Promise<VerifySignedLicenseResult> {
  const parsed = parseSignedLicenseToken(token);
  if (!parsed.ok) return { ok: false, code: "bad-format", reason: parsed.reason };
  const { payload, canonical } = parsed.license;
  const pubB64 = publicKeys[payload.kid];
  if (pubB64 === undefined) {
    return {
      ok: false,
      code: "unknown-kid",
      reason:
        "License dùng mã khóa chưa có trong bản app này — cập nhật app lên bản mới rồi thử lại.",
    };
  }
  if (isPlaceholderPublicKey(pubB64)) {
    return {
      ok: false,
      code: "placeholder-key",
      reason:
        "Chưa cấu hình public key thật — người bán cần thay placeholder bằng public key thật trước khi bán Pro lần đầu.",
    };
  }
  const pubBytes = base64UrlDecode(pubB64);
  if (pubBytes === null || pubBytes.length !== 32) {
    return {
      ok: false,
      code: "unknown-kid",
      reason: "Public key nhúng trong app không hợp lệ — cập nhật app lên bản mới rồi thử lại.",
    };
  }
  const subtle = subtleCrypto();
  if (subtle === null) {
    return {
      ok: false,
      code: "crypto-unavailable",
      reason:
        "Trình duyệt/webview trên máy này không hỗ trợ xác minh chữ ký (WebCrypto) — cập nhật WebView2 rồi thử lại.",
    };
  }
  const signatureBytes = base64UrlDecode(parsed.license.signatureB64Url);
  if (signatureBytes === null) {
    return { ok: false, code: "bad-format", reason: "Chữ ký license không đọc được." };
  }
  let valid: boolean;
  try {
    const key = await subtle.importKey(
      "raw",
      new Uint8Array(pubBytes),
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    valid = await subtle.verify(
      { name: "Ed25519" },
      key,
      new Uint8Array(signatureBytes),
      new TextEncoder().encode(canonical),
    );
  } catch {
    return {
      ok: false,
      code: "bad-signature",
      reason: "License không xác minh được chữ ký — kiểm tra lại license đã dán.",
    };
  }
  if (!valid) {
    return {
      ok: false,
      code: "bad-signature",
      reason: "License không xác minh được chữ ký — kiểm tra lại license đã dán.",
    };
  }
  if (payload.exp <= nowMs) {
    return {
      ok: false,
      code: "expired",
      reason: `License đã hết hạn ngày ${formatLicenseDate(payload.exp)} — hiện dùng gói Free.`,
      expiresAtMs: payload.exp,
    };
  }
  if (payload.mid !== null && opts.skipMachineCheck !== true) {
    if (machineHash === null) {
      // Khác machine-mismatch: mã máy đọc không được (không phải license
      // gắn máy khác) — 1 mã = 1 lý do (R5 §5, ghi chú nhỏ).
      return {
        ok: false,
        code: "machine-unreadable",
        reason: "Không đọc được mã máy trên máy này — kích hoạt cần bản desktop.",
      };
    }
    if (payload.mid.toLowerCase() !== machineHash.toLowerCase()) {
      return {
        ok: false,
        code: "machine-mismatch",
        reason:
          "License này gắn với máy khác — dùng đúng máy đã kích hoạt hoặc hủy kích hoạt máy cũ.",
      };
    }
  }
  return { ok: true, license: parsed.license };
}

/** Kết quả kích hoạt bằng license đã ký. Thất bại giữ nguyên `code` của
 * verify để UI phân biệt lý do (vd. machine-mismatch → key lic.machineMismatch),
 * và `expiresAtMs` khi hết hạn để UI định dạng ngày theo ngôn ngữ. */
export type SignedActivationResult =
  | { ok: true; license: LicenseState }
  | { ok: false; code: VerifyCode; reason: string; expiresAtMs?: number };

/**
 * Kích hoạt license đã ký thành LicenseState (lưu qua LicenseStore).
 * lastVerifiedAtMs = null ở lát 1 (chưa có kiểm tra máy chủ — lát 2);
 * lastSeenMs = nowMs (mốc chống chỉnh đồng hồ, D-LIC-09).
 * opts.skipMachineCheck xem verifySignedLicense() (QC-6).
 */
export async function activateSignedLicense(
  token: string,
  machineHash: string | null,
  nowMs: number,
  publicKeys: EmbeddedPublicKeys = EMBEDDED_PUBLIC_KEYS,
  opts: { skipMachineCheck?: boolean } = {},
): Promise<SignedActivationResult> {
  const verified = await verifySignedLicense(token, machineHash, nowMs, publicKeys, opts);
  if (!verified.ok) {
    return {
      ok: false,
      code: verified.code,
      reason: verified.reason,
      ...(verified.expiresAtMs !== undefined ? { expiresAtMs: verified.expiresAtMs } : {}),
    };
  }
  const p = verified.license.payload;
  return {
    ok: true,
    license: {
      plan: p.plan,
      expiresAtMs: p.exp,
      status: "active",
      source: "signed",
      keyId: p.kid,
      machineHash: p.mid,
      token: verified.license.token,
      lastVerifiedAtMs: null,
      lastSeenMs: nowMs,
    },
  };
}
