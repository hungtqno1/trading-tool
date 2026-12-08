/**
 * Test key ngắn — LIC-HARD lát 1 (LIC-02: key v1 khai tử; key v2 chỉ là định danh).
 *
 * ĐỔI KỲ VỌNG SO VỚI GD7 (ghi rõ — không lặng lẽ sửa test):
 * - GD7: key Pro/VIP checksum đúng thì activateLicenseKey() cấp quyền.
 * - LIC-HARD lát 1 (D-LIC-02): key ngắn KHÔNG còn cấp quyền — quyền nằm
 *   trong license đã ký Ed25519. activateLicenseKey() luôn từ chối:
 *   key v1 → lý do "key cũ…", key v2 hợp lệ → lý do "key ngắn chỉ là
 *   mã định danh…". Kích hoạt thật: activateSignedLicense()
 *   (signedLicense.test.ts).
 * - `issueOfflineLicenseKey` đã XÓA khỏi package (phát hành chuyển sang
 *   scripts/licensing/issue-license.mjs). Test này tự tính checksum bằng
 *   bản sao thuật toán GD7 (ghi chú rõ) để dựng key v1/v2 có checksum đúng.
 */
import { describe, expect, it } from "vitest";
import {
  OLD_KEY_RETIRED_REASON,
  SHORT_KEY_NO_GRANT_REASON,
  activateLicenseKey,
  parseLicenseKey,
  planLabelOfKey,
} from "./key.js";

// Bản sao thuật toán checksumOf GD7 (packages/licensing/src/key.ts) —
// chỉ dùng trong test để dựng key có checksum đúng, vì hàm phát hành
// đã chuyển sang scripts/ và không còn export từ package.
function checksumOf(payload8: string): string {
  const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const MOD = 36 ** 4;
  let value = 0;
  for (let i = 0; i < payload8.length; i += 1) {
    value = (value + (i + 1) * payload8.charCodeAt(i)) % MOD;
  }
  let out = "";
  let rest = value;
  for (let i = 0; i < 4; i += 1) {
    out = ALPHABET[rest % 36] + out;
    rest = Math.floor(rest / 36);
  }
  return out;
}

function v2Key(tag: "EX" | "PF" | "VIP", serial8: string): string {
  return `GP-${tag}-${serial8.slice(0, 4)}-${serial8.slice(4)}-${checksumOf(serial8)}`;
}
function v1Key(tag: "PRO" | "VIP", serial8: string): string {
  return `GP-${tag}-${serial8.slice(0, 4)}-${serial8.slice(4)}-${checksumOf(serial8)}`;
}

const EX_KEY = v2Key("EX", "AB12CD34");
const PF_KEY = v2Key("PF", "EF56GH78");
const VIP_KEY = v2Key("VIP", "ZZ99YY88");
const V1_PRO_KEY = v1Key("PRO", "AB12CD34");
const V1_VIP_KEY = v1Key("VIP", "ZZ99YY88");

