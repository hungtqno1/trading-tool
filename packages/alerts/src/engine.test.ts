import { describe, expect, it } from "vitest";
import { AlertState } from "./types.js";
import type { AlertRule } from "./types.js";
import { createTrendMomentumRules } from "./presets.js";
import { MONDAY_NOON, priceSeries, ReplayHarness, secondCandles } from "./test-harness.js";

/**
 * Rule mau: dieu kien rsi.value > 60; provider test map gia > 3670
 * thanh rsi 70 (thoa), gia <= 3670 thanh rsi 30 (khong thoa).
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
    channels: ["popup"],
    cooldownBars: 1,
    ...overrides,
  };
}

/** So giay con lai cua nen tai thoi diem event (nen M5 bat dau barTs). */
function remainingSec(barTs: number, firedAt: number, barLenSec = 300): number {
  return (barTs + barLenSec * 1000 - firedAt) / 1000;
}

describe("Preset 'Xu huong + Dong luong' — rsi crossAbove giu den dong nen (tich hop GD4, muc 3.2a)", () => {
  it("BUY: PRE luc con ~87s roi CONFIRM dung luc dong nen, khong CANCEL", async () => {
    // Fixture bat dau 11:55 de nen M5 11:55 dong truoc (rsi 30 <= ma 50)
    // lam moc "nen truoc" cho giao cat. Nen 12:00: gia 3660 den 12:03:29,
    // 3680 tu 12:03:30 (rsi 30 -> 70, cat ma 50) den het.
    const start = MONDAY_NOON - 300_000;
    const fixture = secondCandles(start, priceSeries(660, [[510, 3680]]));
    const [buy] = createTrendMomentumRules("XAUUSD", "M5");
    expect(buy).toBeDefined();
    const h = new ReplayHarness({
      fixture,
      rules: createTrendMomentumRules("XAUUSD", "M5"),
      valuesOptions: {
        extraIndicators: {
          "ema-cloud": { fast: 3680, slow: 3660 },
          supertrend: { dir: 1 },
          adx: { adx: 30 },
        },
      },
    });
    await h.setup();

    expect(h.pre).toHaveLength(1);
    expect(h.confirm).toHaveLength(1);
    expect(h.cancel).toHaveLength(0);
    expect(h.pre[0]?.ruleId).toBe("XAUUSD-M5-trend-momentum-buy");
    expect(h.pre[0]?.barTs).toBe(MONDAY_NOON);
    const log = h.engine.getLog();
    expect(log).toHaveLength(2);
    expect(log.map((e) => e.stage)).toEqual(["PRE", "CONFIRM"]);
    // On dinh du 3s: giao cat 12:03:30 -> Pre 12:03:33, con 87s.
    expect(log[0]?.firedAt).toBe(MONDAY_NOON + 213_000);
    expect(log[0]?.payload?.["remainingSec"]).toBe(87);
    // Confirm tai tick dong nen 12:05:00.
    expect(log[1]?.firedAt).toBe(MONDAY_NOON + 300_000);
    // Log denormalize symbol/side (tich hop GD4 muc 8).
    expect(log[0]?.symbol).toBe("XAUUSD");
    expect(log[0]?.side).toBe("BUY");
    expect(log[1]?.symbol).toBe("XAUUSD");
    expect(log[1]?.side).toBe("BUY");
    expect(h.engine.stateOf("XAUUSD-M5-trend-momentum-buy")).toBe(AlertState.COOLDOWN);
    await h.teardown();
  });
});

