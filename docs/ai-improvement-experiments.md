# Vòng cải thiện chỉ báo AI `ai-trend` — báo cáo thử nghiệm (v2)

Ngày: 2026-11-29 · Script: `scripts/train_ai_trend_v2.py` ·
File trọng số ứng viên: `packages/indicators/src/ai/weights-v2.json` ·
Dữ liệu: `fixtures/xauusd_m1_45d.csv` (vàng thật, Twelve Data) ·
Mô hình v1 tham chiếu: `docs/ai-model.md`, `docs/ai-backtest.md`

> **Không phải khuyến nghị đầu tư.** Mọi số liệu dưới đây là đo trên dữ
> liệu lịch sử, chưa tính phí / trượt giá / khớp lệnh.

## 0. Kết luận trước — đọc đoạn này là đủ

**Mục tiêu ≥80% accuracy cho mô hình dự báo (ai-trend) KHÔNG đạt được
theo bất kỳ định nghĩa hợp lý nào đã thử.**

- Số tốt nhất trên tập held-out (đánh giá **một lần duy nhất**, sau khi
  đã chốt mô hình trên validation): **accuracy 0,4627**, so với baseline
  "luôn đoán lớp đa số (down)" **0,4632** — tức là mô hình **không hơn
  gì đoán mò lớp đa số** (Δ −0,05 điểm phần trăm).
- Lọc theo ngưỡng tin cậy cũng không cứu được: trên validation, H=60 ở
  ngưỡng confidence ≥0,5 đạt **0,6071 với coverage 38,6%** — nhưng con
  số này **không tái lập trên held-out** (0,4306 với coverage 59,5%,
  thậm chí thấp hơn accuracy toàn tập). Ngưỡng ≥0,7 trên held-out đạt
  1,0 nhưng chỉ trên **15 mẫu** — vô nghĩa thống kê.
- Mọi đòn bẩy đã thử (huấn luyện riêng cho vàng, chân trời dài hơn,
  thêm 4 đặc trưng đa khung, hồi quy bậc 2, cây quyết định, boosting
  SAMME, điều chỉnh L2, hệ số nhân lớp sideways) đều cho accuracy trên
  validation **thấp hơn hoặc bằng baseline lớp đa số** (xem bảng mục 5).
  Chênh lệch lớn nhất giữa các mô hình chỉ ~1,2 điểm phần trăm — trong
  khoảng nhiễu (sai số chuẩn của accuracy trên ~7.500 mẫu ≈ 0,56 điểm).
- Mô hình cuối đề xuất làm **ứng viên** `weights-v2.json`: logistic
  regression, 10 đặc trưng gốc, **H=60** (1 giờ), huấn luyện riêng trên
  vàng, đã loại nến đóng cửa cuối tuần. Đây là cấu hình có Δ so với
  baseline tốt nhất trên validation (+0,04 điểm) và là cấu hình duy nhất
  có tập con tin cậy cao vượt 60% trên validation — nhưng trên held-out
  nó vẫn chỉ bằng baseline. **Không nên coi đây là "mô hình tốt hơn
  v1"** — nó chỉ là ứng viên ít tệ nhất trong một vòng thử nghiệm mà
  mọi ứng viên đều yếu. Quyết định có tích hợp vào TypeScript hay không
  thuộc về điều phối viên / người dùng (xem mục 9–10).

## 1. Tái tạo số v1 trên BTC (sanity-check)

Lệnh: `python3 scripts/train_ai_trend.py` (dùng CSV sẵn có).

- Accuracy held-out: **0,4066**, baseline lớp đa số (down): 0,3800 —
  **khớp tuyệt đối** với `docs/ai-model.md` mục 1.6.
- Confusion matrix khớp tuyệt đối: `[[1206, 0, 1943], [710, 0, 1553],
[974, 0, 2343]]`; sideways precision/recall = 0/0.
- Lưu ý: script v1 ghi lại `weights-v1.json` với format JSON khác
  (xuống dòng từng số) nhưng giá trị không đổi — đã restore file về
  đúng bản commit, `weights-v1.json` không thay đổi nội dung.

## 2. Chất lượng dữ liệu vàng — kiểm chứng lại 5 phát hiện + quyết định

Dữ liệu: **65.623 nến M1 XAUUSD thật**, 2026-10-15 00:00 →
2026-11-29 13:42 UTC, `ts,open,high,low,close,volume` (volume = 0 vì
Twelve Data không trả volume cho XAU/USD). Close 4.111,86 → 3.654,48;
min 3.427,59 / max 4.198,49 (giá giảm mạnh trong cửa sổ dữ liệu).

### 2.1. Kiểm chứng từng phát hiện

