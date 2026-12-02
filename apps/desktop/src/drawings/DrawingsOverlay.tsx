import { useEffect, useRef, useState } from "react";
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import { useT } from "../i18n.js";
import {
  DEFAULT_DRAWING_COLOR,
  createDrawingId,
  deleteAllDrawingsFor,
  deleteDrawingById,
  drawingsFor,
  fibPrices,
  loadDrawings,
  measureInfo,
  resolveDrawingClickAction,
  saveDrawings,
  type Drawing,
  type DrawingPoint,
  type DrawingType,
} from "@goldpulse/core";
import { getChart } from "../components/chart-registry";
import type { ChartApi } from "../components/chart-registry";
import { useAppStore } from "../store";
import "./drawings.css";

/**
 * Công cụ vẽ — overlay SVG phủ lên vùng chart (GĐ3, FR-08, đặc tả mục 7).
 *
 * - Tọa độ lấy từ chart-registry của nhóm B (CHỈ ĐỌC, không sửa).
 * - Tool + cell lấy từ store của nhóm A (đặc tả mục 1).
 * - Danh sách drawing lưu localStorage qua loadDrawings/saveDrawings
 *   (packages/core), key `goldpulse.drawings.v1`, lọc theo mã + khung.
 *
 * B31 (ADR-0044) — xóa hình vẽ dễ tìm hơn:
 * - Click lên hình vẽ có sẵn khi đang cầm tool VẼ cũng CHỌN hình đó
 *   (trước đây chỉ tool Con trỏ mới chọn được) — hiện nút xóa + phím
 *   Delete có tác dụng với mọi tool. Click vùng trống vẫn vẽ mới.
 * - Phím Delete/Backspace xóa hình đang chọn với mọi tool; đang vẽ dở
 *   (đã đặt điểm đầu) thì Delete hủy điểm đầu thay vì xóa hình cũ.
 * - Thanh công cụ nổi ở góc chart khi có hình vẽ: "Xóa hình đã chọn" +
 *   "Xóa tất cả" (2 bước xác nhận, chỉ xóa hình của biểu đồ đang xem).
 * - Chuột phải lên một hình vẽ → menu "Xóa hình vẽ này" / "Xóa tất cả".
 */

export type DrawingTool =
  "cursor" | "hline" | "vline" | "trend" | "rect" | "fib" | "text" | "measure" | "erase";

/** Vùng order-block do nhóm B tính và truyền vào — overlay chỉ render. */
export interface ObBox {
  top: number;
  bottom: number;
  fromTime: number;
  toTime: number;
  side: "buy" | "sell";
}

interface DrawingsOverlayProps {
  cellId: string;
  boxes?: ObBox[];
}

/** Hình store tối thiểu mà overlay cần (tương thích cả store cũ và mới). */
interface CellLike {
  id: string;
  symbol: string;
  timeframe: string;
}
interface StoreLike {
  drawingTool?: DrawingTool;
  cells?: CellLike[];
  symbol?: string;
  timeframe?: string;
  activeCellId?: string;
}

const OB_COLORS: Record<ObBox["side"], string> = {
  buy: "#26A69A",
  sell: "#EF5350",
};

function timeframeToMs(tf: string): number {
  const m = /^M(\d+)$/.exec(tf);
  if (m !== null) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n > 0) return n * 60_000;
  }
  const h = /^H(\d+)$/.exec(tf);
  if (h !== null) {
    const n = Number(h[1]);
    if (Number.isFinite(n) && n > 0) return n * 3_600_000;
  }
  if (tf === "D1") return 86_400_000;
  return 60_000;
}

