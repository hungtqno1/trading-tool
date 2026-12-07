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

/**
 * Nhan qua useT(); key chua co trong dictionary cua nhom A thi dung
 * tieng Viet truc tiep (fallback) — danh sach key xem bao cao nhom D.
 */
function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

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
        <strong>{tx(t, "journal.title", "Nhật ký giao dịch")}</strong>
        <label className="gp-alert-sound">
          {tx(t, "journal.mode", "Chế độ")}
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as ModeFilter)}
            aria-label={tx(t, "journal.modeFilterAria", "Lọc nhật ký theo chế độ")}
          >
            <option value="PAPER">Paper</option>
            <option value="LIVE">Live</option>
          </select>
        </label>
      </div>

      <div className="gp-alert-section">
        {tx(t, "journal.statsTitle", "Thống kê")} —{" "}
        {filter === "PAPER"
          ? tx(t, "journal.statsPaper", "Paper (giả lập)")
          : tx(t, "journal.statsLive", "Live (tiền thật)")}
      </div>
      <div className="gp-alert-row-card">
        <div className="gp-alert-row">
          <span>
            {tx(t, "journal.statTrades", "Số lệnh:")} <strong>{stats.count}</strong>
          </span>
          <span>
            {tx(t, "journal.statWins", "Thắng:")} <strong>{stats.wins}</strong>
          </span>
          <span>
            {tx(t, "journal.statLosses", "Thua:")} <strong>{stats.losses}</strong>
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
            {tx(t, "journal.statTotalPnl", "Tổng PnL:")}{" "}
            <strong>{formatUsd(stats.totalPnl)}</strong>
          </span>
          <span>
            {tx(t, "journal.statTotalPnlR", "Tổng PnL (R):")}{" "}
            <strong>{stats.totalPnlR.toFixed(2)} R</strong>
          </span>
        </div>
        <div className="gp-alert-row">
          <span>
            {tx(t, "journal.statAvgWin", "Lệnh thắng TB:")}{" "}
            <strong>{formatUsd(stats.avgWin)}</strong>
          </span>
          <span>
            {tx(t, "journal.statAvgLoss", "Lệnh thua TB:")}{" "}
            <strong>{formatUsd(stats.avgLoss)}</strong>
          </span>
        </div>
      </div>
      <p className="gp-alert-note">
        {fillTemplate(
          tx(
            t,
            "journal.statsNote",
            "Thống kê chỉ tính riêng chế độ {mode} — không gộp PnL Paper với Live.",
          ),
          { mode: filter === "PAPER" ? "Paper" : "Live" },
        )}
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
        <button onClick={handleExportCsv}>{tx(t, "journal.exportCsv", "Xuất CSV")}</button>
      </div>

      {shownTrades.length === 0 ? (
        <p>{tx(t, "journal.empty", "Chưa có giao dịch nào đã đóng ở chế độ này.")}</p>
      ) : (
        <table className="gp-stats-table">
          <thead>
            <tr>
              <th>{tx(t, "journal.colClosedAt", "Ngày giờ đóng")}</th>
              <th>{tx(t, "journal.colSymbol", "Mã")}</th>
              <th>{tx(t, "journal.colSide", "Hướng")}</th>
              <th>{tx(t, "journal.colEntry", "Giá vào")}</th>
              <th>{tx(t, "journal.colExit", "Giá ra")}</th>
              <th>{tx(t, "journal.colVolume", "Khối lượng")}</th>
              <th>PnL</th>
              <th>PnL (R)</th>
              <th>SL / TP</th>
              <th>{tx(t, "journal.colRule", "Quy tắc")}</th>
              <th>{tx(t, "journal.colFee", "Phí")}</th>
              <th>{tx(t, "journal.colFollowedPlan", "Theo plan")}</th>
              <th>{tx(t, "journal.colDecision", "Quyết định")}</th>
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
                <td>{sideLabel(trade.side, language)}</td>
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
                      : fillTemplate(
                          tx(
                            t,
                            "journal.costTooltip",
                            "Spread {spread} · Trượt giá {slippage} · Phí {fee}",
                          ),
                          {
                            spread: String(trade.costs.spread),
                            slippage: String(trade.costs.slippage),
                            fee: String(trade.costs.fee),
                          },
                        )
                  }
                >
                  {formatUsd(trade.fees)}
                </td>
                <td>
                  {trade.followedPlan === null || trade.followedPlan === undefined
                    ? "—"
                    : trade.followedPlan
                      ? tx(t, "journal.yes", "Có")
                      : tx(t, "journal.no", "Không")}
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
      <p className="gp-disclaimer">{tx(t, "disclaimer", "Không phải khuyến nghị đầu tư.")}</p>
    </div>
  );
}
