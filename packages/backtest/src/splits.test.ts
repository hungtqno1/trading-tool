import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { computeK1Metrics, type K1TradeInput } from "./metrics.js";
import {
  buildThreeSegmentReport,
  splitSegments,
  summarizeWalkForward,
  walkForwardFolds,
  type WalkForwardFoldResult,
} from "./splits.js";

const T0 = Date.UTC(2026, 0, 1, 0, 0, 0);
const MIN = 60_000;

function m1Candles(days: number): Candle[] {
  const n = days * 1440;
  const out: Candle[] = [];
  for (let i = 0; i < n; i++) {
    const base = 2000 + i * 0.001;
    out.push({
      ts: T0 + i * MIN,
      o: base,
      h: base + 0.5,
      l: base - 0.5,
      c: base + 0.2,
      v: 100,
      closed: true,
    });
  }
  return out;
}

function trade(exitTs: number, pnlMoney: number): K1TradeInput {
  return {
    entryTs: exitTs - MIN,
    exitTs,
    pnl: pnlMoney / 10,
    pnlMoney,
    pnlR: pnlMoney / 50,
    ambiguous: false,
  };
}

describe("splitSegments — 3 doan 60/20/20", () => {
  it("1000 nen: warm-up 600, train 240 / validation 80 / OOS 80, ranh gioi dung gio dong nen", () => {
    const candles = m1Candles(1).slice(0, 1000); // 1000 nen M1
    const s = splitSegments(candles);
    expect(s.warmup.length).toBe(600);
    expect(s.train.candles.length).toBe(240);
    expect(s.validation.candles.length).toBe(80);
    expect(s.oos.candles.length).toBe(80);
    // Khong xao tron: hop 3 doan == phan kha dung, dung thu tu.
    const joined = [...s.train.candles, ...s.validation.candles, ...s.oos.candles];
    expect(joined.map((c) => c.ts)).toEqual(candles.slice(600).map((c) => c.ts));
    // Ranh gioi lien tuc tai gio dong nen: toTs doan truoc == fromTs doan sau.
    expect(s.train.toTs).toBe(s.validation.fromTs);
    expect(s.validation.toTs).toBe(s.oos.fromTs);
    expect(s.train.fromTs).toBe(candles[600]!.ts);
    expect(s.oos.toTs).toBe(candles[999]!.ts + MIN);
  });

  it("ti le tuy chinh 50/30/20; tong != 1 hoac doan 0 nen -> throw", () => {
    const candles = m1Candles(1).slice(0, 1000);
    const s = splitSegments(candles, { train: 0.5, validation: 0.3, oos: 0.2 });
    expect(s.train.candles.length).toBe(200);
    expect(s.validation.candles.length).toBe(120);
    expect(s.oos.candles.length).toBe(80);
    expect(() => splitSegments(candles, { train: 0.5, validation: 0.3, oos: 0.3 })).toThrow(
      /tong ti le/,
    );
    expect(() => splitSegments(candles, { train: 0.001, validation: 0.499, oos: 0.5 })).toThrow(
      /qua nho/,
    );
  });

  it("ngan hon warm-up + 30 nen -> loi 'không đủ dữ liệu'", () => {
    const candles = m1Candles(1).slice(0, 629);
    expect(() => splitSegments(candles)).toThrow(/không đủ dữ liệu/);
    const ok = splitSegments(m1Candles(1).slice(0, 630));
    expect(ok.train.candles.length).toBe(18);
    expect(ok.validation.candles.length).toBe(6);
    expect(ok.oos.candles.length).toBe(6);
  });
});

describe("walkForwardFolds — rolling, test khong overlapping", () => {
  it("180 ngay M1, mac dinh 60/15/15 -> 8 fold (fold cuoi test ngan hon 15 ngay)", () => {
    const folds = walkForwardFolds(m1Candles(180));
    expect(folds.length).toBe(8);
    for (const f of folds) {
      expect(f.trainCandles).toBeGreaterThan(0);
      expect(f.testCandles).toBeGreaterThan(0);
      expect(f.testFromTs).toBeGreaterThanOrEqual(f.trainToTs);
    }
    // Cua test noi nhau lien tuc, khong chong lap.
    for (let i = 0; i < folds.length - 1; i++) {
      expect(folds[i + 1]!.testFromTs).toBeGreaterThanOrEqual(folds[i]!.testToTs);
      expect(folds[i + 1]!.trainFromTs).toBeGreaterThan(folds[i]!.trainFromTs);
    }
    // Fold cuoi: test ngan hon (het du lieu o ngay 180).
    expect(folds[7]!.testCandles).toBeLessThan(15 * 1440);
    expect(folds[7]!.testToTs).toBe(T0 + 180 * 1440 * MIN);
  });

  it("120 ngay M1 -> 4 fold rolling", () => {
    const folds = walkForwardFolds(m1Candles(120));
    expect(folds.length).toBe(4);
    for (let i = 0; i < folds.length - 1; i++) {
      expect(folds[i + 1]!.testFromTs).toBe(folds[i]!.testToTs);
    }
  });

  it("step < test -> throw (chong lap test); du lieu ngan -> []", () => {
    expect(() =>
      walkForwardFolds(m1Candles(180), { trainDays: 60, testDays: 15, stepDays: 10 }),
    ).toThrow(/stepDays/);
    expect(walkForwardFolds(m1Candles(1))).toEqual([]);
  });
});

