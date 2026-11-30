# Hướng B2 — Dự báo trên khung dài H1/H4 (vòng cải thiện AI 2)

Ngày: 2026-11-30 · Script: `scripts/train_ai_trend_v3_long.py` ·
Dữ liệu: xem mục 1 · Mô hình v1 tham chiếu: `docs/ai-model.md` ·
Vòng 1: `docs/ai-improvement-experiments.md`

> **Không phải khuyến nghị đầu tư.** Mọi số liệu dưới đây là đo trên dữ
> liệu lịch sử, chưa tính phí / trượt giá / khớp lệnh.

## 0. Kết luận trước — đọc đoạn này là đủ

**Tiêu chí đạt (Δ ≥ +3 điểm, CI 95% không chứa 0, ≥4 tuần held-out,
nhiều chế độ thị trường): KHÔNG ĐẠT ở bất kỳ khung dài nào, trên cả
hai symbol.** Đo trên 22 fold walk-forward của Bước A (88 tuần
held-out không trùng lặp/symbol, 886.930 mẫu held-out/symbol ở M1-H5):

| Cấu hình | BTC Δ (pp) | BTC CI 95% | ETH Δ (pp) | ETH CI 95% |
| --- | --- | --- | --- | --- |
| M1-H5 (tham chiếu v1) | **+1,00** | [+0,87, +1,13] | **+1,69** | [+1,56, +1,82] |
| H1-H1 (1 giờ tới) | 0,00 | [−0,02, +0,02] | 0,00 | [0,00, 0,00] |
| H1-H4 (4 giờ tới) | −0,59 | [−0,97, −0,21] | −0,62 | [−1,05, −0,19] |
| H4-H1 (4 giờ tới) | −0,19 | [−0,46, +0,08] | −0,14 | [−0,26, −0,02] |
| H1-H24 (24 giờ tới, thử thêm) | −6,73 | [−7,85, −5,62] | −4,84 | [−5,98, −3,70] |
| H4-H6 (24 giờ tới, thử thêm) | −7,89 | [−9,79, −5,98] | −5,81 | [−7,63, −3,98] |

- **Khung dài không hơn khung 5 phút thật.** Accuracy tuyệt đối cao
  hơn ở H1/H4 (0,66–0,71 so với 0,40 ở M1) chỉ vì baseline cao hơn
  (lớp sideways chiếm 57–71% nhãn) — ảo giác baseline của vòng 1,
  tái lập ở quy mô lớn. Δ ≈ 0 hoặc âm ở mọi khung dài, mọi chế độ
  thị trường, cả hai symbol.
- **Cơ chế suy biến:** mô hình khung dài học được duy nhất chiến lược
  "luôn đoán sideways" (H1-H1 BTC: 14.760/14.762 mẫu; ETH:
  14.762/14.762 mẫu). Lớp up không bao giờ được đoán ở H1-H1.
- **Chân trời 24 giờ còn tệ hơn đoán mò:** Δ −4,84…−7,89pp, CI loại 0
  về phía âm ở cả hai symbol — mô hình dự báo ngược có ý nghĩa thống kê.
- **Không có gì để tích hợp:** không đề xuất hiển thị chỉ báo chân
  trời dài; giữ H=5 (v1). Poly2/cây không mở (cổng validation đóng ở
  mọi khung dài, cả hai symbol).
- Điểm sáng duy nhất thuộc về tham chiếu M1-H5: Δ +1,00pp (BTC, 20/22
  fold dương) và +1,69pp (ETH, 22/22 fold dương) — tín hiệu yếu nhưng
  thật và nhất quán qua 88 tuần, mọi chế độ; vẫn xa mốc +3pp và lớp
  sideways vẫn không bao giờ được đoán (0/886.930 mỗi symbol).

## 1. Dữ liệu và fold (Bước A)

- Định nghĩa fold chung của vòng 2 (`scripts/ai2_common.py`,
  `fixtures/ai2_manifest.json`, xây bằng `scripts/ai2_build_manifest.py`):
  fold rolling **12 tuần train + 4 tuần validation + 4 tuần held-out**,
  bước nhảy 4 tuần; **22 fold**, held-out không trùng lặp, tổng 88 tuần.
  Mỗi fold held-out **40.315 mẫu** (bộ cơ bản H=5), tổng **886.930 mẫu
  held-out/symbol**.
- Ranh giới cho bằng **chỉ số nến M1** trên lưới chung bắt đầu
  2024-11-30 00:00 UTC: `train_start_idx`, `val_start_idx`,
  `heldout_start_idx`, `fold_end_idx`. Quy tắc chống lấn nhãn qua ranh
  giới (`ai2_common.fold_sample_masks`, áp dụng y hệt ở đây):
  train: `idx ≥ train_start` và `idx+H < val_start`;
  val: `idx ≥ val_start` và `idx+H < heldout_start`;
  held-out: `idx ≥ heldout_start` và `idx+H < fold_end`.
- Dữ liệu: `fixtures/btcusdt_m1_2y.csv`, `fixtures/ethusdt_m1_2y.csv`
  (nến M1 thật, Binance public REST qua mirror
  `data-api.binance.vision`, không key, 2024-11-30 00:00 → 2026-11-29
  23:59 UTC). **Mỗi file đúng 1.051.200 nến + header, 0 gap, 0 chuỗi
  giá đóng đóng băng ≥60 phút** (đã kiểm chứng bởi Bước A).
  BTC đóng đầu/cuối 97.428 → 60.013 (−38%); ETH 3.592 → 1.656 (−54%).
  Tái tạo: `scripts/ai2_download.py`; báo cáo đầy đủ:
  `docs/ai-improvement-v2-data.md`.
- **Vàng không có fold** (chỉ có `fixtures/xauusd_m1_45d.csv`, 45 ngày,
  15/10–29/11/2026; loại 20.017 mẫu bộ cơ bản H=5 theo quy tắc
  Fri 22:00–Sun 22:00 UTC) — số cuối chỉ đo trên BTC/ETH 2y. Vàng chỉ
  dùng ở smoke-test phương pháp (mục 7) và đo chuyển đổi, **không dùng
  làm bằng chứng đạt 80% cho sản phẩm vàng**.
- Chế độ thị trường từng held-out có sẵn trong manifest
  (`fold["regime"][symbol]["label"]`, quy tắc: z-score lợi nhuận log
  ngày trên 28 ngày held-out; |z|≥2 xu hướng mạnh, 1≤|z|<2 xu hướng,
  |z|<1 đi ngang; kèm biến động cao/thấp theo ATR% so với trung vị) —
  báo cáo Δ theo từng chế độ (mục 5). Phân bổ: **BTC 13 đi ngang / 4
  tăng / 5 giảm; ETH 14 / 3 / 5; biến động cao/thấp 11/11 mỗi symbol.
  Không có held-out nào đạt |z|≥2** (không có chế độ "xu hướng mạnh"
  theo định nghĩa này) — xem `docs/ai-improvement-v2-data.md`.

## 2. Bài toán khung dài

- **Gộp nến:** M1 → H1 (60 phút) / H4 (240 phút), căn theo giờ UTC
  (`bucket = ts // (minutes*60000)`). **Chỉ dùng nến đã đóng:** chỉ giữ
  bucket có đủ `minutes` nến M1 (bucket đầu/cuối thiếu nến bị loại —
  ví dụ dữ liệu BTC 30d kết thúc 07:45 UTC nên bucket H1 07:00–08:00
  chỉ có 45 nến M1 và bị loại).
- **Ranh giới fold** (chỉ số M1) chuyển sang chỉ số nến gộp bằng chia
  nguyên cho số phút/khung. Ranh giới là bội của tuần (10.080 phút)
  nên chia hết cho 60 và 240; dữ liệu bắt đầu đúng 00:00 UTC nên lưới
  gộp khớp lưới M1.
- **Đặc trưng:** 10 đặc trưng gốc (`docs/ai-model.md` mục 1.1) tính
  **y nguyên công thức** trên nến gộp, bằng
  `fixtures/reference/reference.py` (EMA21/EMA55, RSI14, ADX14, MACD,
  ATR14, Bollinger(20,2), Stochastic, SuperTrend của khung dài). Lag
  đều theo đơn vị nến của khung: `ret5` = 5 nến H1 (5 giờ) trên H1,
  5 nến H4 (20 giờ) trên H4; `ema21_slope` dùng EMA21[t]−EMA21[t−5]
  theo nến khung.
- **Warmup: 55 nến của khung** (EMA55) — H1 ≈ 2,3 ngày; H4 ≈ 9,2 ngày.
  Mẫu đầu tiên hợp lệ ở chỉ số 54, như v1/v2.
- **Nhãn:** `r = (close[k+H] − close[k]) / ATR_khung[k]`; up nếu
  `r > +thr`, down nếu `r < −thr`, còn lại sideways. Thử thr = ±0,5 ATR
  (như v1) và ±1,0 ATR; **mọi lựa chọn ngưỡng chỉ quyết trên validation**
  (mỗi fold: fit train → đo Δ trên val cho từng ngưỡng → chọn ngưỡng có
  Δ val cao nhất, hòa thì lấy ngưỡng nhỏ hơn).
- **Cấu hình đo:**
  | Cấu hình | Khung | Horizon (nến khung) | Nghĩa |
  | --- | --- | --- | --- |
  | M1-H5 | M1 | 5 | tham chiếu v1, cùng fold |
  | H1-H1 | H1 | 1 | 1 giờ tới |
  | H1-H4 | H1 | 4 | 4 giờ tới |
  | H4-H1 | H4 | 1 | 4 giờ tới |
  | H1-H24 | H1 | 24 | **thử thêm:** 24 giờ tới |
  | H4-H6 | H4 | 6 | **thử thêm:** 24 giờ tới |
- **Mô hình:** logreg tuyến tính 10 đặc trưng (tái dùng `train_logreg`
  của `scripts/train_ai_trend_v2.py` — cùng Adam full-batch, lr 0,05,
  L2 1e-3, seed 42). **Số epoch: 300 thay vì 1500 mặc định của v1/v2 —
  có kiểm chứng hội tụ:** trên train fold 0 BTC 2y (120.901 mẫu M1,
  H=5), loss 1,063960 @100 → 1,063958 @200 → 1,063957 @300 → dao động
  1,063957–1,064017 tới @1500, train_acc 0,4081 → 0,4083 → 0,4084 →
  0,4076 @1500 — mô hình hội tụ từ ~epoch 200, chạy thêm tới 1500
  không cải thiện (thậm chí nhích xấu ở @1500). Dùng 300 epoch cho tốc
  độ nhanh ~5 lần (1 lần fit M1 121k mẫu: ~17 s thay vì ~122 s) với
  trọng số thực chất như nhau; cùng 300 epoch cho mọi cấu hình kể cả
  tham chiếu M1-H5 nên so sánh trong vòng này vẫn công bằng. Lệnh đo
  hội tụ: script tạm `/tmp/conv_test.py` (không lưu trong repo).
