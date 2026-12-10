/**
 * Test licenseStore desktop — ADM-HIDE (ADR-0059; LIC-HARD lát 1, LIC-12).
 *
 * ĐỔI KỲ VỌNG SO VỚI LIC-HARD LÁT 1 (ghi rõ — không lặng lẽ sửa test):
 * - ADM-HIDE (D-ADM-01/03): phiên Admin BỎ HẲN — xóa toàn bộ describe
 *   "createLocalSessionStore — vai trò Admin/User" cùng các import
 *   SESSION_STORAGE_KEY / loadSessionState / saveSessionState /
 *   USER_SESSION.
 * - MỚI (D-ADM-03): migrateLegacyAdminSession() — xóa key phiên Admin
 *   cũ `goldpulse.session.v1` ở lần chạy đầu tiên, trả true khi đã xóa.
 * - Khóa lưu trữ v2 ("goldpulse.license.v2"): dữ liệu v1 không còn được
 *   đọc (key v1 khai tử, LIC-02). Lưu license đã ký (token) thay cho
 *   plan+hạn rời; key thô không lưu (như cũ).
 * - MỚI: refreshStoredLicense() verify lại token đã lưu — sửa token →
 *   verify trượt → Free (LIC-12); token hợp lệ → giữ + neo lastSeenMs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, createPrivateKey, sign as nodeSign } from "node:crypto";
import {
  LICENSE_STORAGE_KEY,
  clearLicenseState,
  createLocalLicenseStore,
  loadLicenseState,
  migrateLegacyAdminSession,
  refreshStoredLicense,
  saveLicenseState,
} from "./licenseStore.js";
import {
  NO_LICENSE,
  activateSignedLicense,
  base64UrlEncode,
  canonicalLicensePayload,
  type LicenseState,
} from "@goldpulse/licensing";

const NOW = Date.parse("2026-12-08T09:00:00+07:00");
const DAY = 24 * 60 * 60 * 1000;
const MID_A = "408f60cd205b03a0ce0fde5965f1c1661e17623618561b59d71c24621449f4f8";
const MID_B = createHash("sha256").update("test-machine-b", "utf8").digest("hex");
const EXP = Date.parse("2027-06-01T00:00:00Z");

/** Cặp khóa test tạm (seed công khai — xem signedLicense.test.ts). */
const TEST_SEED_LABEL = "goldpulse-lic-hard-test-vector-v1";
const TEST_PUBKEY = "DpL6LCEIrHphn_IBR5ItJYfHHaKSivxeS0a0au-pk5g";
const TEST_KEYS_MAP = { "lic-2026-01": TEST_PUBKEY };

