import { describe, expect, it } from "vitest";
import { AlertLog } from "./log.js";
import type { AlertLogEntry } from "./log.js";
import { computeAlertStats, rate, UNKNOWN_GROUP } from "./stats.js";
import type { AlertRule } from "./types.js";
import { MONDAY_NOON, priceSeries, ReplayHarness, secondCandles } from "./test-harness.js";

/**
 * Rule mau: dieu kien rsi.value > 60; provider test map gia > 3670
 * thanh rsi 70 (thoa), gia <= 3670 thanh rsi 30 (khong thoa).
 * (Cung mau voi engine.test.ts.)
 */
function makeRule(overrides: Partial<AlertRule> = {}): AlertRule {
  return {
    id: "r-m5",
    name: "Test M5",
    enabled: true,
    symbol: "XAUUSD",
    timeframe: "M5",
    side: "BUY",
    leadTimeSec: 60,
    stabilitySec: 3,
    logic: "AND",
    conditions: [{ left: "rsi.value", op: ">", right: 60 }],
    channels: ["popup", "telegram"],
    cooldownBars: 1,
    ...overrides,
  };
}

function entry(overrides: Partial<AlertLogEntry> = {}): AlertLogEntry {
  return {
    id: "r-m5-PRE-1000",
    ruleId: "r-m5",
    stage: "PRE",
    barTs: 1000,
    firedAt: 1500,
    price: 100,
    deliveredChannels: [],
    symbol: "XAUUSD",
    side: "BUY",
    timeframe: "M5",
    ...overrides,
  };
}

describe("rate()", () => {
  it("lam tron 1 chu so thap phan; mau so 0 tra null", () => {
    expect(rate(1, 3)).toBe(33.3);
    expect(rate(2, 3)).toBe(66.7);
    expect(rate(1, 1)).toBe(100);
    expect(rate(0, 5)).toBe(0);
    expect(rate(0, 0)).toBeNull();
    expect(rate(1, -2)).toBeNull();
  });
});

describe("computeAlertStats — rong", () => {
  it("khong co entry: total 0, moi ty le null, cac bang rong", () => {
    const s = computeAlertStats([], [makeRule()]);
    expect(s.total).toBe(0);
    expect(s.byStage).toEqual({ pre: 0, confirmed: 0, cancelled: 0 });
    expect(s.cancelRate).toBeNull();
    expect(s.confirmRate).toBeNull();
    expect(s.byRule).toEqual([]);
    expect(s.bySymbol).toEqual([]);
    expect(s.byTimeframe).toEqual([]);
    expect(s.byChannel.map((c) => c.channel)).toEqual(["popup", "sound", "toast", "telegram"]);
    for (const c of s.byChannel) {
      expect(c.attempted).toBe(0);
      expect(c.delivered).toBe(0);
      expect(c.deliveryRate).toBeNull();
    }
  });
});

describe("computeAlertStats — dem theo rule / stage, % huy / % xac nhan", () => {
  it("2 PRE, 1 CONFIRM, 1 CANCEL: % huy 50, % xac nhan 50 (mau so = PRE)", () => {
    // 2 chu ky: chu ky 1 PRE->CONFIRM, chu ky 2 PRE->CANCEL.
    const entries = [
      entry({ id: "a-pre", stage: "PRE" }),
      entry({ id: "a-confirm", stage: "CONFIRM" }),
      entry({ id: "b-pre", stage: "PRE", barTs: 2000, firedAt: 2500 }),
      entry({ id: "b-cancel", stage: "CANCEL", barTs: 2000, firedAt: 2600, note: "Đã hủy" }),
    ];
    const s = computeAlertStats(entries, [makeRule()]);
    expect(s.total).toBe(4);
    expect(s.byStage).toEqual({ pre: 2, confirmed: 1, cancelled: 1 });
    // Mau so la PRE (2), khong phai total (4): 1/2 = 50%.
    expect(s.cancelRate).toBe(50);
    expect(s.confirmRate).toBe(50);
    expect(s.byRule).toHaveLength(1);
    expect(s.byRule[0]).toMatchObject({
      ruleId: "r-m5",
      ruleName: "Test M5",
      total: 4,
      pre: 2,
      confirmed: 1,
      cancelled: 1,
      cancelRate: 50,
      confirmRate: 50,
    });
  });

  it("chi co PRE (chua ket thuc): % huy = 0, % xac nhan = 0", () => {
    const s = computeAlertStats([entry()], [makeRule()]);
    expect(s.cancelRate).toBe(0);
    expect(s.confirmRate).toBe(0);
  });

  it("nhieu rule: tach rieng theo ruleId, sap xep theo total giam dan", () => {
    const other = makeRule({ id: "r-btc", name: "BTC M1", symbol: "BTCUSDT", timeframe: "M1" });
    const entries = [
      entry({ id: "x1", ruleId: "r-btc", symbol: "BTCUSDT", timeframe: "M1", stage: "PRE" }),
      entry({ id: "x2", ruleId: "r-btc", symbol: "BTCUSDT", timeframe: "M1", stage: "CONFIRM" }),
      entry({ id: "x3", ruleId: "r-btc", symbol: "BTCUSDT", timeframe: "M1", stage: "PRE" }),
      entry(),
    ];
    const s = computeAlertStats(entries, [makeRule(), other]);
    expect(s.byRule.map((r) => r.ruleId)).toEqual(["r-btc", "r-m5"]);
    expect(s.byRule[0]).toMatchObject({ total: 3, pre: 2, confirmed: 1, cancelRate: 0 });
    expect(s.byRule[1]).toMatchObject({ ruleName: "Test M5", total: 1 });
  });

  it("rule khong co trong bang: ten mac dinh la ruleId", () => {
    const s = computeAlertStats([entry({ ruleId: "r-la" })]);
    expect(s.byRule[0]?.ruleName).toBe("r-la");
  });
});

