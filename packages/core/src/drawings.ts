/**
 * Công cụ vẽ — logic thuần (GĐ3, FR-08, đặc tả gd3-ui-spec.md mục 7).
 *
 * Chạy được trong Node: không import React/Tauri/DOM. Storage được inject
 * qua tham số để test được; key localStorage: `goldpulse.drawings.v1`.
 * Mọi drawing lưu theo mã + khung (symbol + timeframe), xem `drawingsFor`.
 */

/** Key localStorage lưu toàn bộ danh sách drawing (JSON). */
export const DRAWINGS_STORAGE_KEY = "goldpulse.drawings.v1";

/** Màu mặc định của một drawing mới. */
export const DEFAULT_DRAWING_COLOR = "#2962FF";

export type DrawingType = "hline" | "vline" | "trend" | "rect" | "fib" | "text" | "measure";

export interface DrawingPoint {
  /** Thời gian (ms epoch, khớp trục thời gian của nến). */
  time: number;
  price: number;
}

export interface Drawing {
  id: string;
  type: DrawingType;
  symbol: string;
  timeframe: string;
  /** hline/vline/text: 1 điểm; trend/rect/fib/measure: 2 điểm (đầu, cuối). */
  points: DrawingPoint[];
  /** Chỉ dùng cho type "text". */
  text?: string;
  color: string;
  createdAt: number;
}

/** Các mức Fibonacci retracement (0–1). */
export const FIB_LEVELS: readonly number[] = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

export interface FibLevelPrice {
  level: number;
  price: number;
}

/**
 * Giá tại từng mức Fibonacci retracement của đoạn p0 → p1.
 *
 * Quy ước: p0 là điểm bắt đầu kéo (đỉnh/đáy), p1 là điểm cuối kéo.
 * Mức 0 nằm tại p1, mức 1 nằm tại p0:
 *   price(level) = p1.price + level * (p0.price - p1.price).
 */
export function fibPrices(p0: DrawingPoint, p1: DrawingPoint): FibLevelPrice[] {
  return FIB_LEVELS.map((level) => ({
    level,
    price: p1.price + level * (p0.price - p1.price),
  }));
}

export interface MeasureInfo {
  /** p1.price - p0.price (âm khi giá giảm). */
  priceDiff: number;
  /** priceDiff / p0.price * 100; = 0 khi p0.price bằng 0 (không chia cho 0). */
  pct: number;
  /** Số nến giữa hai điểm, làm tròn tới số nguyên gần nhất. */
  bars: number;
  /** |p1.time - p0.time| (ms). */
  timeMs: number;
}

/**
 * Thông tin đo giữa hai điểm: chênh lệch giá, % thay đổi, số nến, thời gian.
 * `timeframeMs` là độ dài một nến của khung đang vẽ (vd. M9 = 540_000).
 */
export function measureInfo(p0: DrawingPoint, p1: DrawingPoint, timeframeMs: number): MeasureInfo {
  if (!Number.isFinite(timeframeMs) || timeframeMs <= 0) {
    throw new Error("measureInfo: timeframeMs phai la so duong");
  }
  const priceDiff = p1.price - p0.price;
  return {
    priceDiff,
    pct: p0.price === 0 ? 0 : (priceDiff / p0.price) * 100,
    bars: Math.round(Math.abs(p1.time - p0.time) / timeframeMs),
    timeMs: Math.abs(p1.time - p0.time),
  };
}

/** Interface tối thiểu của storage, đủ cho cả localStorage thật và fake trong test. */
export interface DrawingStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const DRAWING_TYPES: ReadonlySet<string> = new Set([
  "hline",
  "vline",
  "trend",
  "rect",
  "fib",
  "text",
  "measure",
]);

function isDrawingPoint(value: unknown): value is DrawingPoint {
  if (typeof value !== "object" || value === null) return false;
  const p = value as { time?: unknown; price?: unknown };
  return typeof p.time === "number" && typeof p.price === "number";
}

function isDrawing(value: unknown): value is Drawing {
  if (typeof value !== "object" || value === null) return false;
  const d = value as {
    id?: unknown;
    type?: unknown;
    symbol?: unknown;
    timeframe?: unknown;
    points?: unknown;
    text?: unknown;
    color?: unknown;
    createdAt?: unknown;
  };
  if (
    typeof d.id !== "string" ||
    typeof d.type !== "string" ||
    !DRAWING_TYPES.has(d.type) ||
    typeof d.symbol !== "string" ||
    typeof d.timeframe !== "string" ||
    !Array.isArray(d.points) ||
    !d.points.every(isDrawingPoint) ||
    typeof d.color !== "string" ||
    typeof d.createdAt !== "number"
  ) {
    return false;
  }
  return d.text === undefined || typeof d.text === "string";
}

/**
 * Đọc toàn bộ danh sách drawing. JSON thiếu/hỏng/không phải mảng → [].
 * Các phần tử không hợp lệ bị bỏ qua (không throw) để một bản ghi hỏng
 * không làm mất toàn bộ danh sách.
 */
export function loadDrawings(storage: DrawingStorage): Drawing[] {
  let raw: string | null;
  try {
    raw = storage.getItem(DRAWINGS_STORAGE_KEY);
  } catch {
    return [];
  }
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isDrawing);
  } catch {
    return [];
  }
}

/** Ghi toàn bộ danh sách drawing (JSON) vào storage. */
export function saveDrawings(storage: DrawingStorage, list: Drawing[]): void {
  storage.setItem(DRAWINGS_STORAGE_KEY, JSON.stringify(list));
}

/** Chỉ lấy các drawing của đúng mã + khung (FR-08: lưu theo mã và khung). */
export function drawingsFor(list: Drawing[], symbol: string, timeframe: string): Drawing[] {
  return list.filter((d) => d.symbol === symbol && d.timeframe === timeframe);
}

/**
 * Hành động khi click lên một drawing có sẵn, theo tool đang cầm
 * (B31, ADR-0044).
 *
 * - "erase": xóa ngay hình đó.
 * - Mọi tool khác (cursor + các tool vẽ): chọn hình đó. Trước B31, tool
 *   vẽ click lên hình không làm gì — người dùng không tìm ra cách xóa khi
 *   đang cầm tool vẽ; giờ click chọn hình, hiện nút xóa + cho phép phím
 *   Delete. Click vào vùng trống vẫn đặt điểm vẽ mới như cũ.
 */
export type DrawingClickAction = "delete" | "select";

export function resolveDrawingClickAction(tool: string): DrawingClickAction {
  return tool === "erase" ? "delete" : "select";
}

/** Xóa một drawing theo id (giữ nguyên các drawing khác, giữ thứ tự). */
export function deleteDrawingById(list: Drawing[], id: string): Drawing[] {
  return list.filter((d) => d.id !== id);
}

/**
 * Xóa TẤT CẢ drawing của đúng mã + khung (B31). Các mã/khung khác giữ
 * nguyên, giữ thứ tự. "Xóa tất cả" chỉ áp cho biểu đồ đang xem, không
 * động vào drawing của mã/khung khác.
 */
export function deleteAllDrawingsFor(
  list: Drawing[],
  symbol: string,
  timeframe: string,
): Drawing[] {
  return list.filter((d) => !(d.symbol === symbol && d.timeframe === timeframe));
}

/** Tạo id duy nhất cho một drawing mới (không cần crypto API). */
export function createDrawingId(): string {
  return `dr-${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffffffff).toString(36)}`;
}
