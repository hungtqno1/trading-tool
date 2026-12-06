import { useEffect, useState } from "react";
import { useAppStore } from "../store.js";
import type { SourceMode } from "../store.js";
import { useT } from "../i18n.js";
import { getEngine } from "../engine/engine.js";
import { PRESET_TREND_MOMENTUM } from "@goldpulse/indicators";
import { getCredentialStore } from "../credentials/tauriCredentialStore.js";
import type { CredentialId } from "@goldpulse/providers/src/credentials.js";
import {
  allDataKeysConfigured,
  computeMissingKeys,
  type MissingKeyRow,
} from "../settings/settingsLogic.js";

/**
 * Nhan qua useT(); key chua co trong dictionary cua nhom A thi dung
 * tieng Viet truc tiep (fallback) — danh sach key xem bao cao nhom D.
 */
function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

/** Id key du lieu live ma man chao mung theo doi (khop MISSING_KEY_GROUPS). V11-3b (D-38): bo OANDA. */
const DATA_KEY_IDS: readonly CredentialId[] = [
  "twelvedata",
  "alltick",
  "marketaux",
  "fred",
  "goldapi",
  "coingecko",
];

/** Man hinh lan dau mo app — tuyen bo rui ro (doc muc 1, muc 9) + chon nguon + preset mau. */
export function FirstRunModal() {
  const t = useT();
  const {
    firstRunAck,
    ackFirstRun,
    sourceMode,
    setSourceMode,
    addIndicator,
    setNotice,
    settingsOpen,
    openSettings,
  } = useAppStore();
  // Mac dinh theo che do nguon hien tai cua engine (store phan anh engine — dac ta muc 2).
  const [mode, setMode] = useState<SourceMode>(sourceMode);
  const [applyPreset, setApplyPreset] = useState(true);
  // Key con thieu de lay du lieu live — doc THAT tu CredentialStore (GD5,
  // nhom D), khong con danh sach cung nhu GD3; cap nhat lai khi dong man
  // Cai dat (nguoi dung vua nhap key xong).
  const [missing, setMissing] = useState<MissingKeyRow[]>([]);
  const [keysReady, setKeysReady] = useState(false);

  useEffect(() => {
    if (firstRunAck || settingsOpen) return;
    let cancelled = false;
    void (async () => {
      const store = getCredentialStore();
      const configured: Partial<Record<CredentialId, boolean>> = {};
      for (const id of DATA_KEY_IDS) configured[id] = await store.has(id);
      if (cancelled) return;
      setMissing(computeMissingKeys(configured));
      setKeysReady(allDataKeysConfigured(configured));
    })();
    return () => {
      cancelled = true;
    };
  }, [firstRunAck, settingsOpen]);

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
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={tx(t, "chrome.firstRunDialogLabel", "Tuyên bố rủi ro")}
    >
      <div className="modal">
        <h2>{tx(t, "chrome.firstRunTitle", "Chào mừng đến GoldPulse Desktop")}</h2>
        <div className="risk">
          <strong>{tx(t, "chrome.firstRunRiskTitle", "⚠ Cảnh báo rủi ro:")}</strong>{" "}
          {tx(
            t,
            "chrome.firstRunRiskBody",
            "Giao dịch vàng / coin dùng đòn bẩy có rủi ro mất vốn cao. GoldPulse Desktop chỉ phân tích và cảnh báo — không phải khuyến nghị đầu tư, không tự đặt lệnh giao dịch.",
          )}
        </div>
        <div className="gp-modal-section">
          <strong>{tx(t, "chrome.sourceChoice", "Nguồn dữ liệu")}</strong>
          <label className="gp-radio-row">
            <input
              type="radio"
              name="gp-source"
              value="ready"
              checked={mode === "ready"}
              onChange={() => setMode("ready")}
            />
            {tx(t, "top.sourceReady", "Dùng ngay")} —{" "}
            {tx(t, "chrome.readyDesc", "Coin live ngay, vàng dùng dữ liệu mẫu tới khi nhập key")}
          </label>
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
          {keysReady ? (
            <p className="gp-modal-note">
              {tx(t, "settings.allKeysConfigured", "Đã cấu hình đủ key live.")}
            </p>
          ) : (
            <ul className="gp-modal-list">
              {missing.map((k) => (
                <li key={k.name}>
                  {k.name}
                  {k.detail ? ` (${k.detail})` : ""}
                </li>
              ))}
            </ul>
          )}
          <p className="gp-modal-note">
            {tx(t, "chrome.missingKeysNote", "Cài key ở màn Cài đặt (GĐ5) — không nhập key ở đây")}
          </p>
          {/* V11-3b (spec §3.1): mo Cai dat va cuon toi nhom Twelve Data. */}
          <button type="button" onClick={() => openSettings("Twelve Data")}>
            {tx(t, "settings.enterGoldKey", "Nhập key vàng live")}
          </button>
          <button type="button" onClick={() => openSettings()}>
            {tx(t, "settings.openSettings", "Mở Cài đặt")}
          </button>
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
