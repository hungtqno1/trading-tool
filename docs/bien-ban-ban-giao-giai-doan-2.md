# Biên bản bàn giao — Giai đoạn 2: GoldPulse Desktop (15 chỉ báo chuẩn)

Ngày: 2026-11-29 · Dự án: GoldPulse Desktop — app desktop Windows xem biểu đồ nến
realtime vàng XAUUSD / crypto, 15 chỉ báo chuẩn, cảnh báo mua/bán 2 tầng.
v1.0 chỉ phân tích và cảnh báo, KHÔNG đặt lệnh thật.
Tài liệu thiết kế: `Ta_i_lie__u_kie__n_tru_c___thie__t_ke_____App_Trading_Desktop_Windows__Va_ng_Crypto_realtim.pdf`
(Claude, 28/11/2026, 20 trang). Phạm vi: CHỈ Giai đoạn 2 trong mục 11
(15 chỉ báo theo hợp đồng IndicatorDef/IndicatorState, mục 7; TC-02/TC-03;
NFR-02, NFR-06, NFR-10).
Đặc tả chung duy nhất: `docs/gd2-indicator-spec.md` (mục 2 output keys,
mục 3 ngữ nghĩa chung, mục 4 công thức, mục 7 đối chiếu TA-Lib, mục 8 AI).
Quyết định trọng tài vs TA-Lib: `docs/adr/0004-gd2-doi-chieu-ta-lib.md`.

Biên bản này do **agent kiểm chứng độc lập** soạn sau khi chạy lại toàn bộ
test, tính lại sai số và đối chiếu lại TA-Lib bằng tay — mọi số liệu dưới
đây là số đo thật của agent kiểm chứng, không copy từ báo cáo của agent
implement.

## 1. Mã nguồn và repo

