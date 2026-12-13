import type { PlanStatsView } from "../engine/plan-overlay-view.js";
import { useT } from "../i18n.js";

/**
 * Bang thong ke cham muc Trade Plan (TPO §6.1/§6.3, D-TPO-05/06/08).
 * Component DOM — dat tuyet doi goc phai duoi trong khung cell bieu do
 * (ChartCell), khong che thang gia. CHI DOC view-model (PlanStatsView
 * do engine xay tu DB) — khong cham Hub, khong tinh lai.
 *
 * - Tieu de "TỶ LỆ CHẠM MỨC" (khong bao gio "WIN RATE" / "ty le thang").
 * - % tren TOTAL (da phan dinh); TOTAL < 10 -> % hien "—" + dong
 *   "chua du mau". Khong hien P&L hay con so tien nao.
 * - So lieu on dinh, khong doi khi cuon/zoom (tinh tu DB, §6.4).
 */

const ROW_COLORS = {
  tp1: "#2962FF",
  tp2: "#FF6D00",
  tp3: "#00C853",
  sl: "#F23645",
} as const;

function fill(template: string, values: Record<string, string>): string {
  let out = template;
  for (const [key, value] of Object.entries(values)) {
    out = out.split(`{${key}}`).join(value);
  }
  return out;
}

function pctText(pct: number | null): string {
  return pct === null ? "—" : `${pct}%`;
}

export function PlanStatsPanel({ view }: { view: PlanStatsView | null }): JSX.Element {
  const t = useT();
  if (view === null) {
    return (
      <div className="plan-stats-panel" data-testid="plan-stats-panel">
        <div className="plan-stats-title" title={t("decision.planTip.hitRate")}>★ {t("planStats.title")} ★</div>
        <div className="plan-stats-empty">{t("planStats.empty")}</div>
      </div>
    );
  }
  const s = view.stats;
  return (
    <div className="plan-stats-panel" data-testid="plan-stats-panel">
      <div className="plan-stats-title" title={t("decision.planTip.hitRate")}>★ {t("planStats.title")} ★</div>
      <div className="plan-stats-total">
        {t("planStats.total")} | {s.total}
      </div>
      <div className="plan-stats-row" style={{ color: ROW_COLORS.tp1 }}>
        <span>↗ TP1</span>
        <span>{s.tp1}</span>
        <span>{pctText(s.tp1Pct)}</span>
      </div>
      <div className="plan-stats-row" style={{ color: ROW_COLORS.tp2 }}>
        <span>↗ TP2</span>
        <span>{s.tp2}</span>
        <span>{pctText(s.tp2Pct)}</span>
      </div>
      <div className="plan-stats-row" style={{ color: ROW_COLORS.tp3 }}>
        <span>↗ TP3</span>
        <span>{s.tp3}</span>
        <span>{pctText(s.tp3Pct)}</span>
      </div>
      <div className="plan-stats-row" style={{ color: ROW_COLORS.sl }}>
        <span>↘ SL</span>
        <span>{s.sl}</span>
        <span>{pctText(s.slPct)}</span>
      </div>
      <div className="plan-stats-result">
        {t("planStats.resultTp1")} {s.tp1} {pctText(s.tp1Pct)}
      </div>
      <div className="plan-stats-subtext">{t("planStats.subtext")}</div>
      {!s.showPct ? <div className="plan-stats-not-enough">{t("planStats.notEnough")}</div> : null}
      <div className="plan-stats-sample">
        {fill(t("planStats.sample"), {
          n: String(s.sampleCount),
          symbol: view.symbol,
          tf: view.timeframe,
          date: view.sampleFromDate,
        })}
      </div>
      <div className="plan-stats-running">
        {fill(t("planStats.runningCancelled"), {
          a: String(s.running),
          b: String(s.cancelled),
        })}
        {s.legacyTp3Count > 0
          ? ` · ${fill(t("planStats.legacyTp3"), { n: String(s.legacyTp3Count) })}`
          : ""}
      </div>
    </div>
  );
}
