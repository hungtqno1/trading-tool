import { describe, expect, it } from "vitest";
import { calculateScores, type ScoreOutput } from "./score-calculator.js";
import { createDefaultStrategyConfig, weightsOf } from "./strategy-config.js";
import { DecisionService, type DecisionRunInput } from "./decision-service.js";

const T0 = Date.UTC(2026, 11, 4, 10, 0, 0);
const CONFIG = createDefaultStrategyConfig("cfg-test", "Test v1.2.0", T0);
const TF = 1; // M1 — de tinh thoi gian trong test.
const CLOSE_TS = T0 + 60_000;

function scores(overrides: Partial<ScoreOutput> = {}): ScoreOutput {
  return {
    buyScore: 80,
    sellScore: 60,
    breakdownBuy: { trend: 80, momentum: 75, volume: 0, structure: 70, volatility: 100, mtf: 100 },
    breakdownSell: { trend: 20, momentum: 25, volume: 0, structure: 30, volatility: 100, mtf: 0 },
    applicableGroups: ["trend", "momentum", "structure", "volatility", "mtf"],
    insufficientData: false,
    insufficientReason: null,
    structureBuy: { s1: true, s2: true, s3: true },
    structureSell: { s1: false, s2: false, s3: false },
    spreadFactor: 1,
    ...overrides,
  };
}

function baseInput(overrides: Partial<DecisionRunInput> = {}): DecisionRunInput {
  return {
    symbol: "XAUUSD",
    timeframeMinutes: TF,
    nowMs: T0,
    candleCloseTs: CLOSE_TS,
    timeToCloseMs: 60_000,
    isCandleClose: false,
    closedCandle: null,
    closeGapFilled: false,
    price: 3650,
    scores: scores(),
    entryRegime: "UPTREND",
    setupRegime: "UPTREND",
    trendRegime: "UPTREND",
    regimeConfidence: 80,
    mtfConflict: false,
    marketOpen: true,
    providerDown: false,
    timeSyncOk: true,
    dataStale: false,
    gapUnpatched: false,
    risk: null,
    riskEnforce: true,
    spread: 0.3,
    atr14: 10,
    invalidation: 3640,
    nearestTarget: 3680,
    spec: null,
    equity: 10_000,
    riskPct: 0.005,
    config: CONFIG,
    ...overrides,
  };
}

/** Chay service moi giay tu t=0 toi t=endSec (khong dong nen). */
function runTicks(
  service: DecisionService,
  endSec: number,
  scoreAt: (sec: number) => ScoreOutput,
  overrides: Partial<DecisionRunInput> = {},
) {
  const outputs = [];
  for (let sec = 0; sec <= endSec; sec += 1) {
    outputs.push(
      service.run(
        baseInput({
          nowMs: T0 + sec * 1000,
          timeToCloseMs: 60_000 - sec * 1000,
          scores: scoreAt(sec),
          ...overrides,
        }),
      ),
    );
  }
  return outputs;
}