- **Repo GitHub chính: https://github.com/hungtqno1/trading-tool.git**
- **Mã nguồn local: `~/workspace/goldpulse/`** (monorepo pnpm, Git local).
- **Head commit local:** `1ecd8c1` ("Phase 2: 15 standard indicators +
  independent reference (TA-Lib cross-check)", 47 files, 9664 insertions).
  **Remote main sau push:** `fc411b3` (cùng nội dung; helper rebuild lại
  chuỗi commit nên SHA remote khác SHA local). Tag `v0.1.0-phase0` vẫn
  trỏ commit GĐ0 cũ; lỗi tag 422 "Reference already exists" khi push là
  bình thường, bỏ qua.
- **CI cho GĐ2: đã chạy xanh** — lần chạy "Windows build" #46231491385
  (head `fc411b3`), kết luận `success`, artifact `goldpulse-desktop-msi`
  2.603.240 bytes (xem mục 2). Biên bản này được commit riêng sau khi CI
  xanh (theo mẫu GĐ1).
- **Bản web chạy được:** web artifact slug `goldpulse-desktop` (v1, live) —
  không sửa trong GĐ2, vẫn chạy được (desktop build Vite OK như GĐ1).

## 2. Hướng dẫn build / cài đặt

Yêu cầu: Node.js 22+, pnpm 10, Rust stable (chỉ cần để build Tauri ra `.msi`).
Lưu ý trên máy ảo này pnpm không có trên PATH — dùng trực tiếp
`./node_modules/.bin/<tool>` (vitest, tsc, eslint, prettier).

```bash
git clone https://github.com/hungtqno1/trading-tool.git
cd trading-tool
pnpm install
pnpm test                  # unit test (Vitest) — 201 test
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

CI (`.github/workflows/windows.yml`, không đổi ở GĐ2): windows-latest →
setup Node 22 + pnpm 10 + Rust stable → `pnpm install --frozen-lockfile` →
test → typecheck → build Vite → `tauri build` → upload `.msi` làm artifact
(`goldpulse-desktop-msi`). Bước ký số code signing đang tắt (`if: false`,
placeholder — cần chứng thư + secrets, chưa có).
**CI cho GĐ2: #46231491385, kết luận `success`** (chạy ~5 phút, xong
06:05 UTC 29/11/2026; head `fc411b3`; xem
https://github.com/hungtqno1/trading-tool/actions/runs/46231491385).
Artifact **`goldpulse-desktop-msi`** (id 15297848668): **2.603.240 bytes**,
tạo 06:04:43Z 29/11/2026, chưa hết hạn, tải được từ trang lần chạy.

## 3. Báo cáo test (chạy lại độc lập ngày 29/11/2026)

| Kiểm tra                              | Kết quả                                                                                                                                                                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `vitest run` (chạy lại độc lập)       | **201/201 pass, 0 fail** — 32 file test                                                                                                                                                                                                    |
| `vitest run --coverage`               | **97,26% lines · 90,86% branches · 96,78% functions** toàn repo (vượt ngưỡng NFR-10 ≥ 80%); riêng `packages/indicators` **98,57% lines · 92,12% branches · 100% functions**; riêng `packages/core` **94,09% lines** (không đổi so với GĐ1) |
| `tsc --noEmit -p tsconfig.json`       | Sạch (0 lỗi)                                                                                                                                                                                                                               |
| `eslint .`                            | Sạch (0 lỗi, 0 warning)                                                                                                                                                                                                                    |
| Prettier `--check .`                  | Sạch (sau khi thêm `fixtures/reference/expected_5000.json` vào `.prettierignore` — xem mục 4, điểm 4)                                                                                                                                      |
| Harness đối chiếu `reference.test.ts` | **17/17 pass** (15 chỉ báo, mỗi chỉ báo 1 test + 2 test khung) — chạy lại độc lập, không chỉ tin báo cáo của agent implement                                                                                                               |
| TC-03 `tc03.test.ts`                  | **16/16 pass** (15 def × update/commit + 1 test warmup trên fixture 1440 nến)                                                                                                                                                              |
| NFR-02 `perf.test.ts`                 | **1/1 pass** (10 chỉ báo đầu registry trên 5000 nến, update() trung bình ≤ 50 ms/tick) — giá trị đo lại: **0,0110 và 0,0135 ms/tick** (2 lần đo độc lập, cùng phương pháp với perf.test.ts)                                                |

Số test theo file (mới GĐ2, 110 test): `reference.test.ts` 17 ·
`tc03.test.ts` 16 · `perf.test.ts` 1 · `defs.test.ts` 4 ·
per-indicator: sma 6 · ema 6 · ema-cloud 4 · supertrend 4 · psar 6 ·
vwap 5 · bollinger 4 · atr 5 · rsi 5 · stochastic 5 · macd 4 · adx 5 ·
pivot 4 · liquidity 5 · order-block 4 (tổng 72). Phần GĐ0/GĐ1 còn lại:
91 test (giữ nguyên, đều pass). Tổng 201.

### TC-02 — sai số lớn nhất từng chỉ báo / từng key (đo độc lập)

Agent kiểm chứng chạy lại từng def (`create(defaults)` + `commit()` qua
5000 nến `fixtures/xauusd_m1_5000.csv`) và tính sai số tuyệt đối lớn nhất
so với `fixtures/reference/expected_5000.json`
(SHA256 `706f626a42ae7c7732f58ddf41147cb2bbd0ff6505be7041d9985faee87baf78`,
không đổi). **Tất cả đều ≤ 4,6e-12, tức dưới ngưỡng 1e-6 khoảng 5 bậc;
nullMismatch = 0 ở mọi key** (null/non-null khớp hoàn toàn, kể cả
ema-cloud per-key nulls fast 21 / slow 55, macd signal từ nến 34,
adx plusDi/minusDi từ nến 15 / adx từ nến 28).

| Chỉ báo     | Key                                    | Sai số lớn nhất | @ nến |
| ----------- | -------------------------------------- | --------------: | ----: |
| sma         | value                                  |               0 |     — |
| ema         | value                                  |        9,09e-13 |    24 |
| ema-cloud   | fast                                   |        9,09e-13 |    24 |
| ema-cloud   | slow                                   |        9,09e-13 |    55 |
| supertrend  | value                                  |               0 |     — |
| supertrend  | dir                                    |               0 |     — |
| psar        | value                                  |               0 |     — |
| vwap        | value                                  |               0 |     — |
| bollinger   | upper                                  |        4,55e-12 |  4919 |
| bollinger   | middle                                 |        4,55e-12 |  4919 |
| bollinger   | lower                                  |        4,55e-12 |  4919 |
| atr         | value                                  |               0 |     — |
| rsi         | value                                  |               0 |     — |
| rsi         | ma                                     |        2,70e-13 |  2429 |
| stochastic  | k                                      |        4,69e-13 |  5000 |
| stochastic  | d                                      |        3,13e-13 |  3063 |
| macd        | macd                                   |        1,36e-12 |    26 |
| macd        | signal                                 |        9,60e-13 |    34 |
| macd        | histogram                              |        5,20e-13 |    43 |
| adx         | adx                                    |               0 |     — |
| adx         | plusDi                                 |               0 |     — |
| adx         | minusDi                                |               0 |     — |
| pivot       | p, r1, r2, r3, s1, s2, s3              |               0 |     — |
| liquidity   | swingHigh, swingLow                    |               0 |     — |
| order-block | buyTop, buyBottom, sellTop, sellBottom |               0 |     — |

Spot-check bằng tay (Python, tính trực tiếp từ CSV, KHÔNG dùng
`fixtures/reference/reference.py`): SMA(20) nến 20/100/5000, EMA(21)
nến 21/5000, RSI(14) nến 15/5000, ATR(14) nến 15/5000 — tất cả khớp
`expected_5000.json` trong khoảng 0 – 9,1e-13 (sai số làm tròn float).
Fixture cũng đã kiểm chứng: 1440 nến đầu của file 5000 giống hệt
`xauusd_m1_1day.csv` (cùng seed 20261127, giá khởi điểm 3669.00), nối
tiếp random walk tới 30/11 11:19 UTC; dữ liệu là random walk mẫu,
KHÔNG phải giá thật.

### Đối chiếu TA-Lib (chạy lại độc lập, TA-Lib 0.8.3 thật)

Agent kiểm chứng chạy lại `fixtures/reference/crosscheck.py` (TA-Lib
0.8.3 cài sẵn trong VM) so tham chiếu Python với TA-Lib trên fixture
5000 nến. Kết quả khớp bảng ở đặc tả mục 7:

| Chỉ báo               |           Max diff vs TA-Lib (đo lại) | Ghi chú                                                                                                      |
| --------------------- | ------------------------------------: | ------------------------------------------------------------------------------------------------------------ |
| SMA(20)               |                                     0 | Khớp tuyệt đối                                                                                               |
| EMA(21/55)            |                     3,2e-12 / 4,5e-12 | Khớp                                                                                                         |
| RSI(14)               |                               4,3e-14 | Khớp                                                                                                         |
| BBANDS (std quần thể) |                               2,7e-12 | Khớp                                                                                                         |
| STOCH k/d             |                     4,1e-13 / 4,8e-13 | Khớp giá trị (TA-Lib bắt đầu cả k và d ở nến 18, đặc tả k từ nến 16 — khác null-pattern, không khác giá trị) |
| ATR(14)               |                               1,8e-15 | Khớp (seed TR từ nến 2, ADR-0004)                                                                            |
| ADX/+DI/−DI           |           3,6e-14 / 2,8e-14 / 3,2e-14 | Khớp (seed nến 1 = 0, ADR-0004)                                                                              |
| PSAR                  | 4,5e-13, **0 nến lệch > 1e-6 / 5000** | Khớp (clamp/flip ADR-0004)                                                                                   |
| MACD macd             |                    **0,016 @ nến 34** | **Lệch transient đã biết** (xem dưới)                                                                        |
| MACD signal           |                    **0,034 @ nến 34** | **Lệch transient đã biết** (xem dưới)                                                                        |
| MACD histogram        |                    **0,018 @ nến 34** | **Lệch transient đã biết** (xem dưới)                                                                        |

**Lệch transient MACD vs hàm MACD của TA-Lib — đã biết, không phải fail:**
hàm MACD của TA-Lib có seed nội bộ khác (macd của nó ≠ EMA12−EMA26
standalone của chính nó). Định nghĩa chuẩn (mỗi EMA seed bằng SMA) được
giữ vì khớp pandas-ta tuyệt đối và nhất quán nội bộ với chỉ báo EMA của
chính thư viện. Đo lại độc lập: lệch giảm dần và **< 1e-6 từ nến 92
(macd), nến 98 (histogram), nến 100 (signal) trở đi**. TC-02 so với tham
chiếu Python theo đặc tả đã chốt nên vẫn pass (bảng trên: macd ≤ 1,4e-12).
Cross-check pandas-ta trong `crosscheck.py` chưa chạy lại được (pandas-ta
không cài trong VM này) — TA-Lib là cross-check chính và đã chạy lại đầy đủ.

### TC-03 — update/commit nhất quán (đọc code + chạy lại)

`tc03.test.ts` 16/16 pass. Đã đọc test: với mỗi def trong cả 15, chạy A
commit thẳng toàn bộ 200 nến → chạy B commit 50 nến, update 5 biến thể
của nến đang chạy (close ±5/±1/+0,5/+3/+10) rồi commit phải bằng chạy A
→ chạy C chèn 1 nến `missing=true` (giá cực đoan 99999/1, ts ngày hôm
sau) giữa nến 100–101, mọi giá trị sau đó phải giống hệt chạy A.
Test warmup trên fixture 1440 nến xác nhận vị trí khác null đầu tiên
đúng đặc tả mục 3/4 cho 12 chỉ báo có warmup cố định (sma 20, ema 21,
ema-cloud fast 21/slow 55, supertrend 11, psar 2, vwap 1, bollinger 20,
atr 15, rsi 15/ma 23, stochastic k 16/d 18, macd 26/signal 34/histogram 34,
adx 28/plusDi 15/minusDi 15); pivot toàn null trong ngày đầu (chưa có
ngày trước); liquidity/order-block chỉ kiểm tra kiểu giá trị.

### Review code (đọc trực tiếp, không chỉ chạy test)

- **Hợp đồng update/commit tách biệt đúng** ở cả 15 chỉ báo: cùng một
  hàm `step(snapshot, candle, params)` thuần (không sửa state); `update`
  chỉ trả `step(state, c).out`, `commit` mới gán `state = step(...).next`;
  nến `missing === true` trả lại record đã biết gần nhất (`state.last`)
  ở cả hai, không làm lệch trạng thái. Đã xác nhận bằng TC-03 chạy lại.
- **TypeScript strict, không `any`**: grep toàn `packages/indicators/src`
  (không tính test) không có `any`; `tsc --noEmit` sạch; không import
  React hay API Tauri trong `packages/*`.
- **Tính tăng dần**: trạng thái chỉ giữ cửa sổ lăn / giá trị đệ quy
  (seed buffer, EMA/ATR/RSI/ADX đệ quy, cửa sổ 2·side+2 nến cho
  liquidity, `HISTORY_CAP = 1000` nến cho order-block); không tính lại
  toàn bộ lịch sử mỗi tick. Ngoại lệ nhỏ: `order-block.ts` làm
  `candles.slice(0, -1)` mỗi tick để tìm nến ngược màu gần nhất — tuyến
  tính theo lịch sử đã cap (≤ 1000), không ảnh hưởng NFR-02 (đo thật
  0,011–0,014 ms/tick).
- **Defaults / tên tiếng Việt / placement / output keys**: `defs.test.ts`
  (4 test) khẳng định defs và registry khớp nhau từng key, từng type,
  từng warmup ở tham số mặc định; đối chiếu tay với đặc tả mục 2: đủ 15
  def, đúng id, đúng thứ tự registry, output keys đúng bảng mục 2
  (ema-cloud `fast`/`slow`, rsi `ma`, macd `histogram` type histogram,
  order-block 4 key type `box`).
- **Registry mở cho AI**: `INDICATOR_DEFS` là danh sách mở, `getDef(id)`
  và mọi vòng lặp dùng độ dài thực; không hard-code "chỉ có 15" ở code
  sản phẩm (chỉ test `reference.test.ts` đếm 15 def — đúng vì đó là
  phạm vi GD2 — và `registry.test.ts` cũ). `index.ts` export đủ 15 module
  - defs + registry.
- **Order Block đúng "Model S" (đặc tả mục 4)**: biến đơn `lastHigh` /
  `lastLow` (swing mới xác nhận gần nhất); kiểm tra break TRƯỚC khi xác
  nhận swing mới (bước 2 trước bước 3 trong `step()`); swing bị xóa ngay
  khi bị break (không fallback về swing cũ cho mục đích break); một swing
  chỉ gây break 1 lần (kể cả khi displacement < 1,5×ATR nên không tạo OB);
  OB mất hiệu lực khi nến đóng xuyên hộp (bullish: close < buyBottom;
  bearish: close > sellTop). Đối chiếu 0 lệch / 5000 nến × 4 key (bảng TC-02).
- **ADR-0004 còn đúng với code hiện tại**: ATR seed TR nến 2..N+1
  (`atr.ts`, `supertrend.ts` và ATR nội bộ của `order-block.ts` cùng
  quy ước); ADX seed nến 1 = 0, làm mịn đầu tiên tại nến 14, DI từ 15,
  ADX seed DX 15..28 (`adx.ts`); MACD signal seed = SMA 9 giá trị macd
  đầu, chính là giá trị tại nến 34 (`macd.ts`); PSAR không clamp ở nến 3,
  flip trên SAR đã clamp với so sánh bao gồm bằng (`psar.ts`).
  Tất cả đã xác nhận bằng cả đọc code và số liệu đối chiếu TA-Lib chạy lại ở trên.
- **Đặc tả mục 4 (OB Model S) và mục 8 (AI) đã có trong file**: đặc tả
  `docs/gd2-indicator-spec.md` đã ghi quy ước break OB "Model S" (mục 4)
  và phạm vi AI đã chốt — CẢ HAI loại (dự báo xu hướng + chấm điểm tín
  hiệu), làm RIÊNG SAU GD2, không thuộc GD2 (mục 8) — nội dung khớp code
  (OB Model S khớp 0 lệch; không có code AI nào trong GD2).

Tiêu chí xong (§11) đối chiếu:

- 15 chỉ báo khớp tham chiếu độc lập ≤ 1e-6 trên 5000 nến — **đạt**
  (sai số lớn nhất toàn bộ 4,6e-12, bảng TC-02 trên).
- TC-02 — **đạt** (harness 17/17 + bảng sai số + đối chiếu TA-Lib chạy lại).
- TC-03 — **đạt** (16/16, update nhiều biến thể + nến missing không làm
  lệch giá trị đã chốt).
- Độ phủ test ≥ 80% (NFR-10) — **đạt** (indicators 98,57% lines,
  toàn repo 97,26% lines).
- Typecheck/lint/prettier sạch — **đạt** (sau xử lý prettier ở mục 4).
- NFR-02 ≤ 50 ms/tick — **đạt** (0,011–0,014 ms/tick, nhanh hơn giới
  hạn ~3.700 lần).
- CI xanh sau khi push — **đạt** (lần chạy #46231491385 success, .msi
  2.603.240 bytes tải được — xem mục 2).

Đã làm trong GĐ2:

- `packages/indicators/src/*.ts` (15 file mới, 1 file/1 chỉ báo):
  sma, ema, ema-cloud, supertrend, psar, vwap, bollinger, atr, rsi,
  stochastic, macd, adx, pivot, liquidity, order-block — mỗi file export
  `<camel>Def: IndicatorDef<Params>` + kiểu `Params`, validate tham số,
  hợp đồng update/commit tách biệt, tính tăng dần.
- `packages/indicators/src/defs.ts` (mới): `INDICATOR_DEFS` đủ 15 def
  cùng thứ tự registry + `getDef(id)`; `index.ts` (sửa): export đủ 15
  module; `registry.ts` (sửa): outputs thành key cụ thể theo đặc tả mục 2
  - warmup cập nhật theo mục 3 (sma 20, ema 21, ema-cloud 55,
    supertrend 11, psar 2, vwap 1, bollinger 20, atr 15, rsi 15,
    stochastic 18, macd 26, adx 28, pivot 1, liquidity 5, order-block 15).
- Test mới (110 test): `reference.test.ts` (harness TC-02, 17 test),
  `tc03.test.ts` (16), `perf.test.ts` (NFR-02, 1), `defs.test.ts` (4),
  15 file test per-indicator (72 test: giá trị tính tay, warmup,
  tham số khác mặc định, trường hợp biên).
- `docs/gd2-indicator-spec.md` (mới): đặc tả chung duy nhất cho A và B
  (§2 output keys, §3 ngữ nghĩa chung, §4 công thức + quy ước OB Model S
  đã chốt 29/11/2026, §7 bảng đối chiếu TA-Lib, §8 phạm vi AI sau GD2).
- `docs/adr/0004-gd2-doi-chieu-ta-lib.md` (mới): 5 quyết định trọng tài
  (ADX seed, ATR seed, MACD signal nến 34, giữ định nghĩa MACD chuẩn
  bất chấp quirk TA-Lib, quy tắc clamp/flip PSAR).
- Fixture + tham chiếu độc lập: `fixtures/xauusd_m1_5000.csv` (5000 nến M1,
  27/11 00:00 → 30/11 11:19 UTC, seed 20261127, giá khởi điểm 3669.00);
  `fixtures/reference/reference.py` + `expected_5000.json` (SHA256
  `706f626a…af78`, đã kiểm chứng không đổi) + `crosscheck.py` (TA-Lib /
  pandas-ta); `fixtures/generate_fixtures.py` + `fixtures/README.md`
  cập nhật (sinh file 5000, 1440 nến đầu giống hệt file 1day).

## 4. Việc chưa làm / làm khác tài liệu (kèm lý do)

1. **Chưa test live vàng với key Twelve Data thật.** Kế thừa từ GĐ1:
   chưa có key của người dùng; adapter đã viết đầy đủ và test bằng mock
   WS/REST ở GĐ1. Cần người dùng cung cấp key rồi chạy thử 1 phiên live.
   GĐ2 không chạm tới provider nên không thay đổi điểm này.
2. **Phần AI là mở rộng riêng sau GD2, không thuộc GD2.** Người dùng đã
   chọn làm CẢ HAI loại chỉ báo AI (dự báo xu hướng + chấm điểm tín hiệu)
   sau khi GD2 hoàn tất và đã nộp biên bản (đặc tả mục 8). GD2 không
   implement phần AI; kiến trúc giữ mở (defs/registry không hard-code số
   lượng) để AI cắm vào đúng hợp đồng `IndicatorDef` sau này.
3. **CI cho GĐ2 đã chạy xanh sau khi push.** Lần chạy #46231491385
   success, artifact .msi 2.603.240 bytes tải được (xem mục 2). Biên bản
   này được commit riêng sau CI xanh; lần chạy CI cho commit biên bản
   (chỉ đổi tài liệu) được theo dõi tới khi xanh.
4. **Ngoại lệ Prettier đã xử lý (không còn cờ):** `prettier --check .`
   trước đây cờ `fixtures/reference/expected_5000.json` (file dữ liệu sinh
   tự động, định dạng JSON một dòng dài). Agent kiểm chứng đã thêm file
   này vào `.prettierignore` kèm chú thích lý do (SHA256 đã ghi trong tài
   liệu; reformat sẽ đổi SHA mà không đổi nội dung có ý nghĩa). Nội dung
   file KHÔNG bị sửa — SHA sau khi thêm vẫn là
   `706f626a42ae7c7732f58ddf41147cb2bbd0ff6505be7041d9985faee87baf78`.
   Sau thay đổi, `prettier --check .` sạch hoàn toàn. File
   `docs/gd2-indicator-spec.md` đã sạch (điều phối viên đã chạy
   `prettier --write` trước đó). Đây là file duy nhất agent kiểm chứng sửa
   ngoài biên bản này.
5. **Cross-check pandas-ta chưa chạy lại được.** `crosscheck.py` có nhánh
   pandas-ta nhưng thư viện này không cài trong VM (báo "chưa cài được —
   bỏ qua"). TA-Lib là cross-check chính và đã chạy lại đầy đủ, khớp bảng
   đặc tả mục 7; các số pandas-ta trong đặc tả mục 7 (MACD 0.0, BBANDS
   lệch ~0,07 do ddof=1) là số của agent tham chiếu trước đó, chưa được
   agent kiểm chứng này chạy lại.
6. **Ghi chú nhỏ (không phải lỗi, không ảnh hưởng tiêu chí xong):**
   `liquidity.ts` giữ danh sách `highs`/`lows` (chỉ lọc khi bị quét, không
   giới hạn độ dài) và `order-block.ts` giữ danh sách OB `buys`/`sells`
   tương tự — trên 5000 nến không ảnh hưởng hiệu năng (NFR-02 đo thật
   0,011–0,014 ms/tick), nhưng nếu chạy realtime dài hạn (hàng triệu nến)
   nên cân nhắc cắt bớt các mức/OB đã hết hiệu lực từ lâu. `order-block.ts`
   dùng chung lõi ATR Wilder nội bộ (trùng logic `atr.ts`) thay vì import
   — chấp nhận được vì ATR nội bộ cần chạy trong cùng một `step()` với
   trạng thái riêng; hai lõi đã đối chiếu khớp 0 lệch.

## Kết luận Giai đoạn 2

Tiêu chí xong theo mục 11 đạt **đầy đủ**: 15 chỉ báo khớp tham chiếu độc
lập ≤ 1e-6 (sai số lớn nhất đo lại 4,6e-12), TC-02 và TC-03 pass,
coverage indicators 98,57% lines, typecheck/lint/prettier sạch, NFR-02
đạt (0,011–0,014 ms/tick), đối chiếu TA-Lib chạy lại khớp bảng đặc tả
(chỉ còn lệch transient MACD đã biết, < 1e-6 từ nến 92–100), CI xanh sau
push (#46231491385 success, .msi 2.603.240 bytes tải được). Phần còn lại:
kiểm tra live vàng khi có key Twelve Data thật của người dùng. Đề xuất:
chuyển sang phần mở rộng AI (dự báo xu hướng + chấm điểm tín hiệu,
backtest ngoài mẫu, ghi rõ không phải khuyến nghị đầu tư) khi người dùng
đồng ý.
