import { describe, expect, it } from "vitest";
import { AlertStateMachine } from "./state-machine.js";
import {
  AlertState,
  DEFAULT_COOLDOWN_BARS,
  DEFAULT_LEAD_TIME_SEC,
  DEFAULT_STABILITY_SEC,
} from "./types.js";

describe("AlertStateMachine — may trang thai muc 8", () => {
  it("luong hanh phuc: IDLE -> ARMED -> PRE_ALERT -> CONFIRMED -> COOLDOWN -> IDLE", () => {
    const sm = new AlertStateMachine("M9");
    expect(sm.current).toBe(AlertState.IDLE);
    expect(sm.transition({ type: "conditionMet" })).toBe(AlertState.ARMED);
    expect(sm.transition({ type: "stable" })).toBe(AlertState.PRE_ALERT);
    expect(sm.transition({ type: "candleCloseMet" })).toBe(AlertState.CONFIRMED);
    expect(sm.transition({ type: "cooldownDone" })).toBe(AlertState.COOLDOWN);
    expect(sm.transition({ type: "cooldownDone" })).toBe(AlertState.IDLE);
  });

  it("tin hieu som bi huy: PRE_ALERT -> CANCELLED khi nen dong ma dieu kien khong thoa", () => {
    const sm = new AlertStateMachine("M9");
    sm.transition({ type: "conditionMet" });
    sm.transition({ type: "stable" });
    expect(sm.transition({ type: "candleCloseLost" })).toBe(AlertState.CANCELLED);
  });

  it("dieu kien mat truoc khi du 3 giay: ARMED -> IDLE, khong bao gi", () => {
    const sm = new AlertStateMachine("M9");
    sm.transition({ type: "conditionMet" });
    expect(sm.transition({ type: "conditionLost" })).toBe(AlertState.IDLE);
  });

  it("event khong hop le o trang thai hien tai khong doi trang thai", () => {
    const sm = new AlertStateMachine("M9");
    expect(sm.transition({ type: "stable" })).toBe(AlertState.IDLE);
    expect(sm.transition({ type: "candleCloseMet" })).toBe(AlertState.IDLE);
  });

  it("TC-07: khung M1 tu ha lead time ve 50% do dai nen (30 giay)", () => {
    expect(new AlertStateMachine("M1").effectiveLeadTimeSec(60)).toBe(30);
    expect(new AlertStateMachine("M2").effectiveLeadTimeSec(60)).toBe(60);
    expect(new AlertStateMachine("M5").effectiveLeadTimeSec(60)).toBe(60);
    expect(new AlertStateMachine("M9").effectiveLeadTimeSec(60)).toBe(60);
  });

  it("V11-4a (D-19): effectiveLead = min(requested, tfSec/2) khong dieu kien", () => {
    // M1 + requested 20: code cu tra 30 — day la thay doi hanh vi (ghi ADR-0047).
    expect(new AlertStateMachine("M1").effectiveLeadTimeSec(20)).toBe(20);
    expect(new AlertStateMachine("M1").effectiveLeadTimeSec(60)).toBe(30);
    expect(new AlertStateMachine("M2").effectiveLeadTimeSec(60)).toBe(60);
    expect(new AlertStateMachine("M5").effectiveLeadTimeSec(60)).toBe(60);
    expect(new AlertStateMachine("H1").effectiveLeadTimeSec(90)).toBe(90);
    expect(new AlertStateMachine("H1").effectiveLeadTimeSec(3600)).toBe(1800);
  });

  it("hang so mac dinh theo muc 8", () => {
    expect(DEFAULT_LEAD_TIME_SEC).toBe(60);
    expect(DEFAULT_STABILITY_SEC).toBe(3);
    expect(DEFAULT_COOLDOWN_BARS).toBe(1);
  });
});