describe("DecisionService — TC-33 day du (PRE + giu + CANCEL)", () => {
  it("diem dao dong 74-77 trong 20s: toi da 1 PRE, khong CANCEL khi tren 70; rot 65 -> CANCEL SCORE_DROP", () => {
    const service = new DecisionService(CONFIG);
    const scoreAt = (sec: number): ScoreOutput => {
      if (sec < 3) return scores({ buyScore: 76, sellScore: 60 });
      if (sec < 20) return scores({ buyScore: 74 + (sec % 4), sellScore: 60 });
      return scores({ buyScore: 65, sellScore: 60 });
    };
    const outputs = runTicks(service, 25, scoreAt);
    const pres = outputs.flatMap((o) => o.emitted.filter((e) => e.kind === "PRE"));
    const cancels = outputs.flatMap((o) => o.emitted.filter((e) => e.kind === "CANCEL"));
    expect(pres).toHaveLength(1);
    expect(pres[0]?.side).toBe("BUY");
    expect(pres[0]?.plan).not.toBeNull();
    // PRE xay ra o giay thu 3 (on dinh 3s) — trong cua so [10s, 60s].
    expect(outputs[3]?.machineState).toBe("PRE");
    expect(outputs[19]?.machineState).toBe("PRE");
    expect(cancels).toHaveLength(1);
    expect(cancels[0]?.code).toBe("SCORE_DROP");
    expect(outputs[20]?.machineState).toBe("CANCELLED");
    expect(outputs[20]?.result.code).toBe("SCORE_DROP");
    // Sau CANCEL, may ve NO_CANDIDATE (khong con candidate).
    expect(outputs[21]?.machineState).toBe("NO_CANDIDATE");
  });

  it("toi da 1 PRE / nen / phia du diem on dinh 60 giay", () => {
    const service = new DecisionService(CONFIG);
    const outputs = runTicks(service, 59, () => scores());
    const pres = outputs.flatMap((o) => o.emitted.filter((e) => e.kind === "PRE"));
    expect(pres).toHaveLength(1);
  });
});

describe("DecisionService — CONFIRM / late CONFIRM / TC-19", () => {
  it("PRE roi dong nen van dat -> CONFIRM, plan o gia dong, expiry = dong nen tiep theo", () => {
    const service = new DecisionService(CONFIG);
    runTicks(service, 10, () => scores());
    expect(service.machineState("XAUUSD", TF)).toBe("PRE");
    const close = service.run(
      baseInput({
        nowMs: CLOSE_TS,
        timeToCloseMs: 0,
        isCandleClose: true,
        price: 3652,
      }),
    );
    expect(close.machineState).toBe("CONFIRMED");
    expect(close.emitted).toHaveLength(1);
    expect(close.emitted[0]?.kind).toBe("CONFIRM");
    expect(close.emitted[0]?.plan?.entry).toBe(3652);
    expect(close.plan?.expiryTs).toBe(CLOSE_TS + 60_000);
    expect(close.records).toHaveLength(1);
    expect(close.records[0]?.reasons[0]).toBe("CONFIRM");
    expect(close.records[0]?.decision).toBe("BUY");
    // Plan CONFIRM con hieu luc toi expiry.
    expect(service.confirmedPlan("XAUUSD", TF, CLOSE_TS + 30_000)?.entry).toBe(3652);
    expect(service.confirmedPlan("XAUUSD", TF, CLOSE_TS + 61_000)).toBeNull();
  });

  it("late CONFIRM (TC-04c): candidate hinh thanh khi con 5s (khong kip PRE) van CONFIRM o dong nen", () => {
    const service = new DecisionService(CONFIG);
    // 50 giay dau khong co candidate (diem thap), 10 giay cuoi dat chuan.
    const scoreAt = (sec: number): ScoreOutput =>
      sec < 50 ? scores({ buyScore: 50, sellScore: 60 }) : scores();
    const outputs = runTicks(service, 59, scoreAt);
    const pres = outputs.flatMap((o) => o.emitted.filter((e) => e.kind === "PRE"));
    expect(pres).toHaveLength(0);
    const close = service.run(
      baseInput({ nowMs: CLOSE_TS, timeToCloseMs: 0, isCandleClose: true, price: 3652 }),
    );
    expect(close.machineState).toBe("CONFIRMED");
    expect(close.emitted[0]?.kind).toBe("CONFIRM");
  });

  it("TC-19: candidate + PRE, dong nen R:R < 1,5 -> CANCEL RR_FAILED", () => {
    const service = new DecisionService(CONFIG);
    runTicks(service, 10, () => scores(), { nearestTarget: 3670 });
    expect(service.machineState("XAUUSD", TF)).toBe("PRE");
    const close = service.run(
      baseInput({
        nowMs: CLOSE_TS,
        timeToCloseMs: 0,
        isCandleClose: true,
        price: 3650,
        nearestTarget: 3670,
      }),
    );
    expect(close.machineState).toBe("CANCELLED");
    expect(close.emitted[0]?.kind).toBe("CANCEL");
    expect(close.emitted[0]?.code).toBe("RR_FAILED");
    expect(close.result.decision).toBe("NO_TRADE");
  });

  it("TC-19 (chua PRE): dong nen R:R < 1,5 -> NO_TRADE, khong co CANCEL event", () => {
    const service = new DecisionService(CONFIG);
    // Candidate muon (khong kip PRE) + R:R thap o dong nen.
    const scoreAt = (sec: number): ScoreOutput =>
      sec < 55 ? scores({ buyScore: 50, sellScore: 60 }) : scores();
    runTicks(service, 59, scoreAt, { nearestTarget: 3670 });
    expect(service.machineState("XAUUSD", TF)).toBe("CANDIDATE");
    const close = service.run(
      baseInput({
        nowMs: CLOSE_TS,
        timeToCloseMs: 0,
        isCandleClose: true,
        price: 3650,
        nearestTarget: 3670,
      }),
    );
    expect(close.machineState).toBe("NO_CANDIDATE");
    expect(close.emitted).toHaveLength(0);
    expect(close.result.decision).toBe("NO_TRADE");
    expect(close.result.code).toBe("RR_FAILED");
    expect(close.records[0]?.reasons).toContain("RR_FAILED");
  });

  it("PRE hien R:R that ke ca < 1,5 (D-62) — khong chan o PRE", () => {
    const service = new DecisionService(CONFIG);
    const outputs = runTicks(service, 5, () => scores(), { nearestTarget: 3670 });
    const pre = outputs.flatMap((o) => o.emitted.filter((e) => e.kind === "PRE"));
    expect(pre).toHaveLength(1);
    expect(pre[0]?.plan?.rr).toBeLessThan(1.5);
    expect(pre[0]?.plan?.rr).toBeCloseTo(19.7 / 15.3, 10);
  });
});

