import { useEffect, useState } from "react";
import { useAppStore } from "../store.js";
import type { CandleType, LayoutMode, SourceMode } from "../store.js";
import { useT } from "../i18n.js";
import { getEngine } from "../engine/engine.js";
import { useExecutionStore } from "../engine/executionStore.js";
import { AlertDialog } from "./AlertDialog.js";
import {
  deleteTemplate,
  loadTemplates,
  saveCurrentTemplate,
  type SavedTemplate,
} from "../shortcuts.js";
import {
  chartTemplateFileName,
  serializeChartTemplate,
  tryParseChartTemplate,
  upsertSavedTemplate,
} from "../chart-template-io.js";
import { pickJsonFile, saveJsonFile } from "../json-file.js";
import "../chrome.css";

const TIMEFRAMES = ["M1", "M3", "M5", "M9", "M15", "M20", "M30", "M45", "H1", "H4", "D1"];
const SYMBOLS = ["XAUUSD", "BTCUSDT", "ETHUSDT", "XAGUSD"];
const LAYOUTS: readonly LayoutMode[] = [1, 2, 4];

/**
 * Nhan qua useT(); key chua co trong dictionary cua nhom A thi dung
 * tieng Viet truc tiep (fallback) — danh sach key xem bao cao nhom D.
 */
function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

function isCustomTimeframe(tf: string): boolean {
  return /^M\d+$/.test(tf) && !TIMEFRAMES.includes(tf);
}

