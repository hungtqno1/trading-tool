import { useEffect, useRef } from "react";
import type { IChartApi, MouseEventParams } from "lightweight-charts";
import { useAppStore } from "../store.js";
import { ChartCell, safeSetCrosshairPosition } from "./ChartCell.js";
import { ErrorBoundary } from "./ErrorBoundary.js";
import { IndicatorLibrary } from "./IndicatorLibrary.js";
import { IndicatorSettings } from "./IndicatorSettings.js";
import { getAllCharts } from "./chart-registry.js";
import "./chart.css";

/**
 * Nhom B — ChartArea (GD3, dac ta muc 6): luoi cell theo layout, click cell
 * de active, dong bo crosshair giua cac cell (moi cell tu dong bo main <->
 * pane cua no trong ChartCell; setCrosshairPosition kich hoat lai handler
 * crosshair cua cell dich nen pane cung duoc dong bo).
 */

function priceFromParam(param: MouseEventParams): number | null {
  for (const value of param.seriesData.values()) {
    if ("close" in value && typeof value.close === "number") return value.close;
    if ("value" in value && typeof value.value === "number") return value.value;
  }
  return null;
}

export function ChartArea() {
  const layout = useAppStore((s) => s.layout);
  const cells = useAppStore((s) => s.cells);
  const activeCellId = useAppStore((s) => s.activeCellId);
  const setActiveCell = useAppStore((s) => s.setActiveCell);
  const syncGuardRef = useRef(false);

  const visibleCells = cells.slice(0, layout);

  // Dong bo crosshair giua cac cell: dang ky lai khi danh sach cell doi.
  useEffect(() => {
    const subscribed: { chart: IChartApi; handler: (param: MouseEventParams) => void }[] = [];
    for (const api of getAllCharts()) {
      const handler = (param: MouseEventParams): void => {
        if (syncGuardRef.current) return;
        // v5.3 khong co clearCrosshair(): khi chuot roi khoi chart thi chi
        // dung dong bo (crosshair tren chart khac tu bien mat khi chuot roi khoi no).
        if (param.point === undefined) return;
        if (param.time === undefined) return;
        const price = priceFromParam(param);
        if (price === null) return;
        syncGuardRef.current = true;
        try {
          for (const other of getAllCharts()) {
            if (other.chart === api.chart) continue;
            safeSetCrosshairPosition(other.chart, price, param.time, other.mainSeries);
          }
        } finally {
          syncGuardRef.current = false;
        }
      };
      api.chart.subscribeCrosshairMove(handler);
      subscribed.push({ chart: api.chart, handler });
    }
    return () => {
      for (const { chart, handler } of subscribed) {
        try {
          chart.unsubscribeCrosshairMove(handler);
        } catch {
          /* chart co the da bi huy */
        }
      }
    };
  }, [visibleCells.map((c) => c.id).join(","), layout]);

  return (
    <>
      <div className={`chart-grid layout-${layout}`}>
        {visibleCells.map((cell) => (
          <div
            key={cell.id}
            className={`chart-cell-wrap${cell.id === activeCellId ? " active" : ""}`}
            onClick={() => setActiveCell(cell.id)}
          >
            {/* Phong thu man hinh den: loi render 1 o khong den ca app;
                doi ma/khung/chi bao (resetKey) tu ve lai o do. */}
            <ErrorBoundary
              boundary="chart-cell"
              resetKey={`${cell.id}|${cell.symbol}|${cell.timeframe}|${cell.indicators
                .map((i) => i.instanceId)
                .join(",")}`}
            >
              <ChartCell cell={cell} />
            </ErrorBoundary>
          </div>
        ))}
      </div>
      <IndicatorLibrary />
      <IndicatorSettings />
    </>
  );
}