- **Poly2 / cây nhỏ:** chỉ thử nếu logreg cho Δ dương trên validation
  (vòng 1 đã loại chúng vì không hơn baseline). Xem mục 6.
- **Lọc nến đóng cửa vàng** (chỉ smoke-test vàng): như v2 — cửa sổ đóng
  cửa Fri ≥22:00, Sat cả ngày, Sun <22:00 UTC. Một nến gộp bị đánh dấu
  "chạm đóng cửa" nếu bất kỳ nến M1 nào trong bucket đó rơi vào cửa sổ
  đóng cửa. Mẫu tại k chỉ hợp lệ khi không có nến gộp nào trong
  [k−54, k+H] chạm đóng cửa (lookback 54 nến của khung = cửa sổ EMA55).
  Caveat như v2: chỉ báo đệ quy tính trên toàn bộ chuỗi nên giá trị
  tại k vẫn chịu ảnh hưởng suy giảm của nến đóng cửa cũ hơn lookback
  — ảnh hưởng nhỏ, ghi rõ.
- **Kỷ luật:** chia theo thời gian, không xáo trộn, không look-ahead;
  mọi lựa chọn chỉ quyết trên validation; held-out mỗi fold **chỉ đo
  một lần** cho cấu hình đã chốt (fit lại trên train+val rồi đo test).
  Deterministic, seed 42.

## 3. Cách đo (Δ là chính, số tuyệt đối chỉ tham khảo)

- Mỗi fold: accuracy, baseline lớp đa số **cùng fold**, **Δ (điểm %)**,
  **sai số chuẩn ghép cặp** của Δ (`d_i = 1[model đúng] − 1[baseline
  đúng]` trên cùng mẫu; `SE = sd(d)/√n` — đúng vì hai mô hình đo trên
  cùng mẫu), CI 95% = Δ ± 1,96·SE; confusion matrix; precision/recall
  từng lớp (đặc biệt lớp sideways có được đoán không); phân bổ lớp thật
  và lớp dự đoán.
- Tổng hợp: Δ trung bình **có trọng số theo n** + SE gộp
  (`√Σ(n_f·se_f)²/Σn_f`, giả định các fold test độc lập vì không trùng
  lặp) + **từng fold riêng** + gộp theo chế độ thị trường — không gộp
  số rồi giấu fold xấu.
- **Tiêu chí đạt (để tích hợp): Δ ≥ +3 điểm, CI 95% không chứa 0, trên
  ≥4 tuần held-out không trùng lặp, qua nhiều chế độ thị trường.**
  Mốc 80% tuyệt đối KHÔNG phải tiêu chí cho hướng này (baseline ở khung
  dài đã cao) — tiêu chí là Δ có ý nghĩa. Nếu không đạt: không hạ chuẩn,
  báo cáo trung thực số đo đầy đủ + lý do.

## 4. Kết quả cuối (manifest Bước A — BTC/ETH 2y, 22 fold)

### BTCUSDT — 22 fold, 88 tuần held-out không trùng lặp

Dữ liệu: `btcusdt_m1_2y.csv` (2024-11-30T00:00:00Z → 2026-11-29T23:59:00Z UTC), epochs=300, seed=42. Held-out mỗi fold 40.315 mẫu (M1-H5).

| Cấu hình | n test | Accuracy gộp | Baseline gộp | Δ gộp (pp) | CI 95% Δ (pp) | CI loại 0 | Fold Δ>0 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| M1-H5 | 886,930 | 0.4055 | 0.3955 | +1.00 | [+0.87, +1.13] | True | 20/22 |
| H1-H1 | 14,762 | 0.6571 | 0.6571 | +0.00 | [-0.02, +0.02] | False | 0/22 |
| H1-H4 | 14,696 | 0.5592 | 0.5651 | -0.59 | [-0.97, -0.21] | True | 2/22 |
| H4-H1 | 3,674 | 0.7028 | 0.7047 | -0.19 | [-0.46, +0.08] | False | 1/22 |
| H1-H24 | 14,256 | 0.3824 | 0.4497 | -6.73 | [-7.85, -5.62] | True | 3/22 |
| H4-H6 | 3,564 | 0.3757 | 0.4545 | -7.89 | [-9.79, -5.98] | True | 2/22 |

**Kết luận tiêu chí (Δ ≥ +3pp, CI 95% không chứa 0, ≥4 tuần held-out): không cấu hình khung dài nào đạt** — xem chi tiết từng cấu hình dưới đây.

#### BTCUSDT M1-H5

- Δ gộp **+1.00pp**, CI 95% [+0.87, +1.13], n=886,930, fold Δ>0: 20/22.
- Phân bổ lớp thật gộp: up 38.9% / sideways 21.7% / down 39.4%. Ngưỡng chọn trên val: {0.5: 22}.
- Chế độ 'giảm': Δ +1.03pp, CI 95% [+0.78, +1.29], n=201,575, 5/5 fold Δ>0.
- Chế độ 'tăng': Δ +0.86pp, CI 95% [+0.55, +1.17], n=161,260, 4/4 fold Δ>0.
- Chế độ 'đi ngang': Δ +1.03pp, CI 95% [+0.86, +1.20], n=524,095, 11/13 fold Δ>0.
- Confusion gộp (hàng=true, cột=pred; up/sideways/down):
  - `[165599, 0, 179841]`
  - `[86974, 0, 105471]`
  - `[154983, 0, 194062]`
  - up: precision 0.4063, recall 0.4794, support 345,440, số mẫu đoán 407,556.
  - sideways: precision 0.0000, recall 0.0000, support 192,445, số mẫu đoán 0.
  - down: precision 0.4048, recall 0.5560, support 349,045, số mẫu đoán 479,374.

| Fold | Chế độ | Ngưỡng | n | Accuracy | Baseline (lớp) | Δ (pp) | CI 95% Δ | Đoán sideways |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F0 | đi ngang | ±0.5 | 40,315 | 0.4107 | 0.3988 (down) | +1.19 | [+0.56, +1.82] | 0/40,315 |
| F1 | tăng | ±0.5 | 40,315 | 0.4130 | 0.4071 (up) | +0.59 | [-0.04, +1.23] | 0/40,315 |
| F2 | đi ngang | ±0.5 | 40,315 | 0.4043 | 0.4000 (up) | +0.43 | [-0.19, +1.05] | 0/40,315 |
| F3 | tăng | ±0.5 | 40,315 | 0.4052 | 0.4006 (down) | +0.46 | [-0.17, +1.09] | 0/40,315 |
| F4 | đi ngang | ±0.5 | 40,315 | 0.4009 | 0.4015 (up) | -0.06 | [-0.66, +0.55] | 0/40,315 |
| F5 | đi ngang | ±0.5 | 40,315 | 0.4056 | 0.4083 (down) | -0.27 | [-0.93, +0.39] | 0/40,315 |
| F6 | tăng | ±0.5 | 40,315 | 0.4169 | 0.4026 (down) | +1.43 | [+0.87, +2.00] | 0/40,315 |
| F7 | đi ngang | ±0.5 | 40,315 | 0.3964 | 0.3942 (down) | +0.21 | [-0.32, +0.74] | 0/40,315 |
| F8 | giảm | ±0.5 | 40,315 | 0.3940 | 0.3916 (down) | +0.24 | [-0.27, +0.75] | 0/40,315 |
| F9 | đi ngang | ±0.5 | 40,315 | 0.3962 | 0.3868 (up) | +0.94 | [+0.23, +1.65] | 0/40,315 |
| F10 | đi ngang | ±0.5 | 40,315 | 0.4132 | 0.4016 (up) | +1.16 | [+0.50, +1.82] | 0/40,315 |
| F11 | giảm | ±0.5 | 40,315 | 0.4016 | 0.3845 (down) | +1.71 | [+1.09, +2.33] | 0/40,315 |
| F12 | đi ngang | ±0.5 | 40,315 | 0.3892 | 0.3722 (down) | +1.70 | [+1.09, +2.31] | 0/40,315 |
| F13 | đi ngang | ±0.5 | 40,315 | 0.4056 | 0.3840 (up) | +2.17 | [+1.58, +2.75] | 0/40,315 |
| F14 | đi ngang | ±0.5 | 40,315 | 0.4101 | 0.3912 (up) | +1.89 | [+1.28, +2.49] | 0/40,315 |
| F15 | giảm | ±0.5 | 40,315 | 0.4065 | 0.3963 (down) | +1.03 | [+0.42, +1.64] | 0/40,315 |
| F16 | đi ngang | ±0.5 | 40,315 | 0.4019 | 0.3840 (down) | +1.80 | [+1.21, +2.38] | 0/40,315 |
| F17 | đi ngang | ±0.5 | 40,315 | 0.4164 | 0.4081 (down) | +0.83 | [+0.24, +1.43] | 0/40,315 |
| F18 | tăng | ±0.5 | 40,315 | 0.4018 | 0.3921 (up) | +0.96 | [+0.30, +1.63] | 0/40,315 |
| F19 | đi ngang | ±0.5 | 40,315 | 0.4111 | 0.3968 (down) | +1.43 | [+0.89, +1.97] | 0/40,315 |
| F20 | giảm | ±0.5 | 40,315 | 0.4142 | 0.3995 (down) | +1.47 | [+0.91, +2.04] | 0/40,315 |
| F21 | giảm | ±0.5 | 40,315 | 0.4064 | 0.3992 (down) | +0.72 | [+0.17, +1.28] | 0/40,315 |

#### BTCUSDT H1-H1

- Δ gộp **+0.00pp**, CI 95% [-0.02, +0.02], n=14,762, fold Δ>0: 0/22.
- Phân bổ lớp thật gộp: up 17.3% / sideways 65.7% / down 17.0%. Ngưỡng chọn trên val: {0.5: 21, 1.0: 1}.
- Chế độ 'giảm': Δ +0.00pp, CI 95% [+0.00, +0.00], n=3,355, 0/5 fold Δ>0.
- Chế độ 'tăng': Δ +0.00pp, CI 95% [+0.00, +0.00], n=2,684, 0/4 fold Δ>0.
- Chế độ 'đi ngang': Δ +0.00pp, CI 95% [-0.03, +0.03], n=8,723, 0/13 fold Δ>0.
- Confusion gộp (hàng=true, cột=pred; up/sideways/down):
  - `[0, 2548, 0]`
  - `[0, 9699, 1]`
  - `[0, 2513, 1]`
  - up: precision 0.0000, recall 0.0000, support 2,548, số mẫu đoán 0.
  - sideways: precision 0.6571, recall 0.9999, support 9,700, số mẫu đoán 14,760.
  - down: precision 0.5000, recall 0.0004, support 2,514, số mẫu đoán 2.

