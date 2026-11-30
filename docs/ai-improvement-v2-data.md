# Vòng cải thiện AI 2 — Bước A: Dữ liệu nhiều năm + Walk-forward

Ngày: 2026-11-30. Người làm: agent Bước A (Dữ liệu).
Đầu vào bắt buộc cho 3 agent thử nghiệm song song B1/B2/B3.
Manifest dùng chung: `fixtures/ai2_manifest.json`.
Module dùng chung: `scripts/ai2_common.py`.

## 1. File dữ liệu

| File | Symbol | Nến M1 | Khoảng thời gian (UTC) | Nguồn |
|---|---|---|---|---|
| `fixtures/btcusdt_m1_2y.csv` | BTCUSDT | 1.051.200 | 2024-11-30 00:00 → 2026-11-29 23:59 | Binance public REST (mirror `data-api.binance.vision`), không key |
| `fixtures/ethusdt_m1_2y.csv` | ETHUSDT | 1.051.200 | 2024-11-30 00:00 → 2026-11-29 23:59 | Binance public REST, không key |
| `fixtures/xauusd_m1_45d.csv` (đã có) | XAUUSD | 65.623 | 2026-10-15 00:00 → 2026-11-29 13:42 | Twelve Data (file có sẵn) |
| `fixtures/xauusd_m1_multiyear.csv` (**Bước A-vàng + mở rộng + đầy đủ, 2026-11-30 — DỮ LIỆU CHÍNH cho vàng, ĐẦY ĐỦ — CUỐI CÙNG**) | XAUUSD | 2.530.315 | 2020-04-06 06:40 → 2026-11-30 00:00 | Twelve Data, tải qua `scripts/ai2_download_xauusd.py` (lượt 1: 183 chunk, dừng sớm do mạng timeout ở trang 184; lượt 2 resume: trang 184–366; lượt 3 resume: trang 367–507, chạm ĐẦU dữ liệu ở trang 507 — Twelve Data không có XAU/USD M1 trước 2020-04-06, xem mục 5) |

Định dạng cả 4 file: `ts,open,high,low,close,volume`, `ts` = epoch ms UTC.
Mục tiêu ≥2 năm ĐẠT ĐƯỢC: đúng 730 ngày = 104 tuần = 1.051.200 nến/symbol.

Giá đóng cửa đầu/cuối 2 năm (để thấy xu hướng toàn kỳ, không phải kết luận
mô hình): BTC 97.428,47 → 60.013,02 USDT (−38%); ETH 3.591,70 → 1.656,21
USDT (−54%). Toàn kỳ là thị trường giảm mạnh, nhưng các held-out 4 tuần
bên trong vẫn đủ cả 3 chế độ (mục 3).

### Cách tải (tái tạo)

```bash
python3 scripts/ai2_download.py --symbol BTCUSDT --start 2024-11-30 --end 2026-11-29
python3 scripts/ai2_download.py --symbol ETHUSDT --start 2024-11-30 --end 2026-11-29
python3 scripts/ai2_build_manifest.py   # sinh fixtures/ai2_manifest.json
```

Vàng nhiều năm (Bước A-vàng, 2026-11-30 — file đã có sẵn, không tải lại,
không cần key):

```bash
python3 scripts/ai2_verify_gold.py          # kiểm tra file + phân loại lỗ hổng
python3 scripts/ai2_build_gold_manifest.py  # xây gold folds, cập nhật manifest

Vàng mở rộng 4,6 năm (cùng ngày 2026-11-30 — file đã có sẵn, không tải lại,
không cần key; ghi vào key MỚI `gold_folds_ext`, KHÔNG sửa `gold_folds`):

```bash
python3 scripts/ai2_verify_gold_ext.py        # kiểm tra file 4,6 năm + phân loại lỗ hổng (ghi file verification MỚI, không ghi đè file 2 năm)
python3 scripts/ai2_build_gold_manifest_ext.py  # xây gold folds mở rộng, cập nhật manifest
python3 scripts/ai2_smoke_gold_ext.py         # smoke test: 39/39 PASS (fold đầu/cuối, mask, gold_folds cũ không đổi)
```

Vàng đầy đủ 6,6 năm — BỘ CUỐI CÙNG (cùng ngày 2026-11-30 — file đã có
sẵn, không tải lại, không cần key; ghi vào key MỚI `gold_folds_full`,
KHÔNG sửa `gold_folds` hay `gold_folds_ext`):

```bash
python3 scripts/ai2_verify_gold_full.py        # kiểm tra file 6,6 năm + phân loại lỗ hổng (ghi file verification MỚI, không ghi đè file 2 năm/4,6 năm)
python3 scripts/ai2_build_gold_manifest_full.py  # xây gold folds đầy đủ, cập nhật manifest
python3 scripts/ai2_smoke_gold_full.py         # smoke test: 48/48 PASS (fold đầu/cuối, mask, gold_folds + gold_folds_ext cũ không đổi)
```
```

Tải vàng gốc (đã HOÀN TẤT 2026-11-30 — KHÔNG tải tiếp được nữa):
`python3 scripts/ai2_download_xauusd.py` đã chạy lượt 3 resume tới trang
507 và chạm ĐẦU dữ liệu Twelve Data (2020-04-06 06:40 UTC, chỉ 315 nến
ở trang cuối; tháng 01–03/2020 đã kiểm chứng là không có dữ liệu).
File 2.530.315 nến là toàn bộ lịch sử XAU/USD M1 có thể có — không còn
mốc mở rộng nào. Key Twelve Data KHÔNG lưu ở đâu (xem mục 5).

Downloader chia 105 chunk × 7 ngày, 10 worker song song, mỗi request tối
đa 1000 nến, phân trang theo thời gian (theo mẫu `scripts/train_ai_trend.py`).
Thời gian thực tế: ~4,5 phút/symbol (~2,2 s/request). Retry 3 lần/backoff
2-4-8 s; chunk nào lỗi sau 3 lần thì dừng và báo lỗi, không bịa dữ liệu
lấp đầy. 104 nến trùng lặp ở biên chunk (do `endTime` inclusive của
Binance) đã được khử trùng khi gộp. Binance còn trả thêm 1 nến tại mốc
2026-11-30 00:00 (ngoài khoảng yêu cầu) — đã cắt bỏ, file đúng
2024-11-30 00:00 → 2026-11-29 23:59.

### Sự cố khi tải (ghi trung thực)

Lần tải đầu bị gián đoạn bởi một lần restart runtime (khoảng 03:12 UTC):
chunk tạm trong `/tmp` bị xóa, file `ethusdt_m1_2y.csv` đang gộp dở bị cắt
ngang và lẫn byte null (473.286 dòng, không dùng được), file BTC chưa kịp
ghi. Đã sửa downloader: chunk lưu trong repo (`fixtures/.ai2_chunks`,
tự xóa sau khi gộp xong, resume được qua restart), file đích ghi ra
`.tmp.csv` rồi mới đổi tên (không để lại file dở). Tải lại lần 2 thành
công cả hai symbol, 0 gap. Không mất mát dữ liệu nào khác; không chạm
vào cây làm việc đang bẩn của nhóm khác.

## 2. Kiểm tra chất lượng dữ liệu

| Kiểm tra | BTC 2y | ETH 2y | Vàng 45d |
|---|---|---|---|
| Khoảng trống từng phút (gap) | 0 | 0 | 0 |
| Chuỗi giá đóng KHÔNG ĐỔI ≥60 phút (dấu hiệu filler) | 0 | 0 | 0 * |
| OHLC hợp lệ (low ≤ min(open,close), high ≥ max(open,close), volume ≥ 0) | đạt, toàn bộ | đạt, toàn bộ | (file có sẵn, không kiểm lại toàn bộ) |

\* Vàng: kiểm tra đóng-băng theo **giá đóng** không tìm thấy chuỗi nào
≥60 phút — vì nến filler cuối tuần vẫn có giá đóng nhích nhẹ (hiện tượng
đóng băng ghi trong v2 là ở giá **mở** + biên độ co hẹp ~15 lần). Vì vậy
việc loại nến filler vàng vẫn dựa trên **quy tắc lịch** (mục 4), không
dựa trên kiểm tra đóng băng.

BTC/ETH giao dịch 24/7 nên không có filler cuối tuần; kiểm tra đóng băng
≥60 phút trên cả hai đều cho 0 chuỗi — không phát hiện bất thường nào.

## 3. Chia walk-forward dùng chung (22 fold)

Định nghĩa (ghi trong manifest, neo theo lưới M1 bắt đầu 2024-11-30 00:00 UTC):

- Mỗi fold = **12 tuần train + 4 tuần validation + 4 tuần held-out**,
  bước nhảy 4 tuần (rolling, không mở rộng).
- Fold k (k = 0..21): train bắt đầu tuần 4k, val tuần 4k+12, held-out tuần
  4k+16, fold kết thúc tuần 4k+20.
- **22 fold, held-out không trùng lặp, tổng 88 tuần held-out** — vượt xa
  yêu cầu tối thiểu (≥4 tuần held-out, nhiều chế độ thị trường).
- 2 ngày cuối dữ liệu (28–29/11/2026) nằm ngoài fold cuối (kết thúc
  2026-11-28 00:00 UTC), không dùng.
- Số mẫu (bộ cơ bản, H=5) mỗi fold, giống nhau cho BTC và ETH:
  train 120.955 (fold 0: 120.901 do warmup ở đầu dữ liệu), val 40.315,
  held-out 40.315. Tổng mẫu held-out: **886.930/symbol**.
  Với cổng kiểm chứng R7 (held-out cần n ≥ 100 mẫu được dự báo), mỗi
  fold thừa sức: 40.315 mẫu/fold.

### Chế độ thị trường từng held-out

Quy tắc (đơn giản, kiểm chứng được, ghi trong manifest + docstring
`ai2_common.classify_regime`):

- `ret = ln(close_cuối / close_đầu)` trên held-out; `sigma_d` = độ lệch
  chuẩn lợi nhuận log **ngày** trong held-out;
  `z = ret / (sigma_d × √28 ngày)`.
- |z| ≥ 2 → xu hướng mạnh; 1 ≤ |z| < 2 → xu hướng; |z| < 1 → đi ngang
  (dấu = chiều tăng/giảm).
- Biến động: `atr_pct = ATR_tb / close_tb × 100`; "cao" nếu > trung vị
  `atr_pct` của các held-out cùng symbol, ngược lại "thấp".

Phân bố 44 held-out (22 fold × 2 symbol):

| Symbol | Đi ngang | Tăng | Giảm | Tăng/giảm mạnh | Biến động cao / thấp |
|---|---|---|---|---|---|
| BTC | 13 | 4 | 5 | 0 | 11 / 11 |
| ETH | 14 | 3 | 5 | 0 | 11 / 11 |

Ba chế độ đều có mặt ở cả hai symbol, cả biến động cao lẫn thấp — đạt
yêu cầu "nhiều chế độ, không chỉ một xu hướng giảm". Không có held-out
nào đạt |z| ≥ 2 ("mạnh"): với biến động ngày lớn của crypto, xu hướng
4 tuần hiếm khi vượt 2 lần độ lệch chuẩn kỳ vọng — đây là kết quả đo,
không phải lỗi phân loại. Bảng đầy đủ (ngày, ret%, z, ATR%, biến động)
xem `fixtures/ai2_manifest.json` → `folds[].regime`.

### Walk-forward VÀNG (22 fold, mới 2026-11-30 — Bước A-vàng)

Cùng giao thức (12 tuần train + 4 tuần val + 4 tuần held-out, bước nhảy
4 tuần, rolling) nhưng **neo theo timestamp** (mốc = nến đầu tiên của
file vàng nhiều năm, 2024-11-08 01:13 UTC) vì file vàng có lỗ hổng nên
không có lưới M1 chung. Ranh giới fold là `*_ts` (epoch ms) +
`*_utc`, xem `fixtures/ai2_manifest.json` → `gold_folds`. Chia mẫu bằng
`ai2_common.gold_fold_sample_masks()` (theo timestamp), không dùng
`fold_sample_masks()` (theo chỉ số lưới).

- **22 fold, held-out không trùng lặp, tổng 88 tuần held-out** — đạt
  yêu cầu tối thiểu (≥4 tuần) như BTC/ETH.
- Số mẫu (bộ cơ bản, H=5) mỗi fold KHÔNG giống nhau như BTC/ETH, vì
  số mẫu hợp lệ phụ thuộc vào lỗ hổng + nến filler cuối tuần trong
  từng cửa sổ: train 45.230–85.687, val 13.858–28.559, held-out
  13.858–28.559. Tổng mẫu held-out vàng: **551.690** (train tổng
  1.628.401, val tổng 549.344). Với cổng kiểm chứng R7 (held-out cần
  n ≥ 100 mẫu được dự báo), fold thưa nhất (fold 6, held-out 13.858
  mẫu) vẫn thừa sức.
