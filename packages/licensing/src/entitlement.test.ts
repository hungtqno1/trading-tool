/**
 * Test entitlement — LIC-HARD lát 1.
 *
 * ĐỔI KỲ VỌNG SO VỚI GD7 (ghi rõ — không lặng lẽ sửa test):
 * - Tầng `pro` đã XÓA; fixture dùng `pro-execution` / `pro-full`.
 * - LicenseState có thêm field: source, keyId, machineHash, token,
 *   lastVerifiedAtMs, lastSeenMs. Fixture signed license mang đủ field.
 * - MỚI: key v1 (source "local", plan != free) → expired + lý do "key cũ"
 *   (LIC-02); đồng hồ lùi → "suspended" + lý do đồng hồ (LIC-06);
 *   requiredPlan("execution.paper") = "pro-execution" (LIC-07).
 * - canUse() giữ nguyên chữ ký hàm; Admin bypass như GD7 (LIC-11).
 */
import { describe, expect, it } from "vitest";
import {
  ADMIN_SESSION,
  NO_LICENSE,
  USER_SESSION,
  canUse,
  effectivePlan,
  featureStatusList,
  isClockTampered,
  isLicenseActive,
  normalizeLicense,
  type LicenseState,
} from "./entitlement.js";
import { createAdminAuditLog } from "./audit.js";
import { ALL_FEATURES } from "./plans.js";

const NOW = Date.parse("2026-12-08T09:00:00+07:00");
const DAY = 24 * 60 * 60 * 1000;
const MID_A = "408f60cd205b03a0ce0fde5965f1c1661e17623618561b59d71c24621449f4f8";

function signedLicense(
  plan: LicenseState["plan"],
  expiresAtMs: number | null,
  overrides: Partial<LicenseState> = {},
): LicenseState {
  return {
    plan,
    expiresAtMs,
    status: "active",
    source: "signed",
    keyId: "lic-2026-01",
    machineHash: MID_A,
    token: "test-token",
    lastVerifiedAtMs: null,
    lastSeenMs: NOW,
    ...overrides,
  };
}