function testToken(exp: number = EXP, mid: string | null = MID_A): string {
  const seed = createHash("sha256").update(TEST_SEED_LABEL, "utf8").digest();
  const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]);
  const privateKey = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  const payload = {
    v: 2 as const,
    kid: "lic-2026-01",
    keyHash: "2d495cc31fe0d2ff91431c9ad900982156a789fb289223f9fabe343341aee73a",
    plan: "pro-execution" as const,
    exp,
    mid,
    iat: Date.parse("2026-12-08T00:00:00Z"),
    maxMachines: 2 as const,
  };
  const canonical = canonicalLicensePayload(payload);
  const sig = nodeSign(null, Buffer.from(canonical, "utf8"), privateKey).toString("base64url");
  return `${base64UrlEncode(new TextEncoder().encode(canonical))}.${sig}`;
}

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createLocalLicenseStore — localStorage v2, không lưu key thô", () => {
  it("trống thì load null → loadLicenseState về Free", () => {
    expect(createLocalLicenseStore().load()).toBeNull();
    expect(loadLicenseState()).toEqual(NO_LICENSE);
  });

  it("save/load giữ license đã ký; localStorage chứa token, không chứa key ngắn", async () => {
    const activated = await activateSignedLicense(testToken(), MID_A, NOW, {
      "lic-2026-01": TEST_PUBKEY,
    });
    expect(activated.ok).toBe(true);
    if (!activated.ok) return;
    saveLicenseState(activated.license);
    expect(loadLicenseState()).toEqual(activated.license);
    const raw = localStorage.getItem(LICENSE_STORAGE_KEY) ?? "";
    expect(raw).toContain("pro-execution");
    expect(raw).toContain("lic-2026-01");
    expect(raw).toContain(activated.license.token ?? "");
    expect(raw).not.toMatch(/GP-PRO|GP-VIP|GP-EX-|GP-PF-/);
  });

  it("clear xóa license về Free", () => {
    saveLicenseState({
      plan: "vip",
      expiresAtMs: NOW + 1000,
      status: "active",
      source: "signed",
      keyId: "lic-2026-01",
      machineHash: MID_A,
      token: testToken(),
      lastVerifiedAtMs: null,
      lastSeenMs: NOW,
    });
    clearLicenseState();
    expect(loadLicenseState()).toEqual(NO_LICENSE);
    expect(localStorage.getItem(LICENSE_STORAGE_KEY)).toBeNull();
  });

  it("JSON hỏng trong localStorage thì về Free, không throw", () => {
    localStorage.setItem(LICENSE_STORAGE_KEY, "{khong-phai-json");
    expect(loadLicenseState()).toEqual(NO_LICENSE);
    localStorage.setItem(LICENSE_STORAGE_KEY, JSON.stringify({ plan: "gold" }));
    expect(loadLicenseState()).toEqual(NO_LICENSE);
  });

  it("dữ liệu v1 (plan 'pro' cũ) không được đọc — về Free", () => {
    localStorage.setItem(
      LICENSE_STORAGE_KEY,
      JSON.stringify({ plan: "pro", expiresAtMs: NOW + 1000, status: "active", source: "local" }),
    );
    expect(loadLicenseState()).toEqual(NO_LICENSE);
  });
});

describe("refreshStoredLicense — verify lại token đã lưu (LIC-12, LIC-06)", () => {
  async function saveSignedToken(token: string, lastSeenMs: number = NOW): Promise<LicenseState> {
    const activated = await activateSignedLicense(token, MID_A, NOW, {
      "lic-2026-01": TEST_PUBKEY,
    });
    expect(activated.ok).toBe(true);
    if (!activated.ok) throw new Error("không kích hoạt được token test");
    const license = { ...activated.license, lastSeenMs };
    saveLicenseState(license);
    return license;
  }

  it("LIC-12: sửa token đã lưu → verify trượt → Free + xóa khỏi store", async () => {
    const saved = await saveSignedToken(testToken());
    const stored = JSON.parse(localStorage.getItem(LICENSE_STORAGE_KEY) ?? "{}") as Record<
      string,
      unknown
    >;
    const token = String(stored["token"] ?? "");
    // Đổi 1 ký tự trong phần payload của token.
    const tampered = `${token[0] === "A" ? "B" : "A"}${token.slice(1)}`;
    localStorage.setItem(LICENSE_STORAGE_KEY, JSON.stringify({ ...stored, token: tampered }));
    const result = await refreshStoredLicense(async () => MID_A, NOW, TEST_KEYS_MAP);
    expect(result).toEqual(NO_LICENSE);
    expect(loadLicenseState()).toEqual(NO_LICENSE);
    expect(localStorage.getItem(LICENSE_STORAGE_KEY)).toBeNull();
    expect(saved.plan).toBe("pro-execution");
  });

  it("token hợp lệ → giữ license + neo lastSeenMs lên đơn điệu", async () => {
    const saved = await saveSignedToken(testToken(), NOW);
    const result = await refreshStoredLicense(async () => MID_A, NOW + 2 * DAY, TEST_KEYS_MAP);
    expect(result.plan).toBe("pro-execution");
    expect(result.lastSeenMs).toBe(NOW + 2 * DAY);
    expect(result.status).toBe("active");
    expect(saved.lastSeenMs).toBe(NOW);
  });

  it("token gắn máy khác → verify trượt → Free", async () => {
    await saveSignedToken(testToken());
    const result = await refreshStoredLicense(async () => MID_B, NOW, TEST_KEYS_MAP);
    expect(result).toEqual(NO_LICENSE);
  });

  it("QC-6: không đọc được mã máy (bản web) → vẫn verify chữ ký, token hợp lệ thì giữ nguyên state", async () => {
    const saved = await saveSignedToken(testToken());
    const result = await refreshStoredLicense(async () => null, NOW, TEST_KEYS_MAP);
    expect(result).toEqual(saved);
  });

  it("QC-6: không đọc được mã máy NHƯNG token bị sửa → verify chữ ký trượt → Free + xóa khỏi store", async () => {
    await saveSignedToken(testToken());
    const stored = JSON.parse(localStorage.getItem(LICENSE_STORAGE_KEY) ?? "{}") as Record<
      string,
      unknown
    >;
    const token = String(stored["token"] ?? "");
    const tampered = `${token[0] === "A" ? "B" : "A"}${token.slice(1)}`;
    localStorage.setItem(LICENSE_STORAGE_KEY, JSON.stringify({ ...stored, token: tampered }));
    const result = await refreshStoredLicense(async () => null, NOW, TEST_KEYS_MAP);
    expect(result).toEqual(NO_LICENSE);
    expect(loadLicenseState()).toEqual(NO_LICENSE);
    expect(localStorage.getItem(LICENSE_STORAGE_KEY)).toBeNull();
  });

  it("không có license đã ký → trả Free, không throw", async () => {
    const result = await refreshStoredLicense(async () => MID_A, NOW, TEST_KEYS_MAP);
    expect(result).toEqual(NO_LICENSE);
  });
});

