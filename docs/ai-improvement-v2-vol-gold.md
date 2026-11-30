# Hướng B3 — Vòng cải thiện AI 2: Phụ lục vàng (XAUUSD 2 năm)

Ngày: 2026-11-30 · Script: `scripts/train_ai_trend_v3_vol_gold.py` ·
Kết quả JSON: `docs/ai-improvement-v2-vol-gold-manifest.json` (66 mục fold:
3 bài × 22 fold) · Báo cáo B3 gốc (BTC/ETH, không sửa):
`docs/ai-improvement-v2-vol.md` · Script B3 gốc:
`scripts/train_ai_trend_v3_vol.py`

> **Không phải khuyến nghị đầu tư.** Mọi số liệu dưới đây là đo trên dữ
> liệu lịch sử, chưa tính phí / trượt giá / khớp lệnh. Cả ba bài toán ở
> đây đều là **quản lý rủi ro, không phải tín hiệu hướng mua/bán** — ngay
> cả khi một bài đạt tiêu chí, nó cũng không được dùng để chọn hướng
> lệnh.

> **Nhãn cửa sổ bằng chứng — đọc trước:** kết quả dưới đây là bằng
> chứng **cửa sổ 2 năm** trên bộ fold vàng `gold_folds` của manifest
> (neo 2024-11-08 01:13 UTC, held-out cuối kết thúc 2026-11-06). Lần
> chạy này dùng file vàng **915.000 nến** (2024-11-08 → 2026-11-30
> UTC) như lúc chạy. Sau khi chạy xong, file vàng đã được mở rộng lên
> 1.830.000 nến (~4,6 năm, từ 2022-04-05); bộ fold mở rộng đó
> (`gold_folds_ext`) đang được xây riêng và **không** thuộc phụ lục
> này — phần vàng 4,6 năm do hướng B1 đảm nhiệm. Các fold ở đây neo
> theo timestamp nên kết quả không đổi nếu chạy lại trên file mở rộng,
> nhưng số liệu dưới đây chỉ được chứng thực trên lần chạy file
> 915.000 nến này.

## 0. Kết luận trước — đọc đoạn này là đủ

**KHÔNG bài nào đạt tiêu chí tích hợp trên vàng (accuracy ≥ 80% KÈM
Δ ≥ +3 điểm so với baseline, CI 95% của Δ không chứa 0, trên ≥ 4 tuần
held-out không trùng lặp). Không tích hợp gì. Vàng KHÔNG đổi kết luận
của B3 — ngược lại, nó làm kết luận B3 vững thêm: tín hiệu biến động
của BTC là đặc thù BTC, không phải tính chất chung của thị trường.**

| Bài | Symbol | Accuracy gộp | Baseline | Δ gộp | CI 95% Δ gộp* | Đạt? |
|-----|--------|--------------|----------|-------|---------------|------|
| Biến động | XAUUSD (vàng 2 năm, n=498.050) | 0,6530 | 0,6437 | **+0,0093** | [+0,0085, +0,0101] | **Không** — Δ chỉ +0,93 điểm (< +3), accuracy 65,3% << 80% |
| Biến động | BTC (để so sánh, n=886.930) | 0,6152 | 0,5838 | **+0,0314** | [+0,0305, +0,0322] | **Không** — Δ đạt +3 nhưng accuracy 61,5% << 80% |
| Biến động | ETH (để so sánh, n=886.930) | 0,6958 | 0,6932 | +0,0025 | [+0,0023, +0,0028] | **Không** — Δ ≈ 0 |
| Biên độ (= phần bù của biến động) | XAUUSD | 0,6530 | 0,6437 | **+0,0093** | [+0,0085, +0,0101] | **Không** — như biến động |
| Đảo chiều | XAUUSD (n=396.656) | 0,6413 | 0,6377 | +0,0036 | [+0,0031, +0,0041] | **Không** — Δ chỉ +0,36 điểm, accuracy 64,1% |
| Đảo chiều | BTC (n=740.162) | 0,8328 | 0,8328 | −0,0000 | [−0,0000, +0,0000] | **Không** — accuracy > 80% nhưng Δ = 0 (bẫy số tuyệt đối) |
| Đảo chiều | ETH (n=713.222) | 0,8163 | 0,8162 | +0,0000 | [+0,0000, +0,0001] | **Không** — như trên |

\* CI 95% gộp tính từ CI từng fold với giả định các fold độc lập
(held-out không trùng lặp): SE gộp = √Σ(nᵢ/N)²·SEᵢ²; Δ gộp = trung
bình có trọng số theo n. Script in thêm CI xấp xỉ bằng trung bình có
trọng số các cận — biến động vàng [+0,0064, +0,0122], đảo chiều vàng
[+0,0019, +0,0053] — rộng hơn và cùng kết luận.

Ba điểm phải đọc kỹ:

1. **Biến động BTC KHÔNG tái lập trên vàng ở cùng độ mạnh.** Δ trên
   vàng chỉ +0,93 điểm — khoảng **một phần ba** của BTC (+3,14 điểm)
   và vẫn lớn hơn ETH (+0,25 điểm). Thứ tự tín hiệu biến động là
   BTC > vàng > ETH. Accuracy vàng 65,3% cao hơn BTC (61,5%) chỉ vì
   baseline vàng cao hơn (64,4% so với 58,4%) — tức vàng "dễ đoán
   hơn" theo nghĩa lớp đa số đã đúng nhiều hơn, không phải mô hình
   giỏi hơn. Δ dương ở 18/22 fold vàng, 0 fold âm, AUC 0,53–0,63 —
   có tín hiệu xếp hạng yếu thật (volatility clustering), nhưng
   Δ < +3 điểm và accuracy còn cách 80% gần 15 điểm: **không đủ để
   tích hợp làm chỉ báo nhị phân**.
