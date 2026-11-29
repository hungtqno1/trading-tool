# scripts/ — Script hỗ trợ GoldPulse (Python, ngoại tuyến)

## train_ai_trend.py — Huấn luyện AI dự báo xu hướng (v1)

Huấn luyện ngoại tuyến mô hình hồi quy logistic đa lớp (up / sideways /
down) cho chỉ báo AI `ai-trend`. Chỉ dùng numpy (không cần sklearn).
Đọc công thức 15 chỉ báo chuẩn từ module tham chiếu độc lập
`fixtures/reference/reference.py` (cùng code đối chiếu TA-Lib ở GD2).

```sh
python3 scripts/train_ai_trend.py            # dùng CSV sẵn có, sinh lại weights-v1.json
python3 scripts/train_ai_trend.py --download # tải lại dữ liệu thật rồi huấn luyện
python3 scripts/train_ai_trend.py --data <csv> --out <weights.json>
```

- Dữ liệu: nến M1 thật BTCUSDT, Binance public REST qua mirror
  `https://data-api.binance.vision/api/v3/klines` (không cần key),
  mặc định đọc `fixtures/btcusdt_m1_30d.csv` (43.666 nến,
  2026-10-30 00:00 → 2026-11-29 07:45 UTC).
- Đặc trưng (10), nhãn (H = 5 nến, ngưỡng đi ngang ±0,5 ATR), chia
  train/held-out theo thời gian 80/20, siêu tham số (Adam lr 0,05,
  1500 epoch, L2 0,001, seed 42): xem `docs/ai-model.md` mục 1.
- Đầu ra: `packages/indicators/src/ai/weights-v1.json` + in ra stdout
  số mẫu, phân bổ lớp, accuracy train (chỉ tham khảo), accuracy
  held-out, confusion matrix, precision/recall từng lớp.
- Kết quả lần chạy 2026-11-29: train 0,4117; held-out 0,4066 (baseline
  lớp đa số 0,3800); lớp sideways không bao giờ được đoán theo argmax
  — xem `docs/ai-model.md` mục 1.6, không giấu.