describe("computeAlertStats — ty le gui theo kenh (chi kenh gui that)", () => {
  it("dem attempted theo rule.channels, delivered theo markDelivered that", () => {
    const log = new AlertLog();
    // Event 1: rule cau hinh popup + telegram; Dispatcher gui that ca 2.
    log.add(entry({ id: "e1", stage: "PRE" }));
    log.markDelivered("e1", ["popup", "telegram"]);
    // Event 2: cung rule; chi popup gui duoc (telegram loi / chua cau hinh).
    log.add(entry({ id: "e2", stage: "CONFIRM" }));
    log.markDelivered("e2", ["popup"]);
    // Event 3: chua dispatch (chua co markDelivered) — van tinh attempted.
    log.add(entry({ id: "e3", stage: "PRE", barTs: 3000, firedAt: 3500 }));

    const s = computeAlertStats(log.list(), [makeRule()]);
    const popup = s.byChannel.find((c) => c.channel === "popup");
    const telegram = s.byChannel.find((c) => c.channel === "telegram");
    const sound = s.byChannel.find((c) => c.channel === "sound");
    expect(popup).toMatchObject({ attempted: 3, delivered: 2, deliveryRate: 66.7 });
    expect(telegram).toMatchObject({ attempted: 3, delivered: 1, deliveryRate: 33.3 });
    // Kenh khong co trong rule.channels: attempted 0 -> ty le null.
    expect(sound).toMatchObject({ attempted: 0, delivered: 0, deliveryRate: null });
  });

  it("khong co bang rule: deliveryRate null nhung van dem delivered", () => {
    const log = new AlertLog();
    log.add(entry({ id: "e1" }));
    log.markDelivered("e1", ["popup"]);
    const s = computeAlertStats(log.list());
    const popup = s.byChannel.find((c) => c.channel === "popup");
    expect(popup).toMatchObject({ attempted: 0, delivered: 1, deliveryRate: null });
  });

  it("kenh delivered nhung rule khong cau hinh (rule da doi/xoa): dem delivered, khong dem attempted", () => {
    const rule = makeRule({ channels: ["popup"] });
    const entries = [entry({ deliveredChannels: ["popup", "telegram"] })];
    const s = computeAlertStats(entries, [rule]);
    const telegram = s.byChannel.find((c) => c.channel === "telegram");
    expect(telegram).toMatchObject({ attempted: 0, delivered: 1, deliveryRate: null });
    const popup = s.byChannel.find((c) => c.channel === "popup");
    expect(popup).toMatchObject({ attempted: 1, delivered: 1, deliveryRate: 100 });
  });
});

