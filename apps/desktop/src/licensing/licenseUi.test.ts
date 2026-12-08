import { describe, expect, it } from "vitest";
import { adminNote, formatLicenseSummary } from "./licenseUi.js";
import { NO_LICENSE, type LicenseState } from "@goldpulse/licensing";

const NOW = Date.parse("2026-11-30T09:00:00+07:00");
const DAY = 24 * 60 * 60 * 1000;

describe("formatLicenseSummary", () => {
  it("chưa có license → gói Free", () => {
    expect(formatLicenseSummary(NO_LICENSE, NOW)).toContain("gói Free");
  });

  it("Pro Execution còn hạn → nêu gói + ngày hết hạn", () => {
    const license: LicenseState = {
      plan: "pro-execution",
      expiresAtMs: NOW + 30 * DAY,
      status: "active",
      source: "signed",
      keyId: "lic-2026-01",
      machineHash: null,
      token: "test-token",
      lastVerifiedAtMs: null,
      lastSeenMs: NOW,
    };
    const text = formatLicenseSummary(license, NOW);
    expect(text).toContain("Pro Execution");
    expect(text).toContain("30/12/2026");
  });

  it("Pro hết hạn → nêu đã hết hạn + đang dùng Free", () => {
    const license: LicenseState = {
      plan: "pro-execution",
      expiresAtMs: NOW - DAY,
      status: "active",
      source: "signed",
      keyId: "lic-2026-01",
      machineHash: null,
      token: "test-token",
      lastVerifiedAtMs: null,
      lastSeenMs: NOW - DAY,
    };
    const text = formatLicenseSummary(license, NOW);
    expect(text).toContain("hết hạn");
    expect(text).toContain("29/11/2026");
    expect(text).toContain("Free");
  });

  it("LIC-02: key v1 (local) → báo 'key cũ', không báo hết hạn", () => {
    const license: LicenseState = {
      plan: "pro-execution",
      expiresAtMs: NOW + 30 * DAY,
      status: "active",
      source: "local",
      keyId: null,
      machineHash: null,
      token: null,
      lastVerifiedAtMs: null,
      lastSeenMs: null,
    };
    const text = formatLicenseSummary(license, NOW);
    expect(text).toContain("Key cũ không còn dùng được");
    expect(text).not.toContain("hết hạn");
  });

  it("LIC-02 + i18n: key v1 ở chế độ EN → câu lic.oldKeyRetired tiếng Anh", () => {
    const license: LicenseState = {
      plan: "pro-execution",
      expiresAtMs: NOW + 30 * DAY,
      status: "active",
      source: "local",
      keyId: null,
      machineHash: null,
      token: null,
      lastVerifiedAtMs: null,
      lastSeenMs: null,
    };
    const text = formatLicenseSummary(license, NOW, "en");
    expect(text).toBe("This old key no longer works — contact the seller for a replacement key.");
  });

  it("LIC-06: đồng hồ lùi (suspended) → báo chỉnh đúng giờ", () => {
    const license: LicenseState = {
      plan: "pro-execution",
      expiresAtMs: NOW + 30 * DAY,
      status: "active",
      source: "signed",
      keyId: "lic-2026-01",
      machineHash: null,
      token: "test-token",
      lastVerifiedAtMs: null,
      lastSeenMs: NOW + DAY,
    };
    const text = formatLicenseSummary(license, NOW);
    expect(text).toContain("Đồng hồ");
  });
});

describe("adminNote", () => {
  it("admin → ghi rõ toàn quyền + local, chưa phải đăng nhập server", () => {
    const text = adminNote({ role: "admin" });
    expect(text).toContain("ADMIN");
    expect(text).toContain("toàn quyền");
    expect(text).toContain("local");
  });

  it("user thường → ghi rõ Pro/VIP bị khóa theo license", () => {
    const text = adminNote({ role: "user" });
    expect(text).toContain("khóa");
    expect(text).toContain("Admin");
  });
});
