import { useEffect, useState } from "react";
import { useAppStore } from "../store.js";

/** Đếm ngược tới lúc đóng nến M1 — placeholder Giai đoạn 0 (dùng giờ máy, chưa đồng bộ giờ server). */
function useCountdownSeconds(): number {
  const [sec, setSec] = useState(60 - (Math.floor(Date.now() / 1000) % 60));
  useEffect(() => {
    const id = setInterval(() => setSec(60 - (Math.floor(Date.now() / 1000) % 60)), 500);
    return () => clearInterval(id);
  }, []);
  return sec;
}

export function ChartArea() {
  const { symbol, timeframe } = useAppStore();
  const countdown = useCountdownSeconds();
  const mm = String(Math.floor(countdown / 60)).padStart(2, "0");
  const ss = String(countdown % 60).padStart(2, "0");
  return (
    <div className="center">
      <div className="chart-area">
        <div className="price-label">
          <span className="sym">
            {symbol} · {timeframe}
          </span>
          <span> — giá: — · </span>
          <span className="countdown">
            đóng nến sau {mm}:{ss}
          </span>
        </div>
        <div className="chart-empty">
          <h2>Chưa có dữ liệu — Giai đoạn 0</h2>
          <p>Biểu đồ trống. Kết nối dữ liệu realtime (Binance / Twelve Data) là Giai đoạn 1.</p>
          <p>
            Nến tăng <span style={{ color: "#26a69a" }}>#26A69A</span> · Nến giảm{" "}
            <span style={{ color: "#ef5350" }}>#EF5350</span>
          </p>
        </div>
      </div>
      <div className="pane">Pane chỉ báo 1 — trống (tối đa 3 pane, Giai đoạn 3)</div>
      <div className="pane">Pane chỉ báo 2 — trống</div>
      <div className="pane">Pane chỉ báo 3 — trống</div>
    </div>
  );
}
