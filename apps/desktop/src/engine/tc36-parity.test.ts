/**
 * TC-36 parity — V11-5 §7 (buoc 8, CONG CHAN GD5, Critical).
 *
 * Replay 1 ngay x60 qua DecisionService THAT (tick + dong nen) vs
 * DecisionBacktestRunner THAT tren CUNG fixture + CUNG config v1.2.0.
 * decision_events o MOI nen dong phai khop (cung decision, score diff
 * <= 1e-9) — tru nen thoa (B) "lech §3.5 da biet" (§7.1 moi, xem
 * XU LY ben duoi). Bat ky mismatch nao ngoai (A)/(B) = FAIL,
 * Critical — KHONG noi long 1e-9, KHONG bo nen lech.
 *
 * Fixture: 45 ngay, entry M5 (KHONG phai 1 ngay / M15 — PR3 + R7 da
 * xac nhan: fixture 1 ngay VACUOUSLY DUNG (ca 2 phia deu
 * INSUFFICIENT_DATA — warm-up 600 H4 = 100 ngay M1); M15 tren fixture
 * 45 ngay cung 0 CONFIRM (chi co 270 nen H4). M5 co 3 CONFIRM that
 * (sau warm-up H1 600 nen = 25 ngay) nen la bang chung khong-vacuous
 * duy nhat tren fixture hien co. KHONG noi long warm-up de "cho pass".
 *
 * KET QUA (2026-12-05): TC-36 FAIL lan dau — 4 mismatch / 13.124 nen
 * dong (chi tiet day du o ADR-0053 muc PR5). Ca 4 deu cung mau: replay
 * CANCEL/NO_TRADE (ly do RR_FAILED) vs backtest CLOSE/WAIT (ly do
 * BELOW_THRESHOLD), score diff = 0 khap noi (maxBuyScoreDiff =
 * maxSellScoreDiff = 0). Co che goc (da xac minh bang diagnostic):
 * candidate hinh thanh o tick trong nen (vd. gia L day sell >= 75) ->
 * hysteresis giu candidate o luc dong (sell 70,59 >= nguong giu 70,
 * diff >= 10) -> gate qua o phia replay -> lap plan -> R:R < 1,5 ->
 * cancelPre ghi CANCEL/NO_TRADE; phia backtest khong co candidate ->
 * gate dung nguong vao 75 -> rot -> CLOSE/WAIT. Day la gioi han §3.5
 * da neu ro (backtest khong mo phong PRE/candidate trong nen) bieu
 * hien thanh lech decision — KHONG phai bug determinism/warm-up/HTF
 * (diem khop bit-identical tren toan bo 13.124 nen).
 *
 * XU LY (Founder quyet 05/12 — chon (a): sua §7.1, chap nhan 4 lech
 * da dinh luong; han 6/12 giu nguyen): §7.1 viet lai thanh quy tac
 * nghiem thu chat (A)/(B) — nen KHOP khi thoa (A) khop hoan toan (cung
 * decision + |score diff| <= 1e-9) HOAC (B) lech §3.5 da biet (diem
 * khop trong 1e-9 + diem dong max(buy,sell) thuoc [70,75) + replay
 * thuoc {NO_TRADE, CANCEL} va backtest thuoc {WAIT, CLOSE} — ca 2
 * deu khong giao dich). 4 nen lech tren thoa ca 3 dieu kien (B) nen
 * vao `knownDeviations` (dem + liet ke, khong fail); verdict PASS
 * khi `mismatches` rong. 1e-9 KHONG noi, khong bo nen, khong
 * skip/filter. Test nay assert dung 4 known deviations do (ts +
 * quyet dinh 2 phia + diff 0).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Candle, ContractSpec } from "@goldpulse/core";
import {
  compareParity,
  createDefaultDecisionConfig,
  executeDecisionBacktest,
  executeReplay,
} from "@goldpulse/backtest";
import {
  RealDecisionEvaluator,
  RealReplayEvaluator,
  createRealScoreFn,
} from "./decision-backtest-adapter.js";

/** Doc fixture CSV 45 ngay (65.623 nen M1) — chi dung trong test Node. */
function loadFixture(): Candle[] {
  const raw = readFileSync(
    new URL("../../../../fixtures/xauusd_m1_45d.csv", import.meta.url),
    "utf-8",
  );
  const lines = raw.split(/\r?\n/).filter((l) => l.trim() !== "" && !l.startsWith("ts,"));
  return lines.map((line) => {
    const [ts, o, h, l, c, v] = line.split(",").map(Number) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    return { ts, o, h, l, c, v, closed: true };
  });
}

