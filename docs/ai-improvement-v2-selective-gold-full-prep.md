# B1 — Chuẩn bị chạy vàng final trên `gold_folds_full` (6,6 năm)

Ngày: 2026-11-30 · Agent: Hướng B1 (tiếp quản, hoàn thiện) ·
Trạng thái: **ĐANG CHỜ bộ fold đầy đủ `gold_folds_full` — CHƯA chạy vàng final.**

> **Không phải khuyến nghị đầu tư.** Mọi số dưới đây là đo trên dữ liệu lịch sử.

## 0. Tóm tắt trạng thái

- **Dữ liệu vàng chính thức của vòng 2 (đã chốt, không mở rộng nữa):**
  `fixtures/xauusd_m1_multiyear.csv` = **2.530.315 nến, 2020-04-06 06:40 →
  2026-11-30 UTC**, đã kiểm chứng (tăng dần, khớp 100% file 45 ngày,
  8.659 lỗ hổng thật; Twelve Data không có dữ liệu trước 2020-04-06).
- **KHÔNG chạy vàng final trên `gold_folds_ext`** (56 fold, 4,6 năm, neo
  2022-04-05) theo chỉ đạo mới của điều phối viên. Bộ ext chỉ còn dùng để
  đo thời gian chạy (xem dưới). Cũng KHÔNG dùng bộ 22 fold 2 năm
  (`gold_folds`) cho final.
- **Bộ fold đầy đủ `gold_folds_full` (neo 2020-04-06) đang do một agent khác
  xây — chưa có trong manifest** (kiểm tra lúc 12:40: manifest chỉ có
  `gold_folds`, `gold_folds_ext`; `ai2_common.py` chưa có
  `get_gold_folds_full`). Khi manifest tới, chạy ngay theo lệnh ở mục 2.
- **Phần BTC/ETH đã kiểm chứng xong bằng máy** (mục 3): mọi số headline
  trong báo cáo khớp JSON, lệch = 0. Chỉ còn 1 lỗi trình bày (mục 6/7 bị
  nhân đôi) — sẽ sửa cùng lúc với cập nhật mục vàng full, xem mục 4.

## 1. Đã dừng / đã đổi tên (lần chạy ext)

- **Không có lần chạy ext toàn bộ nào đang chạy.** Lệnh `ps` + danh sách
  tiến trình đều trống; lần chạy duy nhất trên ext là **probe đo thời gian:
  1 fold (fold 0), H=60, phase explore, 4 calibrator, n_eval = 25.103** —
  đã chạy xong trong **83 giây** (gồm load CSV 2,53 triệu nến + build đặc
  trưng), không phải lần chạy nửa chừng.
- File JSON của probe đã đổi tên rõ là bản nháp ext, giữ ở `/tmp` (không
  nằm trong `docs/`, không nhầm được với bản full sau này):
  `/tmp/b1_gold_ext_DRAFT_timing_fold0_H60_ONLY.json`
  (tên cũ `/tmp/b1_ext_timing.json`). Nội dung: mode `manifest-gold-ext`,
  4 kết quả val fold 0 (raw / temperature / platt / isotonic, H=60).
  Không dùng số này cho bất kỳ kết luận nào.
- **Không có file JSON ext nửa chừng nào trong `docs/`.**
  File `docs/ai-improvement-v2-selective-manifest-gold-explore.json` (2 MB,
  mode `manifest-gold`, phase explore, 248 kết quả) là của agent B1 gốc
  trên bộ **22 fold 2 năm** — xem mục 5, KHÔNG phải bản ext, KHÔNG dùng
  cho final.

## 2. Lệnh chạy vàng final (sẵn sàng, chạy ngay khi có `gold_folds_full`)

