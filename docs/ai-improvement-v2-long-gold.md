# Phụ lục vàng — Hướng B2: dự báo trên khung dài H1/H4 (vòng cải thiện AI 2)

Ngày: 2026-11-30 · Script: `scripts/train_ai_trend_v3_long_gold.py` ·
Kết quả JSON: `docs/ai-improvement-v2-long-results-gold.json` ·
Báo cáo B2 gốc (BTC/ETH, KHÔNG sửa): `docs/ai-improvement-v2-long.md` ·
Script B2 gốc: `scripts/train_ai_trend_v3_long.py`

> **Không phải khuyến nghị đầu tư.** Mọi số liệu dưới đây là đo trên dữ
> liệu lịch sử, chưa tính phí / trượt giá / khớp lệnh.
>
> **Phạm vi bằng chứng: cửa sổ 2 năm.** Phụ lục này đo trên bộ fold vàng
> 2 năm (`gold_folds`, neo 2024-11-08 → 2026-11-06). File vàng đã mở
> rộng lên ~4,6 năm trong lúc chạy (xem mục 1.3) nhưng các cửa sổ fold
> không đổi, nên kết quả dưới đây là bằng chứng cửa sổ 2 năm, không
> phải bằng chứng 4,6 năm. Bằng chứng 4,6 năm do hướng B1 đảm nhiệm
> trên bộ fold mở rộng (`gold_folds_ext`).

## 0. Kết luận trước — đọc đoạn này là đủ

**Vàng KHÔNG đổi kết luận của B2. Tiêu chí đạt (Δ ≥ +3 điểm, CI 95%
không chứa 0, ≥4 tuần held-out, nhiều chế độ thị trường): KHÔNG ĐẠT ở
bất kỳ khung dài nào trên vàng — và vàng còn tệ hơn BTC/ETH ở mọi
cấu hình đo được.**

| Cấu hình | Vàng Δ (pp) | Vàng CI 95% | BTC Δ (pp) | ETH Δ (pp) |
| --- | --- | --- | --- | --- |
| M1-H5 (tham chiếu v1) | **+0,32** | [+0,19, +0,46] | **+1,00** | **+1,69** |
| H1-H1 (1 giờ tới) | −1,19 | [−1,75, −0,64] | 0,00 | 0,00 |
| H1-H4 (4 giờ tới) | −3,02 | [−4,61, −1,42] | −0,59 | −0,62 |
| H4-H1 (4 giờ tới) | **không đo được (0 mẫu hợp lệ)** | — | −0,19 | −0,14 |
| H1-H24 (24 giờ tới, thử thêm) | −6,56 | [−9,65, −3,48] | −6,73 | −4,84 |
| H4-H6 (24 giờ tới, thử thêm) | **không đo được (0 mẫu hợp lệ)** | — | −7,89 | −5,81 |

- **Khung dài không hơn khung 5 phút trên vàng — mà tệ hơn, có ý
  nghĩa thống kê.** H1-H1: 0/14 fold Δ>0 (11/14 fold Δ đúng 0,00 —
  mô hình suy biến thành "luôn đoán sideways", như BTC/ETH); H1-H4:
  2/14 fold Δ>0; H1-H24: 5/13 fold Δ>0 nhưng Δ gộp −6,56pp.
- **H4 không đo được trên vàng, không phải Δ = 0.** Với lookback
  54 nến của khung (quy tắc B2), cửa sổ của một mẫu H4 dài 9,3 ngày —
  mọi cửa sổ 9,3 ngày đều cắt qua một cuối tuần vàng đóng cửa, nên
  **0/6.453 mẫu H4 hợp lệ** theo mask timestamp (xem mục 1.4). Đây là
  giới hạn cấu trúc của thị trường vàng + phương pháp B2, không phải
  lỗi dữ liệu. Mask KHÔNG được nới lỏng để lấy thêm mẫu.
- **Ngay cả tham chiếu M1-H5 trên vàng cũng yếu hơn hẳn BTC/ETH:**
  Δ +0,32pp (13/22 fold dương) so với BTC +1,00pp (20/22) và ETH
  +1,69pp (22/22); CI vàng [+0,19, +0,46] không giao với CI BTC
  [+0,87, +1,13]. Tín hiệu yếu của v1 trên vàng còn yếu hơn trên
  crypto — và lớp sideways vẫn gần như không bao giờ được đoán
  (3/551.690 mẫu).
- **Chân trời 24 giờ trên vàng tệ như trên crypto:** H1-H24
  Δ −6,56pp, CI loại 0 về phía âm; fold 'giảm' duy nhất (F13) đạt
  Δ −53,77pp (baseline 0,9057 — mô hình đoán ngược xu hướng giảm).
- **Không có gì để tích hợp thêm:** không đề xuất hiển thị chỉ báo
  chân trời dài nào trên vàng; giữ H=5 (v1). Poly2/cây không mở
  (cổng validation đóng ở cả 3 khung dài đo được: Δ val gộp −2,24 /
  −3,70 / −9,59pp).

## 1. Dữ liệu và fold vàng

### 1.1. Fold vàng 2 năm (Bước A-vàng, `gold_folds`)

- Cùng giao thức Bước A: fold rolling **12 tuần train + 4 tuần
  validation + 4 tuần held-out**, bước nhảy 4 tuần; **22 fold**,
  held-out không trùng lặp, tổng **88 tuần**. Chế độ thị trường từng
  held-out có sẵn trong manifest (cùng quy tắc z-score như BTC/ETH).
  Phân bổ vàng: **15 đi ngang / 3 tăng / 3 tăng mạnh / 1 giảm**
  (BTC: 13/4/0/5; ETH: 14/3/0/5 — vàng là symbol duy nhất có chế độ
  "tăng mạnh" và chỉ có 1 fold "giảm").
- Khác BTC/ETH: ranh giới fold vàng là **TIMESTAMP (epoch ms)**, neo
  **2024-11-08 01:13 UTC** (nến đầu tiên của file vàng 2 năm), vì
  file vàng có lỗ hổng nên không có lưới M1 chung. Fold cuối kết thúc
  2026-11-06 01:13 UTC; 24 ngày cuối dữ liệu (06–30/11/2026) nằm
  ngoài fold cuối, không dùng.
- Chia mẫu bằng `ai2_common.gold_fold_sample_masks()` (t + H < ranh
  giới, theo timestamp) — cùng quy tắc chống lấn nhãn qua ranh giới
  như B2, chỉ đổi đơn vị từ chỉ số nến sang thời gian.

### 1.2. Số mẫu hợp lệ từng fold (held-out)

Bảng dưới là số mẫu held-out **hợp lệ** (sau mask timestamp, mục 1.4)
từng fold, từng cấu hình. Fold 2–7 thưa do dữ liệu 04–09/2025 thưa
(xem cột M1-H5: F6 chỉ 13.858 mẫu, F5 14.679, F4 16.688).

