import { describe, expect, it } from "vitest";
import { CONFIRM_TIMEOUT_MS, GOLD_PULSE_MAGIC } from "./types.js";

describe("types — hang so execution", () => {
  it("magic GoldPulse la 20261130 (R3 §2.4)", () => {
    expect(GOLD_PULSE_MAGIC).toBe(20261130);
  });

  it("hop xac nhan het han sau 30_000 ms (R3 §6.3)", () => {
    expect(CONFIRM_TIMEOUT_MS).toBe(30_000);
  });
});
