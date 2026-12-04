# ADR-0053 — V11-5: Backtest nâng cao, Paper Trading, Journal, Scanner

> **Trạng thái:** bản nháp — ghi các quyết định của PR1 (bước 1–2: cost model +
> fill model, TC-21/TC-22) và PR2 (bước 3–4: metrics K1, fingerprint TC-23,
> OOS/walk-forward, report-store). ADR đầy đủ (TC-36, scanner, journal) bổ
> sung ở bước 9. Thiết kế: `Thiet-ke-V11-5-Backtest-Paper-Scanner-R3.md`.
> Nền: main `fd7b0a5` (PR1 đã merge PR #32 — C1–C4 giờ là code thật, không
> còn là hợp đồng trên giấy; thiết kế V11-5 viết trên `7bf749a` nên bảng
> §0.2 dòng "packages/decision chưa có ScoreCalculator/writer" giờ đã cũ).

## O-V11-5-7 — Vị trí của `cost-model.ts`: `packages/core` (quyết 04/12)

Thiết kế đề xuất mặc định `packages/backtest/src/cost-model.ts`, giao R4 quyết
khi review ranh giới package. Quyết định: **đặt ở `packages/core/src/cost-model.ts`**.

Lý do:

- Module phải được import bởi cả `packages/backtest` (runner §2/§3) lẫn
  `packages/execution` (paper lúc đóng lệnh §8.1, bước 6).
- `packages/execution` hiện chỉ phụ thuộc `core` + `risk`; `packages/backtest`
  phụ thuộc `core` + `alerts` + `indicators`. Đặt module ở backtest sẽ bắt
  execution phụ thuộc thêm vào backtest — đảo chiều tầng (execution là gói
  dịch vụ tầng thấp, backtest là gói phân tích tiêu thụ).
- `packages/core` đã chứa `ContractSpec` (mà `computeTradeCosts` cần) và cả
  hai consumer đều đã phụ thuộc core — không thêm cạnh phụ thuộc mới.
- `@goldpulse/backtest` re-export API cost model từ core để consumer của
  backtest vẫn import từ một chỗ (theo §11 hàng 11).

## D-3 — Thay đổi hành vi fill model so với v1.0 (có chủ ý)

### TC-21 — vào lệnh ở giá mở nến sau

- Trước (v1.0): CONFIRM tại đóng nến i → khớp tại giá đóng nến i
  (`entryPrice = p.price`, `entryTs = barTs + barMs`).
- Sau (V11-5): CONFIRM tại đóng nến i → khớp tại giá **mở nến i+1**
  (`entryPrice = open(i+1)`, `entryTs = ts(i+1)`). Không khớp ngược tại
  giá đóng nến i vì giá đó chỉ biết được sau khi nến đã đóng (dùng dữ
  liệu tương lai).
- Không có nến i+1 (tín hiệu ở nến cuối cùng) → không mở lệnh, không bịa
  giá khớp; CONFIRM vẫn đếm vào `confirmedCount`, đếm riêng vào
  `BacktestResult.unfilledCount` để báo cáo ghi "tín hiệu cuối khoảng
  chưa khớp (hết dữ liệu)".

### TC-22 — thoát lệnh đánh giá theo nến, SL trước + cờ ambiguous

- Trước (v1.0): thoát kiểm trên 4 tick mô phỏng theo thứ tự O→H→L→C —
  nến chạm cả TP (ở H) lẫn SL (ở L) thoát ở **TP** (kết quả có lợi).
- Sau (V11-5): sau khi xử lý xong 4 tick mô phỏng của 1 nến (tick vẫn
  chạy AlertEngine như cũ), lấy H/L thật của nến đã đóng để đánh giá
  thoát. BUY: `low ≤ SL` và `high ≥ TP` trong cùng 1 nến → thoát ở **SL**,
  `ambiguous = true`, `exitReason = "SL"`. Chỉ chạm SL → SL
  (`ambiguous = false`); chỉ chạm TP → TP (`ambiguous = false`). SELL
  đối xứng. `exitPrice` = mức SL/TP (đã áp chi phí §1.2),
  `exitTs` = giờ đóng nến.
- Lý do: chỉ có OHLC, không có thứ tự tick thật trong nến — mọi thứ tự
  intrabar đều là giả định. Đánh giá theo H/L của nến là trung thực nhất
  với dữ liệu đang có; khi cả 2 mức đều chạm thì giả định bất lợi nhất
  (SL) + gắn cờ để người đọc biết kết quả này không chắc chắn.
- Lệnh ambiguous vẫn tính vào win rate/PF (đã thoát ở SL nên là lệnh
  thua) nhưng được gắn cờ (`BacktestTrade.ambiguous`,
  `BacktestResult.ambiguousCount`, cột Ambiguous trong CSV + panel, dòng
  "Số lệnh mơ hồ: N").

### Báo cáo cũ giữ hành vi v1.0