/** Giờ HH:MM (UTC) cho nhãn vline — khớp quy ước giờ UTC của đếm ngược. */
function fmtTimeUtc(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

function fmtSigned(v: number, decimals: number): string {
  return `${v < 0 ? "-" : "+"}${Math.abs(v).toFixed(decimals)}`;
}

function isTwoPointType(type: DrawingType): boolean {
  return type === "trend" || type === "rect" || type === "fib" || type === "measure";
}

interface Pixel {
  x: number;
  y: number;
}

export function DrawingsOverlay({ cellId, boxes }: DrawingsOverlayProps) {
  const t = useT();
  const store = useAppStore() as unknown as StoreLike;
  const tool: DrawingTool = store.drawingTool ?? "cursor";
  const cell = store.cells?.find((c) => c.id === cellId);
  const symbol = cell?.symbol ?? store.symbol ?? "XAUUSD";
  const timeframe = cell?.timeframe ?? store.timeframe ?? "M9";

  const containerRef = useRef<HTMLDivElement | null>(null);
  const loadedRef = useRef(false);
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [pending, setPending] = useState<DrawingPoint | null>(null);
  const [hover, setHover] = useState<(Pixel & { point: DrawingPoint }) | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; pointIndex: number } | null>(null);
  const [textDraft, setTextDraft] = useState<(Pixel & { point: DrawingPoint }) | null>(null);
  const [textValue, setTextValue] = useState("");
  // B31: menu chuột phải trên một hình vẽ + xác nhận 2 bước của "xóa tất cả".
  const [contextMenu, setContextMenu] = useState<(Pixel & { id: string }) | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [, setVersion] = useState(0);
  const [registryTick, setRegistryTick] = useState(0);

  // Nạp danh sách lúc mount.
  useEffect(() => {
    try {
      setDrawings(loadDrawings(localStorage));
    } catch {
      setDrawings([]);
    }
    loadedRef.current = true;
  }, []);

  // Lưu lại mỗi khi đổi (chỉ sau khi đã nạp xong — tránh ghi đè bằng []).
  useEffect(() => {
    if (!loadedRef.current) return;
    try {
      saveDrawings(localStorage, drawings);
    } catch {
      /* localStorage đầy/không khả dụng: bỏ qua, giữ trong bộ nhớ */
    }
  }, [drawings]);

  // Vẽ lại khi chart pan/zoom. Registry có thể đăng ký sau overlay
  // (ChartCell mount sau) nên thử lại mỗi 500 ms cho tới khi có chart.
  useEffect(() => {
    const api = getChart(cellId);
    if (!api) {
      const t = window.setTimeout(() => setRegistryTick((v) => v + 1), 500);
      return () => window.clearTimeout(t);
    }
    const redraw = () => setVersion((v) => v + 1);
    api.chart.timeScale().subscribeVisibleLogicalRangeChange(redraw);
    return () => {
      api.chart.timeScale().unsubscribeVisibleLogicalRangeChange(redraw);
    };
  }, [cellId, registryTick]);

  // Vẽ lại khi đổi kích thước vùng chart.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Đổi tool thì hủy điểm đầu đang chờ / ô nhập chữ đang mở / menu chuột
  // phải / xác nhận xóa tất cả đang mở.
  useEffect(() => {
    setPending(null);
    setTextDraft(null);
    setTextValue("");
    setHover(null);
    setContextMenu(null);
    setConfirmClearAll(false);
  }, [tool]);

  // Kéo đầu mút: theo dõi pointer toàn cửa sổ để không mất kéo khi chuột
  // trượt khỏi drawing.
  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const api = getChart(cellId);
      const el = containerRef.current;
      if (!api || !el) return;
      const rect = el.getBoundingClientRect();
      const time = api.xToTime(e.clientX - rect.left);
      const price = api.yToPrice(e.clientY - rect.top);
      if (time === null || price === null) return;
      setDrawings((prev) =>
        prev.map((d) =>
          d.id === drag.id
            ? {
                ...d,
                points: d.points.map((pt, i) => (i === drag.pointIndex ? { time, price } : pt)),
              }
            : d,
        ),
      );
    };
    const up = () => setDrag(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [drag, cellId]);

  const api: ChartApi | undefined = getChart(cellId);
  const visible: Drawing[] =
    api && size.w > 0 && size.h > 0 ? drawingsFor(drawings, symbol, timeframe) : [];

  const toPixel = (pt: DrawingPoint): Pixel | null => {
    if (!api) return null;
    const x = api.timeToX(pt.time);
    const y = api.priceToY(pt.price);
    if (x === null || y === null) return null;
    return { x, y };
  };

  /** Chuột → (time, price); null khi ngoài vùng giá/thời gian → bỏ qua. */
  const pointFromClient = (
    clientX: number,
    clientY: number,
  ): (Pixel & { point: DrawingPoint }) | null => {
    if (!api) return null;
    const el = containerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const time = api.xToTime(x);
    const price = api.yToPrice(y);
    if (time === null || price === null) return null;
    return { x, y, point: { time, price } };
  };

  const addDrawing = (type: DrawingType, points: DrawingPoint[], text?: string) => {
    const drawing: Drawing = {
      id: createDrawingId(),
      type,
      symbol,
      timeframe,
      points,
      color: DEFAULT_DRAWING_COLOR,
      createdAt: Date.now(),
      ...(text !== undefined ? { text } : {}),
    };
    setDrawings((prev) => [...prev, drawing]);
    setSelectedId(drawing.id);
  };

  const deleteDrawing = (id: string) => {
    setDrawings((prev) => deleteDrawingById(prev, id));
    setSelectedId((prev) => (prev === id ? null : prev));
    setContextMenu(null);
  };

  // B31: xóa tất cả hình vẽ của biểu đồ đang xem (đúng mã + khung). Các
  // mã/khung khác giữ nguyên (deleteAllDrawingsFor). Gọi sau khi người
  // dùng xác nhận ở thanh công cụ nổi (2 bước, tránh bấm nhầm).
  const deleteAllVisible = () => {
    setDrawings((prev) => deleteAllDrawingsFor(prev, symbol, timeframe));
    setSelectedId(null);
    setContextMenu(null);
    setConfirmClearAll(false);
  };

  // Phim Delete / Backspace xoa drawing dang chon (GĐ6, ADR-0025 —
  // ton dong GĐ3; B31 mo rong: dung voi moi tool, khong chi cursor).
  // - Dang ve do (pending != null): Delete huy diem dau dang cho thay
  //   vi xoa hinh da chon truoc do — tranh xoa nham khi dang dat diem.
  // - Khong co pending: Delete xoa hinh dang chon (neu co).
  // Bo qua khi dang go trong input/textarea/select (tranh xoa nham khi
  // go chu) va khi cell nay khong phai cell active.
  useEffect(() => {
    if (selectedId === null && pending === null) return undefined;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      if (store.activeCellId !== undefined && store.activeCellId !== cellId) return;
      const target = e.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) {
          return;
        }
      }
      e.preventDefault();
      if (pending !== null) {
        setPending(null);
        return;
      }
      if (selectedId !== null) deleteDrawing(selectedId);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // store doc truc tiep trong handler (khong dua vao deps) de tranh
    // dang ky lai moi khi store doi; chi selection/pending/cell moi doi
    // hanh vi.
  }, [selectedId, pending, cellId]);

  // Phim Escape dong menu chuot phai (B31).
  useEffect(() => {
    if (contextMenu === null) return undefined;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === "Escape") setContextMenu(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [contextMenu]);

  const handleCatcherClick = (e: ReactMouseEvent<SVGRectElement>) => {
    if (tool === "cursor" || tool === "erase") return;
    const hit = pointFromClient(e.clientX, e.clientY);
    if (!hit) return;
    if (tool === "hline" || tool === "vline") {
      addDrawing(tool, [hit.point]);
      return;
    }
    if (tool === "text") {
      setTextDraft(hit);
      setTextValue("");
      return;
    }
    if (!pending) {
      setPending(hit.point);
      return;
    }
    addDrawing(tool, [pending, hit.point]);
    setPending(null);
  };

  const handlePointerMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    setHover(pointFromClient(e.clientX, e.clientY));
  };

  const commitText = () => {
    if (!textDraft) return;
    const text = textValue.trim();
    if (text) addDrawing("text", [textDraft.point], text);
    setTextDraft(null);
    setTextValue("");
  };

  const onDrawingClick = (e: ReactMouseEvent, d: Drawing) => {
    e.stopPropagation();
    // B31: quyet dinh theo tool dang cam (resolveDrawingClickAction).
    // - erase: xoa ngay hinh do (nhu cu).
    // - cursor: chon hinh (nhu cu).
    // - tool ve (trend/fib/rect/...): CHON hinh thay vi khong lam gi.
    //   Truoc B31, click hinh khi dang cam tool ve khong chon duoc hinh
    //   nen khong co nut xoa / phim Delete khong tac dung. Neu dang ve
    //   do (pending != null) thi click hinh se huy diem dau dang cho va
    //   chon hinh do; click vung trong van bat dau ve hinh moi nhu cu.
    if (resolveDrawingClickAction(tool) === "delete") {
      deleteDrawing(d.id);
      return;
    }
    setPending(null);
    setSelectedId(d.id);
  };

  /** Chuột phải lên một hình vẽ → menu ngữ cảnh (B31): xóa hình này / xóa tất cả. */
  const onDrawingContextMenu = (e: ReactMouseEvent, d: Drawing) => {
    e.preventDefault();
    e.stopPropagation();
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setSelectedId(d.id);
    setContextMenu({
      x: Math.min(Math.max(0, e.clientX - rect.left), Math.max(0, size.w - 180)),
      y: Math.min(Math.max(0, e.clientY - rect.top), Math.max(0, size.h - 90)),
      id: d.id,
    });
  };

  const onHandlePointerDown = (e: ReactPointerEvent, id: string, pointIndex: number) => {
    e.stopPropagation();
    setSelectedId(id);
    setDrag({ id, pointIndex });
  };

  const label = (
    x: number,
    y: number,
    text: string,
    anchor: "start" | "end" = "start",
  ): ReactNode => (
    <text x={x} y={y} textAnchor={anchor} className="drawing-label">
      {text}
    </text>
  );

  const renderHandles = (d: Drawing, pts: Pixel[]): ReactNode => {
    if (d.id !== selectedId || !isTwoPointType(d.type)) return null;
    return pts.map((pt, i) => (
      <circle
        key={`h-${i}`}
        cx={pt.x}
        cy={pt.y}
        r={5}
        className="drawing-handle"
        onPointerDown={(e) => onHandlePointerDown(e, d.id, i)}
      />
    ));
  };

  const renderDrawing = (d: Drawing): ReactNode => {
    const selected = d.id === selectedId;
    const strokeWidth = selected ? 2.5 : 1.5;
    const common = {
      onClick: (e: ReactMouseEvent) => onDrawingClick(e, d),
      onContextMenu: (e: ReactMouseEvent) => onDrawingContextMenu(e, d),
      style: { pointerEvents: "auto" as const, cursor: tool === "erase" ? "pointer" : "default" },
    };
    const p0 = d.points[0];
    if (!p0) return null;

    if (d.type === "hline") {
      const y = api?.priceToY(p0.price);
      if (y === null || y === undefined) return null;
      return (
        <g key={d.id} {...common}>
          <line x1={0} y1={y} x2={size.w} y2={y} stroke="transparent" strokeWidth={14} />
          <line x1={0} y1={y} x2={size.w} y2={y} stroke={d.color} strokeWidth={strokeWidth} />
          {label(size.w - 6, y - 5, p0.price.toFixed(2), "end")}
        </g>
      );
    }

    if (d.type === "vline") {
      const x = api?.timeToX(p0.time);
      if (x === null || x === undefined) return null;
      return (
        <g key={d.id} {...common}>
          <line x1={x} y1={0} x2={x} y2={size.h} stroke="transparent" strokeWidth={14} />
          <line x1={x} y1={0} x2={x} y2={size.h} stroke={d.color} strokeWidth={strokeWidth} />
          {label(Math.min(x + 4, size.w - 50), 14, fmtTimeUtc(p0.time))}
        </g>
      );
    }

    if (d.type === "text") {
      const pt = toPixel(p0);
      if (!pt) return null;
      return (
        <g key={d.id} {...common}>
          <text x={pt.x} y={pt.y} className="drawing-text" fill={d.color}>
            {d.text ?? ""}
          </text>
        </g>
      );
    }

    const p1 = d.points[1];
    if (!p1) return null;
    const a = toPixel(p0);
    const b = toPixel(p1);
    if (!a || !b) return null;

    if (d.type === "trend") {
      let x1: number;
      let y1: number;
      let x2: number;
      let y2: number;
      if (a.x === b.x) {
        x1 = a.x;
        y1 = 0;
        x2 = a.x;
        y2 = size.h;
      } else {
        const m = (b.y - a.y) / (b.x - a.x);
        x1 = 0;
        y1 = a.y + m * (0 - a.x);
        x2 = size.w;
        y2 = a.y + m * (size.w - a.x);
      }
      return (
        <g key={d.id} {...common}>
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={14} />
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={d.color} strokeWidth={strokeWidth} />
          {renderHandles(d, [a, b])}
        </g>
      );
    }

    if (d.type === "rect") {
      return (
        <g key={d.id} {...common}>
          <rect
            x={Math.min(a.x, b.x)}
            y={Math.min(a.y, b.y)}
            width={Math.abs(b.x - a.x)}
            height={Math.abs(b.y - a.y)}
            fill={d.color}
            fillOpacity={selected ? 0.18 : 0.1}
            stroke={d.color}
            strokeWidth={strokeWidth}
          />
          {renderHandles(d, [a, b])}
        </g>
      );
    }

    if (d.type === "fib") {
      return (
        <g key={d.id} {...common}>
          {fibPrices(p0, p1).map(({ level, price }) => {
            const y = api?.priceToY(price);
            if (y === null || y === undefined) return null;
            return (
              <g key={`${d.id}-${level}`}>
                <line
                  x1={Math.min(a.x, b.x)}
                  y1={y}
                  x2={Math.max(a.x, b.x)}
                  y2={y}
                  stroke="transparent"
                  strokeWidth={12}
                />
                <line
                  x1={Math.min(a.x, b.x)}
                  y1={y}
                  x2={Math.max(a.x, b.x)}
                  y2={y}
                  stroke={d.color}
                  strokeWidth={level === 0 || level === 1 ? strokeWidth : 1}
                  strokeDasharray={level === 0.5 ? "4 3" : undefined}
                />
                {label(
                  Math.min(a.x, b.x) + 4,
                  y - 4,
                  `${(level * 100).toFixed(1)}% · ${price.toFixed(2)}`,
                )}
              </g>
            );
          })}
          {renderHandles(d, [a, b])}
        </g>
      );
    }

    // measure
    const info = measureInfo(p0, p1, timeframeToMs(timeframe));
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    return (
      <g key={d.id} {...common}>
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={14} />
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={d.color} strokeWidth={strokeWidth} />
        <circle cx={a.x} cy={a.y} r={3} fill={d.color} />
        <circle cx={b.x} cy={b.y} r={3} fill={d.color} />
        {label(
          Math.min(midX + 6, size.w - 160),
          midY - 6,
          `${fmtSigned(info.priceDiff, 2)} (${fmtSigned(info.pct, 2)}%, ${info.bars} nến)`,
        )}
      </g>
    );
  };

  /** Preview nét đứt khi đã đặt điểm đầu, chờ click thứ hai. */
  const renderPreview = (): ReactNode => {
    if (!pending || !hover || !isTwoPointType(tool as DrawingType)) return null;
    const a = toPixel(pending);
    if (!a) return null;
    const b = hover;
    if (tool === "rect") {
      return (
        <rect
          x={Math.min(a.x, b.x)}
          y={Math.min(a.y, b.y)}
          width={Math.abs(b.x - a.x)}
          height={Math.abs(b.y - a.y)}
          fill={DEFAULT_DRAWING_COLOR}
          fillOpacity={0.08}
          stroke={DEFAULT_DRAWING_COLOR}
          strokeWidth={1}
          strokeDasharray="4 3"
          pointerEvents="none"
        />
      );
    }
    if (tool === "fib") {
      return (
        <g pointerEvents="none">
          {fibPrices(pending, hover.point).map(({ level, price }) => {
            const y = api?.priceToY(price);
            if (y === null || y === undefined) return null;
            return (
              <line
                key={level}
                x1={Math.min(a.x, b.x)}
                y1={y}
                x2={Math.max(a.x, b.x)}
                y2={y}
                stroke={DEFAULT_DRAWING_COLOR}
                strokeWidth={1}
                strokeDasharray="4 3"
              />
            );
          })}
        </g>
      );
    }
    return (
      <line
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        stroke={DEFAULT_DRAWING_COLOR}
        strokeWidth={1}
        strokeDasharray="4 3"
        pointerEvents="none"
      />
    );
  };

  const selected = visible.find((d) => d.id === selectedId);
  const selectedPt = selected?.points[0] ? toPixel(selected.points[0]) : null;

  return (
    <div
      ref={containerRef}
      className={`drawings-overlay tool-${tool}`}
      onPointerMove={handlePointerMove}
      onPointerLeave={() => setHover(null)}
    >
      <svg className="drawings-svg" width={size.w} height={size.h}>
        {/* Click-catcher: chỉ nhận event khi tool vẽ đang active; tool
            "cursor" thì xuyên qua để chart nhận pan/crosshair. */}
        <rect
          x={0}
          y={0}
          width={size.w}
          height={size.h}
          fill="transparent"
          className={tool === "cursor" ? "catcher-off" : "catcher-on"}
          onClick={handleCatcherClick}
        />
        {(boxes ?? []).map((box, i) => {
          if (!api) return null;
          const x1 = api.timeToX(box.fromTime);
          const x2 = api.timeToX(box.toTime);
          const yTop = api.priceToY(box.top);
          const yBottom = api.priceToY(box.bottom);
          if (x1 === null || x2 === null || yTop === null || yBottom === null) return null;
          const color = OB_COLORS[box.side];
          return (
            <rect
              key={`ob-${i}`}
              x={Math.min(x1, x2)}
              y={Math.min(yTop, yBottom)}
              width={Math.abs(x2 - x1)}
              height={Math.abs(yBottom - yTop)}
              fill={color}
              fillOpacity={0.15}
              stroke={color}
              strokeOpacity={0.5}
              strokeWidth={1}
              pointerEvents="none"
            />
          );
        })}
        {visible.map((d) => renderDrawing(d))}
        {renderPreview()}
      </svg>
      {textDraft && (
        <input
          className="drawing-text-input"
          style={{
            left: Math.min(textDraft.x + 4, Math.max(0, size.w - 160)),
            top: Math.max(0, textDraft.y - 12),
          }}
          autoFocus
          value={textValue}
          placeholder="Nhập chữ…"
          onChange={(e) => setTextValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitText();
            if (e.key === "Escape") {
              setTextDraft(null);
              setTextValue("");
            }
          }}
          onBlur={commitText}
        />
      )}
      {selected && selectedPt && (
        <button
          type="button"
          className="drawing-delete-btn"
          title={t("drawings.deleteHint")}
          style={{
            left: Math.min(selectedPt.x + 8, Math.max(0, size.w - 70)),
            top: Math.max(0, selectedPt.y - 30),
          }}
          onClick={() => deleteDrawing(selected.id)}
        >
          ✕ Xóa
        </button>
      )}
      {visible.length > 0 && (
        <div className="drawing-actions-bar" role="toolbar">
          {confirmClearAll ? (
            <>
              <span className="drawing-actions-confirm-text">
                {t("drawings.deleteAllConfirm")} ({visible.length})
              </span>
              <button type="button" className="drawing-actions-danger" onClick={deleteAllVisible}>
                {t("drawings.deleteAllGo")}
              </button>
              <button type="button" onClick={() => setConfirmClearAll(false)}>
                {t("alert.cancelBtn")}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={selected === undefined}
                title={t("drawings.deleteSelected")}
                onClick={() => {
                  if (selected) deleteDrawing(selected.id);
                }}
              >
                ✕ {t("drawings.deleteSelected")}
              </button>
              <button
                type="button"
                title={`${t("drawings.deleteAll")} (${visible.length})`}
                onClick={() => setConfirmClearAll(true)}
              >
                🗑 {t("drawings.deleteAll")}
              </button>
            </>
          )}
        </div>
      )}
      {contextMenu && (
        <>
          <div
            className="drawing-context-backdrop"
            onClick={() => setContextMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setContextMenu(null);
            }}
          />
          <div
            className="drawing-context-menu"
            style={{ left: contextMenu.x, top: contextMenu.y }}
            role="menu"
          >
            <button
              type="button"
              role="menuitem"
              className="danger"
              onClick={() => deleteDrawing(contextMenu.id)}
            >
              {t("drawings.deleteThis")}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setContextMenu(null);
                setConfirmClearAll(true);
              }}
            >
              {t("drawings.deleteAll")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
