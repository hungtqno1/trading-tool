# Biên bản bàn giao — Phần mở rộng 2 chỉ báo AI GoldPulse Desktop

Ngày: 2026-11-29 · Dự án: GoldPulse Desktop — app desktop Windows xem biểu đồ nến
realtime vàng XAUUSD / crypto, 15 chỉ báo chuẩn, cảnh báo mua/bán 2 tầng.
v1.0 chỉ phân tích và cảnh báo, KHÔNG đặt lệnh thật.
Tài liệu thiết kế: `Ta_i_lie__u_kie__n_tru_c___thie__t_ke_____App_Trading_Desktop_Windows__Va_ng_Crypto_realtim.pdf`
(Claude, 28/11/2026, 20 trang). Phạm vi: phần mở rộng 2 chỉ báo AI,
nằm sau phần đa nguồn dữ liệu, KHÔNG phải một giai đoạn đánh số trong
tài liệu. GĐ0, GĐ1, GĐ2 và phần đa nguồn đã xong trước phần này
(326/326 test pass, CI xanh).

## 1. Mã nguồn và repo

- **Repo GitHub chính: https://github.com/hungtqno1/trading-tool.git**
  (nhánh main).
- **Mã nguồn local: `~/workspace/goldpulse/`** (monorepo pnpm, Git local).
- **Commit phần mở rộng:** local `c2b03e6`
  ("AI indicators: trend forecast + signal score + out-of-sample
  backtest", 24 file, 47.621 insertions). Remote `main` =
  `a0a130468d4dbd6bd372d1ec8e49c6c931ebbead` (helper đẩy rebuild lại chuỗi
  commit trên đầu nhánh hiện tại nên SHA remote khác SHA local, nội dung
  giống hệt — như các giai đoạn trước). Tag `v0.1.0-phase0` giữ nguyên ở
  commit GĐ0, không tạo tag mới.
- **Biên bản này:** commit riêng sau (docs-only), xem `git log`.

## 2. Hướng dẫn build / cài đặt

Yêu cầu: Node.js 22+, pnpm 10 (`npm install -g pnpm@10`), Rust stable
(chỉ cần để build Tauri ra `.msi`). Python 3 + numpy chỉ cần để chạy
lại script huấn luyện (không cần lúc chạy app).

```bash
git clone https://github.com/hungtqno1/trading-tool.git
cd trading-tool
pnpm install
pnpm test                  # unit test (Vitest)
pnpm test:coverage         # test + coverage
pnpm typecheck             # TypeScript strict, không dùng any
pnpm lint                  # ESLint
pnpm dev                   # chạy bản web của apps/desktop (http://localhost:1420)
pnpm build:desktop         # build Vite -> dist/index.html
```

Build `.msi` (cần máy Windows hoặc GitHub Actions sau khi push):

```bash
pnpm --filter @goldpulse/desktop tauri build
# file .msi: apps/desktop/src-tauri/target/release/bundle/msi/
```

CI (`.github/workflows/windows.yml`, không đổi ở phần này):
windows-latest → setup Node 22 + pnpm 10 + Rust stable → `pnpm install
--frozen-lockfile` → test → typecheck → build Vite → `tauri build` →
upload `.msi` làm artifact (`goldpulse-desktop-msi`). Bước ký số code signing
đang tắt (`if: false`, placeholder — cần chứng thư + secrets, chưa có).

Huấn luyện lại mô hình (tái tạo trọng số, không bắt buộc khi build app):

```bash
python3 scripts/train_ai_trend.py   # tải BTCUSDT M1 thật từ Binance
                                    # public mirror, fit logistic, xuất
                                    # packages/indicators/src/ai/weights-v1.json
```

## 3. Báo cáo test (kiểm chứng độc lập bởi agent riêng + chạy lại bởi điều phối viên)

| Kiểm tra                                         | Kết quả                                                                                                                                                                                                                     |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test` (Vitest, toàn repo)                  | **353/353 pass, 0 fail** — 49 file (tăng 27 test so với phần đa nguồn: ai-trend 6, ai-score 6, ai-reference 4, ai-backtest 8, tc03 +2, perf +1)                                                                             |
| `pnpm test:coverage`                             | **97,11% lines · 86,28% branches · 96,29% functions** toàn repo; indicators 98,61% lines; `packages/indicators/src/ai/` 97,41% lines (ai-trend 97,05%, ai-score 98,83%, eval 96,86%) — vượt ngưỡng ≥ 80% lines cho code mới |
| `pnpm typecheck`                                 | Sạch (0 lỗi)                                                                                                                                                                                                                |
| `pnpm lint` (ESLint)                             | Sạch (0 lỗi, 0 warning trên file TS đã chạm)                                                                                                                                                                                |
| Prettier `--check`                               | Sạch (sau khi sửa định dạng weights-v1.json + docs/ai-model.md)                                                                                                                                                             |
| Đối chiếu TS–Python (≤1e-6)                      | ai-trend max diff **1,47e-13** (201 nến BTC thật); ai-score max diff **1,35e-11**; kiểm chứng độc lập lại bằng script riêng: ≤1,2e-16                                                                                       |
| Perf NFR-02 (10 chỉ báo gồm cả 2 AI)             | **0,0211 ms/tick** (giới hạn 50 ms); đo lại độc lập 0,0330 ms/tick                                                                                                                                                          |
| CI "Windows build" #46242308765 (head `a0a1304`) | **success** (~6 phút, tất cả bước qua); artifact `goldpulse-desktop-msi` (id 15302621211) 2.603.247 byte, tạo 08:28:08Z, chưa hết hạn — tải tại trang lần chạy (mục Artifacts)                                              |

Test bao phủ: warmup/null, update/commit kiểu TC-03 cho cả hai chỉ báo
(18 test TC-03 gồm cả AI), nến missing, xác định (determinism),
tổng xác suất = 1, score ∈ [0,100], đối chiếu TS–Python, backtest
tái tạo (JSON khớp lần chạy lại). 326 test trước đó giữ nguyên, đều pass.

## 4. Việc đã làm, chưa làm / làm khác tài liệu (kèm lý do)

### 4.1. Hai chỉ báo AI

- **ai-trend ("AI dự báo xu hướng"):** hồi quy logistic đa lớp
  (3 lớp tăng/đi ngang/giảm), 10 đặc trưng từ nến + chỉ báo chuẩn
  (độ dốc EMA21/ATR, khoảng cách giá–EMA55/ATR, độ tách EMA Cloud,
  RSI−50, ADX, MACD histogram/ATR, lợi suất 5 nến/ATR, vị trí trong
  Bollinger, Stochastic %K−50, SuperTrend dir), warmup 55 nến.
  Suy luận xác định bằng TypeScript trong app, KHÔNG gọi API AI bên
  ngoài lúc chạy. Trọng số là dữ liệu có phiên bản
  (`packages/indicators/src/ai/weights-v1.json`, SHA256
  `9dc4e48a2feb542c28840af9d38f0c8eb095b91ee8731cbd183bd355f6aee3a1`
  sau khi Prettier định dạng lại — giá trị trọng số không đổi).
  Outputs: `up`/`sideways`/`down`/`confidence` (pane).
- **ai-score ("AI chấm điểm tín hiệu"):** điểm 0–100 + độ tin cậy
  (độ đồng thuận, KHÔNG phải xác suất), gộp 12/15 chỉ báo chuẩn theo
  luật + trọng số đặt tay, minh bạch (tổng trọng số 16,0; ema-cloud /
  SuperTrend / MACD / ADX w=2,0; RSI / PSAR 1,5; EMA / Stoch /
  Bollinger / VWAP 1,0; SMA / Pivot 0,5). Liquidity và order-block
  loại có lý do (mức giá không mang hướng). Chỉ báo con null thì loại
  trọng số khỏi cả tử và mẫu số. Outputs: `score`/`confidence` (pane).
- Cả hai cắm đúng hợp đồng IndicatorDef update/commit (tự chạy các
  chỉ báo chuẩn con bên trong qua cùng update/commit; không đổi hợp
  đồng). Registry 15 → **17 chỉ báo** (cập nhật có chủ đích test đếm
  registry + comment; nhóm mới "AI").
- **Market-context KHÔNG dùng ở v1** (ADR-0008): không có bằng chứng
  đo được rằng ±30 phút quanh sự kiện tác động cao thay đổi phân phối
  hướng 5 phút của BTC; tier free không có forecast, poll 6 giờ quá
  thưa cho M1. Đề xuất tương lai: phương thức tùy chọn
  `setEventContext(events)` chỉ trên state của riêng chỉ báo AI,
  mặc định tắt, chỉ nhân confidence với 0,5 + gắn cờ — chỉ sau khi có
  backtest.
- Mọi đầu ra gắn nhãn "Không phải khuyến nghị đầu tư" (signalNote
  trong registry + tài liệu); KHÔNG dùng "tín hiệu VIP", không hứa
  lợi nhuận. Comment cũ trong registry.ts có từ "VIP" (nói về preset
  của app tham chiếu) đã xóa trong phần này.

### 4.2. Huấn luyện ngoại tuyến (ADR-0008, docs/ai-model.md)

- Dữ liệu THẬT: BTCUSDT M1 từ Binance public mirror
  (`data-api.binance.vision`, không key), 43.666 nến,
  2026-10-30 00:00 → 2026-11-29 07:45 UTC, 0 khoảng trống
  (`fixtures/btcusdt_m1_30d.csv`). Fixture `btcusdt_m1.csv` cũ chỉ có
  48 nến random walk nên không dùng.
- Chia theo thời gian 80/20, không rò rỉ nhãn qua ranh giới:
  train 34.873 mẫu (30/10 → 23/11 06:11 UTC), held-out 8.729 mẫu
  (23/11 06:12 → 29/11 07:45 UTC).
- Huấn luyện: numpy tự viết (không có sklearn), Adam full-batch,
  lr 0,05, 1500 epoch, L2 0,001, seed 42, chuẩn hoá z-score bằng
  mean/std tập train (lưu trong JSON). Script tái tạo:
  `scripts/train_ai_trend.py` (+ `scripts/README.md`).
- Nhãn: hướng giá đóng sau H=5 nến, ngưỡng đi ngang ±0,5 ATR.

### 4.3. Backtest ngoài mẫu — số liệu thật (docs/ai-backtest.md)

Held-out 8.729 mẫu (23/11 06:12 → 29/11 07:40 UTC sau khi trừ warmup

- 5 nến cuối). Số liệu khớp tuyệt đối giữa tính lại bằng Python độc
  lập và harness TypeScript.

**ai-trend:** accuracy **0,4066** (3.549/8.729); baseline lớp đa số
(down) 0,3800 (+2,66 điểm); baseline luôn-sideways 0,2593.
Confusion matrix (hàng thật / cột đoán, up/sideways/down):
up [1.206, 0, 1.943]; sideways [710, 0, 1.553];
down [974, 0, 2.343]. Precision/recall/F1: up 0,4173/0,3830/0,3994;
**sideways 0/0/0**; down 0,4013/0,7064/0,5118. Argmax: up 2.890 lần
(33,1%), **sideways 0 lần**, down 5.839 lần (66,9%). Hiệu chuẩn:
chỉ 2 bin có dữ liệu — 0,3–0,4 (n=2.167, conf TB 0,3946, đúng thực tế
0,3876) và 0,4–0,5 (n=6.562, conf TB 0,4184, đúng 0,4128); các bin
≥0,5 trống — mô hình không bao giờ có confidence ≥ 0,5.
**Diễn giải: mô hình chỉ hơn baseline một chút và suy biến lớp
sideways — UI phải hiển thị cả 3 xác suất, không chỉ nhãn argmax.
M1 5 phút gần như không dự báo được bằng mô hình tuyến tính; v1 là
baseline minh bạch, không phải bộ dự báo mạnh.**

**ai-score:** Pearson (score−50) vs lợi suất 5 nến chuẩn hoá ATR:
**−0,0476**; Spearman −0,0792 (âm — ngược chiều). Độ chính xác dấu:
0,4684 toàn bộ; 0,4633 khi loại nhóm trung tính 45–55. Lợi suất TB
sau 5 nến theo nhóm score: <30 → +0,1315 ATR (n=2.462); 30–45 →
−0,0915; 45–55 → +0,0693; 55–70 → −0,0890; >70 → −0,1491 ATR
(n=1.947). Phân bố score: TB 48,01, trung vị 48,34, min 2,93,
max 96,64. **Diễn giải: trên tuần held-out này ai-score không những
không dự báo cùng chiều mà còn tương quan âm nhẹ với biến động 5 phút
sau đó (dấu hiệu mean-reversion M1) — hiệu ứng nhỏ (|r|<0,08), không
được suy ra quy tắc giao dịch ngược.** Cả hai kết quả đều không phải
bằng chứng hiệu quả giao dịch thật (chưa tính phí/trượt giá/khớp lệnh).

### 4.4. Chưa làm / lưu ý

- **Chưa có dữ liệu vàng thật để huấn luyện riêng:** mô hình v1 huấn
  luyện trên BTCUSDT M1, dùng tạm cho XAUUSD; huấn luyện riêng cho
  vàng khi có key Twelve Data (adapter đã sẵn, mock-test ở GĐ1).
- **Không có chỉ báo AI nào được test live** — backtest chỉ trên dữ
  liệu lịch sử BTC một tuần (23–29/11/2026); chưa có dữ liệu vàng thật.
- Nhãn "Không phải khuyến nghị đầu tư" ở tầng hiển thị để GĐ3 (trong
  code chỉ có signalNote trung thực).
- Không làm UI (GĐ3), không làm cảnh báo (GĐ4), không đặt lệnh.
- Không hard-code API key, không ghi key vào log (đã rà soát độc lập);
  không import React hay API Tauri trong `packages/*`.
- Branch coverage < 80% ở vài file mới là các guard phòng thủ
  (trọng số sai định dạng, ATR = 0, Bollinger biên độ 0) — lines đều
  ≥ 80%.
- Sửa trong quá trình kiểm chứng (bởi điều phối viên, trước commit):
  Prettier 2 file (weights-v1.json, docs/ai-model.md — chỉ định dạng
  lại, giá trị trọng số không đổi); thêm timeout 30.000 ms cho test
  determinism của backtest (chạy dưới coverage trên máy ảo chậm từng
  vượt timeout mặc định 5.000 ms); xóa từ "VIP" khỏi comment preset
  trong registry.ts.
- Bug bắt được khi đối chiếu (bởi agent implement, đã sửa):
  `bollinger.commit(c)` bị gọi 2 lần trong ai-trend làm Bollinger
  lệch 1 nến — sửa thành 1 lần gọi duy nhất cho mỗi chỉ báo con.

## Kết luận

Tiêu chí xong của phần mở rộng **đạt đầy đủ ở phía code + test + CI**:
cả 2 chỉ báo implement xong theo hợp đồng IndicatorDef (test
update/commit kiểu TC-03 cho cả hai), xác định, perf trong giới hạn
NFR-02, backtest ngoài mẫu với số liệu trung thực (kể cả số liệu xấu
của ai-score — không chỉnh trọng số/luật theo kết quả đo), coverage
lines ≥ 80%, CI xanh, `.msi` tải được. Phần còn lại cần key thật của
người dùng (Twelve Data) để huấn luyện riêng cho vàng và kiểm chứng
live. Đề xuất tiếp theo: Giai đoạn 3 (chart UI, FR-04–10) khi người
dùng đồng ý.
