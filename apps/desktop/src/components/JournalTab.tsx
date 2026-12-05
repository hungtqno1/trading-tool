/**
 * Tab Nhật ký giao dịch (Journal) — GD8 S2 (R3 §6.4).
 *
 * Thong ke LUON tinh rieng Paper / Live (store da tinh san statsPaper /
 * statsLive tu computeJournalStats + filterTrades) — KHONG co lua chon
 * "gop", khong bao gio hien PnL gop 2 mode. Khong props.
 */
import { useMemo, useState } from "react";
import { useAppStore } from "../store.js";
import { useExecutionStore, journalTradesToCsv } from "../engine/executionStore.js";
import { latestLosingPaperTrade, paperLossStreak } from "@goldpulse/onboarding";
import { useT } from "../i18n.js";
import {
  formatDateTime,
  formatPct,
  formatPrice,
  formatProfitFactor,
  formatUsd,
  sideLabel,
} from "./execution-format.js";

function fillTemplate(template: string, vars: Record<string, string>): string {
  let out = template;
  for (const [key, value] of Object.entries(vars)) {
    out = out.replaceAll(`{${key}}`, value);
  }
  return out;
}

type ModeFilter = "PAPER" | "LIVE";

function downloadCsv(csv: string, filename: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function JournalTab() {
  const t = useT();
  const language = useAppStore((s) => s.language);
  const journalTrades = useExecutionStore((s) => s.journalTrades);
  const statsPaper = useExecutionStore((s) => s.statsPaper);
  const statsLive = useExecutionStore((s) => s.statsLive);
  const [filter, setFilter] = useState<ModeFilter>("PAPER");

  // V11-6 muc 1: dong nhac theo trang thai Paper (chi che do Paper).
  // latestLoss chi hien khi co pnlR (khong bia R khi khong co riskAmount);
  // streak chi hien tu 2 lenh thua lien tiep tro len.
  const latestLoss = useMemo(() => latestLosingPaperTrade(journalTrades), [journalTrades]);
  const lossStreak = useMemo(() => paperLossStreak(journalTrades), [journalTrades]);
  const lossR =
    latestLoss === null || latestLoss.pnlR === null
      ? null
      : Math.abs(latestLoss.pnlR).toLocaleString(language === "vi" ? "vi-VN" : "en-US", {
          maximumFractionDigits: 2,
        });

  const stats = filter === "PAPER" ? statsPaper : statsLive;
  const shownTrades = useMemo(
    () =>
      journalTrades
        .filter((trade) => (filter === "PAPER" ? trade.isPaper : !trade.isPaper))
        .slice()
        .sort((a, b) => (b.exitTs ?? b.entryTs) - (a.exitTs ?? a.entryTs)),
    [journalTrades, filter],
  );

  function handleExportCsv(): void {
    const filename = filter === "PAPER" ? "journal-paper.csv" : "journal-live.csv";
    downloadCsv(journalTradesToCsv(shownTrades), filename);
  }

  return (
    <div className="gp-alerts">
      <div className="gp-alert-head">
        <strong>Nhật ký giao dịch</strong>
        <label className="gp-alert-sound">
          Chế độ
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as ModeFilter)}
            aria-label="Lọc nhật ký theo chế độ"
          >
            <option value="PAPER">Paper</option>
            <option value="LIVE">Live</option>
          </select>
        </label>
      </div>

      <div className="gp-alert-section">
        Thống kê — {filter === "PAPER" ? "Paper (giả lập)" : "Live (tiền thật)"}
      </div>
      <div className="gp-alert-row-card">
        <div className="gp-alert-row">
          <span>
            Số lệnh: <strong>{stats.count}</strong>
          </span>
          <span>
            Thắng: <strong>{stats.wins}</strong>
          </span>
          <span>
            Thua: <strong>{stats.losses}</strong>
          </span>
          <span>
            Win rate: <strong>{formatPct(stats.winRate)}</strong>
          </span>
        </div>
        <div className="gp-alert-row">
          <span>
            Profit factor: <strong>{formatProfitFactor(stats.profitFactor)}</strong>
          </span>
          <span>
            Tổng PnL: <strong>{formatUsd(stats.totalPnl)}</strong>
          </span>
          <span>
            Tổng PnL (R): <strong>{stats.totalPnlR.toFixed(2)} R</strong>
          </span>
        </div>
        <div className="gp-alert-row">
          <span>
            Lệnh thắng TB: <strong>{formatUsd(stats.avgWin)}</strong>
          </span>
          <span>
            Lệnh thua TB: <strong>{formatUsd(stats.avgLoss)}</strong>
          </span>
        </div>
      </div>
      <p className="gp-alert-note">
        Thống kê chỉ tính riêng chế độ {filter === "PAPER" ? "Paper" : "Live"} — không gộp PnL Paper
        với Live.
      </p>
      {filter === "PAPER" && latestLoss !== null && lossR !== null && (
        <p className="gp-alert-note">
          {latestLoss.followedPlan === false
            ? fillTemplate(t("empty.paperLossOffPlan"), {
                r: lossR,
                detail: t("empty.paperLossOffPlanDetail"),
              })
            : fillTemplate(t("empty.paperLossFollowed"), { r: lossR })}
        </p>
      )}
      {filter === "PAPER" && lossStreak >= 2 && (
        <p className="gp-alert-note">
          {fillTemplate(t("empty.paperStreak"), { n: String(lossStreak) })}
        </p>
      )}

      <div className="gp-alert-actions">
        <button onClick={handleExportCsv}>Xuất CSV</button>
      </div>

      {shownTrades.length === 0 ? (
        <p>Chưa có giao dịch nào đã đóng ở chế độ này.</p>
      ) : (
        <table className="gp-stats-table">
          <thead>
            <tr>
              <th>Ngày giờ đóng</th>
              <th>Mã</th>
              <th>Hướng</th>
              <th>Giá vào</th>
              <th>Giá ra</th>
              <th>Khối lượng</th>
              <th>PnL</th>
              <th>PnL (R)</th>
              <th>SL / TP</th>
              <th>Quy tắc</th>
              <th>Phí</th>
              <th>Theo plan</th>
              <th>Quyết định</th>
            </tr>
          </thead>
          <tbody>
            {shownTrades.map((trade) => (
              <tr key={trade.id}>
                <td>{formatDateTime(trade.exitTs ?? trade.entryTs)}</td>
                <td>
                  {trade.symbol}
                  {trade.isAdminTest && <span className="gp-alert-state"> (admin test)</span>}
                  {/* V11-3b (D-37): lenh Paper tren ma demo ghi nhan DEMO. */}
                  {trade.note === "DEMO" && <span className="gp-alert-state"> DEMO</span>}
                </td>
                <td>{sideLabel(trade.side)}</td>
                <td>{formatPrice(trade.entryPrice)}</td>
                <td>{formatPrice(trade.exitPrice)}</td>
                <td>{trade.volume}</td>
                <td
                  style={{
                    color:
                      trade.pnl === null ? undefined : trade.pnl >= 0 ? "var(--up)" : "var(--down)",
                  }}
                >
                  {formatUsd(trade.pnl)}
                </td>
                <td>{trade.pnlR !== null ? `${trade.pnlR.toFixed(2)} R` : "—"}</td>
                <td>
                  {formatPrice(trade.sl)} / {formatPrice(trade.tp)}
                </td>
                <td>{trade.ruleId ?? "—"}</td>
                {/* V11-5 §8.2–§8.3 (buoc 9): phi + tuan thu plan + quyet dinh goc. */}
                <td
                  title={
                    trade.costs === null || trade.costs === undefined
                      ? undefined
                      : `Spread ${trade.costs.spread} · Trượt giá ${trade.costs.slippage} · Phí ${trade.costs.fee}`
                  }
                >
                  {formatUsd(trade.fees)}
                </td>
                <td>
                  {trade.followedPlan === null || trade.followedPlan === undefined
                    ? "—"
                    : trade.followedPlan
                      ? "Có"
                      : "Không"}
                </td>
                <td title={trade.decisionId ?? undefined}>
                  {trade.decisionId === null || trade.decisionId === undefined
                    ? "—"
                    : trade.decisionId.length > 24
                      ? `${trade.decisionId.slice(0, 24)}…`
                      : trade.decisionId}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="gp-disclaimer">Không phải khuyến nghị đầu tư.</p>
    </div>
  );
}