- Fold cuối kết thúc 2026-11-06 01:13 UTC; ~24 ngày cuối dữ liệu
  (06–30/11/2026) nằm ngoài fold cuối, không dùng.
- Số nến held-out thực tế ít hơn 40.320 phút danh nghĩa ở các fold đầu
  (thiếu tới 18.006 nến ở fold 1, do lỗ cuối tuần + ngừng feed
  14–17/04/2025); từ fold 16 trở đi gần như đủ 40.320 nến (thiếu 0–16).

Phân bố chế độ 22 held-out vàng: đi ngang 15, tăng 3, **tăng mạnh 3**
(fold 6: +9,3%, z 2,83; fold 7: +10,0%, z 2,46; fold 11: +22,8%,
z 2,52 — đợt tăng mạnh tháng 01/2026), giảm 1 (fold 13: −15,1%,
z −1,75), giảm mạnh 0; biến động cao 11 / thấp 11. Trung vị ATR% các
held-out vàng: 0,0318 (thấp hơn BTC 0,0492 và ETH 0,0911 — vàng biến
động theo ATR% thấp hơn crypto, đúng kỳ vọng).

Chế độ thị trường tính bằng `ai2_common.classify_regime_gold()` — cùng
ngưỡng z-score như BTC/ETH, nhưng giá đóng ngày lấy theo **timestamp
thật** (nến cuối trước mỗi mốc 00:00 UTC), vì chỉ số [1439::1440]
không còn là 1 ngày trên dữ liệu có lỗ hổng.

Bảng đầy đủ (số mẫu bộ cơ bản H=5; "Loại held-out" = tổng / chỉ-lỗ-hổng
/ chỉ-filler-cuối-tuần / cả-hai):

| Fold | Held-out (UTC) | Chế độ | ret% | z | ATR% | Biến động | Train | Val | Held-out | Loại held-out |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 | 2025-02-28 → 2025-03-28 | tăng | 6,41 | 1,90 | 0,0266 | thấp | 75.481 | 26.213 | 26.429 | 1.180 / 1.180 / 0 / 0 |
| 1 | 2025-03-28 → 2025-04-25 | tăng | 9,80 | 1,16 | 0,0544 | cao | 75.708 | 26.429 | 18.824 | 3.485 / 3.424 / 0 / 61 |
| 2 | 2025-04-25 → 2025-05-23 | đi ngang | −1,73 | −0,27 | 0,0440 | cao | 78.663 | 18.824 | 22.124 | 7.710 / 4.985 / 0 / 2.725 |
| 3 | 2025-05-23 → 2025-06-20 | đi ngang | 1,73 | 0,35 | 0,0350 | cao | 71.476 | 22.124 | 18.239 | 9.311 / 7.126 / 0 / 2.185 |
| 4 | 2025-06-20 → 2025-07-18 | đi ngang | −0,64 | −0,20 | 0,0314 | thấp | 67.382 | 18.239 | 16.688 | 12.178 / 9.986 / 47 / 2.145 |
| 5 | 2025-07-18 → 2025-08-15 | đi ngang | −0,30 | −0,08 | 0,0163 | thấp | 59.192 | 16.688 | 14.679 | 16.715 / 13.101 / 295 / 3.319 |
| 6 | 2025-08-15 → 2025-09-12 | tăng mạnh | 9,30 | 2,83 | 0,0140 | thấp | 57.061 | 14.679 | 13.858 | 17.444 / 13.668 / 575 / 3.201 |
| 7 | 2025-09-12 → 2025-10-10 | tăng mạnh | 9,99 | 2,46 | 0,0210 | thấp | 49.616 | 13.858 | 22.769 | 9.509 / 5.626 / 536 / 3.347 |
| 8 | 2025-10-10 → 2025-11-07 | đi ngang | −0,17 | −0,02 | 0,0504 | cao | 45.230 | 22.769 | 27.638 | 4.642 / 845 / 2.142 / 1.655 |
| 9 | 2025-11-07 → 2025-12-05 | đi ngang | 5,05 | 0,98 | 0,0239 | thấp | 51.311 | 27.638 | 28.264 | 5.643 / 236 / 4.292 / 1.115 |
| 10 | 2025-12-05 → 2026-01-02 | đi ngang | 3,62 | 0,66 | 0,0193 | thấp | 64.275 | 28.264 | 28.494 | 6.055 / 59 / 5.760 / 236 |
| 11 | 2026-01-02 → 2026-01-30 | tăng mạnh | 22,76 | 2,52 | 0,0254 | thấp | 78.681 | 28.494 | 28.497 | 10.363 / 59 / 10.127 / 177 |
| 12 | 2026-01-30 → 2026-02-27 | đi ngang | −3,08 | −0,21 | 0,0430 | cao | 84.406 | 28.497 | 28.559 | 11.736 / 0 / 11.559 / 177 |
| 13 | 2026-02-27 → 2026-03-27 | giảm | −15,07 | −1,75 | 0,0364 | cao | 85.265 | 28.559 | 28.498 | 11.783 / 59 / 11.484 / 240 |
| 14 | 2026-03-27 → 2026-04-24 | đi ngang | 7,08 | 0,77 | 0,0260 | thấp | 85.560 | 28.498 | 28.559 | 11.741 / 0 / 11.623 / 118 |
| 15 | 2026-04-24 → 2026-05-22 | đi ngang | −3,86 | −0,64 | 0,0340 | cao | 85.564 | 28.559 | 28.495 | 11.817 / 61 / 11.756 / 0 |
| 16 | 2026-05-22 → 2026-06-19 | đi ngang | −7,55 | −0,95 | 0,0360 | cao | 85.626 | 28.495 | 28.559 | 11.756 / 0 / 11.756 / 0 |
| 17 | 2026-06-19 → 2026-07-17 | đi ngang | −4,71 | −0,79 | 0,0357 | cao | 85.562 | 28.559 | 28.559 | 11.756 / 0 / 11.756 / 0 |
| 18 | 2026-07-17 → 2026-08-14 | tăng | 8,27 | 1,11 | 0,0312 | thấp | 85.623 | 28.559 | 28.559 | 11.756 / 0 / 11.756 / 0 |
| 19 | 2026-08-14 → 2026-09-11 | đi ngang | 0,30 | 0,04 | 0,0336 | cao | 85.623 | 28.559 | 28.281 | 12.018 / 262 / 11.756 / 0 |
| 20 | 2026-09-11 → 2026-10-09 | đi ngang | −4,32 | −0,86 | 0,0322 | cao | 85.687 | 28.281 | 28.559 | 11.756 / 0 / 11.756 / 0 |
| 21 | 2026-10-09 → 2026-11-06 | đi ngang | −1,44 | −0,23 | 0,0308 | thấp | 85.409 | 28.559 | 28.559 | 11.755 / 0 / 11.696 / 59 |

Tổng số mẫu bị loại trong các fold vàng (bộ cơ bản H=5): train 570.999,
val 211.534, held-out 222.109 (trong đó held-out: chỉ-lỗ-hổng 60.677,
chỉ-filler-cuối-tuần 140.672, cả-hai 20.760). Chi tiết từng fold xem
`gold_folds[].excluded_base_H5` trong manifest.

### Walk-forward VÀNG MỞ RỘNG (56 fold, mới 2026-11-30 — Bước A-vàng-ext)

Cùng giao thức (12 tuần train + 4 tuần val + 4 tuần held-out, bước nhảy
4 tuần, rolling) nhưng **neo theo timestamp mốc mới = nến đầu tiên của
file mở rộng, 2022-04-05 03:11 UTC**. Xem `fixtures/ai2_manifest.json` →
`gold_folds_ext`; lấy qua `ai2_common.get_gold_folds_ext()`; chia mẫu
bằng `ai2_common.gold_fold_sample_masks()` (theo timestamp).

- **56 fold, held-out không trùng lặp, tổng 224 tuần held-out** (gấp
  ~2,5 lần bộ 22 fold 2 năm).
- Số mẫu (bộ cơ bản, H=5) mỗi fold: train 45.353–85.687, val
  12.692–28.559, held-out 12.692–28.559. Tổng mẫu held-out:
  **1.421.687** (train tổng 4.243.113, val tổng 1.419.386). Fold thưa
  nhất là fold 39 (held-out 12.692 mẫu, 22/07–19/08/2025 — vùng lỗ
  rải rác + filler cuối tuần dày nhất) vẫn thừa xa cổng R7 (n ≥ 100).
- Fold cuối kết thúc 2026-11-10 03:11 UTC; ~20 ngày cuối dữ liệu
  (10–30/11/2026) nằm ngoài fold cuối, không dùng.
- Số nến held-out thực tế ít hơn 40.320 phút danh nghĩa ở các fold
  tới 04/2025 (thiếu 12.707–17.502 nến — cuối tuần là lỗ thật nên
  không có nến; thiếu nhiều nhất ở fold 35, 17.502 nến, do held-out
  01–29/04/2025 chứa cả ngừng feed 14–17/04/2025); các fold 36–44
  thiếu 5.761–12.519 nến (cuối tuần bắt đầu có nến một phần); các
  fold 45–55 (held-out 2026) gần như đủ 40.320 nến (thiếu 0–34).
- **CẢNH BÁO TRÙNG LẶP:** ranh giới bộ mở rộng LỆCH so với bộ 22 fold
  2 năm (mốc neo khác: 03:11 thứ 3 2022-04-05 thay vì 01:13 thứ 6
  2024-11-08), nên held-out hai bộ TRÙNG NHAU MỘT PHẦN theo thời gian
  từ 11/2024 trở đi. **KHÔNG cộng dồn kết quả hai bộ, KHÔNG dùng
  chung làm hai lần đo độc lập** — chọn MỘT bộ cho mỗi báo cáo và ghi
  rõ bộ nào. Bộ mở rộng từng là bộ chính cho vàng — nay đã có bộ đầy
  đủ 82 fold 6,6 năm (mục dưới), bộ đầy đủ mới là bộ chính; bộ mở rộng
  chỉ còn để đối chiếu, không cộng dồn với bộ đầy đủ.

Phân bố chế độ 56 held-out mở rộng: đi ngang 40, tăng 9, **tăng mạnh 4**
(fold 32: +7,0%, z 2,39; fold 34: +8,9%, z 2,61; fold 40: +10,5%,
z 3,06; fold 41: +13,1%, z 2,75), giảm 3 (fold 13: −3,4%, z −1,67;
fold 47: −14,8%, z −1,69; fold 50: −8,7%, z −1,11), giảm mạnh 0; biến
động cao 28 / thấp 28. Trung vị ATR% các held-out mở rộng: **0,0267**
(thấp hơn 0,0318 của bộ 2 năm — vì 2022–2024 vàng biến động theo ATR%
thấp hơn giai đoạn 2025–2026; ngưỡng "cao/thấp" của bộ mở rộng dùng
trung vị RIÊNG này, xem `regime_rule.atr_pct_median_heldout.XAUUSD_EXT`
— không dùng lẫn với 0,0318 của bộ 2 năm).

Bảng đầy đủ (số mẫu bộ cơ bản H=5; "Loại held-out" = tổng / chỉ-lỗ-hổng
/ chỉ-filler-cuối-tuần / cả-hai):

