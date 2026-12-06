import { useEffect, useMemo, useState } from "react";
import { createTrendMomentumRules } from "@goldpulse/alerts";
import type { AlertRule } from "@goldpulse/alerts";
import {
  BacktestRunner,
  DEFAULT_EQUITY0,
  buildThreeSegmentReport,
  computeK1Metrics,
  createBacktestRunId,
  createDefaultDecisionConfig,
  formatPeriod,
  splitSegments,
  toCSV,
  toDecisionCSV,
  walkForwardFolds,
} from "@goldpulse/backtest";
import type {
  BacktestResult,
  BacktestRunRecord,
  DecisionBacktestResult,
  SplitRatios,
  ThreeSegmentReport,
  WalkForwardSummary,
} from "@goldpulse/backtest";
import { useAppStore } from "../store.js";
import { useT } from "../i18n.js";
import { loadDemoCandles } from "../engine/demo-data.js";
import { getEngine } from "../engine/engine.js";
import {
  handleBacktestWorkerMessage,
  type BacktestWorkerRequest,
  type BacktestWorkerResponse,
} from "../engine/backtest-worker-handler.js";
import { canUse } from "@goldpulse/licensing";
import { loadLicenseState, loadSessionState } from "../licensing/licenseStore.js";

/**
 * Man chay backtest — FR-18 / Giai doan 5 (doc muc 9, man hinh 6) +
 * V11-5 buoc 9 (BacktestPanel V2).
 *
 * 2 che do (che do cu la mac dinh — khong doi hanh vi nguoi dung quen):
 * - "rule" (Backtest canh bao): runner cu tren du lieu mau (demo 1 ngay
 *   XAUUSD M1) + chi phi / truot gia (§1.2) + 3 doan + walk-forward
 *   (chi tinh cua fold — can du lieu dai).
 * - "decision" (Backtest quyet dinh): DecisionBacktestRunner that (§3,
 *   Decision Engine v1.2.0) chay trong Worker rieng; du lieu demo/mau =
 *   Free, du lieu live/SQLite = Pro Full (D-64 — label gating noi
 *   "Pro Full", khong ghi "Pro Execution"). Ket qua kem hop gia dinh
 *   day du + fingerprint + ti le chia + lich su chay.
 * Moi ket qua kem dong "Khong phai khuyen nghi dau tu."
 * Dat o tab Backtest cua RightPanel (them vao RightTab, khong doi tab cu).
 *
 * Tu ngu: chuoi moi dung tx() fallback tieng Viet (tien le PR1–PR4);
 * R5 CHUA ra tu ngu V11-5 (R4 chuyen R5 sau khi co draft PR).
 */

function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Epoch ms -> gia tri cho <input type="datetime-local"> (gio dia phuong). */
export function toDatetimeLocalValue(ts: number): string {
  const d = new Date(ts);
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}

function formatNum(v: number): string {
  if (v === Number.POSITIVE_INFINITY) return "∞";
  if (Number.isInteger(v)) return String(v);
  return v.toFixed(2);
}

/**
 * Hien thi so huu han — chan gia tri khong huu han truoc khi hien thi
 * (L-01 QC PR2: WF aggregate PF stddev = NaN khi 1 fold toan thang —
 * hien "—" thay vi "NaN"). +Infinity hien "∞" (vd. PF khi chi thang).
 */
function formatFiniteNum(v: number): string {
  if (Number.isNaN(v)) return "—";
  if (v === Number.POSITIVE_INFINITY) return "∞";
  if (v === Number.NEGATIVE_INFINITY) return "-∞";
  return formatNum(v);
}

function formatPct(winRate: number): string {
  return `${(winRate * 100).toFixed(1)}%`;
}

/** So tien/ty le: null -> "—" (chua tinh duoc, vd. SPEC_MISSING). */
function formatMoneyOrDash(v: number | null): string {
  return v === null ? "—" : formatNum(v);
}

function formatNetReturn(v: number | null): string {
  return v === null ? "—" : `${(v * 100).toFixed(2)}%`;
}

/** Fingerprint rut gon (8 ky tu dau) — day du trong title. */
function shortFingerprint(fp: string | null): string {
  if (fp === null || fp === "") return "—";
  return `${fp.slice(0, 8)}…`;
}

const TIME_FORMAT = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

const MAX_TRADES_SHOWN = 100;
const HISTORY_LIMIT = 10;
/** Mac dinh chay quyet dinh tren 45 ngay gan nhat (khop fixture TC-36). */
const DECISION_DEFAULT_DAYS = 45;

