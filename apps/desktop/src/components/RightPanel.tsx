import { useAppStore } from "../store.js";

export function RightPanel() {
  const { rightOpen, setRightOpen, rightTab, setRightTab } = useAppStore();
  if (!rightOpen) {
    return (
      <aside className="right-panel collapsed">
        <button title="Mở panel phải" onClick={() => setRightOpen(true)}>
          ◀
        </button>
      </aside>
    );
  }
  return (
    <aside className="right-panel">
      <div className="rp-tabs">
        <button
          className={rightTab === "watchlist" ? "active" : ""}
          onClick={() => setRightTab("watchlist")}
        >
          Watchlist
        </button>
        <button
          className={rightTab === "signals" ? "active" : ""}
          onClick={() => setRightTab("signals")}
        >
          Luồng tín hiệu
        </button>
        <button
          className={rightTab === "alerts" ? "active" : ""}
          onClick={() => setRightTab("alerts")}
        >
          Cảnh báo
        </button>
        <button title="Thu gọn panel" onClick={() => setRightOpen(false)}>
          ▶
        </button>
      </div>
      <div className="rp-body">
        {rightTab === "watchlist" && (
          <p>
            Watchlist trống — Giai đoạn 1 sẽ hiện giá realtime XAUUSD, BTCUSDT, ETHUSDT, XAGUSD.
          </p>
        )}
        {rightTab === "signals" && (
          <p>Chưa có tín hiệu. Luồng Sớm / Xác nhận / Hủy là Giai đoạn 4.</p>
        )}
        {rightTab === "alerts" && <p>Chưa có cảnh báo đang bật. Tạo cảnh báo là Giai đoạn 4.</p>}
      </div>
    </aside>
  );
}
