import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
} from "lightweight-charts";
import type {
  BarData,
  CustomData,
  HistogramData,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  ISeriesMarkersPluginApi,
  LineData,
  LogicalRange,
  MouseEventParams,
  SeriesMarker,
  Time,
  UTCTimestamp,
  WhitespaceData,
} from "lightweight-charts";
import type { Candle } from "@goldpulse/core";
import { candleVolumeKind, timeframeToMs, toHeikinAshi, volumeKindLabel } from "@goldpulse/core";
import { createIndicatorEngine, getDef, getIndicator } from "@goldpulse/indicators";
import type { IndicatorEngine, IndicatorSeriesPoint } from "@goldpulse/indicators";
import { useAppStore } from "../store.js";
import type { ActiveIndicator, CandleType, ChartCellState } from "../store.js";
import { getEngine } from "../engine/engine.js";
import type { EngineHandle } from "../engine/engine.js";
import {
  buildPlanPriceLines,
  syncPlanPriceLines,
  toSeriesMarker,
  type PlanPriceLineSpec,
} from "../engine/plan-overlay-view.js";
import { PlanStatsPanel } from "./PlanStatsPanel.js";
import {
  createChartApi,
  registerCellPanes,
  registerChart,
  setLastCrosshairPrice,
  unregisterChart,
} from "./chart-registry.js";
import type { MainSeriesApi } from "./chart-registry.js";
import { DrawingsOverlay } from "../drawings/DrawingsOverlay.js";
import "./chart.css";

/**
 * Nhom B — ChartCell (GD3, dac ta muc 6).
 *
 * 1 chart chinh + toi da 3 chart pane rieng (Lightweight Charts v5 khong
 * co pane trong 1 chart); dong bo timeScale + crosshair giua cac instance
 * trong cell bang co chan vong lap. Chi bao luon tinh tren nen goc, khong
 * tinh lai khi doi kieu nen.
 *
 * Hieu nang (tich hop GD3): chi bao chay qua IndicatorEngine tang dan
 * (packages/indicators/src/series.ts) — moi tick chi advance() diem moi va
 * series.update() diem cuoi, khong tinh lai toan bo chuoi; nen chinh cung
 * chi update() nen cuoi. Duong cau truc (doi chi bao/params/ma/khung) moi
 * setData lai toan bo.
 *
 * Phu thuoc nhom A/C (chua co luc viet file nay): store.ts theo dac ta
 * muc 1, engine/engine.ts, packages/indicators/src/series.ts
 * (computeIndicatorSeries — nhom A can export qua @goldpulse/indicators),
 * packages/core/src/heikin-ashi.ts (toHeikinAshi),
 * drawings/DrawingsOverlay.tsx (nhom C).
 */

/** Bang mau chi bao — giong bang mau store dung o addIndicator (dac ta muc 1). */
export const INDICATOR_COLORS: readonly string[] = [
  "#2962FF",
  "#FF6D00",
  "#00B8D9",
  "#FFAB00",
  "#7C4DFF",
  "#00C853",
  "#FF5252",
  "#00BFA5",
  "#FFD740",
  "#2979FF",
];

const UP_COLOR = "#26A69A";
const DOWN_COLOR = "#EF5350";
const MAX_PANES = 3;
const DEFAULT_PANE_HEIGHT = 140;
const MIN_PANE_HEIGHT = 60;
const MAX_PANE_HEIGHT = 420;

/** Box vung cung–cau truyen cho DrawingsOverlay (dac ta muc 7, thoi gian ms). */
export interface ObBox {
  top: number;
  bottom: number;
  fromTime: number;
  toTime: number;
  side: "buy" | "sell";
}

type IndicatorSeriesApi = ISeriesApi<"Line"> | ISeriesApi<"Histogram">;

function toTime(ms: number): UTCTimestamp {
  return Math.floor(ms / 1000) as UTCTimestamp;
}

function formatNumber(v: number): string {
  return Number(v.toFixed(4)).toString();
}

function formatCountdown(totalSeconds: number, longFormat: boolean): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hh = String(Math.floor(s / 3600)).padStart(2, "0");
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return longFormat ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Gio HH:MM (UTC) cua moc ms. */
function formatUtcHHMM(ms: number): string {
  return new Date(ms).toISOString().slice(11, 16);
}

/** Mau cua output thu j: output 0 dung mau cua instance, cac output sau xoay bang mau. */
function outputColor(inst: ActiveIndicator, outputIndex: number): string {
  if (outputIndex === 0) return inst.color;
  const base = INDICATOR_COLORS.indexOf(inst.color);
  const start = base < 0 ? outputIndex : base + outputIndex;
  return INDICATOR_COLORS[start % INDICATOR_COLORS.length] ?? inst.color;
}

/** Lam mo mau hex #RRGGBB (them alpha) — dung cho Pivot. */
function faded(color: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(color) ? `${color}99` : color;
}

function priceFromSeriesData(
  value: BarData | LineData | HistogramData | CustomData | undefined,
): number | null {
  if (value === undefined) return null;
  if ("close" in value && typeof value.close === "number") return value.close;
  if ("value" in value && typeof value.value === "number") return value.value;
  return null;
}

/** LineData, bo qua null bang WhitespaceData de duong dut doan. */
export function toLineData(
  points: readonly IndicatorSeriesPoint[],
  key: string,
): (LineData<Time> | WhitespaceData<Time>)[] {
  return points.map((p) => {
    const v = p.values[key];
    return v === null || v === undefined
      ? { time: toTime(p.time) }
      : { time: toTime(p.time), value: v };
  });
}

export function toHistogramData(
  points: readonly IndicatorSeriesPoint[],
  key: string,
): HistogramData<Time>[] {
  const out: HistogramData<Time>[] = [];
  for (const p of points) {
    const v = p.values[key];
    if (v !== null && v !== undefined) out.push({ time: toTime(p.time), value: v });
  }
  return out;
}

/**
 * Dong bo crosshair an toan: lightweight-charts nem "Value is null"
 * khi series neo (anchor) khong co diem gia tri nao — vd. pane Volume
 * tren vang Live (volumeKind unknown/none -> moi diem null -> histogram
 * rong, duong SMA toan whitespace). Dong bo crosshair chi la hien thi
 * phu: loi o day khong duoc phep lam sap cell (ErrorBoundary). Tra
 * false khi bo qua.
 */
export function safeSetCrosshairPosition(
  chart: IChartApi,
  price: number,
  time: Time,
  series: ISeriesApi<"Line"> | ISeriesApi<"Histogram"> | ISeriesApi<"Candlestick">,
): boolean {
  try {
    chart.setCrosshairPosition(price, time, series);
    return true;
  } catch {
    return false;
  }
}

/**
 * HOTFIX #3 — Quyet dinh nap lai toan bo series o duong tick.
 * Chi reload khi engine reset THAT do lich su bi patch/thay: luc do
 * advance() tra toan bo chuoi nen setData an toan. Diem chay (cung moc
 * thoi gian voi diem cuoi da xu ly) hoac nen moi dong thi chi update()
 * tung diem. PHAI dung `<` nghiem ngat: diem chay co cung moc voi diem
 * cuoi da xu ly nen `<=` nhan nham no thanh reset, setData chi 1 diem
 * lam ca duong chi bao bien mat khoi chart ngay sau tick ke tiep (Bug 2:
 * them xong thay ve roi tu bien mat).
 */
