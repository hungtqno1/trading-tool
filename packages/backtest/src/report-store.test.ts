import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { createSqlJsDb, loadSqlJs, migrateToLatest, DEFAULT_COST_MODEL } from "@goldpulse/core";
import type { AlertRule } from "@goldpulse/alerts";
import { BacktestRunner } from "./runner.js";
import { computeK1Metrics, type K1TradeInput } from "./metrics.js";
import { dataFingerprint } from "./fingerprint.js";
import {
  buildAssumptionLines,
  createBacktestRunId,
  ensureBacktestRunsExtraColumns,
  formatPeriod,
  InMemoryBacktestReportStore,
  metricsFromJson,
  metricsToJson,
  SqlJsBacktestReportStore,
  type BacktestRunRecord,
} from "./report-store.js";

const MIN = 60_000;
const T0 = Date.UTC(2026, 10, 30, 12, 0, 0);

function makeRecord(over: Partial<BacktestRunRecord> = {}): BacktestRunRecord {
  const metrics = computeK1Metrics(
    [
      { entryTs: 0, exitTs: 1, pnl: 10, pnlMoney: 100, pnlR: 2, ambiguous: false },
      { entryTs: 2, exitTs: 3, pnl: -5, pnlMoney: -50, pnlR: -1, ambiguous: false },
    ],
    { equity0: 10_000 },
  );
  return {
    id: "run-test-1",
    strategyVersion: "v1.2.0",
    symbol: "XAUUSD",
    timeframe: "M1",
    period: "2026-11-30/2026-11-30",
    dataSource: "fixture",
    costModel: DEFAULT_COST_MODEL,
    fillModelVersion: "v11.5.0",
    dataFingerprint: "fp-abc",
    ambiguousCount: 0,
    metrics,
    createdAt: 1_700_000_000_000,
    ...over,
  };
}

describe("metricsToJson / metricsFromJson — JSON chuan TC-23", () => {
  it("cung metrics -> cung chuoi (khong phu thuoc thu tu key); lam tron 6dp", () => {
    const a = computeK1Metrics(
      [{ entryTs: 0, exitTs: 1, pnl: 10, pnlMoney: 100.123456789, pnlR: 2, ambiguous: false }],
      { equity0: 10_000 },
    );
    const b = computeK1Metrics(
      [{ entryTs: 0, exitTs: 1, pnl: 10, pnlMoney: 100.123456789, pnlR: 2, ambiguous: false }],
      { equity0: 10_000 },
    );
    expect(metricsToJson(a)).toBe(metricsToJson(b));
    const parsed = metricsFromJson(metricsToJson(a));
    expect(parsed.expectancy).toBe(100.123457);
    expect(parsed.totalPnlMoney).toBe(100.123457);
  });

  it("PF Infinity di qua JSON round-trip (khong thanh null)", () => {
    const m = computeK1Metrics([
      { entryTs: 0, exitTs: 1, pnl: 10, pnlMoney: 100, pnlR: 2, ambiguous: false },
    ]);
    expect(m.profitFactor).toBe(Number.POSITIVE_INFINITY);
    const back = metricsFromJson(metricsToJson(m));
    expect(back.profitFactor).toBe(Number.POSITIVE_INFINITY);
    expect(Object.is(back.profitFactor, Number.POSITIVE_INFINITY)).toBe(true);
  });

  it("JSON hong -> throw ro", () => {
    expect(() => metricsFromJson("khong phai json")).toThrow(/metrics_json hong/);
    expect(() => metricsFromJson('{"a":1}')).toThrow(/thieu truong K1/);
  });
});

describe("buildAssumptionLines — dong gia dinh (§1.3 + L-01 QC PR1)", () => {
  it("cost mac dinh (spread null, 0, 0): du dong D-21 + funding + 'Chi phi = 0'", () => {
    const lines = buildAssumptionLines(DEFAULT_COST_MODEL);
    expect(lines).toContain("Spread: — (không có dữ liệu spread)");
    expect(lines).toContain("Slippage: 0 USD");
    expect(lines).toContain("Fee: 0 USD/vòng");
    expect(lines).toContain("Model v11.5.0");
    expect(lines).toContain("Chưa mô hình hóa funding/overnight");
    expect(lines).toContain(
      "Chi phí = 0 theo giả định hiện tại (chưa có dữ liệu spread thực, slippage 0, phí 0)",
    );
  });

  it("co chi phi that: khong dong '= 0', van co dong uoc tinh", () => {
    const lines = buildAssumptionLines({
      spread: 0.35,
      slippage: 0.1,
      feePerTrade: 2,
      version: "v11.5.0",
    });
    expect(lines).toContain("Spread: 0.35");
    expect(lines).not.toContain(
      "Chi phí = 0 theo giả định hiện tại (chưa có dữ liệu spread thực, slippage 0, phí 0)",
    );
    expect(lines).toContain("Chi phí là ước tính khi chưa có dữ liệu thực");
  });
});