const proExActive = signedLicense("pro-execution", NOW + 30 * DAY);
const proFullActive = signedLicense("pro-full", NOW + 30 * DAY);
const vipActive = signedLicense("vip", NOW + 30 * DAY);
const proExExpired = signedLicense("pro-execution", NOW - DAY);
const proExExpiresNow = signedLicense("pro-execution", NOW);
// Key v1 GD7 (local, plan != free) — đã khai tử ở lát 1.
const retiredV1: LicenseState = {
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

describe("normalizeLicense / effectivePlan — hết hạn rớt về Free", () => {
  it("license còn hạn giữ nguyên plan + status, lastSeenMs neo ở NOW", () => {
    expect(normalizeLicense(proExActive, NOW)).toEqual(proExActive);
    expect(effectivePlan(proExActive, NOW)).toBe("pro-execution");
    expect(isLicenseActive(proExActive, NOW)).toBe(true);
  });

  it("license quá hạn 1 ngày: status thành expired, gói hiệu lực là free", () => {
    expect(normalizeLicense(proExExpired, NOW).status).toBe("expired");
    expect(effectivePlan(proExExpired, NOW)).toBe("free");
    expect(isLicenseActive(proExExpired, NOW)).toBe(false);
  });

  it("hết hạn đúng tại nowMs cũng tính là hết hạn (không grace period)", () => {
    expect(effectivePlan(proExExpiresNow, NOW)).toBe("free");
  });

  it("chưa có license (none) = free", () => {
    expect(effectivePlan(NO_LICENSE, NOW)).toBe("free");
    expect(isLicenseActive(NO_LICENSE, NOW)).toBe(false);
  });

  it("LIC-02: license local có plan != free (key v1) → expired, hiệu lực free", () => {
    expect(normalizeLicense(retiredV1, NOW).status).toBe("expired");
    expect(effectivePlan(retiredV1, NOW)).toBe("free");
    expect(isLicenseActive(retiredV1, NOW)).toBe(false);
  });

  it("LIC-06: đồng hồ lùi dưới lastSeenMs → suspended, hiệu lực free; đúng lại → active", () => {
    expect(isClockTampered(proExActive, NOW - DAY)).toBe(true);
    expect(isClockTampered(proExActive, NOW)).toBe(false);
    expect(normalizeLicense(proExActive, NOW - DAY).status).toBe("suspended");
    expect(effectivePlan(proExActive, NOW - DAY)).toBe("free");
    expect(normalizeLicense(proExActive, NOW + DAY).status).toBe("active");
  });
});

describe("canUse — user thường", () => {
  it("Free dùng được toàn bộ tính năng v1.0 (3 key R3 §10)", () => {
    for (const f of ["chart.realtime", "alerts.two-tier", "backtest.demo"] as const) {
      const r = canUse(f, NO_LICENSE, USER_SESSION, NOW);
      expect(r.allowed).toBe(true);
      expect(r.requiredPlan).toBe("free");
      expect(r.audit).toBeNull();
    }
  });

  it("Free bị khóa tính năng Pro/VIP, reason tiếng Việt nêu rõ gói cần", () => {
    const r = canUse("execution.paper", NO_LICENSE, USER_SESSION, NOW);
    expect(r.allowed).toBe(false);
    expect(r.requiredPlan).toBe("pro-execution");
    expect(r.reason).toContain("Pro Execution");
    expect(r.reason).toContain("Free");
    const vip = canUse("mobile.read", NO_LICENSE, USER_SESSION, NOW);
    expect(vip.allowed).toBe(false);
    expect(vip.requiredPlan).toBe("vip");
    expect(vip.reason).toContain("VIP");
  });

  it("LIC-07: Pro Execution mở execution.paper/live + journal.full, khóa scanner/backtest/sync", () => {
    expect(canUse("execution.paper", proExActive, USER_SESSION, NOW).allowed).toBe(true);
    expect(canUse("execution.live", proExActive, USER_SESSION, NOW).allowed).toBe(true);
    expect(canUse("journal.full", proExActive, USER_SESSION, NOW).allowed).toBe(true);
    expect(canUse("scanner.realtime", proExActive, USER_SESSION, NOW).allowed).toBe(false);
    expect(canUse("backtest.live", proExActive, USER_SESSION, NOW).allowed).toBe(false);
    expect(canUse("backtest.optimizer", proExActive, USER_SESSION, NOW).allowed).toBe(false);
    expect(canUse("sync.cloud", proExActive, USER_SESSION, NOW).allowed).toBe(false);
    expect(canUse("mobile.read", proExActive, USER_SESSION, NOW).allowed).toBe(false);
    expect(canUse("support.1-1", proExActive, USER_SESSION, NOW).allowed).toBe(false);
  });

  it("LIC-07: Pro Full mở đủ scanner/backtest/sync, vẫn khóa mobile/support 1-1", () => {
    expect(canUse("scanner.realtime", proFullActive, USER_SESSION, NOW).allowed).toBe(true);
    expect(canUse("backtest.live", proFullActive, USER_SESSION, NOW).allowed).toBe(true);
    expect(canUse("backtest.optimizer", proFullActive, USER_SESSION, NOW).allowed).toBe(true);
    expect(canUse("sync.cloud", proFullActive, USER_SESSION, NOW).allowed).toBe(true);
    expect(canUse("journal.full", proFullActive, USER_SESSION, NOW).allowed).toBe(true);
    expect(canUse("mobile.read", proFullActive, USER_SESSION, NOW).allowed).toBe(false);
    expect(canUse("support.1-1", proFullActive, USER_SESSION, NOW).allowed).toBe(false);
  });

  it("VIP mở tất cả 12 key", () => {
    for (const f of ALL_FEATURES) {
      expect(canUse(f, vipActive, USER_SESSION, NOW).allowed).toBe(true);
    }
  });

  it("Pro hết hạn: tính năng Pro bị khóa, reason nêu ngày hết hạn", () => {
    const r = canUse("scanner.realtime", proExExpired, USER_SESSION, NOW);
    expect(r.allowed).toBe(false);
    expect(r.reason).toContain("hết hạn");
    expect(r.reason).toContain("07/12/2026");
    // Tính năng Free vẫn mở khi license hết hạn.
    expect(canUse("alerts.two-tier", proExExpired, USER_SESSION, NOW).allowed).toBe(true);
  });

  it("LIC-02: key v1 bị khóa với lý do 'key cũ', không phải lý do hết hạn", () => {
    const r = canUse("execution.paper", retiredV1, USER_SESSION, NOW);
    expect(r.allowed).toBe(false);
    expect(r.reason).toContain("Key cũ không còn dùng được");
    expect(r.reason).not.toContain("hết hạn");
  });

  it("LIC-06: đồng hồ lùi → bị khóa với lý do đồng hồ", () => {
    const r = canUse("execution.paper", proExActive, USER_SESSION, NOW - DAY);
    expect(r.allowed).toBe(false);
    expect(r.reason).toContain("Đồng hồ");
  });
});

describe("canUse — Admin bypass cổng LICENSE (R3 D2), có audit (LIC-11)", () => {
  it("Admin mở mọi tính năng kể cả khi không có license", () => {
    for (const f of ALL_FEATURES) {
      const r = canUse(f, NO_LICENSE, ADMIN_SESSION, NOW);
      expect(r.allowed).toBe(true);
      expect(r.reason).toContain("Admin");
      expect(r.audit).not.toBeNull();
      expect(r.audit?.action).toBe("admin-bypass-license");
      expect(r.audit?.feature).toBe(f);
      expect(r.audit?.atMs).toBe(NOW);
    }
  });

  it("Admin mở mọi tính năng kể cả khi license Pro đã hết hạn", () => {
    for (const f of ALL_FEATURES) {
      expect(canUse(f, proExExpired, ADMIN_SESSION, NOW).allowed).toBe(true);
    }
  });

  it("Admin mở cả VIP khi chỉ có license Free", () => {
    expect(canUse("support.1-1", NO_LICENSE, ADMIN_SESSION, NOW).allowed).toBe(true);
    expect(canUse("mobile.read", proExActive, ADMIN_SESSION, NOW).allowed).toBe(true);
  });

  it("lý do Admin nêu rõ KHÔNG bypass cổng an toàn/rủi ro (RiskGate)", () => {
    const r = canUse("execution.live", NO_LICENSE, ADMIN_SESSION, NOW);
    expect(r.reason).toContain("RiskGate");
    expect(r.reason).not.toContain("TOÀN BỘ gating");
  });

  it("canUse() ghi audit vào log khi được truyền auditLog", () => {
    const log = createAdminAuditLog();
    canUse("execution.live", NO_LICENSE, ADMIN_SESSION, NOW, log);
    canUse("chart.realtime", NO_LICENSE, USER_SESSION, NOW, log);
    const entries = log.list();
    expect(entries).toHaveLength(1);
    expect(entries[0]?.feature).toBe("execution.live");
    expect(entries[0]?.action).toBe("admin-bypass-license");
  });
});

describe("featureStatusList — nhãn gói tách tầng", () => {
  it("requiredPlan của scanner.realtime là pro-full (không phải 'pro' chung)", () => {
    const list = featureStatusList(["scanner.realtime"], NO_LICENSE, USER_SESSION, NOW);
    expect(list[0]?.requiredPlan).toBe("pro-full");
  });
});