export function tickNeedsReload(
  firstPointTime: number,
  lastProcessedTime: number,
  lastSeriesTime: number,
): boolean {
  return firstPointTime < lastProcessedTime || firstPointTime < lastSeriesTime;
}

/**
 * Xay marker PSAR (tron, inBar) + SuperTrend (mui ten khi dir doi chieu).
 * dir: 1 = xu huong tang (mui ten len duoi nen), -1 = giam (mui ten xuong tren nen).
 */
function buildMarkers(
  points: readonly IndicatorSeriesPoint[],
  defId: string,
  color: string,
): SeriesMarker<Time>[] {
  const markers: SeriesMarker<Time>[] = [];
  if (defId === "psar") {
    for (const p of points) {
      const v = p.values["value"];
      if (v !== null && v !== undefined) {
        markers.push({
          time: toTime(p.time),
          position: "inBar",
          color,
          shape: "circle",
          price: v,
        });
      }
    }
    return markers;
  }
  if (defId === "supertrend") {
    let prevDir: number | null = null;
    for (const p of points) {
      const dir = p.values["dir"];
      if (dir === null || dir === undefined) continue;
      if (prevDir !== null && dir !== prevDir) {
        markers.push({
          time: toTime(p.time),
          position: dir === 1 ? "belowBar" : "aboveBar",
          color: dir === 1 ? UP_COLOR : DOWN_COLOR,
          shape: dir === 1 ? "arrowUp" : "arrowDown",
          text: dir === 1 ? "▲" : "▼",
        });
      }
      prevDir = dir;
    }
  }
  return markers;
}

/** Trang thai may box Order Block — cho phep nap tung diem thay vi quet lai toan bo. */
interface ObSideState {
  top: number;
  bottom: number;
  from: number;
}
interface ObState {
  buy: ObSideState | null;
  sell: ObSideState | null;
  boxes: ObBox[];
  /** Snapshot truoc khi nap diem tam (nen dang chay) — de rollback o tick sau. */
  snapshot: { buy: ObSideState | null; sell: ObSideState | null; boxesLength: number } | null;
}

function createObState(): ObState {
  return { buy: null, sell: null, boxes: [], snapshot: null };
}

/** Nap 1 diem (dong hoac tam) vao may box — 1 buoc cua vong lap buildObBoxes cu. */
function feedObPoint(state: ObState, p: IndicatorSeriesPoint): void {
  const closeBox = (open: ObSideState | null, side: "buy" | "sell", to: number): void => {
    if (open !== null && to > open.from) {
      state.boxes.push({
        top: open.top,
        bottom: open.bottom,
        fromTime: open.from,
        toTime: to,
        side,
      });
    }
  };
  const buyTop = p.values["buyTop"];
  const buyBottom = p.values["buyBottom"];
  const sellTop = p.values["sellTop"];
  const sellBottom = p.values["sellBottom"];
  if (buyTop !== null && buyTop !== undefined && buyBottom !== null && buyBottom !== undefined) {
    if (state.buy === null || state.buy.top !== buyTop || state.buy.bottom !== buyBottom) {
      closeBox(state.buy, "buy", p.time);
      state.buy = { top: buyTop, bottom: buyBottom, from: p.time };
    }
  } else if (state.buy !== null) {
    closeBox(state.buy, "buy", p.time);
    state.buy = null;
  }
  if (
    sellTop !== null &&
    sellTop !== undefined &&
    sellBottom !== null &&
    sellBottom !== undefined
  ) {
    if (state.sell === null || state.sell.top !== sellTop || state.sell.bottom !== sellBottom) {
      closeBox(state.sell, "sell", p.time);
      state.sell = { top: sellTop, bottom: sellBottom, from: p.time };
    }
  } else if (state.sell !== null) {
    closeBox(state.sell, "sell", p.time);
    state.sell = null;
  }
}

/** Box de hien thi: box da dong + box dang mo dong o moc lastTimeMs (khong sua state). */
function obDisplayBoxes(state: ObState, lastTimeMs: number): ObBox[] {
  const out = [...state.boxes];
  if (state.buy !== null && lastTimeMs > state.buy.from) {
    out.push({
      top: state.buy.top,
      bottom: state.buy.bottom,
      fromTime: state.buy.from,
      toTime: lastTimeMs,
      side: "buy",
    });
  }
  if (state.sell !== null && lastTimeMs > state.sell.from) {
    out.push({
      top: state.sell.top,
      bottom: state.sell.bottom,
      fromTime: state.sell.from,
      toTime: lastTimeMs,
      side: "sell",
    });
  }
  return out;
}

/**
 * Cap nhat marker PSAR/SuperTrend theo diem moi (tang dan).
 * - PSAR: 1 marker / nen; diem cung moc thoi gian thi ghi de gia (nen dang chay).
 * - SuperTrend: chi them mui ten khi dir doi chieu; marker cua nen dang chay
 *   la tam (provisional) — xoa neu dir doi lai truoc khi dong nen.
 * - Neu points bat dau tu moc <= marker cuoi (engine reset sau patch) thi
 *   xay lai toan bo marker tu points (luc nay points la toan bo lich su).
 */
function applyMarkerPoints(
  instId: string,
  defId: string,
  color: string,
  points: readonly IndicatorSeriesPoint[],
  committedThrough: number,
  markersMap: Map<string, SeriesMarker<Time>[]>,
  lastDirMap: Map<string, number>,
  provisionalMap: Map<string, boolean>,
): void {
  if (points.length === 0) return;
  const existing = markersMap.get(instId);
  const lastMarker =
    existing !== undefined && existing.length > 0 ? existing[existing.length - 1] : undefined;
  const firstTime = points[0]?.time;
  if (
    existing === undefined ||
    (firstTime !== undefined &&
      lastMarker !== undefined &&
      firstTime <= (lastMarker.time as number) * 1000)
  ) {
    // Reset: xay lai toan bo.
    markersMap.set(instId, buildMarkers(points, defId, color));
    let lastDir: number | null = null;
    for (const p of points) {
      if (p.time > committedThrough) break;
      const d = p.values["dir"];
      if (d !== null && d !== undefined) lastDir = d;
    }
    if (lastDir !== null) lastDirMap.set(instId, lastDir);
    else lastDirMap.delete(instId);
    provisionalMap.delete(instId);
    return;
  }
  const markers = existing;
  let lastDir = lastDirMap.get(instId) ?? null;
  for (const p of points) {
    const t = toTime(p.time);
    const isCommitted = p.time <= committedThrough;
    if (defId === "psar") {
      const v = p.values["value"];
      if (v === null || v === undefined) continue;
      const last = markers[markers.length - 1];
      if (last !== undefined && last.time === t) {
        last.price = v;
      } else if (last === undefined || (last.time as number) < t) {
        markers.push({ time: t, position: "inBar", color, shape: "circle", price: v });
      }
    } else if (defId === "supertrend") {
      const dir = p.values["dir"];
      if (dir === null || dir === undefined) continue;
      const last = markers[markers.length - 1];
      const hasProvisional =
        provisionalMap.get(instId) === true && last !== undefined && last.time === t;
      if (!isCommitted) {
        if (lastDir !== null && dir !== lastDir) {
          const marker: SeriesMarker<Time> = {
            time: t,
            position: dir === 1 ? "belowBar" : "aboveBar",
            color: dir === 1 ? UP_COLOR : DOWN_COLOR,
            shape: dir === 1 ? "arrowUp" : "arrowDown",
            text: dir === 1 ? "▲" : "▼",
          };
          if (hasProvisional && last !== undefined) {
            markers[markers.length - 1] = marker;
          } else {
            markers.push(marker);
          }
          provisionalMap.set(instId, true);
        } else if (hasProvisional) {
          markers.pop();
          provisionalMap.set(instId, false);
        }
      } else {
        if (hasProvisional) {
          markers.pop();
          provisionalMap.set(instId, false);
        }
        if (lastDir !== null && dir !== lastDir) {
          markers.push({
            time: t,
            position: dir === 1 ? "belowBar" : "aboveBar",
            color: dir === 1 ? UP_COLOR : DOWN_COLOR,
            shape: dir === 1 ? "arrowUp" : "arrowDown",
            text: dir === 1 ? "▲" : "▼",
          });
        }
        lastDir = dir;
      }
    }
  }
  markersMap.set(instId, markers);
  if (lastDir !== null) lastDirMap.set(instId, lastDir);
}

