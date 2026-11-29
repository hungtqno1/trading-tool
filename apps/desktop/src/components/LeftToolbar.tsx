const TOOLS: { label: string; title: string }[] = [
  { label: "↖", title: "Con trỏ" },
  { label: "—", title: "Đường ngang" },
  { label: "|", title: "Đường dọc" },
  { label: "╲", title: "Trendline" },
  { label: "▭", title: "Hình chữ nhật" },
  { label: "Fib", title: "Fibonacci" },
  { label: "T", title: "Chữ" },
  { label: "⌫", title: "Xóa" },
  { label: "🔔", title: "Đặt cảnh báo giá tại con trỏ (Alt+A — Giai đoạn 4)" },
  { label: "📷", title: "Chụp ảnh biểu đồ" },
  { label: "▶", title: "Bar Replay (Giai đoạn 5)" },
];

export function LeftToolbar() {
  return (
    <nav className="toolbar" aria-label="Công cụ vẽ">
      {TOOLS.map((t) => (
        <button key={t.title} title={t.title}>
          {t.label}
        </button>
      ))}
    </nav>
  );
}
