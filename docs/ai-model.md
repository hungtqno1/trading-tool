# Mô hình 2 chỉ báo AI — GoldPulse Desktop (v1)

Ngày: 2026-11-29 · Trạng thái: thiết kế + huấn luyện ngoại tuyến xong,
chưa implement TypeScript · File trọng số:
`packages/indicators/src/ai/weights-v1.json` · Script huấn luyện:
`scripts/train_ai_trend.py` · ADR: `docs/adr/0008-chi-bao-ai-mo-hinh.md`

Hai chỉ báo AI này đều là `IndicatorDef` như 15 chỉ báo chuẩn (đặc tả GD2
mục 8): chỉ nhận `Candle` qua `update(c)` / `commit(c)`, suy luận đồng bộ,
không gọi API AI bên ngoài lúc chạy. Mỗi chỉ báo AI tự chạy các chỉ báo
chuẩn con bên trong (cùng hợp đồng update/commit) và tính đặc trưng/tín
hiệu từ trạng thái nội bộ đó.

> **Nhãn bắt buộc trên mọi đầu ra của cả hai chỉ báo: "Không phải khuyến
> nghị đầu tư".** Không dùng từ "tín hiệu VIP", không hứa lợi nhuận, không
> khẳng định hiệu quả trên thị trường thật vượt ngoài backtest dưới đây.

---

## 1. Chỉ báo AI dự báo xu hướng — `ai-trend`

### 1.1. Đặc trưng (10 đặc trưng, theo đúng thứ tự này)

Mọi đặc trưng đều tính được từ nến + đầu ra của 15 chỉ báo chuẩn ở tham
số mặc định (đặc tả GD2 mục 4; công thức tham chiếu độc lập
`fixtures/reference/reference.py`). Ký hiệu: `c[t]` = giá đóng nến `t`,
`ATR[t]` = ATR(14) Wilder, `EMA21/EMA55` = EMA Cloud fast/slow.

| #   | Tên                    | Định nghĩa                                                                            | Ý nghĩa                                                                                                 |
| --- | ---------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 1   | `ema21_slope_atr`      | `(EMA21[t] − EMA21[t−5]) / (5·ATR[t])`                                                | Độ dốc EMA21 chuẩn hoá theo ATR: xu hướng ngắn hạn đang tăng tốc hay chậm lại                           |
| 2   | `price_ema55_atr`      | `(c[t] − EMA55[t]) / ATR[t]`                                                          | Khoảng cách giá–EMA55 theo đơn vị ATR: giá đang cách xa xu hướng trung hạn bao nhiêu                    |
| 3   | `ema_cloud_spread_atr` | `(EMA21[t] − EMA55[t]) / ATR[t]`                                                      | Độ tách của dải EMA Cloud: xu hướng ngắn hạn so với trung hạn                                           |
| 4   | `rsi_centered`         | `(RSI14[t] − 50) / 50`                                                                | RSI lệch khỏi trung tính, về [−1, 1]                                                                    |
| 5   | `adx_norm`             | `ADX14[t] / 100`                                                                      | Độ mạnh xu hướng (0 = không xu hướng, 1 = rất mạnh). Không mang hướng — hướng do các đặc trưng khác cho |
| 6   | `macd_hist_atr`        | `MACD.histogram[t] / ATR[t]`                                                          | Động lượng MACD theo đơn vị ATR                                                                         |
| 7   | `ret5_atr`             | `(c[t] − c[t−5]) / ATR[t]`                                                            | Lợi suất 5 nến gần nhất theo đơn vị ATR: quán tính giá                                                  |
| 8   | `bb_pos_centered`      | `2·(c[t] − lower) / (upper − lower) − 1`, với upper/lower/middle của Bollinger(20, 2) | Vị trí giá trong dải Bollinger, về [−1, 1]: −1 = dải dưới, +1 = dải trên                                |
| 9   | `stoch_k_centered`     | `(%K[t] − 50) / 50`                                                                   | Stochastic %K lệch khỏi trung tính                                                                      |
| 10  | `supertrend_dir`       | `SuperTrend.dir[t]` ∈ {+1, −1}                                                        | Hướng xu hướng theo SuperTrend                                                                          |

**Cách tính tăng dần:** chỉ báo AI giữ bên trong một instance của mỗi
chỉ báo chuẩn con (EMA Cloud, ATR, RSI, MACD, ADX, Bollinger,
Stochastic, SuperTrend) và gọi `update`/`commit` của chúng với cùng nến
`c` mà nó nhận được. Mỗi đặc trưng chỉ dùng giá trị đã commit của các
chỉ báo con + tối đa 5 nến giá đóng gần nhất (lưu trong cửa sổ lăn nhỏ).
Không tính lại toàn bộ lịch sử mỗi tick.