| Fold | Held-out (UTC) | Chế độ | ret% | z | ATR% | Biến động | Train | Val | Held-out | Loại held-out |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 | 2022-07-26 → 2022-08-23 | đi ngang | 0.72 | 0.2 | 0.0259 | thấp | 76.888 | 26.258 | 26.348 | 1.239 / 1.239 / 0 / 0 |
| 1 | 2022-08-23 → 2022-09-20 | đi ngang | -3.53 | -1.0 | 0.0264 | thấp | 78.374 | 26.348 | 26.095 | 1.335 / 1.335 / 0 / 0 |
| 2 | 2022-09-20 → 2022-10-18 | đi ngang | -1.49 | -0.32 | 0.0351 | cao | 78.865 | 26.095 | 26.228 | 1.239 / 1.239 / 0 / 0 |
| 3 | 2022-10-18 → 2022-11-15 | tăng | 7.26 | 1.24 | 0.0325 | cao | 78.711 | 26.228 | 25.914 | 1.298 / 1.298 / 0 / 0 |
| 4 | 2022-11-15 → 2022-12-13 | đi ngang | 0.78 | 0.22 | 0.0267 | thấp | 78.681 | 25.914 | 25.116 | 1.367 / 1.367 / 0 / 0 |
| 5 | 2022-12-13 → 2023-01-10 | tăng | 4.87 | 1.14 | 0.0281 | cao | 78.247 | 25.116 | 23.287 | 1.062 / 1.062 / 0 / 0 |
| 6 | 2023-01-10 → 2023-02-07 | đi ngang | 0.1 | 0.02 | 0.0284 | cao | 77.268 | 23.287 | 25.632 | 1.239 / 1.239 / 0 / 0 |
| 7 | 2023-02-07 → 2023-03-07 | đi ngang | -1.38 | -0.66 | 0.0262 | thấp | 74.327 | 25.632 | 25.261 | 1.642 / 1.642 / 0 / 0 |
| 8 | 2023-03-07 → 2023-04-04 | tăng | 7.16 | 1.25 | 0.0327 | cao | 74.045 | 25.261 | 26.096 | 1.226 / 1.226 / 0 / 0 |
| 9 | 2023-04-04 → 2023-05-02 | đi ngang | 0.08 | 0.02 | 0.0267 | cao | 74.190 | 26.096 | 24.685 | 1.475 / 1.475 / 0 / 0 |
| 10 | 2023-05-02 → 2023-05-30 | đi ngang | -1.92 | -0.48 | 0.0251 | thấp | 76.999 | 24.685 | 25.473 | 1.446 / 1.446 / 0 / 0 |
| 11 | 2023-05-30 → 2023-06-27 | đi ngang | -0.8 | -0.27 | 0.0229 | thấp | 76.052 | 25.473 | 26.136 | 1.250 / 1.250 / 0 / 0 |
| 12 | 2023-06-27 → 2023-07-25 | đi ngang | 1.77 | 0.75 | 0.0206 | thấp | 76.264 | 26.136 | 25.967 | 1.412 / 1.412 / 0 / 0 |
| 13 | 2023-07-25 → 2023-08-22 | giảm | -3.39 | -1.67 | 0.0212 | thấp | 76.304 | 25.967 | 25.916 | 1.542 / 1.542 / 0 / 0 |
| 14 | 2023-08-22 → 2023-09-19 | đi ngang | 1.92 | 0.98 | 0.0177 | thấp | 77.586 | 25.916 | 25.817 | 1.603 / 1.603 / 0 / 0 |
| 15 | 2023-09-19 → 2023-10-17 | đi ngang | -0.88 | -0.21 | 0.0213 | thấp | 78.029 | 25.817 | 26.011 | 1.444 / 1.444 / 0 / 0 |
| 16 | 2023-10-17 → 2023-11-14 | đi ngang | 1.55 | 0.49 | 0.0252 | thấp | 77.710 | 26.011 | 25.665 | 1.542 / 1.542 / 0 / 0 |
| 17 | 2023-11-14 → 2023-12-12 | đi ngang | 1.97 | 0.33 | 0.0253 | thấp | 77.754 | 25.665 | 25.635 | 1.233 / 1.233 / 0 / 0 |
| 18 | 2023-12-12 → 2024-01-09 | đi ngang | 2.51 | 0.73 | 0.0234 | thấp | 77.503 | 25.635 | 22.908 | 1.157 / 1.157 / 0 / 0 |
| 19 | 2024-01-09 → 2024-02-06 | đi ngang | -0.45 | -0.17 | 0.0228 | thấp | 77.321 | 22.908 | 25.310 | 1.599 / 1.599 / 0 / 0 |
| 20 | 2024-02-06 → 2024-03-05 | tăng | 4.32 | 1.4 | 0.0179 | thấp | 74.218 | 25.310 | 25.478 | 1.739 / 1.739 / 0 / 0 |
| 21 | 2024-03-05 → 2024-04-02 | tăng | 6.72 | 1.67 | 0.0256 | thấp | 73.863 | 25.478 | 24.546 | 1.662 / 1.662 / 0 / 0 |
| 22 | 2024-04-02 → 2024-04-30 | đi ngang | 3.36 | 0.71 | 0.038 | cao | 73.706 | 24.546 | 26.083 | 1.241 / 1.241 / 0 / 0 |
| 23 | 2024-04-30 → 2024-05-28 | đi ngang | 1.0 | 0.19 | 0.0303 | cao | 75.344 | 26.083 | 25.916 | 1.262 / 1.262 / 0 / 0 |
| 24 | 2024-05-28 → 2024-06-25 | đi ngang | -1.05 | -0.2 | 0.0274 | cao | 76.117 | 25.916 | 25.637 | 1.534 / 1.534 / 0 / 0 |
| 25 | 2024-06-25 → 2024-07-23 | đi ngang | 3.01 | 0.68 | 0.0249 | thấp | 76.555 | 25.637 | 25.985 | 1.349 / 1.349 / 0 / 0 |
| 26 | 2024-07-23 → 2024-08-20 | đi ngang | 4.24 | 0.88 | 0.0325 | cao | 77.646 | 25.985 | 26.290 | 1.247 / 1.247 / 0 / 0 |
| 27 | 2024-08-20 → 2024-09-17 | tăng | 3.25 | 1.04 | 0.0252 | thấp | 77.548 | 26.290 | 26.036 | 1.363 / 1.363 / 0 / 0 |
| 28 | 2024-09-17 → 2024-10-15 | đi ngang | 2.69 | 0.82 | 0.0263 | thấp | 77.922 | 26.036 | 26.280 | 1.267 / 1.267 / 0 / 0 |
| 29 | 2024-10-15 → 2024-11-12 | đi ngang | -0.97 | -0.19 | 0.0263 | thấp | 78.321 | 26.280 | 26.311 | 1.180 / 1.180 / 0 / 0 |
| 30 | 2024-11-12 → 2024-12-10 | đi ngang | 1.72 | 0.32 | 0.0304 | cao | 78.616 | 26.311 | 26.041 | 1.219 / 1.219 / 0 / 0 |
| 31 | 2024-12-10 → 2025-01-07 | đi ngang | -1.13 | -0.28 | 0.025 | thấp | 78.637 | 26.041 | 23.474 | 1.121 / 1.121 / 0 / 0 |
| 32 | 2025-01-07 → 2025-02-04 | tăng mạnh | 7.02 | 2.39 | 0.0251 | thấp | 78.642 | 23.474 | 26.011 | 1.326 / 1.326 / 0 / 0 |
| 33 | 2025-02-04 → 2025-03-04 | đi ngang | 2.24 | 0.56 | 0.0286 | cao | 75.836 | 26.011 | 26.213 | 1.180 / 1.180 / 0 / 0 |
| 34 | 2025-03-04 → 2025-04-01 | tăng mạnh | 8.85 | 2.61 | 0.0266 | thấp | 75.536 | 26.213 | 26.428 | 1.180 / 1.180 / 0 / 0 |
| 35 | 2025-04-01 → 2025-04-29 | đi ngang | 5.58 | 0.66 | 0.0546 | cao | 75.708 | 26.428 | 16.891 | 5.922 / 5.036 / 0 / 886 |
| 36 | 2025-04-29 → 2025-05-27 | đi ngang | 0.9 | 0.14 | 0.0432 | cao | 78.662 | 16.891 | 22.703 | 6.808 / 4.208 / 0 / 2.600 |
| 37 | 2025-05-27 → 2025-06-24 | đi ngang | 0.17 | 0.04 | 0.0363 | cao | 69.542 | 22.703 | 18.563 | 9.233 / 7.186 / 47 / 2.000 |
| 38 | 2025-06-24 → 2025-07-22 | đi ngang | 1.09 | 0.32 | 0.0295 | cao | 66.027 | 18.563 | 17.623 | 11.691 / 9.215 / 0 / 2.476 |
| 39 | 2025-07-22 → 2025-08-19 | đi ngang | -1.57 | -0.44 | 0.0144 | thấp | 58.157 | 17.623 | 12.692 | 18.614 / 14.975 / 319 / 3.320 |
| 40 | 2025-08-19 → 2025-09-16 | tăng mạnh | 10.52 | 3.06 | 0.0145 | thấp | 58.889 | 12.692 | 15.033 | 16.515 / 12.618 / 758 / 3.139 |
| 41 | 2025-09-16 → 2025-10-14 | tăng mạnh | 13.07 | 2.75 | 0.0267 | cao | 48.883 | 15.033 | 23.873 | 8.406 / 4.551 / 1.234 / 2.621 |
| 42 | 2025-10-14 → 2025-11-11 | đi ngang | -0.9 | -0.08 | 0.0463 | cao | 45.353 | 23.873 | 27.343 | 4.825 / 1.081 / 1.269 / 2.475 |
| 43 | 2025-11-11 → 2025-12-09 | đi ngang | 1.42 | 0.33 | 0.0227 | thấp | 51.603 | 27.343 | 28.559 | 5.995 / 0 / 5.700 / 295 |
| 44 | 2025-12-09 → 2026-01-06 | tăng | 6.37 | 1.1 | 0.0201 | thấp | 66.259 | 28.559 | 28.494 | 6.055 / 59 / 5.760 / 236 |
| 45 | 2026-01-06 → 2026-02-03 | đi ngang | 7.03 | 0.46 | 0.0334 | cao | 79.785 | 28.494 | 28.497 | 11.796 / 59 / 11.560 / 177 |
| 46 | 2026-02-03 → 2026-03-03 | tăng | 12.61 | 1.03 | 0.035 | cao | 84.406 | 28.497 | 28.559 | 11.736 / 0 / 11.559 / 177 |
| 47 | 2026-03-03 → 2026-03-31 | giảm | -14.84 | -1.69 | 0.0376 | cao | 85.560 | 28.559 | 28.498 | 11.783 / 59 / 11.484 / 240 |
| 48 | 2026-03-31 → 2026-04-28 | đi ngang | 2.23 | 0.28 | 0.0241 | thấp | 85.560 | 28.498 | 28.559 | 11.748 / 0 / 11.689 / 59 |
| 49 | 2026-04-28 → 2026-05-26 | đi ngang | -2.93 | -0.48 | 0.0348 | cao | 85.564 | 28.559 | 28.495 | 11.817 / 61 / 11.756 / 0 |
| 50 | 2026-05-26 → 2026-06-23 | giảm | -8.67 | -1.11 | 0.0369 | cao | 85.626 | 28.495 | 28.559 | 11.756 / 0 / 11.756 / 0 |
| 51 | 2026-06-23 → 2026-07-21 | đi ngang | -2.42 | -0.43 | 0.0357 | cao | 85.562 | 28.559 | 28.559 | 11.756 / 0 / 11.756 / 0 |
| 52 | 2026-07-21 → 2026-08-18 | tăng | 8.88 | 1.2 | 0.0306 | cao | 85.623 | 28.559 | 28.559 | 11.756 / 0 / 11.756 / 0 |
| 53 | 2026-08-18 → 2026-09-15 | đi ngang | -2.02 | -0.26 | 0.0347 | cao | 85.623 | 28.559 | 28.281 | 12.018 / 262 / 11.756 / 0 |
| 54 | 2026-09-15 → 2026-10-13 | đi ngang | -3.06 | -0.59 | 0.031 | cao | 85.687 | 28.281 | 28.559 | 11.755 / 0 / 11.696 / 59 |
| 55 | 2026-10-13 → 2026-11-10 | đi ngang | -1.6 | -0.24 | 0.0319 | cao | 85.409 | 28.559 | 28.559 | 11.756 / 0 / 11.756 / 0 |

Tổng số mẫu bị loại trong các fold vàng MỞ RỘNG (bộ cơ bản H=5; các
fold rolling nên một mẫu có thể bị đếm nhiều lần qua nhiều fold):
train 718.100, val 260.385, held-out 270.961 (trong đó held-out:
chỉ-lỗ-hổng 106.590, chỉ-filler-cuối-tuần 143.611, cả-hai 20.760).
Chi tiết từng fold xem `gold_folds_ext[].excluded_base_H5` trong
manifest. Điểm khác bộ 2 năm: ở các fold 0–34 (held-out tới
04/2025) mẫu bị loại gần như toàn bộ do CHỈ-lỗ-hổng (0 do
chỉ-filler — vì 2022–2024 cuối tuần KHÔNG có nến filler, chỉ có lỗ
thật); từ fold 45 trở đi (held-out 2026) gần như toàn bộ do
CHỈ-filler-cuối-tuần (0 do chỉ-lỗ — cuối tuần đầy nến nên mask lỗ
không bắt được, chỉ quy tắc lịch mới loại).