| Fold | Chế độ | Ngưỡng | n | Accuracy | Baseline (lớp) | Δ (pp) | CI 95% Δ | Đoán sideways |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F0 | đi ngang | ±0.5 | 671 | 0.6379 | 0.6379 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F1 | tăng | ±0.5 | 671 | 0.6289 | 0.6289 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F2 | đi ngang | ±0.5 | 671 | 0.6289 | 0.6289 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F3 | tăng | ±0.5 | 671 | 0.6080 | 0.6080 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F4 | đi ngang | ±0.5 | 671 | 0.6304 | 0.6304 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F5 | đi ngang | ±0.5 | 671 | 0.6334 | 0.6334 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F6 | tăng | ±0.5 | 671 | 0.6274 | 0.6274 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F7 | đi ngang | ±0.5 | 671 | 0.6200 | 0.6200 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F8 | giảm | ±0.5 | 671 | 0.6557 | 0.6557 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F9 | đi ngang | ±0.5 | 671 | 0.6826 | 0.6826 (sideways) | +0.00 | [-0.41, +0.41] | 669/671 |
| F10 | đi ngang | ±0.5 | 671 | 0.6587 | 0.6587 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F11 | giảm | ±1.0 | 671 | 0.8867 | 0.8867 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F12 | đi ngang | ±0.5 | 671 | 0.6528 | 0.6528 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F13 | đi ngang | ±0.5 | 671 | 0.6721 | 0.6721 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F14 | đi ngang | ±0.5 | 671 | 0.6632 | 0.6632 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F15 | giảm | ±0.5 | 671 | 0.6334 | 0.6334 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F16 | đi ngang | ±0.5 | 671 | 0.6632 | 0.6632 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F17 | đi ngang | ±0.5 | 671 | 0.6542 | 0.6542 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F18 | tăng | ±0.5 | 671 | 0.6542 | 0.6542 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F19 | đi ngang | ±0.5 | 671 | 0.6423 | 0.6423 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F20 | giảm | ±0.5 | 671 | 0.6483 | 0.6483 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F21 | giảm | ±0.5 | 671 | 0.6736 | 0.6736 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |

#### BTCUSDT H1-H4

- Δ gộp **-0.59pp**, CI 95% [-0.97, -0.21], n=14,696, fold Δ>0: 2/22.
- Phân bổ lớp thật gộp: up 22.0% / sideways 56.5% / down 21.5%. Ngưỡng chọn trên val: {1.0: 16, 0.5: 6}.
- Chế độ 'giảm': Δ -0.81pp, CI 95% [-1.63, +0.01], n=3,340, 0/5 fold Δ>0.
- Chế độ 'tăng': Δ -0.45pp, CI 95% [-1.86, +0.96], n=2,672, 1/4 fold Δ>0.
- Chế độ 'đi ngang': Δ -0.55pp, CI 95% [-0.91, -0.20], n=8,684, 1/13 fold Δ>0.
- Confusion gộp (hàng=true, cột=pred; up/sideways/down):
  - `[266, 2836, 125]`
  - `[307, 7853, 145]`
  - `[255, 2810, 99]`
  - up: precision 0.3213, recall 0.0824, support 3,227, số mẫu đoán 828.
  - sideways: precision 0.5817, recall 0.9456, support 8,305, số mẫu đoán 13,499.
  - down: precision 0.2683, recall 0.0313, support 3,164, số mẫu đoán 369.

| Fold | Chế độ | Ngưỡng | n | Accuracy | Baseline (lớp) | Δ (pp) | CI 95% Δ | Đoán sideways |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F0 | đi ngang | ±1.0 | 668 | 0.6317 | 0.6317 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F1 | tăng | ±1.0 | 668 | 0.6213 | 0.6213 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F2 | đi ngang | ±1.0 | 668 | 0.5928 | 0.5928 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F3 | tăng | ±0.5 | 668 | 0.3877 | 0.3817 (sideways) | +0.60 | [-3.43, +4.62] | 411/668 |
| F4 | đi ngang | ±0.5 | 668 | 0.3832 | 0.4057 (sideways) | -2.25 | [-5.97, +1.48] | 433/668 |
| F5 | đi ngang | ±1.0 | 668 | 0.5958 | 0.5958 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F6 | tăng | ±0.5 | 668 | 0.3608 | 0.3817 (sideways) | -2.10 | [-6.05, +1.86] | 409/668 |
| F7 | đi ngang | ±1.0 | 668 | 0.6332 | 0.6332 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F8 | giảm | ±0.5 | 668 | 0.3548 | 0.3757 (sideways) | -2.10 | [-5.20, +1.01] | 495/668 |
| F9 | đi ngang | ±1.0 | 668 | 0.6557 | 0.6557 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F10 | đi ngang | ±1.0 | 668 | 0.6437 | 0.6437 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F11 | giảm | ±0.5 | 668 | 0.3488 | 0.3683 (sideways) | -1.95 | [-4.65, +0.76] | 539/668 |
| F12 | đi ngang | ±1.0 | 668 | 0.6243 | 0.6243 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F13 | đi ngang | ±0.5 | 668 | 0.3578 | 0.4087 (sideways) | -5.09 | [-7.79, -2.39] | 531/668 |
| F14 | đi ngang | ±1.0 | 668 | 0.6302 | 0.6302 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F15 | giảm | ±1.0 | 668 | 0.6108 | 0.6108 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F16 | đi ngang | ±1.0 | 668 | 0.6377 | 0.6362 (sideways) | +0.15 | [-0.14, +0.44] | 667/668 |
| F17 | đi ngang | ±1.0 | 668 | 0.6377 | 0.6377 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F18 | tăng | ±1.0 | 668 | 0.6422 | 0.6452 (sideways) | -0.30 | [-0.71, +0.12] | 662/668 |
| F19 | đi ngang | ±1.0 | 668 | 0.6497 | 0.6497 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F20 | giảm | ±1.0 | 668 | 0.6138 | 0.6138 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F21 | giảm | ±1.0 | 668 | 0.6886 | 0.6886 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |

#### BTCUSDT H4-H1

- Δ gộp **-0.19pp**, CI 95% [-0.46, +0.08], n=3,674, fold Δ>0: 1/22.
- Phân bổ lớp thật gộp: up 14.5% / sideways 70.5% / down 15.1%. Ngưỡng chọn trên val: {0.5: 17, 1.0: 5}.
- Chế độ 'giảm': Δ +0.12pp, CI 95% [-0.29, +0.53], n=835, 1/5 fold Δ>0.
- Chế độ 'tăng': Δ -1.05pp, CI 95% [-2.39, +0.29], n=668, 0/4 fold Δ>0.
- Chế độ 'đi ngang': Δ -0.05pp, CI 95% [-0.14, +0.04], n=2,171, 0/13 fold Δ>0.
- Confusion gộp (hàng=true, cột=pred; up/sideways/down):
  - `[2, 524, 5]`
  - `[2, 2573, 14]`
  - `[1, 546, 7]`
  - up: precision 0.4000, recall 0.0038, support 531, số mẫu đoán 5.
  - sideways: precision 0.7063, recall 0.9938, support 2,589, số mẫu đoán 3,643.
  - down: precision 0.2692, recall 0.0126, support 554, số mẫu đoán 26.

| Fold | Chế độ | Ngưỡng | n | Accuracy | Baseline (lớp) | Δ (pp) | CI 95% Δ | Đoán sideways |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F0 | đi ngang | ±0.5 | 167 | 0.6407 | 0.6407 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F1 | tăng | ±0.5 | 167 | 0.5569 | 0.5928 (sideways) | -3.59 | [-8.83, +1.64] | 142/167 |
| F2 | đi ngang | ±1.0 | 167 | 0.8563 | 0.8563 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F3 | tăng | ±0.5 | 167 | 0.6287 | 0.6287 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F4 | đi ngang | ±0.5 | 167 | 0.6886 | 0.6886 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F5 | đi ngang | ±0.5 | 167 | 0.6407 | 0.6467 (sideways) | -0.60 | [-1.77, +0.57] | 166/167 |
| F6 | tăng | ±1.0 | 167 | 0.8743 | 0.8743 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F7 | đi ngang | ±0.5 | 167 | 0.6347 | 0.6347 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F8 | giảm | ±0.5 | 167 | 0.6647 | 0.6647 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F9 | đi ngang | ±0.5 | 167 | 0.7126 | 0.7126 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F10 | đi ngang | ±0.5 | 167 | 0.6407 | 0.6407 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F11 | giảm | ±0.5 | 167 | 0.6946 | 0.6886 (sideways) | +0.60 | [-0.57, +1.77] | 166/167 |
| F12 | đi ngang | ±0.5 | 167 | 0.6347 | 0.6347 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F13 | đi ngang | ±0.5 | 167 | 0.6826 | 0.6826 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F14 | đi ngang | ±0.5 | 167 | 0.6168 | 0.6168 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F15 | giảm | ±0.5 | 167 | 0.6168 | 0.6168 (sideways) | +0.00 | [-1.66, +1.66] | 164/167 |
| F16 | đi ngang | ±0.5 | 167 | 0.6587 | 0.6587 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F17 | đi ngang | ±0.5 | 167 | 0.6527 | 0.6527 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F18 | tăng | ±1.0 | 167 | 0.8862 | 0.8922 (sideways) | -0.60 | [-1.77, +0.57] | 166/167 |
| F19 | đi ngang | ±1.0 | 167 | 0.9042 | 0.9042 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F20 | giảm | ±1.0 | 167 | 0.8623 | 0.8623 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F21 | giảm | ±0.5 | 167 | 0.7126 | 0.7126 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |

#### BTCUSDT H1-H24

- Δ gộp **-6.73pp**, CI 95% [-7.85, -5.62], n=14,256, fold Δ>0: 3/22.
- Phân bổ lớp thật gộp: up 40.0% / sideways 20.6% / down 39.4%. Ngưỡng chọn trên val: {0.5: 12, 1.0: 10}.
- Chế độ 'giảm': Δ -11.17pp, CI 95% [-13.75, -8.60], n=3,240, 0/5 fold Δ>0.
- Chế độ 'tăng': Δ -10.19pp, CI 95% [-12.55, -7.82], n=2,592, 0/4 fold Δ>0.
- Chế độ 'đi ngang': Δ -3.97pp, CI 95% [-5.39, -2.54], n=8,424, 3/13 fold Δ>0.
- Confusion gộp (hàng=true, cột=pred; up/sideways/down):
  - `[2845, 196, 2663]`
  - `[1410, 162, 1368]`
  - `[2964, 204, 2444]`
  - up: precision 0.3941, recall 0.4988, support 5,704, số mẫu đoán 7,219.
  - sideways: precision 0.2883, recall 0.0551, support 2,940, số mẫu đoán 562.
  - down: precision 0.3775, recall 0.4355, support 5,612, số mẫu đoán 6,475.

