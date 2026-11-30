# Backtest ngoài mẫu — 2 chỉ báo AI (GoldPulse Desktop)

Ngày: 2026-11-29 · Trạng thái: đã đo xong trên tập held-out ·
Harness: `packages/indicators/src/ai/eval.ts` ·
Test: `packages/indicators/src/ai/ai-backtest.test.ts` ·
Số liệu máy đọc: `fixtures/reference/ai_backtest_heldout.json` ·
Đặc tả mô hình: `docs/ai-model.md` · ADR: `docs/adr/0008-chi-bao-ai-mo-hinh.md`

> **Không phải khuyến nghị đầu tư.** Backtest này đo độ chính xác /
> tương quan trên dữ liệu lịch sử, KHÔNG phải bằng chứng hiệu quả giao
> dịch thật (chưa tính phí, trượt giá, khớp lệnh). Không dùng từ
> "tín hiệu VIP", không hứa lợi nhuận.

## 1. Phương pháp (đủ để tái tạo)

**Dữ liệu.** Nến M1 BTCUSDT thật, `fixtures/btcusdt_m1_30d.csv`:
43.666 nến, 2026-10-30 00:00 → 2026-11-29 07:45 UTC, 0 khoảng trống
(kiểm tra: mỗi nến cách nhau đúng 60.000 ms). Nguồn: Binance public
REST qua mirror `https://data-api.binance.vision/api/v3/klines`
(không cần key).

**Ranh giới held-out.** Chia theo thời gian 80/20, không xáo trộn —
lấy lại từ `scripts/train_ai_trend.py`, không đoán: nến ranh giới =
`int(0,80 × 43666)` = **34.932** (0-based), nến 2026-11-23 06:12 UTC.
Tập train dùng để huấn luyện / đặt luật dừng ở nến 34.931
(2026-11-23 06:11 UTC); không mẫu train nào dùng nến sau ranh giới
để tính nhãn.

**Cách chạy.** Harness `runHeldOutBacktest(candles)` trong
`packages/indicators/src/ai/eval.ts`:

1. Chạy lần lượt từng nến **đã đóng** qua `commit()` của cả hai chỉ
   báo (`ai-trend`, `ai-score`) và của ATR(14) — bắt đầu từ nến đầu
   dữ liệu để các chỉ báo con đủ warmup (55 nến), chỉ dùng nến đã
   commit, **không nhìn trước tương lai**. Warmup đã qua từ lâu trước
   ranh giới held-out nên mọi mẫu held-out đều có dự đoán khác null
   (harness báo lỗi thay vì im lặng nếu gặp null bất ngờ).
2. Tại mỗi nến held-out `t`, ghi lại: 3 xác suất + argmax +
   confidence (`ai-trend`), score + confidence (`ai-score`).
3. Nhãn thật tính **sau đó**: `r = (close[t+5] − close[t]) / ATR[t]`;
   `up` nếu `r > +0,5`, `down` nếu `r < −0,5`, còn lại `sideways`
   — đúng định nghĩa nhãn trong `docs/ai-model.md` mục 1.2 (H = 5
   nến, ngưỡng ±0,5 ATR). ATR[t] là ATR(14) Wilder tại nến `t`
   (chỉ dùng nến ≤ `t`, không nhìn trước).
4. 5 nến cuối (chỉ số 43.661–43.665) không có `close[t+5]` nên loại
   khỏi mẫu đánh giá.

**Mẫu đánh giá: 8.729 mẫu**, chỉ số 34.932–43.660,
2026-11-23 06:12 → **2026-11-29 07:40 UTC**.

**Tái tạo.** Không gọi API bên ngoài lúc đánh giá, chỉ đọc CSV local:

```sh
./node_modules/.bin/vitest run packages/indicators/src/ai/ai-backtest.test.ts
# Sinh / cap nhat lai JSON (chi khi harness thay doi co y, KHONG de "sua so"):
UPDATE_AI_BACKTEST_REPORT=1 ./node_modules/.bin/vitest run packages/indicators/src/ai/ai-backtest.test.ts
```

Test đối chiếu JSON đã lưu với lần chạy lại (số đếm nguyên khớp
tuyệt đối, số thực dung sai ≤ 1e-6), kiểm tra tính xác định (chạy 2
lần deep-equal) và không nhìn trước (cắt dữ liệu ở nến 36.000 thì
các mẫu chung 34.932–35.994 không đổi). Đối chiếu độc lập bằng Python
(`fixtures/reference/reference.py` + `weights-v1.json`, script kiểm
tra lưu tạm ngoài repo) cho cùng kết quả: accuracy và confusion
matrix khớp tuyệt đối, tương quan khớp ≤ 1e-6.

