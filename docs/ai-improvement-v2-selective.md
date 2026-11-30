# Dự báo có chọn lọc + hiệu chuẩn đúng cách — Hướng B1, Vòng cải thiện AI 2

Ngày: 2026-11-30 · Agent: Hướng B1 (dự báo có chọn lọc + hiệu chuẩn) ·
Script: `scripts/train_ai_trend_v3_selective.py` ·
Dữ liệu chính thức: `fixtures/btcusdt_m1_2y.csv`, `fixtures/ethusdt_m1_2y.csv`,
`fixtures/xauusd_m1_multiyear.csv` (vàng đầy đủ 6,6 năm, mục 9),
manifest `fixtures/ai2_manifest.json` (Bước A) ·
Tài liệu mô hình gốc: `docs/ai-model.md`, `docs/ai-improvement-experiments.md`,
`docs/adr/0011-ai-cai-thien-giu-v1.md` · Giao thức kiểm chứng: R7 Phụ lục 2.

> **Không phải khuyến nghị đầu tư.** Mọi số liệu dưới đây là đo trên dữ
> liệu lịch sử, chưa tính phí / trượt giá / khớp lệnh.

## 0. Kết luận trước — đọc đoạn này là đủ

**Tiêu chí đạt (≥80% accuracy trên tập đã dự báo, coverage ≥5%,
Δ ≥ +3 điểm vs baseline trên CÙNG tập đã dự báo với KTC 95% không chứa 0,
≥4 tuần held-out không trùng lặp, n ≥ 100, cận dưới Wilson ≥ 70%):
KHÔNG ĐẠT — trên cả dữ liệu smoke-test, 22 fold walk-forward BTC/ETH
và 82 fold walk-forward vàng đầy đủ 6,6 năm.**

Số tốt nhất đo được trên held-out chính thức (cấu hình chốt Platt H=60,
τ=0,5; gộp 2 symbol, 44 fold, 88 tuần held-out mỗi symbol): **accuracy
0,5111 trên 198.541 mẫu đã dự báo (coverage 11,2%), baseline cùng tập
0,4804, Δ = +0,0307** — vượt baseline có ý nghĩa thống kê nhưng accuracy
chỉ 51%, cách xa mức 80%. Không một fold nào (kể cả fold tốt nhất,
n ≥ 100) vượt 54,8% accuracy. Ở τ=0,6, Δ gộp là −0,1943 (n=175) — độ tin
cậy càng cao càng tệ hơn baseline. **KHÔNG ĐẠT.**

Vàng đầy đủ 6,6 năm (82 fold, 328 tuần held-out, xem mục 9) còn tệ hơn:
cấu hình chốt raw H=60 τ=0,5 cho **accuracy 0,4947 trên 437.192 mẫu đã dự báo
(coverage 22,1%), baseline cùng tập 0,5000, Δ = −0,0053, KTC 95%
[−0,0066, −0,0040]** — THẤP HƠN baseline có ý nghĩa thống kê. Không một fold
nào (n ≥ 100) vượt 55,2% accuracy. **Kết luận B1 (BTC/ETH + vàng): KHÔNG ĐẠT
trên cả ba symbol** — tiêu chí accuracy 80% là điểm chặn ở mọi nơi; vàng là
symbol duy nhất có Δ gộp âm có ý nghĩa trên held-out.

## 1. Phương pháp — hiệu chuẩn làm ĐÚNG CÁCH (khác vòng 1 ở đâu)

### 1.1. Bài học vòng 1 và cách vòng này tránh

| Sai lầm vòng 1 | Cách vòng này tránh |
|---|---|
| Gating theo confidence THÔ (chưa hiệu chuẩn bao giờ) | Mọi ngưỡng τ đều đặt trên confidence ĐÃ hiệu chuẩn |
| "Hiệu chuẩn" được đánh giá trên cùng tập đã fit (nếu có) | Calibrator chỉ fit trên dự báo OUT-OF-FOLD (mục 1.2) |
| Một cửa sổ val 7 ngày → kết luận (60,7% → đảo ngược 42,9%) | 22 fold walk-forward, 88 tuần held-out không trùng lặp (mục 2) |
| Baseline so sánh là baseline toàn tập | Baseline tính trên CÙNG tập đã dự báo (chuẩn R7) |
| Claim trên n nhỏ (15 mẫu, acc 1,0) | Mọi ô đều báo n; ô n < 100 bị đánh dấu vô nghĩa (R7 V8) |
| Không có KTC cho Δ | Wilson cho accuracy + KTC ghep cặp cho Δ (mục 1.4) |

### 1.2. Out-of-fold expanding-window (trái tim của phương pháp)

Chia tập fit (train của fold, đã sắp theo thời gian) thành K = 4 đoạn
liên tục. Đoạn k (k ≥ 1) được dự báo bởi mô hình chỉ train trên các đoạn
< k — mô hình chưa bao giờ thấy các mẫu này khi fit. Đoạn 0 không có
OOF (chỉ làm tập train khởi động). Calibrator fit TRÊN các dự báo OOF
này (n_oof ≈ 75% tập fit). Sau đó:

- fit mô hình gốc trên TOÀN BỘ tập fit;
- áp calibrator (đã fit trên OOF) lên validation / held-out;
- mọi lựa chọn (H, calibrator, τ) chỉ quyết trên validation;
- held-out mỗi fold chỉ đo MỘT LẦN cho cấu hình đã chốt.

Không xáo trộn, không look-ahead: mọi đặc trưng/nhãn chỉ dùng nến đã
đóng tại t (nhãn cần close[t+H], mẫu train cuối có nhãn hoàn toàn trước
ranh giới val — quy tắc của `ai2_common.fold_sample_masks`).

### 1.3. Ba phương pháp hiệu chuẩn (đều fit trên OOF)

Mô hình gốc: logreg đa lớp, 10 đặc trưng gốc, softmax — như v1/v2.
Confidence thô = max softmax (xác suất của lớp argmax).

- **raw** (đối chiếu): confidence thô, không hiệu chuẩn.
- **temperature**: một nhiệt độ T > 0 trên logits, tối thiểu NLL đa lớp
  trên OOF (dạng Platt đa lớp). T > 1 làm mềm phân phối (giảm tự tin).
- **platt**: hồi quy logistic trên logit(max_p) → P(argmax đúng), fit
  trên nhãn nhị phân đúng/sai của OOF. Đây là hiệu chuẩn TRỰC TIẾP cho
  quyết định chọn lọc: τ đặt trên P(dự báo này đúng).
- **isotonic (PAVA)**: hồi quy đẳng điệu không tham số trên (max_p,
  đúng/sai) của OOF — ánh xạ bậc thang đơn điệu. Tự viết PAVA (~30 dòng),
  không sklearn.

Cả ba đều GIỮ NGUYÊN argmax (chỉ đổi độ tin cậy) — trừ temperature đổi
nhẹ phân phối nhưng thực tế argmax không đổi trên các tập đã đo. Vì vậy
accuracy toàn tập (τ = 0) gần như không đổi sau hiệu chuẩn; hiệu chuẩn
chỉ thay đổi AI ĐƯỢC dự báo ở ngưỡng nào.

### 1.4. Metric — mọi ô đều có n, baseline cùng tập, và KTC

Với mỗi (H, calibrator, τ), τ ∈ {0,0 / 0,5 / 0,6 / 0,7 / 0,8 / 0,9}:

- **accuracy**: tỷ lệ đúng trên tập ĐÃ dự báo (conf_cal ≥ τ).
- **coverage**: n_dự_báo / n_tổng.
- **n**: số mẫu đã dự báo — BẮT BUỘC; ô n < 100 coi là vô nghĩa thống kê.
- **baseline_same_subset**: tỷ lệ lớp đa số TRÊN CÙNG tập đã dự báo.
- **Δ = accuracy − baseline_same_subset**.
- **KTC 95% accuracy**: khoảng Wilson.
- **KTC 95% Δ**: khoảng ghép cặp — d_i = 1[đúng] − 1[y_i = lớp đa số]
  ∈ {−1, 0, +1}; Δ = mean(d); KTC = Δ ± 1,96·sd(d)/√n. Kiểm chứng bằng
  bootstrap 2000 lần trên 1 tập val XAU H=5: analytic [−0,0241, −0,0048]
  vs bootstrap [−0,0245, −0,0046] — khớp; analytic là O(n),
  deterministic, dùng cho 500+ ô của chế độ manifest.
- **ECE**: 10 bin đều trên [0,1], Σ (n_b/n)·|acc_b − conf_b|, trên toàn
  tập (không chỉ tập đã dự báo) — trước và sau hiệu chuẩn.
- **Reliability**: bảng bin confidence vs tỷ lệ đúng, trước/sau hiệu
  chuẩn, trên val và held-out — để kiểm tra hiệu chuẩn CÓ CHUYỂN ĐƯỢC
  sang held-out không.
- **Brier** (cho P(argmax đúng)): phụ, để đối chiếu.

### 1.5. Bộ giải — L-BFGS thay Adam cho dữ liệu 2 năm (đã kiểm chứng tương đương)

V1/V2 dùng Adam full-batch 1500 epoch. Trên 121k mẫu/fold, Adam mất
~101 s/fit; OOF K=4 mất ~141 s — toàn bộ vòng manifest sẽ mất ~9 giờ.
Bài toán logreg + L2 là LỒI nên có nghiệm tối ưu duy nhất: giải bằng
L-BFGS (scipy) cho cùng nghiệm đó nhanh hơn. Kiểm chứng tương đương
trên tập XAU train-sub H=5 (30.195 mẫu): L-BFGS 102 vòng lặp, 2,2 s
(Adam: 29,9 s), cùng accuracy val 0,3806, cùng NLL val 1,0893,
max|ΔW| = 0,0001. Script có cờ `--solver {adam,lbfgs}` (mặc định adam
để so sánh được với v1/v2; chế độ manifest dùng lbfgs). Mọi số smoke-test
trong báo cáo này dùng Adam (đúng protocol v1/v2); mọi số manifest dùng
L-BFGS (đã kiểm chứng tương đương).

## 2. Dữ liệu chính thức (Bước A) — tóm tắt

Chi tiết đầy đủ: `docs/ai-improvement-v2-data.md`. Tóm tắt những gì B1 dùng:

- **BTC/ETH 2 năm**: `fixtures/btcusdt_m1_2y.csv`,
  `fixtures/ethusdt_m1_2y.csv` — M1 thật từ Binance public REST,
  2024-11-30 00:00 → 2026-11-29 23:59 UTC, mỗi file 1.051.200 nến +
  header, 0 gap, 0 chuỗi giá đóng đóng băng ≥ 60 phút. BTC đóng đầu/cuối
  97.428 → 60.013 (−38%); ETH 3.592 → 1.656 (−54%).
- **Manifest**: `fixtures/ai2_manifest.json` — 22 fold walk-forward
  rolling (12 tuần train + 4 tuần validation + 4 tuần held-out, bước
  4 tuần); held-out không trùng lặp, tổng 88 tuần; mỗi fold held-out
  40.315 mẫu (bộ cơ bản H=5), tổng 886.930 mẫu/symbol.
- **Chế độ thị trường held-out** (theo manifest): BTC 13 đi ngang /
  4 tăng / 5 giảm; ETH 14 / 3 / 5; biến động cao/thấp 11/11 mỗi symbol.
