import { describe, expect, it } from "vitest";
import { RuleStore, validateRule } from "./rules.js";
import type { AlertRule } from "./types.js";

function makeRule(overrides: Partial<AlertRule> = {}): AlertRule {
  return {
    id: "r1",
    name: "Rule 1",
    enabled: true,
    symbol: "XAUUSD",
    timeframe: "M9",
    side: "BUY",
    leadTimeSec: 60,
    stabilitySec: 3,
    logic: "AND",
    conditions: [{ left: "price", op: ">=", right: 3600 }],
    channels: ["popup", "toast"],
    cooldownBars: 1,
    ...overrides,
  };
}

describe("validateRule", () => {
  it("chap nhan rule hop le va dien mac dinh preMode/minReactionSec (V11-4a)", () => {
    const v = validateRule(makeRule());
    expect(v.preMode).toBe("window");
    expect(v.minReactionSec).toBe(10);
    expect(v).toEqual({ ...makeRule(), preMode: "window", minReactionSec: 10 });
  });

  it("V11-4a: giu nguyen preMode/minReactionSec khi da co", () => {
    const v = validateRule(makeRule({ preMode: "earliest", minReactionSec: 0 }));
    expect(v.preMode).toBe("earliest");
    expect(v.minReactionSec).toBe(0);
  });

  it("V11-4a: throw khi preMode la / minReactionSec am / khong nguyen", () => {
    expect(() => validateRule(makeRule({ preMode: "soon" as AlertRule["preMode"] }))).toThrow(
      /preMode/,
    );
    expect(() => validateRule(makeRule({ minReactionSec: -1 }))).toThrow(/minReactionSec/);
    expect(() => validateRule(makeRule({ minReactionSec: 1.5 }))).toThrow(/minReactionSec/);
  });

  it("dien gia tri mac dinh khi thieu: enabled=true, leadTimeSec=60, stabilitySec=3, cooldownBars=1", () => {
    const raw = makeRule();
    delete (raw as Partial<AlertRule>).enabled;
    delete (raw as Partial<AlertRule>).leadTimeSec;
    delete (raw as Partial<AlertRule>).stabilitySec;
    delete (raw as Partial<AlertRule>).cooldownBars;
    const v = validateRule(raw);
    expect(v.enabled).toBe(true);
    expect(v.leadTimeSec).toBe(60);
    expect(v.stabilitySec).toBe(3);
    expect(v.cooldownBars).toBe(1);
  });

  it("dien projected.withinSec=60 khi thieu", () => {
    const v = validateRule(
      makeRule({ projected: { left: "rsi.value", right: "rsi.ma", withinSec: 60 } }),
    );
    expect(v.projected?.withinSec).toBe(60);
    const raw = makeRule() as unknown as Record<string, unknown>;
    raw.projected = { left: "rsi.value", right: "rsi.ma" };
    expect(validateRule(raw).projected?.withinSec).toBe(60);
  });

  it("throw khi thieu name / id rong / side sai / logic sai", () => {
    expect(() => validateRule({ ...makeRule(), name: "" })).toThrow(/name/);
    expect(() => validateRule({ ...makeRule(), id: "  " })).toThrow(/id/);
    expect(() => validateRule({ ...makeRule(), side: "HOLD" })).toThrow(/side/);
    expect(() => validateRule({ ...makeRule(), logic: "XOR" })).toThrow(/logic/);
  });

  it("throw khi conditions khong phai mang, op la, right sai kieu, channels rong", () => {
    expect(() => validateRule({ ...makeRule(), conditions: "x" })).toThrow(/conditions/);
    expect(() =>
      validateRule({ ...makeRule(), conditions: [{ left: "price", op: "turnUp", right: 1 }] }),
    ).toThrow(/op/);
    expect(() =>
      validateRule({ ...makeRule(), conditions: [{ left: "price", op: ">", right: null }] }),
    ).toThrow(/right/);
    expect(() => validateRule({ ...makeRule(), channels: [] })).toThrow(/channels/);
    expect(() => validateRule({ ...makeRule(), channels: ["email"] })).toThrow(/channels/);
  });

  it("throw khi proximity/projected/riskHint sai", () => {
    expect(() => validateRule(makeRule({ proximity: { zone: "pivot.r1", atrMult: 0 } }))).toThrow(
      /atrMult/,
    );
    expect(() =>
      validateRule(makeRule({ projected: { left: "", right: "rsi.ma", withinSec: 60 } })),
    ).toThrow(/projected\.left/);
    expect(() => validateRule(makeRule({ riskHint: { slAtr: -1, tpAtr: 3 } }))).toThrow(/riskHint/);
  });

  it("throw khi khong phai object", () => {
    expect(() => validateRule(null)).toThrow();
    expect(() => validateRule("rule")).toThrow();
    expect(() => validateRule([makeRule()])).toThrow();
  });
});