| #   | Phát hiện ban đầu                                                                                                | Kết quả kiểm chứng                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Chuỗi liên tục 24/7, 0 khoảng trống 60 s — kể cả cuối tuần (thứ 7: 10.080 nến, chủ nhật: 9.463 nến)              | **Đúng.** 0 gaps trên toàn bộ 65.623 nến; thứ 7: 10.080, chủ nhật: 9.463 nến. Thị trường vàng đóng cửa Fri 22:00 → Sun 22:00 UTC theo đặc tả GD1 §6, nhưng file vẫn có nến.                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2   | Nến cuối tuần gần như đứng yên: median \|close−open\| thứ 7+chủ nhật ≈ 0,056 so với thứ 2–thứ 6 ≈ 0,98 (~18 lần) | **Đúng.** Thứ 7: 0,0547; chủ nhật: 0,0576; thứ 2–thứ 6: 0,9793 (≈ 18 lần). Bổ sung: mean true range trong cửa sổ đóng cửa 0,1356 so với giờ mở cửa 1,9754 (≈ 14,6 lần); median \|close[t]−close[t−1]\| đóng cửa 0,0828 so với mở cửa 0,8175 (≈ 10 lần).                                                                                                                                                                                                                                                                                                                                                                      |
| 3   | open[t] hầu như không bao giờ bằng close[t−1] (XAU: 100%, BTC: 48,7%)                                            | **Cần sửa số và cách diễn giải.** Đo lại: XAU open[t]==close[t−1] đúng **0,0% (1/65.622)**; BTC **51,3%** (không phải 48,7% — chênh lệch có thể do cách đếm; số đo lại là 51,3% toàn tập, 51,0% riêng thứ 2–thứ 6). **Đây là khác biệt quy ước feed, không phải lỗi dữ liệu:** XAU thứ 2–thứ 6 có median \|open[t]−close[t−1]\| = 0,3438 (mean 0,5184) — open là giá quote đầu phút, không phải close phút trước; BTC (Binance, 2 chữ số thập phân) có median 0,00 / mean 0,0396 nên trùng nhau thường xuyên do làm tròn. Không có bằng chứng đây là dữ liệu sai; các đặc trưng dùng close nên không bị ảnh hưởng trực tiếp. |
| 4   | open lặp lại đúng giá trị ở lag 6 giờ trong ~10% trường hợp (thứ 7: ~19%)                                        | **Đúng và còn nặng hơn khi tách theo ngày.** Toàn tập 10,12%; thứ 7: 19,20%; **chủ nhật: 49,32%**; thứ 2–thứ 6: **0,00%**; BTC: 0,01%. Bằng chứng mạnh hơn: số giá trị open khác nhau mỗi chủ nhật chỉ ~200–280 / 1.440 nến (18/10: 283; 25/10: 282; 01/11: 196; 08/11: 254; 15/11: 243; 22/11: 224); **chủ nhật 29/11: đúng 1 giá trị open (3.654,50994) cho cả 823 nến** — open đóng băng cả ngày trong khi close vẫn nhúc nhích (8.223 close khác nhau / 9.463 nến chủ nhật). 12 nến đầu tiên của chủ nhật 18/10 đều có open = 4.164,6711. Open cuối tuần là một mốc neo cũ lặp lại, không phải giá giao dịch.            |
| 5   | Giá giảm mạnh: close ~4.112 → ~3.654, min 3.427 / max 4.198                                                      | **Đúng.** Close đầu 4.111,86; cuối 3.654,48; min 3.427,59; max 4.198,49. Toàn bộ cửa sổ 45 ngày là một xu hướng giảm lớn với các nhịp hồi — hệ quả: lớp down chiếm đa số trong nhiều cửa sổ, baseline "luôn đoán down" bị đẩy lên cao (55% ở H=60 trên validation).                                                                                                                                                                                                                                                                                                                                                          |

### 2.2. Quyết định: LOẠI nến trong cửa sổ đóng cửa khỏi train/val/held-out

**Quyết định: loại.** Lý do:

1. Nến cuối tuần không phải giá giao dịch thật: open đóng băng hàng
   giờ (bằng chứng mục 2.1.4), biên độ nhỏ hơn ~15 lần, không có
   consecutive close nào trùng nhau nhưng giá trị open thì lặp lại
   tới 49% ở lag 6 giờ — đây là "filler" tổng hợp của nhà cung cấp
   dữ liệu, không phải thị trường.
2. Nhãn trong cửa sổ đóng cửa bị lệch nặng về sideways: H=5 có 54,0%
   sideways (giờ mở cửa: 28,2%); H=15: 56,6% (mở cửa: 17,5%); H=60:
   **88,6%** (mở cửa: 8,9%). Giữ lại các mẫu này sẽ dạy mô hình rằng
   "cuối tuần thì đi ngang" — một quy luật giả, và làm phồng accuracy
   của bất kỳ mô hình nào đoán sideways.
3. App cũng tạm dừng cảnh báo trong cửa sổ này (đặc tả GD1 §6), nên
   mô hình không cần dự báo lúc thị trường đóng cửa.