describe("migrateLegacyAdminSession — xóa key phiên Admin cũ một lần (ADM-HIDE, D-ADM-03)", () => {
  // Tên key legacy (GD7) — test ghi trực tiếp vào localStorage như bản cũ.
  const LEGACY_KEY = "goldpulse.session.v1";

  it("key admin còn sót → xóa + trả true; gọi lại → false (chỉ hiện thông báo 1 lần)", () => {
    localStorage.setItem(LEGACY_KEY, JSON.stringify({ role: "admin" }));
    expect(migrateLegacyAdminSession()).toBe(true);
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
    expect(migrateLegacyAdminSession()).toBe(false);
  });

  it("key user cũ cũng bị xóa (không giữ lén trạng thái phiên nào)", () => {
    localStorage.setItem(LEGACY_KEY, JSON.stringify({ role: "user" }));
    expect(migrateLegacyAdminSession()).toBe(true);
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
  });

  it("không có key → false, không làm gì", () => {
    expect(migrateLegacyAdminSession()).toBe(false);
  });

  it("giá trị hỏng vẫn bị xóa (không để sót key legacy)", () => {
    localStorage.setItem(LEGACY_KEY, "{khong-phai-json");
    expect(migrateLegacyAdminSession()).toBe(true);
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
  });

  it("xóa key phiên không đụng license đã lưu", () => {
    localStorage.setItem(LEGACY_KEY, JSON.stringify({ role: "admin" }));
    saveLicenseState({
      plan: "vip",
      expiresAtMs: NOW + 1000,
      status: "active",
      source: "signed",
      keyId: "lic-2026-01",
      machineHash: MID_A,
      token: testToken(),
      lastVerifiedAtMs: null,
      lastSeenMs: NOW,
    });
    expect(migrateLegacyAdminSession()).toBe(true);
    expect(loadLicenseState().plan).toBe("vip");
    expect(localStorage.getItem(LICENSE_STORAGE_KEY)).not.toBeNull();
  });
});