| Fold | Chế độ | M1-H5 | H1-H1 | H1-H4 | H4-H1 | H1-H24 | H4-H6 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F0 | tăng | 26.429 | 0 | 0 | 0 | 0 | 0 |
| F1 | tăng | 18.824 | 0 | 0 | 0 | 0 | 0 |
| F2 | đi ngang | 22.124 | 0 | 0 | 0 | 0 | 0 |
| F3 | đi ngang | 18.239 | 0 | 0 | 0 | 0 | 0 |
| F4 | đi ngang | 16.688 | 0 | 0 | 0 | 0 | 0 |
| F5 | đi ngang | 14.679 | 0 | 0 | 0 | 0 | 0 |
| F6 | tăng mạnh | 13.858 | 0 † | 0 † | 0 | 0 † | 0 |
| F7 | tăng mạnh | 22.769 | 0 † | 0 † | 0 | 0 † | 0 |
| F8 | đi ngang | 27.638 | 83 | 74 | 0 | 0 † | 0 |
| F9 | đi ngang | 28.264 | 215 | 203 | 0 | 123 | 0 |
| F10 | đi ngang | 28.494 | 229 | 214 | 0 | 118 | 0 |
| F11 | tăng mạnh | 28.497 | 207 | 192 | 0 | 106 | 0 |
| F12 | đi ngang | 28.559 | 259 | 244 | 0 | 148 | 0 |
| F13 | giảm | 28.498 | 214 | 199 | 0 | 106 | 0 |
| F14 | đi ngang | 28.559 | 259 | 244 | 0 | 148 | 0 |
| F15 | đi ngang | 28.495 | 207 | 192 | 0 | 106 | 0 |
| F16 | đi ngang | 28.559 | 259 | 244 | 0 | 148 | 0 |
| F17 | đi ngang | 28.559 | 259 | 244 | 0 | 148 | 0 |
| F18 | tăng | 28.559 | 259 | 244 | 0 | 148 | 0 |
| F19 | đi ngang | 28.281 | 234 | 219 | 0 | 126 | 0 |
| F20 | đi ngang | 28.559 | 240 | 228 | 0 | 148 | 0 |
| F21 | đi ngang | 28.559 | 259 | 244 | 0 | 148 | 0 |
| **Tổng** | | **551.690** | **3.183** | **2.985** | **0** | **1.721** | **0** |

† Fold có mẫu held-out hợp lệ nhưng **không có mẫu train** (H1-H1:
F6 test=34, F7 val=34/test=17; H1-H4: F6 test=31, F7 val=31/test=14;
H1-H24: F6 test=11, F7 val=11, F8 train=11/val=0/test=22) nên fold
bị bỏ qua hoàn toàn — không fit, không đo, không tính vào tổng hợp.
F0–F5 khung dài: (0, 0, 0) ở cả ba tập.

- **M1-H5: số mẫu held-out khớp manifest 22/22 fold**
  (`samples_base_H5` của `gold_folds`, kiểm chứng tự động trong
  script). Số train/val M1 cũng khớp manifest, trừ **F0 train
  75.535 so với manifest 75.481 (+54)** — xem mục 1.3.
- **Held-out khung dài chỉ còn F8–F21 (H1-H1/H1-H4: 14 fold,
  56 tuần) và F9–F21 (H1-H24: 13 fold, 52 tuần).** Mốc "≥4 tuần
  held-out" vẫn thỏa về số tuần phủ, nhưng n rất nhỏ và 8 fold đầu
  mất hẳn — kết luận khung dài trên vàng thực chất dựa trên 52–56
  tuần cuối (10/2025–11/2026), không phải toàn bộ 88 tuần.
- **Trần ~259 mẫu/fold ở H1 là hệ quả của mask, không phải lỗi.**
  Cửa sổ 55 giờ của một mẫu H1 phải nằm gọn trong tuần giao dịch
  (CN 22:00 → T6 22:00 UTC, 96 giờ) nên mẫu hợp lệ chỉ rơi vào
  khoảng T4 04:00 → T6 ~21:00 mỗi tuần ≈ 65 giờ/tuần ≈ 260 mẫu/4
  tuần. Đây là "giá" của việc loại triệt để cửa sổ đóng cửa trên
  thị trường không giao dịch 24/7.

### 1.3. File vàng mở rộng giữa chừng — ảnh hưởng gì

- Trong lúc chạy, file `fixtures/xauusd_m1_multiyear.csv` được mở
  rộng từ **915.000 nến (2024-11-08 → 2026-11-30)** lên **1.830.000
  nến (2022-04-05 03:11 → 2026-11-30 00:00 UTC)**. Lần chạy này
  đọc file mở rộng (JSON ghi `data_range_utc` tương ứng; kiểm chứng
  sau chạy: 1.830.000 dòng, tăng dần nghiêm ngặt, 7.823 lỗ hổng
  >60 giây). Theo chỉ đạo của điều phối viên, **không đổi gì: vẫn
  chạy trên bộ fold vàng 2 năm** (`gold_folds` không đổi — kiểm
  chứng: neo 2024-11-08T01:13:00Z, fold cuối kết thúc
  2026-11-06T01:13:00Z, held-out M1 khớp manifest 22/22).
- Ảnh hưởng duy nhất của phần dữ liệu 2022–2024 thêm vào: các chỉ
  báo đệ quy (EMA/RSI/…) được tính trên toàn bộ chuỗi nên có lịch sử
  dài hơn trước mốc neo — chỉ làm **warmup của fold đầu đầy đủ hơn**
  (F0 train +54 mẫu so với manifest, vì 54 mẫu đầu 01:13–02:06 ngày
  08/11/2024 trước đây bị loại do chưa đủ warmup). **Không có
  look-ahead:** mọi lịch sử thêm vào đều đứng trước mẫu được đo.
  Mọi fold khác và mọi số held-out đều khớp manifest đúng như khi
  chạy trên file 2 năm.
- Mục `files.XAUUSD_MULTIYEAR` trong manifest trên đĩa vẫn mô tả
  file cũ (915.000 nến, 6.939 lỗ hổng) — manifest chưa được cập nhật
  theo file mở rộng; số liệu trong phụ lục này lấy từ **file thực tế
  đã đọc**, không lấy từ mục đó. Bộ fold mở rộng 4,6 năm
  (`gold_folds_ext`, đã xuất hiện trong manifest) thuộc về hướng
  khác, không dùng ở đây.

### 1.4. Mask hợp lệ theo timestamp — điểm kỹ thuật bắt buộc

- File vàng có lỗ hổng thời gian thật (nghỉ ngày ~62 phút, cuối
  tuần, rải rác 1–8 phút) — **không được giả định lưới 1 phút liên
  tục**. Với M1-H5 dùng thẳng `ai2_common.gold_validity_mask()`
  (lỗ hổng theo timestamp thật + cửa sổ đóng cửa Fri 22:00–Sun
  22:00 UTC), đã được smoke-test đối chiếu số mẫu với manifest.