const XAU_SPEC: ContractSpec = {
  symbol: "XAUUSD",
  brokerSymbol: "XAUUSD",
  tickSize: 0.01,
  tickValue: 1,
  contractSize: 100,
  volumeMin: 0.01,
  volumeMax: 10,
  volumeStep: 0.01,
  quoteCurrency: "USD",
  accountCurrency: "USD",
  source: "preset",
  verifiedByUser: false,
  fetchedAt: 0,
};

describe("TC-36 parity (GD5 blocking gate)", () => {
  it("entry M5 tren fixture 45 ngay: replay vs backtest khop o moi nen dong (khong vacuous)", () => {
    const m1 = loadFixture();
    const from = m1[0]?.ts as number;
    const to = (m1[m1.length - 1]?.ts as number) + 60_000;
    // CUNG 1 config object + CUNG 1 scoreFn cho ca 2 phia (§7.3).
    const config = createDefaultDecisionConfig("cfg-tc36", "Test v1.2.0", from);
    const scoreFn = createRealScoreFn();

    // Phia backtest: DecisionBacktestRunner that (PR3) — 1 danh gia / nen dong.
    // 1 evaluator / 1 lan chay (state machine theo symbol|TF — tai su
    // dung qua 2 lan chay se lech trang thai).
    const backtestEvaluator = new RealDecisionEvaluator(config);
    const backtest = executeDecisionBacktest({
      symbol: "XAUUSD",
      entryTimeframe: 5,
      from,
      to,
      candlesM1: m1,
      config,
      scoreFn,
      evaluator: (input) => backtestEvaluator.evaluate(input),
      spec: XAU_SPEC,
    });

    // Phia replay: DecisionService that qua tick + dong nen — 1 instance
    // rieng (state machine theo symbol|TF, khong dung chung voi backtest).
    const replay = executeReplay({
      symbol: "XAUUSD",
      entryTimeframe: 5,
      from,
      to,
      candlesM1: m1,
      config,
      scoreFn,
      evaluator: new RealReplayEvaluator(config),
      spec: XAU_SPEC,
    });

    // Cung so nen dong duoc so o ca 2 phia.
    expect(replay.closeTimestamps).toEqual(backtest.decisionEvents.map((e) => e.ts));
    expect(replay.closeRecords).toHaveLength(backtest.decisionEvents.length);

    const comparison = compareParity(replay.closeRecords, backtest.decisionEvents);
    // In mismatch ra log khi fail de R4/R7 chan doan (vitest cung in
    // diff cua expect ben duoi).
    if (comparison.verdict !== "PASS") {
      console.warn(
        "[TC-36] FAIL — mismatches (toi da 10):",
        JSON.stringify(comparison.mismatches.slice(0, 10), null, 2),
      );
      console.warn("[TC-36] stats:", JSON.stringify(comparison.stats, null, 2));
    }
    // In RIENG danh sach "lech §3.5 da biet" khi pass (§7.3) — dem +
    // tung nen (ts, quyet dinh 2 phia, diem), khong gop vao mismatches,
    // khong giau.
    console.warn(
      "[TC-36] lech §3.5 da biet (knownDeviations):",
      JSON.stringify(comparison.knownDeviations, null, 2),
    );
    expect(comparison.mismatches).toEqual([]);
    expect(comparison.verdict).toBe("PASS");
    expect(comparison.pass).toBe(true);

    // 4 lech §3.5 da biet — dung ts + quyet dinh 2 phia + diff 0 (§7.1).
    expect(comparison.knownDeviations).toHaveLength(4);
    expect(comparison.knownDeviations.map((d) => d.closeTs)).toEqual([
      1795121400000, 1795123800000, 1795124100000, 1795757700000,
    ]);
    for (const d of comparison.knownDeviations) {
      expect(d.kind).toBe("known-deviation");
      expect(["NO_TRADE", "CANCEL"]).toContain(d.replayDecision);
      expect(["WAIT", "CLOSE"]).toContain(d.backtestDecision);
      expect(d.buyScoreDiff).toBe(0);
      expect(d.sellScoreDiff).toBe(0);
    }

    // KHONG VACUOUS: co quyet dinh that + CONFIRM that o ca 2 phia
    // (khong phai ca 2 deu INSUFFICIENT_DATA).
    expect(comparison.stats.compared).toBeGreaterThan(13000);
    expect(comparison.stats.nonInsufficientReplay).toBeGreaterThan(0);
    expect(comparison.stats.nonInsufficientBacktest).toBeGreaterThan(0);
    expect(comparison.stats.confirmedReplay).toBeGreaterThan(0);
    expect(comparison.stats.confirmedBacktest).toBeGreaterThan(0);
    expect(comparison.stats.confirmedReplay).toBe(comparison.stats.confirmedBacktest);
    expect(comparison.stats.maxBuyScoreDiff).toBeLessThanOrEqual(1e-9);
    expect(comparison.stats.maxSellScoreDiff).toBeLessThanOrEqual(1e-9);

    // L-01 QC PR3: pin so trade M5 (3 trade, pnlMoney -37,48/+106,70/-42,80).
    expect(backtest.trades).toHaveLength(3);
    expect(backtest.confirmedCount).toBe(3);
    const pnlMoney = backtest.trades.map((t) => t.pnlMoney as number);
    expect(pnlMoney[0]).toBeCloseTo(-37.48, 2);
    expect(pnlMoney[1]).toBeCloseTo(106.7, 2);
    expect(pnlMoney[2]).toBeCloseTo(-42.8, 2);
    // Replay co cung so CONFIRM (pha tick khong sinh them CONFIRM o nen dong).
    expect(replay.confirmedCount).toBe(3);

    // G5 exit gate: K1 3 segments tren fixture 45 ngay — ca 3 lenh deu
    // thoat sau doan train (train 0, validation 2, OOS 1, excluded 0).
    // Do train 0 lenh: winRateDiffPp = 0 (OOS 0% - train 0%; lenh OOS
    // duy nhat la lenh thua -42,80) va netReturnDiffPp = null (train
    // khong co PnL de so). Gia tri do that tren fixture nay (2026-12-05).
    expect(backtest.segments.train.totalTrades).toBe(0);
    expect(backtest.segments.validation.totalTrades).toBe(2);
    expect(backtest.segments.oos.totalTrades).toBe(1);
    expect(backtest.segments.excludedTrades).toBe(0);
    expect(
      backtest.segments.train.totalTrades +
        backtest.segments.validation.totalTrades +
        backtest.segments.oos.totalTrades +
        backtest.segments.excludedTrades,
    ).toBe(backtest.trades.length);
    expect(backtest.splitRatios).toEqual({ train: 0.6, validation: 0.2, oos: 0.2 });
    expect(backtest.segments.oosVsInSample.winRateDiffPp).toBe(0);
    expect(backtest.segments.oosVsInSample.netReturnDiffPp).toBeNull();
  }, 180_000);

  it("entry M15 tren fixture 45 ngay: 2 phia dong nhat (ca 2 INSUFFICIENT_DATA — chi kiem nhat quan, KHONG phai bang chung TC-36)", () => {
    const m1 = loadFixture();
    const from = m1[0]?.ts as number;
    const to = (m1[m1.length - 1]?.ts as number) + 60_000;
    const config = createDefaultDecisionConfig("cfg-tc36-m15", "Test v1.2.0", from);
    const scoreFn = createRealScoreFn();
    const backtestEvaluator = new RealDecisionEvaluator(config);
    const backtest = executeDecisionBacktest({
      symbol: "XAUUSD",
      entryTimeframe: 15,
      from,
      to,
      candlesM1: m1,
      config,
      scoreFn,
      evaluator: (input) => backtestEvaluator.evaluate(input),
      spec: XAU_SPEC,
    });
    const replay = executeReplay({
      symbol: "XAUUSD",
      entryTimeframe: 15,
      from,
      to,
      candlesM1: m1,
      config,
      scoreFn,
      evaluator: new RealReplayEvaluator(config),
      spec: XAU_SPEC,
    });
    const comparison = compareParity(replay.closeRecords, backtest.decisionEvents);
    expect(comparison.mismatches).toEqual([]);
    expect(comparison.verdict).toBe("PASS");
    expect(comparison.pass).toBe(true);
    expect(comparison.knownDeviations).toEqual([]);
    // Vacuous co chu y: M15 can 600 H4 = 100 ngay M1, fixture chi co
    // 270 H4 — ca 2 phia deu INSUFFICIENT_DATA, 0 CONFIRM (PR3 + R7).
    expect(comparison.stats.nonInsufficientReplay).toBe(0);
    expect(comparison.stats.nonInsufficientBacktest).toBe(0);
    expect(comparison.stats.confirmedReplay).toBe(0);
    expect(backtest.confirmedCount).toBe(0);
  }, 180_000);
});