**Định nghĩa ranh giới chính xác (đã implement trong
`train_ai_trend_v2.py:validity_mask`):** cửa sổ đóng cửa = nến có
giờ UTC rơi vào **thứ 6 ≥ 22:00, hoặc thứ 7 (cả ngày), hoặc chủ nhật
< 22:00**. Một mẫu tại chỉ số `t` chỉ hợp lệ khi **không có nến nào
trong đoạn `[t−lookback, t+H]`** rơi vào cửa sổ đóng cửa, với
`lookback = 54` cho bộ 10 đặc trưng gốc (cửa sổ EMA55) và `lookback =
224` cho bộ mở rộng (cửa sổ RSI M15). Điều này loại cả ba loại mẫu
nhiễm:

- mẫu có `t` nằm trong cửa sổ đóng cửa;
- mẫu có cửa sổ nhãn `[t, t+H]` cắt qua biên đóng/mở cửa (ví dụ thứ 6
  21:58 với H=5 — nhãn dùng nến 22:03 đã đóng cửa);
- mẫu ngay sau khi mở cửa (chủ nhật 22:00–22:54) mà cửa sổ đặc trưng
  vẫn chứa nến đóng cửa.

Hệ quả về số lượng: H=5 loại 20.017/65.564 mẫu (30,5%); H=60 loại
20.347/65.509 mẫu (31,1%). Held-out sau khi lọc chỉ còn các mẫu từ
20/11 10:58 → 27/11 20:59 UTC (mẫu H=60 hợp lệ cuối cùng là thứ 6
27/11 20:59 vì nhãn cần tới 21:59, ngay trước 22:00 đóng cửa).

**Caveat ghi rõ:** các chỉ báo đệ quy (EMA/RSI/ATR) được tính trên toàn
bộ chuỗi nến, nên giá trị tại `t` vẫn chịu ảnh hưởng suy giảm theo
cấp số nhân của các nến đóng cửa cũ hơn `lookback` (trọng số còn lại
sau 55 nến của EMA55 ≈ 13%). Không thể triệt tiêu hoàn toàn nếu không
khởi động lại chỉ báo mỗi thứ 2 — app cũng không làm vậy (state chỉ
báo chạy liên tục). Ảnh hưởng này là nhỏ và được chấp nhận, ghi rõ ở
đây thay vì giấu.

## 3. Phương pháp và kỷ luật chọn mô hình

- **Chia theo thời gian, không xáo trộn:** 80% đầu (nến 0–52.497) =
  vùng train; 20% cuối = held-out. Mẫu train cuối cùng có
  `close[t+H]` trước ranh giới (quy tắc như v1).
- **Vùng train chia tiếp 80/20 theo thời gian** thành train-sub /
  validation (ví dụ H=5: train-sub 30.195 mẫu 15/10 → 13/11 04:04;
  val 7.549 mẫu 13/11 04:05 → 20/11 10:52). **Mọi lựa chọn** (horizon,
  feature, ngưỡng tin cậy, L2, loại model, hệ số nhân lớp) **chỉ quyết
  trên validation.**
- **Số lần đánh giá trên held-out: 2 lần — và chỉ 1 lần trong số đó
  dùng để chốt mô hình:**
  1. `transfer`: đo mô hình v1 (đã huấn luyện xong trên BTC, không
     thay đổi) trên held-out vàng — phép đo chuyển đổi, **không dùng
     để chọn mô hình**.
  2. `final`: sau khi chốt cấu hình trên validation, fit lại trên toàn
     bộ vùng train (train-sub + val) rồi đánh giá **một lần duy nhất**
     trên held-out → số liệu mục 7 + `weights-v2.json`.
  3. Tất cả các lệnh `--mode explore` đều không chạm tới held-out
     (script không tính / không in bất kỳ số liệu held-out nào ở chế
     độ này). File `weights-v2.json` được kiểm chứng bằng replay
     (nạp lại JSON và tính lại — ra đúng 0,4627, khớp tuyệt đối với
     lần chạy final; đây là kiểm tra tính toàn vẹn của artifact, không
     phải một lần đánh giá mới để chọn mô hình).
- **Lưu ý về xung đột giữa yêu cầu "so sánh H trên cùng tập held-out"
  và kỷ luật "không tune trên held-out":** báo cáo này tuân theo kỷ
  luật bắt buộc — so sánh chân trời được thực hiện **trên validation**
  (mục 5.1), held-out chỉ đo một lần cho cấu hình đã chốt. Đo cả ba
  chân trời trên held-out rồi mới chọn sẽ là 3 lần nhìn held-out để
  chọn mô hình.
- Chuẩn hoá z-score dùng mean/std của tập fit (train-sub ở explore,
  toàn bộ vùng train ở final). Seed 42, deterministic. Không gọi API
  Twelve Data; không có API key nào trong file, log hay commit.

## 4. Tái tạo số v1 — xem mục 1 (0,4066, khớp tuyệt đối)

## 5. Kết quả từng đòn bẩy (trên VALIDATION — trừ khi ghi rõ khác)

Val vàng sau khi loại nến đóng cửa: 13/11 → 20/11/2026, ~7.500 mẫu
tùy cấu hình. Sai số chuẩn của accuracy trên mẫu cỡ này ≈ 0,56 điểm
phần trăm — chênh lệch dưới ~1,1 điểm giữa hai cấu hình chưa đủ để
kết luận vượt trội.