- Với khung dài, **bắt buộc dùng mask theo timestamp, không dùng
  lookback đếm nến**: mẫu tại nến gộp k chỉ hợp lệ khi mọi nến M1
  trong cửa sổ thời gian [ts[k]−54·minutes, ts[k]+(H+1)·minutes)
  đều tồn tại (đủ số phút, khớp đúng mốc đầu/cuối) VÀ không nến nào
  rơi vào cửa sổ đóng cửa. Bài học từ smoke-test B2: lọc weekend
  kiểu đếm nến (lookback 54 nến) cho **0/218 mẫu vàng H4 hợp lệ**;
  mask timestamp cho kết quả tương đương về bản chất nhưng đúng về
  thời gian (H4 vẫn 0 — xem dưới).
- **H4 = 0 mẫu là kết quả cấu trúc, đã kiểm chứng hai lần:** tổng
  số mẫu H4 trước mask là 6.453 (H4-H1) / 6.448 (H4-H6), sau mask
  là **0**. Cửa sổ một mẫu H4 = (54+H+1)·240 phút = 9,3 ngày (H4-H1)
  — mọi cửa sổ 9,3 ngày đều cắt qua ít nhất một cuối tuần vàng đóng
  cửa, nên không mẫu nào qua được mask. **Mask không được nới lỏng
  để lấy thêm mẫu** (theo brief): H4-H1 và H4-H6 báo cáo là "không
  đo được", không gán Δ = 0.
- Tổng số mẫu hợp lệ toàn frame (trước khi chia fold): M1-H5
  1.544.891/1.829.941; H1-H1 3.461/28.244; H1-H4 3.284/28.241;
  H4-H1 **0/6.453**; H1-H24 2.134/28.221; H4-H6 **0/6.448**.
  (Mẫu M1 tính trên toàn file mở rộng, gồm cả 2022–2024 ngoài fold.)
- Caveat như B2: chỉ báo đệ quy tính trên toàn bộ chuỗi nến gộp nên
  giá trị tại k vẫn chịu ảnh hưởng suy giảm của các nến trước cửa sổ
  55 nến — ảnh hưởng nhỏ, ghi rõ. Với mẫu hợp lệ, 55 nến gần nhất
  liên tục về thời gian nên đặc trưng chủ yếu là đúng.

## 2. Phương pháp — y hệt B2, chỉ thay phần fold/mask sang vàng

- **Gộp nến:** M1 → H1 (60 phút) / H4 (240 phút), căn theo giờ UTC;
  chỉ giữ bucket đủ `minutes` nến M1 (nến đã đóng). Dữ liệu bắt đầu
  01:13 UTC nên bucket H1 đầu tiên (01:00–02:00) thiếu nến và bị loại
  — đúng quy tắc B2.
- **Đặc trưng:** 10 đặc trưng gốc (`docs/ai-model.md` mục 1.1) tính
  y nguyên công thức trên nến gộp, bằng
  `fixtures/reference/reference.py`; lag theo đơn vị nến của khung;
  warmup 55 nến của khung; mẫu đầu tiên ở chỉ số 54.
- **Nhãn:** `r = (close[k+H] − close[k]) / ATR_khung[k]`; up nếu
  `r > +thr`, down nếu `r < −thr`, còn lại sideways. Thử thr = ±0,5
  và ±1,0 ATR cho khung dài, ±0,5 cho M1; **mọi lựa chọn ngưỡng chỉ
  quyết trên validation** (mỗi fold: fit train → đo Δ trên val cho
  từng ngưỡng → chọn ngưỡng có Δ val cao nhất, hòa thì lấy ngưỡng
  nhỏ hơn).
- **Mô hình:** logreg tuyến tính 10 đặc trưng (tái dùng `train_logreg`
  của `scripts/train_ai_trend_v2.py` — Adam full-batch, lr 0,05,
  L2 1e-3, seed 42), **300 epoch như lần đo cuối của B2** (có kiểm
  chứng hội tụ từ ~epoch 200, xem báo cáo B2 mục 2).
- **Cấu hình đo:** M1-H5, H1-H1, H1-H4, H4-H1, H1-H24, H4-H6 —
  đúng 6 cấu hình B2.
- **Kỷ luật:** chia theo thời gian, không xáo trộn, không look-ahead;
  mọi lựa chọn chỉ quyết trên validation; held-out mỗi fold **chỉ đo
  một lần** cho cấu hình đã chốt (fit lại trên train+val rồi đo test).
  Deterministic, seed 42. Không API key, chỉ CSV local + manifest.
- **Poly2 / cây nhỏ:** chỉ thử nếu logreg cho Δ dương trên validation
  (gộp) — xem mục 6.
- **Thống kê:** như B2 — Δ ghép cặp + CI 95%, confusion,
  precision/recall từng lớp, gộp theo chế độ thị trường; tổng hợp Δ
  trung bình có trọng số theo n + SE gộp. **Tiêu chí đạt: Δ ≥ +3
  điểm, CI 95% không chứa 0, ≥4 tuần held-out không trùng lặp, qua
  nhiều chế độ thị trường. Không hạ chuẩn.**

## 3. Kết quả (fold vàng 2 năm, XAUUSD)

### Tổng hợp

| Cấu hình | n test | Accuracy gộp | Baseline gộp * | Δ gộp (pp) | CI 95% Δ (pp) | CI loại 0 | Fold Δ>0 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| M1-H5 | 551.690 | 0,3892 | 0,3860 | **+0,32** | [+0,19, +0,46] | True | 13/22 |
| H1-H1 | 3.183 | 0,6535 | 0,6654 | −1,19 | [−1,75, −0,64] | True | 0/14 |
| H1-H4 | 2.985 | 0,4727 | 0,5028 | −3,02 | [−4,61, −1,42] | True | 2/14 |
| H4-H1 | 0 | — | — | **không đo được** | — | — | — |
| H1-H24 | 1.721 | 0,4457 | 0,5113 | −6,56 | [−9,65, −3,48] | True | 5/13 |
| H4-H6 | 0 | — | — | **không đo được** | — | — | — |

\* Baseline gộp = trung bình có trọng số theo n của baseline từng fold
(nhất quán với Δ gộp); accuracy gộp tính tương tự từ confusion gộp.
**Kết luận tiêu chí (Δ ≥ +3pp, CI 95% không chứa 0, ≥4 tuần held-out):
không cấu hình khung dài nào đạt** — xem chi tiết từng cấu hình dưới đây.

### 3.1. XAUUSD M1-H5 (tham chiếu v1)

- Δ gộp **+0,32pp**, CI 95% [+0,19, +0,46], n=551.690, fold Δ>0: 13/22.
- Phân bổ lớp thật gộp: up 38,1% / sideways 24,8% / down 37,1%.
  Ngưỡng chọn trên val: {0.5: 22}.
