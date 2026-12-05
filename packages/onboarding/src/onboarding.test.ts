import { describe, expect, it } from "vitest";
import {
  canEnableDecisionSupport,
  initialOnboardingState,
  isOnboardingBlocking,
  isStepPassed,
  ONBOARDING_QUIZ_STEPS,
  passStep,
} from "./onboarding";

function readyState() {
  let s = initialOnboardingState(false);
  for (const step of ONBOARDING_QUIZ_STEPS) s = passStep(s, step);
  return { ...s, riskLimitsSet: true, acknowledged: true, k1Attested: true };
}

describe("onboarding gate", () => {
  it("moi: chua bat, chua chan khi khong co storage (fail-open)", () => {
    const s = initialOnboardingState(false);
    expect(s.decisionSupportEnabled).toBe(false);
    expect(canEnableDecisionSupport(s)).toBe(false);
    expect(isOnboardingBlocking(s, false)).toBe(false);
  });

  it("moi: chan panel khi co storage", () => {
    const s = initialOnboardingState(false);
    expect(isOnboardingBlocking(s, true)).toBe(true);
  });

  it("grandfathered: nguoi dung cu khong bi chan, da bat san", () => {
    const s = initialOnboardingState(true);
    expect(s.decisionSupportEnabled).toBe(true);
    expect(isOnboardingBlocking(s, true)).toBe(false);
  });

  it("thieu 1 dieu kien -> khong hien nut Bat", () => {
    const base = readyState();
    expect(canEnableDecisionSupport(base)).toBe(true);
    // Thieu tung buoc quiz.
    for (const step of ONBOARDING_QUIZ_STEPS) {
      const s = { ...base, completedSteps: base.completedSteps.filter((x) => x !== step) };
      expect(canEnableDecisionSupport(s), `thieu buoc ${step}`).toBe(false);
    }
    expect(canEnableDecisionSupport({ ...base, riskLimitsSet: false })).toBe(false);
    expect(canEnableDecisionSupport({ ...base, acknowledged: false })).toBe(false);
    expect(canEnableDecisionSupport({ ...base, k1Attested: false })).toBe(false);
  });

  it("passStep idempotent, khong lap buoc", () => {
    const s0 = initialOnboardingState(false);
    const s1 = passStep(s0, "1");
    const s2 = passStep(s1, "1");
    expect(s2.completedSteps).toEqual(["1"]);
    expect(isStepPassed(s2, "1")).toBe(true);
    expect(isStepPassed(s2, "2")).toBe(false);
  });

  it("du dieu kien -> hien nut, bat xong het chan", () => {
    const s = { ...readyState(), decisionSupportEnabled: true };
    expect(canEnableDecisionSupport(s)).toBe(true);
    expect(isOnboardingBlocking(s, true)).toBe(false);
  });
});
