import { useMemo, useState } from "react";
import { createTrendMomentumRules } from "@goldpulse/alerts";
import type { AlertRule } from "@goldpulse/alerts";
import {
  BacktestRunner,
  DEFAULT_EQUITY0,
  buildThreeSegmentReport,
  splitSegments,
  toCSV,
  walkForwardFolds,
} from "@goldpulse/backtest";
import type { BacktestResult, ThreeSegmentReport, WalkForwardFold } from "@goldpulse/backtest";
import { useAppStore } from "../store.js";
import { useT } from "../i18n.js";
import { loadDemoCandles } from "../engine/demo-data.js";
import { canUse } from "@goldpulse/licensing";
import { loadLicenseState, loadSessionState } from "../licensing/licenseStore.js";

/**
 * Man chay backtest — FR-18 / Giai doan 5 (doc muc 9, man hinh 6).
 * Chon quy tac (canh bao da tao hoac preset mau "Xu huong + Dong luong"),
 * chon khoang thoi gian tren du lieu mau co san (demo 1 ngay XAUUSD M1),
 * xem ket qua + tai CSV. Chi chay tren du lieu mau (demo), chua co
 * phi / truot gia — moi ket qua kem dong "Khong phai khuyen nghi dau tu."
 * Dat o tab Backtest cua RightPanel (them vao RightTab, khong doi tab cu).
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

const TIME_FORMAT = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

const MAX_TRADES_SHOWN = 100;

function downloadCsv(csv: string, filename: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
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
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    result: BacktestResult;
    rule: AlertRule;
    segments: ThreeSegmentReport | null;
    segmentNote: string | null;
    folds: WalkForwardFold[];
    wfNote: string | null;
  } | null>(null);

  const selected = options.find((o) => o.id === (selectedId || options[0]?.id)) ?? options[0];

  async function handleRun(): Promise<void> {
    if (!selected) return;
    const from = new Date(fromInput).getTime();
    const to = new Date(toInput).getTime();
    if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) {
      setError(tx(t, "backtest.invalidRange", "Khoảng thời gian không hợp lệ (từ ≤ đến)."));
      return;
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
      return;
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
      return;
    }
    setRunning(true);
    setError(null);
    try {
      const r = await new BacktestRunner().run({
        rule: selected.rule,
        from,
        to,
        candles: demoCandles,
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
      let folds: WalkForwardFold[] = [];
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
            "Không đủ dữ liệu cho walk-forward — cần dữ liệu dài hơn (dữ liệu live, bước 9).",
          );
        }
      } catch (e) {
        wfNote = e instanceof Error ? e.message : String(e);
      }
      setResult({ result: r, rule: selected.rule, segments, segmentNote, folds, wfNote });
    } catch (e) {
      setError(
        `${tx(t, "backtest.error", "Chạy backtest thất bại")}: ${e instanceof Error ? e.message : String(e)}`,
      );
    } finally {
      setRunning(false);
    }
  }

  // Backtest thật — GD7 (ADR-0028, R3 §10 key backtest.live): tính năng
  // Pro, CHƯA triển khai trong GD7 (thuộc GD10). Chỉ hiển thị trạng
  // thái khóa/mở, không chạy.
  const realBacktestGate = useMemo(
    () => canUse("backtest.live", loadLicenseState(), loadSessionState(), Date.now()),
    [],
  );

  const tickPrice = activeCell ? watchlist[activeCell.symbol]?.price : undefined;

  return (
    <div className="gp-alerts">
      <div className="gp-alert-section">
        {tx(t, "backtest.title", "Kiểm nghiệm quy tắc (Backtest)")}
      </div>
      <p className="gp-alert-note">
        {tx(t, "backtest.demoNote", "Dữ liệu mẫu (demo) — không phải giá thật")}
        {tickPrice !== undefined && activeCell
          ? ` — ${activeCell.symbol}: ${tickPrice.toFixed(2)}`
          : ""}
      </p>
      <p className="gp-alert-note">
        Backtest thật (dữ liệu live 180 ngày + phí/trượt giá) — tính năng Pro, chưa triển khai trong
        GD7 (thuộc GD10). {realBacktestGate.reason}
      </p>

      {options.length === 0 ? (
        <p>
          {tx(
            t,
            "backtest.noRules",
            "Chưa có quy tắc nào — tạo cảnh báo trước, hoặc dùng preset mẫu.",
          )}
        </p>
      ) : (
        <>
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
              {tx(t, "backtest.wfStep", "WF trượt (ngày)")}
              <input
                type="number"
                min={1}
                value={wfStepDays}
                onChange={(e) => setWfStepDays(Number(e.target.value))}
              />
            </label>
          </div>
          <div className="gp-alert-actions">
            <button onClick={() => void handleRun()} disabled={running || !selected}>
              {running
                ? tx(t, "backtest.running", "Đang chạy…")
                : tx(t, "backtest.run", "Chạy backtest")}
            </button>
            {result && (
              <button
                onClick={() =>
                  downloadCsv(toCSV(result.result, result.rule.name), "goldpulse-backtest.csv")
                }
              >
                {tx(t, "backtest.downloadCsv", "Tải CSV")}
              </button>
            )}
          </div>
        </>
      )}

      {error && <p className="gp-alert-error">{error}</p>}

      {result && (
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
              <strong>{formatNum(result.result.profitFactor)}</strong>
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
          {/* Bao cao 3 doan (§4.2, buoc 4): rieng train/validation/OOS + chenh lech OOS so voi train. */}
          <div className="gp-alert-section">
            {tx(t, "backtest.segmentsTitle", "Báo cáo 3 đoạn (train / validation / OOS)")}
          </div>
          {result.segmentNote ? (
            <p className="gp-alert-note">{result.segmentNote}</p>
          ) : result.segments ? (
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
                    <td>{result.segments.train.totalTrades}</td>
                    <td>{result.segments.validation.totalTrades}</td>
                    <td>{result.segments.oos.totalTrades}</td>
                  </tr>
                  <tr>
                    <td>{tx(t, "backtest.winRate", "Tỷ lệ thắng")}</td>
                    <td>{formatPct(result.segments.train.winRate)}</td>
                    <td>{formatPct(result.segments.validation.winRate)}</td>
                    <td>{formatPct(result.segments.oos.winRate)}</td>
                  </tr>
                  <tr>
                    <td>{tx(t, "backtest.profitFactor", "Profit factor")}</td>
                    <td>{formatNum(result.segments.train.profitFactor)}</td>
                    <td>{formatNum(result.segments.validation.profitFactor)}</td>
                    <td>{formatNum(result.segments.oos.profitFactor)}</td>
                  </tr>
                  <tr>
                    <td>{tx(t, "backtest.maxDrawdown", "Drawdown tối đa")}</td>
                    <td>{formatNum(result.segments.train.maxDrawdown)}</td>
                    <td>{formatNum(result.segments.validation.maxDrawdown)}</td>
                    <td>{formatNum(result.segments.oos.maxDrawdown)}</td>
                  </tr>
                  <tr>
                    <td>{tx(t, "backtest.netReturn", "Lãi ròng")}</td>
                    <td>{formatNetReturn(result.segments.train.netReturn)}</td>
                    <td>{formatNetReturn(result.segments.validation.netReturn)}</td>
                    <td>{formatNetReturn(result.segments.oos.netReturn)}</td>
                  </tr>
                  <tr>
                    <td>{tx(t, "backtest.expectancy", "Kỳ vọng (USD/lệnh)")}</td>
                    <td>{formatMoneyOrDash(result.segments.train.expectancy)}</td>
                    <td>{formatMoneyOrDash(result.segments.validation.expectancy)}</td>
                    <td>{formatMoneyOrDash(result.segments.oos.expectancy)}</td>
                  </tr>
                  <tr>
                    <td>{tx(t, "backtest.expectancyR", "Kỳ vọng (R/lệnh)")}</td>
                    <td>{formatMoneyOrDash(result.segments.train.expectancyR)}</td>
                    <td>{formatMoneyOrDash(result.segments.validation.expectancyR)}</td>
                    <td>{formatMoneyOrDash(result.segments.oos.expectancyR)}</td>
                  </tr>
                </tbody>
              </table>
              <p className="gp-alert-note">
                {tx(t, "backtest.oosVsTrain", "OOS so với train")}:{" "}
                {tx(t, "backtest.winRate", "Tỷ lệ thắng")} {tx(t, "backtest.diff", "chênh lệch")}{" "}
                {result.segments.oosVsInSample.winRateDiffPp.toFixed(1)}{" "}
                {tx(t, "backtest.diffPoints", "điểm")}
                {result.segments.oosVsInSample.netReturnDiffPp !== null &&
                  ` · ${tx(t, "backtest.netReturn", "Lãi ròng")} ${tx(t, "backtest.diff", "chênh lệch")} ${result.segments.oosVsInSample.netReturnDiffPp.toFixed(2)} ${tx(t, "backtest.diffPoints", "điểm")}`}
              </p>
              {result.segments.excludedTrades > 0 && (
                <p className="gp-alert-note">
                  {result.segments.excludedTrades}{" "}
                  {tx(
                    t,
                    "backtest.excludedNote",
                    "lệnh thoát trong 600 nến warm-up không tính vào đoạn nào.",
                  )}
                </p>
              )}
              {result.segments.train.moneyNote && (
                <p className="gp-alert-note">{result.segments.train.moneyNote}</p>
              )}
            </>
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
              {tx(t, "backtest.wfPending", "chưa chạy fold (cần dữ liệu live, bước 9).")}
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
                      <td>{tr.exitReason ?? "—"}</td>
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
      <p className="gp-disclaimer">{tx(t, "disclaimer", "Không phải khuyến nghị đầu tư.")}</p>
    </div>
  );
}