- Chế độ 'tăng': Δ −0,11pp, CI 95% [−0,49, +0,27], n=73.812, 2/3 fold Δ>0.
- Chế độ 'tăng mạnh': Δ −0,69pp, CI 95% [−1,05, −0,33], n=65.124, 0/3 fold Δ>0.
- Chế độ 'giảm': Δ +0,78pp, CI 95% [−0,08, +1,64], n=28.498, 1/1 fold Δ>0.
- Chế độ 'đi ngang': Δ +0,54pp, CI 95% [+0,38, +0,70], n=384.256, 10/15 fold Δ>0.
- Confusion gộp (hàng=true, cột=pred; up/sideways/down):
  - `[146226, 0, 63987]`
  - `[89617, 1, 47110]`
  - `[136250, 2, 68497]`
  - up: precision 0,3930, recall 0,6956, support 210.213, số mẫu đoán 372.093.
  - sideways: precision 0,3333, recall 0,0000, support 136.728, số mẫu đoán 3.
  - down: precision 0,3814, recall 0,3345, support 204.749, số mẫu đoán 179.594.

| Fold | Chế độ | Ngưỡng | n_train | n_val | n | Accuracy | Baseline (lớp) | Δ (pp) | CI 95% Δ | Đoán sideways |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F0 | tăng | ±0.5 | 75.535 | 26.213 | 26.429 | 0,3704 | 0,3842 (up) | −1,38 | [−2,06, −0,70] | 0/26.429 |
| F1 | tăng | ±0.5 | 75.708 | 26.429 | 18.824 | 0,3898 | 0,3884 (up) | +0,14 | [−0,42, +0,70] | 0/18.824 |
| F2 | đi ngang | ±0.5 | 78.663 | 18.824 | 22.124 | 0,3879 | 0,3847 (up) | +0,32 | [−0,11, +0,74] | 0/22.124 |
| F3 | đi ngang | ±0.5 | 71.476 | 22.124 | 18.239 | 0,3786 | 0,3719 (up) | +0,67 | [+0,24, +1,11] | 0/18.239 |
| F4 | đi ngang | ±0.5 | 67.382 | 18.239 | 16.688 | 0,3788 | 0,3699 (down) | +0,89 | [−0,28, +2,07] | 0/16.688 |
| F5 | đi ngang | ±0.5 | 59.192 | 16.688 | 14.679 | 0,3890 | 0,3910 (up) | −0,20 | [−1,01, +0,60] | 0/14.679 |
| F6 | tăng mạnh | ±0.5 | 57.061 | 14.679 | 13.858 | 0,4042 | 0,4088 (up) | −0,46 | [−1,28, +0,36] | 0/13.858 |
| F7 | tăng mạnh | ±0.5 | 49.616 | 13.858 | 22.769 | 0,4081 | 0,4233 (up) | −1,52 | [−2,17, −0,88] | 0/22.769 |
| F8 | đi ngang | ±0.5 | 45.230 | 22.769 | 27.638 | 0,3981 | 0,3997 (up) | −0,16 | [−0,37, +0,05] | 0/27.638 |
| F9 | đi ngang | ±0.5 | 51.311 | 27.638 | 28.264 | 0,4053 | 0,4084 (up) | −0,31 | [−0,48, −0,15] | 0/28.264 |
| F10 | đi ngang | ±0.5 | 64.275 | 28.264 | 28.494 | 0,4000 | 0,3992 (up) | +0,08 | [−0,19, +0,34] | 0/28.494 |
| F11 | tăng mạnh | ±0.5 | 78.681 | 28.494 | 28.497 | 0,4231 | 0,4245 (up) | −0,14 | [−0,63, +0,34] | 0/28.497 |
| F12 | đi ngang | ±0.5 | 84.406 | 28.497 | 28.559 | 0,4114 | 0,4020 (up) | +0,95 | [+0,39, +1,50] | 0/28.559 |
| F13 | giảm | ±0.5 | 85.265 | 28.559 | 28.498 | 0,4080 | 0,4002 (down) | +0,78 | [−0,09, +1,64] | 0/28.498 |
| F14 | đi ngang | ±0.5 | 85.560 | 28.498 | 28.559 | 0,4069 | 0,3939 (up) | +1,31 | [+0,70, +1,91] | 0/28.559 |
| F15 | đi ngang | ±0.5 | 85.564 | 28.559 | 28.495 | 0,3574 | 0,3612 (down) | −0,38 | [−1,22, +0,46] | 0/28.495 |
| F16 | đi ngang | ±0.5 | 85.626 | 28.495 | 28.559 | 0,3614 | 0,3629 (down) | −0,15 | [−0,87, +0,56] | 0/28.559 |
| F17 | đi ngang | ±0.5 | 85.562 | 28.559 | 28.559 | 0,3767 | 0,3700 (down) | +0,68 | [+0,01, +1,34] | 0/28.559 |
| F18 | tăng | ±0.5 | 85.623 | 28.559 | 28.559 | 0,3690 | 0,3600 (down) | +0,90 | [+0,26, +1,55] | 0/28.559 |
| F19 | đi ngang | ±0.5 | 85.623 | 28.559 | 28.281 | 0,3742 | 0,3612 (down) | +1,30 | [+0,68, +1,93] | 0/28.281 |
| F20 | đi ngang | ±0.5 | 85.687 | 28.281 | 28.559 | 0,3827 | 0,3669 (down) | +1,58 | [+0,93, +2,23] | 3/28.559 |
| F21 | đi ngang | ±0.5 | 85.409 | 28.559 | 28.559 | 0,3837 | 0,3706 (down) | +1,31 | [+0,67, +1,95] | 0/28.559 |

- Đọc thêm: Δ dương tập trung ở các fold cuối (F12, F14, F18–F21
  đều +0,68…+1,58pp, CI loại 0), Δ âm tập trung ở các fold đầu thưa
  dữ liệu (F0 −1,38pp; F7 −1,52pp) và cả 3 fold 'tăng mạnh' đều âm
  (0/3 fold dương — mô hình H=5 trên vàng **không bắt được xu hướng
  tăng mạnh**, ngược với BTC/ETH dương ở mọi chế độ). Ngay cả khi
  chỉ lấy 15 fold 'đi ngang', Δ cũng chỉ +0,54pp — xa mốc +3.
- Lớp sideways gần như không bao giờ được đoán: 3/551.690 mẫu
  (toàn bộ ở F20) — suy biến giống hệt BTC/ETH, chỉ khác là trên
  vàng mô hình đoán up tới 67,4% số mẫu (recall up 0,696, recall
  down chỉ 0,335).

### 3.2. XAUUSD H1-H1 (1 giờ tới)

- Δ gộp **−1,19pp**, CI 95% [−1,75, −0,64], n=3.183, fold Δ>0: 0/14.
- Phân bổ lớp thật gộp: up 17,3% / sideways 66,5% / down 16,1%.
  Ngưỡng chọn trên val: {0.5: 11, 1.0: 3}.
- Chế độ 'đi ngang': Δ −1,52pp, CI 95% [−2,22, −0,82], n=2.503, 0/11 fold Δ>0.
- Chế độ 'tăng mạnh' / 'giảm' / 'tăng': Δ +0,00pp (mỗi chế độ chỉ 1
  fold, n=207/214/259; mô hình đoán toàn sideways) — không có ý
  nghĩa thống kê, chỉ ghi nhận.