## 2. Kết quả ai-trend (8.729 mẫu)

| Chỉ số                           | Giá trị                       |
| -------------------------------- | ----------------------------- |
| Accuracy tổng                    | **0,4066** (3.549/8.729 đúng) |
| Baseline lớp đa số (down, 38,0%) | 0,3800                        |
| Baseline "luôn đoán sideways"    | 0,2593                        |
| Hơn baseline lớp đa số           | **+2,66 điểm phần trăm**      |

Con số này **khớp tuyệt đối** với accuracy held-out mà script huấn
luyện Python đã in (`docs/ai-model.md` mục 1.6: 0,4066) — bản
TypeScript tái tạo đúng mô hình Python, đây là phép đo lại trung thực
chứ không phải mô hình mới.

### Confusion matrix (hàng = nhãn thật, cột = dự đoán; up / sideways / down)

|               | pred up   | pred sideways | pred down | Tổng thật |
| ------------- | --------- | ------------- | --------- | --------- |
| true up       | **1.206** | 0             | 1.943     | 3.149     |
| true sideways | 710       | **0**         | 1.553     | 2.263     |
| true down     | 974       | 0             | **2.343** | 3.317     |
| **Tổng đoán** | **2.890** | **0**         | **5.839** | 8.729     |

### Precision / recall / F1 từng lớp

| Lớp      | Precision | Recall | F1     | Support (thật) | Số lần được đoán |
| -------- | --------- | ------ | ------ | -------------- | ---------------- |
| up       | 0,4173    | 0,3830 | 0,3994 | 3.149          | 2.890 (33,1%)    |
| sideways | **0**     | **0**  | **0**  | 2.263          | **0 (0%)**       |
| down     | 0,4013    | 0,7064 | 0,5118 | 3.317          | 5.839 (66,9%)    |

### Hiệu chuẩn confidence (confidence = xác suất lớn nhất trong 3 lớp)

| Bin confidence | Số dự đoán | Confidence trung bình | Tỷ lệ argmax đúng thực tế |
| -------------- | ---------- | --------------------- | ------------------------- |
| 0,3–0,4        | 2.167      | 0,3946                | 0,3876                    |
| 0,4–0,5        | 6.562      | 0,4184                | 0,4128                    |
| 0,5–0,6        | 0          | —                     | —                         |
| 0,6–0,7        | 0          | —                     | —                         |
| 0,7–0,8        | 0          | —                     | —                         |
| 0,8–0,9        | 0          | —                     | —                         |
| 0,9–1,0        | 0          | —                     | —                         |

## 3. Kết quả ai-score (8.729 mẫu)

| Chỉ số                                                                           | Giá trị                     |
| -------------------------------------------------------------------------------- | --------------------------- |
| Tương quan Pearson giữa (score−50) và lợi suất 5 nến sau đó (chuẩn hoá theo ATR) | **−0,0476**                 |
| Tương quan Spearman (cùng hai đại lượng)                                         | **−0,0792**                 |
| Độ chính xác dấu: sign(score−50) vs dấu lợi suất 5 nến (toàn bộ mẫu)             | 0,4684                      |
| Độ chính xác dấu, loại nhóm trung tính score 45–55                               | **0,4633** (trên 7.674 mẫu) |
| Số mẫu lợi suất sau 5 nến bằng 0 chính xác (dấu không xác định)                  | 8                           |

### Lợi suất trung bình sau 5 nến theo nhóm score (đơn vị ATR)

| Nhóm score | Số nến | Lợi suất trung bình sau 5 nến (ATR) | Tỷ lệ nến có lợi suất > 0 |
| ---------- | ------ | ----------------------------------- | ------------------------- |
| < 30       | 2.462  | **+0,1315**                         | 0,5459                    |
| 30–45      | 1.568  | −0,0915                             | 0,4866                    |
| 45–55      | 1.055  | +0,0693                             | 0,5014                    |
| 55–70      | 1.697  | −0,0890                             | 0,4697                    |
| > 70       | 1.947  | **−0,1491**                         | 0,4309                    |

### Phân bố score

| Chỉ số                | Giá trị       |
| --------------------- | ------------- |
| Trung bình / trung vị | 48,01 / 48,34 |
| Nhỏ nhất / lớn nhất   | 2,93 / 96,64  |
| % nến score > 70      | 22,30%        |
| % nến score < 30      | 28,20%        |

### Kiểm chứng ví dụ trong tài liệu

