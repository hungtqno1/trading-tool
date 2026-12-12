/**
 * Test store license — ADM-HIDE (ADR-0059; LIC-HARD lát 1).
 *
 * ĐỔI KỲ VỌNG SO VỚI LIC-HARD LÁT 1 (ghi rõ — không lặng lẽ sửa test):
 * - ADM-HIDE (D-ADM-01/05): phiên Admin BỎ HẲN — xóa toàn bộ describe
 *   "createMemorySessionStore + readSession + setAdminRole" cùng các
 *   import Session/ADMIN_SESSION/USER_SESSION. File này chỉ còn test
 *   store license.
 * - Fixture mang đủ field mới của LicenseState (source/keyId/machineHash/
 *   token/lastVerifiedAtMs/lastSeenMs).
 * - MỚI: license "local" có plan != free (key v1) bị loại về Free (LIC-02);
 *   license "signed" thiếu token bị loại (không verify được thì không cấp quyền).
 */
import { describe, expect, it } from "vitest";
import { NO_LICENSE, type LicenseState } from "./entitlement.js";
import { createMemoryLicenseStore, readLicense } from "./store.js";

const MID_A = "408f60cd205b03a0ce0fde5965f1c1661e17623618561b59d71c24621449f4f8";

const signedLicense: LicenseState = {
  plan: "pro-execution",
  expiresAtMs: Date.parse("2027-06-01T00:00:00Z"),
  status: "active",
  source: "signed",
  keyId: "lic-2026-01",
  machineHash: MID_A,
  token: "test-token",
  lastVerifiedAtMs: null,
  lastSeenMs: Date.parse("2026-12-08T09:00:00+07:00"),
};

describe("createMemoryLicenseStore + readLicense", () => {
  it("trống thì về NO_LICENSE (Free)", () => {
    expect(readLicense(createMemoryLicenseStore())).toEqual(NO_LICENSE);
  });

  it("save/load giữ nguyên license đã ký; clear về Free", () => {
    const store = createMemoryLicenseStore();
    store.save(signedLicense);
    expect(readLicense(store)).toEqual(signedLicense);
    store.clear();
    expect(readLicense(store)).toEqual(NO_LICENSE);
  });

  it("dữ liệu hỏng (plan/status/hạn/source không hợp lệ) thì về Free, không throw", () => {
    const badPlan = createMemoryLicenseStore({
      plan: "gold",
      expiresAtMs: null,
      status: "active",
      source: "signed",
    } as unknown as LicenseState);
    expect(readLicense(badPlan)).toEqual(NO_LICENSE);

    const badStatus = createMemoryLicenseStore({
      ...signedLicense,
      status: "pending",
    } as unknown as LicenseState);
    expect(readLicense(badStatus)).toEqual(NO_LICENSE);

    const badExpiry = createMemoryLicenseStore({
      ...signedLicense,
      expiresAtMs: Number.NaN,
    });
    expect(readLicense(badExpiry)).toEqual(NO_LICENSE);

    const badSource = createMemoryLicenseStore({
      ...signedLicense,
      source: "server",
    } as unknown as LicenseState);
    expect(readLicense(badSource)).toEqual(NO_LICENSE);
  });

  it("LIC-02: license local có plan != free (key v1) bị loại về Free", () => {
    const retired = createMemoryLicenseStore({
      plan: "pro-execution",
      expiresAtMs: Date.parse("2027-06-01T00:00:00Z"),
      status: "active",
      source: "local",
      keyId: null,
      machineHash: null,
      token: null,
      lastVerifiedAtMs: null,
      lastSeenMs: null,
    });
    expect(readLicense(retired)).toEqual(NO_LICENSE);
  });

  it("license signed thiếu token bị loại (không verify được thì không cấp quyền)", () => {
    const noToken = createMemoryLicenseStore({ ...signedLicense, token: null });
    expect(readLicense(noToken)).toEqual(NO_LICENSE);
    const emptyToken = createMemoryLicenseStore({ ...signedLicense, token: "" });
    expect(readLicense(emptyToken)).toEqual(NO_LICENSE);
  });

  it("license signed thiếu field mới (dữ liệu cũ) được bù null và vẫn đọc được", () => {
    const legacy = createMemoryLicenseStore({
      plan: "pro-execution",
      expiresAtMs: signedLicense.expiresAtMs,
      status: "active",
      source: "signed",
      token: "test-token",
    } as unknown as LicenseState);
    const read = readLicense(legacy);
    expect(read.plan).toBe("pro-execution");
    expect(read.keyId).toBeNull();
    expect(read.machineHash).toBeNull();
    expect(read.lastVerifiedAtMs).toBeNull();
    expect(read.lastSeenMs).toBeNull();
  });

  it("store lỗi khi load thì về Free, không throw", () => {
    const throwing = {
      load(): LicenseState | null {
        throw new Error("đọc lỗi");
      },
      save(): void {},
      clear(): void {},
    };
    expect(readLicense(throwing)).toEqual(NO_LICENSE);
  });
});