2. **Đảo chiều trên vàng khác hẳn BTC/ETH về hình thức — nhưng cùng
   kết luận.** Accuracy gộp vàng chỉ 64,1% (không phải 83% như
   BTC/ETH) vì H=5 được chốt ở 15/22 fold (BTC: 4/22, ETH: 5/22).
   Ở chân trời có ý nghĩa H=5, Δ vàng là +0,47 điểm — nhỏ nhưng
   dương ở 12/15 fold, khác với BTC/ETH nơi Δ ở H=5 đúng bằng 0.
   Bẫy H=60 vẫn còn trên vàng: 7 fold chốt H=60, accuracy 87,15%
   nhưng Δ = 0,0000 chính xác (mô hình đoán "đảo chiều" ở mọi mẫu,
   TN = 0 ở cả 7 fold). **Không đạt, và accuracy 87% của 7 fold
   H=60 đó không được dùng để biện minh cho tích hợp.**
3. **H=60 của biến động/biên độ là nhãn hằng số trên vàng, như trên
   BTC/ETH** (mục 2): tỷ lệ lớp dương của (60, 1,0) là 0,93–1,00 ở
   mọi fold; guard suy biến loại cả hai cấu hình H=60 ở 21/22 fold,
   và không fold nào chốt H=60.

Hệ quả: **không tích hợp bài nào vào app, không đề xuất cách dùng mới
nào.** Mục 7 ghi rõ điều này. Hướng nghiên cứu tiếp theo vẫn như B3
mục 0: dùng xác suất liên tục để định cỡ rủi ro thay vì phân loại nhị
phân — nhưng đó là bài toán khác, cần đo lại từ đầu với tiêu chí
riêng.

## 1. Phương pháp — tái dùng B3, chỉ thay fold/mask sang vàng

Mọi thứ giữ nguyên B3 (`docs/ai-improvement-v2-vol.md` mục 2–4):
định nghĩa nhãn biến động / đảo chiều / biên độ, 22 đặc trưng (14 của
v2 + 8 biến động riêng), logistic numpy tự viết (Adam full-batch,
lr=0,05, L2=1e-3, seed 42), **150 epoch** (B3 đã kiểm chứng tương
đương 1500 epoch), chia theo thời gian, chọn cấu hình trên validation,
held-out mỗi fold đo một lần, guard suy biến nhãn (tỷ lệ lớp dương
trên val ngoài [5%, 95%] thì loại khỏi lựa chọn), tiêu chí đạt như B3
(không hạ chuẩn).

Chỉ thay phần dữ liệu / fold / mask (script
`scripts/train_ai_trend_v3_vol_gold.py`, tái dùng trực tiếp các hàm
`build_X`, `run_task`, `run_vol_range_task` của
`train_ai_trend_v3_vol.py`):

- **Fold:** 22 gold fold của `fixtures/ai2_manifest.json`
  (`get_gold_folds` — 12 tuần train + 4 tuần val + 4 tuần held-out,
  bước 4 tuần, neo theo **timestamp** 2024-11-08 01:13 UTC).
  Held-out không trùng lặp, tổng 88 tuần. Chế độ held-out theo
  manifest: đi ngang 15, tăng 3, tăng mạnh 3, giảm 1.
- **Mask:** `gold_validity_mask()` (lỗ hổng theo timestamp thật +
  cửa sổ đóng cửa Fri 22:00 → Sun 22:00 UTC) +
  `gold_fold_sample_masks()` (chia theo timestamp, không theo chỉ số
  lưới M1). Lookback validity = 224 như B3 (bộ đặc trưng mở rộng).
- **Chế độ thị trường** từng fold lấy từ manifest
  (`fold["regime"]["XAUUSD"]["label"]`), không tính lại.

Hai điểm kỹ thuật ghi lại để người chạy lại không vấp:

1. `ai2_common.gold_gap_mask()` không kẹp `hi` về `n` nên tràn chỉ
   số ở ~60 nến cuối file. Script cắt universe mẫu về `idx+60 < n`
   trước khi dùng mask (55 mẫu cuối file, đều nằm ngoài fold 21 kết
   thúc 2026-11-06) — không ảnh hưởng fold nào.
2. `gold_validity_mask()` tính lại mảng đóng cửa 915k nến mỗi lần
   gọi; script cache mask theo H (5 và 60) một lần rồi tái dùng —
   **giá trị mask giống hệt**, chỉ tiết kiệm thời gian. Lần chạy hết
   ~15–20 phút, hoàn thành trước 12:13 ngày 2026-11-30 (file JSON
   ghi lúc 05:09 UTC). Log stdout đầy đủ đã mất do runtime restart
   xóa `/tmp` sau khi chạy xong; mọi số trong báo cáo này đều lấy
   trực tiếp từ file JSON kết quả (đủ 66/66 mục fold), không lấy từ
   log.

### Vì sao tổng n held-out là 498.050, không phải 551.690

Brief giao việc ghi "tổng held-out vàng 551.690 mẫu (bộ cơ bản H=5)".
Con số đó là của **bộ cơ bản** trong manifest (`samples_base_H5`,
lookback 54 — xem `scripts/ai2_build_gold_manifest.py` dòng 87).
B3 dùng **bộ mở rộng** (first_idx = 224, RSI M15) nên validity mask
phải bao cửa sổ [t−224, t+H]: mỗi lỗ hổng / cuối tuần loại thêm
~170 mẫu so với lookback 54. Kết quả đo được:

| | Bộ cơ bản (manifest, lookback 54) | B3-vàng (lookback 224) |
|---|---|---|
| Tổng held-out H=5 (22 fold) | 551.690 | **498.050** |
| Fold 6 held-out (nhỏ nhất) | 13.858 | **7.499** |
| Fold 0 held-out | 26.429 | 22.974 |

Chênh lệch là hệ quả đúng phương pháp của B3 (đặc trưng cần 224 nến
sạch), không phải lỗi dữ liệu. Mọi n trong báo cáo này là n B3-vàng
(498.050). Dữ liệu 04–09/2025 thưa nên fold 2–7 ít mẫu (fold 6 chỉ
7.499) — đọc số theo từng fold kèm số mẫu (mục 5).

## 2. Kiểm tra nhãn suy biến trước khi chạy (guard)

