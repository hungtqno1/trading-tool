# Biên bản bàn giao — Vòng cải thiện chỉ báo AI 2 (`ai-trend`): KHÔNG TÍCH HỢP, giữ v1

Ngày: 2026-11-30 · Agent: Bước C — Tích hợp / Kiểm chứng độc lập + Bàn giao ·
Phạm vi: Vòng cải thiện AI 2 (Bước A dữ liệu, hướng B1/B2/B3) — KHÔNG chạm
`apps/desktop/`, `weights-v1.json`, `weights-v2.json` · ADR:
`docs/adr/0030-ai-v2-khong-tich-hop.md` (ADR-0011 là vòng 1) · Tài liệu mô
hình: `docs/ai-model.md`, `docs/ai-backtest.md` (đã cập nhật mục Vòng 2)

> **Không phải khuyến nghị đầu tư.** Mọi số liệu dưới đây là đo trên dữ
> liệu lịch sử, chưa tính phí / trượt giá / khớp lệnh.

## 0. Kết luận trước — đọc đoạn này là đủ

**KHÔNG TÍCH HỢP mô hình mới nào. `ai-trend` trong app tiếp tục dùng
`weights-v1.json`, H = 5. Không hạ chuẩn, không bán AI làm tính năng Pro
dưới bất kỳ hình thức nào (kể cả beta).**

Cả ba hướng B1/B2/B3 trên cả ba symbol (BTC/ETH/vàng) đều **KHÔNG ĐẠT**
tiêu chí tích hợp (accuracy ≥ 80% trên tập đã dự báo, coverage ≥ 5%,
Δ ≥ +3 điểm so với baseline tính trên CÙNG tập đã dự báo, ≥ 4 tuần
held-out không trùng lặp, n ≥ 100, cận dưới Wilson ≥ 70%). Điểm chặn ở
mọi nơi là **accuracy**: số tốt nhất đo được còn cách 80% từ ~19 đến
~41 điểm. Tín hiệu thật duy nhất của vòng này — biến động BTC (B3,
Δ +3,14 điểm, 20/22 fold dương) — cũng chỉ đạt accuracy 61,5% và
không tái lập trên ETH (Δ +0,25 điểm). Đảo chiều BTC/ETH "vượt 80%"
(83,28% / 81,63%) là bẫy số tuyệt đối: Δ = 0,0000 vì mô hình đoán
"đảo chiều" ở gần như mọi mẫu.

Bước C đã **tính lại độc lập từ các file JSON gốc** (không sao chép số
báo cáo hướng) — xem mục 5. Mọi số headline đều khớp (trừ 4 chênh lệch
làm tròn/đếm nhỏ liệt kê ở mục 5.5, không đổi kết luận).

## 1. Link repo + commit

- Repo: `https://github.com/hungtqno1/trading-tool.git` (local:
  `~/workspace/goldpulse`).
- Nhánh làm việc: `hotfix/csp-settings` (HEAD trước Vòng 2: `de93cb5`
  — hotfix CSP/Settings, đã merge lên main `9a04759`, CI xanh).
  **Không chuyển nhánh trong Bước C.**
- Nhánh push đề xuất cho Vòng 2: `ai-improvement-v2` (tạo bằng
  `git push origin HEAD:refs/heads/ai-improvement-v2`, không checkout)
  — xem mục 4.3: **CHƯA PUSH, CHƯA COMMIT** (Bước C dừng trước khi
  push theo đúng quy tắc: không có đường đi sạch — 3 lý do chặn ở
  mục 4.3; toàn bộ file Vòng 2 vẫn ở working tree, chưa commit).
- Commit Vòng 2: **chưa có** (chưa commit — xem mục 4.3).

### File Vòng 2 (51 file gốc chưa commit trước Bước C + 2 file Bước C mới + 2 file modified)