- Confusion gộp (hàng=true, cột=pred; up/sideways/down):
  - `[4, 526, 21]`
  - `[7, 2055, 56]`
  - `[1, 492, 21]`
  - up: precision 0,3333, recall 0,0073, support 551, số mẫu đoán 12.
  - sideways: precision 0,6687, recall 0,9703, support 2.118, số mẫu đoán 3.073.
  - down: precision 0,2143, recall 0,0409, support 514, số mẫu đoán 98.
- **Độ nhạy (sensitivity, không thay headline):** Δ gộp âm chủ yếu
  do 2 fold đầu thưa — F8 (train chỉ 34 mẫu!) Δ −31,33pp trên n=83
  và F9 (train 51 mẫu) Δ −4,19pp trên n=215. Bỏ F8+F9, Δ gộp còn
  ≈ −0,10pp trên n=2.885, và 11/14 fold có Δ đúng 0,00 (mô hình
  không khác gì "luôn đoán sideways"). Dù tính theo cách nào, H1-H1
  trên vàng cũng không có tín hiệu dương.

| Fold | Chế độ | Ngưỡng | n_train | n_val | n | Accuracy | Baseline (lớp) | Δ (pp) | CI 95% Δ | Đoán sideways |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F8 | đi ngang | ±0.5 | 34 | 17 | 83 | 0,2892 | 0,6024 (sideways) | −31,33 | [−46,32, −16,33] | 23/83 |
| F9 | đi ngang | ±0.5 | 51 | 83 | 215 | 0,5628 | 0,6047 (sideways) | −4,19 | [−8,90, +0,53] | 183/215 |
| F10 | đi ngang | ±0.5 | 135 | 215 | 229 | 0,6550 | 0,6681 (sideways) | −1,31 | [−3,57, +0,95] | 218/229 |
| F11 | tăng mạnh | ±1.0 | 316 | 229 | 207 | 0,8502 | 0,8502 (sideways) | +0,00 | [+0,00, +0,00] | 207/207 |
| F12 | đi ngang | ±1.0 | 528 | 207 | 259 | 0,8687 | 0,8687 (sideways) | +0,00 | [+0,00, +0,00] | 259/259 |
| F13 | giảm | ±0.5 | 653 | 259 | 214 | 0,5561 | 0,5561 (sideways) | +0,00 | [+0,00, +0,00] | 214/214 |
| F14 | đi ngang | ±0.5 | 697 | 214 | 259 | 0,6448 | 0,6448 (sideways) | +0,00 | [−1,86, +1,86] | 252/259 |
| F15 | đi ngang | ±0.5 | 682 | 259 | 207 | 0,6039 | 0,6039 (sideways) | +0,00 | [+0,00, +0,00] | 207/207 |
| F16 | đi ngang | ±1.0 | 734 | 207 | 259 | 0,8417 | 0,8417 (sideways) | +0,00 | [+0,00, +0,00] | 259/259 |
| F17 | đi ngang | ±0.5 | 682 | 259 | 259 | 0,6255 | 0,6255 (sideways) | +0,00 | [+0,00, +0,00] | 259/259 |
| F18 | tăng | ±0.5 | 727 | 259 | 259 | 0,5753 | 0,5753 (sideways) | +0,00 | [+0,00, +0,00] | 259/259 |
| F19 | đi ngang | ±0.5 | 727 | 259 | 234 | 0,5940 | 0,5940 (sideways) | +0,00 | [+0,00, +0,00] | 234/234 |
| F20 | đi ngang | ±0.5 | 779 | 234 | 240 | 0,6125 | 0,6125 (sideways) | +0,00 | [+0,00, +0,00] | 240/240 |
| F21 | đi ngang | ±0.5 | 754 | 240 | 259 | 0,6100 | 0,6100 (sideways) | +0,00 | [+0,00, +0,00] | 259/259 |

### 3.3. XAUUSD H1-H4 (4 giờ tới)

- Δ gộp **−3,02pp**, CI 95% [−4,61, −1,42], n=2.985, fold Δ>0: 2/14.
- Phân bổ lớp thật gộp: up 25,9% / sideways 48,3% / down 25,9%.
  Ngưỡng chọn trên val: {1.0: 8, 0.5: 6}.
- Chế độ 'đi ngang': Δ −3,74pp, CI 95% [−5,62, −1,87], n=2.350, 2/11 fold Δ>0.
- Chế độ 'tăng mạnh': Δ −1,04pp, CI 95% [−10,53, +8,45], n=192, 0/1 fold Δ>0.
- Chế độ 'giảm' / 'tăng': Δ +0,00pp (mỗi chế độ 1 fold, n=199/244).
- Confusion gộp (hàng=true, cột=pred; up/sideways/down):
  - `[138, 419, 215]`
  - `[148, 1038, 255]`
  - `[113, 424, 235]`
  - up: precision 0,3459, recall 0,1788, support 772, số mẫu đoán 399.
  - sideways: precision 0,5518, recall 0,7203, support 1.441, số mẫu đoán 1.881.
  - down: precision 0,3333, recall 0,3044, support 772, số mẫu đoán 705.
- **Độ nhạy:** bỏ fold F8 (train chỉ 31 mẫu, Δ −54,05pp trên n=74),
  Δ gộp còn −1,72pp trên n=2.911 — vẫn âm, CI vẫn loại 0 về phía âm
  (xấp xỉ). Khác H1-H1, H1-H4 không suy biến hoàn toàn thành "luôn
  đoán sideways" (chỉ đoán sideways 63,0% số mẫu) — nhưng những lần
  đoán up/down lại **tệ hơn đoán mò**: precision up/down chỉ
  ~0,33–0,35, và fold F10 (Δ −14,02pp) cho thấy mô hình đoán hướng
  sai có hệ thống ở chân trời 4 giờ.

| Fold | Chế độ | Ngưỡng | n_train | n_val | n | Accuracy | Baseline (lớp) | Δ (pp) | CI 95% Δ | Đoán sideways |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F8 | đi ngang | ±1.0 | 31 | 14 | 74 | 0,1622 | 0,7027 (sideways) | −54,05 | [−71,41, −36,69] | 0/74 |
| F9 | đi ngang | ±0.5 | 45 | 74 | 203 | 0,4039 | 0,3596 (down) | +4,43 | [−2,85, +11,72] | 55/203 |
| F10 | đi ngang | ±0.5 | 123 | 203 | 214 | 0,2944 | 0,4346 (sideways) | −14,02 | [−24,32, −3,72] | 37/214 |
| F11 | tăng mạnh | ±0.5 | 295 | 214 | 192 | 0,3750 | 0,3854 (up) | −1,04 | [−10,53, +8,45] | 21/192 |
| F12 | đi ngang | ±0.5 | 495 | 192 | 244 | 0,3320 | 0,3648 (up) | −3,28 | [−11,07, +4,51] | 90/244 |
| F13 | giảm | ±1.0 | 617 | 244 | 199 | 0,5226 | 0,5226 (sideways) | +0,00 | [+0,00, +0,00] | 199/199 |
| F14 | đi ngang | ±1.0 | 658 | 199 | 244 | 0,6721 | 0,6680 (sideways) | +0,41 | [−2,26, +3,08] | 232/244 |
| F15 | đi ngang | ±1.0 | 643 | 244 | 192 | 0,6094 | 0,6406 (sideways) | −3,12 | [−6,64, +0,39] | 179/192 |
| F16 | đi ngang | ±0.5 | 695 | 192 | 244 | 0,3689 | 0,3770 (down) | −0,82 | [−6,16, +4,52] | 40/244 |
| F17 | đi ngang | ±1.0 | 643 | 244 | 244 | 0,6516 | 0,6516 (sideways) | +0,00 | [+0,00, +0,00] | 243/244 |
| F18 | tăng | ±1.0 | 688 | 244 | 244 | 0,5246 | 0,5246 (sideways) | +0,00 | [+0,00, +0,00] | 244/244 |
| F19 | đi ngang | ±1.0 | 688 | 244 | 219 | 0,5662 | 0,5662 (sideways) | +0,00 | [+0,00, +0,00] | 218/219 |
| F20 | đi ngang | ±1.0 | 740 | 219 | 228 | 0,5965 | 0,5965 (sideways) | +0,00 | [+0,00, +0,00] | 228/228 |
| F21 | đi ngang | ±0.5 | 715 | 228 | 244 | 0,3238 | 0,3730 (down) | −4,92 | [−13,64, +3,80] | 95/244 |

