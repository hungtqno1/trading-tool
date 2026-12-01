import { useEffect } from "react";
import { useAppStore } from "./store.js";
import type { ChartCellState, LayoutMode } from "./store.js";
import { STRINGS } from "./i18n.js";
import { openPriceAlertDialog } from "./components/AlertDialog.js";
import { getExecutionService } from "./engine/executionStore.js";

/** Key localStorage luu template (dac ta muc 8). Chi luu layout + cell, khong luu key. */
export const TEMPLATE_KEY = "goldpulse.templates.v1";

export interface SavedTemplate {
  name: string;
  layout: LayoutMode;
  cells: ChartCellState[];
}

function isSavedTemplate(v: unknown): v is SavedTemplate {
  if (typeof v !== "object" || v === null) return false;
  const o = v as { name?: unknown; layout?: unknown; cells?: unknown };
  return (
    typeof o.name === "string" &&
    (o.layout === 1 || o.layout === 2 || o.layout === 4) &&
    Array.isArray(o.cells)
  );
}

/** Doc cac template da luu; file loi hoac sai dinh dang thi tra danh sach rong. */
export function loadTemplates(): SavedTemplate[] {
  try {
    const raw = localStorage.getItem(TEMPLATE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isSavedTemplate);
  } catch {
    return [];
  }
}

/** Ghi danh sach template (GĐ5 nhom C dung de upsert template nhap tu file). */
export function storeTemplates(list: SavedTemplate[]): boolean {
  try {
    localStorage.setItem(TEMPLATE_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/** Xoa 1 template theo ten; tra false neu khong tim thay hoac khong luu duoc. */
export function deleteTemplate(name: string): boolean {
  const all = loadTemplates();
  const kept = all.filter((t) => t.name !== name);
  if (kept.length === all.length) return false;
  return storeTemplates(kept);
}

/**
 * Luu layout + toan bo cell hien tai thanh template moi.
 * Ten mac dinh "Template HH:MM" (gio may). Tra ten template neu luu duoc,
 * null neu khong luu duoc (da dat notice).
 */
export function saveCurrentTemplate(): string | null {
  const { layout, cells, setNotice, language } = useAppStore.getState();
  const hhmm = new Date().toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const name = `Template ${hhmm}`;
  const ok = storeTemplates([...loadTemplates(), { name, layout, cells }]);
  if (!ok) {
    setNotice("Không lưu được template — bộ nhớ trình duyệt không ghi được");
    return null;
  }
  // Dung key dictionary neu co (nhom A), neu khong thi tieng Viet truc tiep.
  const saved = STRINGS[language]?.["notice.templateSaved"] ?? "Đã lưu template";
  setNotice(`${saved} "${name}"`);
  return name;
}

/** "1"–"9" doi khung cua cell dang active (dac ta muc 8). */
const SHORTCUT_TIMEFRAMES = ["M1", "M3", "M5", "M9", "M15", "M20", "M30", "M45", "H1"] as const;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || target.isContentEditable;
}

/**
 * Phim tat toan cuc (dac ta muc 8):
 * "/" mo thu vien chi bao; "1"–"9" doi khung cell active;
 * Ctrl+S luu template; Alt+A mo dialog canh bao gia tai gia con tro
 * (GD4 — gia tick moi nhat neu khong lay duoc gia con tro). Bo qua khi
 * dang go trong input/select/textarea.
 * Rieng Delete/Backspace xoa drawing dang chon thi xu ly trong
 * DrawingsOverlay (chi cell active, tool cursor) — GĐ6, ADR-0025.
 */
export function useShortcuts(): void {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent): void {
      if (isTypingTarget(e.target)) return;
      const s = useAppStore.getState();

      if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        saveCurrentTemplate();
        return;
      }
      if (e.altKey && (e.key === "a" || e.key === "A")) {
        e.preventDefault();
        // Alt+A: mo dialog canh bao gia tai gia con tro (neu lay duoc) —
        // khong lay duoc thi dung gia tick moi nhat, dialog ghi ro nguon gia.
        openPriceAlertDialog();
        return;
      }
      // GD8: Ctrl+Shift+K CHI BAT DUNG KHAN (1 click, khong hoi them).
      // Tat phai qua nut "Tiep tuc giao dich" + checkbox da kiem tra tai
      // khoan o Risk Settings — phim tat khong duoc tat (an toan).
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        const service = getExecutionService();
        if (service === null) return;
        if (service.isKillSwitchOn()) {
          s.setNotice(
            "DỪNG KHẨN đang bật — tắt bằng nút “Tiếp tục giao dịch” trong Cài đặt → Rủi ro",
          );
          return;
        }
        service.enableKillSwitch("user", "Phím tắt Ctrl+Shift+K");
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === "/") {
        s.openLibrary();
        return;
      }
      const idx = SHORTCUT_TIMEFRAMES.indexOf(e.key as (typeof SHORTCUT_TIMEFRAMES)[number]);
      if (idx >= 0) {
        const tf = SHORTCUT_TIMEFRAMES[idx];
        if (tf !== undefined) s.setCellTimeframe(s.activeCellId, tf);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