| Nhóm             | File                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dữ liệu (Bước A) | `fixtures/btcusdt_m1_2y.csv`, `fixtures/ethusdt_m1_2y.csv`, `fixtures/xauusd_m1_multiyear.csv`, `fixtures/ai2_manifest.json`, `fixtures/ai2_gold_multiyear_verification.json`, `fixtures/ai2_gold_multiyear_ext_verification.json`, `fixtures/ai2_gold_multiyear_full_verification.json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Script           | `scripts/ai2_common.py`, `scripts/ai2_download.py`, `scripts/ai2_download_xauusd.py`, `scripts/ai2_probe_xauusd.py`, `scripts/ai2_build_manifest.py`, `scripts/ai2_build_gold_manifest.py`, `scripts/ai2_build_gold_manifest_ext.py`, `scripts/ai2_build_gold_manifest_full.py`, `scripts/ai2_verify_gold.py`, `scripts/ai2_verify_gold_ext.py`, `scripts/ai2_verify_gold_full.py`, `scripts/ai2_smoke_gold.py`, `scripts/ai2_smoke_gold_ext.py`, `scripts/ai2_smoke_gold_full.py`, `scripts/train_ai_trend_v3_selective.py`, `scripts/train_ai_trend_v3_long.py`, `scripts/train_ai_trend_v3_long_gold.py`, `scripts/train_ai_trend_v3_vol.py`, `scripts/train_ai_trend_v3_vol_gold.py`, `scripts/check_epochs_v3.py`                                                                                                                                                                                                                                                       |
| Báo cáo + JSON   | `docs/ai-improvement-v2-data.md`, `docs/ai-improvement-v2-selective.md`, `docs/ai-improvement-v2-selective-manifest-final.json`, `docs/ai-improvement-v2-selective-manifest-explore.json`, `docs/ai-improvement-v2-selective-manifest-gold-explore.json`, `docs/ai-improvement-v2-selective-manifest-gold-full-explore.json`, `docs/ai-improvement-v2-selective-manifest-gold-full-final.json`, `docs/ai-improvement-v2-selective-gold-full-prep.md`, `docs/ai-improvement-v2-selective-smoke-*.json` (4 file), `docs/ai-improvement-v2-long.md`, `docs/ai-improvement-v2-long-gold.md`, `docs/ai-improvement-v2-long-results-btc.json`, `docs/ai-improvement-v2-long-results-eth.json`, `docs/ai-improvement-v2-long-results-gold.json`, `docs/ai2_long_smoke_btc.json`, `docs/ai2_long_smoke_xau.json`, `docs/ai-improvement-v2-vol.md`, `docs/ai-improvement-v2-vol-gold.md`, `docs/ai-improvement-v2-vol-manifest.json`, `docs/ai-improvement-v2-vol-gold-manifest.json` |
| Bước C (mới)     | `docs/bien-ban-ban-giao-cai-thien-ai-v2.md` (file này), `docs/adr/0030-ai-v2-khong-tich-hop.md`, `scripts/ai2_verify_step_c.py` (script kiểm chứng độc lập — chạy lại được), cập nhật `docs/ai-model.md` + `docs/ai-backtest.md` (thêm mục Vòng 2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

**Không commit:** `fixtures/.ai2_chunks_xau/` (507 file chunk tải xuống,
146 MB — dữ liệu trung gian, tái tạo được bằng
`scripts/ai2_download_xauusd.py`) và 3 file CSV lớn (xem mục 4.3).

## 2. Hướng dẫn build / cài đặt

Vòng 2 **không đổi code app** nên không có bước build/cài mới. Để tái
tạo số đo (Python 3, chỉ cần `numpy`/`pandas`/`scikit-learn` — không
cần key, dùng CSV local sẵn có trong `fixtures/`):

```sh
# 0. Kiểm tra dữ liệu (khớp manifest Bước A):
wc -l fixtures/btcusdt_m1_2y.csv fixtures/ethusdt_m1_2y.csv fixtures/xauusd_m1_multiyear.csv
# Ky vong: 1051201 / 1051201 / 2530316 dong (gom header) = 1.051.200 / 1.051.200 / 2.530.315 nen

# 1. Kiem chung doc lap (Buoc C) — tinh lai tu JSON, khong chay lai mo hinh:
python3 scripts/ai2_verify_step_c.py  # B1 + B2 + B3 + ky luat walk-forward; ky vong: moi huong FAIL

# 2. Chay lai tung huong (ton thoi gian, chay tren toan bo fold):
python3 scripts/train_ai_trend_v3_selective.py  # B1 — Platt/isotonic + abstention
python3 scripts/train_ai_trend_v3_long.py       # B2 — BTC/ETH khung dai
python3 scripts/train_ai_trend_v3_long_gold.py  # B2 — vang
python3 scripts/train_ai_trend_v3_vol.py        # B3 — BTC/ETH doi bai toan
python3 scripts/train_ai_trend_v3_vol_gold.py   # B3 — vang

