import { describe, expect, it } from "vitest";
import {
  ADMIN_SESSION,
  NO_LICENSE,
  USER_SESSION,
  canUse,
  effectivePlan,
  featureStatusList,
  isLicenseActive,
  normalizeLicense,
  type LicenseState,
} from "./entitlement.js";
import { createAdminAuditLog } from "./audit.js";
import { ALL_FEATURES } from "./plans.js";

const NOW = Date.parse("2026-11-30T09:00:00+07:00");
const DAY = 24 * 60 * 60 * 1000;

const proActive: LicenseState = {
  plan: "pro",
  expiresAtMs: NOW + 30 * DAY,
  status: "active",
  source: "local",
};
const vipActive: LicenseState = {
  plan: "vip",
  expiresAtMs: NOW + 30 * DAY,
  status: "active",
  source: "local",
};
const proExpired: LicenseState = {
  plan: "pro",
  expiresAtMs: NOW - DAY,
  status: "active",
  source: "local",
};
const proExpiresNow: LicenseState = {
  plan: "pro",
  expiresAtMs: NOW,
  status: "active",
  source: "local",
};

describe("normalizeLicense / effectivePlan — hết hạn rớt về Free", () => {
  it("license còn hạn giữ nguyên plan + status", () => {
    expect(normalizeLicense(proActive, NOW)).toEqual(proActive);
    expect(effectivePlan(proActive, NOW)).toBe("pro");
    expect(isLicenseActive(proActive, NOW)).toBe(true);
  });

  it("license quá hạn 1 ngày: status thành expired, gói hiệu lực là free", () => {
    expect(normalizeLicense(proExpired, NOW).status).toBe("expired");
    expect(effectivePlan(proExpired, NOW)).toBe("free");
    expect(isLicenseActive(proExpired, NOW)).toBe(false);
  });

  it("hết hạn đúng tại nowMs cũng tính là hết hạn (không grace period)", () => {
    expect(effectivePlan(proExpiresNow, NOW)).toBe("free");
  });

  it("chưa có license (none) = free", () => {
    expect(effectivePlan(NO_LICENSE, NOW)).toBe("free");
    expect(isLicenseActive(NO_LICENSE, NOW)).toBe(false);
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
    expect(r.requiredPlan).toBe("pro");
    expect(r.reason).toContain("Pro");
    expect(r.reason).toContain("Free");
    const vip = canUse("mobile.read", NO_LICENSE, USER_SESSION, NOW);
    expect(vip.allowed).toBe(false);
    expect(vip.requiredPlan).toBe("vip");
    expect(vip.reason).toContain("VIP");
  });

  it("Pro mở nhóm Pro nhưng vẫn khóa mobile/support 1-1", () => {
    expect(canUse("scanner.realtime", proActive, USER_SESSION, NOW).allowed).toBe(true);
    expect(canUse("journal.full", proActive, USER_SESSION, NOW).allowed).toBe(true);
    expect(canUse("execution.paper", proActive, USER_SESSION, NOW).allowed).toBe(true);
    expect(canUse("mobile.read", proActive, USER_SESSION, NOW).allowed).toBe(false);
    expect(canUse("support.1-1", proActive, USER_SESSION, NOW).allowed).toBe(false);
  });

  it("VIP mở tất cả 12 key", () => {
    for (const f of ALL_FEATURES) {
      expect(canUse(f, vipActive, USER_SESSION, NOW).allowed).toBe(true);
    }
  });

  it("Pro hết hạn: tính năng Pro bị khóa, reason nêu ngày hết hạn", () => {
    const r = canUse("scanner.realtime", proExpired, USER_SESSION, NOW);
    expect(r.allowed).toBe(false);
    expect(r.reason).toContain("hết hạn");
    expect(r.reason).toContain("29/11/2026");
    // Tính năng Free vẫn mở khi license hết hạn.
    expect(canUse("alerts.two-tier", proExpired, USER_SESSION, NOW).allowed).toBe(true);
  });
});

describe("canUse — Admin bypass cổng LICENSE (R3 D2), có audit", () => {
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
      expect(canUse(f, proExpired, ADMIN_SESSION, NOW).allowed).toBe(true);
    }
  });

  it("Admin mở cả VIP khi chỉ có license Free", () => {
    expect(canUse("support.1-1", NO_LICENSE, ADMIN_SESSION, NOW).allowed).toBe(true);
    expect(canUse("mobile.read", proActive, ADMIN_SESSION, NOW).allowed).toBe(true);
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

  it("user thường không sinh audit", () => {
    const log = createAdminAuditLog();
    canUse("execution.live", vipActive, USER_SESSION, NOW, log);
    canUse("execution.live", NO_LICENSE, USER_SESSION, NOW, log);
    expect(log.list()).toHaveLength(0);
  });
});

describe("featureStatusList — màn Gói & License", () => {
  it("Free: 3 mở / 9 khóa; Admin: 12/12 mở", () => {
    const freeList = featureStatusList(ALL_FEATURES, NO_LICENSE, USER_SESSION, NOW);
    expect(freeList.filter((s) => s.allowed)).toHaveLength(3);
    expect(freeList.filter((s) => !s.allowed)).toHaveLength(9);
    const adminList = featureStatusList(ALL_FEATURES, NO_LICENSE, ADMIN_SESSION, NOW);
    expect(adminList.every((s) => s.allowed)).toBe(true);
    for (const s of freeList) {
      expect(s.label.length).toBeGreaterThan(0);
      expect(s.reason.length).toBeGreaterThan(0);
    }
  });
});