**Ghi chú về một quy tắc đã thử và bỏ:** bản đầu dùng độ dốc EMA55 theo
đơn vị ATR (`(EMA55_cuối − EMA55_đầu)/ATR_tb`). Kết quả: mọi held-out
đều cho 17–418 ATR (ví dụ BTC fold 1: 410 ATR) nên tất cả đều rơi vào
"tăng/giảm mạnh", mất khả năng phân biệt. Quy tắc này không dùng được
cho cửa sổ 4 tuần nên đã thay bằng z-score trên lợi nhuận ngày (đã
chạy lại manifest lần 2, xem log `scripts/ai2_build_manifest.py`).

### Walk-forward VÀNG ĐẦY ĐỦ (82 fold, mới 2026-11-30 — Bước A-vang-full, BỘ CHÍNH, CUỐI CÙNG)

Cùng giao thức (12 tuần train + 4 tuần val + 4 tuần held-out, bước nhảy
4 tuần, rolling) nhưng **neo theo timestamp mốc mới = nến đầu tiên của
file đầy đủ, 2020-04-06 06:40 UTC**. Xem `fixtures/ai2_manifest.json` →
`gold_folds_full`; lấy qua `ai2_common.get_gold_folds_full()`; chia mẫu
bằng `ai2_common.gold_fold_sample_masks()` (theo timestamp). Đây là bộ
fold CUỐI CÙNG cho vàng của vòng 2: file đã chạm đầu dữ liệu Twelve
Data nên không còn mốc mở rộng nào nữa.

- **82 fold, held-out không trùng lặp, tổng 328 tuần held-out** (gấp
  ~1,5 lần bộ 56 fold 4,6 năm và ~3,7 lần bộ 22 fold 2 năm).
- Số mẫu (bộ cơ bản, H=5) mỗi fold: train 44.852–85.687, val
  13.734–28.559, held-out 13.734–28.559. Tổng mẫu held-out:
  **2.080.460** (train tổng 6.219.624, val tổng 2.078.005). Fold thưa
  nhất là fold 65 (held-out 13.734 mẫu, 21/07–18/08/2025 — vùng lỗ
  rải rác + filler cuối tuần dày nhất, cùng vùng với fold 39 của bộ
  mở rộng) vẫn thừa xa cổng R7 (n ≥ 100).
- Fold cuối kết thúc 2026-11-09 06:40 UTC; ~21 ngày cuối dữ liệu
  (09–30/11/2026) nằm ngoài fold cuối, không dùng.
- Số nến held-out thực tế ít hơn 40.320 phút danh nghĩa ở các fold
  tới 04/2025 (fold 0–60 thiếu 12.671–16.251 nến — cuối tuần là lỗ
  thật nên không có nến; thiếu nhiều nhất ở fold 61, 17.440 nến, do
  held-out 31/03–28/04/2025 chứa cả ngừng feed 14–17/04/2025); các
  fold 62–70 thiếu 5.763–12.610 nến (cuối tuần bắt đầu có nến một
  phần); các fold 71–81 (held-out 2026) gần như đủ 40.320 nến (thiếu
  0–34).
- **CẢNH BÁO TRÙNG LẶP:** ranh giới bộ đầy đủ LỆCH so với cả hai bộ
  cũ (mốc neo khác: 06:40 thứ 2 2020-04-06 thay vì 03:11 thứ 3
  2022-04-05 hay 01:13 thứ 6 2024-11-08), nên held-out ba bộ TRÙNG
  NHAU MỘT PHẦN theo thời gian từ 04/2022 trở đi. **KHÔNG cộng dồn
  kết quả ba bộ, KHÔNG dùng chung làm ba lần đo độc lập** — chọn MỘT
  bộ cho mỗi báo cáo và ghi rõ bộ nào. Bộ đầy đủ là bộ chính cho vàng
  từ nay (phạm vi dài nhất, cuối cùng).

Phân bố chế độ 82 held-out đầy đủ: đi ngang 59, tăng 8, **tăng mạnh 7**
(fold 10: +7,1%, z 2,29; fold 20: +9,6%, z 2,22; fold 47: +8,7%,
z 2,03; fold 58: +5,9%, z 2,05; fold 60: +8,9%, z 2,64; fold 66:
+9,0%, z 2,70; fold 67: +11,8%, z 2,82), giảm 8 (mạnh nhất fold 73:
−15,7%, z −1,88; fold 72: +22,0% nhưng z chỉ 1,46 vì biến động ngày
lớn), giảm mạnh 0; biến động cao 41 / thấp 41. Trung vị ATR% các
held-out đầy đủ: **0,0272** (giữa 0,0267 của bộ 4,6 năm và 0,0318 của
bộ 2 năm — vì 2020–2021 vàng biến động theo ATR% cao hơn 2022–2024
nhưng thấp hơn 2025–2026; ngưỡng "cao/thấp" của bộ đầy đủ dùng trung
vị RIÊNG này, xem `regime_rule.atr_pct_median_heldout.XAUUSD_FULL` —
không dùng lẫn với 0,0267 hay 0,0318). Bảy held-out "tăng mạnh" (so
với 4 ở bộ mở rộng, 3 ở bộ 2 năm) — phần lớn nhờ giai đoạn 2020–2021
(đợt tăng lên đỉnh lịch sử tháng 08/2020 và đợt tăng tháng 05/2021)
mà hai bộ cũ không có.

Bảng đầy đủ (số mẫu bộ cơ bản H=5; "Loại held-out" = tổng / chỉ-lỗ-hổng
/ chỉ-filler-cuối-tuần / cả-hai):

