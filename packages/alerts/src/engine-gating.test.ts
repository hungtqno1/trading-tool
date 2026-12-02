import { describe, expect, it } from "vitest";
import { AlertState } from "./types.js";
import type { AlertRule } from "./types.js";
import {
  MONDAY_NOON,
  priceSeries,
  ReplayHarness,
  SATURDAY_NOON,
  secondCandles,
} from "./test-harness.js";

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
    channels: ["popup"],
    cooldownBars: 1,
    ...overrides,
  };
}

describe("TC-10 — ngat mang 30 giay giua phien (provider down roi noi lai)", () => {
  it("khong ban them / khong mat canh bao trong luc down; sau noi lai van Confirm dung", async () => {
    // Gia 3680 tu 12:03:30 -> Pre 12:03:33; ngat ngay sau tick 12:03:40.
    // V11-4a: pin preMode "earliest" — mac dinh window thi Pre chi ban
    // 12:04:00, SAU luc ngat 12:03:40, kich ban "ngat sau Pre" khong xay ra.
    const fixture = secondCandles(MONDAY_NOON, priceSeries(480, [[210, 3680]]));
    let pausedAtDisconnect: boolean | null = null;
    let preAtDisconnect = -1;
    const h = new ReplayHarness({
      fixture,
      rules: [makeRule({ preMode: "earliest" })],
      speedMs: 5,
      onTick: (t) => {
        if (pausedAtDisconnect === null && t.ts === MONDAY_NOON + 220_000) {
          preAtDisconnect = h.pre.length;
          h.replay.simulateDisconnect();
          pausedAtDisconnect = h.hub.alertsPaused("XAUUSD", t.ts);
          // 60ms wall-clock dai dien cho khoang mat mang 30s (test chay nhanh,
          // khong dung setTimeout wall-clock dai); du lieu tiep tuc sau reconnect.
          setTimeout(() => h.replay.simulateReconnect(), 60);
        }
      },
    });
    await h.setup();
    await h.waitForReplayDone();

    // Gate thay provider down ngay luc ngat.
    expect(pausedAtDisconnect).toBe(true);
    expect(preAtDisconnect).toBe(1);
    // Tick 12:03:40 toi dung luc provider vua down: danh gia cua tick do
    // bi gate chan -> reset LANG ve IDLE (khong co event Cancel). Sau khi
    // noi lai, rule ARMED lai va PRE LAI tren cung nen 12:00 (Pre thu 2),
    // roi Confirm dung 1 lan luc dong nen. Khong co Cancel gia.
    expect(h.pre).toHaveLength(2);
    expect(h.pre.map((p) => p.barTs)).toEqual([MONDAY_NOON, MONDAY_NOON]);
    const log = h.engine.getLog();
    expect(log.map((e) => e.stage)).toEqual(["PRE", "PRE", "CONFIRM"]);
    // Pre thu 2 ban sau luc ngat (12:03:40), Pre thu 1 ban truoc do.
    expect(log[0]?.firedAt).toBe(MONDAY_NOON + 213_000);
    expect(log[1]?.firedAt).toBeGreaterThan(MONDAY_NOON + 220_000);
    expect(h.confirm).toHaveLength(1);
    expect(h.cancel).toHaveLength(0);
    expect(h.engine.stateOf("r-m5")).toBe(AlertState.COOLDOWN);
    await h.teardown();
    // Timeout 30s (không dùng mặc định 5s): test chạy replay thật 480 tick
    // ở 5ms/tick (~2,4s danh nghĩa) + cửa sổ ngắt 60ms; dưới tải CI,
    // setInterval trôi khiến test vượt 5s (CI #46280852437 timeout ở 5015ms).
  }, 30_000);

  it("khong ban canh bao tren nen thieu du lieu: nen M5 chua phut missing thi dong lang, sau do bao lai binh thuong", async () => {
    // Doan A: 12:00:00–12:03:59 (gia 3680 tu 12:03:30 -> Pre 12:03:33).
    // Nhay thoi gian sang 12:05:30: phut 12:04 khong co tick nao -> Hub
    // tao nen M1 missing=true trong nen M5 12:00. Doan B chay den 12:10:30.
    // V11-4a: pin preMode "earliest" — mac dinh window thi Pre tren nen
    // 12:00 chi ban 12:04:00, ma doan A dung o 12:03:59 (chua co Pre).
    const segA = secondCandles(MONDAY_NOON, priceSeries(240, [[210, 3680]]));
    const segB = secondCandles(
      MONDAY_NOON + 330_000,
      Array.from({ length: 301 }, () => 3680),
    );
    const h = new ReplayHarness({
      fixture: [...segA, ...segB],
      rules: [makeRule({ preMode: "earliest" })],
    });
    await h.setup();

    // Nen M5 12:00 that su chua phut thieu, Hub danh dau khong tin cay.
    const m5 = h.hub.candles("XAUUSD", 5);
    const bar1200 = m5.find((c) => c.ts === MONDAY_NOON);
    expect(bar1200?.missing).toBe(true);
    expect(h.hub.isDataReliable("XAUUSD", MONDAY_NOON + 4 * 60_000)).toBe(false);
    // Pre da ban tren nen 12:00 NHUNG dong nen thieu du lieu -> khong
    // Confirm, khong Cancel, reset lang ve IDLE.
    expect(h.pre.map((p) => p.barTs)).toEqual([MONDAY_NOON, MONDAY_NOON + 5 * 60_000]);
    expect(h.confirm.map((p) => p.barTs)).toEqual([MONDAY_NOON + 5 * 60_000]);
    expect(h.cancel).toHaveLength(0);
    expect(h.engine.getLog().map((e) => `${e.stage}@${e.barTs}`)).toEqual([
      `PRE@${MONDAY_NOON}`,
      `PRE@${MONDAY_NOON + 5 * 60_000}`,
      `CONFIRM@${MONDAY_NOON + 5 * 60_000}`,
    ]);
    await h.teardown();
  });
});