### 3.4. XAUUSD H4-H1 (4 giờ tới) — không đo được

- **0 mẫu hợp lệ trên toàn bộ 22 fold** (0/6.453 mẫu trước mask).
  Không có fold nào đủ mẫu để fit hay đo; không có Δ, không có CI,
  không có confusion. Nguyên nhân cấu trúc (mục 1.4): cửa sổ 54 nến
  H4 = 9,3 ngày, mọi cửa sổ đều cắt qua cuối tuần đóng cửa. Đây là
  kết quả "không đo được", khác với "đo được Δ = 0" (H1-H1) và khác
  với BTC/ETH (Δ −0,19/−0,14pp trên 3.674 mẫu mỗi symbol).
- Hệ quả phương pháp: với thị trường vàng (đóng cửa cuối tuần + nghỉ
  ngày), **mọi mô hình dùng lookback 54 nến H4 đều không có mẫu
  huấn luyện hợp lệ** — không chỉ B2 mà bất kỳ hướng nào dùng cửa sổ
  H4 dài tương tự cũng sẽ gặp trần này trừ khi đổi định nghĩa cửa sổ
  (đó là việc của hướng khác, không thuộc phạm vi phụ lục này).

### 3.5. XAUUSD H1-H24 (24 giờ tới, thử thêm)

- Δ gộp **−6,56pp**, CI 95% [−9,65, −3,48], n=1.721, fold Δ>0: 5/13.
- Phân bổ lớp thật gộp: up 38,5% / sideways 22,0% / down 39,5%.
  Ngưỡng chọn trên val: {1.0: 7, 0.5: 6}.
- Chế độ 'đi ngang': Δ −6,02pp, CI 95% [−9,67, −2,38], n=1.361, 3/10 fold Δ>0.
- Chế độ 'tăng mạnh': Δ +9,43pp, CI 95% [−1,57, +20,43], n=106, 1/1 fold Δ>0.
- Chế độ 'tăng': Δ +10,81pp, CI 95% [+3,50, +18,12], n=148, 1/1 fold Δ>0.
- Chế độ 'giảm': Δ −53,77pp, CI 95% [−63,67, −43,87], n=106, 0/1 fold Δ>0.
- Confusion gộp (hàng=true, cột=pred; up/sideways/down):
  - `[300, 79, 284]`
  - `[148, 86, 144]`
  - `[228, 71, 381]`
  - up: precision 0,4438, recall 0,4525, support 663, số mẫu đoán 676.
  - sideways: precision 0,3644, recall 0,2275, support 378, số mẫu đoán 236.
  - down: precision 0,4710, recall 0,5603, support 680, số mẫu đoán 809.
- **Cảnh báo về các lát cắt chế độ 1 fold:** 'tăng' +10,81pp và
  'tăng mạnh' +9,43pp nghe có vẻ tốt nhưng mỗi lát chỉ là **1 fold,
  n=148/106** — không phải bằng chứng đạt chuẩn (tiêu chí đòi hỏi
  nhiều chế độ qua ≥4 tuần; ở đây mỗi chế độ xu hướng chỉ có đúng
  4 tuần duy nhất, và 2 lát dương này bị triệt tiêu bởi lát 'giảm'
  −53,77pp trên cùng quy mô mẫu). Fold F13 ('giảm'): baseline
  0,9057 — trong tháng giảm mạnh, 90,6% nhãn 24 giờ là down ở ngưỡng
  ±0,5 ATR; mô hình chỉ đạt accuracy 0,3679, tức đoán **ngược xu
  hướng** gần như toàn bộ thời gian. Đây là bằng chứng mạnh nhất
  rằng chân trời 24 giờ không những vô dụng mà còn có hại trên vàng.

| Fold | Chế độ | Ngưỡng | n_train | n_val | n | Accuracy | Baseline (lớp) | Δ (pp) | CI 95% Δ | Đoán sideways |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F9 | đi ngang | ±1.0 | 11 | 22 | 123 | 0,3496 | 0,4309 (sideways) | −8,13 | [−23,58, +7,32] | 1/123 |
| F10 | đi ngang | ±1.0 | 47 | 123 | 118 | 0,5763 | 0,5000 (up) | +7,63 | [−7,51, +22,76] | 83/118 |
| F11 | tăng mạnh | ±1.0 | 159 | 118 | 106 | 0,4528 | 0,3585 (up) | +9,43 | [−1,57, +20,43] | 27/106 |
| F12 | đi ngang | ±1.0 | 283 | 106 | 148 | 0,3581 | 0,3716 (down) | −1,35 | [−14,23, +11,53] | 87/148 |
| F13 | giảm | ±0.5 | 387 | 148 | 106 | 0,3679 | 0,9057 (down) | −53,77 | [−63,67, −43,88] | 0/106 |
| F14 | đi ngang | ±0.5 | 412 | 106 | 148 | 0,2568 | 0,4865 (down) | −22,97 | [−30,27, −15,67] | 0/148 |
| F15 | đi ngang | ±0.5 | 400 | 148 | 106 | 0,4528 | 0,4811 (down) | −2,83 | [−8,97, +3,31] | 0/106 |
| F16 | đi ngang | ±1.0 | 442 | 106 | 148 | 0,4054 | 0,4797 (up) | −7,43 | [−18,56, +3,70] | 14/148 |
| F17 | đi ngang | ±0.5 | 400 | 148 | 148 | 0,3378 | 0,6284 (up) | −29,05 | [−41,27, −16,84] | 0/148 |
| F18 | tăng | ±1.0 | 442 | 148 | 148 | 0,5473 | 0,4392 (down) | +10,81 | [+3,50, +18,12] | 23/148 |
| F19 | đi ngang | ±0.5 | 442 | 148 | 126 | 0,5873 | 0,6270 (up) | −3,97 | [−15,53, +7,59] | 1/126 |
| F20 | đi ngang | ±1.0 | 484 | 126 | 148 | 0,4392 | 0,4054 (up) | +3,38 | [−4,24, +10,99] | 0/148 |
| F21 | đi ngang | ±0.5 | 462 | 148 | 148 | 0,6757 | 0,5946 (down) | +8,11 | [−4,00, +20,22] | 0/148 |

