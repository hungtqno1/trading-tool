# ADR-0011 — Vòng cải thiện chỉ báo AI: GIỮ NGUYÊN v1, không tích hợp ứng viên v2

Ngày: 2026-11-29 · Trạng thái: Chấp nhận · Phạm vi: chỉ báo AI
`ai-trend` (mô hình dự báo xu hướng), ngoài phạm vi GD2 · Báo cáo thử
nghiệm đầy đủ: `docs/ai-improvement-experiments.md` · File trọng số
ứng viên: `packages/indicators/src/ai/weights-v2.json` · File trọng số
đang chạy trong app (không đổi): `packages/indicators/src/ai/weights-v1.json`
· ADR trước: `docs/adr/0008-chi-bao-ai-mo-hinh.md` · Tài liệu mô hình:
`docs/ai-model.md` · Backtest: `docs/ai-backtest.md`

> **Không phải khuyến nghị đầu tư.** Mọi số liệu dưới đây là đo trên dữ
> liệu lịch sử, chưa tính phí / trượt giá / khớp lệnh.

## Bối cảnh

Người dùng đặt mục tiêu **accuracy ≥ 80% cho mô hình dự báo
(`ai-trend`)**, không phải cho `ai-score`. Vòng cải thiện này
(2026-11-29) được giao sau GĐ3 để thử đạt mục tiêu đó, với dữ liệu
mới: **nến M1 XAUUSD thật từ Twelve Data** — 65.623 nến,
2026-10-15 00:00 → 2026-11-29 13:42 UTC
(`fixtures/xauusd_m1_45d.csv`), thay vì chỉ có dữ liệu BTC như v1.
Huấn luyện riêng cho vàng, chân trời dài hơn, thêm đặc trưng đa khung,
mô hình phi tuyến, hiệu chuẩn confidence — tất cả đã được thử
(script `scripts/train_ai_trend_v2.py`, báo cáo đầy đủ trong
`docs/ai-improvement-experiments.md`).

Kết quả: **mục tiêu ≥ 80% KHÔNG đạt theo bất kỳ định nghĩa hợp lý nào
đã thử** (xem "Hậu quả" và mục 8 của báo cáo thử nghiệm). ADR này ghi
quyết định xử lý kết quả đó: giữ nguyên v1 trong app.

## Các đòn bẩy đã thử — kết quả tóm tắt

Mọi lựa chọn chỉ quyết trên **validation** (13–20/11/2026, ~7.500 mẫu,
đã loại nến đóng cửa cuối tuần); held-out (20–27/11/2026) chỉ đo
**một lần duy nhất** cho cấu hình đã chốt. Sai số chuẩn của accuracy
trên ~7.500 mẫu ≈ 0,56 điểm phần trăm — chênh lệch dưới ~1,1 điểm
giữa hai cấu hình chưa đủ để kết luận vượt trội. Chi tiết đầy đủ xem
báo cáo thử nghiệm mục 5.

| Đòn bẩy                                     | Kết quả validation (Δ so với baseline lớp đa số)                               | Quyết định                                                                                                                             |
| ------------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Huấn luyện riêng cho vàng (H=5, logreg gốc) | 0,3806, Δ −1,44                                                                | Không cải thiện                                                                                                                        |
| Chân trời dài hơn H=15 / H=60 / H=120       | H=15: Δ −0,64; H=60: Δ **+0,04**; H=120: Δ −0,30                               | H=60 là cấu hình duy nhất không âm — nhưng accuracy tuyệt đối tăng theo H chỉ vì baseline tăng theo H (lớp down 39,5% → 55,0% → 61,6%) |
| Thêm 4 đặc trưng đa khung (M5/M15)          | H=5: +0,17; H=60: −0,31 (trong nhiễu)                                          | LOẠI — giữ bộ 10 đặc trưng gốc                                                                                                         |
| Hồi quy bậc 2 (poly2, 65 đặc trưng)         | H=5: Δ −0,30 (tốt nhất ở H=5); H=60: Δ −1,18                                   | LOẠI — vẫn dưới baseline                                                                                                               |
| Cây quyết định (depth 3/4)                  | H=5: Δ −0,45 / −1,23; H=60: Δ −2,25                                            | LOẠI                                                                                                                                   |
| Boosting SAMME (30 cây sâu 2)               | H=5: Δ −0,93                                                                   | LOẠI                                                                                                                                   |
| Điều chỉnh L2 (0,01 / 0,1)                  | Δ −0,99 / −0,72 (H=5)                                                          | LOẠI                                                                                                                                   |
| Hệ số nhân lớp sideways (m = 1,5–5)         | Accuracy rơi ~9 điểm, đoán gần như toàn sideways                               | LOẠI                                                                                                                                   |
| Gating theo confidence ≥ 0,5 (H=60)         | Val: 0,6071 @ coverage 38,6% — **không tái lập trên held-out: 0,4306 @ 59,5%** | Không dùng làm bằng chứng cải thiện                                                                                                    |