| Fold | Held-out (UTC) | Chế độ | ret% | z | ATR% | Biến động | Train | Val | Held-out | Loại held-out |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 | 2020-07-27 → 2020-08-24 | đi ngang | 0.19 | 0.02 | 0.0479 | cao | 77.032 | 26.104 | 26.169 | 1.419 / 1.419 / 0 / 0 |
| 1 | 2020-08-24 → 2020-09-21 | đi ngang | 0.78 | 0.22 | 0.0346 | cao | 78.422 | 26.169 | 25.988 | 1.362 / 1.362 / 0 / 0 |
| 2 | 2020-09-21 → 2020-10-19 | đi ngang | -2.1 | -0.43 | 0.0335 | cao | 78.570 | 25.988 | 26.260 | 1.298 / 1.298 / 0 / 0 |
| 3 | 2020-10-19 → 2020-11-16 | đi ngang | -0.96 | -0.16 | 0.0313 | cao | 78.271 | 26.260 | 25.890 | 1.633 / 1.633 / 0 / 0 |
| 4 | 2020-11-16 → 2020-12-14 | đi ngang | -3.03 | -0.69 | 0.0295 | cao | 78.427 | 25.890 | 25.586 | 1.537 / 1.537 / 0 / 0 |
| 5 | 2020-12-14 → 2021-01-11 | đi ngang | 0.6 | 0.12 | 0.033 | cao | 78.148 | 25.586 | 23.195 | 1.247 / 1.247 / 0 / 0 |
| 6 | 2021-01-11 → 2021-02-08 | đi ngang | -1.67 | -0.42 | 0.0325 | cao | 77.746 | 23.195 | 25.946 | 1.357 / 1.357 / 0 / 0 |
| 7 | 2021-02-08 → 2021-03-08 | giảm | -6.01 | -1.4 | 0.0341 | cao | 74.681 | 25.946 | 26.161 | 1.180 / 1.180 / 0 / 0 |
| 8 | 2021-03-08 → 2021-04-05 | đi ngang | 1.16 | 0.29 | 0.0288 | cao | 74.737 | 26.161 | 25.033 | 1.233 / 1.233 / 0 / 0 |
| 9 | 2021-04-05 → 2021-05-03 | tăng | 3.08 | 1.02 | 0.0233 | thấp | 75.312 | 25.033 | 25.681 | 1.620 / 1.620 / 0 / 0 |
| 10 | 2021-05-03 → 2021-05-31 | tăng mạnh | 7.13 | 2.29 | 0.0251 | thấp | 77.150 | 25.681 | 25.506 | 1.726 / 1.726 / 0 / 0 |
| 11 | 2021-05-31 → 2021-06-28 | giảm | -6.38 | -1.54 | 0.0248 | thấp | 76.885 | 25.506 | 25.758 | 1.581 / 1.581 / 0 / 0 |
| 12 | 2021-06-28 → 2021-07-26 | đi ngang | 1.32 | 0.62 | 0.0243 | thấp | 76.230 | 25.758 | 23.366 | 2.007 / 2.007 / 0 / 0 |
| 13 | 2021-07-26 → 2021-08-23 | đi ngang | -1.2 | -0.28 | 0.0233 | thấp | 76.955 | 23.366 | 23.851 | 2.000 / 2.000 / 0 / 0 |
| 14 | 2021-08-23 → 2021-09-20 | đi ngang | -1.87 | -0.51 | 0.0208 | thấp | 74.640 | 23.851 | 23.634 | 2.020 / 2.020 / 0 / 0 |
| 15 | 2021-09-20 → 2021-10-18 | đi ngang | 0.74 | 0.21 | 0.0238 | thấp | 72.985 | 23.634 | 24.383 | 2.022 / 2.022 / 0 / 0 |
| 16 | 2021-10-18 → 2021-11-15 | tăng | 5.2 | 1.83 | 0.0235 | thấp | 70.861 | 24.383 | 25.727 | 1.765 / 1.765 / 0 / 0 |
| 17 | 2021-11-15 → 2021-12-13 | giảm | -3.87 | -1.29 | 0.0253 | thấp | 71.878 | 25.727 | 25.591 | 1.524 / 1.524 / 0 / 0 |
| 18 | 2021-12-13 → 2022-01-10 | đi ngang | 0.4 | 0.15 | 0.019 | thấp | 73.754 | 25.591 | 23.728 | 2.176 / 2.176 / 0 / 0 |
| 19 | 2022-01-10 → 2022-02-07 | đi ngang | 0.9 | 0.3 | 0.0216 | thấp | 75.711 | 23.728 | 25.913 | 1.447 / 1.447 / 0 / 0 |
| 20 | 2022-02-07 → 2022-03-07 | tăng mạnh | 9.64 | 2.22 | 0.0329 | cao | 75.056 | 25.913 | 25.940 | 1.417 / 1.417 / 0 / 0 |
| 21 | 2022-03-07 → 2022-04-04 | đi ngang | -2.98 | -0.56 | 0.0409 | cao | 75.242 | 25.940 | 26.461 | 1.183 / 1.183 / 0 / 0 |
| 22 | 2022-04-04 → 2022-05-02 | đi ngang | -1.92 | -0.58 | 0.0289 | cao | 75.591 | 26.461 | 24.812 | 1.383 / 1.383 / 0 / 0 |
| 23 | 2022-05-02 → 2022-05-30 | đi ngang | -1.28 | -0.31 | 0.0307 | cao | 78.324 | 24.812 | 26.091 | 1.447 / 1.447 / 0 / 0 |
| 24 | 2022-05-30 → 2022-06-27 | đi ngang | -1.38 | -0.31 | 0.0293 | cao | 77.223 | 26.091 | 25.970 | 1.303 / 1.303 / 0 / 0 |
| 25 | 2022-06-27 → 2022-07-25 | giảm | -6.07 | -1.75 | 0.029 | cao | 77.374 | 25.970 | 26.258 | 1.180 / 1.180 / 0 / 0 |
| 26 | 2022-07-25 → 2022-08-22 | đi ngang | 1.03 | 0.29 | 0.0259 | thấp | 76.883 | 26.258 | 26.347 | 1.239 / 1.239 / 0 / 0 |
| 27 | 2022-08-22 → 2022-09-19 | giảm | -4.39 | -1.23 | 0.0264 | thấp | 78.329 | 26.347 | 26.095 | 1.335 / 1.335 / 0 / 0 |
| 28 | 2022-09-19 → 2022-10-17 | đi ngang | -1.01 | -0.22 | 0.035 | cao | 78.585 | 26.095 | 26.228 | 1.239 / 1.239 / 0 / 0 |
| 29 | 2022-10-17 → 2022-11-14 | tăng | 6.75 | 1.16 | 0.0325 | cao | 78.710 | 26.228 | 25.982 | 1.239 / 1.239 / 0 / 0 |
| 30 | 2022-11-14 → 2022-12-12 | đi ngang | 1.5 | 0.42 | 0.027 | thấp | 78.680 | 25.982 | 25.049 | 1.426 / 1.426 / 0 / 0 |
| 31 | 2022-12-12 → 2023-01-09 | tăng | 5.06 | 1.16 | 0.0278 | cao | 78.315 | 25.049 | 23.286 | 1.062 / 1.062 / 0 / 0 |
| 32 | 2023-01-09 → 2023-02-06 | đi ngang | -0.06 | -0.01 | 0.0284 | cao | 77.269 | 23.286 | 25.777 | 1.180 / 1.180 / 0 / 0 |
| 33 | 2023-02-06 → 2023-03-06 | đi ngang | -1.22 | -0.58 | 0.0266 | thấp | 74.327 | 25.777 | 25.117 | 1.701 / 1.701 / 0 / 0 |
| 34 | 2023-03-06 → 2023-04-03 | đi ngang | 5.55 | 1.0 | 0.0324 | cao | 74.122 | 25.117 | 26.097 | 1.226 / 1.226 / 0 / 0 |
| 35 | 2023-04-03 → 2023-05-01 | đi ngang | 1.17 | 0.3 | 0.0267 | thấp | 74.190 | 26.097 | 24.685 | 1.475 / 1.475 / 0 / 0 |
| 36 | 2023-05-01 → 2023-05-29 | đi ngang | -1.6 | -0.4 | 0.0255 | thấp | 77.001 | 24.685 | 25.683 | 1.387 / 1.387 / 0 / 0 |
| 37 | 2023-05-29 → 2023-06-26 | đi ngang | -1.26 | -0.42 | 0.0228 | thấp | 75.909 | 25.683 | 25.926 | 1.309 / 1.309 / 0 / 0 |
| 38 | 2023-06-26 → 2023-07-24 | đi ngang | 1.93 | 0.86 | 0.0205 | thấp | 76.475 | 25.926 | 26.052 | 1.332 / 1.332 / 0 / 0 |
| 39 | 2023-07-24 → 2023-08-21 | giảm | -3.65 | -1.74 | 0.0213 | thấp | 76.304 | 26.052 | 25.907 | 1.550 / 1.550 / 0 / 0 |
| 40 | 2023-08-21 → 2023-09-18 | tăng | 2.15 | 1.13 | 0.0179 | thấp | 77.671 | 25.907 | 25.739 | 1.675 / 1.675 / 0 / 0 |
| 41 | 2023-09-18 → 2023-10-16 | đi ngang | -0.87 | -0.2 | 0.0209 | thấp | 77.895 | 25.739 | 26.012 | 1.444 / 1.444 / 0 / 0 |
| 42 | 2023-10-16 → 2023-11-13 | đi ngang | 1.41 | 0.45 | 0.0254 | thấp | 77.708 | 26.012 | 25.665 | 1.542 / 1.542 / 0 / 0 |
| 43 | 2023-11-13 → 2023-12-11 | đi ngang | 3.06 | 0.52 | 0.0251 | thấp | 77.668 | 25.665 | 25.662 | 1.208 / 1.208 / 0 / 0 |
| 44 | 2023-12-11 → 2024-01-08 | đi ngang | 1.71 | 0.5 | 0.0233 | thấp | 77.426 | 25.662 | 22.913 | 1.151 / 1.151 / 0 / 0 |
| 45 | 2024-01-08 → 2024-02-05 | đi ngang | -0.16 | -0.06 | 0.023 | thấp | 77.349 | 22.913 | 25.278 | 1.630 / 1.630 / 0 / 0 |
| 46 | 2024-02-05 → 2024-03-04 | đi ngang | 2.58 | 0.94 | 0.0177 | thấp | 74.250 | 25.278 | 25.477 | 1.739 / 1.739 / 0 / 0 |
| 47 | 2024-03-04 → 2024-04-01 | tăng mạnh | 8.67 | 2.03 | 0.0253 | thấp | 73.863 | 25.477 | 24.548 | 1.662 / 1.662 / 0 / 0 |
| 48 | 2024-04-01 → 2024-04-29 | đi ngang | 3.03 | 0.63 | 0.038 | cao | 73.678 | 24.548 | 26.083 | 1.241 / 1.241 / 0 / 0 |
| 49 | 2024-04-29 → 2024-05-27 | đi ngang | 0.6 | 0.12 | 0.0305 | cao | 75.313 | 26.083 | 26.102 | 1.227 / 1.227 / 0 / 0 |
| 50 | 2024-05-27 → 2024-06-24 | đi ngang | -0.82 | -0.16 | 0.0275 | cao | 76.118 | 26.102 | 25.450 | 1.569 / 1.569 / 0 / 0 |
| 51 | 2024-06-24 → 2024-07-22 | đi ngang | 3.39 | 0.77 | 0.0248 | thấp | 76.743 | 25.450 | 25.985 | 1.349 / 1.349 / 0 / 0 |
| 52 | 2024-07-22 → 2024-08-19 | đi ngang | 4.22 | 0.87 | 0.0326 | cao | 77.645 | 25.985 | 26.291 | 1.247 / 1.247 / 0 / 0 |
| 53 | 2024-08-19 → 2024-09-16 | tăng | 3.35 | 1.08 | 0.0254 | thấp | 77.547 | 26.291 | 26.035 | 1.363 / 1.363 / 0 / 0 |
| 54 | 2024-09-16 → 2024-10-14 | đi ngang | 2.92 | 0.88 | 0.0263 | thấp | 77.736 | 26.035 | 26.280 | 1.267 / 1.267 / 0 / 0 |
| 55 | 2024-10-14 → 2024-11-11 | đi ngang | 0.31 | 0.07 | 0.0259 | thấp | 78.321 | 26.280 | 26.312 | 1.180 / 1.180 / 0 / 0 |
| 56 | 2024-11-11 → 2024-12-09 | đi ngang | -1.08 | -0.19 | 0.0306 | cao | 78.616 | 26.312 | 26.041 | 1.219 / 1.219 / 0 / 0 |
| 57 | 2024-12-09 → 2025-01-06 | đi ngang | -0.45 | -0.11 | 0.0249 | thấp | 78.637 | 26.041 | 23.474 | 1.121 / 1.121 / 0 / 0 |
| 58 | 2025-01-06 → 2025-02-03 | tăng mạnh | 5.92 | 2.05 | 0.025 | thấp | 78.643 | 23.474 | 26.010 | 1.326 / 1.326 / 0 / 0 |
| 59 | 2025-02-03 → 2025-03-03 | đi ngang | 2.71 | 0.65 | 0.0288 | cao | 75.837 | 26.010 | 26.214 | 1.180 / 1.180 / 0 / 0 |
| 60 | 2025-03-03 → 2025-03-31 | tăng mạnh | 8.9 | 2.64 | 0.0265 | thấp | 75.535 | 26.214 | 26.428 | 1.180 / 1.180 / 0 / 0 |
| 61 | 2025-03-31 → 2025-04-28 | đi ngang | 5.46 | 0.65 | 0.0542 | cao | 75.708 | 26.428 | 17.228 | 5.650 / 4.764 / 0 / 886 |
| 62 | 2025-04-28 → 2025-05-26 | đi ngang | 1.71 | 0.26 | 0.0437 | cao | 78.662 | 17.228 | 22.660 | 6.882 / 4.282 / 0 / 2.600 |
| 63 | 2025-05-26 → 2025-06-23 | đi ngang | 0.36 | 0.08 | 0.0355 | cao | 69.880 | 22.660 | 18.816 | 8.889 / 6.842 / 47 / 2.000 |
| 64 | 2025-06-23 → 2025-07-21 | đi ngang | 0.46 | 0.15 | 0.0305 | cao | 66.321 | 18.816 | 17.057 | 12.193 / 9.717 / 0 / 2.476 |
| 65 | 2025-07-21 → 2025-08-18 | đi ngang | -0.74 | -0.21 | 0.0148 | thấp | 58.709 | 17.057 | 13.734 | 17.660 / 14.021 / 319 / 3.320 |
| 66 | 2025-08-18 → 2025-09-15 | tăng mạnh | 9.01 | 2.7 | 0.0142 | thấp | 58.543 | 13.734 | 14.056 | 17.405 / 13.508 / 758 / 3.139 |
| 67 | 2025-09-15 → 2025-10-13 | tăng mạnh | 11.77 | 2.82 | 0.0262 | thấp | 49.617 | 14.056 | 23.701 | 8.575 / 4.720 / 1.234 / 2.621 |
| 68 | 2025-10-13 → 2025-11-10 | đi ngang | 0.01 | 0.0 | 0.0464 | cao | 44.852 | 23.701 | 27.463 | 4.707 / 963 / 1.269 / 2.475 |
| 69 | 2025-11-10 → 2025-12-08 | đi ngang | 3.52 | 0.79 | 0.023 | thấp | 51.491 | 27.463 | 28.439 | 6.113 / 118 / 5.700 / 295 |
| 70 | 2025-12-08 → 2026-01-05 | đi ngang | 4.87 | 0.87 | 0.0199 | thấp | 65.225 | 28.439 | 28.494 | 6.055 / 59 / 5.760 / 236 |
| 71 | 2026-01-05 → 2026-02-02 | đi ngang | -0.17 | -0.01 | 0.0302 | cao | 79.613 | 28.494 | 28.497 | 11.796 / 59 / 11.560 / 177 |
| 72 | 2026-02-02 → 2026-03-02 | tăng | 21.96 | 1.46 | 0.0373 | cao | 84.406 | 28.497 | 28.559 | 11.736 / 0 / 11.559 / 177 |
| 73 | 2026-03-02 → 2026-03-30 | giảm | -15.67 | -1.88 | 0.0376 | cao | 85.440 | 28.559 | 28.498 | 11.783 / 59 / 11.484 / 240 |
| 74 | 2026-03-30 → 2026-04-27 | đi ngang | 3.88 | 0.45 | 0.0249 | thấp | 85.560 | 28.498 | 28.559 | 11.748 / 0 / 11.689 / 59 |
| 75 | 2026-04-27 → 2026-05-25 | đi ngang | -3.32 | -0.53 | 0.0346 | cao | 85.564 | 28.559 | 28.495 | 11.817 / 61 / 11.756 / 0 |
| 76 | 2026-05-25 → 2026-06-22 | giảm | -7.83 | -1.01 | 0.0365 | cao | 85.626 | 28.495 | 28.559 | 11.756 / 0 / 11.756 / 0 |
| 77 | 2026-06-22 → 2026-07-20 | đi ngang | -4.61 | -0.79 | 0.0358 | cao | 85.562 | 28.559 | 28.559 | 11.756 / 0 / 11.756 / 0 |
| 78 | 2026-07-20 → 2026-08-17 | tăng | 9.74 | 1.3 | 0.0307 | cao | 85.623 | 28.559 | 28.559 | 11.756 / 0 / 11.756 / 0 |
| 79 | 2026-08-17 → 2026-09-14 | đi ngang | -1.49 | -0.19 | 0.0344 | cao | 85.623 | 28.559 | 28.281 | 12.018 / 262 / 11.756 / 0 |
| 80 | 2026-09-14 → 2026-10-12 | đi ngang | -3.34 | -0.64 | 0.0315 | cao | 85.687 | 28.281 | 28.559 | 11.755 / 0 / 11.696 / 59 |
| 81 | 2026-10-12 → 2026-11-09 | đi ngang | -1.75 | -0.28 | 0.0315 | cao | 85.409 | 28.559 | 28.559 | 11.756 / 0 / 11.756 / 0 |

Tổng số mẫu bị loại trong các fold vàng ĐẦY ĐỦ (bộ cơ bản H=5; các
fold rolling nên một mẫu có thể bị đếm nhiều lần qua nhiều fold):
train 838.721, val 300.586, held-out 311.093 (trong đó held-out:
chỉ-lỗ-hổng 146.722, chỉ-filler-cuối-tuần 143.611, cả-hai 20.760).
Chi tiết từng fold xem `gold_folds_full[].excluded_base_H5` trong
manifest. Điểm khác bộ mở rộng: ở các fold 0–60 (held-out tới
04/2025) mẫu bị loại gần như toàn bộ do CHỈ-lỗ-hổng (0 do
chỉ-filler — vì 2020–2024 cuối tuần KHÔNG có nến filler, chỉ có lỗ
thật); từ fold 71 trở đi (held-out 2026) gần như toàn bộ do
CHỈ-filler-cuối-tuần (0 do chỉ-lỗ — cuối tuần đầy nến nên mask lỗ
không bắt được, chỉ quy tắc lịch mới loại). Fold 0–25 (held-out
2020–2022) có số mẫu ổn định hơn hẳn các fold giữa kỳ 2025 (train
70.861–78.570, val và held-out 23.195–26.461) vì feed "giờ thị trường"
đều nhất — chỉ nghỉ ngày ~60 phút và cuối tuần dài ~4.380 nến, gần như
không có lỗ rải rác.

## 4. Làm sạch — loại nến filler vàng

Áp dụng đúng quy tắc đã có trong `scripts/train_ai_trend_v2.py`
(`is_closed` / `validity_mask`): cửa sổ đóng cửa vàng Fri 22:00 →
Sun 22:00 UTC. Mẫu tại `t` chỉ hợp lệ khi không có nến nào trong
`[t−lookback, t+H]` rơi vào cửa sổ đó (lookback = 54 bộ cơ bản,
224 bộ mở rộng).