- Các lần chạy backtest đã lưu trong `backtest_runs` **không tính lại**
  theo model mới. Mỗi báo cáo mới ghi `costModelVersion` + `fillModelVersion`
  (`v11.5.0`) để phân biệt với báo cáo cũ (`v1.0`).

## Phạm vi PR1 — PnL vẫn theo đơn vị giá

- Runner cũ giữ PnL theo 1 đơn vị, đơn vị giá (như v1.0). Giá vào/ra đã
  áp slippage + spread/2 qua CostModel (mặc định spread null / slippage 0 /
  fee 0 nên giá không đổi so với v1.0 khi dùng mặc định).
- PnL tiền (`pnlMoney`, `pnlR`) + fee trừ lúc đóng thuộc runner quyết định
  (§3, bước 5) và paper (§8.1, bước 6) — hai hàm thuần đã có sẵn trong
  `cost-model.ts` và đã được test ở PR1 (cross-check TC-31: 0,10 lot,
  risk 50 USD → 100 USD = 2,0R), chỉ chưa được runner cũ gọi vì runner cũ
  không có spec/volume.

## PR2 — Metrics K1, fingerprint TC-23, OOS/WF, report-store (bước 3–4)

### K1 — `packages/backtest/src/metrics.ts`

- `computeK1Metrics(trades, { equity0 })` tính đủ 7 chỉ số §4.1
  (totalTrades, net return, expectancy USD + R, profit factor, max
  drawdown, average R, consecutive losses max + current) + winRate,
  grossWin/Loss, avgWin/Loss, ambiguousCount, equity curve.
- Tất cả chỉ số tiền tính trên PnL tiền net-of-cost. Khi 1 lệnh bất kỳ
  thiếu `pnlMoney` (SPEC_MISSING — runner chưa có size) thì **mọi**
  chỉ số tiền = null + chú thích, chỉ số theo giá vẫn tính (đơn vị ghi
  ở `unit`: `"money" | "price"`). Runner quyết định (bước 5) đưa
  `pnlMoney`/`pnlR` vào thì các chỉ số tiền tự hiện — không đổi API.
- Profit factor khi không có lệnh = **0** (giữ hành vi hàm cũ), không
  phải null như cột công thức bảng §4.1 ghi — cột "Ghi chú" của bảng
  yêu cầu giữ hành vi cũ nên áp dụng ghi chú, không áp dụng công thức.
- `averageR` = totalPnlR / số lệnh có pnlR; khi mọi lệnh đều có pnlR
  thì bằng expectancy (R/lệnh). Khi có lệnh thiếu pnlR thì cả hai =
  null (xem SPEC_MISSING ở trên).
- Max drawdown giữ hành vi hàm cũ (đường vốn cộng dồn theo giá đóng
  lệnh), đổi đơn vị giá → tiền khi có PnL tiền (phép dịch chuyển vốn
  đầu kỳ không đổi giá trị drawdown).
- `computeMetrics` của runner cũ nay ủy thác cho `computeK1Metrics`
  (1 nguồn sự thật cho PF/MDD/winRate); hành vi không đổi —
  `runner.test.ts` pin các giá trị cũ.
- Chuỗi thua: lệnh hòa vốn (pnl = 0) không phải lệnh thua, cắt chuỗi.
  Trades được sắp lại theo exitTs (stable) trước khi tính đường vốn.

### Fingerprint TC-23 — `packages/backtest/src/fingerprint.ts`

- **Lệch so với thiết kế:** thiết kế §6 ghi "SHA-256 (Node `crypto`)".
  PR2 dùng SHA-256 **viết tay thuần TS** (đồng bộ, không dependency).
  Lý do: `node:crypto` không bundle được cho browser (Vite) mà
  fingerprint phải chạy cả trong browser (panel hiển thị fingerprint ở
  bước 9). Hàm được kiểm chứng trực tiếp với Node crypto trên vector
  chuẩn (FIPS 180-4: `""`, `"abc"`, chuỗi 56 byte + chuỗi dài tiếng
  Việt) trong `fingerprint.test.ts`.
- `dataFingerprint(candles, { symbol, timeframe })`: đúng công thức §6
  (`symbol|timeframe|count|firstTs|lastTs|sha256(ts,o,h,l,c,v từng nến)`).
  Nến được sắp theo ts trước khi băm (cùng tập nến → cùng fingerprint,
  không phụ thuộc thứ tự đầu vào). Chỉ băm ts/o/h/l/c/v — cờ `closed` /
  `missing` / `gapFilled` không đổi fingerprint (theo danh sách trường
  của thiết kế). Nến rỗng hoặc giá trị không hữu hạn → throw (không
  fingerprint dữ liệu hỏng lặng lẽ).
- `configFingerprint(input)`: SHA-256 trên JSON đã sắp xếp key đệ quy
  của `{ strategyConfig, costModel, fillModelVersion, specVersion }`.
  Nhận `unknown` để không phụ thuộc kiểu StrategyConfig của
  packages/decision — caller truyền đúng shape trên.