**Warmup tối thiểu: 55 nến.** Yếu tố quyết định là EMA55 (`slow` của
EMA Cloud khác null từ nến 55). Các đặc trưng khác sẵn sàng sớm hơn
(MACD histogram từ nến 34, ADX từ nến 28, RSI từ nến 15, ATR từ nến 15,
Bollinger từ nến 20, Stochastic %K từ nến 16, SuperTrend từ nến 11,
EMA21[t−5] từ nến 26). Trước nến 55, mọi output của `ai-trend` là null.

### 1.2. Nhãn và horizon

- **Horizon H = 5 nến M1** (5 phút). Lý do: khớp chu kỳ cảnh báo của app
  (Pre-signal ≥ 60 s trước khi nến đóng, Confirmed ≤ 2 s sau khi đóng) —
  dự báo 5 phút tới là khoảng thời gian mà một cảnh báo còn có ý nghĩa
  hành động; H dài hơn (15/30 nến) đã thử trên tập train và không cải
  thiện accuracy (xem mục 1.6).
- **Nhãn:** `r = (c[t+5] − c[t]) / ATR[t]`; `up` nếu `r > +0,5`;
  `down` nếu `r < −0,5`; còn lại `sideways`. Ngưỡng ±0,5 ATR được chọn
  vì: (a) chuẩn hoá theo biến động — cùng một ngưỡng dùng được cho cả
  BTC lẫn vàng dù giá tuyệt đối khác nhau hàng chục lần; (b) 0,5 ATR/5
  phút là mức di chuyển "đáng kể" nhưng vẫn xảy ra thường xuyên (lớp
  đi ngang chiếm 21,9% tập train — không quá hiếm, không áp đảo).

### 1.3. Mô hình và công thức suy luận

**Hồi quy logistic đa lớp (softmax), tuyến tính, 3 lớp
up/sideways/down.** Không cây, không mạng nơ-ron, không hộp đen: toàn bộ
mô hình là một ma trận trọng số 3×10 + bias 3 số, suy luận là phép nhân
ma trận + softmax, xác định hoàn toàn, chạy được đồng bộ trong
TypeScript mà không cần thư viện ML.

Chuẩn hoá: `zᵢ = (xᵢ − meanᵢ) / stdᵢ`, với `mean`/`std` là của **tập
huấn luyện** (lưu trong file trọng số). Suy luận:

```
logit_k = Σᵢ W[k][i] · zᵢ + b[k]        (k = up, sideways, down)
P(k)    = exp(logit_k) / Σⱼ exp(logit_j)
```

Output của chỉ báo: 3 xác suất `pUp`, `pSideways`, `pDown` (tổng = 1) +
nhãn argmax. Xác suất ở đây là **độ tin cậy hiệu chuẩn thô của mô hình
tuyến tính**, không phải xác suất thị trường thật.

### 1.4. Dữ liệu huấn luyện và cách chia

- **Dữ liệu thật, không tổng hợp:** nến M1 BTCUSDT từ Binance public
  REST qua mirror `https://data-api.binance.vision/api/v3/klines`
  (không cần key), file `fixtures/btcusdt_m1_30d.csv`.
- **43.666 nến, 2026-10-30 00:00 → 2026-11-29 07:45 UTC, 0 khoảng
  trống** (kiểm tra liên tục từng phút). Tải bằng
  `scripts/train_ai_trend.py --download` (44 lần gọi, tối đa 1000
  nến/lần, phân trang theo thời gian).
- **Chia theo thời gian, không xáo trộn:** 80% đầu = tập huấn luyện,
  20% cuối = tập giữ lại (held-out). Ranh giới ở nến thứ 34.932.
  Mẫu train không dùng nến nào sau ranh giới để tính nhãn (mẫu train
  cuối cùng có `t + 5 < 34.932`).

| Tập      | Khoảng thời gian (UTC)              | Số mẫu | up             | sideways      | down           |
| -------- | ----------------------------------- | ------ | -------------- | ------------- | -------------- |
| Train    | 2026-10-30 00:00 → 2026-11-23 06:11 | 34.873 | 13.187 (37,8%) | 7.642 (21,9%) | 14.044 (40,3%) |
| Held-out | 2026-11-23 06:12 → 2026-11-29 07:45 | 8.729  | 3.149 (36,1%)  | 2.263 (25,9%) | 3.317 (38,0%)  |

### 1.5. Siêu tham số và bảng trọng số (v1)