| Fold | Chế độ | Ngưỡng | n | Accuracy | Baseline (lớp) | Δ (pp) | CI 95% Δ | Đoán sideways |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F0 | đi ngang | ±0.5 | 648 | 0.3812 | 0.4475 (up) | -6.64 | [-12.35, -0.92] | 0/648 |
| F1 | tăng | ±1.0 | 648 | 0.3565 | 0.4506 (up) | -9.41 | [-14.72, -4.11] | 26/648 |
| F2 | đi ngang | ±0.5 | 648 | 0.4367 | 0.4522 (up) | -1.54 | [-7.07, +3.99] | 0/648 |
| F3 | tăng | ±1.0 | 648 | 0.3488 | 0.4244 (up) | -7.56 | [-11.77, -3.35] | 58/648 |
| F4 | đi ngang | ±1.0 | 648 | 0.3272 | 0.3688 (up) | -4.17 | [-7.34, -0.99] | 62/648 |
| F5 | đi ngang | ±1.0 | 648 | 0.3256 | 0.4012 (down) | -7.56 | [-13.67, -1.45] | 36/648 |
| F6 | tăng | ±0.5 | 648 | 0.3935 | 0.5108 (up) | -11.73 | [-16.11, -7.35] | 2/648 |
| F7 | đi ngang | ±1.0 | 648 | 0.3519 | 0.4182 (down) | -6.64 | [-13.20, -0.07] | 138/648 |
| F8 | giảm | ±0.5 | 648 | 0.3673 | 0.5108 (down) | -14.35 | [-20.04, -8.66] | 0/648 |
| F9 | đi ngang | ±1.0 | 648 | 0.2901 | 0.3627 (down) | -7.25 | [-11.33, -3.17] | 82/648 |
| F10 | đi ngang | ±1.0 | 648 | 0.3472 | 0.3966 (up) | -4.94 | [-9.90, +0.02] | 67/648 |
| F11 | giảm | ±0.5 | 648 | 0.4923 | 0.5818 (down) | -8.95 | [-13.63, -4.27] | 0/648 |
| F12 | đi ngang | ±0.5 | 648 | 0.4923 | 0.4630 (down) | +2.93 | [+0.70, +5.17] | 0/648 |
| F13 | đi ngang | ±0.5 | 648 | 0.4352 | 0.4954 (up) | -6.02 | [-12.23, +0.19] | 0/648 |
| F14 | đi ngang | ±1.0 | 648 | 0.4167 | 0.4074 (up) | +0.93 | [-4.16, +6.01] | 15/648 |
| F15 | giảm | ±0.5 | 648 | 0.4244 | 0.5247 (down) | -10.03 | [-16.16, -3.90] | 0/648 |
| F16 | đi ngang | ±0.5 | 648 | 0.3765 | 0.4830 (up) | -10.65 | [-15.56, -5.73] | 0/648 |
| F17 | đi ngang | ±0.5 | 648 | 0.5108 | 0.4691 (up) | +4.17 | [-0.30, +8.63] | 0/648 |
| F18 | tăng | ±1.0 | 648 | 0.2840 | 0.4043 (up) | -12.04 | [-17.00, -7.08] | 35/648 |
| F19 | đi ngang | ±1.0 | 648 | 0.2978 | 0.3395 (sideways) | -4.17 | [-10.25, +1.92] | 41/648 |
| F20 | giảm | ±0.5 | 648 | 0.3904 | 0.4614 (down) | -7.10 | [-13.04, -1.16] | 0/648 |
| F21 | giảm | ±0.5 | 648 | 0.3657 | 0.5201 (down) | -15.43 | [-21.65, -9.21] | 0/648 |

#### BTCUSDT H4-H6

- Δ gộp **-7.89pp**, CI 95% [-9.79, -5.98], n=3,564, fold Δ>0: 2/22.
- Phân bổ lớp thật gộp: up 30.8% / sideways 37.9% / down 31.3%. Ngưỡng chọn trên val: {1.0: 8, 0.5: 14}.
- Chế độ 'giảm': Δ -13.83pp, CI 95% [-18.93, -8.73], n=810, 0/5 fold Δ>0.
- Chế độ 'tăng': Δ -4.94pp, CI 95% [-8.71, -1.16], n=648, 2/4 fold Δ>0.
- Chế độ 'đi ngang': Δ -6.51pp, CI 95% [-8.78, -4.23], n=2,106, 0/13 fold Δ>0.
- Confusion gộp (hàng=true, cột=pred; up/sideways/down):
  - `[355, 396, 345]`
  - `[342, 660, 349]`
  - `[443, 350, 324]`
  - up: precision 0.3114, recall 0.3239, support 1,096, số mẫu đoán 1,140.
  - sideways: precision 0.4694, recall 0.4885, support 1,351, số mẫu đoán 1,406.
  - down: precision 0.3183, recall 0.2901, support 1,117, số mẫu đoán 1,018.

| Fold | Chế độ | Ngưỡng | n | Accuracy | Baseline (lớp) | Δ (pp) | CI 95% Δ | Đoán sideways |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F0 | đi ngang | ±1.0 | 162 | 0.4321 | 0.5556 (sideways) | -12.35 | [-18.94, -5.75] | 127/162 |
| F1 | tăng | ±0.5 | 162 | 0.2716 | 0.4630 (up) | -19.14 | [-32.04, -6.23] | 81/162 |
| F2 | đi ngang | ±0.5 | 162 | 0.3272 | 0.3580 (up) | -3.09 | [-12.24, +6.06] | 27/162 |
| F3 | tăng | ±0.5 | 162 | 0.3395 | 0.4012 (up) | -6.17 | [-13.18, +0.84] | 19/162 |
| F4 | đi ngang | ±1.0 | 162 | 0.5679 | 0.6173 (sideways) | -4.94 | [-9.41, -0.46] | 145/162 |
| F5 | đi ngang | ±0.5 | 162 | 0.2901 | 0.4074 (down) | -11.73 | [-22.08, -1.38] | 18/162 |
| F6 | tăng | ±1.0 | 162 | 0.5679 | 0.5185 (sideways) | +4.94 | [+1.59, +8.29] | 154/162 |
| F7 | đi ngang | ±1.0 | 162 | 0.4259 | 0.4444 (sideways) | -1.85 | [-8.15, +4.45] | 132/162 |
| F8 | giảm | ±0.5 | 162 | 0.3148 | 0.4321 (down) | -11.73 | [-24.15, +0.69] | 0/162 |
| F9 | đi ngang | ±0.5 | 162 | 0.3457 | 0.3642 (down) | -1.85 | [-6.85, +3.14] | 5/162 |
| F10 | đi ngang | ±0.5 | 162 | 0.2407 | 0.3642 (up) | -12.35 | [-24.21, -0.48] | 1/162 |
| F11 | giảm | ±0.5 | 162 | 0.3519 | 0.5123 (down) | -16.05 | [-28.18, -3.92] | 41/162 |
| F12 | đi ngang | ±1.0 | 162 | 0.4506 | 0.4506 (sideways) | +0.00 | [+0.00, +0.00] | 162/162 |
| F13 | đi ngang | ±0.5 | 162 | 0.2901 | 0.4074 (up) | -11.73 | [-22.36, -1.09] | 22/162 |
| F14 | đi ngang | ±1.0 | 162 | 0.5000 | 0.5370 (sideways) | -3.70 | [-7.87, +0.46] | 145/162 |
| F15 | giảm | ±0.5 | 162 | 0.2654 | 0.4383 (down) | -17.28 | [-25.07, -9.50] | 1/162 |
| F16 | đi ngang | ±1.0 | 162 | 0.4506 | 0.5247 (sideways) | -7.41 | [-12.71, -2.10] | 129/162 |
| F17 | đi ngang | ±0.5 | 162 | 0.3704 | 0.4259 (up) | -5.56 | [-15.60, +4.49] | 11/162 |
| F18 | tăng | ±1.0 | 162 | 0.5556 | 0.5494 (sideways) | +0.62 | [-0.59, +1.83] | 158/162 |
| F19 | đi ngang | ±0.5 | 162 | 0.3025 | 0.3827 (sideways) | -8.02 | [-20.40, +4.35] | 11/162 |
| F20 | giảm | ±0.5 | 162 | 0.3210 | 0.3765 (down) | -5.56 | [-17.23, +6.12] | 13/162 |
| F21 | giảm | ±0.5 | 162 | 0.2840 | 0.4691 (down) | -18.52 | [-30.80, -6.23] | 4/162 |
### ETHUSDT — 22 fold, 88 tuần held-out không trùng lặp

Dữ liệu: `ethusdt_m1_2y.csv` (2024-11-30T00:00:00Z → 2026-11-29T23:59:00Z UTC), epochs=300, seed=42. Held-out mỗi fold 40.315 mẫu (M1-H5).

| Cấu hình | n test | Accuracy gộp | Baseline gộp | Δ gộp (pp) | CI 95% Δ (pp) | CI loại 0 | Fold Δ>0 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| M1-H5 | 886,930 | 0.3994 | 0.3825 | +1.69 | [+1.56, +1.82] | True | 22/22 |
| H1-H1 | 14,762 | 0.6801 | 0.6801 | +0.00 | [+0.00, +0.00] | False | 0/22 |
| H1-H4 | 14,696 | 0.5571 | 0.5633 | -0.62 | [-1.05, -0.19] | True | 2/22 |
| H4-H1 | 3,674 | 0.7139 | 0.7153 | -0.14 | [-0.26, -0.02] | True | 0/22 |
| H1-H24 | 14,256 | 0.4032 | 0.4516 | -4.84 | [-5.98, -3.70] | True | 4/22 |
| H4-H6 | 3,564 | 0.4077 | 0.4658 | -5.81 | [-7.63, -3.98] | True | 5/22 |

**Kết luận tiêu chí (Δ ≥ +3pp, CI 95% không chứa 0, ≥4 tuần held-out): không cấu hình khung dài nào đạt** — xem chi tiết từng cấu hình dưới đây.

#### ETHUSDT M1-H5

- Δ gộp **+1.69pp**, CI 95% [+1.56, +1.82], n=886,930, fold Δ>0: 22/22.
- Phân bổ lớp thật gộp: up 37.8% / sideways 24.3% / down 37.8%. Ngưỡng chọn trên val: {0.5: 22}.
- Chế độ 'giảm': Δ +1.57pp, CI 95% [+1.29, +1.84], n=201,575, 5/5 fold Δ>0.
- Chế độ 'tăng': Δ +0.86pp, CI 95% [+0.50, +1.22], n=120,945, 3/3 fold Δ>0.
- Chế độ 'đi ngang': Δ +1.92pp, CI 95% [+1.76, +2.07], n=564,410, 14/14 fold Δ>0.
- Confusion gộp (hàng=true, cột=pred; up/sideways/down):
  - `[181397, 0, 154110]`
  - `[108251, 0, 107585]`
  - `[162717, 0, 172870]`
  - up: precision 0.4010, recall 0.5407, support 335,507, số mẫu đoán 452,365.
  - sideways: precision 0.0000, recall 0.0000, support 215,836, số mẫu đoán 0.
  - down: precision 0.3978, recall 0.5151, support 335,587, số mẫu đoán 434,565.