### 5.1. Chân trời dài hơn (cùng 10 đặc trưng gốc, logreg, L2=1e-3)

| H                         | n (val) | Accuracy val | Baseline đa số | Δ         | Gating conf≥0,5 (coverage / acc)  |
| ------------------------- | ------- | ------------ | -------------- | --------- | --------------------------------- |
| 5                         | 7.549   | 0,3806       | 0,3950 (down)  | −1,44     | 0% / — (không mẫu nào conf ≥ 0,5) |
| 15                        | 7.537   | 0,4702       | 0,4766 (down)  | −0,64     | 0,86% / 0,5077                    |
| 60                        | 7.483   | 0,5506       | 0,5502 (down)  | **+0,04** | **38,57% / 0,6071**               |
| 120 (thêm, ngoài yêu cầu) | 7.411   | 0,6134       | 0,6164 (down)  | −0,30     | 87,63% / 0,6198                   |

Nhận xét:

- Accuracy tuyệt đối tăng theo H **chỉ vì baseline tăng theo H**
  (xu hướng giảm kéo dài làm lớp down ngày càng áp đảo: 39,5% ở H=5
  → 55,0% ở H=60 → 61,6% ở H=120). Δ so với baseline ≈ 0 ở mọi H —
  mô hình không cộng thêm kỹ năng nào ngoài việc bắt chước lớp đa số.
- Confusion H=60 trên val: up precision 0,4561 / recall **0,0399**;
  down precision 0,5537 / recall **0,9743**; sideways 0/0. Mô hình
  gần như luôn đoán down.
- Lớp sideways không bao giờ được đoán theo argmax ở mọi H với logreg
  gốc (như v1 trên BTC).
- **Số mẫu held-out khác nhau theo H ở đuôi** (do nhãn cần `close[t+H]`
  và quy tắc loại cuối tuần): H=5: 7.798; H=15: 7.778; H=60: 7.688 —
  nhưng các số này chỉ dùng cho final/transfer, không dùng để so sánh
  H (so sánh H dùng validation, xem mục 3).

### 5.2. Huấn luyện riêng cho vàng (so với v1 huấn luyện trên BTC)

- Vàng, H=5, logreg gốc, val: **0,3806** (baseline 0,3950, Δ −1,44).
- v1 (BTC) trên held-out BTC: 0,4066 (baseline 0,3800, Δ +2,66).
- v1 (BTC) chuyển sang held-out vàng H=5: **0,3865** (baseline 0,3666,
  Δ +1,99) — xem mục 6.
- Kết luận: huấn luyện riêng cho vàng **không cải thiện** Δ so với
  baseline trên cửa sổ validation này; mô hình BTC chuyển sang vàng
  thậm chí có Δ tốt hơn — nhưng hai phép đo ở hai cửa sổ thời gian
  khác nhau (val 13–20/11 vs held-out 20–27/11) nên không so trực
  tiếp được. Điểm chung: mọi con số đều quanh 0,38–0,39 ở H=5, tức
  là quanh mức đoán mò.

### 5.3. Thêm đặc trưng đa khung (M5/M15 gộp từ M1)

Định nghĩa chính xác 4 đặc trưng mới (chỉ dùng nến M5/M15 **đã đóng**
tại thời điểm `t` — thanh chứa `t` chưa đóng thì không dùng):

| #   | Tên                  | Định nghĩa                                                                         |
| --- | -------------------- | ---------------------------------------------------------------------------------- |
| 11  | `ema21_slope_m5_atr` | `(EMA21_M5[k] − EMA21_M5[k−1]) / ATR[t]`, `k` = thanh M5 đã đóng cuối cùng tại `t` |
| 12  | `ret15_atr`          | `(c[t] − c[t−15]) / ATR[t]`                                                        |
| 13  | `ret60_atr`          | `(c[t] − c[t−60]) / ATR[t]`                                                        |
| 14  | `rsi_m15_centered`   | `(RSI14 trên nến M15[k] − 50) / 50`, `k` = thanh M15 đã đóng cuối cùng tại `t`     |

So sánh trên **cùng tập mẫu** (first_idx = 224 cho cả hai để công
bằng — bộ mở rộng cần warmup 224 nến cho RSI M15):

| H   | Base (10 f.)     | Mở rộng (14 f.)   | Chênh lệch |
| --- | ---------------- | ----------------- | ---------- |
| 5   | 0,3810 (n=7.515) | 0,3827 (n=7.345*) | **+0,17**  |
| 60  | 0,5480 (n=7.449) | 0,5449 (n=7.279*) | −0,31      |

\* n khác nhau một chút do quy tắc loại cuối tuần với lookback 224
thay vì 54 — chênh lệch nằm trong nhiễu. **Kết luận: đặc trưng đa
khung không cải thiện thật → LOẠI**, giữ bộ 10 đặc trưng gốc (đỡ phức
tạp cho tích hợp TypeScript). Gating H=60 mở rộng ở conf≥0,5:
coverage 55,87% / acc 0,5788 — coverage cao hơn nhưng accuracy thấp
hơn bản gốc (38,57% / 0,6071).