export function TopBar() {
  const t = useT();
  // GD8: badge PAPER + nut DUNG KHAN (doc tu execution store).
  const killSwitchOn = useExecutionStore((s) => s.killSwitchOn);
  const enableKillSwitch = useExecutionStore((s) => s.enableKillSwitch);
  // S3 PR C: badge theo mode giao dich (PAPER xam/xanh | LIVE do + ten account).
  const mode = useExecutionStore((s) => s.mode);
  const liveAccount = useExecutionStore((s) => s.liveAccount);
  const {
    language,
    setLanguage,
    sourceMode,
    setSourceMode,
    layout,
    setLayout,
    cells,
    activeCellId,
    setCellSymbol,
    setCellTimeframe,
    setCellCandleType,
    applyTemplate,
    openLibrary,
    openAlertDialog,
    openSettings,
    setNotice,
  } = useAppStore();
  const activeCell = cells.find((c) => c.id === activeCellId) ?? cells[0];

  const [customInput, setCustomInput] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [templates, setTemplates] = useState<SavedTemplate[]>([]);
  const [switching, setSwitching] = useState(false);

  // Hien so phut cua khung tuy bien dang dung trong o nhap.
  useEffect(() => {
    if (activeCell && isCustomTimeframe(activeCell.timeframe)) {
      setCustomInput(activeCell.timeframe.slice(1));
    } else {
      setCustomInput("");
    }
  }, [activeCell?.timeframe]);

  if (!activeCell) return null;

  function applyCustomTimeframe(): void {
    const n = Number(customInput);
    if (!/^\d+$/.test(customInput) || !Number.isInteger(n) || n < 1 || n > 1440) {
      setNotice(tx(t, "notice.invalidTimeframe", "Khung tùy chỉnh phải là số nguyên 1–1440 phút"));
      return;
    }
    setCellTimeframe(activeCellId, `M${n}`);
  }

  function openTemplateMenu(): void {
    setTemplates(loadTemplates());
    setMenuOpen((v) => !v);
  }

  function handleSaveTemplate(): void {
    saveCurrentTemplate();
    setTemplates(loadTemplates());
  }

  function handleLoadTemplate(tpl: SavedTemplate): void {
    applyTemplate(tpl.layout, tpl.cells);
    setTemplates(loadTemplates());
    setMenuOpen(false);
    setNotice(`${tx(t, "notice.templateLoaded", "Đã tải template")} "${tpl.name}"`);
  }

  function handleDeleteTemplate(name: string): void {
    deleteTemplate(name);
    setTemplates(loadTemplates());
  }

  /** FR-11 (GĐ5 nhóm C): xuất layout + cell hiện tại ra file .json. */
  async function handleExportTemplate(): Promise<void> {
    const { layout, cells } = useAppStore.getState();
    const hhmm = new Date().toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    const tpl: SavedTemplate = { name: `Template ${hhmm}`, layout, cells };
    try {
      const path = await saveJsonFile(chartTemplateFileName(tpl.name), serializeChartTemplate(tpl));
      setNotice(`${tx(t, "preset.templateExported", "Đã xuất template")} "${tpl.name}": ${path}`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
    setMenuOpen(false);
  }

  /** FR-11 (GĐ5 nhóm C): nhập template từ file .json, lưu vào danh sách GĐ3 rồi áp dụng. */
  async function handleImportTemplate(): Promise<void> {
    setMenuOpen(false);
    let text: string | null;
    try {
      text = await pickJsonFile();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
      return;
    }
    if (text === null) return; // người dùng hủy chọn file
    const res = tryParseChartTemplate(text);
    if (!res.ok) {
      setNotice(res.error);
      return;
    }
    if (!upsertSavedTemplate(res.template)) {
      setNotice(
        tx(
          t,
          "preset.templateSaveFailed",
          "Không lưu được template — bộ nhớ trình duyệt không ghi được",
        ),
      );
      return;
    }
    applyTemplate(res.template.layout, res.template.cells);
    setTemplates(loadTemplates());
    setNotice(`${tx(t, "preset.templateImported", "Đã nhập template")} "${res.template.name}"`);
  }

  async function switchSource(mode: SourceMode): Promise<void> {
    if (mode === sourceMode || switching) return;
    setSwitching(true);
    try {
      // Goi engine truoc; thanh cong moi doi store (dac ta muc 8).
      await getEngine().setSourceMode(mode);
      setSourceMode(mode);
    } catch (err) {
      const detail = err instanceof Error ? `: ${err.message}` : "";
      setNotice(`${tx(t, "chrome.sourceSwitchFailed", "Không đổi được nguồn dữ liệu")}${detail}`);
    } finally {
      setSwitching(false);
    }
  }

  return (
    <header className="topbar">
      <div className="tabs" role="tablist" aria-label="Mã giao dịch">
        {SYMBOLS.map((s) => (
          <button
            key={s}
            className={activeCell.symbol === s ? "active" : ""}
            onClick={() => setCellSymbol(activeCellId, s)}
          >
            {s}
          </button>
        ))}
        <button
          title={tx(t, "notice.addSymbolGd5", "Thêm mã qua cấu hình — GĐ5")}
          onClick={() => setNotice(tx(t, "notice.addSymbolGd5", "Thêm mã qua cấu hình — GĐ5"))}
        >
          +
        </button>
      </div>
      <span className="sep" />
      <div className="tabs" aria-label="Khung thời gian">
        {TIMEFRAMES.map((tf) => (
          <button
            key={tf}
            className={activeCell.timeframe === tf ? "active" : ""}
            onClick={() => setCellTimeframe(activeCellId, tf)}
          >
            {tf}
          </button>
        ))}
        <input
          aria-label="Khung tùy biến (phút)"
          className={isCustomTimeframe(activeCell.timeframe) ? "gp-custom-tf-active" : ""}
          placeholder={tx(t, "chrome.timeframeCustomPlaceholder", "Khung N phút")}
          value={customInput}
          onChange={(e) => setCustomInput(e.target.value.replace(/[^0-9]/g, ""))}
          onKeyDown={(e) => {
            if (e.key === "Enter") applyCustomTimeframe();
          }}
          style={{ width: 110 }}
        />
      </div>
      <span className="sep" />
      <select
        aria-label="Kiểu nến"
        value={activeCell.candleType}
        onChange={(e) => setCellCandleType(activeCellId, e.target.value as CandleType)}
      >
        <option value="candles">{tx(t, "chrome.candleCandles", "Nến Nhật")}</option>
        <option value="heikin-ashi">{tx(t, "chrome.candleHeikinAshi", "Heikin Ashi")}</option>
        <option value="line">{tx(t, "chrome.candleLine", "Đường")}</option>
      </select>
      <span className="sep" />
      <div className="tabs" aria-label="Layout">
        {LAYOUTS.map((n) => (
          <button key={n} className={layout === n ? "active" : ""} onClick={() => setLayout(n)}>
            {n} ô
          </button>
        ))}
      </div>
      <span className="sep" />
      <button onClick={openLibrary}>{tx(t, "top.indicators", "Chỉ báo")}</button>
      <button onClick={() => openSettings()}>{tx(t, "top.settings", "Cài đặt")}</button>
      <button
        title={tx(t, "tools.bell", "Cảnh báo tại giá")}
        onClick={() => openAlertDialog({ preset: "trend-buy" })}
      >
        {tx(t, "top.alerts", "Cảnh báo")}
      </button>
      <AlertDialog />
      <div className="gp-template-wrap">
        <button onClick={openTemplateMenu} aria-haspopup="true" aria-expanded={menuOpen}>
          {tx(t, "top.template", "Template")}
        </button>
        {menuOpen && (
          <div className="gp-template-menu" role="menu">
            <button
              className="gp-template-item"
              onClick={() => {
                handleSaveTemplate();
                setMenuOpen(false);
              }}
            >
              {tx(t, "chrome.saveTemplate", "Lưu template hiện tại (Ctrl+S)")}
            </button>
            <button className="gp-template-item" onClick={handleExportTemplate}>
              {tx(t, "preset.exportTemplate", "Xuất template (.json)")}
            </button>
            <button className="gp-template-item" onClick={() => void handleImportTemplate()}>
              {tx(t, "preset.importTemplate", "Nhập template (.json)")}
            </button>
            {templates.length === 0 && (
              <div className="gp-template-empty">
                {tx(t, "chrome.noTemplates", "Chưa có template đã lưu")}
              </div>
            )}
            {templates.map((tpl) => (
              <div key={tpl.name} className="gp-template-row">
                <button
                  className="gp-template-item gp-template-name"
                  onClick={() => handleLoadTemplate(tpl)}
                >
                  {tpl.name}
                </button>
                <button
                  className="gp-template-delete"
                  title={tx(t, "chrome.deleteTemplate", "Xóa template")}
                  onClick={() => handleDeleteTemplate(tpl.name)}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      <span className="sep" />
      <div className="tabs" aria-label="Ngôn ngữ">
        <button className={language === "vi" ? "active" : ""} onClick={() => setLanguage("vi")}>
          VI
        </button>
        <button className={language === "en" ? "active" : ""} onClick={() => setLanguage("en")}>
          EN
        </button>
      </div>
      <span className="sep" />
      <div className="tabs" aria-label="Nguồn dữ liệu">
        <button
          className={sourceMode === "ready" ? "active" : ""}
          disabled={switching}
          onClick={() => void switchSource("ready")}
        >
          {tx(t, "top.sourceReady", "Dùng ngay")}
        </button>
        <button
          className={sourceMode === "demo" ? "active" : ""}
          disabled={switching}
          onClick={() => void switchSource("demo")}
        >
          {tx(t, "top.sourceDemo", "Demo")}
        </button>
        <button
          className={sourceMode === "live" ? "active" : ""}
          disabled={switching}
          onClick={() => void switchSource("live")}
        >
          {tx(t, "top.sourceLive", "Live")}
        </button>
      </div>
      {/* V11-3b (spec §2.2–§2.3): mode ready lan ca live + demo nen khong
          dung badge demo toan cuc nua — badge theo mode. */}
      {sourceMode === "ready" && (
        <span className="gp-badge-ready">{tx(t, "top.sourceReady", "Dùng ngay")}</span>
      )}
      {sourceMode === "demo" && (
        <span className="gp-badge-demo">{tx(t, "notice.demoBadge", "Dữ liệu mẫu (demo)")}</span>
      )}
      <span className="sep" />
      {mode === "LIVE" ? (
        <span
          className="gp-badge-live"
          title={`Chế độ Live — lệnh thật tới MT5${
            liveAccount !== null ? ` (tài khoản ${liveAccount.login} — ${liveAccount.server})` : ""
          }`}
        >
          LIVE{liveAccount !== null ? ` ${liveAccount.login}` : ""}
        </span>
      ) : (
        <span className="gp-badge-paper" title="Chế độ Paper — giả lập, không tiền thật">
          PAPER
        </span>
      )}
      <button
        className="gp-killswitch-btn"
        title="Dừng khẩn (Ctrl+Shift+K) — chặn lệnh mới và tạm dừng cảnh báo"
        onClick={() => {
          if (killSwitchOn) {
            setNotice(
              "DỪNG KHẨN đang bật — tắt bằng nút “Tiếp tục giao dịch” trong Cài đặt → Rủi ro",
            );
            return;
          }
          enableKillSwitch();
        }}
        aria-pressed={killSwitchOn}
      >
        {killSwitchOn ? "● DỪNG KHẨN: ĐANG BẬT" : "DỪNG KHẨN"}
      </button>
    </header>
  );
}