# 3. Test tu dong + chat luong (TypeScript khong doi o vong nay):
./node_modules/.bin/vitest run --coverage
./node_modules/.bin/tsc --noEmit -p tsconfig.json
./node_modules/.bin/eslint .
```

**Lưu ý tái tạo dữ liệu vàng:** file vàng đầy đủ là TOÀN BỘ lịch sử
Twelve Data có thể có (không có dữ liệu trước 2020-04-06); tải lại
bằng `scripts/ai2_download_xauusd.py` cần key Twelve Data của người
dùng (không lưu trong repo, không hỏi qua chat). Đợt giảm tháng
03/2020 **không** có trong dữ liệu — mọi kết luận về vàng đều không
bao gồm giai đoạn đó.

## 3. Báo cáo test tự động

Chạy bởi Bước C ngày 2026-11-30 (sau khi viết tài liệu, trước khi
commit), trên nhánh `hotfix/csp-settings` HEAD `de93cb5` + toàn bộ
file Vòng 2 chưa commit (Vòng 2 chỉ chạm `scripts/`/`docs/`/`fixtures/`,
không chạm TypeScript — chạy lại để xác nhận):

| Kiểm tra              | Lệnh                                                | Kết quả                                                               |
| --------------------- | --------------------------------------------------- | --------------------------------------------------------------------- |
| Test đơn vị toàn repo | `./node_modules/.bin/vitest run --coverage`         | **691/691 pass, 93/93 file pass, 0 fail** (thời gian ~64 s)           |
| Coverage              | cùng lệnh trên (v8)                                 | **97,24% lines** (statements 97,24%; branch 87,92%; functions 97,25%) |
| Typecheck             | `./node_modules/.bin/tsc --noEmit -p tsconfig.json` | **sạch (exit 0)**                                                     |
| Lint                  | `./node_modules/.bin/eslint .`                      | **sạch (exit 0)**                                                     |

Không có fail nào; không có fail nào do Vòng 2 gây ra (Vòng 2 không
chạm code TypeScript). Log: `/tmp/ai2_test_coverage.log`,
`/tmp/ai2_typecheck.log`, `/tmp/ai2_lint.log` (máy local, không commit).

## 4. Việc chưa làm / làm khác + lý do

### 4.1. Việc đã làm trong Bước C

1. Kiểm chứng độc lập toàn bộ số headline từ JSON gốc (mục 5) —
   B1/B2/B3 × BTC/ETH/vàng, đối chiếu từng tiêu chí + giao thức R7.
2. Viết biên bản này + ADR-0030 (xác nhận số ADR bằng danh sách file
   thực tế: `docs/adr/` có 0001–0027 và 0029; **0028 thuộc GD7
   license, chỉ tồn tại trên nhánh `v2-p1-nen-tang-pro`** — lấy 0030
   để tránh đụng số khi merge).
3. Cập nhật `docs/ai-model.md` + `docs/ai-backtest.md` (chỉ thêm mục
   Vòng 2, không viết lại).
4. Chạy test đầy đủ (vitest + typecheck + lint) — xem mục 3.
5. Không cập nhật web artifact `goldpulse-desktop` (không có thay đổi
   chỉ báo nào — xác nhận theo yêu cầu).

### 4.2. Trạng thái test lúc viết biên bản

Đã chạy xong trước khi commit: **691/691 test pass (93 file),
coverage 97,24% lines, typecheck + lint sạch** — xem mục 3. Không có
fail nào. Vòng 2 không chạm TypeScript nên không có gì để test tay
thêm cho AI trên Windows thật (không có mô hình mới nào để test).

### 4.3. Trạng thái git + kế hoạch push (CHƯA PUSH, CHƯA COMMIT — dừng theo quy tắc)

**Trạng thái kiểm tra lúc 13:53–14:05, 30/11/2026:**

- `git branch --show-current` = `hotfix/csp-settings`; HEAD =
  `de93cb5`; main đã ở `9a04759` (hotfix đã merge, CI xanh; xác minh
  lại qua API: `heads/main` = `9a04759024145368191a0f8f490413e296b39f7c`).
- `git status --short`: **55 mục — 2 file modified
  (`docs/ai-model.md` +28 dòng, `docs/ai-backtest.md` +30 dòng,
  chỉ thêm mục Vòng 2) + 53 file untracked** (51 file Vòng 2 gốc +
  2 file Bước C mới), **0 file khác**. **Không có** thay đổi
  licensing GD7 nào trên nhánh này (thư mục
  `apps/desktop/src/licensing/` không tồn tại ở đây; GD7 nằm trên
  nhánh riêng `v2-p1-nen-tang-pro`, PR #1 đang mở) — nên không có
  rủi ro quét nhầm công việc khác vào commit Vòng 2.
- **Ba lý do chặn, đã kiểm chứng bằng lệnh thật (không đoán):**
  1. **File dữ liệu quá lớn cho GitHub** (giới hạn 100 MB/file):
     `fixtures/xauusd_m1_multiyear.csv` 145 MB,
     `fixtures/btcusdt_m1_2y.csv` 88 MB,
     `fixtures/ethusdt_m1_2y.csv` 84 MB; cộng
     `fixtures/.ai2_chunks_xau/` 146 MB / 507 file chunk trung gian.
     Push nguyên trạng sẽ bị từ chối (file vàng 145 MB) và làm repo
     nặng ~460 MB vô ích.
  2. **Không có credential cho `git push` HTTPS trực tiếp:**
     `GIT_TERMINAL_PROMPT=0 git push --dry-run origin