Huấn luyện bằng numpy tự viết (không có sklearn trên máy): Adam
full-batch, learning rate 0,05, 1500 epoch, L2 λ = 0,001, seed 42,
khởi tạo trọng số N(0; 0,01). File trọng số:
`packages/indicators/src/ai/weights-v1.json`.

**Mean/std chuẩn hoá (theo tập train, đúng thứ tự đặc trưng mục 1.1):**

| #   | Đặc trưng            | mean      | std      |
| --- | -------------------- | --------- | -------- |
| 1   | ema21_slope_atr      | −0,006603 | 0,171937 |
| 2   | price_ema55_atr      | −0,114186 | 2,978169 |
| 3   | ema_cloud_spread_atr | −0,044098 | 1,549298 |
| 4   | rsi_centered         | −0,010919 | 0,237539 |
| 5   | adx_norm             | 0,253511  | 0,105838 |
| 6   | macd_hist_atr        | −0,006339 | 0,307503 |
| 7   | ret5_atr             | −0,044281 | 2,034244 |
| 8   | bb_pos_centered      | −0,031053 | 0,657779 |
| 9   | stoch_k_centered     | −0,039012 | 0,597681 |
| 10  | supertrend_dir       | −0,000774 | 1,000000 |

**Ma trận trọng số W (hàng = lớp, cột = đặc trưng 1..10) và bias:**

| Lớp      | f1        | f2        | f3        | f4        | f5        | f6        | f7        | f8        | f9        | f10       | bias      |
| -------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- |
| up       | −0,050774 | −0,065139 | 0,037417  | 0,026569  | −0,001663 | 0,028227  | 0,033161  | −0,061540 | 0,012480  | 0,004436  | 0,252987  |
| sideways | 0,100804  | 0,126165  | −0,103652 | −0,084902 | 0,008781  | −0,017586 | −0,029137 | 0,018490  | −0,046423 | −0,009313 | −0,291923 |
| down     | −0,050031 | −0,061026 | 0,066235  | 0,058334  | −0,007118 | −0,010641 | −0,004023 | 0,043049  | 0,033942  | 0,004877  | 0,316290  |

(Bảng này sao từ `weights-v1.json`; JSON là bản chính. Lệnh kiểm tra:
`python3 scripts/train_ai_trend.py` sinh lại đúng file này.)

### 1.6. Kết quả đo — đọc thẳng, không tô hồng

Lệnh đã chạy: `python3 scripts/train_ai_trend.py` (12,9 s, 2026-11-29).

- **Accuracy tập train: 0,4117 — CHỈ ĐỂ THAM KHẢO**, không phải kết
  quả backtest (mô hình đã nhìn thấy tập này).
- **Accuracy tập held-out (ngoài mẫu): 0,4066**, so với baseline "luôn
  đoán lớp đa số (down)": **0,3800**. Mô hình hơn baseline **+2,66 điểm
  phần trăm** — có tín hiệu thật nhưng rất yếu. Đây là kết quả đúng với
  bản chất nhiễu của M1: hướng giá 5 phút tới gần như không dự báo được
  bằng mô hình tuyến tính trên 10 đặc trưng này.
- **Confusion matrix held-out** (hàng = nhãn thật, cột = dự đoán;
  thứ tự up / sideways / down):

  |                       | pred up | pred sideways | pred down |
  | --------------------- | ------- | ------------- | --------- |
  | true up (3.149)       | 1.206   | 0             | 1.943     |
  | true sideways (2.263) | 710     | 0             | 1.553     |
  | true down (3.317)     | 974     | 0             | 2.343     |

- **Precision/recall từng lớp (held-out):** up 0,4173 / 0,3830;
  sideways **0 / 0**; down 0,4013 / 0,7064.
- **Hạn chế lớn nhất (ghi rõ, không giấu): mô hình KHÔNG BAO GIỜ đoán
  lớp "sideways" theo argmax.** Lớp đi ngang có xác suất được tính
  (không phải 0), nhưng argmax luôn rơi vào up hoặc down. Nguyên nhân:
  với ngưỡng ±0,5 ATR, lớp đi ngang khó tách tuyến tính khỏi hai lớp
  còn lại. Vì vậy UI **phải hiển thị cả 3 xác suất**, không chỉ nhãn
  argmax; nhãn argmax của v1 thực chất là phân loại nhị phân up/down.
- **Các phương án đã thử và loại (đo trên tập train, không chỉnh trên
  held-out):** trọng số lớp cân bằng theo tần suất (train 0,3742 —
  thấp hơn cả baseline train 0,4027, loại); horizon H=15 (train 0,4650
  so baseline 0,4536, vẫn suy biến lớp sideways, loại); H=30 (train
  0,4790 so baseline 0,4727, vẫn suy biến, loại); ngưỡng ±1,0 ATR
  (lớp sideways áp đảo, mô hình đoán toàn sideways, loại). Không có
  phương án nào cho thấy mô hình tuyến tính vượt trội rõ rệt — v1 giữ
  H=5 / ±0,5 ATR như thiết kế ban đầu và ghi nhận giới hạn này.