Script: `scripts/train_ai_trend_v3_selective.py` — đã thêm mode
`manifest-gold-full` (chỉ thêm nhánh chọn fold, **không sửa logic
BTC/ETH hay logic manifest-gold / manifest-gold-ext đã chạy**).
Mode này tự kiểm tra: nếu `ai2_common` chưa có `get_gold_folds_full()`
hoặc manifest chưa có khóa `gold_folds_full` thì **báo lỗi rõ ràng và
dừng với exit 2, không ghi JSON, không chạy sai bộ fold** (đã thử khô
lúc 12:40: lỗi sạch, exit 2, không traceback).

Chạy từ repo root (`~/workspace/goldpulse`), nền (background) vì lâu:

```sh
# Buoc 1 — explore: chon cau hinh tren VALIDATION cua bo full (56+ fold)
# (3 chan troi x 4 calibrator; JSON ghi dan sau moi fold -> gian doan thi resume duoc)
python3 scripts/train_ai_trend_v3_selective.py --mode manifest-gold-full --phase explore \
  --horizons 5,15,60 --solver lbfgs \
  --out-json docs/ai-improvement-v2-selective-manifest-gold-full-explore.json

# Doc CAU HINH CHOT o dong cuoi log explore, dang 'H,calibrator,tau'
# (vi du '60,platt,0.5'), roi chay buoc 2. Quy tac chon (pick_winner, nhu
# BTC/ETH): trong cac o coverage >= 5%, n >= 100, chon Delta lon nhat;
# hoa thi accuracy cao nhat, roi tau thap nhat.

# Buoc 2 — final: fit lai tren train+val, do held-out MOT LAN moi fold
python3 scripts/train_ai_trend_v3_selective.py --mode manifest-gold-full --phase final \
  --winner 'H,calibrator,tau' --solver lbfgs \
  --out-json docs/ai-improvement-v2-selective-manifest-gold-full-final.json
```

Tham số mặc định (không đổi so với BTC/ETH): taus `0.5,0.6,0.7,0.8,0.9`
(+ `0.0` làm hàng đối chiếu), calibrators
`raw,temperature,platt,isotonic`, OOF 4 fold, seed 42, L-BFGS
(đã kiểm chứng tương đương Adam, mục 1.5 báo cáo). Mask vàng:
`gold_validity_mask` + `gold_fold_sample_masks` theo timestamp thật
(không dùng chỉ số lưới). Chế độ held-out lấy từ `fold["regime"]["XAUUSD"]`
trong manifest — khi nhận manifest full, kiểm tra khóa
`atr_pct_median_heldout_XAUUSD` của bộ full (bộ ext dùng 0,0267, bộ 2 năm
dùng 0,0318 — KHÔNG dùng nhầm số của bộ khác).

**Thời gian ước tính** (đo thật: 1 fold H=60 hết 83s gồm load CSV +
build đặc trưng trên file 2,53 triệu nến; các fold sau trong cùng H rẻ
hơn vì build một lần): explore ≈ 60–90 phút, final ≈ 20–30 phút. Chạy
nền, không poll liên tục; JSON flush sau mỗi fold nên nếu gián đoạn thì
resume bằng `--folds <id còn thiếu>` rồi gộp các JSON explore lại trước
khi chọn winner (gộp = nối danh sách `results`, giữ nguyên từng kết quả).

**Sau khi chạy xong**, cập nhật `docs/ai-improvement-v2-selective.md`:
thêm mục vàng full đầy đủ (phương pháp, kết quả gộp + theo fold/chế độ,
hiệu chuẩn val vs held-out, kết luận ĐẠT/KHÔNG ĐẠT theo tiêu chí R7 Phụ
lục 2), cập nhật kết luận tổng B1, và sửa lỗi nhân đôi ở mục 4. Kiểm
chứng mọi số bằng máy đối chiếu JSON (như mục 3, lệch phải = 0 mới chốt).

## 3. Kiểm chứng BTC/ETH — ĐÃ XONG (đối chiếu máy với JSON, 2026-11-30)