### 3.6. XAUUSD H4-H6 (24 giờ tới, thử thêm) — không đo được

- **0 mẫu hợp lệ trên toàn bộ 22 fold** (0/6.448 mẫu trước mask).
  Cùng nguyên nhân cấu trúc như H4-H1 (mục 1.4, 3.4). Không có Δ,
  không có CI. BTC/ETH đo được Δ −7,89/−5,81pp trên 3.564 mẫu mỗi
  symbol; trên vàng, cấu hình này thậm chí không thể đo.

## 4. So sánh trực tiếp vàng vs BTC/ETH (cùng cấu hình B2)

### 4.1. Δ gộp

| Cấu hình | Vàng Δ (pp) | Vàng CI 95% | Vàng n | BTC Δ (pp) | ETH Δ (pp) | Vàng − BTC |
| --- | --- | --- | --- | --- | --- | --- |
| M1-H5 | +0,32 | [+0,19, +0,46] | 551.690 | +1,00 | +1,69 | −0,68pp |
| H1-H1 | −1,19 | [−1,75, −0,64] | 3.183 | 0,00 | 0,00 | −1,19pp |
| H1-H4 | −3,02 | [−4,61, −1,42] | 2.985 | −0,59 | −0,62 | −2,43pp |
| H4-H1 | không đo được | — | 0 | −0,19 | −0,14 | — |
| H1-H24 | −6,56 | [−9,65, −3,48] | 1.721 | −6,73 | −4,84 | +0,17pp |
| H4-H6 | không đo được | — | 0 | −7,89 | −5,81 | — |

- **Vàng tệ hơn ở mọi cấu hình đo được, trừ H1-H24** (vàng −6,56pp
  ≈ BTC −6,73pp — cùng tệ như nhau ở chân trời 24 giờ).
- **M1-H5:** vàng +0,32pp yếu hơn hẳn BTC +1,00pp và ETH +1,69pp;
  CI vàng không giao với CI BTC — khác biệt có ý nghĩa thống kê.
  Tín hiệu H=5 của v1 trên vàng (40,7% accuracy tuyệt đối trong
  vòng 1, trên 45 ngày) khi đo lại trên 88 tuần walk-forward cũng
  chỉ còn Δ +0,32pp — vẫn dương nhưng rất yếu, và không đồng đều
  (âm ở cả 3 fold 'tăng mạnh').
- **H1-H1:** BTC/ETH Δ đúng 0,00 (suy biến thuần túy thành "luôn
  đoán sideways"); vàng Δ −1,19pp, CI loại 0 về phía âm — trên vàng,
  mô hình H1-H1 không chỉ suy biến mà còn **chủ động làm tệ hơn
  baseline** ở các fold đầu thưa (F8/F9); ở các fold sau nó cũng
  suy biến y hệt BTC/ETH (11/14 fold Δ đúng 0,00).
- **H1-H4:** vàng −3,02pp, tệ gấp ~5 lần BTC (−0,59pp) / ETH
  (−0,62pp); CI không giao nhau. Đây là cấu hình khung dài duy nhất
  mà vàng khác biệt rõ rệt theo hướng xấu hơn.
- **H4:** BTC/ETH đo được (n=3.674 mỗi symbol, Δ ≈ −0,15pp);
  vàng không đo được — khác biệt này không phải về kỹ năng mô hình
  mà về **cấu trúc thị trường** (vàng đóng cửa cuối tuần, crypto
  giao dịch 24/7). Không thể kết luận "H4 trên vàng tệ hơn hay tốt
  hơn crypto" — chỉ kết luận được "phương pháp B2 không áp dụng
  được cho H4 trên vàng".

### 4.2. Ảo giác baseline tái lập trên vàng

- Accuracy tuyệt đối H1-H1 trên vàng là 0,6535 — cao hơn hẳn M1-H5
  (0,3892) — nhưng baseline cùng fold cũng là 0,6654, vì lớp
  sideways chiếm 66,5% nhãn H1-H1. Δ = −1,19pp. Ai chỉ nhìn accuracy
  tuyệt đối sẽ kết luận sai rằng "H1 tốt hơn M1", đúng như vòng 1
  và B2 trên BTC/ETH đã cảnh báo.
- Ngược lại ở H1-H24: accuracy tuyệt đối 0,4457 cao hơn M1-H5
  (0,3892) nhưng baseline 0,5113 còn cao hơn — Δ −6,56pp.

### 4.3. Cơ chế suy biến — giống BTC/ETH, thêm một biến thể vàng

- **H1-H1:** suy biến y hệt BTC/ETH — đoán sideways 96,5% số mẫu
  (3.073/3.183); lớp up gần như không bao giờ được đoán (recall
  0,0073; 12 mẫu đoán up trên 551 mẫu up thật).
- **M1-H5:** suy biến theo hướng ngược lại — lớp sideways gần như
  không bao giờ được đoán (3/551.690 mẫu), mô hình chỉ phân biệt
  up/down; giống hệt BTC/ETH (0/886.930 mỗi symbol).
- **H1-H4:** suy biến một phần — đoán sideways 63,0%, nhưng các lần
  đoán up/down có precision chỉ ~0,33–0,35 (tệ hơn đoán mò có trọng
  số). Trên BTC/ETH, H1-H4 cũng đoán sideways 92–93% số mẫu; trên
  vàng nó "dám" đoán hướng nhiều hơn và đoán sai nhiều hơn.
- **H1-H24:** không suy biến thành một lớp duy nhất (đoán up 39,3% /
  sideways 13,7% / down 47,0%) nhưng precision/recall đều ~0,36–0,56
  và Δ âm sâu — mô hình có "ý kiến" về hướng 24 giờ tới nhưng ý
  kiến đó ngược với thực tế, nhất là trong tháng giảm (F13).

## 5. Vàng có đổi kết luận của B2 không — và vì sao

**Không. Vàng củng cố kết luận của B2, và còn làm nó mạnh hơn ở hai
điểm.**

1. **Không khung dài nào hơn M1-H5 trên vàng.** Trên cả ba symbol,
   thứ tự là M1-H5 > H1-H1 ≥ H4-H1 > H1-H4 > H1-H24 > H4-H6 (vàng:
   H4 không đo được nên đứng ngoài bảng). Không có ngoại lệ nào trên
   vàng: cấu hình khung dài tốt nhất (H1-H1, −1,19pp) vẫn kém tham
   chiếu M1-H5 (+0,32pp) tới 1,51pp, CI không giao nhau.
2. **Vàng tệ hơn crypto ở khung dài, không tốt hơn.** Nếu vàng có
   tính xu hướng dài hạn "dễ đoán" hơn (vàng tăng mạnh 2025–2026),
   H1/H4 đã phải thắng — thực tế ngược lại: H1-H4 vàng −3,02pp so
   với −0,59/−0,62pp trên crypto; H1-H1 vàng âm có ý nghĩa trong
   khi crypto đúng 0. Giả thuyết "khung dài hợp với vàng hơn vì vàng
   có xu hướng" **bị bác bỏ** bởi chính các fold 'tăng mạnh' (M1-H5
   Δ −0,69pp, 0/3 fold dương).
