import { describe, expect, it } from "vitest";
import { NotificationDispatcher } from "./dispatcher.js";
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
  it("BUY: PRE luc con 60s (window) roi CONFIRM dung luc dong nen, khong CANCEL", async () => {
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
    // V11-4a (window mac dinh): giao cat 12:03:30, on dinh 12:03:33
    // (con 87s, ngoai cua so 60s) -> Pre 12:04:00, con 60s.
    expect(log[0]?.firedAt).toBe(MONDAY_NOON + 240_000);
    expect(log[0]?.payload?.["remainingSec"]).toBe(60);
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
  it("TC-04a (window, mac dinh): 1 Pre luc con 60s, 1 Confirm <= 2s sau dong nen", async () => {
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
    // V11-4a (window mac dinh): on dinh du 3s: thoa luc 12:03:30 -> on
    // dinh 12:03:33, con 87s (ngoai cua so 60s) -> Pre luc 12:04:00, con 60s.
    expect(log[0]?.firedAt).toBe(MONDAY_NOON + 240_000);
    expect(remainingSec(log[0]?.barTs ?? 0, log[0]?.firedAt ?? 0)).toBe(60);
    expect(log[0]?.payload?.["remainingSec"]).toBe(60);
    expect(log[0]?.payload?.["effectiveLeadTimeSec"]).toBe(60);
    expect(log[0]?.payload?.["requestedLeadTimeSec"]).toBe(60);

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

  it("TC-04d (earliest): 1 Pre luc con ~87s (+-1), 1 Confirm <= 2s sau dong nen", async () => {
    // Cung fixture TC-04a, chi khac preMode — giu lai hanh vi cu.
    const fixture = secondCandles(MONDAY_NOON, priceSeries(480, [[210, 3680]]));
    const h = new ReplayHarness({ fixture, rules: [makeRule({ preMode: "earliest" })] });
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
    // earliest: Pre ngay khi on dinh du 3s: 12:03:30 -> 12:03:33, con 87s.
    expect(log[0]?.firedAt).toBe(MONDAY_NOON + 213_000);
    expect(remainingSec(log[0]?.barTs ?? 0, log[0]?.firedAt ?? 0)).toBe(87);
    expect(log[0]?.payload?.["remainingSec"]).toBe(87);
    expect(log[0]?.payload?.["effectiveLeadTimeSec"]).toBe(60);

    const conf = h.confirm[0];
    expect(conf).toBeDefined();
    if (conf) {
      expect(conf.barTs).toBe(MONDAY_NOON);
      expect(log[1]?.firedAt).toBe(MONDAY_NOON + 300_000);
    }
    expect(activeAtPre).toBe(1);
    expect(h.engine.activeAlerts()).toHaveLength(0);
    expect(h.engine.stateOf("r-m5")).toBe(AlertState.COOLDOWN);
    await h.teardown();
  });
});

describe("TC-04b — dieu kien thoa luc nen M5 con 40s (window)", () => {
  it("1 Pre luc con 37s (+-1), thong bao ghi 'còn 37 giây'; 1 Confirm", async () => {
    const fixture = secondCandles(MONDAY_NOON, priceSeries(480, [[260, 3680]]));
    const rule = makeRule();
    const h = new ReplayHarness({ fixture, rules: [rule] });
    await h.setup();

    expect(h.pre).toHaveLength(1);
    expect(h.confirm).toHaveLength(1);
    expect(h.cancel).toHaveLength(0);
    const pre = h.pre[0]!;
    expect(pre.barTs).toBe(MONDAY_NOON);
    const log = h.engine.getLog();
    // On dinh 12:04:23 (con 37s, trong cua so 60s) -> Pre ngay.
    expect(log[0]?.firedAt).toBe(MONDAY_NOON + 263_000);
    expect(remainingSec(log[0]?.barTs ?? 0, log[0]?.firedAt ?? 0)).toBe(37);
    expect(log[0]?.payload?.["remainingSec"]).toBe(37);
    expect(log[1]?.firedAt).toBe(MONDAY_NOON + 300_000);
    // Thong bao (condition branch) ghi so giay con lai, khong MUA/BAN.
    const dispatcher = new NotificationDispatcher({ senders: {} });
    const text = dispatcher.formatText(log[0]!, rule);
    expect(text).toContain("còn 37 giây");
    expect(text).not.toMatch(/MUA|BÁN|BUY|SELL/);
    await h.teardown();
  });
});

describe("TC-04c — dieu kien thoa luc nen M5 con 8s (window, late-CONFIRM)", () => {
  it("khong Pre; 1 Confirm khi nen dong (ARMED + thoa + on dinh luc dong)", async () => {
    const fixture = secondCandles(MONDAY_NOON, priceSeries(480, [[292, 3680]]));
    const h = new ReplayHarness({ fixture, rules: [makeRule()] });
    await h.setup();

    // Thoai 12:04:52 (con 8s), on dinh 12:04:55 (con 5s < minReaction 10s)
    // -> khong Pre; dong nen 12:05:00 thoa + on dinh -> Confirm.
    expect(h.pre).toHaveLength(0);
    expect(h.confirm).toHaveLength(1);
    expect(h.cancel).toHaveLength(0);
    const log = h.engine.getLog();
    expect(log.map((e) => e.stage)).toEqual(["CONFIRM"]);
    expect(log[0]?.firedAt).toBe(MONDAY_NOON + 300_000);
    expect(log[0]?.barTs).toBe(MONDAY_NOON);
    expect(h.engine.stateOf("r-m5")).toBe(AlertState.COOLDOWN);
    await h.teardown();
  });
});

describe("TC-33-analogue (D-53) — dieu kien dao dong trong cua so 60s", () => {
  it("toi da 1 Pre/nen, khong Cancel giua nen; Confirm khi thoa luc dong", async () => {
    // Thoai 12:03:30 -> Pre 12:04:00; mat 12:04:10-19; thoa lai 12:04:20-29;
    // mat 12:04:30-34; thoa lai 12:04:35 den dong.
    const fixture = secondCandles(
      MONDAY_NOON,
      priceSeries(480, [
        [210, 3680],
        [250, 3660],
        [260, 3680],
        [290, 3660],
        [295, 3680],
      ]),
    );
    const h = new ReplayHarness({ fixture, rules: [makeRule()] });
    await h.setup();

    expect(h.pre).toHaveLength(1);
    expect(h.cancel).toHaveLength(0);
    expect(h.confirm).toHaveLength(1);
    const log = h.engine.getLog();
    expect(log.map((e) => e.stage)).toEqual(["PRE", "CONFIRM"]);
    expect(log[0]?.firedAt).toBe(MONDAY_NOON + 240_000);
    expect(log[1]?.firedAt).toBe(MONDAY_NOON + 300_000);
    expect(h.engine.stateOf("r-m5")).toBe(AlertState.COOLDOWN);
    await h.teardown();
  });
});

describe("TC-05 — thoa roi mat truoc khi dong nen", () => {
  it("1 Pre + 1 Cancel (log 'Đã hủy'), khong co Confirm", async () => {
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
  it("Pre ban khi con 30s (window, eff = min(60, 30)) va note 'Khung M1 chỉ báo trước tối đa 30 giây'", async () => {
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
      // V11-4a (window, thay doi co chu y): on dinh 12:03:18 (con 42s,
      // ngoai cua so 30s) -> Pre 12:03:30, con 30s.
      expect(remainingSec(pre.barTs, MONDAY_NOON + 210_000, 60)).toBe(30);
      expect(pre.note).toContain("Khung M1 chỉ báo trước tối đa 30 giây");
    }
    const log = h.engine.getLog();
    expect(log[0]?.payload?.["effectiveLeadTimeSec"]).toBe(30);
    expect(log[0]?.payload?.["requestedLeadTimeSec"]).toBe(60);
    expect(log[0]?.payload?.["remainingSec"]).toBe(30);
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
    // tu giay 214 (12:03:34); on dinh 12:03:37 (con 83s, ngoai cua so)
    // -> Pre luc 12:04:00 (con 60s).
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
    expect(remainingSec(log[0]?.barTs ?? 0, log[0]?.firedAt ?? 0)).toBe(60);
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
