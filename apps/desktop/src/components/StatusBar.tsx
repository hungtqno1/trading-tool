import { useEffect, useState } from "react";

export function StatusBar() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <footer className="statusbar">
      <span>
        <span className="dot down" />
        Nguồn dữ liệu: chưa kết nối (Giai đoạn 1)
      </span>
      <span>Độ trễ: — ms</span>
      <span>Cảnh báo đang chạy: 0</span>
      <span>Giờ: {now.toLocaleTimeString("vi-VN")}</span>
      <span style={{ marginLeft: "auto" }}>GoldPulse Desktop v0.1.0-phase0</span>
    </footer>
  );
}