| Fold | Chế độ | Ngưỡng | n | Accuracy | Baseline (lớp) | Δ (pp) | CI 95% Δ | Đoán sideways |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F0 | đi ngang | ±0.5 | 40,315 | 0.3975 | 0.3820 (down) | +1.55 | [+0.94, +2.16] | 0/40,315 |
| F1 | tăng | ±0.5 | 40,315 | 0.4012 | 0.3913 (up) | +0.99 | [+0.37, +1.61] | 0/40,315 |
| F2 | đi ngang | ±0.5 | 40,315 | 0.3962 | 0.3843 (up) | +1.19 | [+0.61, +1.77] | 0/40,315 |
| F3 | đi ngang | ±0.5 | 40,315 | 0.4000 | 0.3788 (up) | +2.13 | [+1.57, +2.68] | 0/40,315 |
| F4 | tăng | ±0.5 | 40,315 | 0.3916 | 0.3896 (up) | +0.20 | [-0.38, +0.78] | 0/40,315 |
| F5 | đi ngang | ±0.5 | 40,315 | 0.3953 | 0.3819 (up) | +1.33 | [+0.80, +1.87] | 0/40,315 |
| F6 | đi ngang | ±0.5 | 40,315 | 0.4035 | 0.3905 (down) | +1.30 | [+0.63, +1.97] | 0/40,315 |
| F7 | đi ngang | ±0.5 | 40,315 | 0.3893 | 0.3822 (down) | +0.71 | [+0.08, +1.34] | 0/40,315 |
| F8 | giảm | ±0.5 | 40,315 | 0.3874 | 0.3808 (down) | +0.67 | [+0.03, +1.31] | 0/40,315 |
| F9 | đi ngang | ±0.5 | 40,315 | 0.3988 | 0.3721 (up) | +2.67 | [+2.06, +3.27] | 0/40,315 |
| F10 | đi ngang | ±0.5 | 40,315 | 0.4080 | 0.3921 (up) | +1.59 | [+0.97, +2.21] | 0/40,315 |
| F11 | giảm | ±0.5 | 40,315 | 0.3960 | 0.3728 (down) | +2.31 | [+1.69, +2.94] | 0/40,315 |
| F12 | đi ngang | ±0.5 | 40,315 | 0.3875 | 0.3660 (down) | +2.15 | [+1.54, +2.76] | 0/40,315 |
| F13 | đi ngang | ±0.5 | 40,315 | 0.4019 | 0.3733 (up) | +2.86 | [+2.28, +3.44] | 0/40,315 |
| F14 | đi ngang | ±0.5 | 40,315 | 0.4058 | 0.3836 (down) | +2.22 | [+1.60, +2.83] | 0/40,315 |
| F15 | giảm | ±0.5 | 40,315 | 0.4030 | 0.3895 (down) | +1.35 | [+0.75, +1.95] | 0/40,315 |
| F16 | đi ngang | ±0.5 | 40,315 | 0.4011 | 0.3732 (down) | +2.79 | [+2.22, +3.35] | 0/40,315 |
| F17 | đi ngang | ±0.5 | 40,315 | 0.4063 | 0.3842 (down) | +2.21 | [+1.64, +2.78] | 0/40,315 |
| F18 | tăng | ±0.5 | 40,315 | 0.4018 | 0.3878 (up) | +1.40 | [+0.75, +2.05] | 0/40,315 |
| F19 | đi ngang | ±0.5 | 40,315 | 0.4046 | 0.3835 (down) | +2.11 | [+1.54, +2.68] | 0/40,315 |
| F20 | giảm | ±0.5 | 40,315 | 0.4043 | 0.3887 (down) | +1.56 | [+0.97, +2.15] | 0/40,315 |
| F21 | giảm | ±0.5 | 40,315 | 0.4064 | 0.3869 (down) | +1.95 | [+1.36, +2.54] | 0/40,315 |

#### ETHUSDT H1-H1

- Δ gộp **+0.00pp**, CI 95% [+0.00, +0.00], n=14,762, fold Δ>0: 0/22.
- Phân bổ lớp thật gộp: up 16.2% / sideways 68.0% / down 15.8%. Ngưỡng chọn trên val: {0.5: 21, 1.0: 1}.
- Chế độ 'giảm': Δ +0.00pp, CI 95% [+0.00, +0.00], n=3,355, 0/5 fold Δ>0.
- Chế độ 'tăng': Δ +0.00pp, CI 95% [+0.00, +0.00], n=2,013, 0/3 fold Δ>0.
- Chế độ 'đi ngang': Δ +0.00pp, CI 95% [+0.00, +0.00], n=9,394, 0/14 fold Δ>0.
- Confusion gộp (hàng=true, cột=pred; up/sideways/down):
  - `[0, 2393, 0]`
  - `[0, 10039, 0]`
  - `[0, 2330, 0]`
  - up: precision 0.0000, recall 0.0000, support 2,393, số mẫu đoán 0.
  - sideways: precision 0.6801, recall 1.0000, support 10,039, số mẫu đoán 14,762.
  - down: precision 0.0000, recall 0.0000, support 2,330, số mẫu đoán 0.

| Fold | Chế độ | Ngưỡng | n | Accuracy | Baseline (lớp) | Δ (pp) | CI 95% Δ | Đoán sideways |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F0 | đi ngang | ±0.5 | 671 | 0.6677 | 0.6677 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F1 | tăng | ±0.5 | 671 | 0.6364 | 0.6364 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F2 | đi ngang | ±0.5 | 671 | 0.6468 | 0.6468 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F3 | đi ngang | ±0.5 | 671 | 0.6706 | 0.6706 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F4 | tăng | ±0.5 | 671 | 0.6483 | 0.6483 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F5 | đi ngang | ±0.5 | 671 | 0.6185 | 0.6185 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F6 | đi ngang | ±0.5 | 671 | 0.6647 | 0.6647 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F7 | đi ngang | ±0.5 | 671 | 0.6557 | 0.6557 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F8 | giảm | ±0.5 | 671 | 0.6483 | 0.6483 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F9 | đi ngang | ±0.5 | 671 | 0.7228 | 0.7228 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F10 | đi ngang | ±1.0 | 671 | 0.9046 | 0.9046 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F11 | giảm | ±0.5 | 671 | 0.6736 | 0.6736 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F12 | đi ngang | ±0.5 | 671 | 0.6721 | 0.6721 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F13 | đi ngang | ±0.5 | 671 | 0.6945 | 0.6945 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F14 | đi ngang | ±0.5 | 671 | 0.6632 | 0.6632 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F15 | giảm | ±0.5 | 671 | 0.6662 | 0.6662 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F16 | đi ngang | ±0.5 | 671 | 0.6885 | 0.6885 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F17 | đi ngang | ±0.5 | 671 | 0.6617 | 0.6617 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F18 | tăng | ±0.5 | 671 | 0.6826 | 0.6826 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F19 | đi ngang | ±0.5 | 671 | 0.6766 | 0.6766 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F20 | giảm | ±0.5 | 671 | 0.6692 | 0.6692 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |
| F21 | giảm | ±0.5 | 671 | 0.7288 | 0.7288 (sideways) | +0.00 | [+0.00, +0.00] | 671/671 |

#### ETHUSDT H1-H4

- Δ gộp **-0.62pp**, CI 95% [-1.05, -0.19], n=14,696, fold Δ>0: 2/22.
- Phân bổ lớp thật gộp: up 22.1% / sideways 56.3% / down 21.6%. Ngưỡng chọn trên val: {1.0: 14, 0.5: 8}.
- Chế độ 'giảm': Δ -0.18pp, CI 95% [-1.10, +0.74], n=3,340, 1/5 fold Δ>0.
- Chế độ 'tăng': Δ -2.10pp, CI 95% [-4.30, +0.10], n=2,004, 0/3 fold Δ>0.
- Chế độ 'đi ngang': Δ -0.46pp, CI 95% [-0.83, -0.09], n=9,352, 1/14 fold Δ>0.
- Confusion gộp (hàng=true, cột=pred; up/sideways/down):
  - `[211, 2896, 143]`
  - `[255, 7834, 185]`
  - `[178, 2852, 142]`
  - up: precision 0.3276, recall 0.0649, support 3,250, số mẫu đoán 644.
  - sideways: precision 0.5768, recall 0.9468, support 8,274, số mẫu đoán 13,582.
  - down: precision 0.3021, recall 0.0448, support 3,172, số mẫu đoán 470.

| Fold | Chế độ | Ngưỡng | n | Accuracy | Baseline (lớp) | Δ (pp) | CI 95% Δ | Đoán sideways |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F0 | đi ngang | ±1.0 | 668 | 0.6662 | 0.6662 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F1 | tăng | ±1.0 | 668 | 0.6437 | 0.6467 (sideways) | -0.30 | [-0.71, +0.12] | 666/668 |
| F2 | đi ngang | ±1.0 | 668 | 0.6407 | 0.6407 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F3 | đi ngang | ±1.0 | 668 | 0.6452 | 0.6452 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F4 | tăng | ±0.5 | 668 | 0.3563 | 0.3683 (up) | -1.20 | [-7.04, +4.64] | 470/668 |
| F5 | đi ngang | ±1.0 | 668 | 0.6168 | 0.6168 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F6 | đi ngang | ±1.0 | 668 | 0.6871 | 0.6871 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F7 | đi ngang | ±0.5 | 668 | 0.4042 | 0.3847 (sideways) | +1.95 | [-1.12, +5.01] | 518/668 |
| F8 | giảm | ±0.5 | 668 | 0.3563 | 0.3653 (sideways) | -0.90 | [-4.63, +2.84] | 460/668 |
| F9 | đi ngang | ±0.5 | 668 | 0.4057 | 0.4716 (sideways) | -6.59 | [-10.43, -2.75] | 437/668 |
| F10 | đi ngang | ±1.0 | 668 | 0.6692 | 0.6692 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F11 | giảm | ±0.5 | 668 | 0.3907 | 0.3862 (sideways) | +0.45 | [-0.52, +1.42] | 656/668 |
| F12 | đi ngang | ±1.0 | 668 | 0.6198 | 0.6198 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F13 | đi ngang | ±0.5 | 668 | 0.4207 | 0.4386 (sideways) | -1.80 | [-3.34, -0.25] | 628/668 |
| F14 | đi ngang | ±1.0 | 668 | 0.6527 | 0.6527 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F15 | giảm | ±1.0 | 668 | 0.6437 | 0.6437 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F16 | đi ngang | ±1.0 | 668 | 0.6497 | 0.6497 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F17 | đi ngang | ±1.0 | 668 | 0.6662 | 0.6662 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F18 | tăng | ±0.5 | 668 | 0.3817 | 0.4296 (sideways) | -4.79 | [-7.82, -1.76] | 500/668 |
| F19 | đi ngang | ±1.0 | 668 | 0.6497 | 0.6497 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |
| F20 | giảm | ±0.5 | 668 | 0.3922 | 0.3967 (sideways) | -0.45 | [-2.92, +2.02] | 563/668 |
| F21 | giảm | ±1.0 | 668 | 0.6976 | 0.6976 (sideways) | +0.00 | [+0.00, +0.00] | 668/668 |