Script kiểm chứng: `/tmp/b1_verify_btceth.py` (đối chiếu
`docs/ai-improvement-v2-selective-manifest-final.json` — 44 kết quả,
Platt H=60 τ=0,5 — và `...-manifest-explore.json` — 528 kết quả).
**Kết quả: mọi số headline khớp, lệch = 0.**

- **§6.4 gộp held-out:** BTC τ=0,5: n=78.434, cov 8,9%, acc 0,5100,
  base 0,4860, Δ=+0,0240, Wilson [0,5065, 0,5135]; ETH τ=0,5: n=120.107,
  cov 13,6%, acc 0,5119, base 0,4768, Δ=+0,0351, Wilson [0,5091, 0,5147];
  **gộp 2 symbol τ=0,5: n=198.541, cov 11,2%, acc 0,5111, base 0,4804,
  Δ=+0,0307, Wilson [0,5089, 0,5133]**; τ=0,6 gộp: n=175, acc 0,5943,
  base 0,7886, Δ=−0,1943; τ=0: gộp n=1.771.440, acc 0,4873, base 0,4775,
  Δ=+0,0098. KTC 95% Δ gộp (BTC [+0,0192, +0,0287], ETH [+0,0313,
  +0,0390]) tái tạo chính xác bằng cách gộp phương sai theo n
  (Var = Σ n_i²·se_i² / N²). **Kết luận BTC/ETH: KHÔNG ĐẠT** (acc 0,5111
  < 0,80; cận dưới Wilson 0,5089 < 0,70) — giữ nguyên.
- **§6.3 từng fold:** đúng 12/44 fold-symbol có coverage 0% (BTC fold 1,
  2, 3, 8, 9, 10; ETH fold 0, 1, 2, 8, 9, 10); fold tốt nhất (n≥100):
  ETH fold 4, acc 0,5474, n=917; Δ từng fold (n≥100): min −0,1133,
  max +0,0611, trung bình +0,0179, trung vị +0,0319, 21/27 fold dương
  (77,8% ≈ 78%); Wilson từng fold: 0 dòng lệch > 0,0006 trên 32 dòng
  có n>0.
- **§6.2 cấu hình chốt:** ETH fold 19, Platt H=60 τ=0,5, n=8.094,
  cov 20,1%, acc 0,5668, base 0,4687, Δ=+0,0981, Wilson [0,5560, 0,5776],
  KTC Δ [+0,0818, +0,1144], Platt a=0,338, b=−0,026 — khớp hết.
- **§6.1 validation gộp:** cả 24 dòng (3 H × 4 calibrator × 2 symbol)
  khớp n/cov/acc/base/Δ; KTC 95% Δ gộp khớp chính xác ở 8/8 ô kiểm tra
  mẫu (cùng cách gộp phương sai theo n).
- **§6.5 hiệu chuẩn:** ECE trung bình fold khớp, trừ **1 lệch làm tròn
  0,0001 duy nhất**: Val BTC Platt H=60: ECE sau hiệu chuẩn tính lại
  0,0089, báo cáo ghi 0,0090 (trung bình từ các giá trị đã làm tròn 4 chữ
  số trong JSON; không ảnh hưởng kết luận — hiệu chuẩn vẫn chuyển được,
  bin 0,5–0,6 conf ≈ acc sai khác ≤ 0,004 ở cả val lẫn held-out).
  Reliability gộp (Platt H=60) khớp tới 3 chữ số thập phân ở mọi bin.
- **§6.6 theo chế độ:** bản đúng là bản thứ hai trong báo cáo (dòng
  693–699): Δ BTC tăng +0,0367, ETH giảm +0,0302; coverage = coverage
  toàn nhóm (BTC giảm 15,9%, tăng 5,0%, ngang 7,3%; ETH giảm 13,5%,
  tăng 13,5%, ngang 13,6%).

## 4. Lỗi trình bày trong báo cáo — ghi lại để sửa cùng lúc với mục vàng full

