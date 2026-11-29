import { useAppStore, countRunningAlerts } from "../store.js";
import { useT } from "../i18n.js";
import { useUpdateStore } from "../updater/updateStore.js";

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

/** Ten provider theo che do nguon (dac ta muc 2): demo = Replay, live theo ma. */
function providerName(sourceMode: string, symbol: string): string {
  if (sourceMode === "demo") return "Replay (demo)";
  if (symbol === "XAUUSD" || symbol === "XAGUSD") return "Twelve Data";
  return "Binance";
}

export function StatusBar() {
  const t = useT();
  const { sourceMode, cells, activeCellId, sourceStates, serverNowMs } = useAppStore();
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
  const serverTime = serverNowMs > 0 ? VN_TIME.format(new Date(serverNowMs)) : "—";

  return (
    <footer className="statusbar">
      <span>
        <span className={`gp-dot gp-dot--${light}`} />
        {tx(t, "status.source", "Nguồn")}: {providerName(sourceMode, symbol)}
        {state?.note ? <span className="gp-status-note"> — {state.note}</span> : null}
      </span>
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
      <span>GoldPulse Desktop v0.1.0</span>
      {availableUpdate !== null && (
        <span
          role="button"
          tabIndex={0}
          style={{ cursor: "pointer", textDecoration: "underline" }}
          onClick={openSettings}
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