### 5.4. Model nhỏ khác (numpy tự viết; sklearn KHÔNG có sẵn trên máy)

| Model                                                    | H   | Accuracy val | Baseline | Δ     | Ghi chú                                                                                                 |
| -------------------------------------------------------- | --- | ------------ | -------- | ----- | ------------------------------------------------------------------------------------------------------- |
| logreg (gốc)                                             | 5   | 0,3806       | 0,3950   | −1,44 | tham chiếu                                                                                              |
| logreg-poly2 (mở rộng bậc 2: x, x², xᵢxⱼ = 65 đặc trưng) | 5   | **0,3920**   | 0,3950   | −0,30 | tốt nhất ở H=5; sideways được đoán 102 lần (P 0,4216 / R 0,0208) — lần đầu sideways có precision khác 0 |
| logreg-poly2                                             | 60  | 0,5384       | 0,5502   | −1,18 | tệ hơn logreg gốc ở H=60                                                                                |
| CART depth 4, min_leaf 200                               | 5   | 0,3905       | 0,3950   | −0,45 | sideways được đoán 267 lần (P 0,2996 / R 0,0387)                                                        |
| CART depth 3                                             | 5   | 0,3827       | 0,3950   | −1,23 | —                                                                                                       |
| CART depth 4                                             | 60  | 0,5277       | 0,5502   | −2,25 | tệ nhất ở H=60                                                                                          |
| SAMME boosting (30 cây sâu 2)                            | 5   | 0,3857       | 0,3950   | −0,93 | sideways được đoán 95 lần                                                                               |
| logreg L2=0,01                                           | 5   | 0,3851       | 0,3950   | −0,99 | —                                                                                                       |
| logreg L2=0,1                                            | 5   | 0,3879       | 0,3950   | −0,72 | —                                                                                                       |
| logreg-poly2 L2=0,01                                     | 5   | 0,3917       | 0,3950   | −0,33 | ≈ poly2 L2=1e-3                                                                                         |
| logreg-poly2 L2=0,1                                      | 5   | 0,3875       | 0,3950   | −0,75 | —                                                                                                       |

**Kết luận: không model nào vượt baseline.** Poly2 và cây depth-4
cải thiện ~+1 điểm so với logreg gốc ở H=5 nhưng vẫn dưới baseline
và chênh lệch nằm trong nhiễu (SE ≈ 0,56 điểm). Cả ba đều dịch được
sang TypeScript (poly2 = thêm trọng số; cây = if/else lồng nhau;
SAMME = tổng vote có trọng số), nhưng không có lý do để trả thêm độ
phức tạp khi không có cải thiện thật → **LOẠI poly2 / cây / SAMME**,
giữ logreg tuyến tính như v1.

### 5.5. Hệ số nhân lớp sideways (quy tắc argmax p·[1, m, 1]) — LOẠI

Mục đích: khắc phục suy biến lớp sideways của v1. Kết quả trên val H=5:

| m_sideways | Accuracy val | Số mẫu đoán sideways               |
| ---------- | ------------ | ---------------------------------- |
| 1,0 (gốc)  | 0,3806       | 0 / 7.549                          |
| 1,5        | 0,2928       | 6.377 / 7.549                      |
| 2,0        | 0,2738       | 7.548 / 7.549                      |
| 3,0 / 5,0  | 0,2737       | 7.549 / 7.549 (đoán toàn sideways) |

Nhân 1,5 đã lật 84% dự đoán sang sideways và accuracy rơi ~9 điểm —
p_sideways thường là xác suất lớn thứ hai, sát với argmax, nên một hệ
số nhân nhỏ cũng đủ đảo quyết định hàng loạt. Lớp sideways **không
tách được** bằng cách chỉnh ngưỡng: mô hình không có thông tin để phân
biệt "đi ngang" với "tăng/giảm nhẹ". Ở H=60, m ≤ 3 không đổi gì (0 mẫu
đoán sideways). **LOẠI.**

### 5.6. Hiệu chuẩn confidence (validation, cấu hình được chọn H=60)

| Bin confidence | Số dự đoán | Confidence TB | Tỷ lệ argmax đúng |
| -------------- | ---------- | ------------- | ----------------- |
| 0,4–0,5        | 4.597      | 0,4822        | 0,5151            |
| 0,5–0,6        | 2.886      | 0,5180        | 0,6071            |
| 0,3–0,4 / ≥0,6 | 0          | —             | —                 |

Confidence có phân biệt được một chút (bin 0,5–0,6 đúng 60,7% so với
bin 0,4–0,5 đúng 51,5%) — nhưng xem mục 7: hiệu ứng này **không tái
lập trên held-out** (bin 0,5–0,6 chỉ đúng 42,9%).

## 6. Chuyển đổi v1 (BTC) → vàng (held-out, phép đo — không dùng để chọn)

