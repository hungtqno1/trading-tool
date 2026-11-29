import { describe, expect, it } from "vitest";
import { AlertLog, SwitchableAlertLog } from "./log.js";
import type { AlertLogEntry } from "./log.js";

function entry(overrides: Partial<AlertLogEntry> = {}): AlertLogEntry {
  return {
    id: "r1-PRE-1000",
    ruleId: "r1",
    stage: "PRE",
    barTs: 1000,
    firedAt: 1500,
    price: 100,
    deliveredChannels: [],
    ...overrides,
  };
}

describe("AlertLog", () => {
  it("add/list luu ban sao theo thu tu; sua event goc khong anh huong log", () => {
    const log = new AlertLog();
    const e = entry();
    log.add(e);
    log.add(entry({ id: "r1-CONFIRM-1000", stage: "CONFIRM", firedAt: 2000 }));
    e.price = 999;
    expect(log.list()).toHaveLength(2);
    expect(log.list()[0]?.price).toBe(100);
    expect(log.list().map((x) => x.stage)).toEqual(["PRE", "CONFIRM"]);
  });

  it("markDelivered ghi kenh vao dung event; khong tim thay tra false", () => {
    const log = new AlertLog();
    log.add(entry());
    expect(log.markDelivered("r1-PRE-1000", ["popup", "telegram"])).toBe(true);
    expect(log.list()[0]?.deliveredChannels).toEqual(["popup", "telegram"]);
    expect(log.markDelivered("khong-co", ["popup"])).toBe(false);
  });

  it("toJSON tra du lieu plain dung noi dung list()", () => {
    const log = new AlertLog();
    log.add(entry({ note: "Đã hủy", stage: "CANCEL", id: "r1-CANCEL-1000" }));
    const json = log.toJSON();
    expect(json).toHaveLength(1);
    expect(json[0]?.note).toBe("Đã hủy");
    expect(JSON.parse(JSON.stringify(json))).toEqual(json);
  });
});

describe("SwitchableAlertLog — uy quyen sang log dich (GD6)", () => {
  it("uy quyen add/list/markDelivered/toJSON sang log dich", () => {
    const inner = new AlertLog();
    const sw = new SwitchableAlertLog(inner);
    expect(sw.current()).toBe(inner);
    sw.add(entry());
    expect(inner.list()).toHaveLength(1);
    expect(sw.list()).toHaveLength(1);
    expect(sw.markDelivered("r1-PRE-1000", ["popup"])).toBe(true);
    expect(sw.toJSON()[0]?.deliveredChannels).toEqual(["popup"]);
  });

  it("switchTo sao chep entry cu sang log moi truoc khi doi; log cu khong doi", () => {
    const oldLog = new AlertLog();
    const sw = new SwitchableAlertLog(oldLog);
    sw.add(entry());
    sw.add(entry({ id: "r1-CONFIRM-1000", stage: "CONFIRM", firedAt: 2000 }));
    const next = new AlertLog();
    sw.switchTo(next);
    expect(sw.current()).toBe(next);
    expect(next.list().map((e) => e.id)).toEqual(["r1-PRE-1000", "r1-CONFIRM-1000"]);
    expect(oldLog.list()).toHaveLength(2);
    // Ghi moi chi vao log moi.
    sw.add(entry({ id: "r1-PRE-2000", barTs: 2000, firedAt: 3000 }));
    expect(next.list()).toHaveLength(3);
    expect(oldLog.list()).toHaveLength(2);
  });

  it("switchTo sang chinh log hien tai thi khong nhan doi entry", () => {
    const inner = new AlertLog();
    const sw = new SwitchableAlertLog(inner);
    sw.add(entry());
    sw.switchTo(inner);
    expect(inner.list()).toHaveLength(1);
  });
});