Điểm chung: **mọi họ mô hình đều hội tụ về baseline** — dấu hiệu cổ
điển của bài toán không có tín hiệu dự báo được bằng giá quá khứ trên
M1, không phải mô hình chưa đủ mạnh. Ngay cả trên tập train, logreg
v1 (BTC) cũng chỉ đạt 0,4117.

## Quyết định — GIỮ NGUYÊN v1 trong app

**`ai-trend` trong app tiếp tục dùng `weights-v1.json`, H = 5. KHÔNG
tích hợp `weights-v2.json` vào TypeScript.**

### Lý do

1. **Không có cải thiện thật ngoài mẫu.** Ứng viên v2 (logreg,
   10 đặc trưng gốc, H=60, huấn luyện riêng trên vàng, đã loại nến
   đóng cửa cuối tuần) trên held-out vàng đạt **accuracy 0,4627**
   so với baseline lớp đa số **0,4632 — Δ −0,05 điểm phần trăm**.
   Số này đã được điều phối viên kiểm chứng độc lập bằng cách chạy
   lại script final: held-out n = 7.688, confusion
   `[[37, 0, 3314], [14, 0, 762], [41, 0, 3520]]`; mô hình đoán
   down 7.596/7.688 mẫu (98,8%) — thực chất là "luôn đoán down"
   với một lớp sơn mỏng. Gating conf ≥ 0,5 trên held-out:
   coverage 59,48% / accuracy 0,4306 (thấp hơn cả toàn tập);
   conf ≥ 0,7: 15 mẫu / accuracy 1,0 — vô nghĩa thống kê.
   Quy tắc của vòng này: **chỉ đổi mô hình khi đo được cải thiện
   thật** — v2 không thỏa.
2. **H = 60 đổi ngữ nghĩa sản phẩm mà không có cơ sở đo lường để
   đổi.** v2 dự báo 1 giờ tới, không khớp chu kỳ cảnh báo
   Pre-signal/Confirmed (5 phút) của app. Đổi chân trời là đổi
   bài toán mà chỉ báo trả lời; một thay đổi như vậy cần bằng
   chứng đo được, không phải chỉ vì H=60 là cấu hình "ít tệ nhất"
   trên validation (+0,04 điểm — trong nhiễu).
3. **Số v1 tái tạo khớp tuyệt đối.** Chạy lại script v1 trên BTC
   cho accuracy held-out 0,4066, khớp tuyệt đối với
   `docs/ai-model.md` mục 1.6 — v1 không bị suy giảm bởi vòng này;
   không có lý do kỹ thuật nào buộc phải thay nó.

## Trạng thái của `weights-v2.json`

- `weights-v2.json` **ở lại trong repo với nhãn `"v2-candidate"`**
  (`version: "v2-candidate"`, `horizon_h: 60`) như một **artifact
  thử nghiệm đã đo**, không được nối vào code chạy. Không file
  TypeScript nào import nó; `ai-trend.ts` tiếp tục đọc
  `weights-v1.json`.
- File đã được kiểm chứng tính toàn vẹn bằng replay (nạp lại JSON
  và tính lại — ra đúng 0,4627, khớp tuyệt đối với lần chạy final).
  Mọi số held-out của v2 (accuracy, confusion, calibration,
  gating) được lưu sẵn trong trường `training` của file để đối
  chiếu sau này mà không cần chạy lại.
- Runner-up ghi để đối chiếu (không chọn, chưa từng đo trên
  held-out): logreg-poly2, H=5 — val 0,3920 (Δ −0,30), giữ nguyên
  ngữ nghĩa chu kỳ cảnh báo 5 phút. Đo thêm nó trên held-out sẽ là
  một lần nhìn held-out nữa, nên không đo trong vòng này.

## Phát hiện dữ liệu: nến cuối tuần là filler + hệ quả

Dữ liệu vàng Twelve Data có nến liên tục 24/7 (0 khoảng trống),
kể cả trong cửa sổ thị trường đóng cửa Fri 22:00 → Sun 22:00 UTC
(đặc tả GD1 §6). Kiểm chứng lại cho thấy các nến này **không phải
giá giao dịch thật**:

- Biên độ nhỏ hơn ~15 lần giờ mở cửa (median |close−open| thứ
  7/chủ nhật ≈ 0,055 so với thứ 2–thứ 6 ≈ 0,98).
- Open đóng băng: chủ nhật 29/11 có đúng **1 giá trị open cho cả
  823 nến**; open lặp lại ở lag 6 giờ tới 49,32% vào chủ nhật
  (thứ 2–thứ 6: 0,00%).
- Nhãn trong cửa sổ đóng cửa lệch nặng về sideways: H=60 có 88,6%
  sideways (giờ mở cửa: 8,9%) — giữ lại sẽ dạy mô hình quy luật
  giả "cuối tuần thì đi ngang" và làm phồng accuracy.

**Quyết định trong vòng huấn luyện (đã áp dụng):** loại mọi mẫu có
bất kỳ nến nào trong đoạn `[t−lookback, t+H]` rơi vào cửa sổ đóng
cửa — ranh giới chính xác: **thứ 6 ≥ 22:00 UTC, hoặc thứ 7 (cả
ngày), hoặc chủ nhật < 22:00 UTC**; lookback = 54 (bộ 10 đặc trưng
gốc) / 224 (bộ mở rộng). Loại 30,5–31,1% mẫu.