- **Vàng**: file 45 ngày `fixtures/xauusd_m1_45d.csv` (65.623 nến) chỉ dùng
  cho smoke-test chuyển đổi (mục 5). **File vàng đầy đủ
  `fixtures/xauusd_m1_multiyear.csv` (2.530.315 nến, 2020-04-06 06:40 →
  2026-11-30 UTC, khớp 100% với file 45 ngày) + bộ fold `gold_folds_full`
  (82 fold, 328 tuần held-out) đã chạy xong final — xem mục 9. Giới hạn:
  đợt giảm mạnh tháng 03/2020 KHÔNG có trong dữ liệu (xem mục 9.1).
- **Module dùng chung**: `scripts/ai2_common.py` — B1 dùng
  `load_candles / get_folds / build_features_labels / fold_sample_masks`,
  không tự định nghĩa lại split.

## 3. Quy tắc chọn cấu hình (kỷ luật như vòng 1)

- Mọi lựa chọn (H, calibrator, τ) chỉ quyết trên VALIDATION gộp của các
  fold (chọn cấu hình TOÀN CỤC, không chọn riêng từng fold).
- Quy tắc chọn (`pick_winner` trong script): trong các (H, calibrator, τ)
  có coverage ≥ 5% và n_predicted ≥ 100, chọn Δ lớn nhất; hòa thì chọn
  accuracy cao nhất, rồi τ thấp nhất (coverage cao hơn). Nếu không cấu
  hình nào thỏa điều kiện tối thiểu, chọn Δ cao nhất để báo cáo trung thực
  (vẫn là "không đạt").
- Held-out mỗi fold chỉ đo MỘT LẦN cho cấu hình đã chốt (fit lại trên
  train+val của fold, calibrator fit trên OOF của train+val).