#### ETHUSDT H4-H1

- Δ gộp **-0.14pp**, CI 95% [-0.26, -0.02], n=3,674, fold Δ>0: 0/22.
- Phân bổ lớp thật gộp: up 14.2% / sideways 71.5% / down 14.3%. Ngưỡng chọn trên val: {0.5: 19, 1.0: 3}.
- Chế độ 'giảm': Δ +0.00pp, CI 95% [+0.00, +0.00], n=835, 0/5 fold Δ>0.
- Chế độ 'tăng': Δ -1.00pp, CI 95% [-1.87, -0.13], n=501, 0/3 fold Δ>0.
- Chế độ 'đi ngang': Δ +0.00pp, CI 95% [+0.00, +0.00], n=2,338, 0/14 fold Δ>0.
- Confusion gộp (hàng=true, cột=pred; up/sideways/down):
  - `[0, 519, 1]`
  - `[0, 2623, 5]`
  - `[0, 526, 0]`
  - up: precision 0.0000, recall 0.0000, support 520, số mẫu đoán 0.
  - sideways: precision 0.7151, recall 0.9981, support 2,628, số mẫu đoán 3,668.
  - down: precision 0.0000, recall 0.0000, support 526, số mẫu đoán 6.

| Fold | Chế độ | Ngưỡng | n | Accuracy | Baseline (lớp) | Δ (pp) | CI 95% Δ | Đoán sideways |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F0 | đi ngang | ±0.5 | 167 | 0.7126 | 0.7126 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F1 | tăng | ±0.5 | 167 | 0.6347 | 0.6407 (sideways) | -0.60 | [-1.77, +0.57] | 166/167 |
| F2 | đi ngang | ±1.0 | 167 | 0.8802 | 0.8802 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F3 | đi ngang | ±0.5 | 167 | 0.6647 | 0.6647 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F4 | tăng | ±1.0 | 167 | 0.8982 | 0.8982 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F5 | đi ngang | ±0.5 | 167 | 0.6168 | 0.6168 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F6 | đi ngang | ±0.5 | 167 | 0.7126 | 0.7126 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F7 | đi ngang | ±0.5 | 167 | 0.6886 | 0.6886 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F8 | giảm | ±0.5 | 167 | 0.6766 | 0.6766 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F9 | đi ngang | ±0.5 | 167 | 0.7246 | 0.7246 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F10 | đi ngang | ±0.5 | 167 | 0.6826 | 0.6826 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F11 | giảm | ±0.5 | 167 | 0.6946 | 0.6946 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F12 | đi ngang | ±0.5 | 167 | 0.6168 | 0.6168 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F13 | đi ngang | ±0.5 | 167 | 0.7006 | 0.7006 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F14 | đi ngang | ±0.5 | 167 | 0.6766 | 0.6766 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F15 | giảm | ±0.5 | 167 | 0.7006 | 0.7006 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F16 | đi ngang | ±0.5 | 167 | 0.6587 | 0.6587 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F17 | đi ngang | ±0.5 | 167 | 0.6946 | 0.6946 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F18 | tăng | ±0.5 | 167 | 0.7365 | 0.7605 (sideways) | -2.40 | [-4.72, -0.07] | 162/167 |
| F19 | đi ngang | ±1.0 | 167 | 0.9102 | 0.9102 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F20 | giảm | ±0.5 | 167 | 0.7186 | 0.7186 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |
| F21 | giảm | ±0.5 | 167 | 0.7066 | 0.7066 (sideways) | +0.00 | [+0.00, +0.00] | 167/167 |

#### ETHUSDT H1-H24

- Δ gộp **-4.84pp**, CI 95% [-5.98, -3.70], n=14,256, fold Δ>0: 4/22.
- Phân bổ lớp thật gộp: up 39.2% / sideways 21.3% / down 39.5%. Ngưỡng chọn trên val: {1.0: 9, 0.5: 13}.
- Chế độ 'giảm': Δ -10.25pp, CI 95% [-12.93, -7.56], n=3,240, 0/5 fold Δ>0.
- Chế độ 'tăng': Δ -8.75pp, CI 95% [-11.94, -5.55], n=1,944, 0/3 fold Δ>0.
- Chế độ 'đi ngang': Δ -2.07pp, CI 95% [-3.43, -0.71], n=9,072, 4/14 fold Δ>0.
- Confusion gộp (hàng=true, cột=pred; up/sideways/down):
  - `[2895, 294, 2393]`
  - `[1384, 299, 1356]`
  - `[2771, 310, 2554]`
  - up: precision 0.4106, recall 0.5186, support 5,582, số mẫu đoán 7,050.
  - sideways: precision 0.3311, recall 0.0984, support 3,039, số mẫu đoán 903.
  - down: precision 0.4052, recall 0.4532, support 5,635, số mẫu đoán 6,303.

| Fold | Chế độ | Ngưỡng | n | Accuracy | Baseline (lớp) | Δ (pp) | CI 95% Δ | Đoán sideways |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F0 | đi ngang | ±1.0 | 648 | 0.3441 | 0.4120 (down) | -6.79 | [-11.39, -2.19] | 7/648 |
| F1 | tăng | ±0.5 | 648 | 0.4568 | 0.4923 (up) | -3.55 | [-9.13, +2.03] | 0/648 |
| F2 | đi ngang | ±0.5 | 648 | 0.4306 | 0.4552 (up) | -2.47 | [-7.78, +2.84] | 0/648 |
| F3 | đi ngang | ±0.5 | 648 | 0.4120 | 0.4475 (up) | -3.55 | [-8.51, +1.41] | 0/648 |
| F4 | tăng | ±1.0 | 648 | 0.3673 | 0.5093 (up) | -14.20 | [-19.25, -9.14] | 134/648 |
| F5 | đi ngang | ±0.5 | 648 | 0.4275 | 0.4383 (down) | -1.08 | [-7.68, +5.52] | 0/648 |
| F6 | đi ngang | ±0.5 | 648 | 0.4861 | 0.4537 (up) | +3.24 | [+0.49, +5.99] | 0/648 |
| F7 | đi ngang | ±0.5 | 648 | 0.4491 | 0.4861 (down) | -3.70 | [-10.29, +2.88] | 1/648 |
| F8 | giảm | ±1.0 | 648 | 0.3148 | 0.4012 (down) | -8.64 | [-14.44, -2.84] | 110/648 |
| F9 | đi ngang | ±1.0 | 648 | 0.4599 | 0.3534 (down) | +10.65 | [+6.35, +14.95] | 112/648 |
| F10 | đi ngang | ±1.0 | 648 | 0.2438 | 0.4012 (up) | -15.74 | [-20.70, -10.79] | 108/648 |
| F11 | giảm | ±0.5 | 648 | 0.4583 | 0.5633 (down) | -10.49 | [-15.81, -5.17] | 0/648 |
| F12 | đi ngang | ±0.5 | 648 | 0.4599 | 0.4722 (down) | -1.23 | [-3.73, +1.26] | 0/648 |
| F13 | đi ngang | ±0.5 | 648 | 0.4352 | 0.4660 (up) | -3.09 | [-8.76, +2.59] | 0/648 |
| F14 | đi ngang | ±1.0 | 648 | 0.4352 | 0.3719 (down) | +6.33 | [+1.61, +11.04] | 45/648 |
| F15 | giảm | ±0.5 | 648 | 0.4846 | 0.5448 (down) | -6.02 | [-11.70, -0.33] | 0/648 |
| F16 | đi ngang | ±0.5 | 648 | 0.4074 | 0.4691 (up) | -6.17 | [-11.46, -0.88] | 0/648 |
| F17 | đi ngang | ±1.0 | 648 | 0.3951 | 0.3904 (up) | +0.46 | [-5.55, +6.48] | 49/648 |
| F18 | tăng | ±1.0 | 648 | 0.3056 | 0.3904 (up) | -8.49 | [-14.41, -2.57] | 92/648 |
| F19 | đi ngang | ±1.0 | 648 | 0.3117 | 0.3704 (sideways) | -5.86 | [-10.85, -0.87] | 245/648 |
| F20 | giảm | ±0.5 | 648 | 0.4090 | 0.5262 (down) | -11.73 | [-18.50, -4.95] | 0/648 |
| F21 | giảm | ±0.5 | 648 | 0.3765 | 0.5201 (down) | -14.35 | [-20.68, -8.02] | 0/648 |

#### ETHUSDT H4-H6

- Δ gộp **-5.81pp**, CI 95% [-7.63, -3.98], n=3,564, fold Δ>0: 5/22.
- Phân bổ lớp thật gộp: up 28.5% / sideways 41.9% / down 29.6%. Ngưỡng chọn trên val: {0.5: 11, 1.0: 11}.
- Chế độ 'giảm': Δ -13.95pp, CI 95% [-18.87, -9.03], n=810, 0/5 fold Δ>0.
- Chế độ 'tăng': Δ -4.11pp, CI 95% [-8.28, +0.06], n=486, 2/3 fold Δ>0.
- Chế độ 'đi ngang': Δ -3.26pp, CI 95% [-5.35, -1.18], n=2,268, 3/14 fold Δ>0.
- Confusion gộp (hàng=true, cột=pred; up/sideways/down):
  - `[233, 589, 195]`
  - `[257, 973, 263]`
  - `[285, 522, 247]`
  - up: precision 0.3006, recall 0.2291, support 1,017, số mẫu đoán 775.
  - sideways: precision 0.4669, recall 0.6517, support 1,493, số mẫu đoán 2,084.
  - down: precision 0.3504, recall 0.2343, support 1,054, số mẫu đoán 705.