3. **H4 không đo được là bằng chứng âm độc lập.** Trên crypto, H4
   đo được và Δ ≈ 0/âm nhẹ. Trên vàng, cùng một phương pháp không
   tạo ra nổi một mẫu huấn luyện hợp lệ — nghĩa là ngay cả khi H4
   có kỹ năng (không bằng chứng nào cho thấy vậy), sản phẩm cũng
   không thể huấn luyện/đánh giá nó bằng quy trình B2 trên dữ liệu
   vàng hiện có.
4. **Chân trời 24 giờ tệ hơn đoán mò trên cả ba symbol.** Vàng
   −6,56pp, BTC −6,73pp, ETH −4,84pp — cùng dấu, cùng độ lớn, CI
   đều loại 0 về phía âm. Đây là kết luận xuyên symbol, không phải
   đặc thù crypto.

## 6. Poly2 / cây — cổng validation đóng

- Δ validation gộp (mọi ngưỡng, mọi fold, logreg): H1-H1 **−2,24pp**,
  H1-H4 **−3,70pp**, H1-H24 **−9,59pp** — đều âm. Theo quy tắc B2,
  **không mở poly2/cây** cho bất kỳ cấu hình khung dài nào trên vàng.
  (H4 không có cả mẫu validation để mở cổng.)
- Lưu ý: Δ validation âm sâu hơn Δ test ở H1-H1 (−2,24 so với
  −1,19) — validation đã báo trước khung dài không có tín hiệu; việc
  chọn ngưỡng trên validation trong trường hợp này chỉ là "chọn cái
  ít tệ nhất" (H1-H1 chọn ±0,5 ở 11/14 fold, ±1,0 ở 3 fold), không
  phải chọn tín hiệu thật.

## 7. Đề xuất sản phẩm

**Không đề xuất thêm chỉ báo chân trời dài nào.**

- Không cấu hình khung dài nào đạt tiêu chí (Δ ≥ +3pp, CI không
  chứa 0, ≥4 tuần held-out, nhiều chế độ). Cấu hình tốt nhất
  (H1-H1) có Δ âm có ý nghĩa thống kê; H4 không đo được; H1-H24 âm
  sâu.
- **Giữ H=5 (v1) làm chỉ báo duy nhất**, với lưu ý trung thực rằng
  trên vàng, Δ của H=5 khi đo trên 88 tuần walk-forward chỉ còn
  **+0,32pp** (yếu hơn nhiều so với BTC +1,00pp / ETH +1,69pp) —
  đây là số đo tham chiếu, không phải đề xuất thay đổi sản phẩm.
  Việc H=5 trên vàng có nên hiển thị/không, và với nhãn nào, thuộc
  về quyết định tích hợp chung của vòng 2 (ngưỡng 80% / Δ ≥+3),
  không thuộc phạm vi phụ lục này.
- Nếu hướng khác muốn thử khung dài trên vàng trong tương lai, rào
  cản đầu tiên không phải là mô hình mà là **cửa sổ lookback**:
  bất kỳ phương pháp nào đòi 54 nến H4 liên tục không cắt cuối tuần
  đều sẽ có 0 mẫu; cần đổi định nghĩa cửa sổ/đặc trưng trước khi
  bàn tới mô hình.

## 8. Tái tạo

```bash
# Từ repo root (nhánh v2-p1-nen-tang-pro, không đổi nhánh):
python3 scripts/train_ai_trend_v3_long_gold.py
# -> docs/ai-improvement-v2-long-results-gold.json
# Log lần chạy này: đã xóa sau khi đối chiếu xong (các số trong báo
# cáo này lấy trực tiếp từ JSON; JSON là bằng chứng chính).
```

- Script: `scripts/train_ai_trend_v3_long_gold.py` — tái dùng
  `train_ai_trend_v3_long.py` (B2) + `ai2_common.py`
  (`get_gold_folds`, `gold_validity_mask`,
  `gold_fold_sample_masks`); chỉ thay phần load fold/mask sang
  timestamp và thêm mask timestamp cho khung dài + confusion gộp.
- Dữ liệu đọc lúc chạy: `fixtures/xauusd_m1_multiyear.csv`
  (1.830.000 nến, 2022-04-05 → 2026-11-30 UTC — file mở rộng, xem
  mục 1.3) + `fixtures/ai2_manifest.json` (`gold_folds`, 22 fold).
- Tham số: seed 42, epochs 300, L2 1e-3 — như lần đo cuối của B2.
- Kiểm chứng nội bộ trong script: held-out M1-H5 khớp manifest
  22/22 fold; train/val M1 khớp manifest trừ F0 train +54 (mục 1.3).
- **Sửa sau chạy (không ảnh hưởng số đo):** trường
  `pooled_confusion.baseline_majority_pooled_counts` trong JSON ban
  đầu tính nhầm (lấy max ô confusion thay vì tỷ lệ lớp thật phổ biến
  nhất); đã sửa bằng tính toán lại từ confusion gộp đã lưu + thêm
  `accuracy_weighted` / `baseline_majority_weighted`. Mọi Δ, CI,
  accuracy, confusion trong báo cáo này đều lấy từ các trường không
  bị ảnh hưởng (fold rows, `pooled()`), và đã đối chiếu lại với log
  chạy. Script cũng đã sửa hàm tương ứng để lần chạy sau không lặp
  lại lỗi này.
- Hạn chế đã biết (ghi rõ, không giấu):
  - Khung dài chỉ đo được trên 13–14 fold cuối (52–56 tuần), không
    phải toàn bộ 88 tuần; 8 fold đầu mất hẳn do dữ liệu thưa + mask.
  - Train ở các fold đầu khung dài rất nhỏ (H1-H1 F8: 34 mẫu;
    H1-H4 F8: 31 mẫu; H1-H24 F9: 11 mẫu) — các fold này làm nhiễu Δ
    gộp; đã báo cáo độ nhạy ở mục 3.2/3.3.
  - Lát cắt chế độ 'tăng'/'tăng mạnh'/'giảm' ở khung dài mỗi lát chỉ
    1 fold (n≈106–259) — không đủ để kết luận theo chế độ; chỉ dùng
    lát 'đi ngang' (10–11 fold) làm bằng chứng chế độ.
  - Chỉ báo đệ quy chịu ảnh hưởng suy giảm của nến trước cửa sổ
    55 nến (mục 1.4); 24 ngày cuối dữ liệu (06–30/11/2026) nằm ngoài
    fold cuối, không dùng.
  - Kết quả là bằng chứng cửa sổ 2 năm; bằng chứng 4,6 năm thuộc về
    bộ fold mở rộng (`gold_folds_ext`, hướng B1).
