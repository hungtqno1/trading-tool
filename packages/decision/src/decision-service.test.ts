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
