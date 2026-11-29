import { useState } from "react";
import { useAppStore } from "../store.js";
import type { SourceMode } from "../store.js";
import { useT } from "../i18n.js";
import { getEngine } from "../engine/engine.js";
import { PRESET_TREND_MOMENTUM } from "@goldpulse/indicators";

/**
 * Nhan qua useT(); key chua co trong dictionary cua nhom A thi dung
 * tieng Viet truc tiep (fallback) — danh sach key xem bao cao nhom D.
 */
function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

/** Key con thieu de lay du lieu live (dac ta muc 8) — chi liet ke, khong nhap key o day. */
const MISSING_KEYS: readonly { name: string; detail: string }[] = [
  { name: "Twelve Data", detail: "vàng live + huấn luyện AI cho vàng" },
  { name: "AllTick", detail: "" },
  { name: "OANDA", detail: "tài khoản + token + accountID" },
  { name: "MarketAux / FRED / goldApi.dev / CoinGecko Demo", detail: "" },
];

/** Man hinh lan dau mo app — tuyen bo rui ro (doc muc 1, muc 9) + chon nguon + preset mau. */
export function FirstRunModal() {
  const t = useT();
  const { firstRunAck, ackFirstRun, sourceMode, setSourceMode, addIndicator, setNotice } =
    useAppStore();
  // Mac dinh theo che do nguon hien tai cua engine (store phan anh engine — dac ta muc 2).
  const [mode, setMode] = useState<SourceMode>(sourceMode);
  const [applyPreset, setApplyPreset] = useState(true);

  if (firstRunAck) return null;

  async function handleAccept(): Promise<void> {
    if (applyPreset) {
      // Them preset vao cell 1; addIndicator tu chan gioi han 10 (TC-12).
      for (const defId of PRESET_TREND_MOMENTUM) {
        addIndicator("c1", defId);
      }
    }
    if (mode !== sourceMode) {
      try {
        await getEngine().setSourceMode(mode);
        setSourceMode(mode);
      } catch {
        setNotice(
          tx(t, "chrome.engineNotReady", "Chưa khởi tạo engine — giữ nguyên nguồn hiện tại"),
        );
      }
    }
    ackFirstRun();
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Tuyên bố rủi ro">
      <div className="modal">
        <h2>{tx(t, "chrome.firstRunTitle", "Chào mừng đến GoldPulse Desktop")}</h2>
        <div className="risk">
          <strong>⚠ Cảnh báo rủi ro:</strong> Giao dịch vàng / coin dùng đòn bẩy có rủi ro mất vốn
          cao. GoldPulse Desktop chỉ phân tích và cảnh báo —
          <strong> không phải khuyến nghị đầu tư</strong>, không tự đặt lệnh giao dịch.
        </div>
        <div className="gp-modal-section">
          <strong>{tx(t, "chrome.sourceChoice", "Nguồn dữ liệu")}</strong>
          <label className="gp-radio-row">
            <input
              type="radio"
              name="gp-source"
              value="demo"
              checked={mode === "demo"}
              onChange={() => setMode("demo")}
            />
            {tx(t, "top.sourceDemo", "Demo")} — {tx(t, "notice.demoBadge", "Dữ liệu mẫu (demo)")}
          </label>
          <label className="gp-radio-row">
            <input
              type="radio"
              name="gp-source"
              value="live"
              checked={mode === "live"}
              onChange={() => setMode("live")}
            />
            {tx(t, "top.sourceLive", "Live")}
          </label>
        </div>
        <div className="gp-modal-section">
          <strong>{tx(t, "chrome.missingKeysTitle", "Key còn thiếu để lấy dữ liệu live")}</strong>
          <ul className="gp-modal-list">
            {MISSING_KEYS.map((k) => (
              <li key={k.name}>
                {k.name}
                {k.detail ? ` (${k.detail})` : ""}
              </li>
            ))}
          </ul>
          <p className="gp-modal-note">
            {tx(t, "chrome.missingKeysNote", "Cài key ở màn Cài đặt (GĐ5) — không nhập key ở đây")}
          </p>
        </div>
        <label className="gp-check-row">
          <input
            type="checkbox"
            checked={applyPreset}
            onChange={(e) => setApplyPreset(e.target.checked)}
          />
          {tx(t, "chrome.applyPreset", "Áp dụng preset mẫu (Xu hướng + Động lượng)")}
        </label>
        <button onClick={() => void handleAccept()}>
          {tx(t, "chrome.firstRunAccept", "Tôi đã hiểu — tiếp tục")}
        </button>
      </div>
    </div>
  );
}
