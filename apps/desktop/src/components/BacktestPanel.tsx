import { useMemo, useState } from "react";
import { createTrendMomentumRules } from "@goldpulse/alerts";
import type { AlertRule } from "@goldpulse/alerts";
import { BacktestRunner, toCSV } from "@goldpulse/backtest";
import type { BacktestResult } from "@goldpulse/backtest";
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
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ result: BacktestResult; rule: AlertRule } | null>(null);

  const selected = options.find((o) => o.id === (selectedId || options[0]?.id)) ?? options[0];

  async function handleRun(): Promise<void> {
    if (!selected) return;
    const from = new Date(fromInput).getTime();
    const to = new Date(toInput).getTime();
    if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) {
      setError(tx(t, "backtest.invalidRange", "Khoảng thời gian không hợp lệ (từ ≤ đến)."));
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
      setResult({ result: r, rule: selected.rule });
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