### 1.7. Giới hạn đã biết của `ai-trend` v1

1. Huấn luyện trên **BTCUSDT M1**. Dùng cho **XAUUSD chỉ là điểm khởi
   đầu** — chưa có dữ liệu vàng thật để huấn luyện riêng (cần key
   Twelve Data, chưa được cấp). Không khẳng định mô hình giữ được
   accuracy trên vàng, trên khung khác M1, hay trên thị trường thật
   ngoài khoảng 30/10–29/11/2026.
2. Hiệu quả ngoài mẫu chỉ hơn baseline lớp đa số 2,66 điểm phần trăm;
   lớp sideways không bao giờ được đoán theo argmax (mục 1.6).
3. Mô hình tuyến tính: không bắt được quan hệ phi tuyến hay chế độ thị
   trường thay đổi (regime shift). Cần huấn luyện lại định kỳ khi có dữ
   liệu mới — file trọng số có `version` để thay v2 mà không đổi code.
4. Không dùng tin tức / lịch kinh tế ở v1 (mục 3).
5. Mọi đầu ra gắn nhãn "Không phải khuyến nghị đầu tư".

### 1.8. Vòng cải thiện 2026-11-29 (v2) — GIỮ NGUYÊN v1

**Báo cáo thử nghiệm đầy đủ: `docs/ai-improvement-experiments.md`.
Quyết định: `docs/adr/0011-ai-cai-thien-giu-v1.md`. Kết quả: mục tiêu
≥ 80% KHÔNG đạt; app tiếp tục dùng `weights-v1.json`, H = 5.
`weights-v2.json` chỉ là artifact ứng viên, không nối vào code chạy.**

**Dữ liệu vàng.** Nến M1 XAUUSD thật từ Twelve Data,
`fixtures/xauusd_m1_45d.csv`: 65.623 nến, 2026-10-15 00:00 →
2026-11-29 13:42 UTC. Close 4.111,86 → 3.654,48; min 3.427,59 /
max 4.198,49 — toàn bộ cửa sổ 45 ngày là một xu hướng giảm lớn.
Volume = 0 (Twelve Data không trả volume cho XAU/USD). Chia theo
thời gian, không xáo trộn: 80% đầu = vùng train, 20% cuối =
held-out; vùng train chia tiếp 80/20 thành train-sub / validation.
Mọi lựa chọn chỉ quyết trên validation; held-out chỉ đo một lần duy
nhất cho cấu hình đã chốt.

**Quyết định loại nến đóng cửa cuối tuần.** Dữ liệu vàng có nến liên
tục 24/7 kể cả khi thị trường đóng cửa (Fri 22:00 → Sun 22:00 UTC,
đặc tả GD1 §6) — nhưng các nến này là filler, không phải giá giao
dịch thật: biên độ nhỏ hơn ~15 lần giờ mở cửa; open đóng băng
(chủ nhật 29/11 có đúng 1 giá trị open cho cả 823 nến; open lặp lại
ở lag 6 giờ tới 49,32% vào chủ nhật, thứ 2–thứ 6 là 0,00%); nhãn
H=60 trong cửa sổ đóng cửa lệch 88,6% về sideways (giờ mở cửa:
8,9%). **Ranh giới chính xác (đã implement trong
`scripts/train_ai_trend_v2.py:validity_mask`):** cửa sổ đóng cửa =
nến có giờ UTC rơi vào **thứ 6 ≥ 22:00, hoặc thứ 7 (cả ngày), hoặc
chủ nhật < 22:00**. Một mẫu tại chỉ số `t` chỉ hợp lệ khi **không có
nến nào trong đoạn `[t−lookback, t+H]`** rơi vào cửa sổ đóng cửa,
với `lookback = 54` cho bộ 10 đặc trưng gốc (cửa sổ EMA55) và
`lookback = 224` cho bộ mở rộng (cửa sổ RSI M15). Loại 30,5–31,1%
mẫu. Caveat: các chỉ báo đệ quy (EMA/RSI/ATR) tính trên toàn bộ
chuỗi nên giá trị tại `t` vẫn chịu ảnh hưởng suy giảm theo cấp số
nhân của nến đóng cửa cũ hơn `lookback` (trọng số còn lại sau 55
nến của EMA55 ≈ 13%) — ảnh hưởng nhỏ, được chấp nhận. App cần lọc
nến filler ở tầng dữ liệu (chưa làm — xem ADR-0011).

