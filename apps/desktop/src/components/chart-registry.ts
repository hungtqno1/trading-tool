import type { IChartApi, ISeriesApi, UTCTimestamp } from "lightweight-charts";

/**
 * API bieu do chinh cua 1 cell — nhom C (DrawingsOverlay) chi doc registry,
 * khong sua. Thoi gian o day la epoch ms (giong Candle.ts); ben trong
 * registry doi sang UTCTimestamp (giay) cua Lightweight Charts.
 */
export type MainSeriesApi = ISeriesApi<"Candlestick"> | ISeriesApi<"Line">;

export interface ChartApi {
  chart: IChartApi;
  mainSeries: MainSeriesApi;
  /** X (px) cua moc thoi gian epoch-ms; null khi moc ngoai vung hien thi. */
  timeToX(time: number): number | null;
  /** Y (px) cua muc gia; null khi gia ngoai vung hien thi. */
  priceToY(price: number): number | null;
  /** Epoch-ms cua toa do X; null khi khong co nen tai toa do do. */
  xToTime(x: number): number | null;
  /** Muc gia cua toa do Y; null khi ngoai vung hien thi. */
  yToPrice(y: number): number | null;
}

const charts = new Map<string, ChartApi>();
/** Chart cua cac pane (chi bao pane) theo cell — dung de dong bo crosshair giua cac cell. */
const paneCharts = new Map<string, IChartApi[]>();

export function registerChart(cellId: string, api: ChartApi): void {
  charts.set(cellId, api);
}

export function getChart(cellId: string): ChartApi | undefined {
  return charts.get(cellId);
}

export function unregisterChart(cellId: string): void {
  charts.delete(cellId);
  paneCharts.delete(cellId);
}

/** Dang ky lai danh sach chart pane cua 1 cell (goi moi khi so pane thay doi). */
export function registerCellPanes(cellId: string, panes: IChartApi[]): void {
  paneCharts.set(cellId, [...panes]);
}

export function getCellPanes(cellId: string): readonly IChartApi[] {
  return paneCharts.get(cellId) ?? [];
}

/** Tat ca chart chinh da dang ky — dung cho dong bo crosshair giua cac cell. */
export function getAllCharts(): readonly ChartApi[] {
  return [...charts.values()];
}

export function listCellIds(): string[] {
  return [...charts.keys()];
}

/** Tao ChartApi tu chart + main series (doi don vi ms <-> giay o bien). */
export function createChartApi(chart: IChartApi, mainSeries: MainSeriesApi): ChartApi {
  return {
    chart,
    mainSeries,
    timeToX(time: number): number | null {
      const x = chart.timeScale().timeToCoordinate(Math.floor(time / 1000) as UTCTimestamp);
      return x === null ? null : x;
    },
    priceToY(price: number): number | null {
      const y = mainSeries.priceToCoordinate(price);
      return y === null ? null : y;
    },
    xToTime(x: number): number | null {
      const t = chart.timeScale().coordinateToTime(x);
      return t === null ? null : (t as number) * 1000;
    },
    yToPrice(y: number): number | null {
      const p = mainSeries.coordinateToPrice(y);
      return p === null ? null : p;
    },
  };
}