Nến cuối dữ liệu, **2026-11-29 07:45 UTC** (chỉ số 43.665,
close 59.512,02): harness cho **score 28,31**, confidence **0,4338**,
đồng thuận theo hướng giảm — khớp ví dụ tính tay trong
`docs/ai-model.md` mục 2.3 (28,31 / 0,4338). Xác suất ai-trend tại
cùng nến: up 0,3930 / sideways 0,2230 / down 0,3841.

## 4. Diễn giải trung thực

### ai-trend: có tín hiệu thật nhưng rất yếu — đúng như tài liệu huấn luyện đã ghi

- Accuracy 0,4066 chỉ hơn baseline "luôn đoán down" 2,66 điểm phần
  trăm. Với M1 và horizon 5 phút, hướng giá gần như không dự báo được
  bằng mô hình tuyến tính trên 10 đặc trưng này — kết quả này nhất
  quán với bản chất nhiễu của khung M1, không phải lỗi implement
  (TypeScript tái tạo đúng từng con số của Python).
- **Lớp sideways không bao giờ được đoán theo argmax: 0 lần trong
  8.729 mẫu.** Argmax của v1 thực chất là phân loại nhị phân up/down.
  UI bắt buộc hiển thị cả 3 xác suất, không chỉ nhãn argmax
  (đã ghi trong `docs/ai-model.md` mục 1.6, đo lại ở đây xác nhận).
- Mô hình **đoán down quá nhiều**: 66,9% dự đoán là down trong khi
  chỉ 38,0% nhãn thật là down. Hệ quả: recall down cao (0,7064)
  nhưng precision down chỉ 0,4013 — cứ 10 lần báo down thì ~6 lần
  sai. Ngược lại up được đoán ít hơn (33,1%) với precision/recall
  cân bằng hơn (0,4173 / 0,3830).
- **Confidence:** trong hai bin có dữ liệu, confidence trung bình
  chênh lệch với tỷ lệ đúng thực tế chưa tới 1 điểm phần trăm
  (0,3946 so với 0,3876; 0,4184 so với 0,4128) — tức là _trong dải
  hẹp của nó_, confidence không bị lệch hệ thống. Nhưng dải đó rất
  hẹp: **không một dự đoán nào có confidence ≥ 0,5** (tối đa dưới
  0,5; xác suất lớn nhất chỉ nhỉnh hơn 1/3 một chút). Mô hình không
  bao giờ "tự tin" — confidence gần như không có khả năng phân biệt
  dự đoán chắc với dự đoán yếu. Đây là giới hạn của mô hình tuyến
  tính trên dữ liệu này, không phải lỗi hiệu chuẩn có thể sửa bằng
  một phép biến đổi đơn giản.

### ai-score: trên tuần held-out này, điểm đồng thuận KHÔNG dự báo cùng chiều với biến động 5 phút sau đó — thậm chí ngược chiều nhẹ

- Cả Pearson (−0,0476) và Spearman (−0,0792) đều **âm**: score càng
  cao (đồng thuận tăng) thì lợi suất 5 nến sau đó càng có xu hướng
  thấp hơn, và ngược lại. Độ chính xác dấu 46,3–46,8% — **thấp hơn
  tung đồng xu (50%)**.
- Bảng theo nhóm score cho thấy mẫu đảo chiều nhất quán: nhóm
  score < 30 có lợi suất trung bình sau 5 nến **+0,1315 ATR**
  (54,6% nến tăng tiếp), nhóm score > 70 có lợi suất trung bình
  **−0,1491 ATR** (chỉ 43,1% nến tăng tiếp). Nhóm trung tính 45–55
  gần như không có hướng (+0,0693 ATR — vẫn dương nhẹ, cho thấy cả
  tuần này giá có xu hướng hồi lên sau các nhịp giảm).
- Cách đọc đúng: đây là dấu hiệu **mean-reversion nội ngày trên M1**
  trong tuần 23–29/11/2026 — khi 12 chỉ báo cùng đồng thuận một
  hướng thì giá thường đã đi hết nhịp ngắn hạn và hay quay đầu trong
  5 phút tiếp theo — chứ không phải bằng chứng rằng "đảo ngược score
  là chiến lược tốt". Độ lớn hiệu ứng rất nhỏ (|r| < 0,08; lợi suất
  trung bình theo nhóm chỉ ~0,09–0,15 ATR), chưa tính phí / trượt
  giá / khớp lệnh, và chỉ đo trên **một tuần, một symbol**. Không
  được suy ra quy tắc giao dịch ngược từ kết quả này.