describe("DecisionService — gap-filled, doi phia, INSUFFICIENT_DATA", () => {
  it("nen dong gap-filled: khong CONFIRM; PRE -> CANCEL GATE_DATA", () => {
    const service = new DecisionService(CONFIG);
    runTicks(service, 10, () => scores());
    expect(service.machineState("XAUUSD", TF)).toBe("PRE");
    const close = service.run(
      baseInput({
        nowMs: CLOSE_TS,
        timeToCloseMs: 0,
        isCandleClose: true,
        closeGapFilled: true,
        price: 3650,
      }),
    );
    expect(close.machineState).toBe("CANCELLED");
    expect(close.emitted[0]?.kind).toBe("CANCEL");
    expect(close.emitted[0]?.code).toBe("GATE_DATA");
    expect(close.records[0]?.decision).toBe("NO_TRADE");
  });

  it("nen dong gap-filled khong PRE -> im lang (khong CANCEL), chi ghi CLOSE", () => {
    const service = new DecisionService(CONFIG);
    const scoreAt = (sec: number): ScoreOutput =>
      sec < 55 ? scores({ buyScore: 50, sellScore: 60 }) : scores();
    runTicks(service, 59, scoreAt);
    const close = service.run(
      baseInput({
        nowMs: CLOSE_TS,
        timeToCloseMs: 0,
        isCandleClose: true,
        closeGapFilled: true,
        price: 3650,
      }),
    );
    expect(close.emitted).toHaveLength(0);
    expect(close.records).toHaveLength(1);
    expect(close.records[0]?.reasons[0]).toBe("CLOSE");
  });

  it("doi phia giua chung: PRE BUY cu bi CANCEL khi SELL dat chuan", () => {
    const service = new DecisionService(CONFIG);
    runTicks(service, 10, () => scores());
    expect(service.machineState("XAUUSD", TF)).toBe("PRE");
    const out = service.run(
      baseInput({
        nowMs: T0 + 11_000,
        timeToCloseMs: 49_000,
        scores: scores({
          buyScore: 40,
          sellScore: 85,
          structureSell: { s1: true, s2: true, s3: true },
          structureBuy: { s1: false, s2: false, s3: false },
        }),
        entryRegime: "DOWNTREND",
        setupRegime: "DOWNTREND",
        trendRegime: "DOWNTREND",
      }),
    );
    const cancels = out.emitted.filter((e) => e.kind === "CANCEL");
    expect(cancels).toHaveLength(1);
    expect(cancels[0]?.side).toBe("BUY");
    expect(out.machineState).toBe("CANDIDATE");
  });

  it("INSUFFICIENT_DATA: khong candidate, diem null, khong PRE", () => {
    const service = new DecisionService(CONFIG);
    const out = service.run(
      baseInput({
        scores: scores({ insufficientData: true, insufficientReason: "warmup" }),
      }),
    );
    expect(out.result.decision).toBe("INSUFFICIENT_DATA");
    expect(out.result.buyScore).toBeNull();
    expect(out.machineState).toBe("NO_CANDIDATE");
    expect(out.emitted).toHaveLength(0);
  });

  it("nen moi khong qua dong nen: candidate cu roi im lang", () => {
    const service = new DecisionService(CONFIG);
    runTicks(service, 10, () => scores());
    expect(service.machineState("XAUUSD", TF)).toBe("PRE");
    const out = service.run(
      baseInput({
        nowMs: T0 + 61_000,
        candleCloseTs: CLOSE_TS + 60_000,
        timeToCloseMs: 59_000,
        scores: scores(),
      }),
    );
    expect(out.machineState).toBe("CANDIDATE");
    expect(out.emitted).toHaveLength(0);
    expect(out.records).toHaveLength(0);
  });
});

