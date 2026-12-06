import { useAppStore, countRunningAlerts } from "../store.js";
import { useT } from "../i18n.js";
import { useUpdateStore } from "../updater/updateStore.js";
import {
  MISSING_TWELVE_DATA_KEY_NOTE_EN,
  MISSING_TWELVE_DATA_KEY_NOTE_VI,
} from "../engine/engine.js";

/**
 * Nhan qua useT(); key chua co trong dictionary cua nhom A thi dung
 * tieng Viet truc tiep (fallback) — danh sach key xem bao cao nhom D.
 */
function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

const VN_TIME = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

/**
 * Ten provider theo nguon cua tung ma (V11-3b, D-40): demo = Replay,
 * live theo ma. Nhan "source" do engine set theo sourceFor — o mode
 * ready, vang demo hien "Replay (demo)" chu khong phai "Twelve Data".
 */
function providerName(source: "demo" | "live" | undefined, symbol: string): string {
  if (source === "demo") return "Replay (demo)";
  if (symbol === "XAUUSD" || symbol === "XAGUSD") return "Twelve Data";
  return "Binance";
}

export function StatusBar() {
  const t = useT();
  const { cells, activeCellId, sourceStates, serverNowMs } = useAppStore();
  const openSettings = useAppStore((s) => s.openSettings);
  // Ban moi da tim thay o lan kiem tra khi mo app (FR-21, GĐ6 nhom B):
  // bam de mo man Cai dat — muc Cap nhat phan mem.
  const availableUpdate = useUpdateStore((s) => s.availableUpdate);
  const running = useAppStore((s) =>
    countRunningAlerts({ rules: s.rules, alertStates: s.alertStates }),
  );
  const activeCell = cells.find((c) => c.id === activeCellId) ?? cells[0];
  const symbol = activeCell?.symbol ?? "XAUUSD";
  const state = sourceStates[symbol];
  const light = state?.light ?? "grey";
  const isGold = symbol === "XAUUSD" || symbol === "XAGUSD";
  // V11-3b (spec §3.1): ma vang dang demo / thieu key thi cho nut mo Cai
  // dat dung nhom Twelve Data de nhap key live. Note song ngu (Bug 2)
  // nen so sanh ca 2 ban.
  const showGoldKeyButton =
    isGold &&
    (state?.source === "demo" ||
      state?.note === MISSING_TWELVE_DATA_KEY_NOTE_VI ||
      state?.note === MISSING_TWELVE_DATA_KEY_NOTE_EN);
  const serverTime = serverNowMs > 0 ? VN_TIME.format(new Date(serverNowMs)) : "—";

  return (
    <footer className="statusbar">
      <span>
        <span className={`gp-dot gp-dot--${light}`} />
        {tx(t, "status.source", "Nguồn")}: {providerName(state?.source, symbol)}
        {state?.note ? <span className="gp-status-note"> — {state.note}</span> : null}
      </span>
      {showGoldKeyButton && (
        <button
          type="button"
          className="gp-status-key-btn"
          onClick={() => openSettings("Twelve Data")}
        >
          {tx(t, "settings.enterGoldKey", "Nhập key vàng live")}
        </button>
      )}
      <span>
        {tx(t, "status.latency", "Độ trễ")}:{" "}
        {state?.latencyMs != null ? `${state.latencyMs} ms` : "—"}
      </span>
      <span>
        {tx(t, "status.alertsRunning", "Cảnh báo đang chạy")}: {running}
      </span>
      <span>
        {tx(t, "status.serverTime", "Giờ server")}: {serverTime}
      </span>
      {state?.marketClosed && (
        <span className="gp-market-closed">
          {tx(t, "status.marketClosed", "Thị trường đóng cửa")}
        </span>
      )}
      <span>GoldPulse Desktop v0.2.1</span>
      {availableUpdate !== null && (
        <span
          role="button"
          tabIndex={0}
          style={{ cursor: "pointer", textDecoration: "underline" }}
          onClick={() => openSettings()}
          onKeyDown={(e) => {
            if (e.key === "Enter") openSettings();
          }}
        >
          {tx(t, "update.availableBanner", "Có bản cập nhật mới")} v{availableUpdate.version}
        </span>
      )}
      <span className="gp-disclaimer gp-disclaimer--end">
        {tx(t, "disclaimer", "Không phải khuyến nghị đầu tư.")}
      </span>
    </footer>
  );
}
