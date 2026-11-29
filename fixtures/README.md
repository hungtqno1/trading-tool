# Fixtures — dữ liệu mẫu

- `xauusd_m1.csv` — 48 nến M1 XAUUSD, từ 2026-11-28 00:00 UTC.
- `btcusdt_m1.csv` — 48 nến M1 BTCUSDT, cùng mốc thời gian.
- `xauusd_m1_1day.csv` — 1440 nến M1 XAUUSD, thứ Sáu 2026-11-27 00:00 → 24:00 UTC (TC-01).
- `xauusd_m9_expected.csv` — 160 nến M9 kỳ vọng, gộp độc lập bằng script Python từ file 1day (TC-01).
- `xauusd_m1_weekend.csv` — 240 nến M1 XAUUSD, 2 khối: thứ Sáu 2026-11-27 21:00–23:00 UTC và Chủ nhật 2026-11-29 21:00–23:00 UTC (TC-11).
- Cột: `ts,open,high,low,close,volume` (ts = epoch ms).

Sinh lại 3 file mới bằng script (seed cố định, tái tạo được):

```sh
python3 fixtures/generate_fixtures.py
```

Script: `generate_fixtures.py` (random walk từ ~3669, seed 20261127 cho
ngày thứ Sáu, seed 20261129 cho khối cuối tuần; khối cuối tuần nối tiếp
giá đóng cuối ngày thứ Sáu).

**Đây là dữ liệu mẫu tổng hợp (random walk), KHÔNG phải giá thật.**
Chỉ dùng cho unit test / replay (TC-01...). Giá trị kỳ vọng cho đối chiếu
chỉ báo với TA-Lib (mục 12, TC-02) sẽ được bổ sung ở Giai đoạn 2.