- Lưu ý về vai trò của ai-score: theo thiết kế (`docs/ai-model.md`
  mục 2) nó là **thước đo đồng thuận tại thời điểm hiện tại**, không
  phải mô hình dự báo — kết quả này không làm sai vai trò đó, nhưng
  nó bác bỏ mọi cách dùng score như tín hiệu dự báo hướng 5 phút.
  Nếu sau này ai-score được dùng để lọc / xác nhận tín hiệu, cần
  backtest riêng cho đúng cách dùng đó, không lấy bảng này làm bằng
  chứng.

## 5. Giới hạn

1. **Chỉ trên BTCUSDT M1, một giai đoạn thị trường duy nhất**
   (23–29/11/2026, 6 ngày). Không suy ra hiệu quả trên vàng XAUUSD
   (chưa có dữ liệu vàng thật để huấn luyện riêng), khung thời gian
   khác, hay thị trường thật ngoài khoảng này.
2. **Không phải bằng chứng hiệu quả giao dịch thật:** chưa tính phí
   giao dịch, trượt giá, khớp lệnh, độ trễ; không có chiến lược vào /
   ra lệnh nào được kiểm chứng ở đây.
3. Nhãn và lợi suất chuẩn hoá theo ATR(14) tại nến hiện tại — một
   cách đo, không phải lợi nhuận tiền thật.
4. ai-trend v1 là mô hình tuyến tính: không bắt quan hệ phi tuyến hay
   regime shift; lớp sideways suy biến theo argmax (mục 4).
5. Số liệu xấu được ghi xấu — đúng quy tắc: không chỉnh trọng số hay
   luật gộp theo kết quả đo. Mọi thay đổi mô hình (nếu có) phải qua
   huấn luyện / thiết kế lại có phiên bản mới (v2) và backtest lại từ
   đầu, không sửa v1 cho khớp held-out.

## 6. Số liệu v2 trên vàng (vòng cải thiện 2026-11-29) — ĐO BẰNG PYTHON, KHÔNG PHẢI HARNESS NÀY

> **Phân biệt rõ:** mọi số v2 dưới đây được đo bằng script Python
> `scripts/train_ai_trend_v2.py` trên dữ liệu vàng
> (`fixtures/xauusd_m1_45d.csv`), **KHÔNG phải bằng harness
> TypeScript `eval.ts`** trong tài liệu này. Harness `eval.ts` vẫn
> chỉ bao BTC / H=5 / `weights-v1.json` (mục 1–5 ở trên, không đổi).
> Không có test TypeScript nào chạy v2; `weights-v2.json` không được
> nối vào code chạy. Báo cáo thử nghiệm đầy đủ:
> `docs/ai-improvement-experiments.md`; quyết định giữ v1:
> `docs/adr/0011-ai-cai-thien-giu-v1.md`.

**Cấu hình ứng viên v2:** logreg tuyến tính, 10 đặc trưng gốc (như
v1), **H=60** (1 giờ), L2=1e-3, huấn luyện riêng trên vàng, đã loại
nến đóng cửa cuối tuần (ranh giới Fri 22:00 → Sun 22:00 UTC, xem
`docs/ai-model.md` mục 1.8). File ứng viên:
`packages/indicators/src/ai/weights-v2.json`
(`version: "v2-candidate"`).

**Kết quả held-out chốt (đánh giá một lần duy nhất, 20/11 10:58 →
27/11 20:59 UTC, n = 7.688):**

| Chỉ số                            | Giá trị                                        |
| --------------------------------- | ---------------------------------------------- |
| Accuracy                          | **0,4627** (3.557/7.688)                       |
| Baseline lớp đa số (down, 46,32%) | 0,4632                                         |
| Δ so với baseline                 | **−0,05 điểm phần trăm**                       |
| Confusion (up/sideways/down)      | `[[37, 0, 3314], [14, 0, 762], [41, 0, 3520]]` |
| Precision/recall/F1 up            | 0,4022 / 0,0110 / 0,0215                       |
| Precision/recall/F1 sideways      | **0 / 0 / 0**                                  |
| Precision/recall/F1 down          | 0,4634 / 0,9885 / 0,6310                       |
| Gating conf ≥ 0,5                 | coverage 59,48% / accuracy 0,4306              |
| Gating conf ≥ 0,7                 | 15 mẫu / accuracy 1,0 (vô nghĩa thống kê)      |

Mô hình đoán down 7.596/7.688 mẫu (98,8%). Gating theo confidence
không tái lập từ validation sang held-out (val H=60 conf ≥ 0,5:
0,6071 @ 38,6% coverage; held-out: 0,4306 @ 59,5%). Số v1 tái tạo
khớp tuyệt đối 0,4066 trên BTC. Số held-out v2 đã được điều phối
viên kiểm chứng độc lập bằng cách chạy lại script final.