describe("DecisionService — TC-36 writer (records) + TC-35 precursor", () => {
  it("TC-36 writer: PRE + CONFIRM ghi du record; replay 2 lan -> records bit-identical", () => {
    const runScenario = (): string => {
      const service = new DecisionService(CONFIG);
      const all: unknown[] = [];
      for (let sec = 0; sec <= 10; sec += 1) {
        const out = service.run(
          baseInput({ nowMs: T0 + sec * 1000, timeToCloseMs: 60_000 - sec * 1000 }),
        );
        all.push(...out.records);
      }
      const close = service.run(
        baseInput({ nowMs: CLOSE_TS, timeToCloseMs: 0, isCandleClose: true, price: 3652 }),
      );
      all.push(...close.records);
      return JSON.stringify(all);
    };
    const first = runScenario();
    const second = runScenario();
    expect(first).toBe(second);
    const records = JSON.parse(first) as Array<{ reasons: string[]; decision: string }>;
    expect(records.map((r) => r.reasons[0])).toEqual(["PRE", "CONFIRM"]);
    expect(records.map((r) => r.decision)).toEqual(["BUY", "BUY"]);
  });

  it("TC-36 writer: nen dong khong co candidate van ghi 1 CLOSE record", () => {
    const service = new DecisionService(CONFIG);
    const close = service.run(
      baseInput({
        nowMs: CLOSE_TS,
        timeToCloseMs: 0,
        isCandleClose: true,
        price: 3650,
        scores: scores({ buyScore: 50, sellScore: 55 }),
      }),
    );
    expect(close.records).toHaveLength(1);
    expect(close.records[0]?.reasons[0]).toBe("CLOSE");
    expect(close.records[0]?.decision).toBe("WAIT");
  });

  it("TC-35 precursor: 1 lan chay quyet dinh (score + gate + service) < 100ms — chi la precursor, full TC-35 o GD6", () => {
    const candles = Array.from({ length: 15 }, (_, i) => ({
      ts: T0 - (15 - i) * 60_000,
      o: 3640 + i,
      h: 3642 + i,
      l: 3638 + i,
      c: 3641 + i,
      volume: null,
    }));
    const scoreInput = {
      symbol: "XAUUSD",
      close: 3650,
      low: 3645,
      closedCandles: candles,
      warmupReady: true,
      ema50: 3600,
      ema200: 3500,
      ema21: 3640,
      ema55: 3620,
      supertrendDirection: "up" as const,
      adx14: 30,
      diPlus: 25,
      diMinus: 15,
      rsi14: 60,
      ma9Rsi: 55,
      macdHist: 1,
      macdHistPrev: 0.5,
      stochK: 60,
      stochD: 50,
      atr14: 10,
      atrPercentile: 50,
      spread: 0.3,
      rvol: null,
      obvAboveEma20: null,
      mfi14: null,
      volumeKind: "none" as const,
      volumeZeroShare: 1,
      zonesBuy: [],
      zonesSell: [],
      pivot: null,
      setupRegime: "UPTREND" as const,
      trendRegime: "UPTREND" as const,
      entryTfMinutes: 15,
      weights: weightsOf(CONFIG),
    };
    const service = new DecisionService(CONFIG);
    const times: number[] = [];
    for (let i = 0; i < 100; i += 1) {
      const start = performance.now();
      const calc = calculateScores(scoreInput);
      service.run(
        baseInput({ nowMs: T0 + i * 1000, timeToCloseMs: 60_000 - i * 1000, scores: calc }),
      );
      times.push(performance.now() - start);
    }
    const max = Math.max(...times);
    const mean = times.reduce((a, b) => a + b, 0) / times.length;
    expect(max).toBeLessThan(100);
    expect(mean).toBeLessThan(10);
  });
});