- `metrics_json` lưu số đã làm tròn 6 chữ số thập phân
  (`round6`), key sắp xếp (`sortedStringify`) — TC-23 so khớp bằng
  so chuỗi JSON. Profit factor = Infinity được mã hóa thành chuỗi
  `"+Infinity"` trong JSON (vì `JSON.stringify(Infinity)` → `null`
  sẽ làm hỏng dữ liệu); `metricsFromJson` khôi phục lại.
  `NaN` trong metrics → throw (lỗi tính toán, không được lưu lặng lẽ).

### Chia đoạn + walk-forward — `packages/backtest/src/splits.ts`

- `splitSegments`: bỏ warm-up đầu (mặc định 600 nến), chia phần còn
  lại theo tỉ lệ: train = floor(N·r_train), validation =
  floor(N·r_val), OOS nhận phần còn lại (không mất nến). Khoảng chạy
  ngắn hơn warm-up + 30 nến → lỗi "không đủ dữ liệu" (không chạy với
  warm-up thiếu). Tỉ lệ phải tổng = 1, mỗi đoạn ≥ 1 nến.
- Lệnh gán vào đoạn theo **exitTs là giờ đóng của 1 nến trong đoạn**
  (`[fromTs + candleMs, toTs]`, bao gồm 2 đầu): lệnh đóng ở đóng nến
  cuối của train vẫn tính vào train, không rơi sang validation. Lệnh
  thoát trong warm-up (hoặc sau OOS) đếm riêng `excludedTrades`.
- `walkForwardFolds`: rolling, test không overlapping. Yêu cầu
  `stepDays >= testDays` (mặc định 15 = 15 → các cửa test nối nhau
  liên tục). Cửa test của fold cuối có thể ngắn hơn testDays (hết dữ
  liệu) — vẫn tính, ghi rõ `testCandles` thực tế. Dừng khi cửa test
  không còn nến nào. 180 ngày M1 → 8 fold (khớp "~8 fold" của thiết kế).
- `summarizeWalkForward`: fold < 5 lệnh → "không đủ lệnh để kết luận",
  loại khỏi trung bình. Tổng hợp: trung bình, trung vị, TỆ NHẤT, độ
  lệch chuẩn (worst = min cho net return/winRate/PF, max cho max DD).
  Nhận xét ổn định chỉ là số liệu ("N/M fold có lãi"), không kết luận
  "chiến lược tốt".
- Báo cáo 3 đoạn (§4.2) qua `buildThreeSegmentReport`: K1 riêng từng
  đoạn + chênh lệch OOS so với train (điểm phần trăm). Không ngưỡng
  auto-pass/fail ở V11-5.

### Report-store — `packages/backtest/src/report-store.ts`

- Bảng G1 `backtest_runs` (9 cột) **không đủ** 3 cột
  `fill_model_version` / `data_fingerprint` / `ambiguous_count` →
  chọn **thêm cột bằng ALTER theo mẫu GD8** (không migration mới):
  `ensureBacktestRunsExtraColumns(db)` kiểm `PRAGMA table_info`
  trước, chỉ ALTER cột chưa có, chạy lại an toàn; DB cũ (chỉ cột G1)
  được thêm cột khi mở, dữ liệu cũ nguyên vẹn (test với DB cũ thật).
  `data_fingerprint` có index riêng để query trùng lặp cho TC-23.
  Nếu bảng chưa tồn tại (migration G1 chưa chạy) thì ensure không làm
  gì — bảng do migration tạo, không tạo ở đây.
- `costs_json` = CostModel (JSON, key sắp xếp); `metrics_json` =
  K1Metrics qua `metricsToJson` (làm tròn 6dp + key sắp xếp +
  mã hóa ±Infinity). Báo cáo cũ không tính lại; báo cáo mới ghi
  `fillModelVersion` ("v11.5.0"; báo cáo cũ đọc lên cho "v1.0").
- Interface `BacktestReportStore` + `InMemoryBacktestReportStore` +
  `SqlJsBacktestReportStore` (nhận `SqlJsDb` của core — chỉ type,
  không thêm dependency). Test adapter SQLite bằng DB sql.js thật
  qua `loadSqlJs`/`createSqlJsDb`/`migrateToLatest` của core.
  Wiring vào `DesktopStorage` ở bước 9 (khi có UI lịch sử).
- L-01 QC PR1 (funding/overnight chỉ trong comment code): dòng giả
  định nay có trong `buildAssumptionLines(costModel)` (dòng
  "Chưa mô hình hóa funding/overnight" + dòng "Chi phí = 0 theo giả
  định hiện tại..." khi cả 3 đều 0) và trong ADR này; hộp giả định
  đầy đủ trên panel/CSV ở bước 9 sẽ dùng hàm này.

## Còn bổ sung ở bước 9

Decision runner (§3, §3.5 PRE trong nến không mô phỏng), TC-36 parity
(§7), paper + journal (§8), scanner (§9), BacktestPanel v2 (§10.1),
hộp giả định đầy đủ trên panel/CSV + wiring report-store vào
DesktopStorage.