Chạy diagnostic độc lập (không train) đo tỷ lệ lớp dương trên val và
held-out từng fold, từng cấu hình — kết quả tóm tắt:

| Cấu hình | Tỷ lệ lớp dương trên held-out (22 fold) | Kết luận guard |
|---|---|---|
| Biến động (5, 1,0) | 0,64–0,81 | Không suy biến, nhưng lệch lớp mạnh |
| Biến động (5, 2,0) | 0,26–0,47 | Cân bằng tương đối — cấu hình có ý nghĩa |
| Biến động (60, 1,0) | 0,93–1,00 (0,9994–1,0000 ở 19/22 fold) | **Suy biến** — loại ở 21/22 fold |
| Biến động (60, 2,0) | 0,90–0,99 | **Gần như suy biến** — loại ở 21/22 fold |
| Đảo chiều H=5 | 0,54–0,58 | Không suy biến — chân trời có ý nghĩa |
| Đảo chiều H=60 | 0,85–0,89 | Không suy biến theo ngưỡng 5%, nhưng gần như chắc chắn đảo |

Fold duy nhất mà cả hai cấu hình H=60 đều qua guard là fold 10
(tỷ lệ dương (60, 1,0) = 0,9326; (60, 2,0) = 0,9043) — nhưng fold 10
vẫn chốt (5, 2,0) vì Δ trên val cao hơn. **Không fold nào chốt H=60
cho biến động/biên độ.** Tính chất nhãn trên vàng giống hệt BTC/ETH:
trong 60 phút giá gần như luôn lệch > 1 ATR; sau nhịp chạy, giá đảo
≥ 0,5 ATR trong 60 phút với tỷ lệ ~86–89%.

## 3. Kết quả tổng hợp và so sánh trực tiếp với BTC/ETH

### 3.1. Tổng hợp vàng (22 fold, 88 tuần held-out)

| Bài | n gộp | Accuracy | Baseline | Δ | CI 95% Δ gộp (SE) | Fold Δ>0 / =0 / <0 | AUC (khoảng) |
|-----|-------|----------|----------|---|-------------------|--------------------|--------------|
| Biến động | 498.050 | 0,6530 | 0,6437 | **+0,0093** | [+0,0085, +0,0101] | 18 / 4 / 0 | 0,5262–0,6296 |
| Biên độ | 498.050 | 0,6530 | 0,6437 | **+0,0093** | [+0,0085, +0,0101] | 18 / 4 / 0 | 0,5262–0,6296 |
| Đảo chiều | 396.656 | 0,6413 | 0,6377 | +0,0036 | [+0,0031, +0,0041] | 12 / 7 / 3 | 0,5069–0,5688 |

Baseline quy tắc "quá khứ" (để đối chiếu, không phải tiêu chí đạt):
mô hình hơn quy tắc quá khứ +15,36 điểm (biến động; quy tắc 0,4994),
+17,07 điểm (biên độ; quy tắc 0,4823), +4,00 điểm (đảo chiều; quy
tắc 0,6012). Như B3: mô hình luôn hơn hẳn quy tắc quá khứ — nhưng quy
tắc đó là người rơm; baseline ràng buộc là lớp đa số, và mô hình chỉ
hơn được nó +0,93 / +0,36 điểm. **Đừng dùng Δ so với quy tắc quá khứ
để biện minh cho tích hợp.**

### 3.2. So sánh cùng bài / cùng cấu hình — vàng vs BTC vs ETH

**Biến động (5, 2,0) — cấu hình được chốt nhiều nhất ở BTC (21/22):**

| Symbol | Fold chốt (5, 2,0) | n (các fold đó) | Accuracy | Baseline | Δ |
|--------|-------------------|-----------------|----------|----------|---|
| BTC | 21 | 846.615 | 0,6078 | 0,5750 | **+0,0328** |
| XAUUSD | 12 | 245.669 | 0,6003 | 0,5881 | **+0,0122** |
| ETH | 15 | 604.725 | 0,6689 | 0,6652 | +0,0037 |

**Biến động (5, 1,0) — cấu hình "luôn đoán dương":**

| Symbol | Fold chốt (5, 1,0) | n | Accuracy | Baseline | Δ |
|--------|-------------------|---|----------|----------|---|
| BTC | 1 | 40.315 | 0,7700 | 0,7700 | +0,0000 (đoán toàn dương) |
| XAUUSD | 10 | 252.381 | 0,7043 | 0,6978 | +0,0065 |
| ETH | 7 | 282.205 | 0,7533 | 0,7533 | −0,0000 (đoán toàn dương) |

Trên vàng, (5, 1,0) được chốt ở 10/22 fold — nhiều hơn BTC (1/22)
và ETH (7/22) — nhưng bản chất giống nhau: 2 fold đầu (fold 1, 3)
đoán toàn dương (recall = 1,0000, Δ = 0); 8 fold sau (fold 14–21)
đoán gần như toàn dương (recall 0,98–0,995, TN chỉ 179–791 mẫu trên
~27.800). Δ +0,65 điểm của nhóm này không phải mô hình "học được"
biến động, mà là phần dư nhỏ trên nền "luôn đoán lớp đa số". Cấu hình
duy nhất có cân bằng lớp tương đối vẫn là (5, 2,0), và ở đó recall
lớp "biến động cao" trên vàng chỉ 0,00–0,31 (fold 0: 0,0000; fold 7:
0,2072; fold 13: 0,3081) — mô hình bỏ lỡ phần lớn các đợt biến động
cao thật, như trên BTC.

**Đảo chiều:**

| Symbol | Fold chốt H=5 | H=5: acc / Δ | Fold chốt H=60 | H=60: acc / Δ |
|--------|--------------|--------------|----------------|---------------|
| BTC | 4 | 0,5903 / −0,0000 | 18 | 0,8858 / +0,0000 |
| ETH | 5 | 0,5893 / +0,0001 | 17 | 0,8823 / +0,0000 |
| XAUUSD | **15** | **0,5719 / +0,0047** | 7 | 0,8715 / +0,0000 |

