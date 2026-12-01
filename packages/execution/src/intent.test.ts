import { describe, expect, it } from "vitest";
import { ALLOWED_TRANSITIONS, isConfirmExpired, transition } from "./intent.js";
import type { ExecutionIntent, IntentState } from "./types.js";

function intent(overrides: Partial<ExecutionIntent> = {}): ExecutionIntent {
  return {
    id: "gp-test-1",
    ruleId: "r1",
    alertEventId: null,
    symbol: "XAUUSD",
    side: "BUY",
    mode: "PAPER",
    state: "DRAFT",
    entryPrice: 3650,
    stopLoss: 3645,
    takeProfit: 3660,
    lot: 0.2,
    riskAmount: 100,
    riskPct: 0.01,
    retcode: null,
    brokerTicket: null,
    fillPrice: null,
    rejectCode: null,
    rejectReason: null,
    isPaper: true,
    isAdminTest: false,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

describe("intent — state machine (R3 §2.5)", () => {
  it("luong happy path Paper: DRAFT -> PENDING_RISK -> AWAITING_CONFIRM -> SENDING -> SENT -> FILLED -> CLOSED", () => {
    let cur = intent();
    const path: IntentState[] = [
      "PENDING_RISK",
      "AWAITING_CONFIRM",
      "SENDING",
      "SENT",
      "FILLED",
      "CLOSED",
    ];
    for (const [i, to] of path.entries()) {
      const next = transition(cur, to, 2000 + i);
      expect(next.state).toBe(to);
      expect(next.updatedAt).toBe(2000 + i);
      expect(cur.state).toBe(i === 0 ? "DRAFT" : path[i - 1]);
      cur = next;
    }
  });

  it("PENDING_RISK -> REJECTED; AWAITING_CONFIRM -> EXPIRED / CANCELLED_BY_USER", () => {
    expect(transition(intent({ state: "PENDING_RISK" }), "REJECTED", 2000).state).toBe("REJECTED");
    expect(transition(intent({ state: "AWAITING_CONFIRM" }), "EXPIRED", 2000).state).toBe(
      "EXPIRED",
    );
    expect(transition(intent({ state: "AWAITING_CONFIRM" }), "CANCELLED_BY_USER", 2000).state).toBe(
      "CANCELLED_BY_USER",
    );
  });

  it("SENT -> PARTIALLY_FILLED -> FILLED; FILLED -> PARTIALLY_CLOSED -> CLOSED", () => {
    let cur = transition(intent({ state: "SENT" }), "PARTIALLY_FILLED", 2000);
    cur = transition(cur, "FILLED", 3000);
    cur = transition(cur, "PARTIALLY_CLOSED", 4000);
    expect(transition(cur, "CLOSED", 5000).state).toBe("CLOSED");
  });

  it("SENT -> UNKNOWN -> UNKNOWN (giu nguyen) -> REJECTED; SENDING -> REJECTED", () => {
    let cur = transition(intent({ state: "SENT" }), "UNKNOWN", 2000);
    cur = transition(cur, "UNKNOWN", 3000);
    expect(transition(cur, "REJECTED", 4000).state).toBe("REJECTED");
    expect(transition(intent({ state: "SENDING" }), "REJECTED", 2000).state).toBe("REJECTED");
  });

  it("PARTIALLY_FILLED tu khop them (self) va dong thang", () => {
    const cur = transition(intent({ state: "PARTIALLY_FILLED" }), "PARTIALLY_FILLED", 2000);
    expect(transition(cur, "CLOSED", 3000).state).toBe("CLOSED");
  });

  it("chuyen sai throw Error ghi ro from -> to, ban goc khong doi", () => {
    const base = intent();
    expect(() => transition(base, "FILLED", 2000)).toThrow("DRAFT -> FILLED");
    expect(() => transition(base, "SENDING", 2000)).toThrow("DRAFT -> SENDING");
    expect(base.state).toBe("DRAFT");
    expect(base.updatedAt).toBe(1000);
  });

  it("trang thai cuoi khong di tiep: REJECTED / EXPIRED / CANCELLED_BY_USER / CLOSED", () => {
    for (const terminal of ["REJECTED", "EXPIRED", "CANCELLED_BY_USER", "CLOSED"] as const) {
      expect(ALLOWED_TRANSITIONS[terminal]).toEqual([]);
      expect(() => transition(intent({ state: terminal }), "DRAFT", 2000)).toThrow(
        `${terminal} -> DRAFT`,
      );
    }
  });

  it("transition tra ban moi, khong mutate ban cu", () => {
    const base = intent();
    const next = transition(base, "PENDING_RISK", 2000);
    expect(next).not.toBe(base);
    expect(base.state).toBe("DRAFT");
    expect(next.ruleId).toBe(base.ruleId);
  });
});

describe("isConfirmExpired", () => {
  it("AWAITING_CONFIRM qua 30 s -> het han; dung 30 s thi chua", () => {
    const base = intent({ state: "AWAITING_CONFIRM", updatedAt: 1000 });
    expect(isConfirmExpired(base, 1000 + 30_000)).toBe(false);
    expect(isConfirmExpired(base, 1000 + 30_001)).toBe(true);
  });

  it("state khac AWAITING_CONFIRM thi khong bao gio het han xac nhan", () => {
    expect(isConfirmExpired(intent({ state: "DRAFT", updatedAt: 0 }), 999_999)).toBe(false);
    expect(isConfirmExpired(intent({ state: "SENDING", updatedAt: 0 }), 999_999)).toBe(false);
  });
});