Vàng 45 ngày (65.564 mẫu H=5, tính từ chỉ số 54):

| Bộ đặc trưng | Mẫu hợp lệ | Mẫu bị loại | Lý do |
|---|---|---|---|
| Cơ bản, H=5 | 45.547 | **20.017** (30,5%) | chạm cửa sổ đóng cửa Fri 22:00–Sun 22:00 UTC |
| Mở rộng, H=5 | 44.527 | **21.037** | như trên, lookback 224 dài hơn nên loại nhiều hơn |

BTC/ETH: `validity_mask` = True toàn bộ (thị trường 24/7, không có cửa
sổ đóng cửa); không loại mẫu nào. Hàm `validity_mask` trong
`ai2_common.py` vẫn nhận tham số và được tái dùng nguyên vẹn cho vàng.

### Vàng nhiều năm — mask kép (mới 2026-11-30)

Vàng 2 năm (914.941 mẫu H=5, tính từ chỉ số 54) dùng
`gold_validity_mask()` = `gold_gap_mask()` (không cắt lỗ hổng >60s
theo timestamp thật) AND `validity_mask()` (không chạm cửa sổ đóng cửa
Fri 22:00–Sun 22:00 UTC). Hai lý do loại được tách riêng — một mẫu có
thể bị loại bởi cả hai (cột "cả hai"):

| Bộ đặc trưng | Mẫu hợp lệ | Mẫu bị loại | Chỉ-lỗ-hổng | Chỉ-filler-cuối-tuần | Cả hai |
|---|---|---|---|---|---|
| Cơ bản, H=5 (lookback 54) | 676.221 | **238.720** (26,1%) | 65.532 | 152.428 | 20.760 |
| Mở rộng, H=5 (lookback 224) | 608.426 | **306.345** (33,5%) | 118.815 | 156.474 | 31.056 |

Vàng mở rộng 4,6 năm (1.829.941 mẫu H=5, tính từ chỉ số 54 — cùng
`gold_validity_mask()`), kiểm chứng bằng `scripts/ai2_smoke_gold_ext.py`:

| Bộ đặc trưng | Mẫu hợp lệ | Mẫu bị loại | Chỉ-lỗ-hổng | Chỉ-filler-cuối-tuần | Cả hai |
|---|---|---|---|---|---|
| Cơ bản, H=5 (lookback 54) | 1.544.891 | **285.050** (15,6%) | 111.862 | 152.428 | 20.760 |
| Mở rộng, H=5 (lookback 224) | 1.357.464 | **472.307** (25,8%) | 284.777 | 156.474 | 31.056 |

Tỷ lệ loại toàn file GIẢM so với bộ 2 năm (15,6% so với 26,1% ở bộ
cơ bản) vì phần mở rộng 2022–2024 là feed "giờ thị trường" sạch: cuối
tuần là lỗ thật (không có nến filler nên "chỉ-filler" không tăng thêm
— vẫn 152.428, toàn bộ từ phần 2 năm), chỉ có nghỉ ngày ~62 phút và
ít lỗ rải rác. Ngược lại "chỉ-lỗ-hổng" tăng từ 65.532 lên 111.862
(+46.330, toàn bộ từ phần mở rộng). "Cả hai" không đổi (20.760) vì
chỉ xảy ra khi lỗ hổng và nến filler cùng xuất hiện — chỉ có từ
04/2025 trở đi.

Vàng đầy đủ 6,6 năm (2.530.256 mẫu H=5, tính từ chỉ số 54 — cùng
`gold_validity_mask()`), kiểm chứng bằng `scripts/ai2_smoke_gold_full.py`:

| Bộ đặc trưng | Mẫu hợp lệ | Mẫu bị loại | Chỉ-lỗ-hổng | Chỉ-filler-cuối-tuần | Cả hai |
|---|---|---|---|---|---|
| Cơ bản, H=5 (lookback 54) | 2.205.020 | **325.236** (12,9%) | 152.048 | 152.428 | 20.760 |
| Mở rộng, H=5 (lookback 224) | 1.918.573 | **611.513** (24,2%) | 423.983 | 156.474 | 31.056 |

Tỷ lệ loại toàn file GIẢM tiếp so với bộ 4,6 năm (12,9% so với 15,6%
ở bộ cơ bản) vì phần mở rộng mới 2020–2022 cũng là feed "giờ thị
trường" sạch: cuối tuần là lỗ thật (không có nến filler nên
"chỉ-filler" không tăng thêm — vẫn 152.428, toàn bộ từ phần 2 năm),
chỉ có nghỉ ngày ~60 phút và ít lỗ rải rác. Ngược lại "chỉ-lỗ-hổng"
tăng từ 111.862 lên 152.048 (+40.186, toàn bộ từ phần mở rộng mới).
"Cả hai" không đổi (20.760) vì chỉ xảy ra khi lỗ hổng và nến filler
cùng xuất hiện — chỉ có từ 04/2025 trở đi. Ở bộ mở rộng (lookback
224), "chỉ-lỗ-hổng" tăng mạnh hơn (284.777 → 423.983, +139.206) vì
cửa sổ dài 224 nến chạm nhiều lỗ nghỉ ngày/cuối tuần hơn trong phần
2020–2022.

Vì sao "chỉ-filler" (152.428) lớn hơn nhiều "chỉ-lỗ" (65.532): từ
~30/01/2026 cuối tuần đầy nến nên mask lỗ hổng không bắt được, chỉ
quy tắc lịch mới loại; ngược lại 11/2024–04/2025 cuối tuần là lỗ thật
nên mask lỗ hổng đã loại trước (xem mục 5.2 — fold 0–1 held-out bị
loại gần như toàn bộ do lỗ hổng, 0 do chỉ-filler; fold 12–21 bị loại
gần như toàn bộ do chỉ-filler, 0 do chỉ-lỗ).

Lưu ý về đặc trưng: `build_features_labels()` tính theo CHỈ SỐ
(EMA55/ATR14/RSI… trên dãy nến liên tiếp). Với mẫu hợp lệ, cửa sổ
[t−54, t+5] không có lỗ nào nên chỉ số trùng với thời gian thật —
đặc trưng/nhãn của mẫu hợp lệ là đúng theo thời gian. Ngoại lệ duy
nhất: EMA55 có "đuôi nhớ" dài hơn 54 nến, nên giá trị EMA55 tại một
mẫu hợp lệ vẫn chịu ảnh hưởng suy giảm của các nến trước t−54 (kể cả
nến ở phía bên kia một lỗ hổng cũ); ATR14 và mọi đặc trưng còn lại chỉ
dùng ≤54 nến gần nhất nên không bị ảnh hưởng. Đây là giới hạn đã biết
của định nghĩa đặc trưng dùng chung, không phải lỗi mask — B1/B2/B3
ghi nhận khi diễn giải.

## 5. DỮ LIỆU VÀNG DÀI HẠN — ĐÃ LẤP ĐẦY ĐỦ 6,6 NĂM, HOÀN TẤT (Bước A-vàng + vàng-ext + vàng-full, 2026-11-30)

**Khoảng trống đã lấp đầy đủ và hoàn tất (6,6 năm — không mở rộng thêm
được nữa).** File `fixtures/xauusd_m1_multiyear.csv`: **2.530.315 nến
M1 XAU/USD, 06/04/2020 06:40 → 30/11/2026 00:00 UTC**, Twelve Data.
Lượt tải 1 (2026-11-30 ~10:57–11:33, 183 chunk) dừng sớm do mạng
timeout 3 lần liên tiếp ở trang 184; lượt tải 2 resume (~11:38–12:10,
trang 184–366) thêm 915.000 nến rồi dừng sớm lần nữa do IncompleteRead
3 lần ở trang 367; lượt tải 3 resume (~12:10–12:35, trang 367–507)
thêm 700.315 nến và CHẠM ĐẦU DỮ LIỆU ở trang 507 (chỉ 315 nến,
2020-04-06 06:40 UTC) — Twelve Data không có XAU/USD M1 trước
2020-04-06 (tháng 01–03/2020 đã kiểm chứng là không có dữ liệu). Đây
là toàn bộ lịch sử có thể có; bộ fold đầy đủ 82 fold là bộ CUỐI CÙNG,
không cần xây lại. 507 chunk đã lưu trong `fixtures/.ai2_chunks_xau/`.
Vàng giờ có fold walk-forward riêng (22 fold 2 năm + 56 fold mở rộng
4,6 năm + 82 fold đầy đủ 6,6 năm, mục 3 — bộ đầy đủ là bộ chính) và là
DỮ LIỆU CHÍNH cho vàng của vòng 2. File 45 ngày chỉ còn dùng để đối
chiếu (đã khớp 100%: 65.623/65.623 nến trùng, 0 lệch open/close —
kiểm tra lại trên file đầy đủ vẫn khớp 100%).

### 5.1 Kiểm tra file (chạy lại bằng `scripts/ai2_verify_gold.py`)

- 915.000 nến, tăng dần nghiêm ngặt, 0 trùng lặp, 0 null, OHLC hợp lệ
  toàn bộ, volume = 0 toàn bộ (như mọi file vàng Twelve Data).
- Chồng lấp với file 45 ngày: 65.623 nến chung, 0 lệch open/close
  (max |Δclose| = 0,0).
- Chuỗi giá đóng không đổi ≥60 phút: 0 (không phát hiện filler đóng
  băng theo giá đóng).

### 5.2 Cấu trúc lỗ hổng — ĐO ĐƯỢC, KHÁC MÔ TẢ BAN ĐẦU Ở 3 ĐIỂM

Tổng: **6.939 lỗ hổng >60 giây, 167.808 nến thiếu** (chi tiết đầy đủ:
`fixtures/ai2_gold_multiyear_verification.json`; phân loại bằng
`scripts/ai2_verify_gold.py::classify_gap`).

| Loại | Số lỗ | Nến thiếu | Mô tả đo được |
|---|---|---|---|
| weekend | 61 | 132.459 | Lỗ chứa 00:00 UTC thứ 7/chủ nhật, ≥4 giờ. Gồm 23 lỗ đóng cửa cuối tuần đầy đủ Fri ~21:58 → Sun ~23:05 (2.945–2.946 nến thiếu) từ 11/2024 đến 04/2025, và 36 lỗ ~24 giờ Sat ~14:00 → Sun ~14:00/21:55 (1.440–2.035 nến) từ 04/2025 đến 01/2026, khi cuối tuần chỉ có nến một phần. |
| holiday | 2 | 3.198 | Nghỉ lễ: 24–25/12/2024 (Giáng sinh, 1.696 nến) và 31/12/2024–01/01/2025 (Tết dương lịch, 1.502 nến). |
| long_outage | 1 | 3.950 | **Lỗ lớn nhất: Mon 14/04/2025 10:09 → Thu 17/04/2025 04:00 (65,85 giờ)** — ngừng feed nhiều ngày, KHÔNG phải cuối tuần như mô tả ban đầu. |
| daily_break | 94 | 5.710 | Nghỉ giao dịch ~62 phút (thiếu 61 nến: 26 lỗ; thiếu 62 nến: 55 lỗ), tập trung 11/2024–03/2025 (~1 lỗ/ngày giao dịch). Giờ bắt đầu là 21:00 hoặc 22:00 UTC tùy DST Mỹ (21:00–22:00 UTC mùa hè, 22:00–23:00 UTC mùa đông), không cố định 22:00. Sau 04/2025 gần như biến mất (giờ nghỉ bị "xé" thành nhiều lỗ nhỏ quanh 21:00 — vd 12/05/2025 có 15 lỗ nhỏ 20:51–21:59 thay vì một lỗ 62 phút). |
| scattered | 6.781 | 22.491 | Lỗ rải rác, phổ biến nhất thiếu 1 nến (lỗ 2 phút): 3.944 lỗ; thiếu 2–8 nến: 2.399 lỗ; còn lại ≤452 nến. Tập trung 04–09/2025 (mỗi ngày đều có lỗ, 800–1.500 lỗ/tháng); từ 10/2025 giảm mạnh; **05–08/2026: 0 lỗ; 09/2026: 12 lỗ (đều ngày 10/09, 01:21–05:27 UTC); 10/2026: 1 lỗ (09/10 22:43, 2 phút). Lỗ cuối cùng: 09/10/2026 — cửa sổ 45 ngày (15/10–29/11/2026) liên tục kín, đúng như mô tả.** |

Ba điểm khác mô tả ban đầu (đã đo lại bằng code, không phải lỗi tải):

1. Lỗ lớn nhất 65,85 giờ là ngừng feed thứ 2–thứ 5 (14–17/04/2025),
   không phải đóng cửa cuối tuần.
