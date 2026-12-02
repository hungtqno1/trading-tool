# ADR-0041 — V11-1b: Lịch sử đa khung + Warm-start + Hàng đợi credit

Ngày: 2026-12-02. Trạng thái: đã triển khai trên nhánh `v11-1b-htf-warmstart`
(từ main `e3db981`, commit gốc `90136e1`), chưa push, chưa mở PR, chờ R7 QC + CI.
Lệnh: R6 (theo quyết định song song 2026-12-02 ~10:09, điều kiện cứng: 3 việc
v0.2.0 B31/B38/B39 không được trượt vì V11-1b). Cơ sở: thiết kế R3
`Thiet-ke-V11-1b-HTF-Warmstart-R3.md` (413 dòng), doc v1.2 §3/§4, D-18/D-26/
D-27/D-29/D-32.

## 1. Phạm vi

- **Migration v2** — 2 bảng mới `candles_htf` (PK symbol+provider+tf+ts,
  CHECK tf H1/H4/D1, retention H1 1y / H4 2y / D1 5y) + `contract_specs`
  (source user·provider·preset, `verified_by_user`, quote/account currency);
  `LATEST_SCHEMA_VERSION` 1→2. **Không seed preset mẫu (D-32).**
- **`history()` mở rộng `"1m"|"1h"|"4h"|"1day"`** (10 implementation) +
  sửa công thức `outputsize` Twelve Data chia theo bucket khung (§2.3).
- **`HtfCandleStore` riêng** — `CandleStore` giữ M1-only, không sửa interface.
- **Warm-start D-27** — `start()` đọc store trước, chỉ vá đuôi (1 call/khung);
  store trống mới tải toàn bộ 600 nến/khung.
- **Hàng đợi credit D-29** — token bucket 8/phút ở tầng fetch, **chỉ twelvedata**.
- **`warmupStatus`/`htfCandles`** (600 nến đã đóng, TC-30) + `fetchJson`
  hook `onResponse` đọc header `api-credits-used` cho M7.
- **`ContractSpec` breaking change có chủ ý** — bỏ trường `currency` cũ,
  thêm `quoteCurrency`/`accountCurrency`/`verifiedByUser`, source thêm `"preset"`.
- **Lệch giá đóng HTF > 0,1×ATR** → event `htf:divergence`, không throw.

## 2. Quyết định

### 2a. Migration v2 — một nguồn thật duy nhất cho DDL

DDL v2 sống trong `packages/core/src/sqlite-migrations.ts`
(`CANDLES_HTF_SCHEMA`, `CONTRACT_SPECS_SCHEMA`, `V2_MIGRATION`,
`SCHEMA_MIGRATIONS = [G1, V2]`); `sqlite-candle-store.ts` import hằng đó
cho `ensureHtfSchema()`/`ensureContractSpecsSchema()` — **không copy DDL**.
Test đối chiếu cột/index giữa 2 đường đi (migration vs store) phải khớp.
`migrateToLatest` được nối vào `openDesktopStorage()` (phát hiện của R3:
hàm này chưa từng được gọi trong app — DB v0.1.0 có `user_version = 0`
nên lần chạy đầu áp G1 rồi V2); test DB mô phỏng v0.1.0 (chỉ `candles_m1` +
`alert_events`, 2 nến M1 + 1 alert event) → migrate xong version 2, 9 bảng,
**dữ liệu M1 cũ còn nguyên**.

### 2b. HtfCandleStore + ContractSpecStore riêng

`packages/core/src/htf-store.ts` (`HtfTimeframe`, `HTF_WARMUP_MIN_CLOSED = 600`,
`HTF_LOAD_COUNT = 600`, `HTF_RETENTION_DAYS`, `HtfCandleStore` +
`InMemoryHtfStore`) và `contract-spec-store.ts`. `save` = REPLACE (tải trực
tiếp), `saveIfAbsent` = IGNORE (persist gộp từ M1) — xem §3.4.
`SqlJsCandleStore` giữ `implements CandleStore` và có thêm các method
`*Htf`/`*ContractSpec`; xem §3.1 về adapter.

### 2c. Provider — ma trận khả năng (§2.2)

