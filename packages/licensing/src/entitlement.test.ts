/**
 * Test entitlement — ADM-HIDE (ADR-0059; LIC-HARD lát 1).
 *
 * ĐỔI KỲ VỌNG SO VỚI LIC-HARD LÁT 1 (ghi rõ — không lặng lẽ sửa test):
 * - ADM-HIDE (D-ADM-01/05): tài khoản Admin BỎ HẲN — `canUse()` bỏ tham
 *   số session (chữ ký mới: canUse(feature, license, nowMs)); không còn
 *   đường bypass nào: Free / hết hạn đều bị khóa tính năng Pro/VIP.
 *   Toàn bộ describe "Admin bypass" cũ đổi thành describe "KHÔNG còn
 *   đường bypass" — kỳ vọng đảo ngược có chủ ý, ghi tên rõ.
 * - Tầng `pro` đã XÓA; fixture dùng `pro-execution` / `pro-full`.
 * - LicenseState có thêm field: source, keyId, machineHash, token,
 *   lastVerifiedAtMs, lastSeenMs. Fixture signed license mang đủ field.
 * - MỚI: key v1 (source "local", plan != free) → expired + lý do "key cũ"
 *   (LIC-02); đồng hồ lùi → "suspended" + lý do đồng hồ (LIC-06);
 *   requiredPlan("execution.paper") = "pro-execution" (LIC-07).
 */
import { describe, expect, it } from "vitest";
import {
  NO_LICENSE,
  canUse,
  effectivePlan,
  featureStatusList,
  isClockTampered,
  isLicenseActive,
  normalizeLicense,
  type LicenseState,
} from "./entitlement.js";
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

describe("canUse — license quyết định, không còn session", () => {
  it("Free dùng được toàn bộ tính năng v1.0 (3 key R3 §10)", () => {
    for (const f of ["chart.realtime", "alerts.two-tier", "backtest.demo"] as const) {
      const r = canUse(f, NO_LICENSE, NOW);
      expect(r.allowed).toBe(true);
      expect(r.requiredPlan).toBe("free");
    }
  });

  it("Free bị khóa tính năng Pro/VIP, reason tiếng Việt nêu rõ gói cần", () => {
    const r = canUse("execution.paper", NO_LICENSE, NOW);
    expect(r.allowed).toBe(false);
    expect(r.requiredPlan).toBe("pro-execution");
    expect(r.reason).toContain("Pro Execution");
    expect(r.reason).toContain("Free");
    const vip = canUse("mobile.read", NO_LICENSE, NOW);
    expect(vip.allowed).toBe(false);
    expect(vip.requiredPlan).toBe("vip");
    expect(vip.reason).toContain("VIP");
  });

  it("LIC-07: Pro Execution mở execution.paper/live + journal.full, khóa scanner/backtest/sync", () => {
    expect(canUse("execution.paper", proExActive, NOW).allowed).toBe(true);
    expect(canUse("execution.live", proExActive, NOW).allowed).toBe(true);
    expect(canUse("journal.full", proExActive, NOW).allowed).toBe(true);
    expect(canUse("scanner.realtime", proExActive, NOW).allowed).toBe(false);
    expect(canUse("backtest.live", proExActive, NOW).allowed).toBe(false);
    expect(canUse("backtest.optimizer", proExActive, NOW).allowed).toBe(false);
    expect(canUse("sync.cloud", proExActive, NOW).allowed).toBe(false);
    expect(canUse("mobile.read", proExActive, NOW).allowed).toBe(false);
    expect(canUse("support.1-1", proExActive, NOW).allowed).toBe(false);
  });

  it("LIC-07: Pro Full mở đủ scanner/backtest/sync, vẫn khóa mobile/support 1-1", () => {
    expect(canUse("scanner.realtime", proFullActive, NOW).allowed).toBe(true);
    expect(canUse("backtest.live", proFullActive, NOW).allowed).toBe(true);
    expect(canUse("backtest.optimizer", proFullActive, NOW).allowed).toBe(true);
    expect(canUse("sync.cloud", proFullActive, NOW).allowed).toBe(true);
    expect(canUse("journal.full", proFullActive, NOW).allowed).toBe(true);
    expect(canUse("mobile.read", proFullActive, NOW).allowed).toBe(false);
    expect(canUse("support.1-1", proFullActive, NOW).allowed).toBe(false);
  });

  it("VIP mở tất cả 12 key", () => {
    for (const f of ALL_FEATURES) {
      expect(canUse(f, vipActive, NOW).allowed).toBe(true);
    }
  });

  it("Pro hết hạn: tính năng Pro bị khóa, reason nêu ngày hết hạn", () => {
    const r = canUse("scanner.realtime", proExExpired, NOW);
    expect(r.allowed).toBe(false);
    expect(r.reason).toContain("hết hạn");
    expect(r.reason).toContain("07/12/2026");
    // Tính năng Free vẫn mở khi license hết hạn.
    expect(canUse("alerts.two-tier", proExExpired, NOW).allowed).toBe(true);
  });

  it("LIC-02: key v1 bị khóa với lý do 'key cũ', không phải lý do hết hạn", () => {
    const r = canUse("execution.paper", retiredV1, NOW);
    expect(r.allowed).toBe(false);
    expect(r.reason).toContain("Key cũ không còn dùng được");
    expect(r.reason).not.toContain("hết hạn");
  });

  it("LIC-06: đồng hồ lùi → bị khóa với lý do đồng hồ", () => {
    const r = canUse("execution.paper", proExActive, NOW - DAY);
    expect(r.allowed).toBe(false);
    expect(r.reason).toContain("Đồng hồ");
  });
});