| Fold | Chế độ | Ngưỡng | n | Accuracy | Baseline (lớp) | Δ (pp) | CI 95% Δ | Đoán sideways |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F0 | đi ngang | ±0.5 | 162 | 0.3704 | 0.4012 (down) | -3.09 | [-9.83, +3.65] | 19/162 |
| F1 | tăng | ±0.5 | 162 | 0.2531 | 0.4012 (up) | -14.81 | [-26.23, -3.40] | 22/162 |
| F2 | đi ngang | ±0.5 | 162 | 0.2963 | 0.3519 (sideways) | -5.56 | [-17.10, +5.99] | 14/162 |
| F3 | đi ngang | ±1.0 | 162 | 0.5185 | 0.5247 (sideways) | -0.62 | [-1.83, +0.59] | 161/162 |
| F4 | tăng | ±1.0 | 162 | 0.4568 | 0.4506 (sideways) | +0.62 | [-2.59, +3.83] | 153/162 |
| F5 | đi ngang | ±1.0 | 162 | 0.4444 | 0.4753 (sideways) | -3.09 | [-5.76, -0.41] | 157/162 |
| F6 | đi ngang | ±0.5 | 162 | 0.4136 | 0.3765 (up) | +3.70 | [-6.43, +13.84] | 75/162 |
| F7 | đi ngang | ±0.5 | 162 | 0.3333 | 0.4444 (down) | -11.11 | [-23.84, +1.62] | 51/162 |
| F8 | giảm | ±1.0 | 162 | 0.4568 | 0.5741 (sideways) | -11.73 | [-18.68, -4.78] | 126/162 |
| F9 | đi ngang | ±0.5 | 162 | 0.3889 | 0.3704 (sideways) | +1.85 | [-9.33, +13.04] | 44/162 |
| F10 | đi ngang | ±1.0 | 162 | 0.4568 | 0.5741 (sideways) | -11.73 | [-20.03, -3.43] | 88/162 |
| F11 | giảm | ±0.5 | 162 | 0.2284 | 0.4877 (down) | -25.93 | [-38.25, -13.60] | 101/162 |
| F12 | đi ngang | ±1.0 | 162 | 0.4877 | 0.4383 (sideways) | +4.94 | [+1.18, +8.70] | 152/162 |
| F13 | đi ngang | ±1.0 | 162 | 0.4383 | 0.4938 (sideways) | -5.56 | [-10.49, -0.63] | 144/162 |
| F14 | đi ngang | ±0.5 | 162 | 0.3519 | 0.3642 (down) | -1.23 | [-11.81, +9.34] | 4/162 |
| F15 | giảm | ±0.5 | 162 | 0.3395 | 0.4259 (down) | -8.64 | [-18.26, +0.97] | 6/162 |
| F16 | đi ngang | ±1.0 | 162 | 0.4568 | 0.5494 (sideways) | -9.26 | [-15.16, -3.36] | 135/162 |
| F17 | đi ngang | ±1.0 | 162 | 0.5062 | 0.5123 (sideways) | -0.62 | [-2.72, +1.48] | 155/162 |
| F18 | tăng | ±1.0 | 162 | 0.5802 | 0.5617 (sideways) | +1.85 | [-2.16, +5.87] | 148/162 |
| F19 | đi ngang | ±1.0 | 162 | 0.5617 | 0.6049 (sideways) | -4.32 | [-8.29, -0.35] | 150/162 |
| F20 | giảm | ±0.5 | 162 | 0.3210 | 0.4259 (down) | -10.49 | [-23.63, +2.65] | 115/162 |
| F21 | giảm | ±0.5 | 162 | 0.3086 | 0.4383 (down) | -12.96 | [-24.75, -1.18] | 64/162 |

## 5. So sánh H=5 vs H1/H4/H24 trên cùng fold

### 5.1. BTCUSDT — trả lời: khung dài KHÔNG hơn khung 5 phút, mà tệ hơn

So sánh trực tiếp trên cùng 22 fold (cùng ranh giới thời gian, cùng
quy tắc chia mẫu của Bước A):

| Cấu hình | Δ gộp (pp) | CI 95% Δ (pp) | Chênh vs M1-H5 (+1,00pp) |
| --- | --- | --- | --- |
| M1-H5 (tham chiếu) | **+1,00** | [+0,87, +1,13] | — |
| H1-H1 | 0,00 | [−0,02, +0,02] | −1,00pp (CI không giao nhau) |
| H1-H4 | −0,59 | [−0,97, −0,21] | −1,59pp (CI không giao nhau) |
| H4-H1 | −0,19 | [−0,46, +0,08] | −1,19pp |
| H1-H24 (thử thêm) | −6,73 | [−7,85, −5,62] | −7,73pp |
| H4-H6 (thử thêm) | −7,89 | [−9,79, −5,98] | −8,89pp |

- **Ảo giác baseline tái lập đúng như vòng 1, ở quy mô lớn:**
  accuracy tuyệt đối của H1-H1 (0,6571) và H4-H1 (0,7028) cao hơn hẳn
  M1-H5 (0,4055) — nhưng baseline cùng fold cũng cao tương ứng
  (0,6571 và 0,7047), vì lớp sideways chiếm 65,7% (H1-H1) và 70,5%
  (H4-H1) nhãn. Δ ≈ 0 hoặc âm. Ai chỉ nhìn accuracy tuyệt đối sẽ kết
  luận sai là "khung dài tốt hơn".
- **Vì sao khung dài suy biến:** với horizon 1 nến khung, biến động
  1 giờ / 4 giờ thường nhỏ hơn 0,5 ATR(14) của khung đó nên nhãn
  sideways áp đảo (H1-H1: 65,7%; H4-H1: 70,5%; so với M1-H5: 21,7%).
  Logreg tuyến tính học được chiến lược tối ưu duy nhất là "luôn đoán
  sideways": H1-H1 đoán sideways 14.760/14.762 mẫu, up không bao giờ
  được đoán, down chỉ 2 lần; H4-H1 đoán sideways 3.643/3.674 mẫu.
  Đây là cùng một suy biến lớp sideways của v1, nhưng đảo chiều: v1
  không bao giờ đoán sideways, khung dài không đoán gì khác ngoài
  sideways.
- **Chân trời 24 giờ không chỉ "không có tín hiệu" mà còn "ngược tín
  hiệu":** H1-H24 Δ −6,73pp và H4-H6 Δ −7,89pp, CI đều loại 0 về phía
  âm, chỉ 3/22 và 2/22 fold dương. Mô hình có dự đoán hướng (up recall
  0,50 / down recall 0,44 ở H1-H24) nhưng precision chỉ ~0,38–0,39,
  thấp hơn cả đoán mò lớp đa số. Δ trên validation cũng đã âm ở 19/22
  fold (H1-H24: −14,66…+5,86pp) nên đây không phải lỗi chọn ngưỡng —
  mô hình thực sự dự báo ngược ở chân trời 24 giờ trên cửa sổ 2 năm
  này. Giả thuyết (chưa kiểm chứng, không kết luận): các đặc trưng
  quán tính/xu hướng (EMA slope, ret5, MACD) đảo chiều trung bình
  (mean-reversion) ở thang 24 giờ trong cửa sổ BTC giảm 38% này.
  Không chạy kiểm tra đảo dấu (sẽ là tune trên held-out).
- **Theo chế độ thị trường:** M1-H5 giữ Δ ≈ +1pp ở cả ba chế độ (đi
  ngang +1,03 / tăng +0,86 / giảm +1,03). Khung dài Δ ≈ 0 hoặc âm ở
  mọi chế độ — không có chế độ nào khung dài thắng. H1-H24 âm mạnh
  nhất ở chế độ giảm (−11,17pp) và tăng (−10,19pp), âm nhẹ hơn ở đi
  ngang (−3,97pp).

### 5.2. ETHUSDT — cùng kết luận, độc lập với BTC

| Cấu hình | Δ gộp (pp) | CI 95% Δ (pp) | Chênh vs M1-H5 (+1,69pp) |
| --- | --- | --- | --- |
| M1-H5 (tham chiếu) | **+1,69** | [+1,56, +1,82] | — |
| H1-H1 | 0,00 | [0,00, 0,00] | −1,69pp |
| H1-H4 | −0,62 | [−1,05, −0,19] | −2,31pp |
| H4-H1 | −0,14 | [−0,26, −0,02] | −1,83pp |
| H1-H24 (thử thêm) | −4,84 | [−5,98, −3,70] | −6,53pp |
| H4-H6 (thử thêm) | −5,81 | [−7,63, −3,98] | −7,50pp |

ETH sao chép gần như toàn bộ bức tranh BTC trên một dataset độc lập
(ETH −54% trong 2 năm, BTC −38%):

- M1-H5 giữ tín hiệu yếu nhưng thật và **nhất quán nhất vòng này:
  Δ +1,69pp, 22/22 fold dương**, mọi chế độ đều dương (đi ngang +1,92
  / tăng +0,86 / giảm +1,57). Lớp sideways cũng không bao giờ được đoán
  (0/886.930) — suy biến v1 còn nguyên.
- H1-H1: mô hình đoán sideways **14.762/14.762 mẫu** (100%), Δ = 0,00
  đúng tuyệt đối ở cả 22 fold. H4-H1: sideways 3.668/3.674 (99,8%).
- H1-H4: khi ngưỡng ±1,0 được chọn, mô hình = luôn sideways (Δ=0);
  khi ±0,5 được chọn, mô hình thử đoán hướng và làm tệ hơn. Δ gộp
  −0,62pp, CI loại 0 về phía âm.
- 24 giờ: cả hai khung đều âm có ý nghĩa (H1-H24 −4,84pp, H4-H6
  −5,81pp), nhẹ hơn BTC (−6,73/−7,89pp) nhưng cùng dấu, cùng hướng —
  bằng chứng độc lập thứ hai cho tính ngược tín hiệu ở chân trời 24 giờ.

### 5.3. Kết luận chung (cả hai symbol)

- **Khung dài không hơn khung 5 phút thật.** Trên cả BTC và ETH, Δ của
  H1/H4 (0,00/−0,59/−0,19 và 0,00/−0,62/−0,14) đều thấp hơn Δ của
  M1-H5 trên cùng fold (+1,00/+1,69), với CI không giao nhau ở H1-H1
  và H1-H4. Accuracy tuyệt đối cao hơn ở khung dài (0,66–0,71 so với
  0,40) **chỉ vì baseline cao hơn** — ảo giác baseline của vòng 1,
  nay đo lại ở quy mô 88 tuần held-out/symbol và vẫn đứng vững.
- **Chân trời 24 giờ tệ hơn đoán mò lớp đa số ở cả hai symbol**
  (−6,73/−7,89 BTC; −4,84/−5,81 ETH), CI đều loại 0 về phía âm.
  Đây là kết quả âm có ý nghĩa thống kê, không phải thiếu mẫu
  (n=14.256 và 3.564/fold-set).