describe("TC-11 — gate thi truong dong cua (vang cuoi tuan)", () => {
  it("XAUUSD thu Bay: dieu kien thoa nhung khong co canh bao nao", async () => {
    const fixture = secondCandles(SATURDAY_NOON, priceSeries(480, [[210, 3680]]));
    const h = new ReplayHarness({ fixture, rules: [makeRule()] });
    await h.setup();

    expect(h.hub.alertsPaused("XAUUSD", SATURDAY_NOON + 210_000)).toBe(true);
    expect(h.pre).toHaveLength(0);
    expect(h.confirm).toHaveLength(0);
    expect(h.cancel).toHaveLength(0);
    expect(h.engine.getLog()).toHaveLength(0);
    expect(h.engine.stateOf("r-m5")).toBe(AlertState.IDLE);
    await h.teardown();
  });

  it("doi chung: BTCUSDT cung khung gio thu Bay van bao binh thuong (crypto khong dong cua)", async () => {
    const fixture = secondCandles(SATURDAY_NOON, priceSeries(480, [[210, 3680]]));
    const h = new ReplayHarness({
      fixture,
      symbol: "BTCUSDT",
      rules: [makeRule({ id: "r-btc", symbol: "BTCUSDT" })],
    });
    await h.setup();

    expect(h.hub.alertsPaused("BTCUSDT", SATURDAY_NOON + 210_000)).toBe(false);
    expect(h.pre).toHaveLength(1);
    expect(h.confirm).toHaveLength(1);
    expect(h.cancel).toHaveLength(0);
    await h.teardown();
  });
});

describe("Gate ma chua co du lieu that", () => {
  it("rule cho ETHUSDT (chua start tren Hub) khong bao du dieu kien co ve thoa tren feed chung", async () => {
    // Hub chi chay XAUUSD; engine van nhan nen XAUUSD qua feed chung,
    // nhung gate hasRealData/isReliable cua ETHUSDT chan moi danh gia.
    const fixture = secondCandles(MONDAY_NOON, priceSeries(480, [[210, 3680]]));
    const h = new ReplayHarness({
      fixture,
      rules: [makeRule({ id: "r-eth", symbol: "ETHUSDT" })],
    });
    await h.setup();

    expect(h.hub.isDataReliable("ETHUSDT", MONDAY_NOON)).toBe(false);
    expect(h.pre).toHaveLength(0);
    expect(h.confirm).toHaveLength(0);
    expect(h.cancel).toHaveLength(0);
    expect(h.engine.getLog()).toHaveLength(0);
    expect(h.engine.stateOf("r-eth")).toBe(AlertState.IDLE);
    await h.teardown();
  });
});