**Diễn giải:** v2 không hơn baseline ngoài mẫu, nên **không tích
hợp** (ADR-0011). Các số v1 trong mục 1–5 và file
`fixtures/reference/ai_backtest_heldout.json` **không thay đổi** —
không tái tạo file JSON, không đổi số v1. Nếu sau này v2 (hoặc một
v3) được tích hợp vào TypeScript thì phải backtest lại từ đầu bằng
harness này (mở rộng `eval.ts` cho đúng horizon/symbol) và ghi
thành mục mới, không sửa các bảng v1.

## 6b. Số liệu Vòng cải thiện AI 2 (2026-11-30) — ĐO BẰNG PYTHON, KHÔNG PHẢI HARNESS NÀY

> **Phân biệt rõ:** mọi số Vòng 2 dưới đây được đo bằng script
> Python `scripts/train_ai_trend_v3_*.py` trên dữ liệu BTC/ETH 2 năm
> và vàng 6,6 năm, **KHÔNG phải bằng harness TypeScript `eval.ts`**.
> Harness `eval.ts` vẫn chỉ bao BTC / H=5 / `weights-v1.json` (mục
> 1–5 ở trên, không đổi). Không có test TypeScript nào chạy mô hình
> Vòng 2; Vòng 2 không tạo file trọng số mới. Báo cáo đầy đủ:
> `docs/ai-improvement-v2-*.md`; biên bản + kiểm chứng độc lập Bước C:
> `docs/bien-ban-ban-giao-cai-thien-ai-v2.md`; quyết định giữ v1:
> `docs/adr/0030-ai-v2-khong-tich-hop.md`.

**Kết quả tốt nhất mỗi hướng (held-out walk-forward, đã kiểm chứng
độc lập từ JSON):**

| Hướng                                    | Số tốt nhất                                                                                                                                                 | Kết luận  |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| B1 dự báo có chọn lọc (Platt H=60 τ=0,5) | BTC+ETH: acc 0,5111 / 198.541 mẫu, coverage 11,2%, baseline 0,4804, Δ +0,0307, Wilson [0,5089, 0,5133]; vàng full 6,6y: acc 0,4947 / 437.192 mẫu, Δ −0,0053 | KHÔNG ĐẠT |
| B2 khung dài                             | M1-H5: ETH Δ +1,69pp (acc 0,3994), BTC +1,00pp, vàng +0,32pp; H1-H1 Δ = 0,00; H1-H24/H4-H6 Δ −5 đến −8pp                                                    | KHÔNG ĐẠT |
| B3 đổi bài toán                          | Biến động BTC: acc 0,6152, Δ +0,0314 [CI +0,0305, +0,0322], 20/22 fold +; đảo chiều BTC acc 0,8328 nhưng Δ = 0,0000 (bẫy)                                   | KHÔNG ĐẠT |

**Diễn giải:** không hướng nào đạt tiêu chí tích hợp (accuracy
≥ 80% + coverage ≥ 5% + Δ ≥ +3 điểm trên cùng tập + ≥ 4 tuần
held-out + Wilson cận dưới ≥ 70%), nên **không tích hợp**
(ADR-0030). Các số v1 trong mục 1–5 và file
`fixtures/reference/ai_backtest_heldout.json` **không thay đổi**.
Nếu sau này một mô hình Vòng 2 (hoặc v3) được tích hợp vào
TypeScript thì phải backtest lại từ đầu bằng harness này và ghi
thành mục mới, không sửa các bảng v1.

## 7. Tệp liên quan

- Harness: `packages/indicators/src/ai/eval.ts`
  (`runHeldOutBacktest`, `classifyLabel`, `argmaxClass`).
- Test: `packages/indicators/src/ai/ai-backtest.test.ts` (8 test:
  fixture + ranh giới, nhãn/argmax, lỗi khi dữ liệu quá ngắn, JSON
  khớp lần chạy lại, xác định, không nhìn trước, nến cuối khớp ví dụ
  tính tay, bất biến tổng số mẫu).
- Số liệu máy đọc: `fixtures/reference/ai_backtest_heldout.json`
  (đầy đủ meta + ai-trend + ai-score + kiểm chứng nến cuối).
- Chất lượng: TypeScript strict, không `any`; ESLint + Prettier
  sạch; toàn bộ test repo pass (353 test, 49 file); coverage
  `eval.ts` 96,86% lines; coverage toàn repo 97,11% lines.
