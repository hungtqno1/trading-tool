import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LICENSE_STORAGE_KEY,
  SESSION_STORAGE_KEY,
  clearLicenseState,
  createLocalLicenseStore,
  loadLicenseState,
  loadSessionState,
  saveLicenseState,
  saveSessionState,
} from "./licenseStore.js";
import { NO_LICENSE, USER_SESSION } from "@goldpulse/licensing";

const NOW = Date.parse("2026-11-30T09:00:00+07:00");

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

describe("createLocalLicenseStore — localStorage, không lưu key thô", () => {
  it("trống thì load null → loadLicenseState về Free", () => {
    expect(createLocalLicenseStore().load()).toBeNull();
    expect(loadLicenseState()).toEqual(NO_LICENSE);
  });

  it("save/load giữ plan + hạn; localStorage chỉ chứa plan/hạn", () => {
    const license = {
      plan: "pro" as const,
      expiresAtMs: NOW + 365 * 24 * 60 * 60 * 1000,
      status: "active" as const,
      source: "local" as const,
    };
    saveLicenseState(license);
    expect(loadLicenseState()).toEqual(license);
    const raw = localStorage.getItem(LICENSE_STORAGE_KEY) ?? "";
    expect(raw).toContain("pro");
    expect(raw).not.toMatch(/GP-PRO|GP-VIP/);
  });

  it("clear xóa license về Free", () => {
    saveLicenseState({
      plan: "vip",
      expiresAtMs: NOW + 1000,
      status: "active",
      source: "local",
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
});

describe("createLocalSessionStore — vai trò Admin/User", () => {
  it("trống thì về user thường", () => {
    expect(loadSessionState()).toEqual(USER_SESSION);
  });

  it("save/load giữ vai trò admin", () => {
    saveSessionState({ role: "admin" });
    expect(loadSessionState()).toEqual({ role: "admin" });
    expect(localStorage.getItem(SESSION_STORAGE_KEY)).toContain("admin");
    saveSessionState({ role: "user" });
    expect(loadSessionState()).toEqual({ role: "user" });
  });

  it("dữ liệu hỏng thì về user, không throw", () => {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ role: "super" }));
    expect(loadSessionState()).toEqual(USER_SESSION);
  });
});
