import { describe, expect, it } from "vitest";
import { adminNote, formatLicenseSummary } from "./licenseUi.js";
import { NO_LICENSE, type LicenseState } from "@goldpulse/licensing";

const NOW = Date.parse("2026-11-30T09:00:00+07:00");
const DAY = 24 * 60 * 60 * 1000;

describe("formatLicenseSummary", () => {
  it("chưa có license → gói Free", () => {
    expect(formatLicenseSummary(NO_LICENSE, NOW)).toContain("gói Free");
  });

  it("Pro còn hạn → nêu gói + ngày hết hạn", () => {
    const license: LicenseState = {
      plan: "pro",
      expiresAtMs: NOW + 30 * DAY,
      status: "active",
      source: "local",
    };
    const text = formatLicenseSummary(license, NOW);
    expect(text).toContain("Pro");
    expect(text).toContain("30/12/2026");
  });

  it("Pro hết hạn → nêu đã hết hạn + đang dùng Free", () => {
    const license: LicenseState = {
      plan: "pro",
      expiresAtMs: NOW - DAY,
      status: "active",
      source: "local",
    };
    const text = formatLicenseSummary(license, NOW);
    expect(text).toContain("hết hạn");
    expect(text).toContain("29/11/2026");
    expect(text).toContain("Free");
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