`docs/ai-improvement-v2-selective.md` (760 dòng) hiện có **mục 6 và mục 7
mỗi mục xuất hiện HAI lần**; thứ tự trong file là §0, §6, §7, §1–§5, §6,
§7, §8 (bản 1: dòng 28–257; bản 2: dòng 509–740). Khác nhau giữa hai bản
(diff đầy đủ đã chạy, similarity 0,83):

- §6.1–§6.5 hai bản giống nhau (trừ tiêu đề cột "trung bình fold" /
  "TB fold").
- §6.3: bản 1 ghi sai ngày held-out của **ETH fold 11:
  "2025-12-27→2026-01-24\*"** (trùng ngày fold 10); bản 2 ghi đúng
  **"2026-01-24→02-21"** (khớp manifest + dòng BTC fold 11).
- §6.6: bản 1 dùng coverage "chỉ tính trên fold có n_pred > 0" (có chú
  thích *) và sai Δ 0,0001 ở 2 ô (BTC tăng +0,0366, ETH giảm +0,0303);
  bản 2 dùng coverage toàn nhóm và Δ đúng (+0,0367, +0,0302).
- §7: hai bản khác nội dung — bản 1 là "Ba phát hiện cốt lõi" + đề xuất
  KHÔNG tích hợp; bản 2 là hợp đồng output additive-only chi tiết.
  Cả hai đều đáng giữ.

**Cách sửa đề xuất (làm cùng lần cập nhật vàng full, không làm riêng
lẻ):** xóa bản 1 của §6 (dòng 28–228), giữ bản 2 của §6; gộp §7: giữ
phần "Ba phát hiện cốt lõi" của bản 1 làm mở đầu §7 rồi tới hợp đồng
chi tiết của bản 2. Sau sửa, thứ tự phải là §0, §1–§5, §6, §7, §8 (+ mục
vàng full mới).

## 5. Bối cảnh vàng 2 năm (để lại, KHÔNG dùng cho final)

File `docs/ai-improvement-v2-selective-manifest-gold-explore.json` (agent
B1 gốc, mode `manifest-gold`, phase explore, solver lbfgs): **248 kết quả
trên bộ 22 fold 2 năm — CHƯA ĐẦY ĐỦ** (H=5 và H=15 đủ 22 fold × 4
calibrator; **H=60 thiếu fold 18, 19, 20, 21** — agent gốc lỗi giữa chừng).
Kết quả val gộp bộ 2 năm (18 fold với H=60): ở τ=0,5 mọi Δ gộp đều âm
(H=60: raw acc 0,4899 / base 0,4954 / Δ −0,0055; platt 0,4808 / 0,4886 /
Δ −0,0078; isotonic 0,4851 / 0,4915 / Δ −0,0064; temperature 0,4865 /
0,4924 / Δ −0,0059; n_eval gộp 412.696); ô đơn tốt nhất theo đúng quy tắc
chọn chỉ đạt Δ=+0,0059 (fold 5, H=60 raw, τ=0,5). **Vàng 2 năm còn tệ hơn
BTC/ETH trên validation** — nhưng đây KHÔNG phải kết luận final cho vàng;
kết luận final cho vàng chỉ lấy từ bộ full khi chạy xong. **KHÔNG cộng
dồn** kết quả bộ 2 năm với bộ full (held-out trùng nhau một phần do mốc
neo khác).

## 6. Ghi chú khác

- Nhánh checkout hiện tại là `hotfix/csp-settings` (brief ban đầu ghi
  `v2-p1-nen-tang-pro` — đã cũ); **không chạy git checkout/commit/reset**,
  mọi thay đổi chỉ ở working tree: script + file prep này.
- Không sửa báo cáo B2/B3, báo cáo dữ liệu, `apps/desktop/`,
  `docs/adr/0028-gd7-license-admin.md`, `weights-v1.json`,
  `weights-v2.json`, hay file TypeScript nào trong lần này.
- File kiểm chứng BTC/ETH: `/tmp/b1_verify_btceth.py` (chạy lại được bất
  cứ lúc nào; in toàn bộ bảng đối chiếu).