describe("computeAlertStats — tach theo symbol va timeframe", () => {
  it("tach dung theo symbol/timeframe tu entry; fallback ve rule cho entry cu", () => {
    const btc = makeRule({ id: "r-btc", name: "BTC M1", symbol: "BTCUSDT", timeframe: "M1" });
    const entries = [
      entry(),
      entry({ id: "old", stage: "CONFIRM", symbol: undefined, timeframe: undefined }),
      entry({
        id: "btc1",
        ruleId: "r-btc",
        symbol: "BTCUSDT",
        timeframe: "M1",
        stage: "PRE",
      }),
    ];
    const s = computeAlertStats(entries, [makeRule(), btc]);
    expect(s.bySymbol).toEqual([
      { symbol: "XAUUSD", total: 2, pre: 1, confirmed: 1, cancelled: 0 },
      { symbol: "BTCUSDT", total: 1, pre: 1, confirmed: 0, cancelled: 0 },
    ]);
    expect(s.byTimeframe).toEqual([
      { timeframe: "M5", total: 2, pre: 1, confirmed: 1, cancelled: 0 },
      { timeframe: "M1", total: 1, pre: 1, confirmed: 0, cancelled: 0 },
    ]);
  });

  it("entry cu khong co symbol/timeframe va khong co bang rule: nhom 'unknown'", () => {
    const entries = [entry({ symbol: undefined, timeframe: undefined })];
    const s = computeAlertStats(entries);
    expect(s.bySymbol).toEqual([
      { symbol: UNKNOWN_GROUP, total: 1, pre: 1, confirmed: 0, cancelled: 0 },
    ]);
    expect(s.byTimeframe).toEqual([
      { timeframe: UNKNOWN_GROUP, total: 1, pre: 1, confirmed: 0, cancelled: 0 },
    ]);
  });
});

describe("computeAlertStats — tinh chat thuan", () => {
  it("khong sua mang dau vao; goi 2 lan cho cung ket qua", () => {
    const entries = [entry(), entry({ id: "e2", stage: "CONFIRM" })];
    const snapshot = JSON.stringify(entries);
    const a = computeAlertStats(entries, [makeRule()]);
    const b = computeAlertStats(entries, [makeRule()]);
    expect(JSON.stringify(entries)).toBe(snapshot);
    expect(a).toEqual(b);
  });
});

describe("computeAlertStats — tich hop voi AlertLog that + replay nen (FR-16)", () => {
  it("PRE + CONFIRM tu replay: thong ke dung 1 PRE / 1 CONFIRM, % xac nhan 100", async () => {
    // Gia 3660 den 12:03:29, 3680 tu 12:03:30 den het nen M5 12:00
    // (TC-04): Pre 12:03:33, Confirm luc dong nen 12:05:00.
    const fixture = secondCandles(MONDAY_NOON, priceSeries(480, [[210, 3680]]));
    const h = new ReplayHarness({ fixture, rules: [makeRule()] });
    await h.setup();

    const log = h.engine.getLog();
    expect(log.map((e) => e.stage)).toEqual(["PRE", "CONFIRM"]);
    // Engine GĐ5 denormalize ca timeframe vao entry.
    expect(log[0]?.timeframe).toBe("M5");
    expect(log[0]?.symbol).toBe("XAUUSD");

    const s = computeAlertStats(log, [makeRule()]);
    expect(s.total).toBe(2);
    expect(s.byStage).toEqual({ pre: 1, confirmed: 1, cancelled: 0 });
    expect(s.cancelRate).toBe(0);
    expect(s.confirmRate).toBe(100);
    expect(s.bySymbol).toEqual([
      { symbol: "XAUUSD", total: 2, pre: 1, confirmed: 1, cancelled: 0 },
    ]);
    expect(s.byTimeframe).toEqual([
      { timeframe: "M5", total: 2, pre: 1, confirmed: 1, cancelled: 0 },
    ]);
    await h.teardown();
  });

  it("PRE + CANCEL tu replay (TC-05): % huy 100, % xac nhan 0", async () => {
    // 3680 tu 12:03:30 (Pre 12:04:00 — window 60s), roi xuong 3660 tu
    // 12:04:30 den dong. (V11-4a: gia rot phai sau Pre — rot 12:04:00
    // thi chua co Pre nao vi chua vao cua so.)
    const fixture = secondCandles(
      MONDAY_NOON,
      priceSeries(480, [
        [210, 3680],
        [270, 3660],
      ]),
    );
    const h = new ReplayHarness({ fixture, rules: [makeRule()] });
    await h.setup();

    const log = h.engine.getLog();
    expect(log.map((e) => e.stage)).toEqual(["PRE", "CANCEL"]);
    const s = computeAlertStats(log, [makeRule()]);
    expect(s.total).toBe(2);
    expect(s.byStage).toEqual({ pre: 1, confirmed: 0, cancelled: 1 });
    expect(s.cancelRate).toBe(100);
    expect(s.confirmRate).toBe(0);
    await h.teardown();
  });
});