Mô hình v1 nguyên vẹn (trọng số BTC) đánh giá trên held-out vàng H=5
(20/11 10:58 → 27/11 21:54 UTC, n=7.798, đã loại cuối tuần):

- Accuracy **0,3865**, baseline đa số (down, 36,66%): **Δ +1,99 điểm**.
- Confusion: `[[1032, 0, 1670], [732, 0, 1505], [877, 0, 1982]]`;
  up P 0,3908 / R 0,3819 / F1 0,3863; sideways 0/0/0;
  down P 0,3843 / R 0,6932 / F1 0,4945.
- Calibration: bin 0,3–0,4 (n=2.075, mean 0,394, acc 0,3634);
  0,4–0,5 (n=5.714, mean 0,421, acc 0,3950); 0,5–0,6 (n=9, acc 0,3333).
- Gating: conf≥0,4 coverage 73,39% / acc 0,3949; conf≥0,5 chỉ 9 mẫu.
- Diễn giải: mô hình BTC chuyển sang vàng vẫn giữ được ~+2 điểm so
  với baseline — tương tự mức +2,66 điểm của nó trên BTC. Nhưng đây
  là cửa sổ held-out khác với cửa sổ validation dùng để đo mô hình
  vàng (13–20/11, xu hướng giảm mạnh hơn), nên không kết luận "mô
  hình BTC tốt hơn mô hình vàng" được. Điểm mấu chốt: cả hai đều
  quanh 0,39 ở H=5.

## 7. Mô hình cuối đề xuất + số liệu held-out (đánh giá MỘT LẦN)

**Cấu hình chốt trên validation:** logreg tuyến tính, **10 đặc trưng
gốc**, **H=60**, L2=1e-3, Adam lr=0,05, 1500 epoch, seed 42 — fit lại
trên toàn bộ vùng train (37.414 mẫu, 15/10 → 20/11 10:52 UTC, đã loại
cuối tuần). Lý do chọn: Δ so với baseline tốt nhất trên validation
(+0,04 điểm — cấu hình duy nhất không âm) và là cấu hình duy nhất có
tập con tin cậy cao vượt 60% trên validation. File ứng viên:
`packages/indicators/src/ai/weights-v2.json` (schema như v1, chỉ đổi
horizon/training metadata; `version: "v2-candidate"`).

**Kết quả held-out duy nhất (20/11 10:58 → 27/11 20:59 UTC, n=7.688):**

| Chỉ số                            | Giá trị                                                      |
| --------------------------------- | ------------------------------------------------------------ |
| Accuracy                          | **0,4627** (3.557/7.688)                                     |
| Baseline lớp đa số (down, 46,32%) | 0,4632                                                       |
| Δ so với baseline                 | **−0,05 điểm**                                               |
| Phân bổ lớp thật                  | up 3.351 (43,6%) / sideways 776 (10,1%) / down 3.561 (46,3%) |

Confusion (hàng=true, cột=pred; up/sideways/down):

|                     | pred up | pred sideways | pred down |
| ------------------- | ------- | ------------- | --------- |
| true up (3.351)     | 37      | 0             | 3.314     |
| true sideways (776) | 14      | 0             | 762       |
| true down (3.561)   | 41      | 0             | 3.520     |

Precision/recall/F1: up 0,4022 / 0,0110 / 0,0215; sideways **0 / 0 /
0**; down 0,4634 / 0,9885 / 0,6310. Mô hình đoán down 7.596/7.688
mẫu (98,8%) — thực chất là "luôn đoán down" với một lớp sơn mỏng:
up chỉ được đoán 92 lần.

Calibration held-out:

| Bin confidence | Số dự đoán | Confidence TB | Tỷ lệ đúng         |
| -------------- | ---------- | ------------- | ------------------ |
| 0,4–0,5        | 3.115      | 0,4838        | 0,5098             |
| 0,5–0,6        | 4.453      | 0,5283        | **0,4287**         |
| 0,6–0,7        | 105        | 0,6409        | 0,4286             |
| 0,7–0,8        | 15         | 0,7085        | 1,0000 (n quá nhỏ) |

Gating held-out (kèm coverage — không giấu):

| Ngưỡng     | Coverage       | Accuracy trên mẫu được dự báo  |
| ---------- | -------------- | ------------------------------ |
| conf ≥ 0,4 | 100% (7.688)   | 0,4627                         |
| conf ≥ 0,5 | 59,48% (4.573) | **0,4306** (thấp hơn toàn tập) |
| conf ≥ 0,6 | 1,56% (120)    | 0,5000                         |
| conf ≥ 0,7 | 0,20% (15)     | 1,0000 (15 mẫu — vô nghĩa)     |

**Đối chiếu val → held-out:** trên validation, bin tin cậy cao
(0,5–0,6) đúng 60,7%; trên held-out cùng bin chỉ đúng 42,9% — hiệu
ứng gating **đảo ngược**. Đây là bằng chứng trực tiếp rằng cửa sổ
validation 7 ngày trong xu hướng giảm mạnh không đại diện cho tuần
tiếp theo (held-out cân bằng hơn: up 43,6% so với 36,5% trên val).
Mọi kết luận "tin cậy cao thì đúng nhiều hơn" từ validation đều không
đứng vững.