**Bảng kết quả từng đòn bẩy (tóm tắt; chi tiết xem báo cáo thử
nghiệm mục 5).** Tất cả trên validation vàng (~7.500 mẫu), Δ so với
baseline lớp đa số; sai số chuẩn accuracy ≈ 0,56 điểm — chênh lệch
dưới ~1,1 điểm nằm trong nhiễu.

| Đòn bẩy                             | Kết quả validation                                                   | Kết luận                                                                           |
| ----------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Huấn luyện riêng cho vàng, H=5      | 0,3806, Δ −1,44                                                      | Không cải thiện                                                                    |
| Chân trời H=15 / H=60 / H=120       | Δ −0,64 / **+0,04** / −0,30                                          | H=60 duy nhất không âm; accuracy tuyệt đối tăng theo H chỉ vì baseline tăng theo H |
| Thêm 4 đặc trưng đa khung (M5/M15)  | H=5: +0,17; H=60: −0,31                                              | LOẠI                                                                               |
| Hồi quy bậc 2 (poly2, 65 đặc trưng) | H=5: Δ −0,30; H=60: Δ −1,18                                          | LOẠI                                                                               |
| Cây quyết định depth 3/4            | H=5: Δ −1,23 / −0,45; H=60: Δ −2,25                                  | LOẠI                                                                               |
| Boosting SAMME (30 cây sâu 2)       | H=5: Δ −0,93                                                         | LOẠI                                                                               |
| L2 = 0,01 / 0,1                     | H=5: Δ −0,99 / −0,72                                                 | LOẠI                                                                               |
| Hệ số nhân lớp sideways (m = 1,5–5) | Accuracy rơi ~9 điểm                                                 | LOẠI                                                                               |
| Gating confidence ≥ 0,5 (H=60)      | Val 0,6071 @ 38,6% coverage; held-out 0,4306 @ 59,5% — không tái lập | Không dùng                                                                         |

**Kết quả held-out chốt (đánh giá một lần duy nhất, cấu hình chốt:
logreg, 10 đặc trưng gốc, H=60, L2=1e-3, fit lại trên toàn bộ vùng
train 37.414 mẫu).** Held-out 20/11 10:58 → 27/11 20:59 UTC,
n = 7.688:

| Chỉ số                            | Giá trị                                               |
| --------------------------------- | ----------------------------------------------------- |
| Accuracy                          | **0,4627** (3.557/7.688)                              |
| Baseline lớp đa số (down, 46,32%) | 0,4632                                                |
| Δ so với baseline                 | **−0,05 điểm**                                        |
| Confusion (up/sideways/down)      | `[[37, 0, 3314], [14, 0, 762], [41, 0, 3520]]`        |
| Gating conf ≥ 0,5                 | coverage 59,48% / accuracy 0,4306 (thấp hơn toàn tập) |
| Gating conf ≥ 0,7                 | 15 mẫu / accuracy 1,0 (vô nghĩa thống kê)             |

Mô hình đoán down 7.596/7.688 mẫu (98,8%); lớp sideways precision /
recall = 0/0 như v1. Số v1 tái tạo khớp tuyệt đối 0,4066 trên BTC
(sanity-check, xem báo cáo thử nghiệm mục 1). Số held-out v2 đã
được điều phối viên kiểm chứng độc lập bằng cách chạy lại script
final.

**Quyết định giữ v1 (ADR-0011).** v2 không hơn baseline ngoài mẫu
(Δ −0,05) nên không tích hợp theo quy tắc vòng này (chỉ đổi khi đo
được cải thiện thật); H=60 đổi ngữ nghĩa sản phẩm (dự báo 1 giờ
thay vì 5 phút, không khớp chu kỳ cảnh báo Pre-signal/Confirmed)
mà không có cơ sở đo lường để đổi. Mục tiêu ≥ 80% không đạt theo
bất kỳ định nghĩa hợp lý nào đã thử; đề xuất mục tiêu thực tế hơn
(Δ ≥ +3 điểm trên ≥ 4 tuần held-out không trùng lặp, hoặc đổi bài
toán) xem ADR-0011 và báo cáo thử nghiệm mục 8.

### 1.9. Vòng cải thiện AI 2 (2026-11-30) — KHÔNG TÍCH HỢP, giữ v1