describe("TC-04 — dieu kien thoa luc nen M5 con 90s, giu den dong", () => {
  it("1 Pre luc con ~87s (+-1), 1 Confirm <= 2s sau dong nen", async () => {
    // Gia 3660 den 12:03:29, 3680 tu 12:03:30 (nen con 90s) den het.
    const fixture = secondCandles(MONDAY_NOON, priceSeries(480, [[210, 3680]]));
    const h = new ReplayHarness({ fixture, rules: [makeRule()] });
    let activeAtPre = -1;
    h.bus.on("alert:pre", () => {
      activeAtPre = h.engine.activeAlerts().length;
    });
    await h.setup();

    expect(h.pre).toHaveLength(1);
    expect(h.confirm).toHaveLength(1);
    expect(h.cancel).toHaveLength(0);

    const pre = h.pre[0];
    expect(pre).toBeDefined();
    if (pre) {
      expect(pre.ruleId).toBe("r-m5");
      expect(pre.stage).toBe("PRE");
      expect(pre.barTs).toBe(MONDAY_NOON);
      expect(pre.note).toBe("conditions");
    }
    const log = h.engine.getLog();
    expect(log).toHaveLength(2);
    expect(log[0]?.stage).toBe("PRE");
    expect(log[1]?.stage).toBe("CONFIRM");
    // On dinh du 3s + 3 tick: thoa luc 12:03:30 -> Pre luc 12:03:33, con 87s.
    expect(log[0]?.firedAt).toBe(MONDAY_NOON + 213_000);
    expect(remainingSec(log[0]?.barTs ?? 0, log[0]?.firedAt ?? 0)).toBe(87);
    expect(log[0]?.payload?.["remainingSec"]).toBe(87);
    expect(log[0]?.payload?.["effectiveLeadTimeSec"]).toBe(60);

    const conf = h.confirm[0];
    expect(conf).toBeDefined();
    if (conf) {
      expect(conf.barTs).toBe(MONDAY_NOON);
      // Confirm ban tai tick dong nen 12:05:00 (0s sau dong, <= 2s).
      expect(log[1]?.firedAt).toBe(MONDAY_NOON + 300_000);
    }
    // Trong luc Pre, activeAlerts co 1 canh bao dang cho xac nhan.
    expect(activeAtPre).toBe(1);
    expect(h.engine.activeAlerts()).toHaveLength(0);
    expect(h.engine.stateOf("r-m5")).toBe(AlertState.COOLDOWN);
    await h.teardown();
  });
});

describe("TC-05 — thoa roi mat truoc khi dong nen", () => {
  it("1 Pre + 1 Cancel (log 'Đã hủy'), khong co Confirm", async () => {
    // 3680 tu 12:03:30 (Pre 12:03:33), roi xuong 3660 tu 12:04:00 den dong.
    const fixture = secondCandles(
      MONDAY_NOON,
      priceSeries(480, [
        [210, 3680],
        [240, 3660],
      ]),
    );
    const h = new ReplayHarness({ fixture, rules: [makeRule()] });
    await h.setup();

    expect(h.pre).toHaveLength(1);
    expect(h.confirm).toHaveLength(0);
    expect(h.cancel).toHaveLength(1);
    expect(h.cancel[0]?.note).toBe("Đã hủy");
    const log = h.engine.getLog();
    expect(log).toHaveLength(2);
    expect(log.map((e) => e.stage)).toEqual(["PRE", "CANCEL"]);
    expect(log[1]?.note).toBe("Đã hủy");
    expect(log[1]?.barTs).toBe(MONDAY_NOON);
    expect(h.engine.stateOf("r-m5")).toBe(AlertState.COOLDOWN);
    await h.teardown();
  });
});

describe("TC-06 — dieu kien nhap nhay < 3 giay", () => {
  it("khong co canh bao nao (chi thoa 2 tick / 2 giay)", async () => {
    // 3680 chi 2 giay (12:03:30–12:03:31) roi ve 3660.
    const fixture = secondCandles(
      MONDAY_NOON,
      priceSeries(480, [
        [210, 3680],
        [212, 3660],
      ]),
    );
    const h = new ReplayHarness({ fixture, rules: [makeRule()] });
    await h.setup();

    expect(h.pre).toHaveLength(0);
    expect(h.confirm).toHaveLength(0);
    expect(h.cancel).toHaveLength(0);
    expect(h.engine.getLog()).toHaveLength(0);
    expect(h.engine.stateOf("r-m5")).toBe(AlertState.IDLE);
    await h.teardown();
  });
});

describe("TC-07 — khung M1, lead time 60s tu ha con 30s", () => {
  it("Pre ban khi con ~42s (< 60s yeu cau) va note giai thich lead time hieu dung 30s", async () => {
    const rule = makeRule({ id: "r-m1", timeframe: "M1", leadTimeSec: 60 });
    // Nen M1 12:03:00–12:04:00: gia 3660 den 12:03:14, 3680 tu 12:03:15 (con 45s).
    // Fixture dung ngay tick 12:05:00 (vua du de dong nen 12:04, chua du
    // tick de ARMED lai tren nen 12:05) -> dung 1 Pre + 1 Confirm.
    const fixture = secondCandles(MONDAY_NOON, priceSeries(301, [[195, 3680]]));
    const h = new ReplayHarness({ fixture, rules: [rule], tfMinutes: 1 });
    await h.setup();

    expect(h.pre).toHaveLength(1);
    expect(h.confirm).toHaveLength(1);
    expect(h.cancel).toHaveLength(0);
    const pre = h.pre[0];
    expect(pre).toBeDefined();
    if (pre) {
      expect(pre.barTs).toBe(MONDAY_NOON + 3 * 60_000);
      // On dinh du 3s: thoa 12:03:15 -> Pre 12:03:18, con 42s (< 60s yeu cau).
      expect(remainingSec(pre.barTs, MONDAY_NOON + 198_000, 60)).toBe(42);
      expect(pre.note).toContain("Lead time hiệu dụng 30s cho khung M1 (yêu cầu 60s)");
    }
    const log = h.engine.getLog();
    expect(log[0]?.payload?.["effectiveLeadTimeSec"]).toBe(30);
    expect(log[0]?.payload?.["requestedLeadTimeSec"]).toBe(60);
    expect(log[0]?.payload?.["remainingSec"]).toBe(42);
    // Confirm tai dong nen 12:04:00.
    expect(log[1]?.firedAt).toBe(MONDAY_NOON + 4 * 60_000);
    await h.teardown();
  });
});