**Runner-up (không chọn, ghi để đối chiếu):** logreg-poly2, H=5 —
val 0,3920 (Δ −0,30), là cấu hình tốt nhất ở H=5 và giữ nguyên ngữ
nghĩa chu kỳ cảnh báo 5 phút của app. Nếu điều phối viên muốn giữ H=5
thay vì chuyển sang H=60, đây là ứng viên — nhưng nó cũng dưới
baseline trên validation và chưa từng được đo trên held-out (đo thêm
sẽ là một lần nhìn held-out nữa).

## 8. 80% có đạt được không — theo định nghĩa nào?

**Không, theo mọi định nghĩa hợp lý đã thử:**

| Định nghĩa                                    | Số đo tốt nhất                                                                         | Kết quả            |
| --------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------ |
| Accuracy toàn tập, H=5                        | 0,3920 (poly2, val) / 0,3865 (v1 transfer, held-out)                                   | Không              |
| Accuracy toàn tập, H=15                       | 0,4702 (val)                                                                           | Không              |
| Accuracy toàn tập, H=60                       | 0,5506 (val) / **0,4627 (held-out, số chốt)**                                          | Không              |
| Accuracy toàn tập, H=120                      | 0,6134 (val)                                                                           | Không              |
| Accuracy ở ngưỡng tin cậy ≥0,5 (kèm coverage) | 0,6071 @ 38,6% coverage (H=60, val) — **không tái lập trên held-out: 0,4306 @ 59,5%**  | Không              |
| Accuracy ở ngưỡng tin cậy ≥0,6 / ≥0,7         | 0,7273 @ 11 mẫu (poly2 H=5, val) / 1,0 @ 15 mẫu (H=60, held-out)                       | Vô nghĩa thống kê  |
| Accuracy nhị phân up/down (bỏ mẫu sideways)   | ≈ 0,602 trên val H=60 — nhưng baseline "luôn đoán down" trên cùng tập con cũng ≈ 0,601 | Không hơn baseline |

**Vì sao (bằng chứng số liệu):**

1. **M1 gần như không có tín hiệu dự báo được bằng giá quá khứ.**
   Mọi họ model (tuyến tính, bậc 2, cây, boosting) đều hội tụ về
   baseline — dấu hiệu cổ điển của bài toán không có tín hiệu, không
   phải model chưa đủ mạnh. Ngay cả trên tập train, logreg v1 (BTC)
   cũng chỉ đạt 0,4117 — model không học được gì nhiều ngay cả khi
   đã nhìn thấy dữ liệu.
2. **Accuracy tuyệt đối tăng theo H là ảo giác của baseline.** H càng
   dài, xu hướng càng chi phối nhãn (lớp down 39,5% → 55,0% → 61,6%
   từ H=5 → 60 → 120 trên val) — model chỉ việc đoán theo xu hướng
   chung. Δ so với baseline ≈ 0 ở mọi H.
3. **Lớp sideways không tách được.** Mọi model tuyến tính đều không
   bao giờ đoán sideways; cây/poly2 đoán được vài chục–vài trăm lần
   với recall ≤ 3,9%. Ngưỡng ±0,5 ATR tạo ra một lớp "nhiễu giữa"
   mà không đặc trưng giá nào phân biệt được.
4. **Chế độ thị trường thay đổi nhanh.** Cửa sổ val (13–20/11, giảm
   mạnh) và held-out (20–27/11, cân bằng hơn) cho baseline H=60 khác
   nhau tới ~9 điểm (55,0% → 46,3%) và làm đảo ngược hiệu ứng gating.
   Bất kỳ con số nào đo trên một tuần đều không bền.

**Đề xuất định nghĩa mục tiêu thực tế hơn (để người dùng quyết):**

- (a) **Vượt baseline có ý nghĩa thống kê trên nhiều cửa sổ:** ví dụ
  Δ ≥ +3 điểm so với baseline lớp đa số, đo trên ≥ 4 tuần held-out
  không trùng lặp, với khoảng tin cậy 95% không chứa 0. Hiện tại Δ
  tốt nhất đo được là +1,99 (v1 transfer, 1 tuần) — chưa đạt.
- (b) **Accuracy nhị phân có điều kiện:** chỉ tính trên các mẫu mà mô
  hình "dám" dự báo với confidence ≥ 0,6 **và** coverage ≥ 5% —
  hiện tại không cấu hình nào thỏa cả hai (coverage ở ≥0,6 chỉ
  0–1,6%).
- (c) **Đổi bài toán:** dự báo biến động / xác suất đảo chiều thay vì
  hướng 5 phút, hoặc dự báo trên khung H1/H4 thay vì M1 — nhưng cần
  đo lại từ đầu, không hứa trước.
- (d) **Giữ 80% nhưng đổi chân trời + định nghĩa nhãn:** ví dụ accuracy
  hướng 1 ngày (H=1440) với ngưỡng ±2 ATR — chưa đo trong vòng này,
  và cần lưu ý baseline lúc đó cũng sẽ rất cao trong xu hướng mạnh.

