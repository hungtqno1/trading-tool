import { describe, expect, it } from "vitest";
import {
  CreditLedger,
  InMemoryCreditUsageStore,
  SwitchableCreditUsageStore,
  utcDayKey,
  type CreditUsageStore,
} from "./credit-ledger.js";

const TODAY = utcDayKey(Date.now());
const OTHER_DAY = "2026-11-30";

/**
 * V11-3 §3 (L-07, D-43): ledger ghi xuong store — khoi dong lai app
 * van doc duoc so credit hom nay, khong mat credit khi ghi loi.
 */
describe("CreditLedger + CreditUsageStore — V11-3 §3, L-07", () => {
  it("record ghi ngay xuong store; usedToday doc tu store", () => {
    const store = new InMemoryCreditUsageStore();
    const ledger = new CreditLedger({ store });
    ledger.record("twelvedata", "XAUUSD", 6);
    expect(store.load("twelvedata", TODAY)).toBe(6);
    expect(ledger.usedToday("twelvedata")).toBe(6);
  });

  it("ledger moi cung store doc duoc gia tri cu (khoi dong lai app)", () => {
    const store = new InMemoryCreditUsageStore();
    const first = new CreditLedger({ store });
    first.record("twelvedata", "XAUUSD", 6);
    const second = new CreditLedger({ store });
    expect(second.usedToday("twelvedata")).toBe(6);
    second.record("twelvedata", "XAUUSD", 1);
    expect(second.usedToday("twelvedata")).toBe(7);
    expect(store.load("twelvedata", TODAY)).toBe(7);
  });

  it("khong co store: chi nho trong bo nho nhu cu (tuong thich nguoc)", () => {
    const ledger = new CreditLedger();
    ledger.record("twelvedata", "XAUUSD", 3);
    expect(ledger.usedToday("twelvedata")).toBe(3);
    expect(new CreditLedger().usedToday("twelvedata")).toBe(0);
  });

  it("store co gia tri lon hon Map: record dung max, khong mat credit", () => {
    const store = new InMemoryCreditUsageStore();
    store.save("twelvedata", TODAY, 100);
    const ledger = new CreditLedger({ store });
    ledger.record("twelvedata", "XAUUSD", 1);
    expect(ledger.usedToday("twelvedata")).toBe(101);
    expect(store.load("twelvedata", TODAY)).toBe(101);
  });

  it("store.save nem loi: record van dem duoc, khong throw; lan sau dung Map", () => {
    const failing: CreditUsageStore = {
      load: () => 0,
      save: () => {
        throw new Error("sqlite loi");
      },
    };
    const ledger = new CreditLedger({ store: failing });
    expect(() => ledger.record("twelvedata", "XAUUSD", 2)).not.toThrow();
    expect(ledger.usedToday("twelvedata")).toBe(2);
    ledger.record("twelvedata", "XAUUSD", 1);
    expect(ledger.usedToday("twelvedata")).toBe(3);
  });

  it("clear() xoa ca Map lan store", () => {
    const store = new InMemoryCreditUsageStore();
    const ledger = new CreditLedger({ store });
    ledger.record("twelvedata", "XAUUSD", 5);
    ledger.clear();
    expect(ledger.usedToday("twelvedata")).toBe(0);
    expect(store.load("twelvedata", TODAY)).toBe(0);
  });

  it("InMemoryCreditUsageStore.entries() tra ban sao, dung cho migration", () => {
    const store = new InMemoryCreditUsageStore();
    store.save("twelvedata", TODAY, 6);
    store.save("twelvedata", OTHER_DAY, 3);
    const entries = store.entries();
    expect(entries).toHaveLength(2);
    entries[0]!.used = 999;
    expect(store.load("twelvedata", TODAY)).toBe(6);
    store.clear();
    expect(store.entries()).toEqual([]);
  });

  it("usedOn doc dung ngay cu tu store", () => {
    const store = new InMemoryCreditUsageStore();
    store.save("twelvedata", OTHER_DAY, 7);
    const ledger = new CreditLedger({ store });
    expect(ledger.usedOn("twelvedata", OTHER_DAY)).toBe(7);
    expect(ledger.usedOn("twelvedata", "2026-01-01")).toBe(0);
  });
});

describe("SwitchableCreditUsageStore — V11-3 §3.2, L-07", () => {
  it("luc dau ghi bo nho; switchTo migration gia tri sang store moi (lay max)", () => {
    const sw = new SwitchableCreditUsageStore();
    expect(sw.isDurable).toBe(false);
    sw.save("twelvedata", TODAY, 6);
    sw.save("twelvedata", OTHER_DAY, 3);
    const durable = new InMemoryCreditUsageStore();
    durable.save("twelvedata", OTHER_DAY, 10); // store moi da co gia tri lon hon
    sw.switchTo(durable);
    expect(sw.isDurable).toBe(true);
    expect(sw.load("twelvedata", TODAY)).toBe(6);
    expect(sw.load("twelvedata", OTHER_DAY)).toBe(10);
    // Sau switch, ghi di vao store moi, khong vao bo nho cu.
    sw.save("twelvedata", TODAY, 7);
    expect(durable.load("twelvedata", TODAY)).toBe(7);
  });

  it("switchTo cung target la no-op; ledger dung switchable giu so qua switch", () => {
    const sw = new SwitchableCreditUsageStore();
    const ledger = new CreditLedger({ store: sw });
    ledger.record("twelvedata", "XAUUSD", 6);
    const durable = new InMemoryCreditUsageStore();
    sw.switchTo(durable);
    sw.switchTo(durable);
    expect(new CreditLedger({ store: sw }).usedToday("twelvedata")).toBe(6);
    expect(durable.load("twelvedata", TODAY)).toBe(6);
  });

  it("clear() xoa ca target lan bo nho", () => {
    const sw = new SwitchableCreditUsageStore();
    sw.save("twelvedata", TODAY, 6);
    const durable = new InMemoryCreditUsageStore();
    sw.switchTo(durable);
    sw.save("twelvedata", TODAY, 9);
    sw.clear();
    expect(sw.load("twelvedata", TODAY)).toBe(0);
    expect(durable.load("twelvedata", TODAY)).toBe(0);
  });
});