describe("RuleStore", () => {
  it("CRUD: add/list/get/update/remove", () => {
    const store = new RuleStore();
    expect(store.list()).toEqual([]);
    store.add(makeRule());
    store.add(makeRule({ id: "r2", name: "Rule 2", side: "SELL" }));
    expect(store.list().map((r) => r.id)).toEqual(["r1", "r2"]);
    expect(store.get("r1")?.name).toBe("Rule 1");
    expect(store.get("khong-co")).toBeUndefined();

    const updated = store.update("r1", { name: "Rule 1 doi ten", stabilitySec: 5 });
    expect(updated.name).toBe("Rule 1 doi ten");
    expect(updated.stabilitySec).toBe(5);
    expect(store.get("r1")?.name).toBe("Rule 1 doi ten");

    expect(store.remove("r2")).toBe(true);
    expect(store.remove("r2")).toBe(false);
    expect(store.list().map((r) => r.id)).toEqual(["r1"]);
  });

  it("throw khi add trung id", () => {
    const store = new RuleStore([makeRule()]);
    expect(() => store.add(makeRule())).toThrow(/trung id "r1"/);
  });

  it("throw khi constructor nhan rule sai hoac trung id", () => {
    expect(() => new RuleStore([makeRule(), makeRule()])).toThrow(/trung id/);
    expect(() => new RuleStore([makeRule({ side: "HOLD" as AlertRule["side"] })])).toThrow(/side/);
  });

  it("throw khi update id khong ton tai hoac doi id", () => {
    const store = new RuleStore([makeRule()]);
    expect(() => store.update("khong-co", { name: "x" })).toThrow(/khong tim thay/);
    expect(() => store.update("r1", { id: "r-moi" })).toThrow(/khong duoc doi id/);
    expect(() => store.update("r1", { side: "HOLD" as AlertRule["side"] })).toThrow(/side/);
  });

  it("setEnabled bat/tat va tra false khi id khong ton tai", () => {
    const store = new RuleStore([makeRule()]);
    expect(store.setEnabled("r1", false)).toBe(true);
    expect(store.get("r1")?.enabled).toBe(false);
    expect(store.setEnabled("r1", true)).toBe(true);
    expect(store.get("r1")?.enabled).toBe(true);
    expect(store.setEnabled("khong-co", false)).toBe(false);
  });

  it("list/get tra ban sao — sua ban sao khong anh huong store", () => {
    const store = new RuleStore([makeRule()]);
    const listed = store.list();
    listed[0]!.name = "doi ten ngoai";
    listed[0]!.conditions[0]!.right = 9999;
    expect(store.get("r1")?.name).toBe("Rule 1");
    expect(store.get("r1")?.conditions[0]?.right).toBe(3600);
  });

  it("toJSON/fromJSON round-trip, fromJSON throw khi data sai", () => {
    const store = new RuleStore([makeRule(), makeRule({ id: "r2", name: "Rule 2" })]);
    const restored = RuleStore.fromJSON(store.toJSON());
    expect(restored.list()).toEqual(store.list());
    expect(() => RuleStore.fromJSON({})).toThrow(/mang/);
    expect(() => RuleStore.fromJSON([makeRule(), makeRule()])).toThrow(/trung id/);
    expect(() => RuleStore.fromJSON([makeRule({ name: "" })])).toThrow(/name/);
  });
});