## 9. Việc còn lại / rủi ro

1. **Quyết định ngữ nghĩa H=60:** mô hình ứng viên dự báo 1 giờ tới,
   không khớp chu kỳ cảnh báo Pre-signal/Confirmed (5 phút) của app.
   Nếu tích hợp, cần quyết: hiển thị như một chỉ báo chân trời dài
   riêng, hay giữ H=5 (runner-up poly2) cho đúng chu kỳ cảnh báo.
   Đây là quyết định sản phẩm, không phải kỹ thuật.
2. **Tích hợp TypeScript chưa làm** (đúng phạm vi: agent khác sẽ làm
   sau khi đối chiếu TS–Python). `weights-v2.json` là ứng viên, schema
   như v1 (3×10 + bias), đã replay-kiểm chứng bằng Python (0,4627
   khớp tuyệt đối). Cần test đối chiếu TS–Python như v1 (sai số ≤ 1e-6)
   trước khi dùng.
3. **Một cửa sổ validation / held-out duy nhất.** Mọi Δ đều đo trên
   7 ngày val + 7 ngày held-out trong cùng một xu hướng giảm 45 ngày.
   Không suy ra hiệu quả trên thị trường sideway/tăng hay ngoài
   15/10–29/11/2026.
4. **Dữ liệu vàng cuối tuần là filler** (mục 2) — nếu Twelve Data tiếp
   tục trả nến cuối tuần dạng này, app cần lọc ở tầng dữ liệu (không
   đưa nến đóng cửa vào chỉ báo), không chỉ ở tầng huấn luyện.
5. **Không sửa `ai-score`, không sửa code TypeScript, không sửa
   `weights-v1.json`, `docs/ai-model.md`, `docs/ai-backtest.md`** —
   đúng phạm vi giao việc.
6. **Nhắc lại khóa API:** vòng này không dùng / không cần key Twelve
   Data. Nếu sau này cần thêm dữ liệu vàng (nhiều tháng, nhiều chế
   độ thị trường), vẫn cần key — nhưng thêm dữ liệu nhiều khả năng
   chỉ làm số đo vững hơn, không đưa accuracy từ ~46% lên 80%.

## 10. Cách tái tạo

```sh
# Sanity-check v1 (BTC) — phai ra 0,4066 (sau do restore weights-v1.json):
python3 scripts/train_ai_trend_v2.py --help
python3 scripts/train_ai_trend.py
git checkout -- packages/indicators/src/ai/weights-v1.json

# Kham pha tren validation (KHONG cham held-out):
python3 scripts/train_ai_trend_v2.py --mode explore --horizon 5
python3 scripts/train_ai_trend_v2.py --mode explore --horizon 15
python3 scripts/train_ai_trend_v2.py --mode explore --horizon 60
python3 scripts/train_ai_trend_v2.py --mode explore --horizon 120
python3 scripts/train_ai_trend_v2.py --mode explore --horizon 5 --features extended
python3 scripts/train_ai_trend_v2.py --mode explore --horizon 60 --features extended
python3 scripts/train_ai_trend_v2.py --mode explore --horizon 5 --model logreg-poly2
python3 scripts/train_ai_trend_v2.py --mode explore --horizon 60 --model logreg-poly2
python3 scripts/train_ai_trend_v2.py --mode explore --horizon 5 --model tree --max-depth 4
python3 scripts/train_ai_trend_v2.py --mode explore --horizon 5 --model tree --max-depth 3
python3 scripts/train_ai_trend_v2.py --mode explore --horizon 60 --model tree --max-depth 4
python3 scripts/train_ai_trend_v2.py --mode explore --horizon 5 --model samme --rounds 30
python3 scripts/train_ai_trend_v2.py --mode explore --horizon 5 --l2 0.01
python3 scripts/train_ai_trend_v2.py --mode explore --horizon 5 --l2 0.1
python3 scripts/train_ai_trend_v2.py --mode explore --horizon 5 --model logreg-poly2 --l2 0.01
python3 scripts/train_ai_trend_v2.py --mode explore --horizon 5 --model logreg-poly2 --l2 0.1
# So sanh cong bang base vs mo rong (cung first_idx=224):
python3 scripts/train_ai_trend_v2.py --mode explore --horizon 5 --first-idx 224
python3 scripts/train_ai_trend_v2.py --mode explore --horizon 60 --first-idx 224

# Do chuyen doi v1 (BTC) -> vang (1 lan, khong dung de chon mo hinh):
python3 scripts/train_ai_trend_v2.py --mode transfer

# CHOT — fit lai tren toan bo vung train + danh gia held-out MOT LAN:
python3 scripts/train_ai_trend_v2.py --mode final --horizon 60 --features base --model logreg
```

Mỗi lệnh explore chạy ~3–60 s (poly2 chậm nhất do 65 đặc trưng ×
1500 epoch). Tất cả deterministic, seed 42, chỉ đọc CSV local.