describe("DecisionService — TPO overlay (D-TPO-01..06)", () => {
  /** CONFIRM 1 ke hoach BUY o CLOSE_TS: entry 3652, sl 3635, tp1 3680, tp2 3708, tp3 3736. */
  function confirmBuyPlan(service: DecisionService) {
    runTicks(service, 10, () => scores());
    const close = service.run(
      baseInput({
        nowMs: CLOSE_TS,
        timeToCloseMs: 0,
        isCandleClose: true,
        price: 3652,
        closedCandle: { ts: T0, high: 3660, low: 3640 },
      }),
    );
    expect(close.machineState).toBe("CONFIRMED");
    expect(close.emitted[0]?.kind).toBe("CONFIRM");
    const plan = close.emitted[0]?.plan;
    expect(plan?.entry).toBe(3652);
    expect(plan?.tp1).toBe(3680);
    expect(plan?.tp2).toBe(3708);
    expect(plan?.tp3).toBe(3736);
    expect(plan?.sl).toBe(3635);
    return { close, plan: plan! };
  }

  /** Dong nen tiep theo (mo o closeTs, dong o closeTs + 60s) voi diem thap (gate khong dat). */
  function nextClose(
    service: DecisionService,
    closeTs: number,
    closedCandle: { ts: number; high: number; low: number },
    price: number,
  ) {
    return service.run(
      baseInput({
        nowMs: closeTs + 60_000,
        candleCloseTs: closeTs + 60_000,
        timeToCloseMs: 0,
        isCandleClose: true,
        price,
        closedCandle,
        scores: scores({ buyScore: 50, sellScore: 60 }),
      }),
    );
  }

  it("TPO-01/04: CONFIRM dat overlay (confirmTs + hits rong); tick khong co hitEvents", () => {
    const service = new DecisionService(CONFIG);
    const tickOutputs = runTicks(service, 10, () => scores());
    expect(tickOutputs.every((o) => o.hitEvents.length === 0)).toBe(true);
    const { plan } = confirmBuyPlan(service);
    const overlay = service.overlayState("XAUUSD", TF);
    expect(overlay).toEqual({ plan, confirmTs: CLOSE_TS, hits: [], hasTp3: true });
    // Overlay ton tai ngay sau khi CONFIRM; hitEvents cua nen CONFIRM rong
    // (chua co overlay truoc do de cham).
    expect(service.overlayState("XAUUSD", TF)?.hits).toEqual([]);
  });

  it("TPO-02/04: nen dong cham TP1 -> TP2 -> TP3, moi muc 1 hit; TP3 cham thi overlay ket thuc", () => {
    const service = new DecisionService(CONFIG);
    const { plan } = confirmBuyPlan(service);
    const planId = plan.id;

    const close1 = nextClose(service, CLOSE_TS, { ts: CLOSE_TS, high: 3685, low: 3660 }, 3685);
    expect(close1.hitEvents).toHaveLength(1);
    expect(close1.hitEvents[0]).toEqual({
      id: `${planId}|TP1`,
      planId,
      decisionId: plan.decisionId,
      symbol: "XAUUSD",
      timeframe: "M1",
      level: "TP1",
      hitCandleTs: CLOSE_TS,
      hitPrice: 3685,
      ambiguous: false,
      createdAt: CLOSE_TS + 60_000,
    });
    expect(service.overlayState("XAUUSD", TF)?.hits).toHaveLength(1);

    // Nen tiep theo cham TP2 (high 3710 >= 3708).
    const close2 = nextClose(
      service,
      CLOSE_TS + 60_000,
      { ts: CLOSE_TS + 60_000, high: 3710, low: 3670 },
      3710,
    );
    expect(close2.hitEvents.map((e) => e.level)).toEqual(["TP2"]);
    expect(service.overlayState("XAUUSD", TF)?.hits).toHaveLength(2);

    // Nen tiep theo cham TP3 (high 3740 >= 3736) -> overlay xoa.
    const close3 = nextClose(
      service,
      CLOSE_TS + 120_000,
      { ts: CLOSE_TS + 120_000, high: 3740, low: 3700 },
      3740,
    );
    expect(close3.hitEvents.map((e) => e.level)).toEqual(["TP3"]);
    expect(service.overlayState("XAUUSD", TF)).toBeNull();
  });

  it("TPO-03: nen dong cham SL -> hit SL, overlay ket thuc ngay", () => {
    const service = new DecisionService(CONFIG);
    const { plan } = confirmBuyPlan(service);
    const close1 = nextClose(service, CLOSE_TS, { ts: CLOSE_TS, high: 3660, low: 3630 }, 3632);
    expect(close1.hitEvents.map((e) => e.level)).toEqual(["SL"]);
    expect(close1.hitEvents[0]?.hitPrice).toBe(3630);
    expect(close1.hitEvents[0]?.ambiguous).toBe(false);
    expect(service.overlayState("XAUUSD", TF)).toBeNull();
    // buildTradePlan them tien to "plan-" vao decisionId.
    expect(plan.id).toBe(`plan-dec-XAUUSD-${CLOSE_TS}-BUY`);
  });

  it("TPO-03: nen dong cham ca SL va TP1 -> chi SL, ambiguous = true", () => {
    const service = new DecisionService(CONFIG);
    confirmBuyPlan(service);
    const close1 = nextClose(service, CLOSE_TS, { ts: CLOSE_TS, high: 3690, low: 3630 }, 3650);
    expect(close1.hitEvents).toHaveLength(1);
    expect(close1.hitEvents[0]?.level).toBe("SL");
    expect(close1.hitEvents[0]?.ambiguous).toBe(true);
    expect(service.overlayState("XAUUSD", TF)).toBeNull();
  });

  it("TPO-04: overlay van ton tai sau expiry (panel an plan, overlay giu) cho toi khi SL/TP3/CANCEL", () => {
    const service = new DecisionService(CONFIG);
    confirmBuyPlan(service);
    // Nen tiep theo dong sau expiry (CLOSE_TS + 60s) nhung khong cham muc nao.
    const close1 = nextClose(service, CLOSE_TS, { ts: CLOSE_TS, high: 3660, low: 3640 }, 3650);
    expect(close1.hitEvents).toHaveLength(0);
    // Plan da het han voi panel...
    expect(service.confirmedPlan("XAUUSD", TF, CLOSE_TS + 61_000)).toBeNull();
    // ...nhung overlay van ACTIVE.
    expect(service.overlayState("XAUUSD", TF)).not.toBeNull();
  });

  it("TPO-04: CANCEL o tick xoa overlay; hit TP1 ghi truoc CANCEL van giu trong hitEvents", () => {
    const service = new DecisionService(CONFIG);
    confirmBuyPlan(service);
    // Nen moi: tick BUY -> PRE, roi tick diem thap -> CANCEL.
    // (machineState van "CONFIRMED" khi plan cu chua het han — kiem
    // PRE qua emitted cua tick, khong qua machineState.)
    const tickOutputs = [];
    for (let sec = 0; sec <= 10; sec += 1) {
      tickOutputs.push(
        service.run(
          baseInput({
            nowMs: CLOSE_TS + sec * 1000,
            candleCloseTs: CLOSE_TS + 60_000,
            timeToCloseMs: 60_000 - sec * 1000,
            price: 3652,
          }),
        ),
      );
    }
    const pres = tickOutputs.flatMap((o) => o.emitted.filter((e) => e.kind === "PRE"));
    expect(pres).toHaveLength(1);
    const cancel = service.run(
      baseInput({
        nowMs: CLOSE_TS + 11_000,
        candleCloseTs: CLOSE_TS + 60_000,
        timeToCloseMs: 49_000,
        scores: scores({ buyScore: 50, sellScore: 60 }),
      }),
    );
    expect(cancel.emitted[0]?.kind).toBe("CANCEL");
    expect(service.overlayState("XAUUSD", TF)).toBeNull();
  });

  it("TPO-02/06: hit TP1 ghi truoc CANCEL o cung nen dong (hit van tinh, §6.2)", () => {
    const service = new DecisionService(CONFIG);
    confirmBuyPlan(service);
    // Nen moi: tick BUY -> PRE, roi dong nen diem thap + nen cham TP1.
    for (let sec = 0; sec <= 10; sec += 1) {
      service.run(
        baseInput({
          nowMs: CLOSE_TS + sec * 1000,
          candleCloseTs: CLOSE_TS + 60_000,
          timeToCloseMs: 60_000 - sec * 1000,
          price: 3652,
        }),
      );
    }
    const close1 = service.run(
      baseInput({
        nowMs: CLOSE_TS + 60_000,
        candleCloseTs: CLOSE_TS + 60_000,
        timeToCloseMs: 0,
        isCandleClose: true,
        price: 3685,
        closedCandle: { ts: CLOSE_TS, high: 3685, low: 3660 },
        scores: scores({ buyScore: 50, sellScore: 60 }),
      }),
    );
    expect(close1.hitEvents.map((e) => e.level)).toEqual(["TP1"]);
    expect(close1.emitted[0]?.kind).toBe("CANCEL");
    expect(service.overlayState("XAUUSD", TF)).toBeNull();
  });

  it("TPO-02: nen gap-filled khong phat hien cham", () => {
    const service = new DecisionService(CONFIG);
    confirmBuyPlan(service);
    const close1 = service.run(
      baseInput({
        nowMs: CLOSE_TS + 60_000,
        candleCloseTs: CLOSE_TS + 60_000,
        timeToCloseMs: 0,
        isCandleClose: true,
        closeGapFilled: true,
        price: 3685,
        closedCandle: { ts: CLOSE_TS, high: 3685, low: 3660 },
        scores: scores({ buyScore: 50, sellScore: 60 }),
      }),
    );
    expect(close1.hitEvents).toHaveLength(0);
    expect(service.overlayState("XAUUSD", TF)?.hits).toEqual([]);
  });

  it("TPO-04: CONFIRM moi thay overlay cu; restoreOverlayPlan khoi phuc khi start", () => {
    const service = new DecisionService(CONFIG);
    const { plan } = confirmBuyPlan(service);
    // CONFIRM moi o nen sau (gia khac) -> overlay thay bang plan moi.
    // Gia 3650 de R:R >= 1,5 (3652 -> 1,6; 3660 -> 0,78, bi RR_FAILED).
    const close2 = service.run(
      baseInput({
        nowMs: CLOSE_TS + 60_000,
        candleCloseTs: CLOSE_TS + 60_000,
        timeToCloseMs: 0,
        isCandleClose: true,
        price: 3650,
        closedCandle: { ts: CLOSE_TS, high: 3655, low: 3645 },
      }),
    );
    expect(close2.emitted[0]?.kind).toBe("CONFIRM");
    const overlay2 = service.overlayState("XAUUSD", TF);
    expect(overlay2?.plan.id).not.toBe(plan.id);
    expect(overlay2?.plan.entry).toBe(3650);
    expect(overlay2?.confirmTs).toBe(CLOSE_TS + 60_000);
    expect(overlay2?.hits).toEqual([]);

    // Khoi phuc vao service moi (gia lap start app): plan cu + hit cu.
    const service2 = new DecisionService(CONFIG);
    expect(service2.overlayState("XAUUSD", TF)).toBeNull();
    service2.restoreOverlayPlan("XAUUSD", TF, plan, CLOSE_TS, [
      { level: "TP1", hitCandleTs: CLOSE_TS, hitPrice: 3685, ambiguous: false },
    ]);
    const restored = service2.overlayState("XAUUSD", TF);
    expect(restored?.plan.id).toBe(plan.id);
    expect(restored?.hits).toHaveLength(1);
    // Nen sau cham TP2 -> ghi them (khong ghi trung TP1).
    const close3 = nextClose(service2, CLOSE_TS, { ts: CLOSE_TS, high: 3710, low: 3670 }, 3710);
    expect(close3.hitEvents.map((e) => e.level)).toEqual(["TP2"]);
    expect(service2.overlayState("XAUUSD", TF)?.hits).toHaveLength(2);
  });
});