- Cấu hình chốt trên validation: **Platt, H=60, τ=0,5** (ô thắng: ETH fold
  19, Δ=+0,0981 — xem mục 6.2, kèm cảnh báo winner's curse).
- Vàng chạy explore riêng trên bộ full và chốt cấu hình khác — **raw, H=60,
  τ=0,5** (ô thắng: fold 8, Δ=+0,0338 — xem mục 9.2); quy tắc chọn giống hệt.

## 4. Tái tạo

```sh
# Smoke-test phuong phap tren du lieu cu (KHONG phai so cuoi):
python3 scripts/train_ai_trend_v3_selective.py --mode explore --data fixtures/xauusd_m1_45d.csv --symbol XAUUSD --horizons 5,15,60
python3 scripts/train_ai_trend_v3_selective.py --mode explore --data fixtures/btcusdt_m1_30d.csv --symbol BTCUSDT --horizons 5,15,60
# Do held-out MOT LAN cho cau hinh da chot tren val (vi du XAU):
python3 scripts/train_ai_trend_v3_selective.py --mode final --data fixtures/xauusd_m1_45d.csv --symbol XAUUSD --horizon 60 --calibrator isotonic
python3 scripts/train_ai_trend_v3_selective.py --mode final --data fixtures/btcusdt_m1_30d.csv --symbol BTCUSDT --horizon 60 --calibrator temperature
# Vong chinh thuc tren manifest (2 giai doan, JSON ghi dan sau moi fold):
python3 scripts/train_ai_trend_v3_selective.py --mode manifest --phase explore --horizons 5,15,60 --symbols BTCUSDT,ETHUSDT --solver lbfgs --out-json docs/ai-improvement-v2-selective-manifest-explore.json
python3 scripts/train_ai_trend_v3_selective.py --mode manifest --phase final --winner 'H,calibrator,tau' --solver lbfgs --out-json docs/ai-improvement-v2-selective-manifest-final.json
# Vang day du 6,6 nam (82 fold, bo gold_folds_full; explore ~37 phut, final ~16 phut):
python3 scripts/train_ai_trend_v3_selective.py --mode manifest-gold-full --phase explore --horizons 5,15,60 --solver lbfgs --out-json docs/ai-improvement-v2-selective-manifest-gold-full-explore.json
python3 scripts/train_ai_trend_v3_selective.py --mode manifest-gold-full --phase final --winner '60,raw,0.5' --solver lbfgs --out-json docs/ai-improvement-v2-selective-manifest-gold-full-final.json
```

JSON kết quả đầy đủ (mọi ô selective, ECE, reliability, tham số
calibrator): `docs/ai-improvement-v2-selective-smoke-XAUUSD.json`,
`...-smoke-BTCUSDT.json`, `...-smoke-XAUUSD-final.json`,
`...-smoke-BTCUSDT-final.json`,
`docs/ai-improvement-v2-selective-manifest-explore.json`,
`docs/ai-improvement-v2-selective-manifest-final.json`,
`docs/ai-improvement-v2-selective-manifest-gold-full-explore.json` (984 kết quả),
`docs/ai-improvement-v2-selective-manifest-gold-full-final.json` (82 kết quả).
File `docs/ai-improvement-v2-selective-manifest-gold-explore.json` (248 kết quả,
bộ 22 fold vàng 2 năm, H=60 thiếu fold 18–21) CHƯA ĐẦY ĐỦ — không dùng cho final.

## 5. Smoke-test trên dữ liệu cũ (KHÔNG phải số cuối — chỉ kiểm tra phương pháp)

Mục đích: chứng minh pipeline chạy đúng + calibrator hoạt động, trước khi
chạy dữ liệu 2 năm. Chia kiểu v2: vùng train 80% đầu, held-out 20% cuối;
vùng train chia 80/20 thành train-sub / validation. Số liệu dưới đây KHÔNG
dùng để chốt đạt/không đạt.

### 5.1. Validation — vàng XAUUSD 45 ngày (val 13–20/11/2026, n ≈ 7.500)

| H | Calibrator | τ=0: acc / Δ | τ=0,5: n / cov / acc / Δ | τ=0,6+ | ECE thô → cal |
|---|---|---|---|---|---|
| 5 | raw | 0,3806 / −0,0144 | n=0 / 0% / — | n=0 | 0,0045 |
| 5 | temperature (T=1,19) | 0,3806 / −0,0144 | n=0 / 0% / — | n=0 | 0,0045 → 0,0087 |
| 5 | platt (a=0,62, b=−0,20) | 0,3811 / −0,0139 | n=0 / 0% / — | n=0 | 0,0045 → 0,0050 |
| 5 | isotonic (14 block) | 0,3818 / −0,0132 | n=0 / 0% / — | n=0 | 0,0045 → 0,0074 |
| 15 | raw | 0,4702 / −0,0064 | n=65 / 0,9% / 0,5077 / 0,0000 | n=0 | 0,0283 |
| 15 | temperature (T=1,05) | 0,4702 / −0,0064 | n=24 / 0,3% / 0,5000 / 0,0000 | n=0 | 0,0283 → 0,0326 |
| 15 | platt (a=0,35, b=−0,18) | 0,4702 / −0,0064 | n=0 / 0% / — | n=0 | 0,0283 → 0,0349 |
| 15 | isotonic (15 block) | 0,4686 / −0,0080 | n=0 / 0% / — | n=0 | 0,0283 → 0,0334 |
| 60 | raw | 0,5506 / +0,0004 | n=2.886 / 38,6% / 0,6071 / 0,0000 | n=0 | 0,0545 |
| 60 | temperature (T=1,05) | 0,5506 / +0,0004 | n=2.201 / 29,4% / 0,6220 / 0,0000 | n=0 | 0,0545 → 0,0600 |
| 60 | platt (a=0,20, b=−0,06) | 0,5506 / +0,0004 | n=0 / 0% / — | n=0 | 0,0545 → 0,0676 |
| 60 | isotonic (8 block) | 0,5504 / +0,0003 | n=942 / 12,6% / 0,6359 / 0,0000 | n=0 | 0,0545 → 0,0675 |

Đọc bảng: **ở H=5, không mẫu nào đạt conf ≥ 0,5** (thô hay đã hiệu chuẩn)
— selective prediction abstain 100%. Ở H=60, con số 0,6071 của vòng 1
tái lập chính xác (raw, τ=0,5), NHƯNG Δ = 0,0000 chính xác: accuracy trên
tập đã dự báo bằng đúng baseline lớp đa số trên cùng tập đó (mô hình chỉ
đoán down trong tập con). Hiệu chuẩn trên OOF làm ECE trên val TỆ ĐI ở
mọi H trên vàng (0,0545 → 0,0600–0,0675 ở H=60): ánh xạ hiệu chuẩn học
được từ OOF (các tuần trước) không khớp tuần validation — cùng bệnh
không-chuyển-được như vòng 1, nay đo được bằng ECE thay vì chỉ bằng
accuracy gating.

### 5.2. Validation — BTC 30 ngày (val 18–23/11/2026, n ≈ 7.000)

| H | Calibrator | τ=0: acc / Δ | τ=0,5: n / cov / acc / Δ | τ=0,6: n / acc / Δ | ECE thô → cal |
|---|---|---|---|---|---|
| 5 | raw | 0,3935 / +0,0043 | n=0 | n=0 | 0,0242 |
| 5 | temperature (T=1,27) | 0,3935 / +0,0043 | n=0 | n=0 | 0,0242 → 0,0133 |
| 5 | platt (a=0,09, b=−0,35) | 0,3937 / +0,0044 | n=0 | n=0 | 0,0242 → 0,0122 |
| 5 | isotonic (8 block) | 0,3918 / +0,0026 | n=0 | n=0 | 0,0242 → 0,0139 |
| 15 | raw | 0,4354 / −0,0039 | n=1.281 / 18,4% / 0,4699 / −0,0125 | n=0 | 0,0395 |
| 15 | temperature (T=1,12) | 0,4354 / −0,0039 | n=483 / 6,9% / 0,5155 / 0,0000 | n=0 | 0,0395 → 0,0279 |
| 15 | platt (a=0,39, b=−0,12) | 0,4354 / −0,0039 | n=0 | n=0 | 0,0395 → 0,0244 |
| 15 | isotonic | 0,4320 / −0,0073 | n=0 | n=0 | 0,0395 → 0,0317 |
| 60 | raw | 0,4921 / +0,0001 | n=3.504 / 50,3% / 0,5049 / +0,0026 | n=109 / 0,5413 / 0,0000 | 0,0161 |
| 60 | temperature (T=1,09) | 0,4921 / +0,0001 | n=2.797 / 40,2% / 0,5123 / +0,0064 | n=27 / 0,6667 / 0,0000 | 0,0161 → 0,0076 |
| 60 | platt (a=0,50, b=−0,05) | 0,4921 / +0,0001 | n=1.774 / 25,5% / 0,5361 / +0,0028 | n=0 | 0,0161 → 0,0096 |
| 60 | isotonic | 0,4914 / −0,0006 | n=1.852 / 26,6% / 0,5356 / +0,0049 | n=0 | 0,0161 → 0,0051 |

Đọc bảng: trên BTC, hiệu chuẩn OOF CÓ cải thiện ECE trên val (ngược với
vàng) — temperature/platt/isotonic đều giảm ECE ở mọi H. Nhưng Δ tốt nhất
toàn bảng chỉ +0,0064 (temperature H=60 τ=0,5; KTC 95% của Δ là
[−0,0014, +0,0147] — chứa 0). Mọi ô τ=0,6 có n ≤ 109 và Δ = 0,0000.
Không cấu hình nào gần 80% hay +3 điểm.

**Cấu hình chốt trên validation smoke-test** (quy tắc mục 3, riêng từng
symbol vì smoke-test không gộp): vàng — isotonic H=60 τ=0,5 (Δ = 0,0000,
acc 0,6359, n=942, cov 12,6%); BTC — temperature H=60 τ=0,5 (Δ = +0,0064,
acc 0,5123, n=2.797, cov 40,2%). Cả hai đều "chốt vì là ít tệ nhất",
không phải vì đạt tiêu chí.

### 5.3. Held-out smoke-test (đo MỘT LẦN cho cấu hình đã chốt)

**Vàng, held-out 20–27/11/2026, n = 7.688, cấu hình isotonic H=60
(fit lại trên toàn vùng train 37.414 mẫu, calibrator fit trên OOF của
vùng train, 22 block):**

| τ | n_dự_báo | Coverage | Accuracy | Baseline cùng tập | Δ | Wilson 95% acc | KTC 95% Δ |
|---|---|---|---|---|---|---|---|
| 0,0 | 7.688 | 100% | 0,4585 | 0,4632 | −0,0047 | [0,4474, 0,4697] | [−0,0091, −0,0008] |
| 0,5 | 5.893 | 76,7% | 0,4531 | 0,4529 | +0,0002 | [0,4404, 0,4658] | [0,0000, 0,0005] |
| 0,6 | 12 | 0,2% | 1,0000 | 1,0000 | 0,0000 | [0,7575, 1,0000] | [0,0000, 0,0000] |
| 0,7 / 0,8 | 12 | 0,2% | 1,0000 | 1,0000 | 0,0000 | [0,7575, 1,0000] | [0,0000, 0,0000] |
| 0,9 | 0 | 0% | — | — | — | — | — |

ECE held-out: thô 0,0717 → hiệu chuẩn 0,0479 (cải thiện, ngược với val).
Reliability sau hiệu chuẩn: bin 0,5–0,6 (n=5.881, mean conf 0,514, acc
0,452 — vẫn quá tự tin ~6 điểm); bin 0,8–0,9 (n=12, conf 0,866, acc 1,0)
— 12 mẫu này là các block isotonic trên cùng của OOF có giá trị 0,83–1,0
dựa trên vài mẫu OOF: quá khớp nhiễu ở vùng confidence cao, không đáng
tin. Ô τ ≥ 0,6 có n = 12 < 100 — vô nghĩa thống kê dù accuracy = 1,0.

**BTC, held-out 23–29/11/2026, n = 8.674, cấu hình temperature H=60,
T = 1,105 (fit lại trên toàn vùng train 34.818 mẫu):**

| τ | n_dự_báo | Coverage | Accuracy | Baseline cùng tập | Δ | Wilson 95% acc | KTC 95% Δ |
|---|---|---|---|---|---|---|---|
| 0,0 | 8.674 | 100% | 0,4971 | 0,4817 | +0,0154 | [0,4866, 0,5076] | [+0,0075, +0,0239] |
| 0,5 | 3.321 | 38,3% | 0,5333 | 0,5291 | +0,0042 | [0,5163, 0,5502] | [+0,0015, +0,0072] |
| 0,6+ | 0 | 0% | — | — | — | — | — |

ECE held-out: thô 0,0070 → hiệu chuẩn 0,0073 (không cải thiện, nhưng đã
rất thấp từ đầu). Reliability sau hiệu chuẩn: bin 0,4–0,5 (n=5.353, conf
0,478, acc 0,475); bin 0,5–0,6 (n=3.321, conf 0,519, acc 0,533) — hiệu
chuẩn CHUYỂN ĐƯỢC sang held-out trên BTC (ECE ~0,007 cả hai phía), chỉ
là tín hiệu quá yếu: Δ tốt nhất +0,42 điểm, KTC không chứa 0 nhưng xa
mức +3 điểm; accuracy 53% xa mức 80%.

**Kết luận smoke-test:** phương pháp chạy đúng (số vòng 1 tái lập chính
xác: 0,6071 @ 38,6% trên val vàng H=60; ECE/platt/temperature hoạt động).
Nhưng không cấu hình nào đạt tiêu chí, và hai điểm yếu cấu trúc đã lộ rõ:
(a) H=5 không có mẫu nào đủ tin cậy; (b) trên tập con tin cậy cao, mô hình
chỉ đoán một lớp nên Δ = 0.

## 6. Kết quả chính thức — 22 fold walk-forward (BTC + ETH 2 năm)

Chia fold theo `ai2_common.fold_sample_masks` (12 tuần train + 4 tuần val
+ 4 tuần held-out, bước 4 tuần; mẫu train có nhãn hoàn toàn trước ranh
giới val, mẫu val có nhãn hoàn toàn trước ranh giới held-out). Bộ giải
L-BFGS (đã kiểm chứng tương đương Adam, mục 1.5). Mỗi fold held-out
40.260 mẫu (H=60); tổng 885.720 mẫu/symbol.

### 6.1. Validation gộp — 22 fold × 2 symbol (chọn cấu hình)

Bảng gộp (trung bình trọng số theo n; KTC 95% của Δ gộp tính từ KTC từng
fold). Chỉ liệt kê τ=0,5 (τ=0,6+ xem JSON đầy đủ; mọi ô τ≥0,6 đều có
n gộp ≤ 2.259 và Δ ≤ 0 hoặc KTC chứa 0, trừ vài ô n < 100).

| Symbol | H | Calibrator | τ=0: acc | τ=0,5: n / cov / acc / base / Δ [KTC 95%] | ECE thô → cal (TB fold) |
|---|---|---|---|---|---|
| BTC | 5 | raw | 0,4047 | 911 / 0,1% / 0,4072 / 0,4665 / −0,0593 [−0,0958, −0,0227] | 0,0085 |
| BTC | 5 | temperature | 0,4047 | 820 / 0,1% / 0,4476 / 0,4841 / −0,0366 [−0,0746, +0,0014] | 0,0085 → 0,0099 |
| BTC | 5 | platt | 0,4046 | 977 / 0,1% / 0,4033 / 0,4391 / −0,0358 [−0,0736, +0,0019] | 0,0085 → 0,0074 |
| BTC | 5 | isotonic | 0,4043 | 4.644 / 0,5% / 0,4524 / 0,4397 / +0,0127 [−0,0034, +0,0288] | 0,0085 → 0,0086 |
| ETH | 5 | raw | 0,3979 | 508 / 0,1% / 0,4744 / 0,4783 / −0,0039 [−0,0685, +0,0606] | 0,0079 |
| ETH | 5 | temperature | 0,3979 | 392 / 0,0% / 0,5128 / 0,5179 / −0,0051 [−0,0779, +0,0678] | 0,0079 → 0,0091 |
| ETH | 5 | platt | 0,3969 | 1.290 / 0,1% / 0,4915 / 0,4465 / +0,0450 [+0,0079, +0,0820] | 0,0079 → 0,0076 |
| ETH | 5 | isotonic | 0,3965 | 4.595 / 0,5% / 0,4834 / 0,4437 / +0,0396 [+0,0202, +0,0590] | 0,0079 → 0,0073 |
| BTC | 15 | raw | 0,4555 | 25.046 / 2,8% / 0,5089 / 0,4804 / +0,0285 [+0,0215, +0,0355] | 0,0097 |
| BTC | 15 | temperature | 0,4555 | 26.568 / 3,0% / 0,5035 / 0,4803 / +0,0233 [+0,0165, +0,0300] | 0,0097 → 0,0107 |
| BTC | 15 | platt | 0,4557 | 6.789 / 0,8% / 0,5238 / 0,4890 / +0,0348 [+0,0194, +0,0501] | 0,0097 → 0,0088 |
| BTC | 15 | isotonic | 0,4554 | 22.100 / 2,5% / 0,5145 / 0,4746 / +0,0399 [+0,0316, +0,0481] | 0,0097 → 0,0087 |
| ETH | 15 | raw | 0,4539 | 28.068 / 3,2% / 0,5122 / 0,4733 / +0,0389 [+0,0324, +0,0454] | 0,0073 |
| ETH | 15 | temperature | 0,4539 | 28.081 / 3,2% / 0,5046 / 0,4714 / +0,0332 [+0,0266, +0,0398] | 0,0073 → 0,0090 |
| ETH | 15 | platt | 0,4535 | 10.986 / 1,2% / 0,5167 / 0,4745 / +0,0421 [+0,0307, +0,0536] | 0,0073 → 0,0075 |
| ETH | 15 | isotonic | 0,4527 | 21.604 / 2,4% / 0,4987 / 0,4693 / +0,0294 [+0,0220, +0,0368] | 0,0073 → 0,0077 |
| BTC | 60 | raw | 0,4843 | 236.570 / 26,7% / 0,5035 / 0,4821 / +0,0213 [+0,0187, +0,0240] | 0,0115 |
| BTC | 60 | temperature | 0,4843 | 228.925 / 25,8% / 0,5035 / 0,4832 / +0,0203 [+0,0176, +0,0229] | 0,0115 → 0,0111 |
| BTC | 60 | platt | 0,4831 | 51.335 / 5,8% / 0,5130 / 0,4878 / +0,0252 [+0,0190, +0,0314] | 0,0115 → 0,0089 |
| BTC | 60 | isotonic | 0,4832 | 104.432 / 11,8% / 0,5085 / 0,4851 / +0,0234 [+0,0196, +0,0272] | 0,0115 → 0,0087 |
| ETH | 60 | raw | 0,4855 | 240.060 / 27,1% / 0,5060 / 0,4773 / +0,0287 [+0,0263, +0,0311] | 0,0101 |
| ETH | 60 | temperature | 0,4855 | 226.615 / 25,6% / 0,5062 / 0,4776 / +0,0286 [+0,0261, +0,0310] | 0,0101 → 0,0107 |
| ETH | 60 | platt | 0,4857 | 88.726 / 10,0% / 0,5124 / 0,4699 / +0,0425 [+0,0378, +0,0472] | 0,0101 → 0,0107 |
| ETH | 60 | isotonic | 0,4856 | 133.536 / 15,1% / 0,5074 / 0,4716 / +0,0358 [+0,0322, +0,0395] | 0,0101 → 0,0108 |

Đọc bảng: (a) H=5 chết hẳn ở τ=0,5 (coverage ≤ 0,5% gộp 22 fold; mọi Δ
đều trong nhiễu hoặc âm, trừ 2 ô ETH có Δ > 0 nhưng acc < 0,50);
(b) H=15/H=60 ở τ=0,5 có Δ gộp dương có ý nghĩa (+0,02 đến +0,04, KTC
không chứa 0) NHƯNG accuracy chỉ 0,50–0,52 — Δ dương đến từ việc baseline
cùng tập thấp hơn, không phải từ accuracy cao; (c) ở τ=0,6 trở lên, Δ gộp
đảo chiều âm ở hầu hết cấu hình (ví dụ BTC H=60 raw τ=0,6: acc 0,5666
nhưng baseline 0,6229, Δ = −0,0563) — độ tin cậy càng cao càng tệ hơn
đoán lớp đa số; (d) ECE trung bình ~0,008–0,012 ở mọi H/calibrator —
mô hình vốn đã gần hiệu chuẩn, hiệu chuẩn OOF chỉ thay đổi ECE ±0,003.

### 6.2. Cấu hình chốt

**Platt, H=60, τ=0,5** — theo đúng quy tắc mục 3 (Δ lớn nhất trong các ô
coverage ≥ 5%, n ≥ 100). Ô thắng là **ETH fold 19 trên validation:
n=8.094, coverage 20,1%, accuracy 0,5668, baseline 0,4687, Δ=+0,0981,
Wilson [0,5560, 0,5776], KTC Δ [+0,0818, +0,1144]** (Platt a=0,338,
b=−0,026, fit trên OOF của train fold 19).

**Cảnh báo winner's curse (ghi rõ, không giấu):** ô thắng là giá trị lớn
nhất trong 528 kết quả × 5 ngưỡng = 2.640 ô — một thống kê cực trị, không
phải ước lượng điển hình. Δ gộp của cùng cấu hình trên validation chỉ là
+0,0252 (BTC, cov 5,8%) và +0,0425 (ETH, cov 10,0%). Số held-out ở mục
6.3–6.4 mới là ước lượng đáng tin, không phải ô thắng này.

### 6.3. Held-out từng fold (đo một lần, cấu hình Platt H=60 τ=0,5)

Fit lại mỗi fold trên train+val (16 tuần), calibrator Platt fit trên OOF
của train+val. n_eval = 40.260 mẫu/fold/symbol.

| Symbol | Fold | Held-out | Chế độ | n_pred | Cov | Acc | Base | Δ | Wilson 95% acc |
|---|---|---|---|---|---|---|---|---|---|
| BTC | 0 | 2025-03-22→04-19 | đi ngang/cao | 547 | 1,4% | 0,4369 | 0,5503 | −0,1133 | [0,3959, 0,4788] |
| BTC | 1 | 2025-04-19→05-17 | tăng/thấp | 0 | 0% | — | — | — | — |
| BTC | 2 | 2025-05-17→06-14 | đi ngang/cao | 0 | 0% | — | — | — | — |
| BTC | 3 | 2025-06-14→07-12 | tăng/thấp | 0 | 0% | — | — | — | — |
| BTC | 4 | 2025-07-12→08-09 | đi ngang/thấp | 892 | 2,2% | 0,5359 | 0,5426 | −0,0067 | [0,5031, 0,5684] |
| BTC | 5 | 2025-08-09→09-06 | đi ngang/thấp | 605 | 1,5% | 0,4678 | 0,4678 | 0,0000 | [0,4283, 0,5076] |
| BTC | 6 | 2025-09-06→10-04 | tăng/thấp | 38 | 0,1% | 0,6053 | 0,6053 | 0,0000 | [0,4472, 0,7440] |
| BTC | 7 | 2025-10-04→11-01 | đi ngang/cao | 41 | 0,1% | 0,6098 | 0,6098 | 0,0000 | [0,4573, 0,7434] |
| BTC | 8 | 2025-11-01→11-29 | giảm/cao | 0 | 0% | — | — | — | — |
| BTC | 9 | 2025-11-29→12-27 | đi ngang/cao | 0 | 0% | — | — | — | — |
| BTC | 10 | 2025-12-27→2026-01-24 | đi ngang/thấp | 0 | 0% | — | — | — | — |
| BTC | 11 | 2026-01-24→02-21 | giảm/cao | 9.414 | 23,4% | 0,5055 | 0,4885 | +0,0170 | [0,4954, 0,5156] |
| BTC | 12 | 2026-02-21→03-21 | đi ngang/cao | 9.847 | 24,5% | 0,5258 | 0,4939 | +0,0320 | [0,5160, 0,5357] |
| BTC | 13 | 2026-03-21→04-18 | đi ngang/cao | 5.402 | 13,4% | 0,5307 | 0,4696 | +0,0611 | [0,5174, 0,5440] |
| BTC | 14 | 2026-04-18→05-16 | đi ngang/thấp | 4.757 | 11,8% | 0,5255 | 0,4848 | +0,0408 | [0,5113, 0,5397] |
| BTC | 15 | 2026-05-16→06-13 | giảm/cao | 5.035 | 12,5% | 0,5158 | 0,4739 | +0,0419 | [0,5020, 0,5296] |
| BTC | 16 | 2026-06-13→07-11 | đi ngang/cao | 6.835 | 17,0% | 0,5048 | 0,4726 | +0,0322 | [0,4929, 0,5166] |
| BTC | 17 | 2026-07-11→08-08 | đi ngang/thấp | 9.088 | 22,6% | 0,4886 | 0,4761 | +0,0124 | [0,4783, 0,4988] |
| BTC | 18 | 2026-08-08→09-05 | tăng/thấp | 8.034 | 20,0% | 0,5227 | 0,4858 | +0,0368 | [0,5117, 0,5336] |
| BTC | 19 | 2026-09-05→10-03 | đi ngang/thấp | 421 | 1,0% | 0,5439 | 0,5487 | −0,0048 | [0,4962, 0,5909] |
| BTC | 20 | 2026-10-03→10-31 | giảm/thấp | 12.721 | 31,6% | 0,5001 | 0,4949 | +0,0052 | [0,4914, 0,5088] |
| BTC | 21 | 2026-10-31→11-28 | giảm/cao | 4.757 | 11,8% | 0,4984 | 0,4892 | +0,0092 | [0,4842, 0,5126] |
| ETH | 0 | 2025-03-22→04-19 | đi ngang/cao | 0 | 0% | — | — | — | — |
| ETH | 1 | 2025-04-19→05-17 | tăng/cao | 0 | 0% | — | — | — | — |
| ETH | 2 | 2025-05-17→06-14 | đi ngang/cao | 0 | 0% | — | — | — | — |
| ETH | 3 | 2025-06-14→07-12 | đi ngang/thấp | 2.521 | 6,3% | 0,4879 | 0,4879 | 0,0000 | [0,4684, 0,5074] |
| ETH | 4 | 2025-07-12→08-09 | tăng/cao | 917 | 2,3% | 0,5474 | 0,5463 | +0,0011 | [0,5151, 0,5794] |
| ETH | 5 | 2025-08-09→09-06 | đi ngang/cao | 767 | 1,9% | 0,4146 | 0,4876 | −0,0730 | [0,3802, 0,4498] |
| ETH | 6 | 2025-09-06→10-04 | đi ngang/thấp | 11 | 0,0% | 0,6364 | 0,6364 | 0,0000 | [0,3538, 0,8483] |
| ETH | 7 | 2025-10-04→11-01 | đi ngang/cao | 26 | 0,1% | 0,5769 | 0,5769 | 0,0000 | [0,3895, 0,7446] |
| ETH | 8 | 2025-11-01→11-29 | giảm/cao | 0 | 0% | — | — | — | — |
| ETH | 9 | 2025-11-29→12-27 | đi ngang/cao | 0 | 0% | — | — | — | — |
| ETH | 10 | 2025-12-27→2026-01-24 | đi ngang/thấp | 0 | 0% | — | — | — | — |
| ETH | 11 | 2026-01-24→02-21 | giảm/cao | 4 | 0,0% | 1,0000 | 1,0000 | 0,0000 | [0,5101, 1,0000] |
| ETH | 12 | 2026-02-21→03-21 | đi ngang/cao | 15.738 | 39,1% | 0,5097 | 0,4683 | +0,0414 | [0,5019, 0,5175] |
| ETH | 13 | 2026-03-21→04-18 | đi ngang/thấp | 8.243 | 20,5% | 0,5255 | 0,4720 | +0,0535 | [0,5147, 0,5363] |
| ETH | 14 | 2026-04-18→05-16 | đi ngang/thấp | 12.090 | 30,0% | 0,4998 | 0,4679 | +0,0319 | [0,4909, 0,5087] |
| ETH | 15 | 2026-05-16→06-13 | giảm/thấp | 5.836 | 14,5% | 0,5159 | 0,4779 | +0,0380 | [0,5031, 0,5287] |
| ETH | 16 | 2026-06-13→07-11 | đi ngang/thấp | 13.592 | 33,8% | 0,4938 | 0,4781 | +0,0157 | [0,4854, 0,5022] |
| ETH | 17 | 2026-07-11→08-08 | đi ngang/thấp | 6.584 | 16,4% | 0,5427 | 0,4994 | +0,0433 | [0,5306, 0,5547] |
| ETH | 18 | 2026-08-08→09-05 | tăng/thấp | 15.448 | 38,4% | 0,5401 | 0,4820 | +0,0581 | [0,5322, 0,5479] |
| ETH | 19 | 2026-09-05→10-03 | đi ngang/thấp | 17.031 | 42,3% | 0,5055 | 0,4716 | +0,0340 | [0,4980, 0,5131] |
| ETH | 20 | 2026-10-03→10-31 | giảm/thấp | 15.424 | 38,3% | 0,4960 | 0,4804 | +0,0157 | [0,4882, 0,5039] |
| ETH | 21 | 2026-10-31→11-28 | giảm/cao | 5.875 | 14,6% | 0,5297 | 0,4688 | +0,0609 | [0,5169, 0,5424] |

Đọc bảng: (a) **fold tốt nhất (n ≥ 100) chỉ đạt accuracy 0,5474**
(ETH fold 4, n=917) — cách xa 80% tới ~25 điểm; (b) **12/44 fold-symbol
có coverage = 0%** (BTC fold 1, 2, 3, 8, 9, 10; ETH fold 0, 1, 2, 8, 9,
10) — chỉ báo im lặng hoàn toàn trong nhiều cửa sổ 4 tuần, tập trung ở
các fold đầu (2025); coverage chỉ ổn định từ fold 11–12 trở đi (2026);
(c) Δ từng fold (n ≥ 100) dao động −0,1133 đến +0,0611, trung bình
+0,0179, trung vị +0,0319, 78% số fold dương — có tín hiệu nhỏ thật,
nhưng quá yếu; (d) fold thắng trên validation (ETH fold 19, Δ=+0,0981)
chỉ còn Δ=+0,0340 trên held-out của chính nó — winner's curse đúng như
dự báo.

### 6.4. Tổng hợp held-out (gộp 88 tuần/symbol, cấu hình chốt)

| Tập | τ | n_pred | Coverage | Accuracy | Baseline cùng tập | Δ | KTC 95% Δ | Wilson 95% acc |
|---|---|---|---|---|---|---|---|---|
| BTC (22 fold) | 0,0 | 885.720 | 100% | 0,4861 | 0,4794 | +0,0067 | — | — |
| BTC | 0,5 | 78.434 | 8,9% | 0,5100 | 0,4860 | +0,0240 | [+0,0192, +0,0287] | [0,5065, 0,5135] |
| BTC | 0,6 | 153 | 0,0% | 0,5425 | 0,7582 | −0,2157 | [−0,3208, −0,1106] | — |
| BTC | 0,7 | 19 | 0,0% | 0,7895 | 1,0000 | −0,2105 | [−0,3988, −0,0222] | — |
| ETH (22 fold) | 0,0 | 885.720 | 100% | 0,4885 | 0,4756 | +0,0129 | — | — |
| ETH | 0,5 | 120.107 | 13,6% | 0,5119 | 0,4768 | +0,0351 | [+0,0313, +0,0390] | [0,5091, 0,5147] |
| ETH | 0,6 | 22 | 0,0% | 0,9545 | 1,0000 | −0,0455 | — | — |
| ETH | 0,7 | 2 | 0,0% | 1,0000 | 1,0000 | 0,0000 | — | — |
| **Gộp 2 symbol** | 0,0 | 1.771.440 | 100% | 0,4873 | 0,4775 | +0,0098 | — | — |
| **Gộp 2 symbol** | **0,5** | **198.541** | **11,2%** | **0,5111** | **0,4804** | **+0,0307** | — | [0,5089, 0,5133] |
| **Gộp 2 symbol** | 0,6 | 175 | 0,0% | 0,5943 | 0,7886 | −0,1943 | — | — |

Đối chiếu tiêu chí đạt (R7 Phụ lục 2): accuracy 0,5111 < 0,80 ✗ (cận
dưới Wilson 0,5089, cũng < 0,70 ✗); coverage 11,2% ≥ 5% ✓; Δ = +0,0307
(≥ +0,03, KTC 95% từng symbol đều không chứa 0) — riêng BTC Δ=+0,0240
< +0,03; held-out 88 tuần/symbol không trùng lặp ✓; n = 198.541 ≥ 100 ✓;
hiệu chuẩn chuyển được (mục 6.5) ✓. **Kết luận: KHÔNG ĐẠT** — tiêu chí
accuracy 80% là điểm chặn, thiếu ~29 điểm; Δ tuy có ý nghĩa thống kê
nhưng chỉ bằng 1/3 khoảng cách cần thiết nếu tính từ baseline (~48%) lên
80% (~32 điểm).

### 6.5. Hiệu chuẩn có chuyển được sang held-out không (ECE + reliability val vs held-out)

Trái với vòng 1 (1 tuần val → đảo ngược), trên 22 fold hiệu chuẩn
CHUYỂN ĐƯỢC — nhưng chỉ vì mô hình vốn đã gần hiệu chuẩn và confidence
không bao giờ cao:

| Tập | Symbol | ECE thô (TB fold) | ECE sau Platt (TB fold) |
|---|---|---|---|
| Val | BTC | 0,0115 | 0,0089 |
| Val | ETH | 0,0101 | 0,0107 |
| Held-out | BTC | 0,0097 | 0,0097 |
| Held-out | ETH | 0,0087 | 0,0102 |

Reliability gộp sau hiệu chuẩn (Platt H=60, toàn bộ mẫu):

| Tập | Symbol | Bin 0,4–0,5: n / conf TB / acc | Bin 0,5–0,6: n / conf TB / acc | Bin 0,6–0,7: n / conf / acc |
|---|---|---|---|---|
| Val | BTC | 834.385 / 0,480 / 0,481 | 51.170 / 0,511 / 0,513 | 165 / 0,630 / 0,527 |
| Val | ETH | 796.994 / 0,479 / 0,483 | 88.726 / 0,511 / 0,512 | — |
| Held-out | BTC | 807.286 / 0,480 / 0,484 | 78.281 / 0,509 / 0,510 | 134 / 0,633 / 0,507 |
| Held-out | ETH | 765.613 / 0,479 / 0,485 | 120.085 / 0,512 / 0,512 | 20 / 0,639 / 0,950* |

\* n=20, vô nghĩa. Điểm mấu chốt: bin 0,5–0,6 có conf ≈ acc sai khác
≤ 0,004 ở cả val lẫn held-out, cả hai symbol — hiệu chuẩn chuyển được
hoàn toàn. Nhưng bin này cũng cho thấy giới hạn: **độ tin cậy đã hiệu
chuẩn tối đa có ý nghĩa thống kê chỉ ~0,51** — mô hình không bao giờ
"dám" chắc hơn thế trên số mẫu lớn. Muốn accuracy 80% thì cần một mô hình
mà bin 0,8–0,9 chứa hàng nghìn mẫu với acc ~0,8; mô hình này không có
bin đó (tổng n ở conf ≥ 0,6 trên toàn bộ 1,77 triệu mẫu held-out chỉ là
175 mẫu).

### 6.6. Phân tích theo chế độ thị trường (held-out, cấu hình chốt, τ=0,5)

| Symbol | Chế độ held-out | Folds | n_pred | Cov | Acc | Base | Δ [KTC 95%] |
|---|---|---|---|---|---|---|---|
| BTC | giảm | 5 | 31.927 | 15,9% | 0,5039 | 0,4889 | +0,0151 [+0,0075, +0,0226] |
| BTC | tăng | 4 | 8.072 | 5,0% | 0,5230 | 0,4864 | +0,0367 [+0,0213, +0,0519] |
| BTC | đi ngang | 13 | 38.435 | 7,3% | 0,5123 | 0,4836 | +0,0287 [+0,0220, +0,0353] |
| ETH | giảm | 5 | 27.139 | 13,5% | 0,5076 | 0,4774 | +0,0302 [+0,0226, +0,0380] |
| ETH | tăng | 3 | 16.365 | 13,5% | 0,5405 | 0,4856 | +0,0549 [+0,0445, +0,0653] |
| ETH | đi ngang | 14 | 76.603 | 13,6% | 0,5073 | 0,4747 | +0,0326 [+0,0278, +0,0375] |

Δ dương ở mọi chế độ (tốt nhất ETH-tăng +0,0549, tệ nhất BTC-giảm
+0,0151) — tín hiệu nhỏ này không phụ thuộc chế độ, nhưng ở chế độ nào
accuracy cũng chỉ ~0,50–0,54.

## 7. Đề xuất hợp đồng output cho app NẾU thắng (chỉ đề xuất, chưa implement)

Ba phát hiện cốt lõi (đo được, không phải ý kiến):

1. **Lọc theo độ tin cậy không tạo ra accuracy cao.** Trên smoke-test,
   accuracy trên tập đã dự báo BẰNG baseline lớp đa số trên cùng tập đó
   (Δ = 0,0000 chính xác) ở gần như mọi ô — vì trong tập con đó mô hình
   hầu như chỉ đoán một lớp (down). Trên 22 fold chính thức, Δ gộp ở
   τ=0,5 là +0,0240 (BTC) / +0,0351 (ETH) — dương có ý nghĩa thống kê
   nhưng accuracy chỉ 0,5100 / 0,5119; và ở τ=0,6, Δ gộp đảo chiều âm
   mạnh (−0,2157 BTC / −0,0455 ETH). Độ tin cậy càng cao càng tệ hơn
   baseline.
2. **Ở H=5 (chân trời sản phẩm), không có mẫu nào đủ tin cậy để dự báo.**
   Confidence thô tối đa < 0,5 trên cả BTC lẫn vàng, cả trước lẫn sau
   hiệu chuẩn — với mọi τ ≥ 0,5, coverage = 0%. Dự báo có chọn lọc ở H=5
   đồng nghĩa với không dự báo gì cả.
3. **Hiệu chuẩn làm đúng cách (fit trên OOF) KHÔNG cho ra độ tin cậy
   0,8–0,9.** Sau hiệu chuẩn, confidence tối đa trên validation chỉ
   ~0,51–0,54 (isotonic H=60 vàng: tối đa 0,51; temperature H=60 BTC:
   tối đa ~0,61 trên vài chục mẫu). Không tồn tại ngưỡng τ nào mà mô hình
   "dám" dự báo với độ tin cậy đã hiệu chuẩn ≥ 0,7 trên số mẫu có ý nghĩa.
   Các bin hiệu chuẩn cao ngất (isotonic cho giá trị 1,0) đều dựa trên
   vài mẫu OOF — quá khớp nhiễu, không chuyển được (xem mục 5.3).

**Đề xuất: KHÔNG tích hợp dự báo có chọn lọc vào app.** Giữ nguyên hợp
đồng output hiện tại (`pUp/pSideways/pDown` + nhãn argmax + "Không phải
khuyến nghị đầu tư"). Hợp đồng mở rộng ABSTAIN (mục 7) chỉ là đề xuất
sẵn sàng cho tương lai, không implement trong vòng này.

Vòng này KHÔNG thắng nên phần hợp đồng chi tiết dưới đây chỉ ghi lại đề xuất sẵn sàng, không
implement, không đổi code TypeScript, không đổi `weights-v1.json`:

- Mở rộng **additive-only** trên output `ai-trend` hiện tại (không bỏ
  field cũ, không đổi ngữ nghĩa field cũ):
  - `prediction: "up" | "sideways" | "down" | "ABSTAIN"` — ABSTAIN khi
    confidence đã hiệu chuẩn < τ (τ chốt trên validation, lưu trong file
    trọng số cùng tham số calibrator).
  - `confidenceCalibrated: number` — độ tin cậy sau hiệu chuẩn
    (temperature / Platt / isotonic — phương pháp thắng lưu trong file
    trọng số; kèm `calibrationMethod` và `calibrationFitDate`).
  - `confidenceRaw: number` — giữ lại để đối chiếu và giám sát drift.
  - `coverageLabel: string` — nhãn độ bao phủ đo được trên held-out,
    ví dụ `"dự báo ~38% số nến (τ=0,5, H=60)"`, để UI không bao giờ
    trình bày accuracy trên tập con như accuracy toàn tập.
  - `abstainReason: "low-confidence"` — lý do duy nhất ở vòng này.
- **ABSTAIN không bao giờ tạo ExecutionIntent** (quy tắc kiến trúc v2.0):
  pipeline alert/order bỏ qua mẫu ABSTAIN như bỏ qua mẫu thiếu dữ liệu;
  không có cờ bypass nào cho phép ABSTAIN tạo lệnh.
- **Nhãn bắt buộc giữ nguyên**: mọi đầu ra vẫn gắn "Không phải khuyến
  nghị đầu tư"; UI hiển thị accuracy ĐÃ ĐO trên tập đã dự báo kèm n và
  coverage, không hiển thị accuracy toàn tập cho tập con.
- **Giám sát sau tích hợp (nếu sau này có vòng thắng)**: tự ngắt hiển thị
  dự báo khi accuracy lăn 2 tuần < 70% (ngưỡng theo R7, cần phê duyệt);
  hiệu chuẩn lại định kỳ trên OOF mới, không bao giờ fit calibrator trên
  held-out đang giám sát.
- **Lưu ý isotonic**: nếu phương pháp thắng là isotonic, bắt buộc thêm
  kích thước block tối thiểu (ví dụ ≥ 200 mẫu OOF/block) hoặc làm mịn —
  vòng này cho thấy các block trên cùng (giá trị 0,83–1,0) dựa trên vài
  mẫu và không chuyển được.

## 8. Việc còn lại / rủi ro

1. **Vàng đầy đủ 6,6 năm — ĐÃ XONG (mục 9).** Bộ fold `gold_folds_full`
   (82 fold, neo 2020-04-06 06:40 UTC, ranh giới theo timestamp thật) đã
   chạy xong explore + final. Kết luận B1 nay bao quát cả ba symbol:
   **KHÔNG ĐẠT** — vàng còn tệ hơn BTC/ETH (Δ gộp âm có ý nghĩa, xem mục 9.4).
2. Mọi mô hình trong vòng này đều là logreg tuyến tính 10 đặc trưng trên
   M1 — kết luận "không đạt" chỉ áp dụng cho họ mô hình này, không phải
   cho mọi mô hình có thể (H1/H4, dự báo biến động là hướng B2/B3).
3. KTC 95% trong báo cáo giả định các mẫu độc lập — trên thực tế các mẫu
   M1 kề nhau tương quan mạnh, nên KTC thực còn rộng hơn; các Δ "có ý
   nghĩa" ở mức +0,4 điểm càng không đáng kể.
4. Không sửa `apps/desktop/`, `weights-v1.json`, `weights-v2.json`, hay
   bất kỳ file TypeScript nào trong vòng này — đúng phạm vi.

## 9. Vàng đầy đủ 6,6 năm — 82 fold walk-forward (final)

Chạy ngày 2026-11-30 (explore ~37 phút, final ~16 phút, nền, JSON flush
sau mỗi fold). Cấu hình chốt **raw, H=60, τ=0,5**. Kết quả: **KHÔNG ĐẠT**
— và là kết quả tệ nhất của B1: vàng là symbol duy nhất có Δ gộp âm có
ý nghĩa thống kê trên held-out.

### 9.1. Dữ liệu và phương pháp

- File `fixtures/xauusd_m1_multiyear.csv`: **2.530.315 nến, 2020-04-06
  06:40 → 2026-11-30 UTC**, đã kiểm chứng (tăng dần, khớp 100% file 45
  ngày, 8.659 lỗ hổng thật; Twelve Data không có dữ liệu trước 2020-04-06).
- Bộ fold `gold_folds_full` trong manifest: **82 fold** rolling (12 tuần
  train + 4 tuần val + 4 tuần held-out, bước 4 tuần), neo 2020-04-06
  06:40 UTC, ranh giới theo **TIMESTAMP thật** (không dùng chỉ số lưới vì
  file có lỗ hổng); held-out không trùng lặp, **tổng 328 tuần**; fold cuối
  kết thúc 2026-11-09 06:40 UTC (nến cuối file 09→30/11 nằm ngoài fold
  cuối, không dùng). Held-out bộ cơ bản H=5: 2.080.460 mẫu; held-out H=60:
  1.982.706 mẫu (n_eval mỗi fold 10.218–28.284 do lỗ hổng).
- Chế độ held-out (trung vị ATR% riêng bộ full = 0,0272): 59 đi ngang /
  8 tăng / 7 tăng mạnh / 8 giảm; biến động cao/thấp 41/41.
- Phương pháp giống hệt BTC/ETH (mục 1–3): logreg đa lớp 10 đặc trưng,
  OOF 4 fold, 4 calibrator, taus 0,5–0,9 (+ 0,0 làm đối chiếu), L-BFGS,
  seed 42, mask `gold_validity_mask` + `gold_fold_sample_masks` theo
  timestamp thật. Explore: 984 kết quả (82 fold × 3 H × 4 calibrator).
- **GIỚI HẠN DỮ LIỆU — ĐỌC KỸ:** đợt giảm mạnh tháng 03/2020 **KHÔNG có
  trong dữ liệu** (file bắt đầu 06/04, sau cú rơi ~1.700 → ~1.450 USD).
  Mọi kết luận "vàng trong COVID" ở mục này chỉ bao quát giai đoạn phục
  hồi + lập đỉnh sau đó, **không bao quát cú sốc thanh khoản tháng 3**.
- Bộ này là bộ chính cho vàng; **KHÔNG cộng dồn** với bộ 2 năm (22 fold)
  hay bộ 4,6 năm (56 fold) vì held-out trùng nhau một phần.

### 9.2. Validation gộp — 82 fold (chọn cấu hình)

Bảng gộp (trung bình trọng số theo n; KTC 95% của Δ gộp tính từ KTC từng
fold, cùng cách gộp phương sai theo n như mục 6). Chỉ liệt kê τ=0,5
(τ=0,6+ xem JSON đầy đủ). Coverage = n_pred / n_eval gộp (H=5:
2.078.005; H=15: 2.059.034; H=60: 1.979.316 mẫu).

| H | Calibrator | τ=0: acc | τ=0,5: n / cov / acc / base / Δ [KTC 95%] | ECE thô → cal (TB fold) |
|---|---|---|---|---|
| 5 | raw | 0,3847 | 1.094 / 0,1% / 0,4872 / 0,5174 / −0,0302 [−0,0468, −0,0136] | 0,0089 |
| 5 | temperature | 0,3847 | 314 / 0,0% / 0,4841 / 0,5860 / −0,1019 [−0,1492, −0,0546] | 0,0089 → 0,0081 |
| 5 | platt | 0,3840 | 251 / 0,0% / 0,5259 / 0,5418 / −0,0159 [−0,0316, −0,0003] | 0,0089 → 0,0077 |
| 5 | isotonic | 0,3836 | 2.111 / 0,1% / 0,4704 / 0,4964 / −0,0260 [−0,0436, −0,0085] | 0,0089 → 0,0079 |
| 15 | raw | 0,4377 | 26.395 / 1,3% / 0,4681 / 0,4838 / −0,0158 [−0,0203, −0,0112] | 0,0101 |
| 15 | temperature | 0,4377 | 19.921 / 1,0% / 0,4825 / 0,4860 / −0,0035 [−0,0081, +0,0011] | 0,0101 → 0,0092 |
| 15 | platt | 0,4372 | 3.008 / 0,1% / 0,5007 / 0,5116 / −0,0110 [−0,0220, +0,0000] | 0,0101 → 0,0086 |
| 15 | isotonic | 0,4368 | 4.228 / 0,2% / 0,4790 / 0,4986 / −0,0196 [−0,0314, −0,0079] | 0,0101 → 0,0077 |
| 60 | raw | 0,4759 | 481.954 / 24,4% / 0,4928 / 0,4988 / −0,0060 [−0,0073, −0,0047] | 0,0181 |
| 60 | temperature | 0,4759 | 410.790 / 20,8% / 0,4920 / 0,4980 / −0,0060 [−0,0074, −0,0046] | 0,0181 → 0,0183 |
| 60 | platt | 0,4727 | 215.745 / 10,9% / 0,4914 / 0,4974 / −0,0061 [−0,0077, −0,0045] | 0,0181 → 0,0154 |
| 60 | isotonic | 0,4720 | 231.166 / 11,7% / 0,4908 / 0,4954 / −0,0046 [−0,0063, −0,0029] | 0,0181 → 0,0157 |

Đọc bảng: (a) **MỌI ô τ=0,5 đều Δ âm** — vàng 6,6 năm còn tệ hơn
BTC/ETH trên validation (BTC/ETH có Δ gộp dương +0,02 đến +0,04 ở
H=15/60); (b) H=5 chết hẳn ở τ=0,5 (coverage ≤ 0,1% gộp 82 fold);
(c) ở τ=0,6 trở lên còn tệ hơn: H=60 raw τ=0,6 n gộp 1.308, acc 0,5451,
base 0,6292, Δ = −0,0841; τ=0,7 n=41, Δ = −0,1707; τ≥0,8 n=0. Ô duy
nhất Δ dương ở τ≥0,6 là Platt H=60 τ=0,6 (+0,0221) nhưng n=271 < 100 —
vô nghĩa; (d) ECE trung bình ~0,009–0,018; hiệu chuẩn OOF cải thiện ECE
nhẹ ở H=60 (platt 0,0181 → 0,0154) nhưng không đổi được Δ âm.

**Cấu hình chốt: raw, H=60, τ=0,5** — theo đúng quy tắc mục 3 (Δ lớn
nhất trong các ô coverage ≥ 5%, n ≥ 100). Ô thắng là **fold 8 trên
validation: n=2.250, coverage 9,0%, accuracy 0,5058, baseline 0,4720,
Δ=+0,0338, Wilson [0,4851, 0,5264], KTC Δ [+0,0087, +0,0589]** (raw =
không hiệu chuẩn — calibrator thắng là "không làm gì").

**Cảnh báo winner's curse (ghi rõ, không giấu):** ô thắng là giá trị lớn
nhất trong 984 kết quả × 5 ngưỡng = 4.920 ô — một thống kê cực trị, không
phải ước lượng điển hình. Δ gộp của cùng cấu hình trên validation chỉ là
−0,0060. Δ từng fold trên validation (n ≥ 100): 80 fold, 38 dương, min
−0,1575, max +0,0338, trung bình −0,0077, trung vị 0,0000; fold có
accuracy cao nhất trên validation là fold 80 (0,5556, n=423). Số held-out
ở mục 9.3–9.4 mới là ước lượng đáng tin, không phải ô thắng này.

### 9.3. Held-out từng fold (đo một lần, cấu hình raw H=60 τ=0,5)

Fit lại mỗi fold trên train+val (16 tuần); raw nên không có calibrator.
n_eval H=60 mỗi fold 10.218–28.284 mẫu (lỗ hổng).

| Fold | Held-out | Chế độ | n_eval | n_pred | Cov | Acc | Base | Δ | Wilson 95% acc |
|---|---|---|---|---|---|---|---|---|---|
| 0 | 2020-07-27→2020-08-24 | đi ngang/cao | 24,810 | 10,529 | 42,4% | 0,5161 | 0,5167 | -0,0006 | [0,5065, 0,5256] |
| 1 | 2020-08-24→2020-09-21 | đi ngang/cao | 24,692 | 9,902 | 40,1% | 0,4920 | 0,4952 | -0,0031 | [0,4822, 0,5019] |
| 2 | 2020-09-21→2020-10-19 | đi ngang/cao | 25,036 | 8,376 | 33,5% | 0,4908 | 0,4848 | 0,0060 | [0,4801, 0,5015] |
| 3 | 2020-10-19→2020-11-16 | đi ngang/cao | 24,382 | 6,101 | 25,0% | 0,5073 | 0,5112 | -0,0039 | [0,4947, 0,5198] |
| 4 | 2020-11-16→2020-12-14 | đi ngang/cao | 24,192 | 5,600 | 23,2% | 0,5007 | 0,4988 | 0,0020 | [0,4876, 0,5138] |
| 5 | 2020-12-14→2021-01-11 | đi ngang/cao | 21,985 | 2,493 | 11,3% | 0,5022 | 0,4994 | 0,0028 | [0,4826, 0,5218] |
| 6 | 2021-01-11→2021-02-08 | đi ngang/cao | 24,626 | 2,485 | 10,1% | 0,5042 | 0,5042 | 0,0000 | [0,4846, 0,5239] |
| 7 | 2021-02-08→2021-03-08 | giảm/cao | 25,006 | 2,694 | 10,8% | 0,5412 | 0,5271 | 0,0141 | [0,5223, 0,5599] |
| 8 | 2021-03-08→2021-04-05 | đi ngang/cao | 23,878 | 3,470 | 14,5% | 0,4971 | 0,4850 | 0,0121 | [0,4805, 0,5137] |
| 9 | 2021-04-05→2021-05-03 | tăng/thấp | 24,365 | 3,241 | 13,3% | 0,4718 | 0,4826 | -0,0108 | [0,4546, 0,4890] |
| 10 | 2021-05-03→2021-05-31 | tăng mạnh/thấp | 24,222 | 4,448 | 18,4% | 0,4804 | 0,5058 | -0,0254 | [0,4658, 0,4951] |
| 11 | 2021-05-31→2021-06-28 | giảm/thấp | 24,546 | 5,282 | 21,5% | 0,4258 | 0,5312 | -0,1055 | [0,4125, 0,4392] |
| 12 | 2021-06-28→2021-07-26 | đi ngang/thấp | 22,123 | 1,279 | 5,8% | 0,4894 | 0,4793 | 0,0102 | [0,4621, 0,5168] |
| 13 | 2021-07-26→2021-08-23 | đi ngang/thấp | 22,507 | 1,997 | 8,9% | 0,5068 | 0,5033 | 0,0035 | [0,4848, 0,5287] |
| 14 | 2021-08-23→2021-09-20 | đi ngang/thấp | 22,151 | 4,373 | 19,7% | 0,5051 | 0,4811 | 0,0240 | [0,4903, 0,5200] |
| 15 | 2021-09-20→2021-10-18 | đi ngang/thấp | 22,927 | 4,951 | 21,6% | 0,4458 | 0,4868 | -0,0410 | [0,4320, 0,4597] |
| 16 | 2021-10-18→2021-11-15 | tăng/thấp | 24,415 | 4,209 | 17,2% | 0,5272 | 0,5148 | 0,0124 | [0,5121, 0,5423] |
| 17 | 2021-11-15→2021-12-13 | giảm/thấp | 24,287 | 1,807 | 7,4% | 0,5108 | 0,4809 | 0,0299 | [0,4877, 0,5338] |
| 18 | 2021-12-13→2022-01-10 | đi ngang/thấp | 22,035 | 784 | 3,6% | 0,5217 | 0,4656 | 0,0561 | [0,4867, 0,5565] |
| 19 | 2022-01-10→2022-02-07 | đi ngang/thấp | 24,648 | 1,773 | 7,2% | 0,5471 | 0,5488 | -0,0017 | [0,5238, 0,5701] |
| 20 | 2022-02-07→2022-03-07 | tăng mạnh/cao | 24,620 | 3,192 | 13,0% | 0,5182 | 0,5119 | 0,0063 | [0,5008, 0,5355] |
| 21 | 2022-03-07→2022-04-04 | đi ngang/cao | 25,306 | 4,286 | 16,9% | 0,4708 | 0,4664 | 0,0044 | [0,4559, 0,4858] |
| 22 | 2022-04-04→2022-05-02 | đi ngang/cao | 23,563 | 2,884 | 12,2% | 0,5118 | 0,5097 | 0,0021 | [0,4935, 0,5300] |
| 23 | 2022-05-02→2022-05-30 | đi ngang/cao | 24,867 | 2,054 | 8,3% | 0,5263 | 0,5287 | -0,0024 | [0,5047, 0,5478] |
| 24 | 2022-05-30→2022-06-27 | đi ngang/cao | 24,760 | 844 | 3,4% | 0,5213 | 0,5012 | 0,0201 | [0,4876, 0,5549] |
| 25 | 2022-06-27→2022-07-25 | giảm/cao | 25,103 | 6,800 | 27,1% | 0,5153 | 0,5074 | 0,0079 | [0,5034, 0,5272] |
| 26 | 2022-07-25→2022-08-22 | đi ngang/thấp | 25,174 | 11,831 | 47,0% | 0,4822 | 0,4778 | 0,0044 | [0,4732, 0,4912] |
| 27 | 2022-08-22→2022-09-19 | giảm/thấp | 24,873 | 7,548 | 30,3% | 0,5355 | 0,5253 | 0,0102 | [0,5242, 0,5467] |
| 28 | 2022-09-19→2022-10-17 | đi ngang/cao | 25,018 | 9,919 | 39,6% | 0,4971 | 0,4953 | 0,0018 | [0,4873, 0,5070] |
| 29 | 2022-10-17→2022-11-14 | tăng/cao | 24,772 | 7,883 | 31,8% | 0,4805 | 0,4812 | -0,0006 | [0,4695, 0,4916] |
| 30 | 2022-11-14→2022-12-12 | đi ngang/thấp | 23,674 | 1,126 | 4,8% | 0,4645 | 0,4636 | 0,0009 | [0,4355, 0,4937] |
| 31 | 2022-12-12→2023-01-09 | tăng/cao | 22,241 | 1,032 | 4,6% | 0,4021 | 0,5194 | -0,1172 | [0,3726, 0,4324] |
| 32 | 2023-01-09→2023-02-06 | đi ngang/cao | 24,622 | 565 | 2,3% | 0,4389 | 0,4796 | -0,0407 | [0,3986, 0,4801] |
| 33 | 2023-02-06→2023-03-06 | đi ngang/thấp | 23,735 | 102 | 0,4% | 0,5000 | 0,4706 | 0,0294 | [0,4047, 0,5953] |
| 34 | 2023-03-06→2023-04-03 | đi ngang/cao | 24,942 | 249 | 1,0% | 0,3855 | 0,4498 | -0,0643 | [0,3273, 0,4473] |
| 35 | 2023-04-03→2023-05-01 | đi ngang/thấp | 23,502 | 620 | 2,6% | 0,4726 | 0,4823 | -0,0097 | [0,4336, 0,5119] |
| 36 | 2023-05-01→2023-05-29 | đi ngang/thấp | 24,383 | 794 | 3,3% | 0,4471 | 0,4887 | -0,0416 | [0,4129, 0,4819] |
| 37 | 2023-05-29→2023-06-26 | đi ngang/thấp | 24,768 | 413 | 1,7% | 0,5109 | 0,5036 | 0,0073 | [0,4628, 0,5588] |
| 38 | 2023-06-26→2023-07-24 | đi ngang/thấp | 24,842 | 84 | 0,3% | 0,4286 | 0,5119 | -0,0833 | [0,3282, 0,5352] |
| 39 | 2023-07-24→2023-08-21 | giảm/thấp | 24,659 | 517 | 2,1% | 0,5068 | 0,5455 | -0,0387 | [0,4638, 0,5497] |
| 40 | 2023-08-21→2023-09-18 | tăng/thấp | 24,584 | 3,503 | 14,2% | 0,5079 | 0,5070 | 0,0009 | [0,4913, 0,5244] |
| 41 | 2023-09-18→2023-10-16 | đi ngang/thấp | 24,753 | 3,269 | 13,2% | 0,4668 | 0,4683 | -0,0015 | [0,4498, 0,4839] |
| 42 | 2023-10-16→2023-11-13 | đi ngang/thấp | 24,386 | 2,707 | 11,1% | 0,5312 | 0,5172 | 0,0140 | [0,5124, 0,5500] |
| 43 | 2023-11-13→2023-12-11 | đi ngang/thấp | 24,507 | 3,229 | 13,2% | 0,4556 | 0,4686 | -0,0130 | [0,4384, 0,4728] |
| 44 | 2023-12-11→2024-01-08 | đi ngang/thấp | 21,868 | 1,144 | 5,2% | 0,3995 | 0,5227 | -0,1233 | [0,3715, 0,4281] |
| 45 | 2024-01-08→2024-02-05 | đi ngang/thấp | 23,955 | 504 | 2,1% | 0,4821 | 0,4881 | -0,0060 | [0,4388, 0,5257] |
| 46 | 2024-02-05→2024-03-04 | đi ngang/thấp | 24,047 | 936 | 3,9% | 0,5139 | 0,4797 | 0,0342 | [0,4819, 0,5458] |
| 47 | 2024-03-04→2024-04-01 | tăng mạnh/thấp | 23,258 | 1,481 | 6,4% | 0,5145 | 0,5057 | 0,0088 | [0,4891, 0,5399] |
| 48 | 2024-04-01→2024-04-29 | đi ngang/cao | 24,928 | 2,940 | 11,8% | 0,5037 | 0,5037 | 0,0000 | [0,4857, 0,5218] |
| 49 | 2024-04-29→2024-05-27 | đi ngang/cao | 24,947 | 3,979 | 16,0% | 0,4775 | 0,4765 | 0,0010 | [0,4620, 0,4930] |
| 50 | 2024-05-27→2024-06-24 | đi ngang/cao | 24,209 | 2,691 | 11,1% | 0,4738 | 0,4742 | -0,0004 | [0,4550, 0,4927] |
| 51 | 2024-06-24→2024-07-22 | đi ngang/thấp | 24,830 | 4,774 | 19,2% | 0,5006 | 0,4992 | 0,0015 | [0,4865, 0,5148] |
| 52 | 2024-07-22→2024-08-19 | đi ngang/cao | 25,081 | 3,570 | 14,2% | 0,5513 | 0,5602 | -0,0090 | [0,5349, 0,5675] |
| 53 | 2024-08-19→2024-09-16 | tăng/thấp | 24,880 | 8,121 | 32,6% | 0,5384 | 0,5429 | -0,0046 | [0,5275, 0,5492] |
| 54 | 2024-09-16→2024-10-14 | đi ngang/thấp | 25,125 | 12,363 | 49,2% | 0,5260 | 0,5219 | 0,0041 | [0,5172, 0,5348] |
| 55 | 2024-10-14→2024-11-11 | đi ngang/thấp | 25,157 | 14,851 | 59,0% | 0,5206 | 0,5212 | -0,0005 | [0,5126, 0,5287] |
| 56 | 2024-11-11→2024-12-09 | đi ngang/cao | 24,886 | 16,413 | 66,0% | 0,4828 | 0,4787 | 0,0041 | [0,4752, 0,4905] |
| 57 | 2024-12-09→2025-01-06 | đi ngang/thấp | 22,429 | 11,091 | 49,5% | 0,4583 | 0,4780 | -0,0197 | [0,4490, 0,4676] |
| 58 | 2025-01-06→2025-02-03 | tăng mạnh/thấp | 24,750 | 5,934 | 24,0% | 0,5384 | 0,5388 | -0,0003 | [0,5257, 0,5511] |
| 59 | 2025-02-03→2025-03-03 | đi ngang/cao | 25,059 | 6,388 | 25,5% | 0,5044 | 0,5044 | 0,0000 | [0,4921, 0,5166] |
| 60 | 2025-03-03→2025-03-31 | tăng mạnh/thấp | 25,273 | 4,904 | 19,4% | 0,5440 | 0,5440 | 0,0000 | [0,5301, 0,5579] |
| 61 | 2025-03-31→2025-04-28 | đi ngang/cao | 16,158 | 6,603 | 40,9% | 0,5123 | 0,5123 | 0,0000 | [0,5003, 0,5244] |
| 62 | 2025-04-28→2025-05-26 | đi ngang/cao | 20,951 | 13,271 | 63,3% | 0,5049 | 0,5049 | 0,0000 | [0,4964, 0,5134] |
| 63 | 2025-05-26→2025-06-23 | đi ngang/cao | 17,150 | 11,294 | 65,8% | 0,4352 | 0,4906 | -0,0554 | [0,4261, 0,4444] |
| 64 | 2025-06-23→2025-07-21 | đi ngang/cao | 14,116 | 5,761 | 40,8% | 0,4895 | 0,4892 | 0,0003 | [0,4766, 0,5024] |
| 65 | 2025-07-21→2025-08-18 | đi ngang/thấp | 10,218 | 2,479 | 24,3% | 0,4889 | 0,4691 | 0,0198 | [0,4693, 0,5086] |
| 66 | 2025-08-18→2025-09-15 | tăng mạnh/thấp | 10,485 | 3,110 | 29,7% | 0,4473 | 0,4804 | -0,0331 | [0,4299, 0,4648] |
| 67 | 2025-09-15→2025-10-13 | tăng mạnh/thấp | 21,218 | 4,699 | 22,1% | 0,4558 | 0,5256 | -0,0698 | [0,4416, 0,4701] |
| 68 | 2025-10-13→2025-11-10 | đi ngang/cao | 26,555 | 10,987 | 41,4% | 0,5083 | 0,5083 | 0,0000 | [0,4990, 0,5177] |
| 69 | 2025-11-10→2025-12-08 | đi ngang/thấp | 28,109 | 17,864 | 63,5% | 0,5185 | 0,5185 | 0,0000 | [0,5111, 0,5258] |
| 70 | 2025-12-08→2026-01-05 | đi ngang/thấp | 28,164 | 23,458 | 83,3% | 0,4483 | 0,4483 | 0,0000 | [0,4420, 0,4547] |
| 71 | 2026-01-05→2026-02-02 | đi ngang/cao | 28,167 | 17,945 | 63,7% | 0,5181 | 0,5191 | -0,0009 | [0,5108, 0,5254] |
| 72 | 2026-02-02→2026-03-02 | tăng/cao | 28,284 | 14,280 | 50,5% | 0,5271 | 0,5390 | -0,0119 | [0,5189, 0,5353] |
| 73 | 2026-03-02→2026-03-30 | giảm/cao | 28,168 | 16,438 | 58,4% | 0,4597 | 0,4836 | -0,0238 | [0,4521, 0,4674] |
| 74 | 2026-03-30→2026-04-27 | đi ngang/thấp | 28,284 | 8,627 | 30,5% | 0,5171 | 0,4901 | 0,0270 | [0,5065, 0,5276] |
| 75 | 2026-04-27→2026-05-25 | đi ngang/cao | 28,165 | 9,892 | 35,1% | 0,4644 | 0,4787 | -0,0143 | [0,4546, 0,4743] |
| 76 | 2026-05-25→2026-06-22 | giảm/cao | 28,284 | 1,198 | 4,2% | 0,4407 | 0,4725 | -0,0317 | [0,4129, 0,4690] |
| 77 | 2026-06-22→2026-07-20 | đi ngang/cao | 28,284 | 1,649 | 5,8% | 0,5258 | 0,5136 | 0,0121 | [0,5016, 0,5498] |
| 78 | 2026-07-20→2026-08-17 | tăng/cao | 28,284 | 2,220 | 7,8% | 0,4662 | 0,4680 | -0,0018 | [0,4455, 0,4870] |
| 79 | 2026-08-17→2026-09-14 | đi ngang/cao | 27,925 | 1,130 | 4,0% | 0,4912 | 0,4867 | 0,0044 | [0,4621, 0,5203] |
| 80 | 2026-09-14→2026-10-12 | đi ngang/cao | 28,284 | 536 | 1,9% | 0,4459 | 0,4832 | -0,0373 | [0,4043, 0,4882] |
| 81 | 2026-10-12→2026-11-09 | đi ngang/cao | 28,284 | 422 | 1,5% | 0,5071 | 0,5047 | 0,0024 | [0,4596, 0,5545] |

Đọc bảng: (a) **fold tốt nhất (n ≥ 100) chỉ đạt accuracy 0,5513**
(fold 52, n=3.570) — cách xa 80% tới ~25 điểm; (b) 81/82 fold có n ≥ 100
(chỉ fold 38 có n=84 < 100); **không fold nào coverage = 0%** — khác
BTC/ETH (12/44 fold-symbol im lặng); coverage cao nhất 83,3% (fold 70);
(c) Δ từng fold (n ≥ 100) dao động −0,1233 (fold 44) đến +0,0561 (fold
18), trung bình −0,007, trung vị 0,0000, 36/81 fold dương (44%) — gần như
tung đồng xu; (d) fold thắng trên validation (fold 8, Δ=+0,0338) chỉ còn
Δ=+0,0121 trên held-out của chính nó (n=3.470, cov 14,5%, acc 0,4971,
base 0,4850, KTC Δ [−0,0135, +0,0377] chứa 0) — winner's curse đúng như
dự báo.

### 9.4. Tổng hợp held-out (gộp 328 tuần, cấu hình chốt)

| τ | n_pred | Coverage | Accuracy | Baseline cùng tập | Δ | KTC 95% Δ | Wilson 95% acc |
|---|---|---|---|---|---|---|---|
| 0,0 | 1.982.706 | 100% | 0,4752 | 0,4843 | −0,0092 | [−0,0100, −0,0083] | [0,4745, 0,4758] |
| 0,5 | 437.192 | 22,1% | 0,4947 | 0,5000 | −0,0053 | [−0,0066, −0,0040] | [0,4932, 0,4962] |
| 0,6 | 698 | 0,0% | 0,5501 | 0,6447 | −0,0946 | [−0,1310, −0,0581] | [0,5131, 0,5867] |
| 0,7 | 26 | 0,0% | 0,6538 | 0,6923 | −0,0385 | —\* | [0,4622, 0,8059] |
| 0,8 / 0,9 | 0 | 0% | — | — | — | — | — |

\* n=26 < 100 — vô nghĩa thống kê, không báo KTC Δ.

Đối chiếu tiêu chí đạt (R7 Phụ lục 2): accuracy 0,4947 < 0,80 ✗ (cận
dưới Wilson 0,4932, cũng < 0,70 ✗); coverage 22,1% ≥ 5% ✓; Δ = −0,0053
< +0,03 ✗ — **âm có ý nghĩa thống kê** (KTC 95% không chứa 0, phía âm);
held-out 328 tuần không trùng lặp ✓; n = 437.192 ≥ 100 ✓; hiệu chuẩn:
cấu hình chốt là raw nên không có hiệu chuẩn để chuyển (mục 9.5).
**Kết luận: KHÔNG ĐẠT** — khoảng cách tới 80% là ~31 điểm; và vàng là
symbol duy nhất trong B1 thua cả đoán lớp đa số trên tập đã dự báo.

### 9.5. Hiệu chuẩn val vs held-out (ECE + reliability, raw H=60)

| Tập | ECE thô (TB fold) | ECE sau hiệu chuẩn (TB fold) | Brier (TB fold) |
|---|---|---|---|
| Val | 0,0181 | 0,0181 (= thô, vì raw) | 0,2496 |
| Held-out | 0,0180 | 0,0180 (= thô, vì raw) | 0,2494 |

ECE ổn định qua hai tập (0,0181 → 0,0180) — nhưng "chuyển được" ở đây
chỉ có nghĩa là độ lệch hiệu chuẩn không đổi, không có nghĩa là tốt.
Reliability gộp (raw H=60, toàn bộ mẫu): bin 0,5–0,6 **quá tự tin ~2
điểm ở CẢ hai tập** (val: n=480.646, conf 0,5182, acc 0,4927; held-out:
n=436.494, conf 0,5165, acc 0,4946); bin 0,4–0,5: val conf 0,4779 acc
0,4704; held-out conf 0,4778 acc 0,4696. Các calibrator khác cải thiện
ECE trên val (platt 0,0154, isotonic 0,0157) nhưng Δ gộp của chúng vẫn
âm (mục 9.2) nên không đổi kết luận. Giới hạn như BTC/ETH: độ tin cậy
tối đa có ý nghĩa thống kê chỉ ~0,52; tổng n ở conf ≥ 0,6 trên toàn bộ
1.982.706 mẫu held-out chỉ là 698 mẫu.

### 9.6. Phân tích theo chế độ thị trường (held-out, cấu hình chốt, τ=0,5)

Coverage tính trên toàn nhóm (như bản đúng của §6.6).

| Chế độ held-out | Folds | n_pred | Cov | Acc | Base | Δ [KTC 95%] |
|---|---|---|---|---|---|---|
| giảm | 8 | 42.284 | 20,6% | 0,4854 | 0,5039 | −0,0186 [−0,0254, −0,0118] |
| tăng | 8 | 44.489 | 22,0% | 0,5094 | 0,5166 | −0,0071 [−0,0110, −0,0033] |
| tăng mạnh | 7 | 27.768 | 18,1% | 0,5023 | 0,5208 | −0,0185 [−0,0245, −0,0124] |
| đi ngang | 59 | 322.651 | 22,7% | 0,4933 | 0,4955 | −0,0022 [−0,0035, −0,0009] |
| biến động cao | 41 | 240.965 | 23,8% | 0,4948 | 0,5002 | −0,0054 [−0,0069, −0,0038] |
| biến động thấp | 41 | 196.227 | 20,3% | 0,4946 | 0,4998 | −0,0052 [−0,0073, −0,0031] |

Δ âm ở MỌI chế độ và cả hai mức biến động — tệ nhất giảm (−0,0186) và
tăng mạnh (−0,0185), "tốt nhất" đi ngang vẫn âm (−0,0022). Không chế độ
nào cứu được mô hình.

### 9.7. So sánh và kết luận B1

- **So với BTC/ETH (mục 6):** vàng có coverage cao hơn hẳn ở τ=0,5
  (22,1% so với 8,9% BTC / 13,6% ETH) nhưng accuracy thấp hơn và Δ âm —
  mô hình vàng "dám" dự báo nhiều hơn nhưng sai nhiều hơn đoán lớp đa
  số. BTC/ETH Δ gộp dương nhỏ (+0,0240 / +0,0351); vàng Δ gộp âm
  (−0,0053). Trên validation gộp, BTC/ETH có Δ dương ở H=15/60; vàng âm
  ở mọi ô (mục 9.2).
- **So với vàng 2 năm** (explore 248 kết quả, chưa đầy đủ, H=60 thiếu
  fold 18–21): validation gộp H=60 τ=0,5 cũng âm ở mọi calibrator (platt
  Δ −0,0078) và ô tốt nhất chỉ +0,0059 — bộ full 6,6 năm xác nhận lại
  đúng hướng đó trên 82 fold đầy đủ, không phải nhiễu của bộ nhỏ. KHÔNG
  cộng dồn hai bộ (held-out trùng nhau một phần).
- **Kết luận B1 tổng: KHÔNG ĐẠT trên cả ba symbol.** Họ mô hình logreg
  10 đặc trưng trên M1 không đủ tiêu chí tích hợp vào app ở bất kỳ
  symbol nào; giữ nguyên hợp đồng output hiện tại (mục 7). Hướng B2/B3
  (H1/H4, dự báo biến động) là nơi còn lại để tìm tín hiệu.
- **Kiểm chứng số mục 9:** mọi số do máy tính trực tiếp từ hai JSON
  vàng full (bảng 82 fold sinh bằng máy, không gõ tay); số gộp tính từ
  giá trị JSON đã làm tròn 4 chữ số nên có sai số làm tròn ≤ 0,0001.
  Script kiểm chứng: `/tmp/b1_verify_gold_full.py` (đối chiếu explore
  984 kết quả + final 82 kết quả với manifest; winner kiểm tra độc lập
  khớp log explore).