describe("InMemoryBacktestReportStore", () => {
  it("save/get/list/findByFingerprint; upsert theo id", () => {
    const store = new InMemoryBacktestReportStore();
    const r1 = makeRecord({ id: "a", createdAt: 1000, dataFingerprint: "fp1" });
    const r2 = makeRecord({ id: "b", createdAt: 2000, dataFingerprint: "fp1" });
    const r3 = makeRecord({ id: "c", createdAt: 1500, dataFingerprint: "fp2" });
    store.saveRun(r1);
    store.saveRun(r2);
    store.saveRun(r3);
    expect(store.getRun("b")).toBe(r2);
    expect(store.getRun("khong-co")).toBeNull();
    expect(store.listRuns().map((r) => r.id)).toEqual(["b", "c", "a"]);
    expect(store.listRuns(2).map((r) => r.id)).toEqual(["b", "c"]);
    expect(store.findByFingerprint("fp1").map((r) => r.id)).toEqual(["b", "a"]);
    expect(store.findByFingerprint("fp-la")).toEqual([]);
    store.saveRun(makeRecord({ id: "a", createdAt: 3000, dataFingerprint: "fp1" }));
    expect(store.listRuns().map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("createBacktestRunId + formatPeriod", () => {
    expect(createBacktestRunId("abcdef1234567890", 123)).toBe("run-abcdef123456-123");
    expect(formatPeriod(T0, T0 + MIN)).toBe("2026-11-30/2026-11-30");
  });
});

describe("SqlJsBacktestReportStore — adapter SQLite that", () => {
  it("save/get/list/findByFingerprint; metrics_json bit-identical sau round-trip", async () => {
    const sqlJs = await loadSqlJs();
    const db = createSqlJsDb(sqlJs);
    try {
      migrateToLatest(db);
      const store = new SqlJsBacktestReportStore(db);
      const r1 = makeRecord({ id: "s1", createdAt: 1000 });
      const r2 = makeRecord({ id: "s2", createdAt: 2000, dataFingerprint: "fp-xyz" });
      store.saveRun(r1);
      store.saveRun(r2);
      expect(store.getRun("s1")?.strategyVersion).toBe("v1.2.0");
      expect(store.getRun("s1")?.fillModelVersion).toBe("v11.5.0");
      expect(store.getRun("s1")?.dataFingerprint).toBe("fp-abc");
      expect(store.listRuns().map((r) => r.id)).toEqual(["s2", "s1"]);
      expect(store.findByFingerprint("fp-xyz").map((r) => r.id)).toEqual(["s2"]);
      // metrics_json bit-identical: serialize truoc va sau round-trip giong nhau.
      expect(metricsToJson(store.getRun("s1")!.metrics)).toBe(metricsToJson(r1.metrics));
      expect(store.getRun("s1")!.metrics.profitFactor).toBe(r1.metrics.profitFactor);
    } finally {
      db.close();
    }
  });

  it("DB cu (chi cot G1): them 3 cot khi mo, du lieu cu nguyen ven", async () => {
    const sqlJs = await loadSqlJs();
    const db = createSqlJsDb(sqlJs);
    try {
      // Gia lap DB nguoi dung cu: chi tao bang theo DDL G1 (khong co 3 cot moi).
      db.exec(`CREATE TABLE IF NOT EXISTS backtest_runs (
        id TEXT PRIMARY KEY,
        strategy_version TEXT NOT NULL,
        symbol TEXT NOT NULL,
        timeframe TEXT NOT NULL,
        period TEXT NOT NULL,
        data_source TEXT NOT NULL,
        costs_json TEXT,
        metrics_json TEXT,
        created_at INTEGER NOT NULL
      );`);
      const oldMetrics = computeK1Metrics([
        { entryTs: 0, exitTs: 1, pnl: 12, pnlMoney: null, pnlR: null, ambiguous: false },
      ]);
      db.run(
        "INSERT INTO backtest_runs (id, strategy_version, symbol, timeframe, period, data_source, costs_json, metrics_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
          "old-1",
          "v1.0.0",
          "XAUUSD",
          "M1",
          "2026-11-01/2026-11-30",
          "sqlite",
          JSON.stringify(DEFAULT_COST_MODEL),
          metricsToJson(oldMetrics),
          1_700_000_000_000,
        ],
      );
      const store = new SqlJsBacktestReportStore(db);
      // 3 cot da duoc them (PRAGMA) + dong cu doc duoc, gia tri mac dinh hop ly.
      const cols = db.all("PRAGMA table_info(backtest_runs)").map((c) => String(c["name"]));
      expect(cols).toContain("fill_model_version");
      expect(cols).toContain("data_fingerprint");
      expect(cols).toContain("ambiguous_count");
      const old = store.getRun("old-1");
      expect(old).not.toBeNull();
      expect(old!.fillModelVersion).toBe("v1.0");
      expect(old!.dataFingerprint).toBe("");
      expect(old!.ambiguousCount).toBe(0);
      expect(old!.metrics.totalTrades).toBe(1);
      // Chay lai ensure: an toan (khong throw, khong mat du lieu).
      ensureBacktestRunsExtraColumns(db);
      expect(store.getRun("old-1")!.metrics.totalTrades).toBe(1);
    } finally {
      db.close();
    }
  });

  it("bang chua ton tai: ensure khong throw (migration G1 so huu viec tao bang)", async () => {
    const sqlJs = await loadSqlJs();
    const db = createSqlJsDb(sqlJs);
    try {
      expect(() => ensureBacktestRunsExtraColumns(db)).not.toThrow();
    } finally {
      db.close();
    }
  });
});

/** TC-23 end-to-end: chay runner 2 lan tren cung fixture + config. */
describe("TC-23 — chay 2 lan -> metrics_json bit-identical; doi 1 nen -> fingerprint khac", () => {
  function bar(i: number, c: number, o: number, h: number, l: number): Candle {
    return { ts: T0 + i * MIN, o, h, l, c, v: 10, closed: true };
  }

  function handFixture(): Candle[] {
    const bars: Candle[] = [];
    for (let i = 0; i <= 9; i++) {
      const c = 90 + i;
      bars.push(bar(i, c, c - 1, c + 2, c - 2));
    }
    bars.push(bar(10, 100, 99, 102, 98));
    bars.push(bar(11, 101, 100, 103, 99));
    for (const i of [12, 13, 14]) bars.push(bar(i, 101, 101, 103, 99));
    bars.push(bar(15, 102, 102, 104, 100));
    for (const [i, c] of [
      [16, 104],
      [17, 106],
      [18, 108],
      [19, 110],
      [20, 112],
    ] as const) {
      bars.push(bar(i, c, c - 2, c + 2, c - 2));
    }
    bars.push(bar(21, 110, 112, 112, 108));
    bars.push(bar(22, 108, 110, 110, 106));
    bars.push(bar(23, 99, 108, 108, 98));
    return bars;
  }

  function priceRule(): AlertRule {
    return {
      id: "test-buy-100",
      name: "Test BUY 100",
      enabled: true,
      symbol: "XAUUSD",
      timeframe: "M1",
      side: "BUY",
      leadTimeSec: 60,
      stabilitySec: 3,
      logic: "AND",
      conditions: [{ left: "price", op: ">=", right: 100 }],
      channels: ["popup"],
      cooldownBars: 1,
    };
  }

  function toK1(
    trades: readonly { entryTs: number; exitTs: number; pnl: number; ambiguous: boolean }[],
  ): K1TradeInput[] {
    return trades.map((t) => ({ ...t, pnlMoney: null, pnlR: null }));
  }

  it("2 lan chay -> metrics_json giong nhau tung bit; doi 1 nen -> fingerprint khac", async () => {
    const candles = handFixture();
    const rule = priceRule();
    const from = candles[0]!.ts;
    const to = candles[candles.length - 1]!.ts;
    const run1 = await new BacktestRunner().run({ rule, from, to, candles });
    const run2 = await new BacktestRunner().run({ rule, from, to, candles });
    expect(run1.totalTrades).toBe(2);
    expect(run2.totalTrades).toBe(2);
    const json1 = metricsToJson(computeK1Metrics(toK1(run1.trades)));
    const json2 = metricsToJson(computeK1Metrics(toK1(run2.trades)));
    expect(json1).toBe(json2);
    // Qua store: luu 2 run, doc lai van bit-identical.
    const store = new InMemoryBacktestReportStore();
    const fp = dataFingerprint(candles, { symbol: "XAUUSD", timeframe: "M1" });
    store.saveRun(
      makeRecord({
        id: "tc23-1",
        dataFingerprint: fp,
        metrics: computeK1Metrics(toK1(run1.trades)),
        createdAt: 1000,
      }),
    );
    store.saveRun(
      makeRecord({
        id: "tc23-2",
        dataFingerprint: fp,
        metrics: computeK1Metrics(toK1(run2.trades)),
        createdAt: 2000,
      }),
    );
    expect(store.findByFingerprint(fp).length).toBe(2);
    expect(metricsToJson(store.getRun("tc23-1")!.metrics)).toBe(
      metricsToJson(store.getRun("tc23-2")!.metrics),
    );
    // Doi 1 nen -> fingerprint khac.
    const changed = handFixture();
    changed[15] = { ...changed[15]!, c: 102.5 };
    expect(dataFingerprint(changed, { symbol: "XAUUSD", timeframe: "M1" })).not.toBe(fp);
  });
});