| Provider                         | HTF      | Ghi chú                                                                                                                                       |
| -------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Twelve Data                      | H1/H4/D1 | interval 1h/4h/1day; outputsize chia theo bucket; > 5000 nến thì chunk theo `start_date`/`end_date` (xem §3.2); đọc header `api-credits-used` |
| Binance                          | H1/H4/D1 | interval 1h/4h/1d; phân trang 1000/page như cũ                                                                                                |
| AllTick                          | H1/H4/D1 | kline_type 5/7/8 (đã xác minh, xem §4); 500 nến/call                                                                                          |
| CoinGecko                        | H1/H4/D1 | bucket điểm giá theo khung, 1 call/range                                                                                                      |
| Frankfurter                      | Chỉ D1   | H1/H4/**1m** → throw rõ (xem §3.5)                                                                                                            |
| replay / memory-replay           | H1/H4/D1 | gộp fixture M1 qua `CandleAggregator.aggregate` (cần cho TC-30)                                                                               |
| OANDA / goldApi.dev / mt5-bridge | Không    | throw như hiện tại (OANDA đã bỏ)                                                                                                              |

### 2d. Hàng đợi credit — token bucket ở tầng fetch, chỉ twelvedata

`CreditQueue` (`packages/core/src/credit-queue.ts`): capacity = credits/phút,
refill liên tục, FIFO theo chuỗi promise, inject được `now`/`sleep` cho test.
`createThrottledFetch(fetchImpl, queue, creditsPerRequest)` trong
`packages/providers/src/base.ts`; engine dùng **một queue chung 8/phút** cho
`TwelveDataProvider` (Binance không throttle). 429 vẫn là backstop (retry
sẵn có trong `fetchJson`). Cold start 4 symbol = 24 credits → 8 ngay +
16 chờ (~2 phút với bucket 8/phút) — khớp mô hình R7 §3.2.

### 2e. Warm-start + persist HTF

`MarketDataHub.start()` nhận `m1Count` (M30/M45 → 6000, còn lại 5000),
`seededM1`, `seededHtf`. Seed được validate (bỏ OHLC/volume không hữu hạn,
chưa đóng, missing) rồi làm state; chỉ vá đuôi bằng 1 `history()`/khung.
Gap trong seed được ghi (`htfGaps`/`gaps`) và vá khi reconnect bằng
`history(tf)` đúng khung — **không vá bằng gộp M1** (xem §3.3).
Engine (`apps/desktop/src/engine/engine.ts`): live đọc store trước
(`candleStore.get` + `storage.htf.get` theo `provider.id`), demo không đọc
store; sau start live thành công, lưu nến HTF vừa tải từ provider vào store
(REPLACE) và nạp contract spec đã lưu vào Hub; `persistClosedCandles` gộp
M1 → H1/H4/D1 và lưu bằng `saveIfAbsent` (IGNORE — không ghi đè nến provider).
Prune HTF theo từng khung khi mở storage (H1 1y / H4 2y / D1 5y).

### 2f. Divergence + ATR thuần trong core

`computeAtr` (Wilder, `packages/core/src/atr.ts`) viết riêng trong core vì
core không được phụ thuộc indicators. `checkHtfDivergence` chỉ xét bucket
HTF vừa tải mà M1 đã đủ (đủ số phút trong bucket, không missing);
`|close_provider − close_gộp| > 0,1 × ATR14` → emit `htf:divergence`
(symbol, tf, ts, providerClose, aggregatedClose, atr14). Không throw,
không chặn tải, không sửa nến.

### 2g. ContractSpec — breaking change

`packages/core/src/contract-specs.ts`: bỏ `currency`; thêm
`quoteCurrency`/`accountCurrency`/`verifiedByUser`; `source` thêm `"preset"`.
`isValidContractSpec` từ chối object còn mang trường `currency` cũ (kể cả
khi đã có đủ trường mới). Ánh xạ DB (§1.3): `manual`→`user`,
`broker`→`provider`; đọc lại `user`→`manual` — **mất phân biệt
broker/provider sau một vòng ghi-đọc** (ghi rõ ở đây theo thiết kế §1.3).

## 3. Lệch khỏi thiết kế (kèm lý do)

### 3.1. Adapter `SqlJsHtfStore` / `SqlJsContractSpecStore`

Một class không thể `implements` đồng thời `CandleStore` +
`HtfCandleStore`/`ContractSpecStore`: `save`/`get`/`prune` trùng tên nhưng
khác chữ ký (TS2416). Các method `*Htf`/`*ContractSpec` vẫn nằm trên
`SqlJsCandleStore` đúng thiết kế; 2 adapter bọc nó để cung cấp đúng
interface cho engine (`storage.htf`, `storage.contractSpecs`).

### 3.2. Twelve Data chunk > 5000 nến dùng `start_date`/`end_date`

Thiết kế §2.3 chỉ sửa công thức outputsize; khi khoảng cần > 5000 nến
(6000 M1 cho M30/M45, D-26) phải chia chunk — không có ngày thì API luôn
trả N nến mới nhất, không trả đúng cửa sổ. Chunk 1: 5000 nến, chunk 2:
1001 nến (6000 phút + 1 biên bao hàm). 6000 M1 = 2 calls, cold start
M30/M45 = 7 credits (quote 1 + M1 2 + H1 1 + H4 1 + D1 1 + WS 1) — khớp
phụ lục thiết kế. **Hệ quả cho M7 (ghi rõ):** ledger của Hub ghi 1 credit
mỗi lần gọi `history()`, nhưng chunk 6000 M1 tốn 2 credit thật → với
symbol M30/M45, ledger thiếu 1 credit so với header `api-credits-used`;
R7 đối chiếu M7 cần cộng 1/symbol M30/M45.

### 3.3. `patchGaps` nay chèn nến vào lỗ seed (sửa nhỏ ngoài file list §9.1)

Trước đây `patchGaps` chỉ thay placeholder `missing: true`; lỗ hổng của
seed (phút vắng hẳn, không có placeholder) được fetch khi reconnect nhưng
dữ liệu bị bỏ — gap không bao giờ được vá, trái ý §4.2. Nay sau vòng thay
placeholder, các nến đã fetch có `ts` trong khoảng gap mà chưa có trong
`state.m1` được chèn vào (đánh `gapFilled: true`, sort lại, tính vào event
`candle:patched`). Luồng tick-gap live (TC-10) không đổi: gap ở đó toàn
placeholder đã có trong `state.m1` nên vòng chèn là no-op. Test chứng minh:
seed M1 thiếu 1 phút → reconnect → lỗ được lấp.

### 3.4. `saveIfAbsent` thêm vào `HtfCandleStore` (ngoài interface §3)

Thiết kế §3 chỉ liệt kê `save`/`get`/`latest`/`count`/`prune`/`clear`, nhưng
§4.3 yêu cầu phân biệt persist-gộp (IGNORE) với tải-trực-tiếp (REPLACE).
Thêm `saveIfAbsent` vào interface để thể hiện đúng phân biệt đó thay vì
giấu trong implementation.

### 3.5. Frankfurter: `"1m"` cũng throw (không chỉ H1/H4)

Ma trận §2.2 ghi "Chỉ D1". Code cũ bỏ qua `tf` và trả nến ngày cho cả yêu
cầu M1 — nến ngày gắn nhãn M1 là dữ liệu ghi nhãn sai, đúng loại lỗi thiết
kế cấm (§d). Nay mọi `tf ≠ "1day"` đều throw rõ. 2 test cũ gọi
`history("1m")` đã đổi thành `"1day"` (nhóm đổi có chủ ý §9.3.4).

### 3.6. `filterWeekendFillerCandles` là no-op với nến HTF

Hàm nhận diện filler theo chuỗi bước đúng 60.000 ms nên với nến H1/H4/D1
không lọc được gì. `prepareHtfCandles` vẫn gọi nó (không hại), nhưng loại
filler HTF cuối tuần (nếu có) thuộc phạm vi sau — ghi rõ ở đây, không bịa
cơ chế lọc mới trong lát này.

### 3.7. Core không có kênh log — seed-drop và divergence chỉ quan sát được qua test/event

Số nến seed bị loại và event `htf:divergence` không ghi log dòng nào (core
không có logger). R7/QA kiểm chứng bằng test + lắng nghe event, không bằng log.

### 3.8. Bucket đầu tiên có thể rơi khỏi `[from, to]` (CoinGecko/Binance/AllTick)

Các provider này lọc kết quả theo `[from, to]`; bucket đầu tiên bắt đầu
trước `from` (khi `from` không trùng biên bucket UTC) bị loại nên lần tải
đầu có thể trả 599 thay vì 600 nến → `warmupStatus` báo chưa ready cho tới
khi nến mới đến và vá đuôi bổ sung. Đây là hành vi lọc khoảng có sẵn của
mọi provider (không phải lỗi mới); Twelve Data không bị vì Hub giữ toàn bộ
nến API trả về (không lọc lại khoảng ở `prepareHtfCandles`).

## 4. Điểm mở

### O-V11-1b-2 — ĐÃ XÁC MINH: mã `kline_type` AllTick

Tài liệu chính thức AllTick (API reference + Historical Kline API blog):
`kline_type` 1=1min, 2=5min, 3=15min, 4=30min, **5=1 hour, 6=2h, 7=4h,
8=daily**, 9=weekly, 10=monthly; forex/kim loại/crypto hỗ trợ 2h/4h; tối đa
**500 nến/request** nên 600 nến HTF = 2 calls. Triển khai H1=5, H4=7, D1=8.
Nguồn: https://alltick.co/apis/en/api-reference/stock/kline và
https://alltick.co/blog/mastering-market-data-a-guide-to-the-alltick-historical-kline-api

### O-V11-1b-3 — CHƯA XÁC MINH LIVE: tên header credits Twelve Data

Hook `onResponse` đã code theo giao thức R7 §3.3, đọc header
`api-credits-used` (`TwelveDataProvider.lastCreditsUsedHeader()`; null khi
không có/không parse được, **không bịa số**). **Tên header chưa xác minh
live** (không có key; R4 không có key và không được hỏi Founder lấy key).
Xác minh live để vào lần đo M7 sau merge, lúc đó cần key live do Founder
cấp (như lần L2). Nếu live không có header thì M7 ledger-only + ghi chú
(theo thiết kế §9.4).

## 5. Kiểm chứng (số thật, chạy trên nhánh)

- **Full suite: 1199/1199 pass, 144 file** (baseline main e3db981:
  1134 test / 139 file → **+65 test, +5 file**). Lần chạy 1: 1198/1199,
  1 fail duy nhất là assertion demo-preload do V11-1b đổi shape opts
  (đã sửa, pass riêng); lần chạy 2 (cuối, sau mọi commit): 1199/1199,
  113,30s. Không có fail nào ở file flaky đã biết trong cả 2 lần chạy.
- **TC-30 pass:** seed 600 nến H1 → `ready: true`, EMA200 tính được
  (tính inline trong test core, core không import indicators); 599 →
  `ready: false`; khung lỗi → `failed: true`, `ready: false`.
- **Coverage (vitest --coverage, chỉ `packages/*/src`, apps/desktop không
  nằm trong include): All files 97,94% lines / 89,65% branches /
  97,88% functions** (baseline main 97,89 / 89,64 / 97,72).
  Module mới 100% lines: `atr.ts`, `credit-queue.ts`, `data-quality.ts`,
  `htf-store.ts`, `contract-specs.ts`, `contract-spec-store.ts`,
  `sqlite-migrations.ts`, `sqlite-candle-store.ts`, `types.ts`;
  `market-data-hub.ts` 96,93%; `twelvedata.ts` 97,97%;
  `binance.ts` 98,43%; `alltick.ts` 98,07%; `coingecko.ts` 95,19%;
  `frankfurter.ts` 94,77%; `replay.ts` 93,68%;
  `memory-replay.ts` 97,70%; `base.ts` 100%. Mọi file mới/sửa ≥ 90% lines.
- **Typecheck root + desktop sạch; ESLint sạch (file đổi); Prettier sạch
  (file đổi); Vite build từ `apps/desktop` pass 7,08s.**
- **Cold start 6 credits/symbol** (quote 1 + M1 1 + HTF 3 + WS 1) — test
  ledger L3 đã cập nhật 3→6, khớp phụ lục thiết kế §9.
- **Migration v2 trên DB mô phỏng v0.1.0:** version 0 → 2, 9 bảng, dữ liệu
  M1 cũ còn nguyên; step 0→1 rồi 1→2 đúng; down 2→1 chỉ rớt 2 bảng mới.

## 6. Giới hạn còn tồn

- M7 chưa đo live (cần key live của Founder sau merge); **D-5 vẫn mở**.
  M1–M7 đo lại sau merge theo runbook §6.3 (R4 chạy, R7 đối chiếu).
- Warm-start + migration chưa kiểm trên DB thật của Founder (chỉ DB mô
  phỏng v0.1.0 trong test); Founder kiểm tay trên máy thật sau merge.
- §3.6, §3.7, §3.8 (filler HTF, không log core, bucket đầu 599).
- Ledger đếm lần gọi `history()`, không đếm HTTP call (§3.2).
- Chưa có: Decision Engine dùng HTF, Scanner, form contract-spec,
  Binance auto-fetch (V11-4b); sửa A2/PRE (V11-4a); sửa D-2 (V11-4b).
- Flaky test (`series.test.ts` + đôi khi ai-reference/ai-backtest/tc03)
  không chạm theo quyết định R6 (điều tra sau 04/12); 2 lần full chạy
  V11-1b không gặp fail flaky nào.