describe("summarizeWalkForward — tong hop fold", () => {
  function foldResult(index: number, trades: K1TradeInput[]): WalkForwardFoldResult {
    const folds = walkForwardFolds(m1Candles(180));
    return { fold: folds[index]!, metrics: computeK1Metrics(trades, { equity0: 10_000 }) };
  }

  it("fold < 5 lenh loai khoi trung binh; nhan xet chi la so lieu", () => {
    const results = [
      foldResult(0, [
        trade(1, 100),
        trade(2, 50),
        trade(3, 20),
        trade(4, 10),
        trade(5, 10),
        trade(6, -10),
      ]),
      foldResult(1, [trade(1, 10), trade(2, 10), trade(3, 10), trade(4, 10)]), // 4 lenh
      foldResult(2, [
        trade(1, -100),
        trade(2, -50),
        trade(3, -20),
        trade(4, -10),
        trade(5, -10),
        trade(6, -10),
      ]),
    ];
    const s = summarizeWalkForward(results);
    expect(s.totalFolds).toBe(3);
    expect(s.enoughFolds).toBe(2);
    expect(s.profitableFolds).toBe(1);
    expect(s.folds[1]!.note).toBe("không đủ lệnh để kết luận");
    expect(s.folds[1]!.enoughTrades).toBe(false);
    expect(s.aggregate).not.toBeNull();
    expect(s.aggregate!.netReturn).not.toBeNull();
    // netReturn 2 fold du: (180/10000)=0,018 va (-200/10000)=-0,02 -> mean -0,001, worst -0,02.
    expect(s.aggregate!.netReturn!.mean).toBeCloseTo(-0.001, 12);
    expect(s.aggregate!.netReturn!.worst).toBeCloseTo(-0.02, 12);
    expect(s.aggregate!.netReturn!.n).toBe(2);
    expect(s.stabilityNote).toBe("1/2 fold có lãi; 1 fold không đủ lệnh để kết luận");
    expect(s.stabilityNote).not.toContain("chiến lược tốt");
  });

  it("khong fold nao du lenh -> aggregate null, nhan xet ro", () => {
    const s = summarizeWalkForward([foldResult(0, [trade(1, 10)])]);
    expect(s.aggregate).toBeNull();
    expect(s.stabilityNote).toContain("Chưa đủ dữ liệu");
  });

  it("L-01 QC PR2: 1 fold toan thang (PF = Infinity) -> stddev PF = NaN — panel phai chan truoc khi hien thi", () => {
    // 1 fold 5 lenh toan thang: PF = Infinity (khong co trade lo).
    const results = [
      foldResult(0, [trade(1, 100), trade(2, 50), trade(3, 20), trade(4, 10), trade(5, 10)]),
    ];
    const s = summarizeWalkForward(results);
    expect(s.aggregate).not.toBeNull();
    expect(s.aggregate!.profitFactor.mean).toBe(Number.POSITIVE_INFINITY);
    // mean = Infinity -> (Inf - Inf) = NaN -> stddev NaN. Day la hanh
    // vi da biet cua ham thuan; lop hien thi (BacktestPanel V2) phai
    // render gia tri khong huu han thanh "—", khong hien "NaN".
    expect(s.aggregate!.profitFactor.stddev).toBeNaN();
    expect(s.folds[0]!.profitFactor).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("buildThreeSegmentReport — bao cao 3 doan (§4.2)", () => {
  it("lenh gan theo exitTs; lenh warm-up bi loai; ranh gioi thuoc doan sau", () => {
    const candles = m1Candles(1).slice(0, 1000);
    const split = splitSegments(candles);
    const ts = (i: number) => candles[i]!.ts + MIN; // gio dong nen i
    const trades = [
      trade(ts(500), 100), // trong warm-up -> loai
      trade(ts(650), 100), // train
      trade(ts(839), -50), // train (nen cuoi train)
      trade(ts(840), 30), // ranh gioi train->validation: thuoc validation
      trade(ts(900), -20), // validation
      trade(ts(950), 40), // OOS
      trade(ts(999), -10), // OOS (nen cuoi)
    ];
    const r = buildThreeSegmentReport(trades, split, { equity0: 10_000 });
    expect(r.train.totalTrades).toBe(2);
    expect(r.validation.totalTrades).toBe(2);
    expect(r.oos.totalTrades).toBe(2);
    expect(r.excludedTrades).toBe(1);
    expect(r.train.totalPnlMoney).toBe(50);
    expect(r.validation.totalPnlMoney).toBe(10);
    expect(r.oos.totalPnlMoney).toBe(30);
    // OOS winRate 1/2 - train winRate 1/2 = 0; netReturn diff (0,003-0,005)*100 = -0,2.
    expect(r.oosVsInSample.winRateDiffPp).toBeCloseTo(0, 12);
    expect(r.oosVsInSample.netReturnDiffPp).toBeCloseTo(-0.2, 12);
  });
});