Điểm khác duy nhất đáng ghi: trên vàng, H=5 thắng lựa chọn trên val
ở 15/22 fold vì Δ trên val của nó hơi dương (tốt nhất fold 13:
+0,0106), trong khi trên BTC/ETH Δ val của H=5 ≤ 0 nên hòa-Δ thì
accuracy cao hơn của H=60 thắng. Đây là khác biệt về **lựa chọn cấu
hình**, không phải về bản chất bài toán: Δ +0,47 điểm vẫn kém ngưỡng
+3 điểm gần một bậc độ lớn, và ngay cả ở H=5 mô hình vàng cũng đoán
gần như toàn "đảo chiều" (recall 0,94–0,999; TN chỉ 25–796 mẫu) —
tức vẫn là "luôn đoán lớp đa số" với một lớp sơn mỏng, chỉ là lớp đa
số ở H=5 thấp hơn (57% so với 88% ở H=60) nên accuracy gộp trông
thấp hơn.

## 4. Phân tích theo cấu hình đã chốt và chế độ thị trường (vàng)

**Biến động / biên độ (cùng một mô hình):**

| Nhóm | Số fold | n | Accuracy | Baseline | Δ |
|------|---------|---|----------|----------|---|
| Cấu hình (5, 2,0) | 12 | 245.669 | 0,6003 | 0,5881 | **+0,0122** |
| Cấu hình (5, 1,0) | 10 | 252.381 | 0,7043 | 0,6978 | +0,0065 |
| Chế độ tăng mạnh | 3 | 51.139 | 0,5594 | 0,5345 | **+0,0249** |
| Chế độ tăng | 3 | 66.856 | 0,7065 | 0,7038 | +0,0027 |
| Chế độ đi ngang | 15 | 352.407 | 0,6647 | 0,6564 | +0,0083 |
| Chế độ giảm | 1 | 27.648 | 0,5477 | 0,5383 | +0,0094 |

Nhóm "tăng mạnh" có Δ cao nhất (+2,49 điểm, 3/3 fold dương, tốt
nhất fold 7: +0,0426) nhưng accuracy chỉ 55,94% — thấp nhất trong
các nhóm — và chỉ có 3 fold (12 tuần held-out). Đây là quan sát, không
phải bằng chứng đạt chuẩn: Δ vẫn < +3 điểm, accuracy cách xa 80%,
và nhóm nhỏ (3 fold) không đủ để kết luận "biến động dự báo được
trong xu hướng tăng mạnh". Đừng tách nhóm này ra để biện minh cho
tích hợp riêng theo chế độ.

**Đảo chiều:**

| Nhóm | Số fold | n | Accuracy | Baseline | Δ |
|------|---------|---|----------|----------|---|
| Cấu hình H=5 | 15 | 304.836 | 0,5719 | 0,5672 | +0,0047 |
| Cấu hình H=60 | 7 | 91.820 | 0,8715 | 0,8715 | +0,0000 |
| Chế độ tăng mạnh | 3 | 42.278 | 0,6567 | 0,6562 | +0,0005 |
| Chế độ tăng | 3 | 53.332 | 0,5622 | 0,5582 | +0,0041 |
| Chế độ đi ngang | 15 | 277.164 | 0,6591 | 0,6557 | +0,0034 |
| Chế độ giảm | 1 | 23.882 | 0,5834 | 0,5728 | +0,0106 |

Không nhóm chế độ nào của đảo chiều vượt +1,1 điểm. Fold đảo chiều
tốt nhất (fold 13, giảm, H=5): Δ +0,0106, accuracy 0,5834.

**Không có fold nào** trong 66 mục đạt đồng thời accuracy ≥ 80% và
Δ ≥ +3 điểm với CI không chứa 0 — tiêu chí tích hợp không thỏa ở bất
kỳ bài hay fold riêng lẻ nào (fold biến động tốt nhất về Δ: fold 7,
acc 0,5819, Δ +0,0426 — Δ cao nhất nhưng accuracy thấp; fold biến
động có accuracy cao nhất: fold 14, acc 0,7978 — gần 80% nhưng
Δ chỉ +0,0155 và đó là fold chốt (5, 1,0) với recall 0,9835, tức
gần như "luôn đoán dương").

## 5. Từng fold — vàng (XAUUSD)

Số liệu đầy đủ lưu tại `docs/ai-improvement-v2-vol-gold-manifest.json`
(mỗi fold kèm `val_table` đầy đủ 4–6 cấu hình trên validation).
Cột "Held-out" là ngày bắt đầu held-out của fold.

### 5.1. Bài biến động, XAUUSD

