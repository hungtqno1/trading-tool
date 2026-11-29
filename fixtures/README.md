# Fixtures — dữ liệu mẫu

- `xauusd_m1.csv` — 48 nến M1 XAUUSD, từ 2026-11-28 00:00 UTC.
- `btcusdt_m1.csv` — 48 nến M1 BTCUSDT, cùng mốc thời gian.
- Cột: `ts,open,high,low,close,volume` (ts = epoch ms).

**Đây là dữ liệu mẫu tổng hợp (random walk), KHÔNG phải giá thật.**
Chỉ dùng cho unit test / replay (TC-01...). Giá trị kỳ vọng cho đối chiếu
chỉ báo với TA-Lib (mục 12, TC-02) sẽ được bổ sung ở Giai đoạn 2.
