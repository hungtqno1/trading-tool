import type { IndicatorOutputType, IndicatorPlacement } from "@goldpulse/core";

/** Gioi han so chi bao dong thoi tren 1 bieu do (FR-10, mac dinh 10). */
export const MAX_INDICATORS_PER_CHART = 10;

export type IndicatorGroup =
  "Xu hướng" | "Biến động" | "Động lượng" | "Sức mạnh xu hướng" | "Khối lượng" | "Cấu trúc" | "AI";

/**
 * Metadata cua 1 chi bao (doc muc 7). Cong thuc toan day du
 * (create/update/commit) duoc implement o Giai doan 2, moi chi bao
 * 1 file trong cung thu muc; defs.ts gom cac def theo thu tu registry.
 * Danh sach mo: them chi bao moi chi can them metadata vao day + def
 * vao INDICATOR_DEFS (defs.ts); khong hard-code so luong chi bao.
 */
export interface IndicatorMeta {
  id: string;
  name: string; // tieng Viet
  group: IndicatorGroup;
  placement: IndicatorPlacement;
  defaults: Record<string, number | string>;
  outputs: { key: string; type: IndicatorOutputType }[];
  /** So nen can truoc khi gia tri hop le. */
  warmup: number;
  /** Dieu kien canh bao mau (muc 7) — chi mo ta, khong phai khuyen nghi giao dich. */
  signalNote: string;
  /**
   * Ly do chi bao khong kha dung (V11-2 — CMF): co truong nay thi thu
   * vien chi bao tat nut "Them" va hien ly do thay vi duong ve; def
   * tuong ung chi tra null. Khong dat cho chi bao tinh duoc.
   */
  unavailableReason?: string;
}