describe("canUse — KHÔNG còn đường bypass (ADM-HIDE, D-ADM-01/05)", () => {
  it("Free không mở được tính năng Pro/VIP nào trong 12 key", () => {
    for (const f of ALL_FEATURES) {
      const r = canUse(f, NO_LICENSE, NOW);
      // Chỉ 3 tính năng Free được mở; 9 tính năng Pro/VIP bị khóa.
      expect(r.allowed).toBe(r.requiredPlan === "free");
      if (r.requiredPlan !== "free") {
        expect(r.reason).not.toContain("Admin");
      }
    }
  });

  it("license Pro đã hết hạn: KHÔNG còn ai mở được tính năng Pro (trước đây Admin bypass)", () => {
    for (const f of ALL_FEATURES) {
      const r = canUse(f, proExExpired, NOW);
      expect(r.allowed).toBe(r.requiredPlan === "free");
    }
    // Kể cả tính năng VIP khi chỉ có license Pro hết hạn.
    expect(canUse("support.1-1", proExExpired, NOW).allowed).toBe(false);
    expect(canUse("mobile.read", proExExpired, NOW).allowed).toBe(false);
  });

  it("license bị tạm dừng (đồng hồ lùi): KHÔNG mở được tính năng Pro nào", () => {
    for (const f of ALL_FEATURES) {
      const r = canUse(f, proExActive, NOW - DAY);
      expect(r.allowed).toBe(r.requiredPlan === "free");
    }
  });

  it("kết quả phân quyền không còn trường audit (Entitlement chỉ còn allowed/reason/plan)", () => {
    const r = canUse("execution.live", NO_LICENSE, NOW);
    expect(r).not.toHaveProperty("audit");
    expect(Object.keys(r).sort()).toEqual(["allowed", "effectivePlan", "reason", "requiredPlan"]);
  });
});

describe("featureStatusList — nhãn gói tách tầng", () => {
  it("requiredPlan của scanner.realtime là pro-full (không phải 'pro' chung)", () => {
    const list = featureStatusList(["scanner.realtime"], NO_LICENSE, NOW);
    expect(list[0]?.requiredPlan).toBe("pro-full");
  });

  it("Free: chỉ 3 tính năng Free mở, còn lại khóa — không còn đường Admin mở hộ", () => {
    const list = featureStatusList(ALL_FEATURES, NO_LICENSE, NOW);
    expect(list).toHaveLength(12);
    for (const s of list) {
      expect(s.allowed).toBe(s.requiredPlan === "free");
    }
  });
});
