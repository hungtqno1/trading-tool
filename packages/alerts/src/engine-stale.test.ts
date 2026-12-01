/**
 * Test V11-1 — stale detection (D-9) chan canh bao som PRE (TC-16).
 *
 * Kich ban: gia thoa dieu kien tu 12:03:30 (PRE se ban o 12:03:33 sau
 * 3s on dinh) — dung replay ngay truoc khi PRE ban (12:03:31), gia
 * lap thoi gian troi qua 11s ma khong co tick moi (stale, nguong 10s),
 * roi kich hoat danh gia tren nen dang chay nhu "pump" cua app.
 * Gate phai chan: khong PRE, lang ve IDLE. Khi tick tro lai (recovery)
 * thi PRE ban binh thuong tren cung nen.
 *
 * Luu y: speedMs=0 nen replay chay dong bo trong setup(); pause()
 * trong onTick dung vong lap pump giua chung.
 */
import { describe, expect, it } from "vitest";
import { AlertState } from "./types.js";
import type { AlertRule } from "./types.js";
import { MONDAY_NOON, priceSeries, ReplayHarness, secondCandles } from "./test-harness.js";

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

describe("V11-1 — feed im lang (stale) chan PRE + hoi phuc khi tick tro lai (TC-16)", () => {
  it("silent feed 11s (stale) -> khong PRE, lang IDLE; tick tro lai -> PRE + Confirm binh thuong", async () => {
    const fixture = secondCandles(MONDAY_NOON, priceSeries(480, [[210, 3680]]));
    let pausedAt: number | null = null;
    const h = new ReplayHarness({
      fixture,
      rules: [makeRule()],
      onTick: (t) => {
        // Dung replay o tick 12:03:31 — sau 2 tick thoa dieu kien,
        // truoc khi PRE ban (12:03:33).
        if (pausedAt === null && t.ts === MONDAY_NOON + 211_000) {
          pausedAt = t.ts;
          h.replay.pause();
        }
      },
    });
    await h.setup();
    expect(pausedAt).toBe(MONDAY_NOON + 211_000);
    expect(h.pre).toHaveLength(0); // chua PRE (moi 2/3 tick on dinh)

    // Gia lap 11s troi qua ma khong co tick moi (vuot nguong stale 10s).
    h.setSimulatedNow(MONDAY_NOON + 222_000);
    expect(h.hub.isDataReliable("XAUUSD", MONDAY_NOON, MONDAY_NOON + 222_000)).toBe(false);
    expect(h.hub.getSourceState("XAUUSD", MONDAY_NOON + 222_000).stale).toBe(true);

    // Pump danh gia tren nen M5 dang chay — neu gate khong chan thi
    // day la tick thu 3 thoa dieu kien -> PRE se ban. Phai bi chan.
    const running = h.hub.currentCandle("XAUUSD", 5);
    expect(running).not.toBeNull();
    h.engine.onCandleUpdate(running!);
    expect(h.pre).toHaveLength(0);
    expect(h.confirm).toHaveLength(0);
    expect(h.engine.stateOf("r-m5")).toBe(AlertState.IDLE);

    // Stale nang (>2x nguong = 20s): alertsPaused phai true, van chan PRE.
    h.setSimulatedNow(MONDAY_NOON + 236_000);
    expect(h.hub.alertsPaused("XAUUSD", MONDAY_NOON + 236_000)).toBe(true);
    h.engine.onCandleUpdate(running!);
    expect(h.pre).toHaveLength(0);
    expect(h.engine.stateOf("r-m5")).toBe(AlertState.IDLE);

    // Recovery: xoa moc mo phong, tiep tuc replay — PRE ban lai tren
    // cung nen 12:00, roi Confirm luc dong nen.
    h.setSimulatedNow(null);
    h.replay.resume();
    await h.waitForReplayDone();

    expect(h.pre).toHaveLength(1);
    expect(h.pre[0]?.barTs).toBe(MONDAY_NOON);
    expect(h.confirm).toHaveLength(1);
    expect(h.confirm[0]?.barTs).toBe(MONDAY_NOON);
    expect(h.cancel).toHaveLength(0);
    expect(h.engine.stateOf("r-m5")).toBe(AlertState.COOLDOWN);
    await h.teardown();
  }, 30_000);

  it("feed chay lien tuc (khong stale) -> PRE ban dung hen, khong bi gate chan", async () => {
    const fixture = secondCandles(MONDAY_NOON, priceSeries(480, [[210, 3680]]));
    const h = new ReplayHarness({ fixture, rules: [makeRule()] });
    await h.setup();

    expect(h.pre).toHaveLength(1);
    expect(h.pre[0]?.barTs).toBe(MONDAY_NOON);
    expect(h.confirm).toHaveLength(1);
    expect(h.engine.stateOf("r-m5")).toBe(AlertState.COOLDOWN);
    await h.teardown();
  }, 30_000);
});
