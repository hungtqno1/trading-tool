import { describe, expect, it } from "vitest";
import { ADMIN_SESSION, NO_LICENSE, USER_SESSION, type LicenseState } from "./entitlement.js";
import {
  createMemoryLicenseStore,
  createMemorySessionStore,
  readLicense,
  readSession,
  setAdminRole,
} from "./store.js";

const proLicense: LicenseState = {
  plan: "pro",
  expiresAtMs: Date.parse("2027-11-30T09:00:00+07:00"),
  status: "active",
  source: "local",
};

describe("createMemoryLicenseStore + readLicense", () => {
  it("trống thì về NO_LICENSE (Free)", () => {
    expect(readLicense(createMemoryLicenseStore())).toEqual(NO_LICENSE);
  });

  it("save/load giữ nguyên license; clear về Free", () => {
    const store = createMemoryLicenseStore();
    store.save(proLicense);
    expect(readLicense(store)).toEqual(proLicense);
    store.clear();
    expect(readLicense(store)).toEqual(NO_LICENSE);
  });

  it("dữ liệu hỏng (plan/status/hạn không hợp lệ) thì về Free, không throw", () => {
    const badPlan = createMemoryLicenseStore({
      plan: "gold",
      expiresAtMs: null,
      status: "active",
      source: "local",
    } as unknown as LicenseState);
    expect(readLicense(badPlan)).toEqual(NO_LICENSE);

    const badStatus = createMemoryLicenseStore({
      ...proLicense,
      status: "pending",
    } as unknown as LicenseState);
    expect(readLicense(badStatus)).toEqual(NO_LICENSE);

    const badExpiry = createMemoryLicenseStore({
      ...proLicense,
      expiresAtMs: Number.NaN,
    });
    expect(readLicense(badExpiry)).toEqual(NO_LICENSE);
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

describe("createMemorySessionStore + readSession + setAdminRole", () => {
  it("trống thì về phiên user thường", () => {
    expect(readSession(createMemorySessionStore())).toEqual(USER_SESSION);
  });

  it("setAdminRole(true) lưu phiên Admin, (false) về user", () => {
    const store = createMemorySessionStore();
    expect(setAdminRole(store, true)).toEqual(ADMIN_SESSION);
    expect(readSession(store)).toEqual(ADMIN_SESSION);
    expect(setAdminRole(store, false)).toEqual(USER_SESSION);
    expect(readSession(store)).toEqual(USER_SESSION);
  });

  it("dữ liệu hỏng thì về user, không throw", () => {
    const bad = createMemorySessionStore({ role: "super" } as never);
    expect(readSession(bad)).toEqual(USER_SESSION);
  });
});