2. Giờ nghỉ ngày không cố định 22:00 UTC mà là 21:00/22:00 UTC theo
   DST Mỹ; và sau 04/2025 giờ nghỉ gần như không còn xuất hiện dạng
   một lỗ 62 phút.
3. **Cuối tuần CÓ nến ngoài cửa sổ 45 ngày: 148.013 nến cuối tuần
   trước 15/10/2026** (tổng 168.173 nến cuối tuần trong file). Từ
   04/2025 cuối tuần có nến một phần (vd cửa sổ Fri 22:00–Sun 22:00
   chỉ có ~500–670/2.880 nến các tuần 05–06/2025); từ ~30/01/2026 cuối
   tuần đầy đủ 2.880/2.880 nến (vd thứ 7 07/02/2026: 1.440 nến, 1.273
   giá đóng khác nhau, biên độ $4.959–$4.999 — không phải filler đóng
   băng; nhưng quy tắc lịch v2 vẫn loại vì rơi vào cửa sổ đóng cửa).
   Vì vậy **quy tắc loại filler cuối tuần vẫn áp dụng toàn bộ file**,
   không chỉ cửa sổ 45 ngày — mask vàng là hợp của cả hai quy tắc
   (mục 6).

### 5.3 Chất lượng feed theo giai đoạn (đo được)

- 11/2024–04/2025: feed "giờ thị trường" sạch — nghỉ ngày đều, cuối
  tuần là lỗ đầy đủ, chỉ 2 lỗ lễ.
- 14–17/04/2025: ngừng feed 3 ngày (lỗ lớn nhất).
- 04–09/2025: feed suy giảm — lỗ rải rác 1–8 phút mỗi ngày
  (800–1.500 lỗ/tháng), cuối tuần chỉ có nến một phần + lỗ 24 giờ
  Sat→Sun.
- 10/2025–01/2026: sạch dần (15 → 5 ngày có lỗ/tháng); cuối tuần vẫn
  một phần, lỗ cuối tuần cuối cùng 03–04/01/2026.
- 02–11/2026: gần như liên tục hoàn toàn, kể cả cuối tuần đầy nến;
  chỉ 13 lỗ rải rác nhỏ (02–04/2026: 10 lỗ; 09–10/2026: 13 lỗ).

### 5.4 Mở rộng 4,6 năm — kiểm tra file + cấu trúc lỗ hổng (chạy lại bằng `scripts/ai2_verify_gold_ext.py`)

- 1.830.000 nến, tăng dần nghiêm ngặt, 0 trùng lặp, 0 null, OHLC hợp lệ
  toàn bộ, volume = 0 toàn bộ. Giá đóng đầu/cuối: 1.928,04 (05/04/2022)
  → 3.695,22 USD (30/11/2026), +91,6% toàn kỳ.
- Chồng lấp với file 45 ngày: 65.623 nến chung, 0 lệch open/close
  (max |Δclose| = 0,0). Chuỗi giá đóng không đổi ≥60 phút: 0.
- **Chênh lệch 73 nến ở mốc 2024-11-08 — ĐÃ KIỂM TRA, không phải lấp
  lỗ:** số nến từ 2024-11-08 00:00 là 915.073, từ 01:13 là đúng
  915.000 (= file 2 năm cũ). 73 nến chênh là 73 phút 00:00–01:12 ngày
  2024-11-08, cửa sổ liên tục từng phút, không có lỗ nào — file mới
  chỉ bắt đầu ngày từ 00:00 thay vì 01:13. Phần từ 01:13 trở đi khớp
  đúng số nến file cũ; thống kê lỗ hổng trong khoảng 2 năm cũng khớp
  đúng 6.939 lỗ / 167.808 nến thiếu như file kiểm chứng 2 năm cũ.
- Tổng toàn 4,6 năm: **7.823 lỗ hổng >60 giây, 617.810 nến thiếu**
  (chi tiết đầy đủ: `fixtures/ai2_gold_multiyear_ext_verification.json`;
  phân loại bằng `scripts/ai2_verify_gold.py::classify_gap`, tái dùng
  cho file mở rộng).

| Loại | Số lỗ (toàn bộ) | Nến thiếu | Trong đó phần mở rộng 2022–2024 |
|---|---|---|---|
| weekend | 196 | 545.799 | 135 lỗ / 413.340 nến |
| holiday | 2 | 3.198 | 0 / 0 |
| long_outage | 1 | 3.950 | 0 / 0 |
| daily_break | 612 | 37.460 | 518 lỗ / 31.750 nến |
| scattered | 7.012 | 27.403 | 231 lỗ / 4.912 nến |
| **Tổng** | **7.823** | **617.810** | **884 lỗ / 450.002 nến** |

**Phần mở rộng 2022–2024 khác phần 2 năm ở 4 điểm (đo được):**

1. **Feed "giờ thị trường" sạch, không có nến filler cuối tuần:**
   0 nến cuối tuần trong toàn bộ 2022-04 → 2024-11 (nến filler chỉ
   xuất hiện từ 04/2025 trở đi). Cuối tuần là lỗ thật hoàn toàn.
2. **Nghỉ ngày đều như đồng hồ:** 518 lỗ daily_break (~16–19
   lỗ/tháng, gần như 1 lỗ/ngày giao dịch, ~62 phút), so với chỉ 94
   lỗ trong cả 2 năm sau — vì sau 04/2025 giờ nghỉ bị "xé" thành
   nhiều lỗ nhỏ rải rác thay vì một lỗ 62 phút.
3. **Cuối tuần DÀI hơn:** lỗ weekend phần mở rộng thường ~4.380 nến
   thiếu (Fri ~21:00 → Mon ~22:00, đóng cả cuối tuần + mở lại thứ 2),
   trong khi 11/2024–04/2025 chỉ ~2.946 nến (Fri 21:58 → Sun 23:05,
   feed mở lại chủ nhật).
4. **Lỗ lớn nhất đổi chủ:** không còn là ngừng feed 14–17/04/2025
   (3.950 nến) mà là **weekend Giáng sinh 22–25/12/2023: 4.501 nến
   thiếu (Fri 19:59 → Mon 23:01)**; tiếp theo là weekend Tết dương
   lịch 29/12/2023–01/01/2024 (4.501) và 2 weekend Giáng sinh/Tết
   2022–2023 (4.500 mỗi lỗ). Bốn lỗ lớn nhất toàn file đều là weekend
   lễ cuối năm — bộ phân loại ghi "weekend" (chứa 00:00 UTC thứ 7/chủ
   nhật) chứ không tách riêng lễ trùng cuối tuần.
5. **Ít lỗ rải rác hẳn:** chỉ 231 lỗ scattered (4.912 nến thiếu) trong
   31 tháng, so với 6.781 lỗ (22.491 nến) trong 2 năm sau — phần lớn
   lỗ rải rác của file tập trung ở 04–09/2025, không phải ở phần mở
   rộng. Không có holiday hay long_outage nào trong 2022–2024.

Hệ quả cho vòng 2 (cập nhật so với bản Bước A):

- B1/B2/B3 huấn luyện và walk-forward trên **BTC + ETH 2 năm** (22 fold)
  **và vàng 4,6 năm** (56 fold mở rộng, mục 3 — từng là bộ chính cho
  vàng; nay đã có bộ đầy đủ 82 fold 6,6 năm, mục 5.5 — bộ đầy đủ mới
  là bộ chính, bộ mở rộng chỉ để đối chiếu, không cộng dồn).
- Vàng 45 ngày không còn là dữ liệu chính — chỉ dùng để đối chiếu (đã
  khớp 100%).
- Kết luận về vàng phải ghi rõ phạm vi: "đo trên vàng 4,6 năm
  (05/04/2022–30/11/2026), 56 fold held-out" — và ghi rõ giới hạn:
  chỉ 4,6 năm, chưa tới ~06/2020 như dự định (nay đã lấp đầy tới
  2020-04-06, xem mục 5.5); dữ liệu 04–09/2025 thưa
  hơn hẳn (lỗ rải rác mỗi ngày) nên số mẫu hợp lệ các fold giữa kỳ
  thấp hơn (fold 39 chỉ 12.692 mẫu held-out).
- KHÔNG được lấy vàng 45 ngày làm bằng chứng đạt 80% cho sản phẩm vàng
  (quy tắc cũ vẫn giữ).

### 5.5 Đầy đủ 6,6 năm — kiểm tra file + cấu trúc lỗ hổng (chạy lại bằng `scripts/ai2_verify_gold_full.py`)

- 2.530.315 nến, tăng dần nghiêm ngặt, 0 trùng lặp, 0 null, OHLC hợp lệ
  toàn bộ, volume = 0 toàn bộ. Giá đóng đầu/cuối: 1.627,89 (06/04/2020)
  → 3.695,22 USD (30/11/2026), +127,0% toàn kỳ; thấp nhất 1.615,07,
  cao nhất 5.593,15 USD.
- Chồng lấp với file 45 ngày: 65.623 nến chung, 0 lệch open/close
  (max |Δclose| = 0,0). Chuỗi giá đóng không đổi ≥60 phút: 0.
- **Chênh lệch 191 nến ở mốc 2022-04-05 — ĐÃ KIỂM TRA, không phải lấp
  lỗ:** số nến từ 2022-04-05 00:00 là 1.830.191, từ 03:11 là đúng
  1.830.000 (= file 4,6 năm cũ). 191 nến chênh là 191 phút 00:00–03:10
  ngày 2022-04-05, cửa sổ liên tục từng phút, không có lỗ nào — file
  mới chỉ bắt đầu ngày từ 00:00 thay vì 03:11 (giống hệt cách chênh
  73 nến ở mốc 2024-11-08 lần trước). Phần từ 03:11 trở đi khớp đúng
  số nến file cũ; thống kê lỗ hổng trong khoảng 4,6 năm cũng khớp
  đúng 7.823 lỗ / 617.810 nến thiếu như file kiểm chứng 4,6 năm cũ.
- Tổng toàn 6,6 năm: **8.659 lỗ hổng >60 giây, 967.046 nến thiếu**
  (chi tiết đầy đủ: `fixtures/ai2_gold_multiyear_full_verification.json`;
  phân loại bằng `scripts/ai2_verify_gold.py::classify_gap`, tái dùng
  cho file đầy đủ).

| Loại | Số lỗ (toàn bộ) | Nến thiếu | Trong đó phần mở rộng mới 2020–2022 |
|---|---|---|---|
| weekend | 300 | 866.038 | 104 lỗ / 320.239 nến |
| holiday | 2 | 3.198 | 0 / 0 |
| long_outage | 1 | 3.950 | 0 / 0 |
| daily_break | 1.013 | 61.640 | 401 lỗ / 24.180 nến |
| scattered | 7.343 | 32.220 | 331 lỗ / 4.817 nến |
| **Tổng** | **8.659** | **967.046** | **836 lỗ / 349.236 nến** |

**Phần mở rộng mới 2020–2022 giống hệt phần 2022–2024 ở 4 điểm, và
khác ở 1 điểm (đo được):**

1. **Feed "giờ thị trường" sạch, không có nến filler cuối tuần:**
   0 nến cuối tuần trong toàn bộ 2020-04 → 2022-04 (nến filler chỉ
   xuất hiện từ 04/2025 trở đi). Cuối tuần là lỗ thật hoàn toàn.
2. **Nghỉ ngày đều như đồng hồ:** 401 lỗ daily_break (~15–19
   lỗ/tháng, gần như 1 lỗ/ngày giao dịch, đúng 60 phút thiếu mỗi lỗ
   — lỗ đầu tiên của file là nghỉ ngày 2020-04-06 21:00–22:00 UTC),
   so với 518 lỗ trong phần 2022–2024 và chỉ 94 lỗ trong 2 năm sau —
   vì sau 04/2025 giờ nghỉ bị "xé" thành nhiều lỗ nhỏ rải rác thay vì
   một lỗ 60 phút.
3. **Cuối tuần DÀI nhất file:** lỗ weekend phần mở rộng mới thường
   ~4.380 nến thiếu (Fri ~21:00 → Mon ~22:00, đóng cả cuối tuần +
   mở lại thứ 2), trong khi 11/2024–04/2025 chỉ ~2.946 nến (Fri 21:58
   → Sun 23:05, feed mở lại chủ nhật).