export const INDICATOR_REGISTRY: readonly IndicatorMeta[] = [
  {
    id: "sma",
    name: "SMA — Trung bình động giản đơn",
    group: "Xu hướng",
    placement: "overlay",
    defaults: { period: 20 },
    outputs: [{ key: "value", type: "line" }],
    warmup: 20,
    signalNote: "Giá cắt lên/xuống SMA",
  },
  {
    id: "ema",
    name: "EMA — Trung bình động hàm mũ",
    group: "Xu hướng",
    placement: "overlay",
    defaults: { period: 21 },
    outputs: [{ key: "value", type: "line" }],
    warmup: 21,
    signalNote: "EMA nhanh cắt EMA chậm",
  },
  {
    id: "ema-cloud",
    name: "Dải EMA (EMA Cloud)",
    group: "Xu hướng",
    placement: "overlay",
    defaults: { fast: 21, slow: 55 },
    outputs: [
      { key: "fast", type: "line" },
      { key: "slow", type: "line" },
    ],
    warmup: 55,
    signalNote: "Dải đổi màu; giá hồi về dải trong xu hướng",
  },
  {
    id: "supertrend",
    name: "SuperTrend",
    group: "Xu hướng",
    placement: "overlay",
    defaults: { atrPeriod: 10, multiplier: 3 },
    outputs: [
      { key: "value", type: "line" },
      { key: "dir", type: "marker" },
    ],
    warmup: 11,
    signalNote: "SuperTrend lật chiều",
  },
  {
    id: "psar",
    name: "Parabolic SAR",
    group: "Xu hướng",
    placement: "overlay",
    defaults: { af: 0.02, step: 0.02, max: 0.2 },
    outputs: [{ key: "value", type: "marker" }],
    warmup: 2,
    signalNote: "SAR đổi bên so với giá",
  },
  {
    id: "vwap",
    name: "VWAP (theo phiên)",
    group: "Xu hướng",
    placement: "overlay",
    defaults: { session: "UTC" },
    outputs: [{ key: "value", type: "line" }],
    warmup: 1,
    signalNote: "Giá cắt VWAP",
  },
  {
    id: "bollinger",
    name: "Bollinger Bands",
    group: "Biến động",
    placement: "overlay",
    defaults: { period: 20, stdDev: 2 },
    outputs: [
      { key: "upper", type: "line" },
      { key: "middle", type: "line" },
      { key: "lower", type: "line" },
    ],
    warmup: 20,
    signalNote: "Giá chạm dải ngoài; dải co hẹp (squeeze)",
  },
  {
    id: "atr",
    name: "ATR",
    group: "Biến động",
    placement: "pane",
    defaults: { period: 14 },
    outputs: [{ key: "value", type: "line" }],
    warmup: 15,
    signalNote: "Dùng tính SL/TP, bộ lọc biến động",
  },
  {
    id: "rsi",
    name: "RSI",
    group: "Động lượng",
    placement: "pane",
    defaults: { period: 14, overbought: 70, oversold: 30, signalMa: 9 },
    outputs: [
      { key: "value", type: "line" },
      { key: "ma", type: "line" },
    ],
    warmup: 15,
    signalNote: "Vượt 30 từ dưới lên (mua), xuống 70 từ trên (bán); RSI cắt MA",
  },
  {
    id: "stochastic",
    name: "Stochastic",
    group: "Động lượng",
    placement: "pane",
    defaults: { kPeriod: 14, dPeriod: 3, smooth: 3, overbought: 80, oversold: 20 },
    outputs: [
      { key: "k", type: "line" },
      { key: "d", type: "line" },
    ],
    warmup: 18,
    signalNote: "%K cắt %D trong vùng quá bán/quá mua",
  },
  {
    id: "macd",
    name: "MACD",
    group: "Động lượng",
    placement: "pane",
    defaults: { fast: 12, slow: 26, signal: 9 },
    outputs: [
      { key: "macd", type: "line" },
      { key: "signal", type: "line" },
      { key: "histogram", type: "histogram" },
    ],
    warmup: 26,
    signalNote: "MACD cắt đường tín hiệu; histogram đổi dấu",
  },
  {
    id: "adx",
    name: "ADX / DMI",
    group: "Sức mạnh xu hướng",
    placement: "pane",
    defaults: { period: 14, threshold: 20 },
    outputs: [
      { key: "adx", type: "line" },
      { key: "plusDi", type: "line" },
      { key: "minusDi", type: "line" },
    ],
    warmup: 28,
    signalNote: "+DI cắt −DI khi ADX > 20",
  },
  {
    id: "volume",
    name: "Volume",
    group: "Khối lượng",
    placement: "pane",
    defaults: { period: 20 },
    outputs: [
      { key: "value", type: "histogram" },
      { key: "sma", type: "line" },
    ],
    warmup: 20,
    signalNote: "Volume tăng đột biến so với SMA20 (RVOL ≥ 1,2)",
  },
  {
    id: "obv",
    name: "OBV — On-Balance Volume",
    group: "Khối lượng",
    placement: "pane",
    defaults: {},
    outputs: [{ key: "value", type: "line" }],
    warmup: 1,
    signalNote: "OBV vượt EMA20 của OBV",
  },
  {
    id: "mfi",
    name: "MFI — Money Flow Index",
    group: "Khối lượng",
    placement: "pane",
    defaults: { period: 14 },
    outputs: [{ key: "value", type: "line" }],
    warmup: 15,
    signalNote: "MFI14 vượt 50",
  },
  {
    id: "cmf",
    name: "CMF — Chaikin Money Flow",
    group: "Khối lượng",
    placement: "pane",
    defaults: { period: 20 },
    outputs: [{ key: "value", type: "line" }],
    warmup: 20,
    signalNote: "Dòng tiền theo vùng đóng cửa và volume",
    unavailableReason:
      "Không khả dụng — cần khối lượng khớp lệnh thật để tính dòng tiền; tick volume không đủ tin cậy cho CMF",
  },
  {
    id: "pivot",
    name: "Pivot Points",
    group: "Cấu trúc",
    placement: "overlay",
    defaults: { type: "classic", timeframe: "daily" },
    outputs: [
      { key: "p", type: "line" },
      { key: "r1", type: "line" },
      { key: "r2", type: "line" },
      { key: "r3", type: "line" },
      { key: "s1", type: "line" },
      { key: "s2", type: "line" },
      { key: "s3", type: "line" },
    ],
    warmup: 1,
    signalNote: "Giá chạm/phá R hoặc S",
  },
  {
    id: "liquidity",
    name: "Swing High/Low Liquidity",
    group: "Cấu trúc",
    placement: "overlay",
    defaults: { fractal: 5 },
    outputs: [
      { key: "swingHigh", type: "line" },
      { key: "swingLow", type: "line" },
    ],
    warmup: 5,
    signalNote: "Giá quét thanh khoản rồi đóng nến quay lại",
  },
  {
    id: "order-block",
    name: "Order Block / Vùng cung–cầu",
    group: "Cấu trúc",
    placement: "overlay",
    defaults: { displacementAtr: 1.5 },
    outputs: [
      { key: "buyTop", type: "box" },
      { key: "buyBottom", type: "box" },
      { key: "sellTop", type: "box" },
      { key: "sellBottom", type: "box" },
    ],
    warmup: 15,
    signalNote: "Giá quay về OB mua/bán",
  },
  {
    id: "ai-trend",
    name: "AI dự báo xu hướng",
    group: "AI",
    placement: "pane",
    defaults: { modelVersion: "v1" },
    outputs: [
      { key: "up", type: "line" },
      { key: "sideways", type: "line" },
      { key: "down", type: "line" },
      { key: "confidence", type: "line" },
    ],
    warmup: 55,
    signalNote:
      "Xác suất mô hình (BTCUSDT M1, hơn baseline 2,66 điểm) — không phải khuyến nghị đầu tư",
  },
  {
    id: "ai-score",
    name: "AI chấm điểm tín hiệu",
    group: "AI",
    placement: "pane",
    defaults: { modelVersion: "v1" },
    outputs: [
      { key: "score", type: "line" },
      { key: "confidence", type: "line" },
    ],
    warmup: 55,
    signalNote:
      "Điểm đồng thuận 12 chỉ báo (0–100); độ tin cậy là mức đồng thuận, không phải xác suất đúng — không phải khuyến nghị đầu tư",
  },
];

export function getIndicator(id: string): IndicatorMeta | undefined {
  return INDICATOR_REGISTRY.find((i) => i.id === id);
}

export function listIndicatorsByGroup(group: IndicatorGroup): IndicatorMeta[] {
  return INDICATOR_REGISTRY.filter((i) => i.group === group);
}

/** Preset mau "Xu hướng + Động lượng" (muc 7): thay cum chi bao cua app tham chieu. */
export const PRESET_TREND_MOMENTUM: readonly string[] = [
  "ema-cloud",
  "supertrend",
  "order-block",
  "rsi",
  "adx",
];