| Fold | Held-out | Chế độ | Cấu hình | n | Tỷ lệ dương | Acc | Base | Δ | CI 95% Δ | McNemar p | P | R | AUC | Confusion [TN,FP,FN,TP] |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 0 | 2025-02-28 | tăng | (5, 2.0) | 22974 | 0.2887 | 0.7113 | 0.7113 | +0.0000 | [+0.0000, +0.0000] | 1.0 | 0.0000 | 0.0000 | 0.5416 | [16342, 0, 6632, 0] |
| 1 | 2025-03-28 | tăng | (5, 1.0) | 16003 | 0.7222 | 0.7222 | 0.7222 | +0.0000 | [+0.0000, +0.0000] | 1.0 | 0.7222 | 1.0000 | 0.5602 | [0, 4445, 0, 11558] |
| 2 | 2025-04-25 | đi ngang | (5, 2.0) | 17511 | 0.2786 | 0.7214 | 0.7214 | +0.0000 | [-0.0004, +0.0004] | 0.7893 | 0.5000 | 0.0014 | 0.5452 | [12626, 7, 4871, 7] |
| 3 | 2025-05-23 | đi ngang | (5, 1.0) | 14054 | 0.7131 | 0.7131 | 0.7131 | +0.0000 | [+0.0000, +0.0000] | 1.0 | 0.7131 | 1.0000 | 0.5427 | [0, 4032, 0, 10022] |
| 4 | 2025-06-20 | đi ngang | (5, 2.0) | 10299 | 0.2986 | 0.7019 | 0.7014 | +0.0005 | [-0.0003, +0.0013] | 0.332 | 0.6471 | 0.0036 | 0.5510 | [7218, 6, 3064, 11] |
| 5 | 2025-07-18 | đi ngang | (5, 2.0) | 8141 | 0.3683 | 0.6351 | 0.6317 | +0.0033 | [-0.0004, +0.0071] | 0.094 | 0.5560 | 0.0447 | 0.5872 | [5036, 107, 2864, 134] |
| 6 | 2025-08-15 | tăng mạnh | (5, 2.0) | 7499 | 0.4631 | 0.5585 | 0.5369 | +0.0216 | [+0.0154, +0.0278] | 0.0 | 0.6446 | 0.1039 | 0.6020 | [3827, 199, 3112, 361] |
| 7 | 2025-09-12 | tăng mạnh | (5, 2.0) | 15993 | 0.4607 | 0.5819 | 0.5393 | +0.0426 | [+0.0366, +0.0485] | 0.0 | 0.6435 | 0.2072 | 0.6163 | [7779, 846, 5841, 1527] |
| 8 | 2025-10-10 | đi ngang | (5, 2.0) | 25360 | 0.3958 | 0.6205 | 0.6042 | +0.0163 | [+0.0127, +0.0199] | 0.0 | 0.5932 | 0.1309 | 0.6000 | [14422, 901, 8723, 1314] |
| 9 | 2025-11-07 | đi ngang | (5, 2.0) | 27074 | 0.4697 | 0.5375 | 0.5303 | +0.0071 | [+0.0020, +0.0123] | 0.0071 | 0.5190 | 0.2078 | 0.5425 | [11909, 2449, 10074, 2642] |
| 10 | 2025-12-05 | đi ngang | (5, 2.0) | 27644 | 0.4173 | 0.5886 | 0.5827 | +0.0059 | [+0.0009, +0.0109] | 0.0205 | 0.5166 | 0.2217 | 0.6146 | [13713, 2394, 8979, 2558] |
| 11 | 2026-01-02 | tăng mạnh | (5, 2.0) | 27647 | 0.4689 | 0.5467 | 0.5311 | +0.0156 | [+0.0096, +0.0216] | 0.0 | 0.5297 | 0.2964 | 0.5499 | [11272, 3411, 9122, 3842] |
| 12 | 2026-01-30 | đi ngang | (5, 2.0) | 27879 | 0.4569 | 0.5663 | 0.5431 | +0.0232 | [+0.0173, +0.0292] | 0.0 | 0.5451 | 0.3074 | 0.5896 | [11873, 3268, 8822, 3916] |
| 13 | 2026-02-27 | giảm | (5, 2.0) | 27648 | 0.4617 | 0.5477 | 0.5383 | +0.0094 | [+0.0032, +0.0156] | 0.003 | 0.5171 | 0.3081 | 0.5586 | [11210, 3673, 8832, 3933] |
| 14 | 2026-03-27 | đi ngang | (5, 1.0) | 27879 | 0.7823 | 0.7978 | 0.7823 | +0.0155 | [+0.0131, +0.0179] | 0.0 | 0.8025 | 0.9835 | 0.6279 | [791, 5279, 359, 21450] |
| 15 | 2026-04-24 | đi ngang | (5, 1.0) | 27645 | 0.6409 | 0.6490 | 0.6409 | +0.0081 | [+0.0065, +0.0097] | 0.0 | 0.6476 | 0.9923 | 0.6296 | [361, 9567, 137, 17580] |
| 16 | 2026-05-22 | đi ngang | (5, 1.0) | 27879 | 0.6870 | 0.6941 | 0.6870 | +0.0071 | [+0.0053, +0.0090] | 0.0 | 0.6953 | 0.9875 | 0.5262 | [438, 8288, 239, 18914] |
| 17 | 2026-06-19 | đi ngang | (5, 1.0) | 27879 | 0.6885 | 0.6950 | 0.6885 | +0.0065 | [+0.0048, +0.0082] | 0.0 | 0.6959 | 0.9893 | 0.5305 | [387, 8297, 205, 18990] |
| 18 | 2026-07-17 | tăng | (5, 1.0) | 27879 | 0.6871 | 0.6936 | 0.6871 | +0.0065 | [+0.0049, +0.0080] | 0.0 | 0.6936 | 0.9925 | 0.5404 | [324, 8399, 144, 19012] |
| 19 | 2026-08-14 | đi ngang | (5, 1.0) | 27405 | 0.6917 | 0.7005 | 0.6917 | +0.0089 | [+0.0071, +0.0106] | 0.0 | 0.7003 | 0.9911 | 0.5525 | [412, 8038, 169, 18786] |
| 20 | 2026-09-11 | đi ngang | (5, 1.0) | 27879 | 0.6951 | 0.6991 | 0.6951 | +0.0039 | [+0.0027, +0.0051] | 0.0 | 0.6992 | 0.9953 | 0.5373 | [200, 8299, 91, 19289] |
| 21 | 2026-10-09 | đi ngang | (5, 1.0) | 27879 | 0.6872 | 0.6899 | 0.6872 | +0.0027 | [+0.0015, +0.0039] | 0.0 | 0.6905 | 0.9946 | 0.5467 | [179, 8541, 104, 19055] |

### 5.2. Bài biên độ, XAUUSD (phần bù của biến động)

Bảng biên độ có accuracy / baseline / Δ / CI **đồng nhất** với bảng
biến động cùng fold, cùng cấu hình; chỉ precision/recall đổi vai trò
lớp dương ("ở trong biên" thay vì "vượt biên"), AUC giống nhau,
confusion hoán đổi [TN,FP,FN,TP].