- **Không có chế độ thị trường nào cứu được khung dài:** Δ khung dài
  ≈ 0 hoặc âm ở cả đi ngang, tăng và giảm, cả BTC lẫn ETH.

## 6. Poly2 / cây nhỏ

**Cổng mở (quy tắc script `--extra-models`): Δ validation gộp trên mọi
ngưỡng, mọi fold > 0.** BTC:

| Cấu hình | Δ val gộp mọi ngưỡng (pp) | Cổng |
| --- | --- | --- |
| H1-H1 | −0,00 | ĐÓNG |
| H1-H4 | −1,12 | ĐÓNG |
| H4-H1 | −0,44 | ĐÓNG |
| H1-H24 | −7,22 | ĐÓNG |
| H4-H6 | −7,07 | ĐÓNG |

Logreg không có tín hiệu Δ dương nào trên validation ở khung dài nên
**poly2/cây không được mở cho BTC** — đúng kỷ luật vòng 1 (đã loại
chúng vì không hơn baseline; xem `docs/ai-improvement-experiments.md`
mục 5.4). Lưu ý: Δ val của ngưỡng *được chọn* ở H1-H4 là +0,14pp —
đó là thiên lệch chọn lọc (chọn max theo fold), không phải tín hiệu;
Δ val gộp trung thực (mọi ngưỡng) là −1,12pp.

ETH — cổng cũng đóng toàn bộ:

| Cấu hình | Δ val gộp mọi ngưỡng (pp) | Cổng |
| --- | --- | --- |
| H1-H1 | −0,00 | ĐÓNG |
| H1-H4 | −0,84 | ĐÓNG |
| H4-H1 | −0,94 | ĐÓNG |
| H1-H24 | −6,20 | ĐÓNG |
| H4-H6 | −6,40 | ĐÓNG |

**Kết luận mục 6: poly2/cây không mở ở cả hai symbol.** Không tốn thêm
thời gian chạy chúng khi logreg đã cho thấy không có tín hiệu Δ dương
nào để chúng kế thừa.

## 7. Smoke-test phương pháp (KHÔNG phải số cuối)

Mục đích: kiểm chứng code chạy đầu–cuối, fold chia đúng, không
look-ahead, CI ghép cặp tính đúng. Dữ liệu cũ, fold rolling thu nhỏ
(12 ngày train / 4 ngày val / 4 ngày test, bước 4 ngày, 3 fold) —
**mẫu quá nhỏ ở khung dài nên số liệu ở đây không dùng để kết luận.**
JSON đầy đủ: `docs/ai2_long_smoke_btc.json`, `docs/ai2_long_smoke_xau.json`.

### 7.1. BTCUSDT 30d (`fixtures/btcusdt_m1_30d.csv`), 3 fold

| Cấu hình | n test (tổng) | Accuracy gộp* | Baseline gộp* | Δ gộp (pp) | CI 95% Δ (pp) | Fold Δ>0 |
| --- | --- | --- | --- | --- | --- | --- |
| M1-H5 (tham chiếu) | 17.265 | 0,3987 | 0,3900 | **+0,87** | [+0,15, +1,58] | 2/3 |
| H1-H1 | 285 | 0,8351 | 0,8351 | 0,00 | [0,00, 0,00] | 0/3 |
| H1-H4 | 276 | 0,6667 | 0,6666 | 0,00 | [−1,43, +1,43] | 1/3 |
| H4-H1 | 69 | 0,3623 | 0,7391 | **−37,68** | [−51,68, −23,69] | 0/3 |
| H1-H24 (thử thêm) | 216 | 0,3843 | 0,5463 | **−16,21** | [−23,87, −8,54] | 0/3 |
| H4-H6 (thử thêm) | 54 | 0,4630 | 0,5556 | −9,26 | [−24,02, +5,50] | 0/3 |

\* Accuracy/baseline gộp ở bảng này là trung bình có trọng số theo n
(tự tính từ JSON); Δ gộp và CI là số do script in (trọng số theo n).

Đọc smoke-test:

- **M1-H5** tái lập được tín hiệu yếu như v1: Δ +0,87pp, CI loại 0
  nhưng nhỏ (từng fold: +0,50 / −0,09 / +2,19pp). Lớp sideways **không
  bao giờ được đoán** (0/17.265) — đúng suy biến đã biết của v1.
- **H1-H1 / H1-H4: mô hình suy biến thành "luôn đoán sideways"**
  (H1-H1 đoán sideways 95/95 ở cả 3 fold; H1-H4 đoán sideways 87–92/92),
  Δ = 0,00 — bằng đúng baseline. Nguyên nhân: trên H1, ngưỡng ±0,5 ATR
  đã cho lớp sideways chiếm 52–73% mẫu (v1 trên M1 chỉ 21,9%); ngưỡng
  ±1,0 ATR cho sideways chiếm 63–89%. Nhãn khung dài bị lớp sideways
  áp đảo, mô hình tuyến tính chỉ còn học được lớp đa số. CI [0,00, 0,00]
  là hệ quả đúng của đo ghép cặp khi dự đoán trùng hệt baseline
  (mọi d_i = 0) — không phải độ chính xác vô hạn.
- **H4-H1 Δ −37,68pp và H1-H24 Δ −16,21pp KHÔNG kết luận được gì:**
  train H4 chỉ ~18 mẫu (12 ngày train = 72 nến H4 trừ warmup 55 nến),
  test 23 mẫu/fold; val chỉ 23 mẫu nên việc chọn ngưỡng trên val là
  nhiễu thuần túy (Δ val dao động −56,5…+6,9pp giữa các fold). Số âm lớn
  phản ánh mẫu quá nhỏ, không phản ánh khung H4.
- Ngưỡng được chọn trên val dao động giữa các fold (H1-H1: 1,0 / 1,0 /
  0,5; H1-H24: 1,0 / 0,5 / 0,5) — chọn ngưỡng trên val nhỏ là nhiễu;
  trên dữ liệu 2y (val 4 tuần: H1 ≈ 672 mẫu, H4 ≈ 168 mẫu) việc chọn
  này mới có ý nghĩa.

### 7.2. XAUUSD 45d (`fixtures/xauusd_m1_45d.csv`), lọc weekend, 3 fold

| Cấu hình | n test (tổng) | Δ gộp (pp) | CI 95% Δ (pp) | Ghi chú |
| --- | --- | --- | --- | --- |
| M1-H5 (tham chiếu) | 11.517 | +0,06 | [−1,01, +1,13] | ≈ 0 như v2 trên vàng |
| H1-H1 | 19 (1 fold) | 0,00 | [0,00, 0,00] | 2 fold không đủ mẫu |
| H1-H4 | 16 (1 fold) | −43,75 | [−68,86, −18,64] | n=16, nhiễu |
| H4-H1 / H4-H6 / H1-H24 | 0 | — | — | không đủ mẫu / 0 mẫu hợp lệ |

**Phát hiện quan trọng — lọc weekend kiểu v2 không mở rộng được lên H4:**
với lookback 54 nến H4 (≈ 9,2 ngày), mọi cửa sổ [k−54, k+H] đều chạm
cuối tuần nên **0/218 mẫu H4 hợp lệ** (cả hai ngưỡng, cả H4-H1 và H4-H6).
Trên H1, lọc cũng rất gắt: chỉ 390/1.038 mẫu H1-H1 và 372/1.035 mẫu
H1-H4 hợp lệ (loại ~62–64%). Đây là hệ quả đúng của quy tắc v2 khi
chuyển sang đơn vị nến khung — **không phải lỗi code**. Hệ quả thực tế:
vàng H4 không đo được bằng cách này; nếu sau này cần vàng H4, phải lọc
nến filler ở tầng dữ liệu trước (cách GD6 đã làm) thay vì lọc ở tầng mẫu.
**Không ảnh hưởng số cuối:** vòng 2 đo trên BTC/ETH (giao dịch 24/7,
không lọc weekend).

### 7.3. Poly2 / cây

Chưa mở: Δ val gộp của logreg trên smoke-test không dương một cách
thuyết phục ở khung dài (H1-H1/H1-H4 quanh 0, H4/H24 âm sâu do mẫu
nhỏ). Theo kỷ luật, chỉ mở poly2/cây trên dữ liệu 2y nếu logreg cho
Δ val dương ở đó.

## 8. Hệ quả sản phẩm — KHÔNG THẮNG, không có gì để hiển thị thêm

- **Không đề xuất chỉ báo chân trời dài nào.** Mọi khung dài đều có
  Δ ≤ 0 so với baseline; H1-H1/H4-H1 thực chất là một bộ máy đoán
  "sideways" vĩnh viễn, còn chân trời 24 giờ thì dự báo ngược. Đưa
  chúng lên UI dưới bất kỳ nhãn nào cũng là đưa thông tin sai lệch
  (hoặc vô dụng) cho người dùng.
- **Giữ H=5 (v1).** Tham chiếu M1-H5 là cấu hình duy nhất có Δ dương
  có ý nghĩa trên cả hai symbol (+1,00pp BTC / +1,69pp ETH, CI loại 0,
  20–22/22 fold dương) — nhưng vẫn dưới mốc +3pp của vòng này và lớp
  sideways vẫn không bao giờ được đoán. Quyết định có giữ v1 hay thay
  đổi gì thuộc về điều phối viên / người dùng; hướng B2 không đưa ra
  đề xuất thay đổi mô hình.
- Ngữ nghĩa cảnh báo 5 phút (Pre-signal/Confirmed) không bị ảnh hưởng:
  không có gì để đổi sang 1–4 giờ.

## 9. Cách tái tạo

```sh
# Smoke-test phuong phap (du lieu cu):
python3 scripts/train_ai_trend_v3_long.py --data fixtures/btcusdt_m1_30d.csv --symbol BTCUSDT --auto-folds 3
python3 scripts/train_ai_trend_v3_long.py --data fixtures/xauusd_m1_45d.csv --symbol XAUUSD --gold-weekend-filter --auto-folds 3
# Do cuoi tren manifest cua Buoc A (300 epoch — xem muc 2, kiem chung hoi tu):
python3 scripts/train_ai_trend_v3_long.py --manifest fixtures/ai2_manifest.json --symbol BTCUSDT --epochs 300
python3 scripts/train_ai_trend_v3_long.py --manifest fixtures/ai2_manifest.json --symbol ETHUSDT --epochs 300
# Thu them poly2/cay (chi mo neu logreg Delta val duong):
python3 scripts/train_ai_trend_v3_long.py --manifest fixtures/ai2_manifest.json --symbol BTCUSDT --extra-models --epochs 300
```

Kết quả JSON: `docs/ai-improvement-v2-long-results-btc.json` và
`docs/ai-improvement-v2-long-results-eth.json` (chế độ manifest);
`docs/ai2_long_smoke_btc.json` / `docs/ai2_long_smoke_xau.json`
(smoke-test).