4. **Lỗ lớn nhất đổi chủ lần nữa:** không còn là weekend Giáng sinh
   2023 (4.501 nến) mà là **weekend Giáng sinh 24–27/12/2020: 4.589
   nến thiếu (Thu 18:30 → Sun 23:00)**; tiếp theo là weekend Tết
   dương lịch 31/12/2020–03/01/2021 (4.559) và 3 weekend lễ cuối
   năm 2021–2023 (4.380–4.501). Năm lỗ lớn nhất toàn file đều là
   weekend lễ cuối năm — bộ phân loại ghi "weekend" (chứa 00:00 UTC
   thứ 7/chủ nhật) chứ không tách riêng lễ trùng cuối tuần.
5. **Ít lỗ rải rác hẳn — nhưng 2021 rải rác hơn 2020:** chỉ 331 lỗ
   scattered (4.817 nến thiếu) trong 24 tháng; trong đó 2020 chỉ 56
   lỗ (1.015 nến), còn 2021 có 248 lỗ (01–04/2022 thêm 27 lỗ) — tập
   trung 05–12/2021 (23–43 lỗ/tháng, vd 05/2021: 43 lỗ, 570 nến)
   trong khi 2020 chỉ 2–10 lỗ/tháng. Không có holiday hay long_outage
   nào trong 2020–2022.

**Riêng năm 2020 (giai đoạn COVID) — đo được, cần ghi rõ giới hạn:**

- 262.769 nến (06/04–31/12/2020); 245 lỗ (weekend 39, daily_break
  150, scattered 56), 129.891 nến thiếu. Giá đóng 1.627,89 →
  1.893,81 USD (+16,3% trong 9 tháng), thấp nhất 1.623,05, cao nhất
  2.075,14 (đỉnh lịch sử tháng 08/2020).
- **Đợt giảm mạnh tháng 03/2020 KHÔNG có trong dữ liệu:** file bắt
  đầu 06/04/2020, sau khi vàng đã rơi từ ~1.700 xuống ~1.450 USD
  giữa tháng 3 rồi phục hồi. Mọi kết luận về "vàng trong COVID" từ
  bộ này chỉ bao quát giai đoạn phục hồi + lập đỉnh (04–12/2020),
  KHÔNG bao quát cú sụt tháng 3 — không được suy ra hành vi vàng
  trong cú sốc thanh khoản từ bộ dữ liệu này.
- Nghỉ ngày 2020 đều tuyệt đối: 150 lỗ daily_break, mỗi lỗ đúng 60
  nến thiếu (9.000/150), giờ bắt đầu 21:00 UTC (mùa hè, DST Mỹ) —
  không có ngoại lệ nào trong 9 tháng.

Hệ quả cho vòng 2 (cập nhật so với bản 4,6 năm):

- B1/B2/B3 huấn luyện và walk-forward trên **BTC + ETH 2 năm** (22 fold)
  **và vàng 6,6 năm** (82 fold đầy đủ, mục 3 — bộ chính, CUỐI CÙNG;
  bộ 56 fold 4,6 năm và bộ 22 fold 2 năm chỉ để đối chiếu, không cộng
  dồn).
- Vàng 45 ngày không còn là dữ liệu chính — chỉ dùng để đối chiếu (đã
  khớp 100%).
- Kết luận về vàng phải ghi rõ phạm vi: "đo trên vàng 6,6 năm
  (06/04/2020–30/11/2026), 82 fold held-out" — và ghi rõ giới hạn:
  đây là toàn bộ lịch sử Twelve Data có thể có (không còn mở rộng);
  cú sụt COVID tháng 03/2020 không có trong dữ liệu; dữ liệu
  04–09/2025 thưa hơn hẳn (lỗ rải rác mỗi ngày) nên số mẫu hợp lệ các
  fold giữa kỳ thấp hơn (fold 65 chỉ 13.734 mẫu held-out, so với
  ~28.500 mẫu ở các fold 2026).
- KHÔNG được lấy vàng 45 ngày làm bằng chứng đạt 80% cho sản phẩm vàng
  (quy tắc cũ vẫn giữ).

## 6. Module dùng chung `scripts/ai2_common.py`

B1/B2/B3 **bắt buộc** dùng module này thay vì tự định nghĩa lại:

```python
import sys; sys.path.insert(0, "scripts")
from ai2_common import (load_candles, load_manifest, get_folds,
                        build_features_labels, fold_sample_masks,
                        validity_mask, check_continuity, check_frozen_runs)

candles = load_candles("fixtures/btcusdt_m1_2y.csv")
folds = get_folds()  # 22 fold
X, y, idx, atr = build_features_labels(candles, horizon=5,
                                       extended=False, first_idx=54)
tr, va, te = fold_sample_masks(idx, folds[0], horizon=5, lookback=54)
# BTC/ETH: valid=None (tất cả hợp lệ). Vàng: valid=validity_mask(candles, idx, H, lookback)
```

Vàng nhiều năm (thêm 2026-11-30 — dùng các hàm riêng, KHÔNG dùng
`fold_sample_masks()` vì file có lỗ hổng):

```python
from ai2_common import (get_gold_folds, gold_validity_mask,
                        gold_gap_mask, gold_fold_sample_masks,
                        classify_regime_gold)

candles = load_candles("fixtures/xauusd_m1_multiyear.csv")
ts = [c["ts"] for c in candles]
gold_folds = get_gold_folds()  # 22 fold, ranh giới là *_ts (epoch ms)
X, y, idx, atr = build_features_labels(candles, horizon=5,
                                       extended=False, first_idx=54)
valid = gold_validity_mask(candles, idx, 5, 54)  # gap + filler cuối tuần
tr, va, te = gold_fold_sample_masks(idx, ts, gold_folds[0], horizon=5,
                                    valid=valid)
# Tách lý do loại: gap_ok = gold_gap_mask(...); wk_ok = validity_mask(...)
#   chỉ-lỗ = ~gap_ok & wk_ok; chỉ-filler = gap_ok & ~wk_ok

Vàng mở rộng 4,6 năm (thêm 2026-11-30 — cùng hàm mask/chia fold,
chỉ khác accessor và trung vị ATR%):

```python
from ai2_common import get_gold_folds_ext
gold_folds_ext = get_gold_folds_ext()  # 56 fold, mốc 2022-04-05 03:11 UTC
tr, va, te = gold_fold_sample_masks(idx, ts, gold_folds_ext[0], horizon=5,
                                    valid=valid)
# Chế độ held-out: classify_regime_gold(..., atr_pct_median=0.0267)
#   (trung vị RIÊNG bộ mở rộng — KHÔNG dùng 0,0318 của bộ 2 năm)
# KHÔNG cộng dồn kết quả bộ mở rộng với bộ 22 fold 2 năm: held-out
# hai bộ trùng nhau một phần theo thời gian (mốc neo khác nhau).
```

Vàng đầy đủ 6,6 năm — BỘ CHÍNH, CUỐI CÙNG (thêm 2026-11-30 — cùng
hàm mask/chia fold, chỉ khác accessor và trung vị ATR%):

```python
from ai2_common import get_gold_folds_full
gold_folds_full = get_gold_folds_full()  # 82 fold, mốc 2020-04-06 06:40 UTC
tr, va, te = gold_fold_sample_masks(idx, ts, gold_folds_full[0], horizon=5,
                                    valid=valid)
# Chế độ held-out: classify_regime_gold(..., atr_pct_median=0.0272)
#   (trung vị RIÊNG bộ đầy đủ — KHÔNG dùng 0,0267 của bộ 4,6 năm
#   hay 0,0318 của bộ 2 năm)
# KHÔNG cộng dồn kết quả bộ đầy đủ với hai bộ cũ: held-out ba bộ
# trùng nhau một phần theo thời gian (mốc neo khác nhau).
```
# Chế độ held-out: classify_regime_gold(close, atr, ts,
#   heldout_start_ts, fold_end_ts, atr_pct_median_XAUUSD)
```

Tái dùng từ `train_ai_trend_v2.py` (import trực tiếp, không viết lại):
10 đặc trưng gốc + 4 đặc trưng mở rộng, `validity_mask`, `is_closed`,
hằng số `SIDEWAYS_ATR = 0.5`, `WARMUP = 55`.

Kỷ luật chống rò rỉ (đã cài trong `fold_sample_masks`, theo ADR-0008):

- Train: mẫu có `idx + H < val_start_idx` (nhãn hoàn toàn trước val).
- Val: `val_start_idx ≤ idx` và `idx + H < heldout_start_idx`.
- Held-out: `heldout_start_idx ≤ idx` và `idx + H < fold_end_idx`.
- Mọi lựa chọn mô hình chỉ trên validation; held-out mỗi fold chỉ đánh
  giá **một lần** cho cấu hình đã chốt; chuẩn hóa (mean/std) chỉ tính
  trên mẫu train của fold đang xét.

Đã kiểm chứng (smoke test 2026-11-30): import được; `get_folds()` trả
22 fold; đặc trưng cơ bản trên lát cắt 6.000 nến BTC cho X (5941, 10)
hữu hạn, phân bố lớp up/sideways/down = 2356/1198/2387; đặc trưng mở
rộng cho X (5771, 14) hữu hạn; mask vàng cho đúng 45.547 hợp lệ /
20.017 loại như manifest.

Đã kiểm chứng vàng nhiều năm (smoke test 2026-11-30,
`scripts/ai2_smoke_gold.py` — 18/18 PASS): `get_folds()` vẫn trả 22
fold BTC/ETH không đổi; `get_gold_folds()` trả 22 fold vàng; mẫu cắt
qua lỗ nghỉ ngày 06/01/2025 21:58 bị `gold_gap_mask` loại, mẫu
20:49 cùng ngày không bị loại; mẫu Fri 10/01/2025 21:58 cắt lỗ cuối
tuần (chỉ mask lỗ hổng bắt được, mask lịch không bắt); mẫu Sat
07/02/2026 12:00 chạm nến filler cuối tuần (chỉ mask lịch bắt được);
mẫu 14/04/2025 10:09 cắt lỗ ngừng feed 3 ngày; mẫu 16/11/2026 12:00
hợp lệ cả hai mask; chia fold 0 và 21 bằng timestamp cho đúng số mẫu
như manifest (fold 0: 75.481/26.213/26.429; fold 21:
85.409/28.559/28.559); train/val/held-out không giao nhau.

## 7. Hạn chế và lưu ý cho B1/B2/B3

- Dữ liệu kết thúc 2026-11-29; không có nến sau thời điểm đó.
- BTC/ETH là crypto, không phải vàng: mô hình giỏi trên crypto chưa
  chắc giỏi trên vàng (vòng 1 đã thấy chuyển đổi BTC→vàng thất bại).
  Báo cáo chuyển đổi vàng 45 ngày trung thực, kể cả khi xấu.
- 2 ngày cuối (28–29/11/2026) không nằm trong fold nào — nếu cần dùng,
  phải định nghĩa thêm và ghi vào manifest, không tự ý lấy làm held-out
  riêng rồi cộng dồn vào kết quả 22 fold.
- **Vàng (đầy đủ 2026-11-30):** nay 6,6 năm (06/04/2020–30/11/2026),
  82 fold đầy đủ — ĐẦY ĐỦ, CUỐI CÙNG, không mở rộng thêm được nữa
  (Twelve Data không có XAU/USD M1 trước 2020-04-06; tháng 01–03/2020
  đã kiểm chứng là không có dữ liệu; cú sụt COVID tháng 03/2020 không
  có trong dữ liệu). Fold đầy đủ cuối kết thúc 2026-11-09 06:40 UTC;
  ~21 ngày cuối (09–30/11/2026) không nằm trong fold nào. Bộ 56 fold
  4,6 năm và bộ 22 fold 2 năm vẫn giữ nguyên trong manifest (để đối
  chiếu) nhưng KHÔNG cộng dồn với bộ đầy đủ — held-out ba bộ trùng
  nhau một phần. Dữ liệu 04–09/2025 thưa (lỗ rải rác mỗi ngày) nên các
  fold 65–67 có ít mẫu hợp lệ hơn hẳn (held-out fold 65 chỉ 13.734
  mẫu, so với ~28.500 mẫu ở các fold 2026) — so sánh hiệu năng giữa
  các fold phải đọc kèm số mẫu. EMA55 có đuôi nhớ dài hơn lookback 54
  nên mẫu hợp lệ vẫn chịu ảnh hưởng suy giảm của nến trước t−54 (xem
  mục 4).
- Tính đặc trưng trên toàn bộ 1.051.200 nến bằng module `reference`
  (Python thuần) mất vài phút cho mỗi symbol (lần build manifest đo
  ~3,5 phút cho cả EMA55/ATR + đặc trưng cơ bản của 2 symbol + vàng) —
  nên tính một lần và cache nếu chạy nhiều thử nghiệm.
- Không commit file CSV 2 năm (~92 MB BTC + ~88 MB ETH) một cách vô tội
  vạ nếu repo có giới hạn kích thước — việc này do điều phối viên quyết.