| Fold | Held-out | Chế độ | Cấu hình | n | Tỷ lệ dương | Acc | Base | Δ | CI 95% Δ | McNemar p | P | R | AUC | Confusion [TN,FP,FN,TP] |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 0 | 2025-02-28 | tăng | (5, 2.0) | 22974 | 0.7113 | 0.7113 | 0.7113 | +0.0000 | [+0.0000, +0.0000] | 1.0 | 0.7113 | 1.0000 | 0.5416 | [0, 6632, 0, 16342] |
| 1 | 2025-03-28 | tăng | (5, 1.0) | 16003 | 0.2778 | 0.7222 | 0.7222 | +0.0000 | [+0.0000, +0.0000] | 1.0 | 0.0000 | 0.0000 | 0.5602 | [11558, 0, 4445, 0] |
| 2 | 2025-04-25 | đi ngang | (5, 2.0) | 17511 | 0.7214 | 0.7214 | 0.7214 | +0.0000 | [-0.0004, +0.0004] | 0.7893 | 0.7216 | 0.9994 | 0.5452 | [7, 4871, 7, 12626] |
| 3 | 2025-05-23 | đi ngang | (5, 1.0) | 14054 | 0.2869 | 0.7131 | 0.7131 | +0.0000 | [+0.0000, +0.0000] | 1.0 | 0.0000 | 0.0000 | 0.5427 | [10022, 0, 4032, 0] |
| 4 | 2025-06-20 | đi ngang | (5, 2.0) | 10299 | 0.7014 | 0.7019 | 0.7014 | +0.0005 | [-0.0003, +0.0013] | 0.332 | 0.7020 | 0.9992 | 0.5510 | [11, 3064, 6, 7218] |
| 5 | 2025-07-18 | đi ngang | (5, 2.0) | 8141 | 0.6317 | 0.6351 | 0.6317 | +0.0033 | [-0.0004, +0.0071] | 0.094 | 0.6375 | 0.9792 | 0.5872 | [134, 2864, 107, 5036] |
| 6 | 2025-08-15 | tăng mạnh | (5, 2.0) | 7499 | 0.5369 | 0.5585 | 0.5369 | +0.0216 | [+0.0154, +0.0278] | 0.0 | 0.5515 | 0.9506 | 0.6020 | [361, 3112, 199, 3827] |
| 7 | 2025-09-12 | tăng mạnh | (5, 2.0) | 15993 | 0.5393 | 0.5819 | 0.5393 | +0.0426 | [+0.0366, +0.0485] | 0.0 | 0.5711 | 0.9019 | 0.6163 | [1527, 5841, 846, 7779] |
| 8 | 2025-10-10 | đi ngang | (5, 2.0) | 25360 | 0.6042 | 0.6205 | 0.6042 | +0.0163 | [+0.0127, +0.0199] | 0.0 | 0.6231 | 0.9412 | 0.6000 | [1314, 8723, 901, 14422] |
| 9 | 2025-11-07 | đi ngang | (5, 2.0) | 27074 | 0.5303 | 0.5375 | 0.5303 | +0.0071 | [+0.0020, +0.0123] | 0.0071 | 0.5417 | 0.8294 | 0.5425 | [2642, 10074, 2449, 11909] |
| 10 | 2025-12-05 | đi ngang | (5, 2.0) | 27644 | 0.5827 | 0.5886 | 0.5827 | +0.0059 | [+0.0009, +0.0109] | 0.0205 | 0.6043 | 0.8514 | 0.6146 | [2558, 8979, 2394, 13713] |
| 11 | 2026-01-02 | tăng mạnh | (5, 2.0) | 27647 | 0.5311 | 0.5467 | 0.5311 | +0.0156 | [+0.0096, +0.0216] | 0.0 | 0.5527 | 0.7677 | 0.5499 | [3842, 9122, 3411, 11272] |
| 12 | 2026-01-30 | đi ngang | (5, 2.0) | 27879 | 0.5431 | 0.5663 | 0.5431 | +0.0232 | [+0.0173, +0.0292] | 0.0 | 0.5737 | 0.7842 | 0.5896 | [3916, 8822, 3268, 11873] |
| 13 | 2026-02-27 | giảm | (5, 2.0) | 27648 | 0.5383 | 0.5477 | 0.5383 | +0.0094 | [+0.0032, +0.0156] | 0.003 | 0.5593 | 0.7532 | 0.5586 | [3933, 8832, 3673, 11210] |
| 14 | 2026-03-27 | đi ngang | (5, 1.0) | 27879 | 0.2177 | 0.7978 | 0.7823 | +0.0155 | [+0.0131, +0.0179] | 0.0 | 0.6878 | 0.1303 | 0.6279 | [21450, 359, 5279, 791] |
| 15 | 2026-04-24 | đi ngang | (5, 1.0) | 27645 | 0.3591 | 0.6490 | 0.6409 | +0.0081 | [+0.0065, +0.0097] | 0.0 | 0.7249 | 0.0364 | 0.6296 | [17580, 137, 9567, 361] |
| 16 | 2026-05-22 | đi ngang | (5, 1.0) | 27879 | 0.3130 | 0.6941 | 0.6870 | +0.0071 | [+0.0053, +0.0090] | 0.0 | 0.6470 | 0.0502 | 0.5262 | [18914, 239, 8288, 438] |
| 17 | 2026-06-19 | đi ngang | (5, 1.0) | 27879 | 0.3115 | 0.6950 | 0.6885 | +0.0065 | [+0.0048, +0.0082] | 0.0 | 0.6537 | 0.0446 | 0.5305 | [18990, 205, 8297, 387] |
| 18 | 2026-07-17 | tăng | (5, 1.0) | 27879 | 0.3129 | 0.6936 | 0.6871 | +0.0065 | [+0.0049, +0.0080] | 0.0 | 0.6923 | 0.0371 | 0.5404 | [19012, 144, 8399, 324] |
| 19 | 2026-08-14 | đi ngang | (5, 1.0) | 27405 | 0.3083 | 0.7005 | 0.6917 | +0.0089 | [+0.0071, +0.0106] | 0.0 | 0.7091 | 0.0488 | 0.5525 | [18786, 169, 8038, 412] |
| 20 | 2026-09-11 | đi ngang | (5, 1.0) | 27879 | 0.3049 | 0.6991 | 0.6951 | +0.0039 | [+0.0027, +0.0051] | 0.0 | 0.6873 | 0.0235 | 0.5373 | [19289, 91, 8299, 200] |
| 21 | 2026-10-09 | đi ngang | (5, 1.0) | 27879 | 0.3128 | 0.6899 | 0.6872 | +0.0027 | [+0.0015, +0.0039] | 0.0 | 0.6325 | 0.0205 | 0.5467 | [19055, 104, 8541, 179] |