function downloadCsv(csv: string, filename: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Bang bao cao 3 doan — dung chung cho ca 2 che do (§4.2). */
function SegmentTable({
  segments,
  t,
}: {
  segments: ThreeSegmentReport;
  t: (key: string) => string;
}) {
  return (
    <>
      <table className="gp-stats-table">
        <thead>
          <tr>
            <th>{tx(t, "backtest.segMetric", "Chỉ số")}</th>
            <th>{tx(t, "backtest.segTrain", "Train")}</th>
            <th>{tx(t, "backtest.segValidation", "Validation")}</th>
            <th>{tx(t, "backtest.segOos", "OOS")}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{tx(t, "backtest.totalTrades", "Số lệnh")}</td>
            <td>{segments.train.totalTrades}</td>
            <td>{segments.validation.totalTrades}</td>
            <td>{segments.oos.totalTrades}</td>
          </tr>
          <tr>
            <td>{tx(t, "backtest.winRate", "Tỷ lệ thắng")}</td>
            <td>{formatPct(segments.train.winRate)}</td>
            <td>{formatPct(segments.validation.winRate)}</td>
            <td>{formatPct(segments.oos.winRate)}</td>
          </tr>
          <tr>
            <td>{tx(t, "backtest.profitFactor", "Profit factor")}</td>
            <td>{formatFiniteNum(segments.train.profitFactor)}</td>
            <td>{formatFiniteNum(segments.validation.profitFactor)}</td>
            <td>{formatFiniteNum(segments.oos.profitFactor)}</td>
          </tr>
          <tr>
            <td>{tx(t, "backtest.maxDrawdown", "Drawdown tối đa")}</td>
            <td>{formatNum(segments.train.maxDrawdown)}</td>
            <td>{formatNum(segments.validation.maxDrawdown)}</td>
            <td>{formatNum(segments.oos.maxDrawdown)}</td>
          </tr>
          <tr>
            <td>{tx(t, "backtest.netReturn", "Lãi ròng")}</td>
            <td>{formatNetReturn(segments.train.netReturn)}</td>
            <td>{formatNetReturn(segments.validation.netReturn)}</td>
            <td>{formatNetReturn(segments.oos.netReturn)}</td>
          </tr>
          <tr>
            <td>{tx(t, "backtest.expectancy", "Kỳ vọng (USD/lệnh)")}</td>
            <td>{formatMoneyOrDash(segments.train.expectancy)}</td>
            <td>{formatMoneyOrDash(segments.validation.expectancy)}</td>
            <td>{formatMoneyOrDash(segments.oos.expectancy)}</td>
          </tr>
          <tr>
            <td>{tx(t, "backtest.expectancyR", "Kỳ vọng (R/lệnh)")}</td>
            <td>{formatMoneyOrDash(segments.train.expectancyR)}</td>
            <td>{formatMoneyOrDash(segments.validation.expectancyR)}</td>
            <td>{formatMoneyOrDash(segments.oos.expectancyR)}</td>
          </tr>
        </tbody>
      </table>
      <p className="gp-alert-note">
        {tx(t, "backtest.oosVsTrain", "OOS so với train")}:{" "}
        {tx(t, "backtest.winRate", "Tỷ lệ thắng")} {tx(t, "backtest.diff", "chênh lệch")}{" "}
        {segments.oosVsInSample.winRateDiffPp.toFixed(1)} {tx(t, "backtest.diffPoints", "điểm")}
        {segments.oosVsInSample.netReturnDiffPp !== null &&
          ` · ${tx(t, "backtest.netReturn", "Lãi ròng")} ${tx(t, "backtest.diff", "chênh lệch")} ${segments.oosVsInSample.netReturnDiffPp.toFixed(2)} ${tx(t, "backtest.diffPoints", "điểm")}`}
      </p>
      {segments.excludedTrades > 0 && (
        <p className="gp-alert-note">
          {segments.excludedTrades}{" "}
          {tx(
            t,
            "backtest.excludedNote",
            "lệnh thoát trong 600 nến warm-up không tính vào đoạn nào.",
          )}
        </p>
      )}
      {segments.train.moneyNote && <p className="gp-alert-note">{segments.train.moneyNote}</p>}
    </>
  );
}

/**
 * Hop gia dinh day du (L-01 QC PR1): funding/overnight KHONG mo hinh
 * hoa + costModelVersion + fillModelVersion + fingerprint + ti le chia.
 * Hien o ca 2 che do; dong trong CSV (toCSV / toDecisionCSV).
 */
function AssumptionBox({
  lines,
  fillModelVersion,
  strategyVersion,
  dataFingerprint,
  configFingerprint,
  splitRatios,
  t,
}: {
  lines: string[];
  fillModelVersion: string;
  strategyVersion: string;
  dataFingerprint: string | null;
  configFingerprint: string | null;
  splitRatios: SplitRatios | null;
  t: (key: string) => string;
}) {
  return (
    <div>
      <div className="gp-alert-section">
        {tx(t, "backtest.assumptionsTitle", "Giả định của báo cáo")}
      </div>
      <div className="gp-alert-row-card">
        <div>
          {tx(t, "backtest.strategyVersion", "Phiên bản chiến lược")}:{" "}
          <strong>{strategyVersion}</strong>
        </div>
        <div>
          {tx(t, "backtest.fillModel", "Mô hình khớp lệnh")}: <strong>{fillModelVersion}</strong>
        </div>
        <div title={dataFingerprint ?? ""}>
          {tx(t, "backtest.dataFingerprint", "Dữ liệu (fingerprint)")}:{" "}
          <strong>{shortFingerprint(dataFingerprint)}</strong>
        </div>
        <div title={configFingerprint ?? ""}>
          {tx(t, "backtest.configFingerprint", "Cấu hình (fingerprint)")}:{" "}
          <strong>{shortFingerprint(configFingerprint)}</strong>
        </div>
        <div>
          {tx(t, "backtest.splitRatios", "Chia 3 đoạn")}:{" "}
          <strong>
            {splitRatios === null
              ? "—"
              : `train ${Math.round(splitRatios.train * 100)}% / validation ${Math.round(splitRatios.validation * 100)}% / OOS ${Math.round(splitRatios.oos * 100)}%`}
          </strong>
        </div>
      </div>
      <ul className="gp-alert-note">
        {lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

type BacktestMode = "rule" | "decision";
type DecisionDataSource = "demo" | "live";

interface DecisionRunOutcome {
  result: DecisionBacktestResult;
  wfSummary: WalkForwardSummary | null;
  wfSkippedFolds: number;
  viaWorker: boolean;
  dataSource: DecisionDataSource;
  symbol: string;
  entryTimeframe: number;
}

export function BacktestPanel() {
  const t = useT();
  const { rules, cells, activeCellId, watchlist } = useAppStore();
  const activeCell = cells.find((c) => c.id === activeCellId) ?? cells[0];

  // Du lieu mau (demo) — parse 1 lan; demo hien co 1 ngay XAUUSD M1.
  const demoCandles = useMemo(() => loadDemoCandles(), []);
  const demoFrom = demoCandles[0]?.ts ?? 0;
  const demoTo = demoCandles[demoCandles.length - 1]?.ts ?? 0;

  const presetRules = useMemo<AlertRule[]>(() => {
    if (!activeCell) return [];
    return createTrendMomentumRules(activeCell.symbol, activeCell.timeframe);
  }, [activeCell]);

  const options = useMemo(() => {
    const out: { id: string; rule: AlertRule }[] = rules.map((r) => ({ id: r.id, rule: r }));
    for (const r of presetRules) {
      out.push({ id: `preset-${r.side.toLowerCase()}`, rule: r });
    }
    return out;
  }, [rules, presetRules]);

  const [mode, setMode] = useState<BacktestMode>("rule");
  const [selectedId, setSelectedId] = useState<string>("");
  const [fromInput, setFromInput] = useState(() => toDatetimeLocalValue(demoFrom));
  const [toInput, setToInput] = useState(() => toDatetimeLocalValue(demoTo));
  // V11-5 buoc 4 (§5): ti le chia 3 doan + tham so walk-forward.
  // Mac dinh 60/20/20 + train 60 ngay / test 15 ngay / truot 15 ngay
  // (O-V11-5-2 da chot). Che do cu (1 ket qua tong) van la mac dinh.
  const [trainPct, setTrainPct] = useState(60);
  const [validationPct, setValidationPct] = useState(20);
  const [oosPct, setOosPct] = useState(20);
  const [wfTrainDays, setWfTrainDays] = useState(60);
  const [wfTestDays, setWfTestDays] = useState(15);
  const [wfStepDays, setWfStepDays] = useState(15);
  // Che do quyet dinh (V11-5 buoc 9): khung vao lenh + nguon du lieu.
  // M5 mac dinh (M15 can >= 100 ngay M1 de du warm-up H4 — xem TC-36).
  const [entryTf, setEntryTf] = useState(5);
  const [dataSource, setDataSource] = useState<DecisionDataSource>("demo");
  const [runWf, setRunWf] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [result, setResult] = useState<{
    result: BacktestResult;
    rule: AlertRule;
    segments: ThreeSegmentReport | null;
    segmentNote: string | null;
    folds: ReturnType<typeof walkForwardFolds>;
    wfNote: string | null;
  } | null>(null);
  const [decisionOutcome, setDecisionOutcome] = useState<DecisionRunOutcome | null>(null);
  const [history, setHistory] = useState<BacktestRunRecord[]>([]);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [savedView, setSavedView] = useState<BacktestRunRecord | null>(null);

  const selected = options.find((o) => o.id === (selectedId || options[0]?.id)) ?? options[0];

  // Gating backtest.live (D-64: "Pro" o day = Pro Full $18; Pro
  // Execution khong gom). Chi ap cho du lieu live/SQLite; du lieu
  // demo/mau luon chay duoc (Free).
  const realBacktestGate = useMemo(
    () => canUse("backtest.live", loadLicenseState(), loadSessionState(), Date.now()),
    [],
  );

  // Lich su backtest (V11-5 §4.4, buoc 9): doc tu report store khi mo
  // panel + sau moi lan luu. Engine chua san sang -> danh sach rong.
  useEffect(() => {
    try {
      const store = getEngine().backtestReportStore();
      setHistory(store?.listRuns(HISTORY_LIMIT) ?? []);
    } catch {
      setHistory([]);
    }
  }, [historyVersion]);

  function saveRunToHistory(record: BacktestRunRecord): void {
    try {
      const store = getEngine().backtestReportStore();
      if (store === null) return;
      store.saveRun(record);
      setHistoryVersion((v) => v + 1);
    } catch {
      // Luu lich su that bai khong lam hong ket qua chay — chi bo qua.
    }
  }

  function validateRangeAndRatios(): { from: number; to: number } | null {
    const from = new Date(fromInput).getTime();
    const to = new Date(toInput).getTime();
    if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) {
      setError(tx(t, "backtest.invalidRange", "Khoảng thời gian không hợp lệ (từ ≤ đến)."));
      return null;
    }
    if (
      !Number.isInteger(trainPct) ||
      !Number.isInteger(validationPct) ||
      !Number.isInteger(oosPct) ||
      trainPct <= 0 ||
      validationPct <= 0 ||
      oosPct <= 0 ||
      trainPct + validationPct + oosPct !== 100
    ) {
      setError(
        tx(
          t,
          "backtest.invalidRatios",
          "Tỉ lệ 3 đoạn phải là số nguyên dương, tổng = 100 (mặc định 60/20/20).",
        ),
      );
      return null;
    }
    if (
      !Number.isInteger(wfTrainDays) ||
      !Number.isInteger(wfTestDays) ||
      !Number.isInteger(wfStepDays) ||
      wfTrainDays <= 0 ||
      wfTestDays <= 0 ||
      wfStepDays <= 0 ||
      wfStepDays < wfTestDays
    ) {
      setError(
        tx(
          t,
          "backtest.invalidWf",
          "Walk-forward: train/test/trượt phải là số nguyên dương, trượt ≥ test (mặc định 60/15/15).",
        ),
      );
      return null;
    }
    return { from, to };
  }

  async function handleRun(): Promise<void> {
    if (!selected) return;
    const range = validateRangeAndRatios();
    if (range === null) return;
    const { from, to } = range;
    setRunning(true);
    setError(null);
    setNote(null);
    try {
      const r = await new BacktestRunner().run({
        rule: selected.rule,
        from,
        to,
        candles: demoCandles,
        splitRatios: {
          train: trainPct / 100,
          validation: validationPct / 100,
          oos: oosPct / 100,
        },
      });
      // Bao cao 3 doan (§4.2): chia nen that chay, gan lenh theo exitTs.
      // Runner cu chua co size/spec nen chi so tien = "—" (SPEC_MISSING);
      // chi so theo gia van tinh. Du lieu ngan -> chi hien ghi chu.
      const runCandles = demoCandles.filter((c) => c.ts >= from && c.ts <= to);
      let segments: ThreeSegmentReport | null = null;
      let segmentNote: string | null = null;
      try {
        const split = splitSegments(runCandles, {
          train: trainPct / 100,
          validation: validationPct / 100,
          oos: oosPct / 100,
        });
        segments = buildThreeSegmentReport(
          r.trades.map((tr) => ({
            entryTs: tr.entryTs,
            exitTs: tr.exitTs,
            pnl: tr.pnl,
            pnlMoney: null,
            pnlR: null,
            ambiguous: tr.ambiguous,
          })),
          split,
          { equity0: DEFAULT_EQUITY0 },
        );
      } catch (e) {
        segmentNote = e instanceof Error ? e.message : String(e);
      }
      // Walk-forward (§5.2): chi tinh cua fold (chua chay fold — can
      // du lieu dai, buoc 9 voi du lieu live). Du lieu demo 1 ngay
      // khong du fold nao -> ghi chu ro.
      let folds: ReturnType<typeof walkForwardFolds> = [];
      let wfNote: string | null = null;
      try {
        folds = walkForwardFolds(runCandles, {
          trainDays: wfTrainDays,
          testDays: wfTestDays,
          stepDays: wfStepDays,
        });
        if (folds.length === 0) {
          wfNote = tx(
            t,
            "backtest.wfNotEnoughData",
            "Không đủ dữ liệu cho walk-forward — cần dữ liệu dài hơn (dữ liệu live).",
          );
        }
      } catch (e) {
        wfNote = e instanceof Error ? e.message : String(e);
      }
      setResult({ result: r, rule: selected.rule, segments, segmentNote, folds, wfNote });
      // Luu lich su (§4.4): bao cao cu cung luu (strategyVersion = ten
      // rule; chi so tien = null do runner cu khong co size/spec).
      saveRunToHistory({
        id: createBacktestRunId(r.dataFingerprint ?? "no-data", Date.now()),
        strategyVersion: `rule:${selected.rule.name}`,
        symbol: selected.rule.symbol,
        timeframe: selected.rule.timeframe,
        period: formatPeriod(from, to),
        dataSource: "demo",
        costModel: r.costModel,
        fillModelVersion: r.fillModelVersion,
        dataFingerprint: r.dataFingerprint ?? "",
        ambiguousCount: r.ambiguousCount,
        metrics: computeK1Metrics(
          r.trades.map((tr) => ({
            entryTs: tr.entryTs,
            exitTs: tr.exitTs,
            pnl: tr.pnl,
            pnlMoney: null,
            pnlR: null,
            ambiguous: tr.ambiguous,
          })),
          { equity0: DEFAULT_EQUITY0 },
        ),
        createdAt: Date.now(),
      });
    } catch (e) {
      setError(
        `${tx(t, "backtest.error", "Chạy backtest thất bại")}: ${e instanceof Error ? e.message : String(e)}`,
      );
    } finally {
      setRunning(false);
    }
  }

  // Backtest quyet dinh — V11-5 §10 (buoc 9): chay trong Worker rieng,
  // khong chan UI; khong tao duoc Worker -> chay dong bo tren luong chinh.
  async function handleDecisionRun(): Promise<void> {
    if (!activeCell) return;
    const range = validateRangeAndRatios();
    if (range === null) return;
    const { from, to } = range;
    // Gating backtest.live (D-64): du lieu demo/mau = Free; du lieu
    // live/SQLite = Pro Full. Label gating noi "Pro Full", khong ghi
    // "Pro Execution".
    if (dataSource === "live" && !realBacktestGate.allowed) {
      setError(
        `${realBacktestGate.reason} — ${tx(
          t,
          "backtest.liveNeedProFull",
          "Chạy backtest quyết định trên dữ liệu live cần gói Pro Full ($18/tháng). Dữ liệu mẫu vẫn chạy miễn phí.",
        )}`,
      );
      return;
    }
    setRunning(true);
    setError(null);
    setNote(null);
    try {
      const symbol = activeCell.symbol;
      let candlesM1;
      let sourceNote: string | null = null;
      if (dataSource === "demo") {
        candlesM1 = demoCandles;
        sourceNote = tx(
          t,
          "backtest.decisionDemoNote",
          "Dữ liệu mẫu chỉ 1 ngày — chưa đủ warm-up (cần ≥630 nến entry), mọi nến đều CHƯA ĐỦ DỮ LIỆU. Dùng dữ liệu live (Pro Full) để chạy có ý nghĩa.",
        );
      } else {
        const engine = getEngine();
        candlesM1 = engine.hub.candles(symbol, 1);
      }
      const inRange = candlesM1.filter((c) => c.ts >= from && c.ts < to);
      if (inRange.length === 0) {
        throw new Error(
          tx(
            t,
            "backtest.noCandlesInRange",
            "Không có nến M1 trong khoảng đã chọn — thử khoảng thời gian khác.",
          ),
        );
      }
      let spec = null;
      try {
        spec = getEngine().hub.contractSpec(symbol);
      } catch {
        spec = null;
      }
      const config = createDefaultDecisionConfig("cfg-panel", "Panel v1.2.0", from);
      const request: BacktestWorkerRequest = {
        type: runWf ? "run-decision-wf" : "run-decision",
        requestId: `panel-${Date.now()}`,
        symbol,
        entryTimeframe: entryTf,
        from,
        to,
        candlesM1: inRange,
        config,
        spec,
        splitRatios: {
          train: trainPct / 100,
          validation: validationPct / 100,
          oos: oosPct / 100,
        },
        ...(runWf
          ? {
              wfConfig: {
                trainDays: wfTrainDays,
                testDays: wfTestDays,
                stepDays: wfStepDays,
              },
            }
          : {}),
      };
      const outcome = await runDecisionInWorker(request);
      setDecisionOutcome({
        result: outcome.result,
        wfSummary: outcome.wfSummary,
        wfSkippedFolds: outcome.wfSkippedFolds,
        viaWorker: outcome.viaWorker,
        dataSource,
        symbol,
        entryTimeframe: entryTf,
      });
      if (sourceNote !== null) {
        setNote(sourceNote);
      }
      saveRunToHistory({
        id: createBacktestRunId(outcome.result.dataFingerprint, Date.now()),
        strategyVersion: outcome.result.strategyVersion,
        symbol,
        timeframe: `M${entryTf}`,
        period: formatPeriod(from, to),
        dataSource: dataSource === "live" ? "sqlite" : "demo",
        costModel: outcome.result.costModel,
        fillModelVersion: outcome.result.fillModelVersion,
        dataFingerprint: outcome.result.dataFingerprint,
        ambiguousCount: outcome.result.ambiguousCount,
        metrics: outcome.result.metrics,
        createdAt: Date.now(),
      });
    } catch (e) {
      setError(
        `${tx(t, "backtest.error", "Chạy backtest thất bại")}: ${e instanceof Error ? e.message : String(e)}`,
      );
    } finally {
      setRunning(false);
    }
  }

  /**
   * Chay backtest quyet dinh qua Worker; khong tao duoc Worker (moi
   * truong khong ho tro) -> chay dong bo tren luong chinh (mau
   * ScannerService PR4). Worker chet / loi -> tra loi ve UI.
   */
  async function runDecisionInWorker(request: BacktestWorkerRequest): Promise<{
    result: DecisionBacktestResult;
    wfSummary: WalkForwardSummary | null;
    wfSkippedFolds: number;
    viaWorker: boolean;
  }> {
    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL("../workers/backtest.worker.ts", import.meta.url), {
        type: "module",
      });
    } catch {
      worker = null;
    }
    if (worker === null) {
      const res = handleBacktestWorkerMessage(request);
      if (res.type === "error") throw new Error(res.message);
      return {
        result: res.result,
        wfSummary: res.wfSummary,
        wfSkippedFolds: res.wfSkippedFolds,
        viaWorker: false,
      };
    }
    try {
      const response = await new Promise<BacktestWorkerResponse>((resolve, reject) => {
        const w = worker as Worker;
        const timer = setTimeout(
          () => reject(new Error("Worker backtest quá thời gian chờ (10 phút).")),
          10 * 60 * 1000,
        );
        w.onmessage = (event: MessageEvent<BacktestWorkerResponse>) => {
          clearTimeout(timer);
          resolve(event.data);
        };
        w.onerror = () => {
          clearTimeout(timer);
          reject(new Error("Worker backtest gặp lỗi."));
        };
        w.postMessage(request);
      });
      if (response.type === "error") throw new Error(response.message);
      return {
        result: response.result,
        wfSummary: response.wfSummary,
        wfSkippedFolds: response.wfSkippedFolds,
        viaWorker: true,
      };
    } finally {
      worker.terminate();
    }
  }

  const tickPrice = activeCell ? watchlist[activeCell.symbol]?.price : undefined;

  /** Doi nguon du lieu quyet dinh: live -> mac dinh 45 ngay gan nhat cua Hub. */
  function handleDataSourceChange(next: DecisionDataSource): void {
    setDataSource(next);
    if (next === "live") {
      try {
        const engine = getEngine();
        const symbol = activeCell?.symbol;
        if (symbol === undefined) return;
        const m1 = engine.hub.candles(symbol, 1);
        if (m1.length === 0) return;
        const last = m1[m1.length - 1]!.ts + 60_000;
        const first = m1[0]!.ts;
        const fromMs = Math.max(first, last - DECISION_DEFAULT_DAYS * 86_400_000);
        setFromInput(toDatetimeLocalValue(fromMs));
        setToInput(toDatetimeLocalValue(last));
      } catch {
        // Engine chua san sang — giu nguyen khoang da chon.
      }
    } else {
      setFromInput(toDatetimeLocalValue(demoFrom));
      setToInput(toDatetimeLocalValue(demoTo));
    }
  }

  return (
    <div className="gp-alerts">
      <div className="gp-alert-section">
        {tx(t, "backtest.title", "Kiểm nghiệm quy tắc (Backtest)")}
      </div>
      {/* Che do V2 (buoc 9): che do cu mac dinh, quyet dinh la tab thu 2. */}
      <div className="gp-alert-actions" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "rule"}
          onClick={() => setMode("rule")}
          disabled={running}
        >
          {tx(t, "backtest.modeRule", "Backtest cảnh báo")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "decision"}
          onClick={() => setMode("decision")}
          disabled={running}
        >
          {tx(t, "backtest.modeDecision", "Backtest quyết định (v1.2)")}
        </button>
      </div>
      <p className="gp-alert-note">
        {mode === "rule"
          ? tx(t, "backtest.demoNote", "Dữ liệu mẫu (demo) — không phải giá thật")
          : dataSource === "demo"
            ? tx(t, "backtest.decisionDemoShort", "Dữ liệu mẫu (demo) — miễn phí, chỉ 1 ngày")
            : tx(
                t,
                "backtest.decisionLiveShort",
                "Dữ liệu live/SQLite (tối đa 180 ngày) — tính năng Pro Full",
              )}
        {tickPrice !== undefined && activeCell
          ? ` — ${activeCell.symbol}: ${tickPrice.toFixed(2)}`
          : ""}
      </p>
      {!realBacktestGate.allowed && mode === "decision" && dataSource === "live" && (
        <p className="gp-alert-note">
          {tx(
            t,
            "backtest.liveLocked",
            "Backtest trên dữ liệu live cần gói Pro Full ($18/tháng) — Pro Execution không gồm. Dữ liệu mẫu vẫn chạy miễn phí.",
          )}{" "}
          {realBacktestGate.reason}
        </p>
      )}

      {mode === "decision" && (
        <>
          <div className="gp-alert-row">
            <label className="gp-alert-field">
              {tx(t, "backtest.entryTf", "Khung vào lệnh")}
              <select
                value={entryTf}
                onChange={(e) => setEntryTf(Number(e.target.value))}
                disabled={running}
              >
                <option value={1}>M1</option>
                <option value={5}>M5</option>
                <option value={15}>M15</option>
              </select>
            </label>
            <label className="gp-alert-field">
              {tx(t, "backtest.dataSource", "Nguồn dữ liệu")}
              <select
                value={dataSource}
                onChange={(e) => handleDataSourceChange(e.target.value as DecisionDataSource)}
                disabled={running}
              >
                <option value="demo">
                  {tx(t, "backtest.sourceDemo", "Dữ liệu mẫu (miễn phí)")}
                </option>
                <option value="live">
                  {tx(t, "backtest.sourceLive", "Dữ liệu live/SQLite (Pro Full)")}
                </option>
              </select>
            </label>
            <label className="gp-alert-field">
              {tx(t, "backtest.runWf", "Chạy walk-forward")}
              <input
                type="checkbox"
                checked={runWf}
                onChange={(e) => setRunWf(e.target.checked)}
                disabled={running}
              />
            </label>
          </div>
          {entryTf === 15 && (
            <p className="gp-alert-note">
              {tx(
                t,
                "backtest.m15WarmupNote",
                "M15 cần ≥100 ngày M1 để đủ warm-up H4 (600 nến) — dữ liệu ngắn hơn sẽ cho toàn CHƯA ĐỦ DỮ LIỆU. M5 chỉ cần ~25 ngày.",
              )}
            </p>
          )}
        </>
      )}

      {mode === "rule" && options.length === 0 ? (
        <p>
          {tx(
            t,
            "backtest.noRules",
            "Chưa có quy tắc nào — tạo cảnh báo trước, hoặc dùng preset mẫu.",
          )}
        </p>
      ) : (
        <>
          {mode === "rule" && (
            <label className="gp-alert-field">
              {tx(t, "backtest.rule", "Quy tắc")}
              <select value={selected?.id ?? ""} onChange={(e) => setSelectedId(e.target.value)}>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.rule.name} ({o.rule.symbol} {o.rule.timeframe})
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="gp-alert-row">
            <label className="gp-alert-field">
              {tx(t, "backtest.from", "Từ")}
              <input
                type="datetime-local"
                value={fromInput}
                onChange={(e) => setFromInput(e.target.value)}
              />
            </label>
            <label className="gp-alert-field">
              {tx(t, "backtest.to", "Đến")}
              <input
                type="datetime-local"
                value={toInput}
                onChange={(e) => setToInput(e.target.value)}
              />
            </label>
          </div>
          <div className="gp-alert-row">
            <label className="gp-alert-field">
              {tx(t, "backtest.splitTrain", "Train (%)")}
              <input
                type="number"
                min={1}
                max={98}
                value={trainPct}
                onChange={(e) => setTrainPct(Number(e.target.value))}
              />
            </label>
            <label className="gp-alert-field">
              {tx(t, "backtest.splitValidation", "Validation (%)")}
              <input
                type="number"
                min={1}
                max={98}
                value={validationPct}
                onChange={(e) => setValidationPct(Number(e.target.value))}
              />
            </label>
            <label className="gp-alert-field">
              {tx(t, "backtest.splitOos", "OOS (%)")}
              <input
                type="number"
                min={1}
                max={98}
                value={oosPct}
                onChange={(e) => setOosPct(Number(e.target.value))}
              />
            </label>
          </div>
          <div className="gp-alert-row">
            <label className="gp-alert-field">
              {tx(t, "backtest.wfTrain", "WF train (ngày)")}
              <input
                type="number"
                min={1}
                value={wfTrainDays}
                onChange={(e) => setWfTrainDays(Number(e.target.value))}
              />
            </label>
            <label className="gp-alert-field">
              {tx(t, "backtest.wfTest", "WF test (ngày)")}
              <input
                type="number"
                min={1}
                value={wfTestDays}
                onChange={(e) => setWfTestDays(Number(e.target.value))}
              />
            </label>
            <label className="gp-alert-field">
              {tx(t, "backtest.wfStepLabel", "WF trượt (ngày)")}
              <input
                type="number"
                min={1}
                value={wfStepDays}
                onChange={(e) => setWfStepDays(Number(e.target.value))}
              />
            </label>
          </div>
          <div className="gp-alert-actions">
            <button
              onClick={() => void (mode === "rule" ? handleRun() : handleDecisionRun())}
              disabled={
                running || (mode === "rule" && !selected) || (mode === "decision" && !activeCell)
              }
            >
              {running
                ? tx(t, "backtest.running", "Đang chạy…")
                : mode === "rule"
                  ? tx(t, "backtest.run", "Chạy backtest")
                  : tx(t, "backtest.runDecision", "Chạy backtest quyết định")}
            </button>
            {mode === "rule" && result && (
              <button
                onClick={() =>
                  downloadCsv(toCSV(result.result, result.rule.name), "goldpulse-backtest.csv")
                }
              >
                {tx(t, "backtest.downloadCsv", "Tải CSV")}
              </button>
            )}
            {mode === "decision" && decisionOutcome && (
              <button
                onClick={() =>
                  downloadCsv(
                    toDecisionCSV(
                      decisionOutcome.result,
                      `${decisionOutcome.symbol} M${decisionOutcome.entryTimeframe}`,
                    ),
                    "goldpulse-backtest-decision.csv",
                  )
                }
              >
                {tx(t, "backtest.downloadCsv", "Tải CSV")}
              </button>
            )}
          </div>
        </>
      )}

      {error && <p className="gp-alert-error">{error}</p>}
      {note && <p className="gp-alert-note">{note}</p>}

      {mode === "rule" && result && (
        <div>
          <div className="gp-alert-section">{result.rule.name}</div>
          <div className="gp-alert-row-card">
            <div>
              {tx(t, "backtest.totalTrades", "Số lệnh")}:{" "}
              <strong>{result.result.totalTrades}</strong>
            </div>
            <div>
              {tx(t, "backtest.winRate", "Tỷ lệ thắng")}:{" "}
              <strong>{formatPct(result.result.winRate)}</strong>
            </div>
            <div>
              {tx(t, "backtest.profitFactor", "Profit factor")}:{" "}
              <strong>{formatFiniteNum(result.result.profitFactor)}</strong>
            </div>
            <div>
              {tx(t, "backtest.maxDrawdown", "Drawdown tối đa")}:{" "}
              <strong>{formatNum(result.result.maxDrawdown)}</strong>
            </div>
            <div>
              {tx(t, "backtest.preCount", "Sớm (PRE)")}: <strong>{result.result.preCount}</strong> •{" "}
              {tx(t, "backtest.confirmedCount", "Xác nhận")}:{" "}
              <strong>{result.result.confirmedCount}</strong> •{" "}
              {tx(t, "backtest.cancelledCount", "Hủy")}:{" "}
              <strong>{result.result.cancelledCount}</strong>
            </div>
            <div>
              {tx(t, "backtest.ambiguousCount", "Số lệnh mơ hồ")}:{" "}
              <strong>{result.result.ambiguousCount}</strong>
            </div>
            <div>
              {tx(t, "backtest.costModel", "Chi phí")}:{" "}
              {result.result.costModel.spread === null
                ? tx(t, "backtest.costSpreadNone", "Spread — (không có dữ liệu spread)")
                : `Spread ${result.result.costModel.spread}`}{" "}
              · {tx(t, "backtest.costSlippage", "Trượt giá")} {result.result.costModel.slippage} ·{" "}
              {tx(t, "backtest.costFee", "Phí")} {result.result.costModel.feePerTrade} USD/
              {tx(t, "backtest.costPerRound", "vòng")} · Model {result.result.costModel.version}
              {result.result.costModel.spread === null &&
                result.result.costModel.slippage === 0 &&
                result.result.costModel.feePerTrade === 0 &&
                ` — ${tx(
                  t,
                  "backtest.costZeroNote",
                  "Chi phí = 0 theo giả định hiện tại (chưa có dữ liệu spread thực, slippage 0, phí 0)",
                )}`}
            </div>
            {result.result.unfilledCount > 0 && (
              <div>
                {tx(t, "backtest.unfilledNote", "Có tín hiệu cuối khoảng chưa khớp (hết dữ liệu)")}:{" "}
                <strong>{result.result.unfilledCount}</strong>
              </div>
            )}
          </div>
          {/* Hop gia dinh day du (L-01 QC PR1) */}
          <AssumptionBox
            lines={result.result.assumptionLines}
            fillModelVersion={result.result.fillModelVersion}
            strategyVersion="v1.0"
            dataFingerprint={result.result.dataFingerprint}
            configFingerprint={result.result.configFingerprint}
            splitRatios={result.result.splitRatios}
            t={t}
          />
          {/* Bao cao 3 doan (§4.2, buoc 4): rieng train/validation/OOS + chenh lech OOS so voi train. */}
          <div className="gp-alert-section">
            {tx(t, "backtest.segmentsTitle", "Báo cáo 3 đoạn (train / validation / OOS)")}
          </div>
          {result.segmentNote ? (
            <p className="gp-alert-note">{result.segmentNote}</p>
          ) : result.segments ? (
            <SegmentTable segments={result.segments} t={t} />
          ) : null}
          {/* Walk-forward (§5.2): cua fold theo cau hinh; chay fold o buoc 9 (du lieu live). */}
          <div className="gp-alert-section">
            {tx(t, "backtest.wfTitle", "Walk-forward (rolling)")}
          </div>
          {result.wfNote ? (
            <p className="gp-alert-note">{result.wfNote}</p>
          ) : (
            <p className="gp-alert-note">
              {result.folds.length} {tx(t, "backtest.wfFoldCount", "fold")} (train {wfTrainDays}{" "}
              {tx(t, "backtest.wfDays", "ngày")} / test {wfTestDays}{" "}
              {tx(t, "backtest.wfDays", "ngày")} / {tx(t, "backtest.wfStep", "trượt")} {wfStepDays}{" "}
              {tx(t, "backtest.wfDays", "ngày")}) —{" "}
              {tx(t, "backtest.wfPending", "chưa chạy fold (cần dữ liệu live).")}
            </p>
          )}
          {result.result.totalTrades === 0 ? (
            <p className="gp-alert-note">
              {tx(
                t,
                "backtest.noTrades",
                "Không có lệnh nào trong khoảng này — thử quy tắc hoặc khoảng thời gian khác.",
              )}
            </p>
          ) : (
            <>
              <table className="gp-stats-table">
                <thead>
                  <tr>
                    <th>{tx(t, "backtest.colEntryTs", "Thời gian vào")}</th>
                    <th>{tx(t, "backtest.colExitTs", "Thời gian ra")}</th>
                    <th>{tx(t, "backtest.colEntryPrice", "Giá vào")}</th>
                    <th>{tx(t, "backtest.colExitPrice", "Giá ra")}</th>
                    <th>{tx(t, "backtest.colPnl", "Lãi/lỗ")}</th>
                    <th>{tx(t, "backtest.colReason", "Lý do")}</th>
                    <th>{tx(t, "backtest.colAmbiguous", "Mơ hồ")}</th>
                  </tr>
                </thead>
                <tbody>
                  {result.result.trades.slice(0, MAX_TRADES_SHOWN).map((tr, i) => (
                    <tr key={`${tr.entryTs}-${i}`}>
                      <td>{TIME_FORMAT.format(new Date(tr.entryTs))}</td>
                      <td>{TIME_FORMAT.format(new Date(tr.exitTs))}</td>
                      <td>{tr.entryPrice.toFixed(2)}</td>
                      <td>{tr.exitPrice.toFixed(2)}</td>
                      <td>{tr.pnl.toFixed(2)}</td>
                      <td>{tr.exitReason === "END" ? "Hết dữ liệu" : (tr.exitReason ?? "—")}</td>
                      <td>{tr.ambiguous ? tx(t, "backtest.ambiguousYes", "Có") : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {result.result.trades.length > MAX_TRADES_SHOWN && (
                <p className="gp-alert-note">
                  {tx(t, "backtest.moreTrades", "Chỉ hiện 100 lệnh đầu — tải CSV để xem đủ.")}
                </p>
              )}
            </>
          )}
        </div>
      )}

      {mode === "decision" && decisionOutcome && (
        <div>
          <div className="gp-alert-section">
            {decisionOutcome.symbol} M{decisionOutcome.entryTimeframe} —{" "}
            {tx(t, "backtest.decisionTitle", "Backtest quyết định (Decision Engine v1.2.0)")}
            {!decisionOutcome.viaWorker &&
              ` ${tx(t, "backtest.mainThread", "(chạy trên luồng chính)")}`}
          </div>
          <div className="gp-alert-row-card">
            <div>
              {tx(t, "backtest.totalTrades", "Số lệnh")}:{" "}
              <strong>{decisionOutcome.result.metrics.totalTrades}</strong>
            </div>
            <div>
              {tx(t, "backtest.winRate", "Tỷ lệ thắng")}:{" "}
              <strong>{formatPct(decisionOutcome.result.metrics.winRate)}</strong>
            </div>
            <div>
              {tx(t, "backtest.profitFactor", "Profit factor")}:{" "}
              <strong>{formatFiniteNum(decisionOutcome.result.metrics.profitFactor)}</strong>
            </div>
            <div>
              {tx(t, "backtest.maxDrawdown", "Drawdown tối đa")}:{" "}
              <strong>{formatNum(decisionOutcome.result.metrics.maxDrawdown)}</strong>
            </div>
            <div>
              {tx(t, "backtest.netReturn", "Lãi ròng")}:{" "}
              <strong>{formatNetReturn(decisionOutcome.result.metrics.netReturn)}</strong>
            </div>
            <div>
              {tx(t, "backtest.expectancy", "Kỳ vọng (USD/lệnh)")}:{" "}
              <strong>{formatMoneyOrDash(decisionOutcome.result.metrics.expectancy)}</strong>
            </div>
            <div>
              {tx(t, "backtest.expectancyR", "Kỳ vọng (R/lệnh)")}:{" "}
              <strong>{formatMoneyOrDash(decisionOutcome.result.metrics.expectancyR)}</strong>
            </div>
            <div>
              {tx(t, "backtest.preCount", "Sớm (PRE)")}:{" "}
              <strong>{decisionOutcome.result.preCount}</strong> •{" "}
              {tx(t, "backtest.confirmedCount", "Xác nhận")}:{" "}
              <strong>{decisionOutcome.result.confirmedCount}</strong> •{" "}
              {tx(t, "backtest.cancelledCount", "Hủy")}:{" "}
              <strong>{decisionOutcome.result.cancelledCount}</strong>
            </div>
            <div>
              {tx(t, "backtest.ambiguousCount", "Số lệnh mơ hồ")}:{" "}
              <strong>{decisionOutcome.result.ambiguousCount}</strong>
            </div>
            {decisionOutcome.result.unfilledCount > 0 && (
              <div>
                {tx(t, "backtest.unfilledNote", "Có tín hiệu cuối khoảng chưa khớp (hết dữ liệu)")}:{" "}
                <strong>{decisionOutcome.result.unfilledCount}</strong>
              </div>
            )}
            {decisionOutcome.result.sizeRejectedCount > 0 && (
              <div>
                {tx(
                  t,
                  "backtest.sizeRejectedNote",
                  "Số CONFIRM không mở được lệnh do size < volume tối thiểu",
                )}
                : <strong>{decisionOutcome.result.sizeRejectedCount}</strong>
              </div>
            )}
          </div>
          <p className="gp-alert-note">{decisionOutcome.result.note}</p>
          {/* Hop gia dinh day du (L-01 QC PR1) */}
          <AssumptionBox
            lines={decisionOutcome.result.assumptionLines}
            fillModelVersion={decisionOutcome.result.fillModelVersion}
            strategyVersion={decisionOutcome.result.strategyVersion}
            dataFingerprint={decisionOutcome.result.dataFingerprint}
            configFingerprint={decisionOutcome.result.configFingerprint}
            splitRatios={decisionOutcome.result.splitRatios}
            t={t}
          />
          <div className="gp-alert-section">
            {tx(t, "backtest.segmentsTitle", "Báo cáo 3 đoạn (train / validation / OOS)")}
          </div>
          <SegmentTable segments={decisionOutcome.result.segments} t={t} />
          {/* Walk-forward (§5.2): chi hien khi nguoi dung tich chay. */}
          <div className="gp-alert-section">
            {tx(t, "backtest.wfTitle", "Walk-forward (rolling)")}
          </div>
          {decisionOutcome.wfSummary === null ? (
            <p className="gp-alert-note">
              {tx(
                t,
                "backtest.wfNotRun",
                "Chưa chạy walk-forward — tích “Chạy walk-forward” rồi chạy lại để xem từng fold.",
              )}
            </p>
          ) : decisionOutcome.wfSummary.totalFolds === 0 ? (
            <p className="gp-alert-note">
              {tx(
                t,
                "backtest.wfNotEnoughData",
                "Không đủ dữ liệu cho walk-forward — cần dữ liệu dài hơn (dữ liệu live).",
              )}
            </p>
          ) : (
            <>
              <table className="gp-stats-table">
                <thead>
                  <tr>
                    <th>{tx(t, "backtest.wfFold", "Fold")}</th>
                    <th>{tx(t, "backtest.wfPeriod", "Cửa test")}</th>
                    <th>{tx(t, "backtest.totalTrades", "Số lệnh")}</th>
                    <th>{tx(t, "backtest.netReturn", "Lãi ròng")}</th>
                    <th>{tx(t, "backtest.profitFactor", "Profit factor")}</th>
                    <th>{tx(t, "backtest.maxDrawdown", "Drawdown tối đa")}</th>
                    <th>{tx(t, "backtest.wfNote", "Ghi chú")}</th>
                  </tr>
                </thead>
                <tbody>
                  {decisionOutcome.wfSummary.folds.map((f) => (
                    <tr key={f.index}>
                      <td>{f.index + 1}</td>
                      <td>{f.periodLabel}</td>
                      <td>{f.totalTrades}</td>
                      <td>{formatNetReturn(f.netReturn)}</td>
                      <td>{formatFiniteNum(f.profitFactor)}</td>
                      <td>{formatNum(f.maxDrawdown)}</td>
                      <td>
                        {f.note ??
                          (f.enoughTrades
                            ? "—"
                            : tx(t, "backtest.wfNotEnoughTrades", "không đủ lệnh để kết luận"))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {decisionOutcome.wfSummary.aggregate !== null && (
                <div className="gp-alert-row-card">
                  <div>
                    {tx(t, "backtest.wfAggNetReturn", "Lãi ròng TB")}:{" "}
                    <strong>
                      {formatNetReturn(decisionOutcome.wfSummary.aggregate.netReturn?.mean ?? null)}
                    </strong>
                    {" · "}
                    {tx(t, "backtest.wfAggStddev", "độ lệch chuẩn")}:{" "}
                    <strong>
                      {formatFiniteNum(
                        decisionOutcome.wfSummary.aggregate.netReturn?.stddev ?? Number.NaN,
                      )}
                    </strong>
                  </div>
                  <div>
                    {tx(t, "backtest.wfAggPf", "Profit factor TB")}:{" "}
                    <strong>
                      {formatFiniteNum(decisionOutcome.wfSummary.aggregate.profitFactor.mean)}
                    </strong>
                    {" · "}
                    {tx(t, "backtest.wfAggStddev", "độ lệch chuẩn")}:{" "}
                    <strong>
                      {formatFiniteNum(decisionOutcome.wfSummary.aggregate.profitFactor.stddev)}
                    </strong>
                  </div>
                  <div>
                    {tx(t, "backtest.wfAggWinRate", "Tỷ lệ thắng TB")}:{" "}
                    <strong>{formatPct(decisionOutcome.wfSummary.aggregate.winRate.mean)}</strong>
                  </div>
                </div>
              )}
              <p className="gp-alert-note">{decisionOutcome.wfSummary.stabilityNote}</p>
              {decisionOutcome.wfSkippedFolds > 0 && (
                <p className="gp-alert-note">
                  {tx(t, "backtest.wfSkipped", "Đã bỏ qua")} {decisionOutcome.wfSkippedFolds}{" "}
                  {tx(
                    t,
                    "backtest.wfSkippedNote",
                    "fold cuối (không đủ 630 nến entry để tính 3 đoạn).",
                  )}
                </p>
              )}
            </>
          )}
          {decisionOutcome.result.trades.length === 0 ? (
            <p className="gp-alert-note">
              {tx(
                t,
                "backtest.noTrades",
                "Không có lệnh nào trong khoảng này — thử quy tắc hoặc khoảng thời gian khác.",
              )}
            </p>
          ) : (
            <>
              <table className="gp-stats-table">
                <thead>
                  <tr>
                    <th>{tx(t, "backtest.colEntryTs", "Thời gian vào")}</th>
                    <th>{tx(t, "backtest.colExitTs", "Thời gian ra")}</th>
                    <th>{tx(t, "backtest.colEntryPrice", "Giá vào")}</th>
                    <th>{tx(t, "backtest.colExitPrice", "Giá ra")}</th>
                    <th>{tx(t, "backtest.colPnl", "Lãi/lỗ")}</th>
                    <th>{tx(t, "backtest.colPnlMoney", "Lãi/lỗ (USD)")}</th>
                    <th>{tx(t, "backtest.colPnlR", "Lãi/lỗ (R)")}</th>
                    <th>{tx(t, "backtest.colSize", "Khối lượng")}</th>
                    <th>{tx(t, "backtest.colReason", "Lý do")}</th>
                    <th>{tx(t, "backtest.colAmbiguous", "Mơ hồ")}</th>
                  </tr>
                </thead>
                <tbody>
                  {decisionOutcome.result.trades.slice(0, MAX_TRADES_SHOWN).map((tr, i) => (
                    <tr key={`${tr.entryTs}-${i}`} title={tr.decisionId}>
                      <td>{TIME_FORMAT.format(new Date(tr.entryTs))}</td>
                      <td>{TIME_FORMAT.format(new Date(tr.exitTs))}</td>
                      <td>{tr.entryPrice.toFixed(2)}</td>
                      <td>{tr.exitPrice.toFixed(2)}</td>
                      <td>{tr.pnl.toFixed(2)}</td>
                      <td>{formatMoneyOrDash(tr.pnlMoney)}</td>
                      <td>{formatMoneyOrDash(tr.pnlR)}</td>
                      <td>{tr.size === null ? "—" : formatNum(tr.size)}</td>
                      <td>{tr.exitReason === "END" ? "Hết dữ liệu" : (tr.exitReason ?? "—")}</td>
                      <td>{tr.ambiguous ? tx(t, "backtest.ambiguousYes", "Có") : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {decisionOutcome.result.trades.length > MAX_TRADES_SHOWN && (
                <p className="gp-alert-note">
                  {tx(t, "backtest.moreTrades", "Chỉ hiện 100 lệnh đầu — tải CSV để xem đủ.")}
                </p>
              )}
            </>
          )}
        </div>
      )}

      {/* Lich su backtest (§4.4, buoc 9): danh sach run + mo lai bao cao da luu. */}
      <div className="gp-alert-section">{tx(t, "backtest.historyTitle", "Lịch sử backtest")}</div>
      {history.length === 0 ? (
        <p className="gp-alert-note">
          {tx(t, "backtest.historyEmpty", "Chưa có lần chạy nào được lưu.")}
        </p>
      ) : (
        <table className="gp-stats-table">
          <thead>
            <tr>
              <th>{tx(t, "backtest.historyPeriod", "Khoảng chạy")}</th>
              <th>{tx(t, "backtest.historySymbol", "Mã / Khung")}</th>
              <th>{tx(t, "backtest.historyVersion", "Phiên bản")}</th>
              <th>{tx(t, "backtest.historyTrades", "Số lệnh")}</th>
              <th>{tx(t, "backtest.historyNetReturn", "Lãi ròng")}</th>
              <th>{tx(t, "backtest.historyFingerprint", "Dữ liệu")}</th>
            </tr>
          </thead>
          <tbody>
            {history.map((run) => (
              <tr
                key={run.id}
                onClick={() => setSavedView(run)}
                title={tx(t, "backtest.historyOpen", "Bấm để mở lại báo cáo")}
                style={{ cursor: "pointer" }}
              >
                <td>{run.period}</td>
                <td>
                  {run.symbol} {run.timeframe}
                </td>
                <td>
                  {run.strategyVersion} · {run.fillModelVersion}
                </td>
                <td>{run.metrics.totalTrades}</td>
                <td>{formatNetReturn(run.metrics.netReturn)}</td>
                <td title={run.dataFingerprint}>{shortFingerprint(run.dataFingerprint)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {savedView !== null && (
        <div>
          <div className="gp-alert-section">
            {tx(t, "backtest.savedTitle", "Báo cáo đã lưu")}: {savedView.symbol}{" "}
            {savedView.timeframe} · {savedView.period}
          </div>
          <div className="gp-alert-row-card">
            <div>
              {tx(t, "backtest.totalTrades", "Số lệnh")}:{" "}
              <strong>{savedView.metrics.totalTrades}</strong>
            </div>
            <div>
              {tx(t, "backtest.winRate", "Tỷ lệ thắng")}:{" "}
              <strong>{formatPct(savedView.metrics.winRate)}</strong>
            </div>
            <div>
              {tx(t, "backtest.profitFactor", "Profit factor")}:{" "}
              <strong>{formatFiniteNum(savedView.metrics.profitFactor)}</strong>
            </div>
            <div>
              {tx(t, "backtest.maxDrawdown", "Drawdown tối đa")}:{" "}
              <strong>{formatNum(savedView.metrics.maxDrawdown)}</strong>
            </div>
            <div>
              {tx(t, "backtest.netReturn", "Lãi ròng")}:{" "}
              <strong>{formatNetReturn(savedView.metrics.netReturn)}</strong>
            </div>
            <div>
              {tx(t, "backtest.expectancy", "Kỳ vọng (USD/lệnh)")}:{" "}
              <strong>{formatMoneyOrDash(savedView.metrics.expectancy)}</strong>
            </div>
            <div>
              {tx(t, "backtest.ambiguousCount", "Số lệnh mơ hồ")}:{" "}
              <strong>{savedView.ambiguousCount}</strong>
            </div>
            <div>
              {tx(t, "backtest.strategyVersion", "Phiên bản chiến lược")}:{" "}
              <strong>{savedView.strategyVersion}</strong> ·{" "}
              {tx(t, "backtest.fillModel", "Mô hình khớp lệnh")}:{" "}
              <strong>{savedView.fillModelVersion}</strong>
            </div>
            <div title={savedView.dataFingerprint}>
              {tx(t, "backtest.dataFingerprint", "Dữ liệu (fingerprint)")}:{" "}
              <strong>{shortFingerprint(savedView.dataFingerprint)}</strong>
            </div>
            <div>
              {tx(t, "backtest.savedAt", "Lưu lúc")}:{" "}
              {TIME_FORMAT.format(new Date(savedView.createdAt))}
            </div>
          </div>
          <div className="gp-alert-actions">
            <button onClick={() => setSavedView(null)}>
              {tx(t, "backtest.savedClose", "Đóng báo cáo đã lưu")}
            </button>
          </div>
        </div>
      )}
      <p className="gp-disclaimer">{tx(t, "disclaimer", "Không phải khuyến nghị đầu tư.")}</p>
    </div>
  );
}