describe("Du phong giao cat (muc 8) — note 'Dự phóng — độ tin cậy thấp'", () => {
  it("Pre chi tu du phong (dieu kien thuong khong thoa) mang nhan du phong + payload.projected", async () => {
    const rule = makeRule({
      id: "r-proj",
      conditions: [{ left: "price", op: ">", right: 99999 }], // khong bao gio thoa
      projected: { left: "price", right: "ema-cloud.slow", withinSec: 120 },
    });
    // Gia tien dan ve slow=3670 voi toc do 0.03/s: gap thu hep, eta <= 120s
    // tu giay 214 (12:03:34); Pre sau on dinh 3s luc 12:03:37 (con 83s).
    const prices = Array.from({ length: 480 }, (_, i) => 3660 + i * 0.03);
    const fixture = secondCandles(MONDAY_NOON, prices);
    const h = new ReplayHarness({
      fixture,
      rules: [rule],
      valuesOptions: { extraIndicators: { "ema-cloud": { slow: 3670 } } },
    });
    await h.setup();

    expect(h.pre).toHaveLength(1);
    expect(h.confirm).toHaveLength(1);
    expect(h.pre[0]?.note).toContain("Dự phóng — độ tin cậy thấp");
    const log = h.engine.getLog();
    expect(log[0]?.payload?.["projected"]).toBe(true);
    expect(log[0]?.payload?.["kind"]).toBe("projected");
    expect(remainingSec(log[0]?.barTs ?? 0, log[0]?.firedAt ?? 0)).toBe(83);
    await h.teardown();
  });
});

describe("Cooldown (muc 8) — 2 tin hieu cung rule trong cooldown chi gui 1", () => {
  it("khong Pre tren nen 12:05 (cooldown 1 nen); tai ARMED lai va Pre tren nen 12:10", async () => {
    const fixture = secondCandles(MONDAY_NOON, priceSeries(960, [[210, 3680]]));
    const h = new ReplayHarness({ fixture, rules: [makeRule()] });
    await h.setup();

    expect(h.pre.map((p) => p.barTs)).toEqual([MONDAY_NOON, MONDAY_NOON + 10 * 60_000]);
    expect(h.confirm.map((p) => p.barTs)).toEqual([MONDAY_NOON, MONDAY_NOON + 10 * 60_000]);
    expect(h.cancel).toHaveLength(0);
    expect(h.engine.getLog().map((e) => e.stage)).toEqual(["PRE", "CONFIRM", "PRE", "CONFIRM"]);
    await h.teardown();
  });
});

describe("Log + markDelivered (Dispatcher nhom C se goi)", () => {
  it("markDelivered ghi dung kenh da gui that vao entry", async () => {
    const fixture = secondCandles(MONDAY_NOON, priceSeries(480, [[210, 3680]]));
    const h = new ReplayHarness({ fixture, rules: [makeRule()] });
    await h.setup();
    expect(h.engine.getLog()).toHaveLength(2);
    const preId = h.engine.getLog()[0]?.id ?? "";
    h.engine.markDelivered(preId, ["popup", "sound"]);
    expect(h.engine.getLog()[0]?.deliveredChannels).toEqual(["popup", "sound"]);
    // Event khong ton tai: khong throw, khong doi log.
    h.engine.markDelivered("khong-co", ["popup"]);
    expect(h.engine.getLog()).toHaveLength(2);
    // stateOf rule khong ton tai -> IDLE.
    expect(h.engine.stateOf("khong-co")).toBe(AlertState.IDLE);
    await h.teardown();
  });
});