### 5.3. Bài đảo chiều, XAUUSD

| Fold | Held-out | Chế độ | Cấu hình | n | Tỷ lệ dương | Acc | Base | Δ | CI 95% Δ | McNemar p | P | R | AUC | Confusion [TN,FP,FN,TP] |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 0 | 2025-02-28 | tăng | 5 | 18582 | 0.5424 | 0.5430 | 0.5424 | +0.0006 | [-0.0000, +0.0013] | 0.0744 | 0.5428 | 0.9987 | 0.5187 | [25, 8479, 13, 10065] |
| 1 | 2025-03-28 | tăng | 5 | 12568 | 0.5691 | 0.5689 | 0.5691 | -0.0002 | [-0.0026, +0.0021] | 0.8935 | 0.5703 | 0.9842 | 0.5117 | [110, 5305, 113, 7040] |
| 2 | 2025-04-25 | đi ngang | 60 | 12487 | 0.8643 | 0.8643 | 0.8643 | +0.0000 | [+0.0000, +0.0000] | 1.0 | 0.8643 | 1.0000 | 0.5069 | [0, 1694, 0, 10793] |
| 3 | 2025-05-23 | đi ngang | 60 | 10496 | 0.8642 | 0.8642 | 0.8642 | +0.0000 | [+0.0000, +0.0000] | 1.0 | 0.8642 | 1.0000 | 0.5431 | [0, 1425, 0, 9071] |
| 4 | 2025-06-20 | đi ngang | 60 | 7127 | 0.8936 | 0.8936 | 0.8936 | +0.0000 | [+0.0000, +0.0000] | 1.0 | 0.8936 | 1.0000 | 0.5185 | [0, 758, 0, 6369] |
| 5 | 2025-07-18 | đi ngang | 60 | 5813 | 0.8736 | 0.8736 | 0.8736 | +0.0000 | [+0.0000, +0.0000] | 1.0 | 0.8736 | 1.0000 | 0.5688 | [0, 735, 0, 5078] |
| 6 | 2025-08-15 | tăng mạnh | 5 | 6315 | 0.5568 | 0.5536 | 0.5568 | -0.0032 | [-0.0078, +0.0015] | 0.2022 | 0.5572 | 0.9656 | 0.5187 | [101, 2698, 121, 3395] |
| 7 | 2025-09-12 | tăng mạnh | 60 | 12229 | 0.8578 | 0.8578 | 0.8578 | +0.0000 | [+0.0000, +0.0000] | 1.0 | 0.8578 | 1.0000 | 0.5464 | [0, 1739, 0, 10490] |
| 8 | 2025-10-10 | đi ngang | 5 | 21154 | 0.5698 | 0.5640 | 0.5698 | -0.0059 | [-0.0081, -0.0037] | 0.0 | 0.5687 | 0.9715 | 0.5160 | [220, 8880, 344, 11710] |
| 9 | 2025-11-07 | đi ngang | 60 | 22783 | 0.8761 | 0.8761 | 0.8761 | +0.0000 | [+0.0000, +0.0000] | 1.0 | 0.8761 | 1.0000 | 0.5306 | [0, 2822, 0, 19961] |
| 10 | 2025-12-05 | đi ngang | 60 | 20885 | 0.8744 | 0.8744 | 0.8744 | +0.0000 | [+0.0000, +0.0000] | 1.0 | 0.8744 | 1.0000 | 0.5484 | [0, 2623, 0, 18262] |
| 11 | 2026-01-02 | tăng mạnh | 5 | 23734 | 0.5787 | 0.5805 | 0.5787 | +0.0018 | [+0.0006, +0.0030] | 0.0038 | 0.5803 | 0.9939 | 0.5375 | [127, 9872, 84, 13651] |
| 12 | 2026-01-30 | đi ngang | 5 | 23845 | 0.5662 | 0.5710 | 0.5662 | +0.0048 | [+0.0032, +0.0064] | 0.0 | 0.5697 | 0.9897 | 0.5400 | [253, 10091, 139, 13362] |
| 13 | 2026-02-27 | giảm | 5 | 23882 | 0.5728 | 0.5834 | 0.5728 | +0.0106 | [+0.0085, +0.0127] | 0.0 | 0.5803 | 0.9855 | 0.5397 | [452, 9750, 199, 13481] |
| 14 | 2026-03-27 | đi ngang | 5 | 22801 | 0.5844 | 0.5934 | 0.5844 | +0.0090 | [+0.0068, +0.0112] | 0.0 | 0.5916 | 0.9831 | 0.5265 | [430, 9045, 225, 13101] |
| 15 | 2026-04-24 | đi ngang | 5 | 21498 | 0.5375 | 0.5449 | 0.5375 | +0.0073 | [+0.0046, +0.0101] | 0.0 | 0.5430 | 0.9679 | 0.5169 | [529, 9413, 371, 11185] |
| 16 | 2026-05-22 | đi ngang | 5 | 21562 | 0.5700 | 0.5721 | 0.5700 | +0.0021 | [-0.0015, +0.0057] | 0.2633 | 0.5766 | 0.9389 | 0.5167 | [796, 8475, 751, 11540] |
| 17 | 2026-06-19 | đi ngang | 5 | 21043 | 0.5764 | 0.5829 | 0.5764 | +0.0065 | [+0.0039, +0.0090] | 0.0 | 0.5826 | 0.9749 | 0.5269 | [441, 8472, 305, 11825] |
| 18 | 2026-07-17 | tăng | 5 | 22182 | 0.5652 | 0.5746 | 0.5652 | +0.0094 | [+0.0071, +0.0117] | 0.0 | 0.5720 | 0.9817 | 0.5159 | [437, 9208, 229, 12308] |
| 19 | 2026-08-14 | đi ngang | 5 | 21778 | 0.5662 | 0.5756 | 0.5662 | +0.0094 | [+0.0070, +0.0118] | 0.0 | 0.5733 | 0.9801 | 0.5337 | [450, 8997, 245, 12086] |
| 20 | 2026-09-11 | đi ngang | 5 | 22338 | 0.5680 | 0.5736 | 0.5680 | +0.0056 | [+0.0036, +0.0076] | 0.0 | 0.5725 | 0.9842 | 0.5232 | [325, 9324, 200, 12489] |
| 21 | 2026-10-09 | đi ngang | 5 | 21554 | 0.5726 | 0.5757 | 0.5726 | +0.0032 | [+0.0011, +0.0052] | 0.0035 | 0.5760 | 0.9814 | 0.5270 | [298, 8915, 230, 12111] |

