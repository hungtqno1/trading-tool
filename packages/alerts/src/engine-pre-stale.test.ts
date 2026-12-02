import { describe, expect, it } from "vitest";
import { EventBus } from "@goldpulse/core";
import type { Candle } from "@goldpulse/core";
import { AlertEngine, defaultPreStaleMs } from "./engine.js";
import { RuleStore } from "./rules.js";
import { MONDAY_NOON, priceSeries, ReplayHarness, secondCandles } from "./test-harness.js";
import { AlertState } from "./types.js";
import type { AlertRule } from "./types.js";

function makeRule(overrides: Partial<AlertRule> = {}): AlertRule {
  return {
    id: "r-m5",
    name: "Rule M5",
    enabled: true,
    symbol: "XAUUSD",
    timeframe: "M5",
    side: "BUY",
    leadTimeSec: 60,
    stabilitySec: 3,
    logic: "AND",
    // Giong engine.test.ts: rsi.value > 60; provider test map gia > 3670
    // thanh rsi 70 (thoa), gia <= 3670 thanh rsi 30 (khong thoa).
    conditions: [{ left: "rsi.value", op: ">", right: 60 }],
    channels: ["popup", "toast"],
    cooldownBars: 1,
    ...overrides,
  };
}

describe("defaultPreStaleMs (D-22)", () => {
  it("vang 5000ms, con lai 3000ms", () => {
    expect(defaultPreStaleMs("XAUUSD")).toBe(5000);
    expect(defaultPreStaleMs("XAGUSD")).toBe(5000);
    expect(defaultPreStaleMs("BTCUSDT")).toBe(3000);
    expect(defaultPreStaleMs("ETHUSDT")).toBe(3000);
    expect(defaultPreStaleMs("EURUSD")).toBe(3000);
  });
});

describe("PRE stale rieng (D-22) — kiem wall-clock, khong dung gio danh gia", () => {
  it("tick cu 8s (vang) -> khong PRE, van ARMED; tick tuoi sau do -> PRE duoc", async () => {
    const fixture = secondCandles(MONDAY_NOON, priceSeries(480, [[210, 3680]]));
    const h = new ReplayHarness({
      fixture,
      rules: [makeRule({ preMode: "earliest" })],
      onTick: (t) => {
        if (t.ts === MONDAY_NOON + 212_000) h.replay.pause();
        if (t.ts === MONDAY_NOON + 213_000) h.replay.pause();
      },
    });
    await h.setup();
    // Pause 12:03:32: thoa 3 tick, chua on dinh (elapsed 2s < 3s), chua PRE.
    expect(h.pre).toHaveLength(0);
    expect(h.engine.stateOf("r-m5")).toBe(AlertState.ARMED);

    // Gia vo dong ho wall-clock len 8s sau tick cuoi (12:03:40) roi chay
    // tiep: tick 12:03:33 thoa + on dinh nhung tick cu 7s > 5000ms (vang)
    // -> kiem stale chan, khong PRE, van ARMED. (Hub gate van cho qua:
    // age 7s < nguong Hub 10s — chi kiem rieng cua PRE chan.)
    h.setSimulatedNow(MONDAY_NOON + 220_000);
    h.replay.resume();
    expect(h.pre).toHaveLength(0);
    expect(h.engine.stateOf("r-m5")).toBe(AlertState.ARMED);

    // Tra dong ho ve gio tick (tick tuoi) -> tick ke tiep PRE duoc.
    h.setSimulatedNow(null);
    h.replay.resume();
    await h.waitForReplayDone();
    expect(h.pre).toHaveLength(1);
    const log = h.engine.getLog();
    expect(log.map((e) => e.stage)).toEqual(["PRE", "CONFIRM"]);
    expect(log[0]?.firedAt).toBe(MONDAY_NOON + 214_000);
    expect(h.confirm).toHaveLength(1);
    expect(h.cancel).toHaveLength(0);
    await h.teardown();
  });

  it("lastTickMs === null -> khong PRE (engine moi start giua nen, chua co tick)", () => {
    // Engine truc tiep, khong tick nao: nowMs lay tu c.ts (tang dan theo
    // nen) nen dieu kien van dat on dinh — nhung kiem stale van chan PRE
    // vi chua co tick (lastTickMs null).
    const bus = new EventBus();
    const pres: unknown[] = [];
    bus.on("alert:pre", (p: unknown) => pres.push(p));
    const engine = new AlertEngine({
      // Dieu kien gia truc tiep (khong qua rsi): stub values tra price
      // 3680 co dinh nen dieu kien thoa ngay tu update dau.
      rules: new RuleStore([
        makeRule({
          preMode: "earliest",
          conditions: [{ left: "price", op: ">=", right: 3600 }],
        }),
      ]),
      bus,
      values: {
        getSnapshot: () => ({
          indicators: {},
          prevIndicators: {},
          price: 3680,
          prevPrice: 3660,
          atr: null,
        }),
      },
      gate: {
        isReliable: () => true,
        paused: () => false,
        hasRealData: () => true,
      },
    });
    engine.start();
    const bar = MONDAY_NOON;
    for (let i = 0; i < 5; i++) {
      const c: Candle = {
        ts: bar + i * 1000,
        o: 3680,
        h: 3680,
        l: 3680,
        c: 3680,
        v: 1,
        closed: false,
      };
      engine.onCandleUpdate(c);
    }
    expect(pres).toHaveLength(0);
    expect(engine.stateOf("r-m5")).toBe(AlertState.ARMED);
    expect(engine.getLog()).toHaveLength(0);
    engine.stop();
  });
});