describe("DecisionService — TC-25 (doi trong so -> version moi)", () => {
  it("quyet dinh moi luu version moi; lich su cu giu version tai thoi diem phat", () => {
    const service = new DecisionService(CONFIG);
    // Lan 1: config v1.2.0 mac dinh — chay 0..10s, PRE phat o giay thu 3
    // (on dinh >= 3s); record PRE mang "v1.2.0".
    const oldRecords: { strategyVersion: string }[] = [];
    for (let sec = 0; sec <= 10; sec += 1) {
      const out = service.run(
        baseInput({ nowMs: T0 + sec * 1000, timeToCloseMs: 60_000 - sec * 1000 }),
      );
      oldRecords.push(...out.records);
    }
    expect(oldRecords.length).toBeGreaterThan(0);
    for (const r of oldRecords) expect(r.strategyVersion).toBe("v1.2.0");

    // Doi trong so (trend 25 -> 30, momentum 20 -> 15; tong van 100)
    // + tang version len "v1.2.1" — giong cach StrategyConfig.version
    // tang moi lan doi trong so/nguong (§9.1).
    const weights = weightsOf(CONFIG);
    const nextConfig = {
      ...CONFIG,
      version: "v1.2.1",
      weightsJson: JSON.stringify({ ...weights, trend: 30, momentum: 15 }),
    };
    service.updateConfig(nextConfig);
    // Dong nen sau khi doi config — record CONFIRM mang version moi.
    const close = service.run(
      baseInput({ nowMs: CLOSE_TS, timeToCloseMs: 0, isCandleClose: true, price: 3652 }),
    );
    expect(close.records.length).toBeGreaterThan(0);
    for (const r of close.records) expect(r.strategyVersion).toBe("v1.2.1");
    // Lich su cu (record PRE lan 1) khong doi — khong ghi de version.
    for (const r of oldRecords) expect(r.strategyVersion).toBe("v1.2.0");
  });
});