## 6. Đọc kết quả đúng cách — vàng có đổi kết luận B3 không?

**Không.** Vàng xác nhận cả ba kết luận của B3, và bổ sung một sắc
thái quan trọng:

- **Biến động:** có tín hiệu xếp hạng yếu thật trên cả ba symbol
  (AUC > 0,5 ở mọi fold vàng, BTC, ETH; Δ gộp dương có ý nghĩa thống
  kê ở cả ba), nhưng độ mạnh xếp theo symbol: **BTC +3,14 > vàng
  +0,93 > ETH +0,25 điểm**. Tín hiệu biến động của BTC không phải
  tính chất chung — nó mạnh nhất trên BTC, yếu hơn nhiều trên vàng,
  gần như bằng 0 trên ETH. Không symbol nào đủ gần 80% accuracy.
  Giả thuyết "volatility clustering là phổ quát nên sẽ tái lập ở mọi
  thị trường" bị bác ở mức độ mạnh: có chùm biến động ở khắp nơi,
  nhưng mức độ khai thác được bằng logistic 22 đặc trưng này khác
  nhau rõ rệt theo symbol.
- **Đảo chiều:** trên cả ba symbol, mô hình tối ưu theo kỷ luật val
  đều suy biến về "luôn đoán đảo chiều" ở chân trời dài, và ở chân
  trời ngắn H=5 Δ cũng chỉ loanh quanh 0 (BTC −0,00; ETH +0,01;
  vàng +0,47 điểm). Vàng là nơi H=5 "thắng" nhiều nhất (15/22 fold
  chốt H=5) — nhưng +0,47 điểm vẫn là con số không dùng được. Đảo
  chiều sau nhịp chạy không dự báo được bằng giá quá khứ — kết luận
  này nay đứng trên 3 symbol, 1.850.040 mẫu held-out (740.162 BTC +
  713.222 ETH + 396.656 vàng).
- **Biên độ:** là phần bù của biến động trên cả ba symbol — không có
  thông tin độc lập nào thêm.
- **H=60 suy biến** trên cả ba symbol — tính chất của nhãn, không
  phải của mô hình hay của symbol.

## 7. Cách dùng trong app — không đề xuất gì thêm

**Kết quả mục 3–5: không bài nào đạt tiêu chí — KHÔNG tích hợp gì,
không đề xuất cách dùng mới nào cho vàng.** Đề xuất thiết kế có điều
kiện ở B3 mục 8 (`ai-vol`, `ai-reversal`, `ai-range`) vẫn chỉ còn giá
trị tham khảo cho tương lai, không áp dụng cho vàng lúc này. Đặc biệt:

- Không dùng Δ +0,93 điểm của biến động vàng (dù CI không chứa 0)
  để bật cảnh báo "biến động cao sắp tới": accuracy 65,3%, recall
  lớp biến động cao tối đa 0,31 — cứ 10 đợt biến động cao thật thì
  mô hình bỏ lỡ ít nhất 7.
- Không dùng accuracy 87,15% của 7 fold đảo chiều H=60: Δ = 0,0000,
  mô hình đoán đảo chiều ở mọi mẫu — con số này bằng đúng "luôn đoán
  đảo chiều", không phải năng lực dự báo.
- Không tách riêng nhóm "tăng mạnh" (Δ +2,49 điểm biến động) để tích
  hợp theo chế độ: 3 fold, accuracy 55,9%, vẫn dưới mọi ngưỡng.

## 8. Tái tạo

```sh
# Tu repo root, tren file vang 915.000 nen (hoac file mo rong — cac fold
# neo theo timestamp nen ket qua gold_folds khong doi):
python3 scripts/train_ai_trend_v3_vol_gold.py --epochs 150 \
  --out docs/ai-improvement-v2-vol-gold-manifest.json
```

File giao:

- `scripts/train_ai_trend_v3_vol_gold.py` — script chạy (tái dùng
  `train_ai_trend_v3_vol.py`, chỉ thay fold/mask sang vàng).
- `docs/ai-improvement-v2-vol-gold-manifest.json` — kết quả đầy đủ
  66 mục fold (mỗi fold kèm `val_table` toàn bộ cấu hình trên
  validation, held-out một lần cho cấu hình đã chốt, confusion,
  AUC, baseline quy tắc).
- `docs/ai-improvement-v2-vol-gold.md` — báo cáo này.
- `docs/ai-improvement-v2-vol.md` và
  `docs/ai-improvement-v2-vol-manifest.json` (B3 gốc) **không sửa**.

Ghi chú kiểm chứng: số BTC/ETH ở mục 3.2 được tính lại từ JSON B3
gốc (`docs/ai-improvement-v2-vol-manifest.json`) bằng cùng công thức
gộp và khớp với báo cáo B3 (Δ BTC +0,0313 do làm tròn, báo cáo ghi
+0,0314; còn lại khớp tuyệt đối). Mọi số vàng trong báo cáo này đều
lấy từ JSON vàng, không chép tay từ log.