HEAD:refs/heads/ai-improvement-v2` → `fatal: could not read
Username for 'https://github.com'` — máy này không có
     credential helper cho git.
  3. **Helper duy nhất (`github.py`) hardcode đích sai:** đọc
     `~/workspace/custom-connectors/custom.github/bin/github.py` —
     `BRANCH = "main"`, `TAG = "v0.1.0-phase0"` cố định, không có
     tham số đổi nhánh/tag. Dùng nó sẽ đẩy thẳng lên **main** (bỏ
     qua PR review) và tạo/cập nhật tag `v0.1.0-phase0` (đã tồn tại:
     `d7d3a998…`) — cả hai đều trái lệnh của Bước C (không tạo tag
     mới, không đẩy thẳng main). Helper `verify`/`refs` đã chạy OK
     (repo `hungtqno1/trading-tool`, public, main `9a04759`).

  Vì vậy Bước C **không commit và không push** (commit lên nhánh
  `hotfix/csp-settings` đã merge xong mà không đẩy được sẽ chỉ làm
  nhánh local lệch remote vô ích). Toàn bộ file Vòng 2 + tài liệu
  Bước C vẫn nguyên vẹn ở working tree
  (`~/workspace/goldpulse`), sẵn sàng commit/push khi điều phối
  viên chốt phương án dưới đây.

**Kế hoạch push đề xuất cho điều phối viên (cần phê duyệt):**

0. **Sửa đường push trước** (chọn một): (a) cấp credential cho
   `git push` HTTPS trực tiếp; hoặc (b) mở rộng `github.py` thêm
   tham số nhánh đích (hiện hardcode `main` + tag) — sửa helper
   chung cần phê duyệt riêng. Không dùng helper nguyên trạng.
1. Commit Vòng 2 **trừ** 3 CSV lớn và `fixtures/.ai2_chunks_xau/`:
   `scripts/ai2_*.py`, `scripts/train_ai_trend_v3_*.py`,
   `scripts/check_epochs_v3.py`, toàn bộ `docs/ai-improvement-v2*`,
   `docs/ai2_long_smoke_*.json`, `docs/bien-ban-ban-giao-cai-thien-ai-v2.md`,
   `docs/adr/0030-ai-v2-khong-tich-hop.md`,
   `fixtures/ai2_manifest.json`,
   `fixtures/ai2_gold_multiyear_*_verification.json`,
   cập nhật `docs/ai-model.md` + `docs/ai-backtest.md`.
   Dữ liệu CSV ở lại máy local (`~/workspace/goldpulse/fixtures/`)
   và tái tạo được bằng script tải lại (cần key Twelve Data của
   người dùng cho vàng; BTC/ETH tải từ Binance).
2. Push lên nhánh mới `ai-improvement-v2` bằng refspec (không
   checkout): `git push origin HEAD:refs/heads/ai-improvement-v2`.
   **Không push thẳng lên `main`, không tạo tag mới.**
3. Mở PR `ai-improvement-v2` → `main` để CI chạy (workflow
   `.github/workflows/windows.yml` chỉ chạy trên push/PR vào `main`;
   push nhánh mới không tự trigger CI). Sau PR xanh, kiểm tra
   artifact `.msi` qua API như các lần trước.
4. Phương án thay thế nếu điều phối viên muốn dữ liệu CSV cũng lên
   repo: dùng Git LFS (cần setup `git lfs` + `.gitattributes`, và
   phê duyệt riêng) — Bước C không tự setup.

## 5. Kiểm chứng độc lập của Bước C (tính lại từ JSON gốc)

Phương pháp: đọc trực tiếp các file JSON trong `docs/` và
`fixtures/ai2_manifest.json`; gộp theo trọng số n (accuracy =
Σnᵢ·accᵢ/Σnᵢ; baseline cùng cách; coverage = n_pred / TỔNG n_eval
kể cả fold có n_pred = 0 — 12/44 fold BTC/ETH ở τ=0,5 có n_pred = 0,
bỏ chúng khỏi mẫu số sẽ phồng coverage từ 11,2% lên 15,4%);
Wilson 95% tính lại bằng công thức chuẩn. Tiêu chí tích hợp: acc
≥ 80%, coverage ≥ 5%, Δ ≥ +3 điểm, n ≥ 100, cận dưới Wilson ≥ 70%,
≥ 4 tuần held-out không trùng lặp, hiệu chuẩn chuyển được sang
held-out. **Mọi hướng đều FAIL** (xem từng bảng).

### 5.1. B1 — Dự báo có chọn lọc + hiệu chuẩn (Platt/isotonic + abstention)

Nguồn JSON: `docs/ai-improvement-v2-selective-manifest-final.json`
(44 kết quả = 22 fold × 2 symbol, H=60, Platt),
`docs/ai-improvement-v2-selective-manifest-gold-full-final.json`
(82 kết quả, vàng full), `-gold-full-explore.json` (984 kết quả).

| Tập (cấu hình chốt)              | n_pred    | Coverage | Accuracy | Baseline cùng tập | Δ                                  | Wilson 95% acc   | Gate                           |
| -------------------------------- | --------- | -------- | -------- | ----------------- | ---------------------------------- | ---------------- | ------------------------------ |
| BTC+ETH gộp, H=60 Platt τ=0,5    | 198.541   | 11,2%    | 0,5111   | 0,4804            | **+0,0307**                        | [0,5089, 0,5133] | **FAIL** (acc, Wilson-lo)      |
| BTC, H=60 Platt τ=0,5            | 78.434    | 8,9%     | 0,5100   | 0,4860            | +0,0240 [KTC +0,0192, +0,0287]     | [0,5065, 0,5135] | **FAIL** (acc, Δ<+3)           |
| ETH, H=60 Platt τ=0,5            | 120.107   | 13,6%    | 0,5119   | 0,4768            | +0,0351 [KTC +0,0313, +0,0390]     | [0,5091, 0,5147] | **FAIL** (acc)                 |
| BTC+ETH gộp, H=60 Platt τ=0,6    | 175       | 0,0%     | 0,5943   | 0,7886            | −0,1943                            | [0,5202, 0,6642] | **FAIL** (mọi tiêu chí trừ n)  |
| BTC+ETH gộp, H=60 Platt τ=0,0    | 1.771.440 | 100%     | 0,4873   | 0,4775            | +0,0098                            | [0,4865, 0,4880] | **FAIL** (acc, Δ)              |
| Vàng full 6,6y, raw H=60 τ=0,5   | 437.192   | 22,1%    | 0,4947   | 0,5000            | **−0,0053** [KTC −0,0066, −0,0040] | [0,4932, 0,4962] | **FAIL** (acc, Δ âm)           |
| Vàng full 6,6y, raw H=60 τ=0,0   | 1.982.706 | 100%     | 0,4752   | 0,4843            | −0,0092                            | [0,4745, 0,4758] | **FAIL**                       |
| Vàng full 6,6y, raw H=60 τ=0,6   | 698       | 0,0%     | 0,5501   | 0,6447            | −0,0946                            | [0,5130, 0,5867] | **FAIL**                       |
| Vàng full 6,6y, Platt H=60 τ=0,5 | 437.192   | 22,1%    | 0,4947   | 0,5000            | −0,0053                            | [0,4932, 0,4962] | **FAIL** (Platt = raw ở τ này) |

Ghi chú B1:

- Tốt nhất (BTC+ETH gộp τ=0,5): Δ +0,0307 **đạt** ngưỡng +3 điểm
  (vừa đủ), coverage 11,2% đạt, n đạt, held-out 88 tuần/symbol
  không trùng lặp đạt — nhưng accuracy 0,5111 **thiếu ~29 điểm** so
  với 80%, cận dưới Wilson 0,5089 **thiếu ~19 điểm** so với 70%.
  Không một fold nào (n ≥ 100) vượt 54,8% accuracy (BTC/ETH) hay
  55,2% (vàng) — theo báo cáo B1.
- Vàng là symbol duy nhất có Δ gộp **âm có ý nghĩa thống kê**
  (−0,0053, KTC không chứa 0); chỉ 36/82 fold có Δ > 0.
  Ở τ=0,6, độ tin cậy càng cao càng tệ hơn baseline (Δ −0,1943
  BTC/ETH; −0,0946 vàng).
- Hiệu chuẩn: ECE trung bình trọng số theo n_eval trên held-out —
  BTC/ETH raw 0,0092 → Platt 0,0100 (không cải thiện, hơi tệ hơn);
  Brier 0,2497 → 0,2497 (không đổi); vàng full ECE 0,0178 → 0,0178
  (không đổi). Confidence đã hiệu chuẩn vẫn khớp accuracy trên
  held-out trong bin 0,5–0,6 (sai khác ≤ 0,004 — báo cáo B1 §6.5),
  nhưng Platt không tạo ra lợi thế dự báo nào và **không tạo được
  tập con confidence cao**: tổng n ở conf ≥ 0,6 chỉ 175 mẫu trên
  1,77 triệu mẫu held-out; confidence cao nhất có ý nghĩa thống kê
  chỉ ~0,51. Đánh giá: hiệu chuẩn "chuyển được" theo nghĩa hẹp,
  nhưng **không giúp đạt tiêu chí** — điểm chặn vẫn là accuracy.
- Kỷ luật walk-forward: 0 cặp held-out chồng lấn (kiểm tra từ
  `fixtures/ai2_manifest.json`: 22 fold BTC/ETH, 82 fold vàng
  full); thứ tự train < val < held-out đúng; lựa chọn cấu hình chỉ
  trên validation, held-out đo một lần cho cấu hình đã chốt.
  **PASS kỷ luật** — thất bại là thất bại thật, không phải rò rỉ.

### 5.2. B2 — Khung dài H1/H4 (đo lại Δ là chính)

Nguồn JSON: `docs/ai-improvement-v2-long-results-btc.json`,
`-eth.json`, `-gold.json`. Accuracy/baseline gộp tính lại từ từng
fold (trung bình trọng số theo n); Δ gộp khớp số trong file trong
±0,01 điểm (xem mục 5.5).

| Cấu hình                  | BTC (n=886.930, M1-H5)                                                    | ETH (n=886.930)                                                    | Vàng 2y                                                                       |
| ------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| **M1-H5** (tham chiếu v1) | acc 0,4055 / base 0,3955 / **Δ +1,00pp** CI [+0,87, +1,13] / 20/22 fold + | acc 0,3994 / base 0,3825 / **Δ +1,69pp** CI [+1,56, +1,82] / 22/22 | n=551.690, acc 0,3892 / base 0,3860 / **Δ +0,32pp** CI [+0,19, +0,46] / 13/22 |
| H1-H1                     | n=14.762, acc 0,6571 / base 0,6571 / Δ 0,00                               | n=14.762, acc 0,6801 / base 0,6801 / Δ 0,00                        | n=3.183, acc 0,6535 / base 0,6654 / Δ −1,19pp                                 |
| H1-H4                     | n=14.696, acc 0,5592 / base 0,5651 / Δ −0,59pp                            | n=14.696, acc 0,5571 / base 0,5633 / Δ −0,62pp                     | n=2.985, acc 0,4727 / base 0,5028 / Δ −3,02pp                                 |
| H4-H1                     | n=3.674, acc 0,7028 / base 0,7047 / Δ −0,19pp                             | n=3.674, acc 0,7139 / base 0,7153 / Δ −0,14pp                      | **0 mẫu — không đo được** (cửa sổ 54 nến H4 cắt qua cuối tuần)                |
| H1-H24                    | n=14.256, acc 0,3824 / base 0,4497 / Δ −6,73pp                            | n=14.256, acc 0,4032 / base 0,4516 / Δ −4,84pp                     | n=1.721, acc 0,4457 / base 0,5113 / Δ −6,56pp                                 |
| H4-H6                     | n=3.564, acc 0,3757 / base 0,4545 / Δ −7,89pp                             | n=3.564, acc 0,4077 / base 0,4658 / Δ −5,81pp                      | **0 mẫu — không đo được**                                                     |

Ghi chú B2: **tất cả FAIL**. M1-H5 là cấu hình duy nhất có Δ dương
cả 3 symbol — và Δ tốt nhất (+1,69pp ETH) còn chưa bằng 60% ngưỡng
+3 điểm; accuracy tuyệt đối ~0,39–0,41. H1-H1 có accuracy cao
(0,66–0,68) nhưng Δ = 0,00 đúng nghĩa: mô hình đoán y hệt lớp đa
số. Chân trời càng dài càng tệ (H1-H24/H4-H6: Δ −5 đến −8 điểm).
Vàng yếu hơn hẳn BTC/ETH ngay cả ở M1-H5 (+0,32pp so với +1,00 /
+1,69pp). Lỗi suy biến v1 còn nguyên: lớp sideways không bao giờ
được đoán (0/886.930 mỗi symbol BTC/ETH).

### 5.3. B3 — Đổi bài toán (biến động / đảo chiều / biên độ)

Nguồn JSON: `docs/ai-improvement-v2-vol-manifest.json` (44 fold/task),
`docs/ai-improvement-v2-vol-gold-manifest.json` (22 fold/task, vàng
2 năm). Số gộp tính lại từ held-out từng fold (cấu hình đã chốt
theo fold).

| Bài                           | Symbol  | n       | Accuracy   | Baseline | Δ           | CI 95% Δ           | Fold +/0/− | AUC           | Gate                   |
| ----------------------------- | ------- | ------- | ---------- | -------- | ----------- | ------------------ | ---------- | ------------- | ---------------------- |
| Biến động (H=5, k=2,0)        | BTC     | 886.930 | 0,6152     | 0,5838   | **+0,0314** | [+0,0305, +0,0322] | 20/1/1     | 0,5646–0,6255 | **FAIL** (acc)         |
| Biến động                     | ETH     | 886.930 | 0,6958     | 0,6932   | +0,0025     | [+0,0023, +0,0028] | 13/6/3     | 0,5590–0,6185 | **FAIL** (acc, Δ)      |
| Biên độ (= phần bù biến động) | BTC     | 886.930 | 0,6152     | 0,5838   | +0,0314     | [+0,0305, +0,0322] | 20/1/1     | —             | **FAIL** (acc)         |
| Biên độ                       | ETH     | 886.930 | 0,6958     | 0,6932   | +0,0025     | [+0,0023, +0,0028] | 13/6/3     | —             | **FAIL**               |
| Đảo chiều                     | BTC     | 740.162 | **0,8328** | 0,8328   | **−0,0000** | [−0,0000, +0,0000] | 1/21/0     | 0,4851–0,5601 | **FAIL** (Δ = 0 — bẫy) |
| Đảo chiều                     | ETH     | 713.222 | **0,8163** | 0,8162   | +0,0000     | [+0,0000, +0,0001] | 2/19/1     | 0,4964–0,5402 | **FAIL** (Δ ≈ 0 — bẫy) |
| Biến động                     | Vàng 2y | 498.050 | 0,6530     | 0,6437   | +0,0093     | [+0,0085, +0,0101] | 18/4/0     | 0,5262–0,6296 | **FAIL** (acc, Δ)      |
| Biên độ                       | Vàng 2y | 498.050 | 0,6530     | 0,6437   | +0,0093     | [+0,0085, +0,0101] | 18/4/0     | —             | **FAIL**               |
| Đảo chiều                     | Vàng 2y | 396.656 | 0,6413     | 0,6377   | +0,0036     | [+0,0031, +0,0041] | 12/7/3     | 0,5069–0,5688 | **FAIL** (acc, Δ)      |

Ghi chú B3:

- Biến động BTC là **tín hiệu thật đầu tiên của cả chương trình AI**
  (vòng 1 mọi Δ đều ≈ 0): Δ +3,14 điểm, 20/22 fold dương, dương ở
  cả ba chế độ thị trường, AUC 0,56–0,63 — hiệu ứng biến động chùm
  (volatility clustering). Nhưng: (a) accuracy 61,5% còn cách 80%
  ~19 điểm; (b) **không tái lập trên ETH** (Δ +0,25 điểm; 7/22 fold
  chốt cấu hình (5, 1,0) rồi suy biến thành "luôn đoán dương");
  (c) trên vàng 2y chỉ +0,93 điểm. Không đủ để tích hợp làm chỉ báo
  nhị phân. Bài này là quản lý rủi ro, không phải tín hiệu hướng
  mua/bán — ngay cả khi đạt, cũng không được dùng để chọn hướng lệnh.
- Đảo chiều: accuracy > 80% nhưng Δ = 0 vì mô hình đoán "đảo chiều"
  ở (gần như) mọi mẫu — TN = 0 ở 18/22 fold BTC; 21/22 fold BTC có
  Δ đúng bằng 0. Đây là bẫy số tuyệt đối, không phải mô hình tốt.
- Task "range" (biên độ) trong manifest cho cùng số gộp với "vol"
  (cùng nhãn nhị phân đảo nhau) — ghi đúng như file, không tách
  thành kết quả độc lập.

### 5.4. Dữ liệu Bước A (kiểm chứng lại từ file + manifest)

| Hạng mục          | Số liệu (nguồn)                                                                                                                                                                                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BTC/ETH           | Mỗi loại 1.051.200 nến M1 (`wc -l` = 1.051.201 gồm header), 2024-11-30 → 2026-11-29 UTC, **0 lỗ** (`fixtures/ai2_manifest.json` → `files`)                                                                                                                          |
| Vàng              | 2.530.315 nến (`wc -l` = 2.530.316 gồm header), 2020-04-06 06:40 → 2026-11-30 UTC — **toàn bộ lịch sử Twelve Data có thể có**; đợt giảm 03/2020 không có trong dữ liệu (`fixtures/ai2_gold_multiyear_full_verification.json` → `basic`)                             |
| Lỗ hổng vàng      | 8.659 lỗ thật, 967.046 nến thiếu: weekend 866.038, daily break 61.640, scattered 32.220, holiday 3.198, long outage 3.950 (cùng file verification → `gaps`); volume toàn 0 (Twelve Data không trả volume XAUUSD)                                                    |
| Đối chiếu 45 ngày | 65.623/65.623 nến trùng khớp, 0 mismatch open/close (`overlap_45d`)                                                                                                                                                                                                 |
| Fold BTC/ETH      | 22 fold, 88 tuần held-out không trùng lặp/symbol, 886.930 mẫu held-out/symbol ở H=5 (887.040 nến held-out danh nghĩa − 110 mẫu cuối fold thiếu 5 nến tương lai)                                                                                                     |
| Fold vàng         | `gold_folds` 22 fold / 2 năm (88 tuần); `gold_folds_ext` 56 fold / 4,6 năm (224 tuần); `gold_folds_full` 82 fold / 6,6 năm (328 tuần, held-out H=5: 2.080.460 mẫu) — **không cộng dồn ba bộ** (ranh giới lệch nhau do mốc neo khác; cộng dồn sẽ đếm trùng held-out) |
| Vàng full, H=60   | n_eval gộp tính lại từ manifest final = 1.982.706 (khác 2.080.460 ở H=5 do chân trời 60 cần 60 nến tương lai + loại mẫu quanh lỗ hổng)                                                                                                                              |

### 5.5. Chênh lệch nhỏ phát hiện khi kiểm chứng (không đổi kết luận)

1. B1 vàng full: báo cáo hướng ghi "36/81 fold Δ > 0" — tính lại từ
   JSON: **36/82** (cả 82 fold đều có Δ tại τ=0,5 raw). Chênh 1 ở
   mẫu số.
2. B3 biến động BTC: báo cáo ghi Δ +0,0314; tính lại từ held-out
   từng fold: **+0,0313** (chênh 0,01 điểm do làm tròn gộp);
   CI [+0,0305, +0,0322] khớp chính xác.
3. B2: BTC H4-H6 Δ tính lại −7,88pp vs −7,89pp trong file; vàng
   H1-H24 −6,57pp vs −6,56pp — làm tròn 0,01 điểm.
4. B3 vàng biến động: CI của Δ có hai cách tính trong tài liệu gốc —
   báo cáo `[+0,0085, +0,0101]` (SE gộp từ CI từng fold) vs manifest
   `pooled_weighted` `[0,0064, 0,0122]` (trung bình trọng số các cận).
   Cả hai đều dương nhỏ và xa ngưỡng +3 điểm — cùng kết luận.

### 5.6. Đối chiếu giao thức kiểm chứng độc lập R7 (Phụ lục 2)

| Kiểm tra R7                                                                | Kết quả                                                                                                                                                        |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tính lại từ file JSON                                                      | **PASS** — mọi số headline khớp (trừ 4 chênh lệch mục 5.5)                                                                                                     |
| Rò rỉ (walk-forward; validation-chọn / held-out-đo-một-lần)                | **PASS kỷ luật** — 0 cặp held-out chồng lấn; lựa chọn chỉ trên validation; không phát hiện rò rỉ. Thất bại là thật.                                            |
| Hiệu chuẩn trên held-out                                                   | **KHÔNG TẠO LỢI THẾ** — ECE/Brier không cải thiện sau Platt (mục 5.1); confidence đã hiệu chuẩn khớp accuracy nhưng tối đa chỉ ~0,51                           |
| n ≥ 100 + Wilson cận dưới ≥ 70%                                            | **FAIL** — mọi cấu hình tốt nhất đều có n ≥ 100 (PASS n) nhưng cận dưới Wilson cao nhất chỉ 0,6642 (B1 τ=0,6, n=175) và 0,6162 (B3 biến động BTC) — đều < 0,70 |
| Tiêu chí tích hợp (acc ≥ 80% + coverage ≥ 5% + Δ ≥ +3 + ≥ 4 tuần held-out) | **FAIL toàn bộ 9 ô B×symbol** (B1/B2/B3 × BTC/ETH/vàng) — xem các bảng trên                                                                                    |

## 6. Quy tắc dừng + quyết định giữ v1

- **Quy tắc dừng (đã chốt từ đầu vòng 2, không hạ chuẩn):** không
  hướng nào đạt → KHÔNG tích hợp mô hình mới, KHÔNG hạ chuẩn,
  KHÔNG bán AI làm tính năng Pro.
- **Quyết định:** `ai-trend` giữ `weights-v1.json`, H = 5.
  `weights-v2.json` (vòng 1, đã loại) **không tích hợp lại**.
  Không có file trọng số v3 nào được tạo ra trong vòng 2 (các hướng
  chỉ đo bằng script Python, không xuất weights).
- **Vị trí AI trong sản phẩm:** AI ở gói **Free với nhãn tham khảo**
  ("Không phải khuyến nghị đầu tư"), **không vào Pro dưới bất kỳ
  hình thức nào, kể cả beta**. Biến động BTC (B3) dù là tín hiệu
  thật cũng không được đóng gói thành tính năng Pro — nó là chỉ báo
  quản lý rủi ro, chưa đạt chuẩn, và không tái lập trên ETH/vàng.
- **Hợp đồng abstention đã chuẩn bị sẵn trong kiến trúc R3**
  (ABSTAIN + confidence đã hiệu chuẩn + nhãn coverage, ABSTAIN
  không tạo ExecutionIntent) vẫn để dành cho vòng sau nếu có mô
  hình đạt chuẩn — vòng này không kích hoạt nó vì không có mô hình
  nào đạt.

## 7. Việc còn lại

1. **Không có tích hợp nào** — không code app thay đổi, không test
   tay thêm cho AI (không có gì mới để test trên Windows thật).
2. **Push + PR** theo kế hoạch mục 4.3 (cần điều phối viên phê duyệt
   phương án loại CSV lớn; sau PR xanh, kiểm tra artifact `.msi`
   qua API).
3. **Hướng nghiên cứu tiếp theo — chỉ đề xuất, không cam kết:**
   - (a) Biến động BTC (B3): kiểm tra xem tín hiệu volatility
     clustering có tái lập trên khung dài hơn / symbol khác không,
     và có giá trị quản lý rủi ro thực tế nào không (ví dụ: cảnh báo
     biến động cao) — cần tiêu chí thành công riêng, không dùng lại
     chuẩn 80% accuracy hướng giá.
   - (b) Ý tưởng mới cho hướng giá: mô hình hiện tại hội tụ về
     baseline trên cả 3 symbol và 6,6 năm dữ liệu — thêm dữ liệu
     cùng loại nhiều khả năng chỉ làm số đo vững hơn, không đưa
     accuracy từ ~50% lên 80%. Vòng sau (nếu có) cần **đặc trưng /
     nguồn dữ liệu mới** (không phải thêm nến M1), hoặc chấp nhận
     đổi mục tiêu (xem ADR-0011 mục "Đề xuất mục tiêu thực tế hơn").
   - (c) Nếu sau này muốn dùng vàng 6,6 năm cho huấn luyện: lưu ý
     dữ liệu thiếu đợt giảm 03/2020 và volume toàn 0; fold cuối kết
     thúc 2026-11-09, các nến 09–30/11/2026 nằm ngoài fold cuối,
     chưa dùng.
4. **Không cần key nào cho vòng này** (dùng CSV local). Nếu tải lại
   dữ liệu vàng thì cần key Twelve Data của người dùng — không hỏi
   qua chat, không lưu trong repo.
