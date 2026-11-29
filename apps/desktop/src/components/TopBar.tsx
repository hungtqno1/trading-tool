import { useAppStore } from "../store.js";

const TIMEFRAMES = ["M1", "M3", "M5", "M9", "M15", "M20", "M30", "M45", "H1", "H4", "D1"];
const SYMBOLS = ["XAUUSD", "BTCUSDT", "ETHUSDT", "XAGUSD"];

export function TopBar() {
  const {
    symbol,
    setSymbol,
    timeframe,
    setTimeframe,
    customTimeframe,
    setCustomTimeframe,
    candleType,
    setCandleType,
    layout,
    setLayout,
  } = useAppStore();
  return (
    <header className="topbar">
      <div className="tabs" role="tablist" aria-label="Mã giao dịch">
        {SYMBOLS.map((s) => (
          <button key={s} className={symbol === s ? "active" : ""} onClick={() => setSymbol(s)}>
            {s}
          </button>
        ))}
        <button title="Thêm mã mới (cấu hình — FR-01)">+</button>
      </div>
      <span className="sep" />
      <div className="tabs" aria-label="Khung thời gian">
        {TIMEFRAMES.map((t) => (
          <button
            key={t}
            className={timeframe === t ? "active" : ""}
            onClick={() => setTimeframe(t)}
          >
            {t}
          </button>
        ))}
        <input
          aria-label="Khung tùy biến (phút)"
          placeholder="Khung N phút"
          value={customTimeframe}
          onChange={(e) => setCustomTimeframe(e.target.value.replace(/[^0-9]/g, ""))}
          style={{ width: 110 }}
        />
      </div>
      <span className="sep" />
      <select
        aria-label="Kiểu nến"
        value={candleType}
        onChange={(e) => setCandleType(e.target.value as never)}
      >
        <option value="candles">Nến Nhật</option>
        <option value="heikin-ashi">Heikin Ashi</option>
        <option value="line">Đường (Line)</option>
      </select>
      <span className="sep" />
      <div className="tabs" aria-label="Layout">
        {([1, 2, 4] as const).map((n) => (
          <button key={n} className={layout === n ? "active" : ""} onClick={() => setLayout(n)}>
            {n} ô
          </button>
        ))}
      </div>
      <span className="sep" />
      <button title="Thư viện chỉ báo (Giai đoạn 3)">Chỉ báo</button>
      <button title="Tạo / quản lý cảnh báo (Giai đoạn 4)">Cảnh báo</button>
      <button title="Template / Layout đã lưu">Template</button>
    </header>
  );
}