**Hệ quả cho app (chưa làm, xem "Việc chưa xong"):** nếu Twelve
Data tiếp tục trả nến cuối tuần dạng này, app cần **lọc ở tầng dữ
liệu** (không đưa nến đóng cửa vào chỉ báo), không chỉ ở tầng huấn
luyện. Caveat: các chỉ báo đệ quy (EMA/RSI/ATR) tính trên toàn bộ
chuỗi nên giá trị tại `t` vẫn chịu ảnh hưởng suy giảm theo cấp số
nhân của nến đóng cửa cũ hơn lookback (trọng số còn lại sau 55 nến
của EMA55 ≈ 13%) — ảnh hưởng nhỏ, được chấp nhận và ghi rõ thay vì
giấu.

## Đề xuất mục tiêu thực tế hơn (để người dùng quyết)

Mục tiêu ≥ 80% accuracy hướng 5 phút trên M1 không đạt theo mọi
định nghĩa đã thử — và bằng chứng (mọi họ mô hình hội tụ về
baseline) cho thấy thêm dữ liệu cùng loại nhiều khả năng chỉ làm số
đo vững hơn, không đưa accuracy từ ~46% lên 80%. Đề xuất thay thế:

- **(a) Vượt baseline có ý nghĩa thống kê trên nhiều cửa sổ:**
  Δ ≥ **+3 điểm** so với baseline lớp đa số, đo trên **≥ 4 tuần
  held-out không trùng lặp**, với khoảng tin cậy 95% không chứa 0.
  Hiện tại Δ tốt nhất đo được là +1,99 (v1 transfer BTC → vàng,
  1 tuần) — chưa đạt.
- **(b) Accuracy nhị phân có điều kiện:** chỉ tính trên các mẫu mà
  mô hình "dám" dự báo với confidence ≥ 0,6 **và** coverage ≥ 5% —
  hiện tại không cấu hình nào thỏa cả hai (coverage ở ≥ 0,6 chỉ
  0–1,6%).
- **(c) Đổi bài toán:** dự báo biến động / xác suất đảo chiều thay
  vì hướng 5 phút, hoặc dự báo trên khung H1/H4 thay vì M1 — cần đo
  lại từ đầu, không hứa trước.
- **(d) Giữ 80% nhưng đổi chân trời + định nghĩa nhãn:** ví dụ
  accuracy hướng 1 ngày (H=1440) với ngưỡng ±2 ATR — chưa đo trong
  vòng này, và cần lưu ý baseline lúc đó cũng sẽ rất cao trong xu
  hướng mạnh.

## Việc chưa xong / quyết định còn mở

1. **Quyết định sản phẩm H=60 còn mở:** nếu sau này muốn một chỉ
   báo chân trời dài riêng (dự báo 1 giờ) thì cần quyết hiển thị
   như chỉ báo riêng hay giữ H=5 cho đúng chu kỳ cảnh báo — quyết
   định sản phẩm, không phải kỹ thuật. Không tự đổi trong vòng này.
2. **Lọc nến filler cuối tuần ở tầng dữ liệu app (chưa làm):** xem
   mục trên.
3. **Held-out chỉ 1 tuần trong một xu hướng giảm 45 ngày:** mọi Δ
   đều đo trên 7 ngày val + 7 ngày held-out; baseline H=60 khác
   nhau tới ~9 điểm giữa val (55,0%) và held-out (46,3%) và làm
   đảo ngược hiệu ứng gating. Số đo chưa bền — không suy ra hiệu
   quả trên thị trường sideway/tăng hay ngoài 15/10–29/11/2026.
4. **Không sửa `ai-score`, không sửa code TypeScript, không sửa
   `weights-v1.json`** — đúng phạm vi vòng này; app chạy v1 như
   trước, không thay đổi hành vi người dùng thấy.
5. **Không cần key Twelve Data cho vòng này** (dùng CSV local sẵn
   có). Nếu sau này cần thêm dữ liệu vàng (nhiều tháng, nhiều chế
   độ thị trường), vẫn cần key — nhưng xem mục "Đề xuất" ở trên:
   thêm dữ liệu nhiều khả năng chỉ làm số đo vững hơn.

## Hậu quả

- App không đổi: `ai-trend` vẫn H=5 / `weights-v1.json`, accuracy
  held-out BTC 0,4066 (+2,66 so với baseline) như đã ghi trong
  ADR-0008 và `docs/ai-model.md` mục 1.6.
- `weights-v2.json` tồn tại như bằng chứng đo được của một vòng thử
  nghiệm thất bại có kỷ luật — giá trị của nó là ngăn việc thử lại
  cùng các đòn bẩy này mà không có ý tưởng mới, và là điểm xuất phát
  nếu người dùng chọn một trong các mục tiêu thay thế ở trên.
- Tài liệu cập nhật: `docs/ai-model.md` (thêm mục v2),
  `docs/ai-backtest.md` (thêm mục v2, phân biệt rõ số đo Python
  với harness TypeScript), biên bản bàn giao vòng cải thiện AI.