describe("parseLicenseKey — key v2 (định danh) + key v1 (khai tử)", () => {
  it("key v2 Pro Execution / Pro Full / VIP hợp lệ parse đúng plan", () => {
    expect(EX_KEY).toMatch(/^GP-EX-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    const ex = parseLicenseKey(EX_KEY);
    expect(ex.ok).toBe(true);
    if (ex.ok) {
      expect(ex.plan).toBe("pro-execution");
      expect(planLabelOfKey(ex)).toBe("Pro Execution");
    }
    const pf = parseLicenseKey(PF_KEY);
    expect(pf.ok).toBe(true);
    if (pf.ok) expect(pf.plan).toBe("pro-full");
    const vip = parseLicenseKey(VIP_KEY);
    expect(vip.ok).toBe(true);
    if (vip.ok) expect(vip.plan).toBe("vip");
  });

  it("chấp nhận chữ thường + khoảng trắng thừa (normalize trước khi check)", () => {
    expect(parseLicenseKey(`  ${EX_KEY.toLowerCase()}  `).ok).toBe(true);
  });

  it("sai định dạng: thiếu nhóm, sai prefix, sai plan", () => {
    for (const bad of [
      "",
      "GP-EX-AB12-CD34",
      "GP-STD-AB12-CD34-XXXX",
      "XX-EX-AB12-CD34-XXXX",
      "GP-EX-AB12-CD34-XXXX",
      "GP-EX-ab12-cd34-xxxx",
    ]) {
      const r = parseLicenseKey(bad);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason.length).toBeGreaterThan(0);
    }
  });

  it("đúng định dạng nhưng sai checksum thì bị từ chối", () => {
    const last = EX_KEY[EX_KEY.length - 1] ?? "";
    const wrong = EX_KEY.slice(0, -1) + (last === "0" ? "1" : "0");
    const r = parseLicenseKey(wrong);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("checksum");
  });

  it("đổi 1 ký tự payload thì checksum cũ không còn khớp", () => {
    const tampered = `GP-EX-${EX_KEY.slice(6, 10)}-XXXX-${EX_KEY.slice(16)}`;
    expect(parseLicenseKey(tampered).ok).toBe(false);
  });

  it("LIC-02: key v1 PRO checksum đúng → từ chối với lý do 'key cũ', retired=true", () => {
    const r = parseLicenseKey(V1_PRO_KEY);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.retired).toBe(true);
      expect(r.reason).toBe(OLD_KEY_RETIRED_REASON);
    }
  });

  it("key v1 VIP trùng định dạng GP-VIP- với key v2 nên parse như key v2 — vẫn không cấp quyền", () => {
    // Va chạm định dạng (xem key.ts): GP-VIP- là prefix chung của cả hai
    // thế hệ. Không phân biệt được — nhưng cả hai đều không cấp quyền
    // (activateLicenseKey từ chối mọi key ngắn), nên không có lỗ hổng.
    const r = parseLicenseKey(V1_VIP_KEY);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.plan).toBe("vip");
    expect(activateLicenseKey(V1_VIP_KEY).ok).toBe(false);
  });

  it("key v1 sai checksum → lỗi checksum thường (không nhận diện là key cũ)", () => {
    const last = V1_PRO_KEY[V1_PRO_KEY.length - 1] ?? "";
    const wrong = V1_PRO_KEY.slice(0, -1) + (last === "0" ? "1" : "0");
    const r = parseLicenseKey(wrong);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.retired).toBeUndefined();
      expect(r.reason).toContain("checksum");
    }
  });
});

describe("activateLicenseKey — lát 1 KHÔNG còn cấp quyền từ key ngắn (LIC-02)", () => {
  it("key v2 hợp lệ vẫn bị từ chối — key ngắn chỉ là mã định danh", () => {
    for (const key of [EX_KEY, PF_KEY, VIP_KEY]) {
      const r = activateLicenseKey(key);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toBe(SHORT_KEY_NO_GRANT_REASON);
    }
  });

  it("key v1 → từ chối với lý do 'key cũ'", () => {
    const r = activateLicenseKey(V1_PRO_KEY);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe(OLD_KEY_RETIRED_REASON);
  });

  it("key sai thì không kích hoạt, kèm lý do", () => {
    const r = activateLicenseKey("GP-EX-AB12-CD34-XXXX");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason.length).toBeGreaterThan(0);
  });
});

describe("ShortKeyCode — mã lý do cho UI map key i18n (R5 §4A)", () => {
  it("moi duong that bai deu co code dung (1 ma = 1 ly do)", () => {
    const empty = parseLicenseKey("");
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.code).toBe("empty");
      expect(empty.reason).toBe("Chưa nhập license key.");
    }
    const badChecksum = parseLicenseKey("GP-EX-AB12-CD34-XXXX");
    expect(badChecksum.ok).toBe(false);
    if (!badChecksum.ok) expect(badChecksum.code).toBe("bad-checksum");
    const badFormat = parseLicenseKey("GP-XX-AB12-CD34-XXXX");
    expect(badFormat.ok).toBe(false);
    if (!badFormat.ok) expect(badFormat.code).toBe("bad-format");
    const retired = parseLicenseKey(V1_PRO_KEY);
    expect(retired.ok).toBe(false);
    if (!retired.ok) expect(retired.code).toBe("old-key-retired");
    const noGrant = activateLicenseKey(EX_KEY);
    expect(noGrant.ok).toBe(false);
    if (!noGrant.ok) {
      expect(noGrant.code).toBe("short-key-no-grant");
      expect(noGrant.reason).toBe(SHORT_KEY_NO_GRANT_REASON);
    }
  });
});