Tiêu chí tích hợp (không hạ chuẩn): accuracy ≥ 80% trên tập đã dự
báo, coverage ≥ 5%, Δ ≥ +3 điểm so với baseline tính trên CÙNG tập
đã dự báo, ≥ 4 tuần held-out không trùng lặp, n ≥ 100, cận dưới
Wilson ≥ 70%. Dữ liệu: BTC/ETH mỗi loại 1.051.200 nến M1, 2 năm,
22 fold walk-forward (88 tuần held-out/symbol); vàng 2.530.315 nến
M1, 6,6 năm (2020-04-06 → 2026-11-30, toàn bộ lịch sử Twelve Data),
82 fold (328 tuần held-out). Chi tiết đầy đủ:
`docs/ai-improvement-v2-data.md` (Bước A), `-selective.md` (B1),
`-long.md` / `-long-gold.md` (B2), `-vol.md` / `-vol-gold.md` (B3);
biên bản + kiểm chứng độc lập Bước C:
`docs/bien-ban-ban-giao-cai-thien-ai-v2.md`; ADR-0030.

| Hướng                                    | Số tốt nhất (held-out)                                                                                                                            | Kết luận  |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| B1 dự báo có chọn lọc (Platt H=60 τ=0,5) | BTC+ETH: acc 0,5111 / 198.541 mẫu, Δ +0,0307; vàng full: acc 0,4947, Δ −0,0053 (thua cả baseline)                                                 | KHÔNG ĐẠT |
| B2 khung dài H1/H4                       | M1-H5 tốt nhất: ETH Δ +1,69pp (acc 0,3994); H1-H1 Δ = 0,00; chân trời dài Δ −5 đến −8pp                                                           | KHÔNG ĐẠT |
| B3 đổi bài toán                          | Biến động BTC: acc 0,6152, Δ +0,0314 (tín hiệu thật đầu tiên, nhưng không tái lập trên ETH/vàng); đảo chiều BTC acc 0,8328 nhưng Δ = 0,0000 (bẫy) | KHÔNG ĐẠT |

**Quyết định giữ v1 (ADR-0030).** Không hướng nào đạt tiêu chí;
điểm chặn ở mọi nơi là accuracy 80%. `ai-trend` vẫn
`weights-v1.json`, H = 5. Vòng 2 không tạo file trọng số mới
(`weights-v2.json` vòng 1 vẫn loại, không tích hợp lại). AI ở gói
Free với nhãn tham khảo, không vào Pro dưới bất kỳ hình thức nào
(kể cả beta). Hợp đồng abstention trong kiến trúc R3 vẫn để dành
cho vòng sau nếu có mô hình đạt chuẩn.

---

## 2. Chỉ báo AI chấm điểm tín hiệu — `ai-score`

Không học máy. Quy tắc gộp có trọng số, đặt bằng lập luận và **ghi rõ
từng luật** — không hộp đen, không tự fit trên tập held-out (tập đó chỉ
để đo, và cũng không dùng để chỉnh các trọng số dưới đây).

### 2.1. Luật chuyển từng chỉ báo chuẩn thành tín hiệu hướng sᵢ ∈ [−1, +1]

Tham số mặc định của 15 chỉ báo chuẩn (đặc tả GD2). `clip(x)` = giới hạn
về [−1, +1].

| #   | Chỉ báo           | Luật sᵢ                                          | Trọng số wᵢ | Lý do trọng số                                                                                                                 |
| --- | ----------------- | ------------------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 1   | ema (EMA21)       | +1 nếu `close > EMA21`, −1 nếu ngược lại         | 1,0         | Xu hướng trung hạn đơn giản; trùng lặp một phần với EMA Cloud nên không cho cao                                                |
| 2   | ema-cloud (21/55) | +1 nếu `fast > slow`, −1 nếu ngược lại           | 2,0         | Căn chỉnh 2 EMA ít nhiễu hơn 1 EMA đơn                                                                                         |
| 3   | supertrend        | `dir` (+1 / −1)                                  | 2,0         | Xu hướng + trailing stop; đã xác minh khớp TA-Lib                                                                              |
| 4   | macd              | +1 nếu `histogram > 0`, −1 nếu ngược lại         | 2,0         | Động lượng; histogram = MACD − signal nên đổi dấu đúng lúc giao cắt                                                            |
| 5   | rsi               | `clip((RSI14 − 50) / 25)`                        | 1,5         | Liên tục thay vì nhị phân (RSI 75 → +1, 25 → −1); dao động nên thấp hơn nhóm xu hướng                                          |
| 6   | adx               | `sign(+DI − −DI) · (ADX / 100)`                  | 2,0         | Hướng lấy từ DI, độ lớn nhân với ADX: xu hướng yếu thì tín hiệu yếu theo — đây là cơ chế lọc nhiễu chính                       |
| 7   | stochastic        | `clip((%K − 50) / 25)`                           | 1,0         | Dao động nhanh, nhiễu nhất trên M1 → trọng số thấp nhất trong nhóm dùng                                                        |
| 8   | bollinger         | `clip((close − middle) / ((upper − lower) / 2))` | 1,0         | Đọc theo hướng xu hướng (giá trên middle = tăng). Đọc ngược (mean-reversion) sẽ đảo dấu — v1 chọn đọc xu hướng và ghi rõ ở đây |
| 9   | psar              | +1 nếu `close > PSAR`, −1 nếu ngược lại          | 1,5         | Điểm đảo xu hướng; nhạy nhưng hay lật trong đi ngang                                                                           |
| 10  | vwap              | +1 nếu `close > VWAP`, −1 nếu ngược lại          | 1,0         | Mốc giá trị trong phiên; chỉ có ý nghĩa trong ngày                                                                             |
| 11  | sma (SMA20)       | +1 nếu `close > SMA20`, −1 nếu ngược lại         | 0,5         | Trùng lặp gần hoàn toàn với EMA21 — giữ để đủ mặt chỉ báo nhưng trọng số tối thiểu, tránh đếm trùng                            |
| 12  | pivot             | +1 nếu `close > P`, −1 nếu ngược lại             | 0,5         | Mức ngày trước, thô trên M1; chỉ làm mốc phụ                                                                                   |

