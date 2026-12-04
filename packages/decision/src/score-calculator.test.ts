import { describe, expect, it } from "vitest";
import { calculateScores, nearestBrokenLevel, type ScoreCandle, type ScoreInput } from "./index.js";
import { DEFAULT_V12_WEIGHTS } from "./index.js";

function candle(ts: number, o: number, h: number, l: number, c: number): ScoreCandle {
  return { ts, o, h, l, c };
}

/** 10 nen dong: close 2990–2998, high toi da 3010 (wick o nen i=7, trong 5 nen cuoi), low toi thieu 2985. */
function tc32Candles(): ScoreCandle[] {
  const out: ScoreCandle[] = [];
  for (let i = 0; i < 10; i++) {
    const high = i === 7 ? 3010 : 3000 + (i % 3);
    out.push(candle(1_700_000_000_000 + i * 60_000, 2992 + i, high, 2985 + (i % 2), 2990 + i));
  }
  return out;
}

function baseInput(overrides: Partial<ScoreInput> = {}): ScoreInput {
  return {
    symbol: "XAUUSD",
    entryTfMinutes: 15,
    weights: { ...DEFAULT_V12_WEIGHTS },
    close: 3000,
    low: 2999,
    closedCandles: tc32Candles(),
    warmupReady: true,
    ema50: 2990,
    ema200: 2980,
    ema21: 2995,
    ema55: 2985,
    supertrendDirection: "up",
    adx14: 15,
    diPlus: 20,
    diMinus: 25,
    rsi14: 60,
    ma9Rsi: 55,
    macdHist: 0.5,
    macdHistPrev: 0.3,
    stochK: 85,
    stochD: 80,
    atr14: 5,
    atrPercentile: 50,
    spread: null,
    volumeKind: "none",
    rvol: null,
    obvAboveEma20: null,
    mfi14: null,
    volumeZeroShare: 0,
    zonesBuy: [{ top: 2998, bottom: 2990, firstSeenTs: 1_700_000_000_000 }],
    zonesSell: [{ top: 3015, bottom: 3012, firstSeenTs: 1_700_000_000_000 }],
    pivot: { s1: 2980, s2: 2970, r1: 3020, r2: 3030 },
    setupRegime: "UPTREND",
    trendRegime: "UPTREND",
    ...overrides,
  };
}