/** Lay engine an toan: getEngine() throw khi main.tsx (nhom A) chua createEngine(). */
function safeEngine(): EngineHandle | null {
  try {
    return getEngine();
  } catch {
    return null;
  }
}

/** Gom chi bao pane theo thu tu: 2 chi bao dau moi chi bao 1 pane, cac chi bao sau chung pane 3. */
function paneGroups(indicators: readonly ActiveIndicator[]): ActiveIndicator[][] {
  const pane = indicators.filter((i) => getIndicator(i.defId)?.placement === "pane");
  const groups: ActiveIndicator[][] = [[], [], []];
  pane.forEach((inst, idx) => {
    const g = idx < 2 ? idx : 2;
    groups[g]?.push(inst);
  });
  return groups.filter((g) => g.length > 0);
}

function overlayIndicators(indicators: readonly ActiveIndicator[]): ActiveIndicator[] {
  return indicators.filter((i) => getIndicator(i.defId)?.placement === "overlay");
}

export function ChartCell({ cell }: { cell: ChartCellState }) {
  const removeIndicator = useAppStore((s) => s.removeIndicator);
  const toggleIndicatorVisible = useAppStore((s) => s.toggleIndicatorVisible);
  const openIndicatorSettings = useAppStore((s) => s.openIndicatorSettings);
  // V11-3b (spec §2.2–§2.3): nhan nguon theo tung o (DEMO/LIVE).
  const sourceState = useAppStore((s) => s.sourceStates[cell.symbol]);

  const mainWrapRef = useRef<HTMLDivElement | null>(null);
  const paneWrapRefs = useRef<(HTMLDivElement | null)[]>([]);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<MainSeriesApi | null>(null);
  const mainSeriesKindRef = useRef<CandleType | null>(null);
  const paneChartsRef = useRef<(IChartApi | undefined)[]>([]);
  const paneAnchorRef = useRef<Map<number, IndicatorSeriesApi>>(new Map());
  const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const syncGuardRef = useRef(false);
  const tsGuardRef = useRef(false);
  const lastCloseRef = useRef<number | null>(null);
  const lastCandleRef = useRef<Candle | null>(null);
  // Trang thai tang dan cho chi bao — tranh tinh lai toan bo + setData lai moi tick
  // (do duoc: tinh lai 10 chi bao / 1440 nen ~72 ms, vuot khoang tick demo 50 ms).
  const indEnginesRef = useRef(new Map<string, IndicatorEngine>());
  const indSeriesRef = useRef(new Map<string, { chart: IChartApi; series: IndicatorSeriesApi }>());
  const indLastTimeRef = useRef(new Map<string, number>());
  const indLastPointRef = useRef(new Map<string, number>());
  const markersByInstRef = useRef(new Map<string, SeriesMarker<Time>[]>());
  const lastDirRef = useRef(new Map<string, number>());
  /** Marker ke hoach TPO (§5.2–5.3) — gop chung vao syncMarkers, khong plugin rieng. */
  const planMarkersRef = useRef<SeriesMarker<Time>[]>([]);
  /** Price line overlay TPO (§5.1) — key theo muc, giu handle de xoa/cap nhat dung line. */
  const planLinesRef = useRef(new Map<PlanPriceLineSpec["level"], IPriceLine>());
  const provisionalMarkerRef = useRef(new Map<string, boolean>());
  const obRef = useRef<ObState>(createObState());
  const latestValuesRef = useRef<Record<string, string>>({});
  const prevStructureKeyRef = useRef("");
  const prevPaneSignatureRef = useRef("");
  /** Vung zoom (logical range) hien tai — de khoi phuc cho pane moi tao
   *  khi doi so pane (GĐ6, ADR-0025 — ton dong GĐ3). */
  const savedRangeRef = useRef<LogicalRange | null>(null);
  const mainPrevRef = useRef<{
    firstTs: number;
    length: number;
    sumButLast: number;
    last: Candle | null;
  } | null>(null);

  /** Huy toan bo series/engine chi bao (goi khi doi cau truc hoac unmount). */
  const teardownIndicatorSeries = (): void => {
    for (const { chart: c, series } of indSeriesRef.current.values()) {
      try {
        c.removeSeries(series);
      } catch {
        /* chart co the da bi huy */
      }
    }
    indSeriesRef.current.clear();
    indLastTimeRef.current.clear();
    indEnginesRef.current.clear();
    indLastPointRef.current.clear();
    markersByInstRef.current.clear();
    planMarkersRef.current = [];
    planLinesRef.current.clear();
    lastDirRef.current.clear();
    provisionalMarkerRef.current.clear();
    paneAnchorRef.current.clear();
    obRef.current = createObState();
    latestValuesRef.current = {};
    if (markersPluginRef.current !== null) {
      markersPluginRef.current.detach();
      markersPluginRef.current = null;
    }
  };

  /** Ap lai vung zoom da luu cho cac pane (GĐ6, ADR-0025): setData cua
   *  series pane co the reset range ve fit-all, lam mat zoom khi doi
   *  so pane / them-bot chi bao. Main chart khong can — series chinh
   *  chi setData khi doi kieu nen / doi lich su. */
  const restorePaneRanges = (): void => {
    const range = savedRangeRef.current;
    if (range === null) return;
    for (const paneChart of paneChartsRef.current) {
      if (paneChart === undefined) continue;
      try {
        paneChart.timeScale().setVisibleLogicalRange(range);
      } catch {
        /* range khong hop le voi pane nay — giu nguyen */
      }
    }
  };

  /** Dong bo marker len main series (tao plugin neu chua co). */
  const syncMarkers = (): void => {
    const mainSeries = mainSeriesRef.current;
    if (mainSeries === null) return;
    const all: SeriesMarker<Time>[] = [];
    for (const m of markersByInstRef.current.values()) all.push(...m);
    // TPO §5.3: marker ke hoach gop chung mang — khong plugin thu hai.
    all.push(...planMarkersRef.current);
    all.sort((a, b) => (a.time as number) - (b.time as number));
    if (all.length === 0) {
      if (markersPluginRef.current !== null) {
        markersPluginRef.current.detach();
        markersPluginRef.current = null;
      }
      return;
    }
    if (markersPluginRef.current === null) {
      markersPluginRef.current = createSeriesMarkers(mainSeries, all);
    } else {
      markersPluginRef.current.setMarkers(all);
    }
  };

  /**
   * TPO §5.1: dong bo price line overlay theo view-model (chi tao/xoa
   * khi trang thai overlay doi — khong tao lai moi giay). Line ton tai
   * duoc cap nhat tai cho (applyOptions); line thua bi xoa dung handle.
   */
  const syncPlanOverlay = (): void => {
    const mainSeries = mainSeriesRef.current;
    if (mainSeries === null) return;
    const overlay = cell.planOverlay;
    const specs =
      overlay?.plan === null || overlay?.plan === undefined
        ? []
        : buildPlanPriceLines(overlay.plan);
    syncPlanPriceLines(mainSeries, planLinesRef.current, specs);
  };

  // TPO §5/§6: overlay doi (CONFIRM/cham/CANCEL/doi cell) -> ve lai
  // line + marker ke hoach. Engine da bo qua set khi view khong doi.
  useEffect(() => {
    planMarkersRef.current = (cell.planOverlay?.hitMarkers ?? []).map((m) => toSeriesMarker(m));
    syncPlanOverlay();
    syncMarkers();
  }, [cell.planOverlay]);

  // Huy series chi bao khi unmount cell.
  useEffect(() => () => teardownIndicatorSeries(), []);

  const [candles, setCandles] = useState<Candle[]>([]);
  const [countdown, setCountdown] = useState("");
  const [paneHeights, setPaneHeights] = useState<number[]>([
    DEFAULT_PANE_HEIGHT,
    DEFAULT_PANE_HEIGHT,
    DEFAULT_PANE_HEIGHT,
  ]);
  const [obBoxes, setObBoxes] = useState<ObBox[]>([]);
  const [latestValues, setLatestValues] = useState<Record<string, string>>({});
  const [mainSeriesVersion, setMainSeriesVersion] = useState(0);

  const groups = paneGroups(cell.indicators);
  const overlays = overlayIndicators(cell.indicators);
  const lastCandle = candles.length > 0 ? candles[candles.length - 1] : undefined;
  const lastClose = lastCandle === undefined ? null : lastCandle.c;
  lastCloseRef.current = lastClose;
  lastCandleRef.current = lastCandle ?? null;
  // Nhan loai volume cho tieu de pane Volume (V11-2): lay tu nen moi
  // nhat — "Tick volume" cho vang (AllTick), "Khoi luong khop lenh"
  // cho crypto (Binance).
  const volLabel = lastCandle === undefined ? null : volumeKindLabel(candleVolumeKind(lastCandle));

  // --- Tao chart chinh 1 lan (mount) ---
  useEffect(() => {
    const container = mainWrapRef.current;
    if (container === null) return;
    const chart = createChart(container, {
      width: container.clientWidth,
      height: container.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: "#131722" },
        textColor: "#d1d4dc",
      },
      grid: { vertLines: { color: "#1e222d" }, horzLines: { color: "#1e222d" } },
      timeScale: { borderColor: "#2a2e39", timeVisible: true, secondsVisible: false },
      rightPriceScale: { borderColor: "#2a2e39" },
      crosshair: { mode: 0 },
    });
    chartRef.current = chart;

    const resizeObserver = new ResizeObserver(() => {
      chart.applyOptions({ width: container.clientWidth, height: container.clientHeight });
    });
    resizeObserver.observe(container);

    // Mang pane giu nguyen chi so theo nhom (cho undefined) de anchor
    // crosshair theo nhom khong bi lech khi 1 pane bi huy.
    const chartsInCell = (): IChartApi[] => [
      chart,
      ...paneChartsRef.current.filter((c): c is IChartApi => c !== undefined),
    ];
    const forwardCrosshair = (source: IChartApi, param: MouseEventParams): void => {
      // v5.3 khong co clearCrosshair(): khi chuot roi khoi chart thi chi
      // dung dong bo (crosshair tren chart khac tu bien mat khi chuot roi khoi no).
      if (syncGuardRef.current || param.point === undefined) return;
      if (param.time === undefined) return;
      let price: number | null = null;
      for (const v of param.seriesData.values()) {
        price = priceFromSeriesData(v);
        if (price !== null) break;
      }
      price ??= lastCloseRef.current;
      if (price === null) return;
      // Gia con tro cho Alt+A (tich hop GD4): uu tien gia tai toa do Y cua
      // chuot tren main series; khong doi duoc thi dung gia cua nen duoi
      // con tro / gia tick moi nhat (price o tren).
      const cursorPrice = mainSeriesRef.current?.coordinateToPrice(param.point.y) ?? null;
      setLastCrosshairPrice(cell.id, cursorPrice ?? price);
      syncGuardRef.current = true;
      try {
        for (const target of chartsInCell()) {
          if (target === source) continue;
          const anchor =
            target === chart
              ? mainSeriesRef.current
              : paneAnchorRef.current.get(paneChartsRef.current.indexOf(target));
          if (anchor === undefined || anchor === null) continue;
          safeSetCrosshairPosition(target, price, param.time, anchor);
        }
      } finally {
        syncGuardRef.current = false;
      }
    };
    const crosshairHandler = (param: MouseEventParams): void => forwardCrosshair(chart, param);
    chart.subscribeCrosshairMove(crosshairHandler);

    const forwardRange = (source: IChartApi, range: LogicalRange | null): void => {
      if (range !== null) savedRangeRef.current = range;
      if (tsGuardRef.current || range === null) return;
      tsGuardRef.current = true;
      try {
        for (const target of chartsInCell()) {
          if (target === source) continue;
          target.timeScale().setVisibleLogicalRange(range);
        }
      } finally {
        tsGuardRef.current = false;
      }
    };
    const rangeHandler = (range: LogicalRange | null): void => forwardRange(chart, range);
    chart.timeScale().subscribeVisibleLogicalRangeChange(rangeHandler);

    return () => {
      chart.unsubscribeCrosshairMove(crosshairHandler);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(rangeHandler);
      resizeObserver.disconnect();
      markersPluginRef.current = null;
      chart.remove();
      chartRef.current = null;
      mainSeriesRef.current = null;
      mainSeriesKindRef.current = null;
      unregisterChart(cell.id);
    };
  }, []);

  // --- Tao / huy chart pane theo nhom chi bao pane dang hien ---
  const paneSignature = groups
    .map((g) =>
      g
        .filter((i) => i.visible)
        .map((i) => i.instanceId)
        .join(","),
    )
    .join("|");
  useEffect(() => {
    const visibleGroups = groups.map((g) => g.some((i) => i.visible));
    const created: IChartApi[] = [];
    for (let gi = 0; gi < MAX_PANES; gi++) {
      const container = paneWrapRefs.current[gi];
      const needsChart = visibleGroups[gi] === true;
      const existing = paneChartsRef.current[gi];
      if (needsChart && existing === undefined && container !== null && container !== undefined) {
        const paneChart = createChart(container, {
          width: container.clientWidth,
          height: container.clientHeight,
          layout: {
            background: { type: ColorType.Solid, color: "#131722" },
            textColor: "#d1d4dc",
          },
          grid: { vertLines: { color: "#1e222d" }, horzLines: { color: "#1e222d" } },
          timeScale: { borderColor: "#2a2e39", timeVisible: true, secondsVisible: false },
          rightPriceScale: { borderColor: "#2a2e39" },
          crosshair: { mode: 0 },
        });
        const ro = new ResizeObserver(() => {
          paneChart.applyOptions({ width: container.clientWidth, height: container.clientHeight });
        });
        ro.observe(container);
        paneChart.subscribeCrosshairMove((param: MouseEventParams) => {
          if (syncGuardRef.current || param.point === undefined || param.time === undefined) return;
          const time = param.time;
          let price: number | null = null;
          for (const v of param.seriesData.values()) {
            price = priceFromSeriesData(v);
            if (price !== null) break;
          }
          price ??= lastCloseRef.current;
          if (price === null) return;
          syncGuardRef.current = true;
          try {
            const main = chartRef.current;
            if (main !== null && mainSeriesRef.current !== null) {
              safeSetCrosshairPosition(main, price, time, mainSeriesRef.current);
            }
            paneChartsRef.current.forEach((other, oi) => {
              if (other === undefined || other === paneChart) return;
              const anchor = paneAnchorRef.current.get(oi);
              if (anchor !== undefined) safeSetCrosshairPosition(other, price, time, anchor);
            });
          } finally {
            syncGuardRef.current = false;
          }
        });
        paneChart.timeScale().subscribeVisibleLogicalRangeChange((range: LogicalRange | null) => {
          if (range !== null) savedRangeRef.current = range;
          if (tsGuardRef.current || range === null) return;
          tsGuardRef.current = true;
          try {
            const main = chartRef.current;
            if (main !== null) main.timeScale().setVisibleLogicalRange(range);
            for (const other of paneChartsRef.current) {
              if (other === undefined || other === paneChart) continue;
              other.timeScale().setVisibleLogicalRange(range);
            }
          } finally {
            tsGuardRef.current = false;
          }
        });
        // GĐ6 (ADR-0025): pane moi tao ke thua vung zoom hien tai thay vi
        // ve mac dinh (fit all) — giu zoom khi doi so pane. Luc nay pane
        // chua co series nen setData sau do co the reset range; nhanh
        // chi bao (structural) se ap lai lan nua (restorePaneRanges).
        if (savedRangeRef.current !== null) {
          try {
            paneChart.timeScale().setVisibleLogicalRange(savedRangeRef.current);
          } catch {
            /* range khong hop le voi pane moi — giu mac dinh */
          }
        }
        paneChartsRef.current[gi] = paneChart;
        created.push(paneChart);
      } else if (!needsChart && existing !== undefined) {
        existing.remove();
        paneChartsRef.current[gi] = undefined;
        paneAnchorRef.current.delete(gi);
      }
    }
    registerCellPanes(
      cell.id,
      paneChartsRef.current.filter((c): c is IChartApi => c !== undefined),
    );
    return () => {
      for (const c of created) {
        const idx = paneChartsRef.current.indexOf(c);
        if (idx >= 0) {
          c.remove();
          paneChartsRef.current[idx] = undefined;
          paneAnchorRef.current.delete(idx);
        }
      }
      registerCellPanes(
        cell.id,
        paneChartsRef.current.filter((cc): cc is IChartApi => cc !== undefined),
      );
    };
  }, [paneSignature]);

  // --- Nap nen tu engine; doi khung / ma thi nap lai; lang nghe onCandlesChanged ---
  useEffect(() => {
    const load = (): void => {
      const engine = safeEngine();
      if (engine === null) {
        setCandles([]);
        return;
      }
      try {
        void engine.startSymbol(cell.symbol);
        setCandles(engine.candles(cell.symbol, timeframeToMs(cell.timeframe) / 60000));
      } catch {
        setCandles([]);
      }
    };
    load();
    const engine = safeEngine();
    if (engine === null) return undefined;
    const off = engine.onCandlesChanged(load);
    return off;
  }, [cell.symbol, cell.timeframe]);

  // --- Ve nen chinh theo kieu nen (doi kieu nen khong tinh lai chi bao) ---
  // Tang dan: moi tick chi update() nen cuoi (nen moi dong thi update 2 diem:
  // nen vua dong + nen moi); setData lai chi khi doi kieu nen, tao lai series,
  // doi lich su (checksum / do dai / moc dau thay doi) hoac het du lieu.
  useEffect(() => {
    const chart = chartRef.current;
    if (chart === null) return;
    const displayCandles = cell.candleType === "heikin-ashi" ? toHeikinAshi(candles) : candles;
    const setMainData = (series: MainSeriesApi, data: readonly Candle[]): void => {
      if (cell.candleType === "line") {
        (series as ISeriesApi<"Line">).setData(
          data.map((c) => ({ time: toTime(c.ts), value: c.c })),
        );
      } else {
        (series as ISeriesApi<"Candlestick">).setData(
          data.map((c) => ({
            time: toTime(c.ts),
            open: c.o,
            high: c.h,
            low: c.l,
            close: c.c,
          })),
        );
      }
    };
    const updateLastBar = (series: MainSeriesApi, c: Candle): void => {
      if (cell.candleType === "line") {
        (series as ISeriesApi<"Line">).update({ time: toTime(c.ts), value: c.c });
      } else {
        (series as ISeriesApi<"Candlestick">).update({
          time: toTime(c.ts),
          open: c.o,
          high: c.h,
          low: c.l,
          close: c.c,
        });
      }
    };
    /** Checksum tren data[0..endExclusive) — dung phat hien patch lich su. */
    const checksum = (data: readonly Candle[], endExclusive: number): number => {
      let h = 0;
      for (let i = 0; i < endExclusive && i < data.length; i++) {
        const c = data[i];
        if (c === undefined) continue;
        h = (h * 31 + c.ts + Math.round(c.c * 1e4)) % 4294967291;
      }
      return h;
    };
    const storeMainPrev = (data: readonly Candle[]): void => {
      const last = data[data.length - 1] ?? null;
      mainPrevRef.current = {
        firstTs: data[0]?.ts ?? 0,
        length: data.length,
        sumButLast: checksum(data, data.length - 1),
        last,
      };
    };
    if (mainSeriesKindRef.current !== cell.candleType || mainSeriesRef.current === null) {
      if (mainSeriesRef.current !== null) {
        if (markersPluginRef.current !== null) {
          markersPluginRef.current.detach();
          markersPluginRef.current = null;
        }
        // TPO §5.1: series cu bi huy -> handle price line het hieu luc.
        planLinesRef.current.clear();
        planMarkersRef.current = [];
        chart.removeSeries(mainSeriesRef.current);
      }
      if (cell.candleType === "line") {
        mainSeriesRef.current = chart.addSeries(LineSeries, {
          color: "#2962FF",
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: true,
        });
      } else {
        mainSeriesRef.current = chart.addSeries(CandlestickSeries, {
          upColor: UP_COLOR,
          downColor: DOWN_COLOR,
          borderVisible: false,
          wickUpColor: UP_COLOR,
          wickDownColor: DOWN_COLOR,
          priceLineVisible: false,
          lastValueVisible: true,
        });
      }
      mainSeriesKindRef.current = cell.candleType;
      setMainData(mainSeriesRef.current, displayCandles);
      storeMainPrev(displayCandles);
      registerChart(cell.id, createChartApi(chart, mainSeriesRef.current));
      setMainSeriesVersion((v) => v + 1);
      return;
    }
    const series = mainSeriesRef.current;
    if (series === null) return;
    if (displayCandles.length === 0) {
      // Het du lieu (doi ma sang vang live chua co key): xoa series.
      // Hotfix WS (ADR-0050 §6.3): log chart-cleared de lan sau biet
      // du lieu co tung rong khong (chan doan chart trong 04/12).
      safeEngine()?.logDiagnostic("chart-cleared", {
        symbol: cell.symbol,
        timeframe: cell.timeframe,
        prevLength: mainPrevRef.current?.length ?? 0,
      });
      setMainData(series, []);
      mainPrevRef.current = null;
      return;
    }
    const prev = mainPrevRef.current;
    const last = displayCandles[displayCandles.length - 1];
    const secondLast = displayCandles[displayCandles.length - 2];
    if (last === undefined) return;
    const sumButLast = checksum(displayCandles, displayCandles.length - 1);
    // Hotfix WS (ADR-0050 §6.2): TACH rieng nhanh prev === null
    // (nap lai sau khi du lieu tung rong) — chi nhanh nay moi reset
    // time scale ve real-time + xoa range da luu (co che kha di nhat
    // cua chart trong 04/12: range cu ket o vung khong co nen).
    // Lan chay dau tao series da di nhanh rieng o tren nen prev ===
    // null o day chi xay ra sau khi du lieu tung bi xoa.
    if (prev === null) {
      const prevSavedRange = savedRangeRef.current;
      setMainData(series, displayCandles);
      storeMainPrev(displayCandles);
      chart.timeScale().scrollToRealTime();
      savedRangeRef.current = null; // khong cho code dong bo pane ap lai range cu ngay sau do
      safeEngine()?.logDiagnostic("chart-refill", {
        symbol: cell.symbol,
        timeframe: cell.timeframe,
        m1Length: displayCandles.length,
        firstTs: displayCandles[0]?.ts ?? null,
        lastTs: last.ts,
        prevSavedRange:
          prevSavedRange === null ? null : { from: prevSavedRange.from, to: prevSavedRange.to },
      });
      return;
    }
    if (
      displayCandles[0]?.ts !== prev.firstTs ||
      displayCandles.length < prev.length ||
      displayCandles.length > prev.length + 1
    ) {
      setMainData(series, displayCandles);
      storeMainPrev(displayCandles);
      return;
    }
    if (sumButLast === prev.sumButLast) {
      // Chi nen cuoi thay doi.
      updateLastBar(series, last);
      mainPrevRef.current = { ...prev, last };
      return;
    }
    // Nen moi dong: nen ke cuoi vua dong (cung moc ts voi nen dang chay truoc,
    // phan dong truoc no khong doi — checksum all-but-last-two khop) + nen moi.
    const prevLast = prev.last;
    const sumButLastTwo = checksum(displayCandles, displayCandles.length - 2);
    if (
      displayCandles.length === prev.length + 1 &&
      secondLast !== undefined &&
      prevLast !== null &&
      secondLast.ts === prevLast.ts &&
      sumButLastTwo === prev.sumButLast
    ) {
      updateLastBar(series, secondLast);
      updateLastBar(series, last);
      storeMainPrev(displayCandles);
      return;
    }
    // Patch lich su / thay doi khac: nap lai toan bo.
    setMainData(series, displayCandles);
    storeMainPrev(displayCandles);
  }, [candles, cell.candleType, cell.id]);

  // --- Tinh + ve chi bao (tang dan) ---
  // Duong cau truc (doi chi bao/params/ma/khung/pane): engine moi, full advance
  // + setData. Duong tick (chi nen doi): engine.advance() tra chi diem moi ->
  // series.update() tung diem; marker/OB cap nhat theo duoi. Chi phi tick do
  // duoc: advance 1 nen moi cho 10 chi bao / 1440 nen ~2 ms (tinh lai toan bo
  // ~72 ms — vuot khoang tick demo 50 ms, lam hong NFR-01/NFR-03).
  const structureKey = [
    cell.symbol,
    cell.timeframe,
    ...cell.indicators.map(
      (i) =>
        `${i.instanceId}:${i.defId}:${JSON.stringify(i.params)}:${i.color}:${i.lineWidth}:${i.visible}`,
    ),
  ].join("|");
  useEffect(() => {
    const chart = chartRef.current;
    const mainSeries = mainSeriesRef.current;
    if (chart === null || mainSeries === null) return;
    if (candles.length === 0) {
      // Het du lieu: huy series chi bao; lan sau co nen se xay lai (reset cau truc).
      teardownIndicatorSeries();
      prevStructureKeyRef.current = "";
      prevPaneSignatureRef.current = "";
      setLatestValues({});
      setObBoxes([]);
      return;
    }
    const structural =
      structureKey !== prevStructureKeyRef.current ||
      paneSignature !== prevPaneSignatureRef.current;
    const lastTimeMs = candles[candles.length - 1]?.ts ?? 0;

    if (structural) {
      teardownIndicatorSeries();
      prevStructureKeyRef.current = structureKey;
      prevPaneSignatureRef.current = paneSignature;
      for (const inst of cell.indicators) {
        if (!inst.visible) continue;
        const def = getDef(inst.defId);
        const meta = getIndicator(inst.defId);
        if (def === undefined || meta === undefined) continue;
        const typedDef = def as unknown as Parameters<typeof createIndicatorEngine>[0];
        // Phong thu: params loi (vd. period 0 tu ban cu) lam create nem —
        // bo qua chi bao do + ghi diagnostic, khong nem len effect (nem
        // len se go cay React thanh man hinh den).
        let engine: ReturnType<typeof createIndicatorEngine>;
        try {
          engine = createIndicatorEngine(typedDef, inst.params);
        } catch (err) {
          safeEngine()?.logDiagnostic("indicator-create-failed", {
            defId: inst.defId,
            symbol: cell.symbol,
            timeframe: cell.timeframe,
            params: inst.params,
            message: err instanceof Error ? err.message : String(err),
          });
          continue;
        }
        indEnginesRef.current.set(inst.instanceId, engine);
        let points: IndicatorSeriesPoint[];
        let committedThrough: number;
        try {
          const advanced = engine.advance(candles);
          points = advanced.points;
          committedThrough = advanced.committedThrough;
        } catch {
          continue;
        }
        indLastPointRef.current.set(inst.instanceId, points[points.length - 1]?.time ?? -Infinity);
        // Gia tri moi nhat cho tieu de (ca order-block).
        for (const out of meta.outputs) {
          const lastPoint = [...points].reverse().find((p) => {
            const v = p.values[out.key];
            return v !== null && v !== undefined;
          });
          const lastValue = lastPoint?.values[out.key];
          if (lastValue !== null && lastValue !== undefined) {
            latestValuesRef.current[`${inst.instanceId}:${out.key}`] = formatNumber(lastValue);
          }
        }
        if (meta.id === "order-block") {
          // Nap diem dong vinh vien; diem chay nap tam (snapshot de rollback).
          const ob = createObState();
          for (const p of points) {
            if (p.time <= committedThrough) feedObPoint(ob, p);
          }
          const running = points[points.length - 1];
          if (running !== undefined && running.time > committedThrough) {
            ob.snapshot = { buy: ob.buy, sell: ob.sell, boxesLength: ob.boxes.length };
            feedObPoint(ob, running);
          }
          obRef.current = ob;
          continue;
        }
        const isPane = meta.placement === "pane";
        const paneIndex = isPane
          ? Math.min(
              paneGroups(cell.indicators).findIndex((g) =>
                g.some((i) => i.instanceId === inst.instanceId),
              ),
              MAX_PANES - 1,
            )
          : -1;
        const targetChart = isPane ? paneChartsRef.current[paneIndex] : chart;
        if (targetChart === undefined || targetChart === null) continue;
        meta.outputs.forEach((out, outputIndex) => {
          if (out.type === "marker" || out.type === "box") return;
          if (out.type === "histogram") {
            const series = targetChart.addSeries(HistogramSeries, {
              color: outputColor(inst, outputIndex),
              priceLineVisible: false,
              lastValueVisible: false,
            });
            series.setData(toHistogramData(points, out.key));
            indSeriesRef.current.set(`${inst.instanceId}:${out.key}`, {
              chart: targetChart,
              series,
            });
            const lastPt = [...points]
              .reverse()
              .find((p) => p.values[out.key] !== null && p.values[out.key] !== undefined);
            if (lastPt !== undefined) {
              indLastTimeRef.current.set(`${inst.instanceId}:${out.key}`, lastPt.time);
            }
            if (isPane && !paneAnchorRef.current.has(paneIndex)) {
              paneAnchorRef.current.set(paneIndex, series);
            }
            return;
          }
          // line | band
          const isPivot = meta.id === "pivot";
          const series = targetChart.addSeries(LineSeries, {
            color: isPivot ? faded(outputColor(inst, outputIndex)) : outputColor(inst, outputIndex),
            lineWidth: isPivot ? 1 : inst.lineWidth,
            lineStyle: isPivot ? LineStyle.Dashed : LineStyle.Solid,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
          });
          series.setData(toLineData(points, out.key));
          indSeriesRef.current.set(`${inst.instanceId}:${out.key}`, {
            chart: targetChart,
            series,
          });
          const lastPt = [...points]
            .reverse()
            .find((p) => p.values[out.key] !== null && p.values[out.key] !== undefined);
          if (lastPt !== undefined) {
            indLastTimeRef.current.set(`${inst.instanceId}:${out.key}`, lastPt.time);
          }
          if (isPane && !paneAnchorRef.current.has(paneIndex)) {
            paneAnchorRef.current.set(paneIndex, series);
          }
        });
        if (meta.outputs.some((o) => o.type === "marker")) {
          applyMarkerPoints(
            inst.instanceId,
            meta.id,
            inst.color,
            points,
            committedThrough,
            markersByInstRef.current,
            lastDirRef.current,
            provisionalMarkerRef.current,
          );
        }
      }
      syncMarkers();
      setLatestValues({ ...latestValuesRef.current });
      setObBoxes(obDisplayBoxes(obRef.current, lastTimeMs));
      // setData series pane vua reset range (neu co) -> ap lai zoom da luu.
      restorePaneRanges();
      return;
    }

    // --- Duong tick: chi diem moi ---
    let markersDirty = false;
    for (const inst of cell.indicators) {
      if (!inst.visible) continue;
      const meta = getIndicator(inst.defId);
      if (meta === undefined) continue;
      const engine = indEnginesRef.current.get(inst.instanceId);
      if (engine === undefined) continue;
      let advanced;
      try {
        advanced = engine.advance(candles);
      } catch {
        continue;
      }
      const { points, committedThrough } = advanced;
      if (points.length === 0) continue;
      const lastProcessed = indLastPointRef.current.get(inst.instanceId) ?? -Infinity;
      const firstPointTime = points[0]?.time ?? Infinity;
      // Nhanh order-block khong co lastSeriesTime rieng: dung lastProcessed
      // cho ca 2 moc (tuc la chi xet moc diem da xu ly).
      const reset = tickNeedsReload(firstPointTime, lastProcessed, lastProcessed);
      indLastPointRef.current.set(
        inst.instanceId,
        points[points.length - 1]?.time ?? lastProcessed,
      );
      if (meta.id === "order-block") {
        if (reset) {
          const ob = createObState();
          for (const p of points) {
            if (p.time <= committedThrough) feedObPoint(ob, p);
          }
          const running = points[points.length - 1];
          if (running !== undefined && running.time > committedThrough) {
            ob.snapshot = { buy: ob.buy, sell: ob.sell, boxesLength: ob.boxes.length };
            feedObPoint(ob, running);
          }
          obRef.current = ob;
        } else {
          // Rollback diem tam tick truoc, nap diem dong moi, nap diem chay moi tam.
          const ob = obRef.current;
          if (ob.snapshot !== null) {
            ob.buy = ob.snapshot.buy;
            ob.sell = ob.snapshot.sell;
            ob.boxes.length = ob.snapshot.boxesLength;
            ob.snapshot = null;
          }
          for (const p of points) {
            if (p.time <= committedThrough) feedObPoint(ob, p);
          }
          const running = points[points.length - 1];
          if (running !== undefined && running.time > committedThrough) {
            ob.snapshot = { buy: ob.buy, sell: ob.sell, boxesLength: ob.boxes.length };
            feedObPoint(ob, running);
          }
        }
        // Gia tri moi nhat cho tieu de (lay diem gan nhat co gia tri).
        for (const out of meta.outputs) {
          const lastPoint = [...points].reverse().find((p) => {
            const v = p.values[out.key];
            return v !== null && v !== undefined;
          });
          const lastValue = lastPoint?.values[out.key];
          if (lastValue !== null && lastValue !== undefined) {
            latestValuesRef.current[`${inst.instanceId}:${out.key}`] = formatNumber(lastValue);
          }
        }
        continue;
      }
      const isPane = meta.placement === "pane";
      const paneIndex = isPane
        ? Math.min(
            paneGroups(cell.indicators).findIndex((g) =>
              g.some((i) => i.instanceId === inst.instanceId),
            ),
            MAX_PANES - 1,
          )
        : -1;
      const targetChart = isPane ? paneChartsRef.current[paneIndex] : chart;
      meta.outputs.forEach((out) => {
        if (out.type === "marker" || out.type === "box") return;
        const key = `${inst.instanceId}:${out.key}`;
        const holder = indSeriesRef.current.get(key);
        if (holder === undefined || holder.chart !== targetChart) return;
        const lastTime = indLastTimeRef.current.get(key) ?? -Infinity;
        const firstTime = points[0]?.time ?? Infinity;
        if (tickNeedsReload(firstTime, lastProcessed, lastTime)) {
          // Engine reset that (patch lich su): nap lai toan bo.
          if (out.type === "histogram") {
            (holder.series as ISeriesApi<"Histogram">).setData(toHistogramData(points, out.key));
          } else {
            (holder.series as ISeriesApi<"Line">).setData(toLineData(points, out.key));
          }
        } else {
          for (const p of points) {
            const v = p.values[out.key];
            if (v === null || v === undefined) continue;
            (holder.series as ISeriesApi<"Line">).update({ time: toTime(p.time), value: v });
          }
        }
        const lastPt = [...points]
          .reverse()
          .find((p) => p.values[out.key] !== null && p.values[out.key] !== undefined);
        if (lastPt !== undefined) indLastTimeRef.current.set(key, lastPt.time);
        const lastValue = lastPt?.values[out.key];
        if (lastValue !== null && lastValue !== undefined) {
          latestValuesRef.current[key] = formatNumber(lastValue);
        }
      });
      if (meta.outputs.some((o) => o.type === "marker")) {
        applyMarkerPoints(
          inst.instanceId,
          meta.id,
          inst.color,
          points,
          committedThrough,
          markersByInstRef.current,
          lastDirRef.current,
          provisionalMarkerRef.current,
        );
        markersDirty = true;
      }
    }
    if (markersDirty) syncMarkers();
    setLatestValues({ ...latestValuesRef.current });
    setObBoxes(obDisplayBoxes(obRef.current, lastTimeMs));
  }, [candles, structureKey, paneSignature, mainSeriesVersion]);

  // --- Dem nguoc dong nen, tick 500ms (dac ta muc 6a) ---
  // Doc lastCandle qua ref de khong tao lai interval moi tick.
  useEffect(() => {
    const tick = (): void => {
      const lc = lastCandleRef.current;
      if (lc === null || lc === undefined) {
        setCountdown("");
        return;
      }
      const engine = safeEngine();
      if (engine !== null && engine.demoFinished(cell.symbol)) {
        setCountdown(`Đã đóng lúc ${formatUtcHHMM(lc.ts + timeframeToMs(cell.timeframe))}`);
        return;
      }
      const now = engine !== null ? engine.nowMs(cell.symbol) : Date.now();
      const closeMs = lc.ts + timeframeToMs(cell.timeframe);
      const remainingSec = Math.max(0, (closeMs - now) / 1000);
      const longFormat = timeframeToMs(cell.timeframe) >= 3_600_000;
      setCountdown(`Đóng nến sau ${formatCountdown(remainingSec, longFormat)}`);
    };
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [cell.timeframe]);

  const startPaneResize = (groupIndex: number) => (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const heights = paneHeights;
    const startHeight = heights[groupIndex] ?? DEFAULT_PANE_HEIGHT;
    const onMove = (ev: MouseEvent): void => {
      const next = Math.min(
        MAX_PANE_HEIGHT,
        Math.max(MIN_PANE_HEIGHT, startHeight + (ev.clientY - startY)),
      );
      setPaneHeights((prev) => {
        const copy = [...prev];
        copy[groupIndex] = next;
        return copy;
      });
    };
    const onUp = (): void => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const renderTitleButtons = (inst: ActiveIndicator): React.ReactNode => (
    <>
      <button type="button" onClick={() => toggleIndicatorVisible(cell.id, inst.instanceId)}>
        {inst.visible ? "Ẩn" : "Hiện"}
      </button>
      <button type="button" onClick={() => openIndicatorSettings(inst.instanceId)}>
        Cài đặt
      </button>
      <button type="button" disabled title="GĐ4">
        Chuông
      </button>
      <button type="button" onClick={() => removeIndicator(cell.id, inst.instanceId)}>
        Xóa
      </button>
    </>
  );

  return (
    <div className="chart-cell">
      <div className="chart-head">
        <span className="sym">
          {cell.symbol} · {cell.timeframe}
        </span>
        {/* V11-3b (spec §2.2–§2.3): nhan nguon theo tung o. O vang/bac demo
            hien nhan co ngay fixture; o coin demo hien DEMO; o live co du
            lieu hien LIVE; o live chua co du lieu (vd. vang live thieu key)
            khong hien nhan LIVE — note trang thai + "Chua co du lieu" da noi ro. */}
        {sourceState?.source === "demo" &&
          (cell.symbol === "XAUUSD" || cell.symbol === "XAGUSD" ? (
            <span className="gp-source-label gp-source-label--demo">
              {safeEngine()?.demoDateLabel() ?? "DEMO"}
            </span>
          ) : (
            <span className="gp-source-label gp-source-label--demo">DEMO</span>
          ))}
        {sourceState?.source === "live" && candles.length > 0 && (
          <span className="gp-source-label gp-source-label--live">LIVE</span>
        )}
        <span className="price">
          {lastClose === null ? "giá: —" : `giá: ${formatNumber(lastClose)}`}
        </span>
        {countdown !== "" && <span className="countdown">{countdown}</span>}
        {candles.length === 0 && <span className="no-data">Chưa có dữ liệu</span>}
      </div>
      <div className="chart-main-wrap" ref={mainWrapRef}>
        {candles.length === 0 && (
          <div className="chart-empty-note">Chưa có dữ liệu — chờ engine (nhóm A) nạp nến.</div>
        )}
        <div className="chart-titles">
          {overlays.map((inst) => {
            const meta = getIndicator(inst.defId);
            if (meta === undefined) return null;
            return (
              <div
                key={inst.instanceId}
                className={`ind-title${inst.visible ? "" : " hidden-ind"}`}
              >
                <span className="ind-name" style={{ color: inst.color }}>
                  {meta.name}
                </span>
                {meta.outputs.map((out) => {
                  const v = latestValues[`${inst.instanceId}:${out.key}`];
                  return v === undefined ? null : (
                    <span key={out.key} className="ind-value">
                      {out.key} {v}
                    </span>
                  );
                })}
                {renderTitleButtons(inst)}
              </div>
            );
          })}
        </div>
        <DrawingsOverlay cellId={cell.id} boxes={obBoxes} />
        <PlanStatsPanel view={cell.planOverlay?.stats ?? null} />
      </div>
      {groups.map((group, gi) => {
        const hasVisible = group.some((i) => i.visible);
        const height = paneHeights[gi] ?? DEFAULT_PANE_HEIGHT;
        return (
          <div key={gi} className="pane-section">
            <div
              className="pane-resize-handle"
              onMouseDown={startPaneResize(gi)}
              title="Kéo để đổi chiều cao pane"
            />
            <div className="pane-title-row">
              <span className="pane-label">Pane {gi + 1}</span>
              {group.map((inst) => {
                const meta = getIndicator(inst.defId);
                if (meta === undefined) return null;
                return (
                  <div
                    key={inst.instanceId}
                    className={`ind-title${inst.visible ? "" : " hidden-ind"}`}
                  >
                    <span className="ind-name" style={{ color: inst.color }}>
                      {meta.name}
                    </span>
                    {meta.id === "volume" && volLabel !== null && (
                      <span className="ind-value">({volLabel})</span>
                    )}
                    {meta.outputs.map((out) => {
                      const v = latestValues[`${inst.instanceId}:${out.key}`];
                      return v === undefined ? null : (
                        <span key={out.key} className="ind-value">
                          {out.key} {v}
                        </span>
                      );
                    })}
                    {renderTitleButtons(inst)}
                  </div>
                );
              })}
            </div>
            {hasVisible && (
              <div
                className="pane-wrap"
                style={{ height }}
                ref={(el) => {
                  paneWrapRefs.current[gi] = el;
                }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