**Không dùng (ghi rõ lý do):**

- **liquidity (swing high/low):** mức swing là hỗ trợ/kháng cự, không
  mang hướng — giá quét swing high có thể là tiếp diễn hoặc đảo chiều,
  không thể gán dấu +1/−1 mà không thêm giả định.
- **order-block:** hộp OB là vùng giá, không phải hướng; giá nằm trong
  hay ngoài hộp không cho tín hiệu hướng nếu không kèm ngữ cảnh.

### 2.2. Công thức gộp

Tổng trọng số Σwᵢ = 16,0 (khi đủ 12 chỉ báo).

```
S     = Σ(wᵢ·sᵢ) / Σwᵢ          ∈ [−1, +1]   (tín hiệu gộp)
score = 50 + 50·S               ∈ [0, 100]   (0 = giảm mạnh, 50 = trung tính, 100 = tăng mạnh)
conf  = |S|                     ∈ [0, 1]     (độ tin cậy = mức đồng thuận)
```

- **Độ tin cậy là độ đồng thuận, KHÔNG phải xác suất đúng.** conf = 1
  khi cả 12 chỉ báo cùng hướng; conf = 0 khi chúng triệt tiêu nhau.
  Kèm theo score, UI hiển thị số chỉ báo đồng thuận với dấu của S
  (dạng `k/12`).
- **Quy tắc hiển thị:** |S| < 0,2 (score 40–60) → "không có hướng rõ
  ràng". Đây là quy tắc hiển thị, không làm thay đổi score.
- **Thiếu dữ liệu:** nếu một chỉ báo con chưa có output khác null tại
  nến hiện tại (chưa đủ warmup), trọng số của nó **loại khỏi cả tử số
  và mẫu số** (chuẩn hoá lại trên các chỉ báo còn lại). Không thay 0
  cho tín hiệu thiếu — thay 0 sẽ kéo score về 50 một cách giả tạo.
- **Warmup: 55 nến** (điểm đầy đủ 12 chỉ báo, do EMA Cloud slow).
  Trước đó score vẫn tính được với các chỉ báo đã sẵn sàng, theo quy
  tắc thiếu dữ liệu ở trên; từ nến 2 đã có PSAR nên score khác null
  sớm, nhưng chỉ đầy đủ từ nến 55.

### 2.3. Ví dụ tính tay (kiểm chứng được, số thật)

Nến BTCUSDT M1 cuối dữ liệu huấn luyện: **2026-11-29 07:45 UTC,
close 59.512,02**. Các giá trị con (tính bằng
`fixtures/reference/reference.py`): EMA21 59.535,19; EMA Cloud
59.535,19 / 59.525,60; SuperTrend dir −1; MACD histogram −6,47;
RSI 43,37; ADX 17,39 (+DI 28,84 / −DI 28,95); Stochastic %K 1,42;
Bollinger 59.603,50 / 59.549,51 / 59.495,53; PSAR 59.559,63; VWAP
59.444,12; SMA20 59.549,51; Pivot P 59.524,64.