describe("calculateScores — TC-32 (81,2 ± 0,1)", () => {
  it("XAUUSD khong volume, A = 85 -> BUY = 81,2 ± 0,1", () => {
    const out = calculateScores(baseInput());
    expect(out.applicableGroups).toEqual(["trend", "momentum", "structure", "volatility", "mtf"]);
    expect(out.insufficientData).toBe(false);
    expect(out.breakdownBuy).toEqual({
      trend: 80,
      momentum: 75,
      volume: 0,
      structure: 70,
      volatility: 100,
      mtf: 100,
    });
    expect(out.buyScore).toBeCloseTo(81.2, 1);
    // SELL: trend/momentum/structure/mtf = 0, volatility = 1 -> 10/85.
    expect(out.sellScore).toBeCloseTo(11.8, 1);
    expect(out.structureBuy).toEqual({ s1: true, s2: false, s3: true });
  });

  it("deterministic: cung input 2 lan -> output bit-identical", () => {
    const a = calculateScores(baseInput());
    const b = calculateScores(baseInput());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe("calculateScores — nhom co du lieu (A) + INSUFFICIENT_DATA", () => {
  it("chua du warm-up -> INSUFFICIENT_DATA (ly do warmup), khong tinh diem", () => {
    const out = calculateScores(baseInput({ warmupReady: false }));
    expect(out.insufficientData).toBe(true);
    expect(out.insufficientReason).toBe("warmup");
  });

  it("D1 entry -> loai nhom MTF khoi A (A = 75 khi khong volume)", () => {
    const out = calculateScores(baseInput({ entryTfMinutes: 1440 }));
    expect(out.applicableGroups).not.toContain("mtf");
    expect(out.applicableGroups).toEqual(["trend", "momentum", "structure", "volatility"]);
    expect(out.insufficientData).toBe(false);
  });

  it("H4 entry -> chi F1, trong so con 1,0: setup UPTREND -> mtf = 100", () => {
    const out = calculateScores(baseInput({ entryTfMinutes: 240 }));
    expect(out.breakdownBuy.mtf).toBe(100);
    expect(out.breakdownSell.mtf).toBe(0);
  });

  it("volumeKind none -> loai nhom Volume; zeroVolumeShare >= 0,2 cung loai", () => {
    const out = calculateScores(
      baseInput({ volumeKind: "exchange", rvol: 1.5, volumeZeroShare: 0.25 }),
    );
    expect(out.applicableGroups).not.toContain("volume");
  });
});

describe("calculateScores — volume theo loai nguon (§1.4)", () => {
  it("tick volume: chi V1 (trong so 1,0); V2/V3 tat", () => {
    const out = calculateScores(
      baseInput({ volumeKind: "tick", rvol: 1.5, obvAboveEma20: false, mfi14: 20 }),
    );
    expect(out.applicableGroups).toContain("volume");
    expect(out.breakdownBuy.volume).toBe(100);
    const out2 = calculateScores(
      baseInput({ volumeKind: "tick", rvol: 1.0, obvAboveEma20: true, mfi14: 70 }),
    );
    expect(out2.breakdownBuy.volume).toBe(0);
  });

  it("exchange volume: V1 0,5 / V2 0,25 / V3 0,25", () => {
    const out = calculateScores(
      baseInput({ volumeKind: "exchange", rvol: 1.5, obvAboveEma20: true, mfi14: 60 }),
    );
    expect(out.breakdownBuy.volume).toBe(100);
    const out2 = calculateScores(
      baseInput({ volumeKind: "exchange", rvol: 1.5, obvAboveEma20: false, mfi14: 40 }),
    );
    expect(out2.breakdownBuy.volume).toBe(50);
    // SELL: V3 doi xung (MFI < 50) -> 0,5 + 0,25 = 75.
    expect(out2.breakdownSell.volume).toBe(75);
  });
});

describe("calculateScores — X1 + spread (D-23)", () => {
  it("spread null -> he so 1; phan vi [20,80] -> X1 = 100", () => {
    const out = calculateScores(baseInput());
    expect(out.spreadFactor).toBe(1);
    expect(out.breakdownBuy.volatility).toBe(100);
  });

  it("spread/ATR = 0,12 -> he so 0,5; = 0,20 -> he so 0", () => {
    expect(calculateScores(baseInput({ spread: 0.6 })).spreadFactor).toBe(0.5);
    expect(calculateScores(baseInput({ spread: 0.6 })).breakdownBuy.volatility).toBe(50);
    expect(calculateScores(baseInput({ spread: 1.0 })).spreadFactor).toBe(0);
    expect(calculateScores(baseInput({ spread: 1.0 })).breakdownBuy.volatility).toBe(0);
  });

  it("phan vi ATR [10,20) hoac (80,90] -> 0,5; ngoai -> 0", () => {
    expect(calculateScores(baseInput({ atrPercentile: 15 })).breakdownBuy.volatility).toBe(50);
    expect(calculateScores(baseInput({ atrPercentile: 85 })).breakdownBuy.volatility).toBe(50);
    expect(calculateScores(baseInput({ atrPercentile: 5 })).breakdownBuy.volatility).toBe(0);
    expect(calculateScores(baseInput({ atrPercentile: 95 })).breakdownBuy.volatility).toBe(0);
  });
});

describe("calculateScores — cau truc S1–S3 (D-57/D-58)", () => {
  it("S1 dung duoc swing low lam ung vien ho tro; false khi khong co ung vien nao", () => {
    // Khong zone, khong pivot; close 2986 sat swing low 2985 (|2986-2985| = 1 <= 2,5,
    // close > day 2985) -> S1 true nho swing low.
    const out = calculateScores(baseInput({ zonesBuy: [], pivot: null, close: 2986, low: 2985 }));
    expect(out.structureBuy.s1).toBe(true);
    // < 5 nen -> khong co swing; khong zone, khong pivot -> tap rong -> S1 false.
    const out2 = calculateScores(
      baseInput({ zonesBuy: [], pivot: null, closedCandles: tc32Candles().slice(0, 3) }),
    );
    expect(out2.structureBuy.s1).toBe(false);
  });

  it("S3 true khi khong co khang cu nao phia tren gia dong", () => {
    const out = calculateScores(baseInput({ zonesSell: [], pivot: null, close: 5000, low: 4999 }));
    expect(out.structureBuy.s3).toBe(true);
  });

  it("S2 breakout: close > swing high (max high 5 nen dong gan nhat)", () => {
    const out = calculateScores(baseInput({ close: 3011, low: 3010 }));
    expect(out.structureBuy.s2).toBe(true);
  });

  it("S2 retest (D-58): muc pha trong 10 nen, low hien tai trong 0,3 ATR + close tren muc", () => {
    // Nen 0-4: high 3000; nen 5 dong 3005 pha swing 3000; nen 6-9 dong quanh 3002.
    const candles: ScoreCandle[] = [];
    for (let i = 0; i < 5; i++) candles.push(candle(i * 60_000, 2995, 3000, 2990, 2995));
    candles.push(candle(5 * 60_000, 3000, 3010, 2998, 3005));
    for (let i = 6; i < 10; i++) candles.push(candle(i * 60_000, 3002, 3004, 2999, 3002));
    expect(nearestBrokenLevel(candles, "BUY")).toBe(3000);
    // Gia hien tai retest muc 3000: low 3001 (cach 1 <= 0,3*5=1,5), close 3002 > 3000.
    // Swing high 5 nen gan nhat = 3010 (nen 5) -> khong breakout.
    const out = calculateScores(baseInput({ closedCandles: candles, close: 3002, low: 3001 }));
    expect(out.structureBuy.s2).toBe(true);
  });

  it("S2 retest false khi muc pha xa hon 10 nen (pha o nen 5 trong 16 nen)", () => {
    const candles: ScoreCandle[] = [];
    for (let i = 0; i < 5; i++) candles.push(candle(i * 60_000, 2995, 3000, 2990, 2995));
    candles.push(candle(5 * 60_000, 3000, 3010, 2998, 3005));
    for (let i = 6; i < 16; i++) candles.push(candle(i * 60_000, 3002, 3004, 2999, 3002));
    // Cua so 10 nen gan nhat = chi so 6..15; muc pha o nen 5 nam ngoai cua so.
    expect(nearestBrokenLevel(candles, "BUY")).toBeNull();
  });

  it("S1 SELL doi xung: close sat day vung khang cu + duoi dinh vung", () => {
    const out = calculateScores(
      baseInput({
        close: 3013,
        low: 3012,
        zonesSell: [{ top: 3016, bottom: 3012, firstSeenTs: 1 }],
      }),
    );
    expect(out.structureSell.s1).toBe(true);
  });
});

describe("calculateScores — dieu kien rieng le T/M", () => {
  it("T5 can ADX >= 20 (khac regime 25); M3 can histogram tang", () => {
    const out = calculateScores(baseInput({ adx14: 25, diPlus: 30, diMinus: 10 }));
    expect(out.breakdownBuy.trend).toBe(100);
    const out2 = calculateScores(baseInput({ macdHist: 0.5, macdHistPrev: 0.6 }));
    expect(out2.breakdownBuy.momentum).toBe(50);
  });

  it("M4 BUY can %K < 80; SELL can %K > 20", () => {
    const out = calculateScores(baseInput({ stochK: 70, stochD: 60 }));
    expect(out.breakdownBuy.momentum).toBe(100);
    expect(out.breakdownSell.momentum).toBe(0);
  });

  it("thieu input -> dieu kien false, khong crash (SELL toan null -> diem 0)", () => {
    const out = calculateScores(
      baseInput({
        ema50: null,
        ema200: null,
        ema21: null,
        ema55: null,
        supertrendDirection: null,
        adx14: null,
        diPlus: null,
        diMinus: null,
        rsi14: null,
        ma9Rsi: null,
        macdHist: null,
        macdHistPrev: null,
        stochK: null,
        stochD: null,
      }),
    );
    expect(out.breakdownBuy.trend).toBe(0);
    expect(out.breakdownBuy.momentum).toBe(0);
  });
});
