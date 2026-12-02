import { useAppStore } from "../store.js";
import type { DrawingTool } from "../store.js";
import { useT } from "../i18n.js";
import { getEngine } from "../engine/engine.js";
import { getChart } from "./chart-registry.js";
import { openPriceAlertDialog } from "./AlertDialog.js";

/**
 * Nhan qua useT(); key chua co trong dictionary cua nhom A thi dung
 * tieng Viet truc tiep (fallback) — danh sach key xem bao cao nhom D.
 */
function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

const TOOLS: readonly { id: DrawingTool; label: string; key: string; fallback: string }[] = [
  { id: "cursor", label: "↖", key: "tools.cursor", fallback: "Con trỏ" },
  { id: "hline", label: "—", key: "tools.hline", fallback: "Đường ngang" },
  { id: "vline", label: "|", key: "tools.vline", fallback: "Đường dọc" },
  { id: "trend", label: "╲", key: "tools.trend", fallback: "Trendline" },
  { id: "rect", label: "▭", key: "tools.rect", fallback: "Hình chữ nhật" },
  { id: "fib", label: "Fib", key: "tools.fib", fallback: "Fibonacci" },
  { id: "text", label: "T", key: "tools.text", fallback: "Chữ" },
  { id: "measure", label: "↔", key: "tools.measure", fallback: "Thước đo" },
  { id: "erase", label: "⌫", key: "tools.erase", fallback: "Xóa" },
];

export function LeftToolbar() {
  const t = useT();
  const { drawingTool, setDrawingTool, activeCellId, cells, setNotice } = useAppStore();
  const activeCell = cells.find((c) => c.id === activeCellId) ?? cells[0];
  // V11-3b (spec §6.1): nut phat lai chi bat cho o dang o nguon demo —
  // o mode ready, o coin live khong phat lai duoc.
  const activeSource = useAppStore((s) =>
    activeCell ? s.sourceStates[activeCell.symbol]?.source : undefined,
  );

  function handleScreenshot(): void {
    if (!activeCell) {
      setNotice(tx(t, "chrome.screenshotNoChart", "Chưa có biểu đồ để chụp ảnh"));
      return;
    }
    const entry = getChart(activeCellId);
    if (!entry) {
      setNotice(tx(t, "chrome.screenshotNoChart", "Chưa có biểu đồ để chụp ảnh"));
      return;
    }
    try {
      const canvas = entry.chart.takeScreenshot();
      canvas.toBlob((blob) => {
        if (!blob) {
          setNotice(tx(t, "notice.screenshotFailed", "Chụp ảnh thất bại"));
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `goldpulse-${activeCell.symbol}-${activeCell.timeframe}-${Date.now()}.png`;
        a.click();
        URL.revokeObjectURL(url);
      }, "image/png");
    } catch {
      setNotice(tx(t, "notice.screenshotFailed", "Chụp ảnh thất bại"));
    }
  }

  function handleReplay(): void {
    if (activeSource !== "demo") {
      setNotice(tx(t, "chrome.replayDemoOnly", "Phát lại chỉ có ở ô dữ liệu demo"));
      return;
    }
    try {
      getEngine().replayDemo(activeCell?.symbol);
    } catch {
      setNotice(tx(t, "chrome.replayFailed", "Không phát lại được dữ liệu demo"));
    }
  }

  return (
    <nav className="toolbar" aria-label="Công cụ vẽ">
      {TOOLS.map((tool) => (
        <button
          key={tool.id}
          className={drawingTool === tool.id ? "active" : ""}
          aria-pressed={drawingTool === tool.id}
          title={tx(t, tool.key, tool.fallback)}
          onClick={() => setDrawingTool(tool.id)}
        >
          {tool.label}
        </button>
      ))}
      <button title={tx(t, "tools.bell", "Cảnh báo tại giá")} onClick={openPriceAlertDialog}>
        🔔
      </button>
      <button title={tx(t, "tools.camera", "Chụp ảnh")} onClick={handleScreenshot}>
        📷
      </button>
      <button title={tx(t, "tools.replay", "Phát lại")} onClick={handleReplay}>
        ▶
      </button>
    </nav>
  );
}