| Chỉ báo    | wᵢ       | sᵢ      | wᵢ·sᵢ       |
| ---------- | -------- | ------- | ----------- |
| ema        | 1,0      | −1,0000 | −1,0000     |
| ema-cloud  | 2,0      | +1,0000 | +2,0000     |
| supertrend | 2,0      | −1,0000 | −2,0000     |
| macd       | 2,0      | −1,0000 | −2,0000     |
| rsi        | 1,5      | −0,2653 | −0,3979     |
| adx        | 2,0      | −0,1739 | −0,3478     |
| stochastic | 1,0      | −1,0000 | −1,0000     |
| bollinger  | 1,0      | −0,6945 | −0,6945     |
| psar       | 1,5      | −1,0000 | −1,5000     |
| vwap       | 1,0      | +1,0000 | +1,0000     |
| sma        | 0,5      | −1,0000 | −0,5000     |
| pivot      | 0,5      | −1,0000 | −0,5000     |
| **Tổng**   | **16,0** |         | **−6,9402** |

S = −6,9402 / 16 = **−0,4338** → **score = 28,31**,
**confidence = 0,4338**, đồng thuận **10/12** theo hướng giảm. Lưu ý
ADX chỉ 17,39 (< 20: thị trường không có xu hướng mạnh) nhưng 10/12
chỉ báo vẫn đồng thuận giảm — score phản ánh đúng sự đồng thuận đó,
không tự ý giảm điểm vì ADX thấp.

---

## 3. Bối cảnh thị trường (market-context): KHÔNG dùng ở v1

**Quyết định: chỉ báo AI v1 không nhận cờ sự kiện kinh tế.** Lý do:

1. **Hợp đồng không có đường đưa sự kiện vào.** `IndicatorState` chỉ
   nhận `Candle` (`packages/core/src/types.ts`). Đưa sự kiện vào đòi
   mở rộng hợp đồng trước khi có nhu cầu đã chứng minh.
2. **Không có bằng chứng đo được.** Chưa có dữ liệu gắn nhãn nào cho
   thấy cửa sổ ±30 phút quanh sự kiện tác động cao làm thay đổi phân
   phối hướng giá 5 phút của BTCUSDT theo cách mà mô hình tuyến tính
   này dùng được. Tier free của FXMacroData không có giá trị forecast
   (ADR-0007), lịch poll 6 giờ/lần — dữ liệu sự kiện ở v1 quá thưa để
   làm đặc trưng M1.
3. **Rủi ro sai lệch lớn hơn lợi ích.** Giảm độ tin cậy một cách máy
   móc quanh mọi sự kiện "high" sẽ làm nhiễu đúng những lúc thị trường
   biến động mạnh nhất mà không có căn cứ định lượng.

**Đề xuất cho tương lai (không implement ở v1, ghi vào ADR-0008):**
phương thức tùy chọn trên state của riêng chỉ báo AI (không sửa
`IndicatorState` chung):

```ts
// Chi co tren AiTrendState / AiScoreState, mac dinh tat.
setEventContext(events: readonly EconomicEvent[]): void;
```

Khi bật: nếu nến nằm trong ±30 phút của một sự kiện `impact = "high"`
có symbol trùng với symbol đang xem, nhân `confidence` (của `ai-score`)
với 0,5 và gắn cờ `nearHighImpactEvent: true` — **không đổi xác suất
hay score**, chỉ giảm độ tin cậy hiển thị. Áp dụng chỉ sau khi có
backtest đo được tác động trên dữ liệu thật.

---

## 4. Tái tạo và implement

**Tái tạo huấn luyện:**

```sh
python3 scripts/train_ai_trend.py            # dung CSV san co, sinh lai weights-v1.json
python3 scripts/train_ai_trend.py --download # tai lai du lieu that roi huan luyen
```

Script in ra số mẫu, phân bổ lớp, accuracy train (tham khảo), accuracy
held-out, confusion matrix và precision/recall — các con số trong tài
liệu này phải khớp với output của lần chạy đó.

**Gợi ý cho agent implement TypeScript (không thuộc phạm vi tài liệu
này):** tạo `packages/indicators/src/ai/ai-trend.ts` và `ai-score.ts`;
mỗi state giữ các chỉ báo chuẩn con (import def từ `defs.ts`,
`create(defaults)`), gọi `update`/`commit` của chúng với cùng nến;
đọc trọng số từ `weights-v1.json` (import JSON, coi như dữ liệu, không
hard-code số vào code); warmup = 55 cho cả hai; output `ai-trend`:
`pUp`, `pSideways`, `pDown` (kèm nhãn "Không phải khuyến nghị đầu tư"
ở tầng UI); output `ai-score`: `score`, `confidence`, `agreeCount`.
Viết test: đối chiếu suy luận TypeScript với script Python trên cùng
nến (sai số ≤ 1e-6 cho xác suất, ≤ 1e-9 cho score sau khi làm tròn),
test warmup/null, test TC-03 (update không làm sai commit).
