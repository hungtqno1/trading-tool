# ADR-0053 — V11-5: Backtest nâng cao, Paper Trading, Journal, Scanner

> **Trạng thái:** bản nháp — ghi các quyết định của PR1 (bước 1–2: cost model +
> fill model, TC-21/TC-22), PR2 (bước 3–4: metrics K1, fingerprint TC-23,
> OOS/walk-forward, report-store), PR3 (bước 5–6: decision runner TC-24,
> paper + journal TC-20/TC-28) và PR4 (bước 7: scanner + D-64). ADR đầy đủ
> (TC-36) bổ sung ở bước 9. Thiết kế: `Thiet-ke-V11-5-Backtest-Paper-Scanner-R3.md`.
> Nền: main `ff36f8f` (PR3 đã merge PR #34 — C1–C4 giờ là code thật, không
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

## PR3 — Decision runner + paper/journal (bước 5–6)

### Hợp đồng scoring — `packages/backtest/src/scoring.ts`

- `ScoreFn` phản chiếu C1 (ScoreCalculator thuần/xác định): cùng tên
  trường + kiểu với `ScoreInput`/`ScoreOutput` thật để adapter ở tầng
  app truyền thẳng không cần map. `DecisionEvaluator` nhận scores +
  regimes + atr14 + invalidation/nearestTarget + spread + spec +
  equity + riskPct + config và trả decision + plan + records (schema
  C2) + events đã phát.
- **Gate KHÔNG viết lại trong backtest.** Gate 9 cổng + máy trạng thái
  PRE→CONFIRM/CANCEL chỉ có 1 bản đúng duy nhất (DecisionService).
  Viết lại sẽ tạo ra 2 bản Gate phải giữ đồng bộ — TC-36 lúc đó so 2
  implementation khác nhau thay vì so cùng 1 engine trên 2 đường dữ
  liệu. Runner gọi `DecisionEvaluator` (inject) mỗi nến đóng; evaluator
  thật gọi `DecisionService.run()` với `isCandleClose=true`.
- `packages/backtest` KHÔNG import `packages/decision` (giữ packages
  thuần). Wiring thật ở `apps/desktop/src/engine/decision-backtest-adapter.ts`
  (`createRealScoreFn` = `calculateScores` truyền thẳng;
  `RealDecisionEvaluator` bọc `DecisionService`). Adapter mirror chính
  xác bước tính của `engine.ts runDecision`: leading side từ điểm đã
  cap TC-38, MTF conflict qua `analyzeMtf`, invalidation/nearestTarget
  từ cùng helper `nearest*` + cùng `pivotLevels [r1, r2, s1, s2]` +
  cùng swing high/low 5 nến, regime HTF null map sang UNCERTAIN,
  `nowMs = candleCloseTs` (đồng hồ xác định, không `Date.now()`).

### Đánh giá theo nến đóng — giới hạn §3.5 (ghi rõ, không giấu)

- Runner gọi evaluator **1 lần / nến đóng** (`isCandleClose=true`,
  `timeToCloseMs=0`). Backtest KHÔNG mô phỏng PRE trong nến (không có
  tick thật intrabar); mỗi nến chỉ đánh giá trạng thái CUỐI nến
  (CONFIRM/CANCEL/WAIT). Báo cáo luôn kèm dòng
  "Backtest đánh giá quyết định tại nến đóng; không mô phỏng PRE trong nến."
- **Hysteresis giữa các nến đóng:** candidate KHÔNG giữ qua nến đóng.
  `DecisionService` xóa candidate ở mỗi lần đóng nến — realtime cũng
  vậy (candidate chỉ tồn tại trong 1 nến). Câu §3.5 "candidate giữ qua
  nến" KHÔNG được implement như giữ trạng thái qua nến — làm vậy sẽ
  LỆCH khỏi realtime và làm TC-36 không thể pass về mặt cấu trúc.
  TC-36 (PR5) xác minh thực nghiệm trên fixture xem đánh giá close-only
  có khớp replay hay không.
- Thứ tự mỗi nến: thoát trước (TC-22, dùng chung hàm thuần
  `exitAtCandleClose` đã tách ra từ runner cũ — hành vi không đổi,
  `runner.test.ts` pin lại), rồi đánh giá quyết định, rồi CONFIRM mở
  lệnh ở giá mở nến sau (TC-21). 1 vị thế tại 1 thời điểm / symbol+TF.
- Gate 7 (rủi ro) không áp trong backtest: evaluator nhận `risk=null` +
  `riskEnforce=false`. Giới hạn ngày / số vị thế tối đa là mối quan tâm
  của realtime/paper, không phải input của backtest.

### Builder chỉ báo — `packages/backtest/src/decision-indicators.ts`

- `DecisionIndicatorBuilder` chạy Indicator Engine thật trên nến lịch
  sử (tăng dần theo từng nến đóng, không look-ahead): EMA 50/200/21/55,
  SuperTrend(10,3), ADX14, RSI14+MA9, MACD(12,26,9), Stoch(14,3,3),
  ATR14, OBV, MFI14, Pivot classic daily, Bollinger(20,2) — cùng def +
  params với realtime. Regime 3 khung qua `detectRegime`; vung
  order-block qua tracker tăng dần (`displacementAtr: 1,5`).
- Mỗi series chỉ tính 1 LẦN trên toàn bộ nến entry
  (`computeIndicatorSeries` — cùng đường commit từng nến như engine
  tăng dần); `snapshotAt(i)` chỉ đọc giá trị tại chỉ số i + cửa sổ
  trượt giới hạn (15/100/200 giá trị cuối). Tối ưu này cho kết quả
  bit-identical với truyền toàn bộ tiền tố (đã kiểm chứng: chạy M5
  trên fixture 45 ngày cho cùng 3 trade, pnlMoney lệnh đầu
  -37,4786212102772 không đổi) và nhanh hơn ~5 lần (33s → ~6s).
- **HTF gộp từ cùng M1** bằng `CandleAggregator` (căn epoch — giống
  Hub), không truyền vào từ ngoài (input `htfCandles` ở thiết kế §3.2
  là hợp đồng tiền-merge với Hub; trong backtest M1 là nguồn sự thật
  duy nhất). Nến HTF chỉ dùng khi đã đóng trước hoặc tại mốc đóng nến
  entry.
- `packages/backtest` thêm phụ thuộc `@goldpulse/regime` +
  `@goldpulse/mtf` (đã cập nhật `package.json` + `pnpm-lock.yaml`).
- **Lệch so với thiết kế (ghi nhận):** `pnpm install` không ghi được
  lockfile trong môi trường này (lỗi EPERM chown trên file tạm của
  pnpm — xem mục PR3 trong handover); 2 dòng lockfile cho deps mới
  được thêm thủ công theo đúng mẫu của các importer khác, symlink
  `node_modules` đã được pnpm tạo trước khi lỗi. CI sẽ là kiểm chứng
  cuối cho lockfile.

### Warm-up HTF và hệ quả thực nghiệm (quan trọng cho PR5)

- `warmupReady` mirror đúng realtime: entry ≥ 200 nến đóng + mỗi
  khung HTF trong ma trận đủ 600 nến đóng (TC-30,
  `HTF_WARMUP_MIN_CLOSED = 600`).
- **Hệ quả đo được trên fixture 45 ngày (65.623 nến M1):** entry M15
  cần 600 nến H4 = 100 ngày M1, fixture chỉ có 270 nến H4 → **0
  CONFIRM, 0 trade** (cả 4.374 nến đều INSUFFICIENT_DATA/WARMUP; điểm
  vẫn tính được, max sell 80,0). Đây là tính chất của engine + độ dài
  fixture, KHÔNG phải bug adapter — builder mirror đúng hành vi
  V11-4b đã merge.
- Entry M5 trên cùng fixture chỉ cần 600 nến H1 = 25 ngày → sau mốc
  7.200 nến M5 có quyết định thật: 5.917 WAIT + 4 NO_TRADE, **3
  CONFIRM → 3 trade** (plan D-63 thật, size 0,09, SL thật,
  pnlMoney -37,48 / +106,70 / -42,80 USD). Toàn bộ pipeline bước 5
  đã được kiểm chứng end-to-end bằng engine thật.
- **Cho PR5 (TC-36):** fixture 1 ngày (1.440 nến M1) KHÔNG đủ warm-up
  cho bất kỳ entry nào có HTF (chỉ 24 nến H1) → parity sẽ vacuously
  đúng (cả 2 đường đều INSUFFICIENT_DATA cả ngày). TC-36 cần fixture
  dài hơn: entry M15 cần ≥ 100 ngày M1; entry M5/M1 dùng được fixture
  45 ngày (warm-up 25 ngày). R3/R6 quyết fixture TC-36 ở PR5 — KHÔNG
  nới lỏng warm-up trong backtest để "lấy" quyết định (làm vậy sẽ lệch
  khỏi realtime và phá tiền đề của TC-36).

### SPEC_MISSING / SIZE_REJECTED — `decision-runner.ts`

- SPEC_MISSING (D-20): vẫn mở lệnh ở mức tín hiệu (điểm, hướng, SL/TP
  theo giá) nhưng `size = null`, `pnlMoney`/`pnlR` = null, `costs` =
  null, pnl theo 1 đơn vị giá; chỉ số tiền trong báo cáo hiện "—" +
  dòng giả định. KHÔNG bịa spec mẫu vào backtest.
- SIZE_REJECTED (size < volumeMin): không mở lệnh, đếm riêng
  (`sizeRejectedCount`) — không phải trade, không vào metrics.
- Trade quyết định mở rộng `BacktestTrade`: + `decisionId` (dạng
  `dec-<symbol>-<closeTs>-<side>` do DecisionService sinh — khác định
  dạng record C2 `symbol|M15|ts|CONFIRM` của `decisionEventId`),
  `planId`, `size`, `pnlMoney`, `pnlR`, `costs`, `sizeMissingReason`.

### K1 3 đoạn qua decision runner

- Mọi lần chạy đều báo cáo K1 3 đoạn (train/validation/OOS) qua hạ
  tầng PR2 (`splitSegments` + `buildThreeSegmentReport`) + chênh lệch
  OOS vs in-sample; không ngưỡng auto-pass/fail. Tỉ lệ chia 3 đoạn
  (60/20/20) ghi cả vào `configFingerprint` và vào dòng giả định —
  xử lý một phần L-02 QC PR2 (phần còn lại: wiring ở bước 9).
- `DecisionBacktestResult` thêm `splitRatios`, `dataFingerprint`,
  `configFingerprint`, `strategyVersion`, `assumptionLines` (gồm dòng
  giới hạn §3.5 + dòng "Không phải khuyến nghị đầu tư.").

### Paper + Journal — `packages/execution` + `apps/desktop`

- **Fee ở lúc đóng (§8.1):** `PositionTracker.close()` nhận thêm
  `CloseCostOptions { costModel, contractSpec }` (chỉ paper truyền
  vào). Giá thoát = `applyExitCost` (slippage + spread/2); fee trừ ở
  lúc đóng; `pnl = pnlMoney(gia vao, gia thoat net) - feePerTrade`;
  `fees = totalCosts` (spread + slippage + fee); `exitPrice` lưu = giá
  thoát net (nhất quán với backtest). Slippage lúc vào lệnh đã nằm
  trong giá khớp của PaperBroker — KHÔNG trừ 2 lần (slippage trong
  breakdown là tổng tròn vòng, dùng để báo cáo; kiểm chứng:
  grossRaw − totalCosts = pnl). Không truyền `costs` (đường cũ/MT5):
  giữ hành vi cũ (pnl gộp, fees 0). TC-20 pin số: slippage 0,10 +
  fee 5 USD, 0,10 lot XAUUSD → slippage 2 USD, fees 7 USD;
  0,03 lot → slippage 0,60 USD, fees 5,60 USD.
- **Journal (§8.2):** `JournalTrade` += `decisionId` + `costs` +
  `followedPlan` (optional, nullable — không vỡ dữ liệu journal cũ);
  bảng `journal_trades` thêm 3 cột bằng ALTER theo mẫu GD8 (không
  migration mới; `ensureExecutionSchema` kiểm `PRAGMA table_info`
  trước, chạy lại an toàn); `execution_intents` thêm cột
  `decision_id` bằng ALTER. Row-mapping map đủ cả 3 cột mới
  (bài học G0 S3) + `costs_json` parse phòng thủ (hỏng → null) +
  `followed_plan` 1/0/NULL → true/false/null. DB cũ đã kiểm chứng
  bằng test với schema cũ thật: thêm cột, dữ liệu cũ nguyên vẹn.
- **`followedPlan` (§8.3):** `checkFollowedPlan` (mới,
  `plan-adherence.ts`) — true khi cả 3 đúng: (a) |fill − plan.entry| /
  plan.entry ≤ 0,5% (cùng số với MT5-17); (b) SL/TP đặt lệnh bằng
  SL/TP plan (sai số 1e-9); (c) volume == plan.size (sau làm tròn theo
  volumeStep). Thiếu 1 → false + lý do trong `note` (vd. "vào lệch
  0,8% so với plan" — định dạng phần trăm dùng dấu phẩy tiếng Việt).
  Không có plan → null (không phải kết luận). `TradePlanLike` là dạng
  rút gọn của TradePlan (entry/sl/tp1/size) để execution không import
  `@goldpulse/decision`.
- **decisionId plumbing:** `ExecutionIntent.decisionId?` (optional) +
  cột `decision_id`; `PositionTracker` giữ decisionId + plan trong
  `fillMeta` (khôi phục sau restart qua `restorePosition` với cùng
  lookup); `ExecutionService` thêm dep `paperFeePerTrade?` (mặc định 0
  — trường nhập ở Paper Settings thuộc bước 9) và
  `getTradePlanByDecisionId?` (engine nối vào decision_events store
  qua `listTradePlansByDecision`); `paperSpecToContractSpec` đổi
  SymbolSpec Paper sang ContractSpec (source "preset",
  verifiedByUser false; quote currency suy từ hậu tố symbol).
- **Khoảng trống đã biết (producer chưa có):** hiện KHÔNG có luồng
  Decision Panel → đặt lệnh (intent chỉ tạo từ alert rules; Decision
  Panel chỉ hiển thị plan, không có nút đặt lệnh). PR3 làm xong toàn
  bộ plumbing dữ liệu (intent → tracker → journal → DB) và defer
  producer (nút "đặt lệnh từ plan" ở Decision Panel) sang bước 9.
  Trước bước 9, `decisionId` chỉ xuất hiện khi intent được gán tay
  (đã kiểm chứng qua service test).
- **Lệch nhỏ đã sửa khi nối:** note "DEMO" (V11-3b) trước đây ghi đè
  `note` của journal — nay nối thêm "— DEMO" để giữ lý do không theo
  plan (§8.3).
- Paper cost spec = paper SymbolSpec (pnl và chi phí dùng cùng
  tickSize/tickValue; KHÔNG dùng spec broker của Hub cho paper).
- D-64 (comment `plans.ts`) KHÔNG làm ở PR3 — thuộc PR4 (scanner).

## PR4 — Scanner + D-64 comment (bước 7)

Nền main `ff36f8f` (sau PR3 merge PR #34). Full suite: **186 file,
1681/1681 pass** (baseline 184 file / 1659 test → +2 file, +22 test,
0 hồi quy). Typecheck root + desktop, ESLint (0 lỗi, 0 warning),
Prettier, Vite build đạt (worker bundle thành chunk riêng
`scanner.worker-*.js` 112.91 kB — không cần sửa `vite.config.ts`).

File: `apps/desktop/src/engine/scanner.ts` (mới, service + logic thuần +
worker handler), `apps/desktop/src/workers/scanner.worker.ts` (mới, vỏ
mỏng nối onmessage), `apps/desktop/src/components/ScannerPanel.tsx`
(mới, dưới DecisionPanel trong tab "Quyết định" — không thêm tab thứ 7),
`apps/desktop/src/engine/scanner.test.ts` (mới, 18 test),
`apps/desktop/src/components/scanner-panel.test.ts` (mới, 4 test),
`apps/desktop/src/components/RightPanel.tsx` (+2 dòng),
`packages/licensing/src/plans.ts` (chỉ comment D-64).

- **Khung vào lệnh M15 cố định** (thiết kế không chốt; M15 là khung vào
  lệnh chuẩn của Decision Engine — V11-4b/TC-36; MTF setup H1 + trend H4
  theo `mtfRequiredTimeframes(15)` = [60, 240]).
- **LỆCH THIẾT KẾ §9.2 — nguồn HTF (quan trọng, R7 kiểm ở QC):**
  thiết kế ghi HTF qua `hub.candles(symbol, 60/240/1440)` (gộp từ M1),
  nhưng Hub chỉ giữ tối đa ~5.000 nến M1 (≈ 3,5 ngày → ~21 nến H4) nên
  warm-up 600 nến H4 không bao giờ đạt — scanner sẽ mãi
  INSUFFICIENT_DATA. Cổng warm-up của realtime (`hub.warmupStatus`)
  đếm kho HTF bền (`state.htf`, nạp từ provider history/seed lúc start
  + tích lũy nến đóng). Scanner dùng **cùng nguồn với realtime**:
  HTF từ `hub.htfCandles(symbol, "H1"/"H4")`, nến entry từ
  `hub.candles(symbol, 15)`. Không nới warm-up, không đổi cổng warm-up.
- **Kiến trúc:** không có `packages/scanner` — logic thuần ở
  `apps/desktop/src/engine/scanner.ts` (types `ScannerRow` /
  `ScannerSweepResult` / `ScannerDataSource`, `parseScanList`,
  `loadScanList`/`saveScanList`, `maxSymbolsForPlan`, `collectScanInput`,
  `scanSymbol`, `runSweepSync`, `handleScannerWorkerMessage`,
  `ScannerService`); worker chỉ là vỏ mỏng import handler từ
  `../engine/scanner.js`. Ranh giới 0-credit là interface
  `ScannerDataSource` (chỉ `candles()`/`htfCandles()` đọc bộ nhớ Hub —
  service không có đường code nào tới provider).
- **Tính toán tái dùng PR3 y nguyên:** `DecisionIndicatorBuilder`
  (`prepare` → `snapshotAt` nến đóng gần nhất) + `createRealScoreFn()`
  + `RealDecisionEvaluator` (adapter PR3, mirror `engine.runDecision`)
  + `createDefaultDecisionConfig("scanner", "Scanner v1.2.0", 0)`
  (createdAt cố định 0 để config đồng nhất). Mỗi mã 1 evaluator mới
  (DecisionService mới — không rò trạng thái qua mã khác); 1 lần đánh
  giá tại nến đóng gần nhất → trạng thái hiện tại (không phát
  PRE/CONFIRM, không mô phỏng PRE trong nến). Spec = null
  (SPEC_MISSING — scanner không đặt lệnh, không hiển thị plan size);
  equity 10.000 / riskPct 0,005 (paper D-2). `volumeKind` từ nến entry
  đầu tiên (CandleAggregator giữ nguyên từ nến M1 đầu bucket).
- **Gating (O-V11-5-4):** panel dùng `canUse("scanner.realtime")`
  có sẵn; service cắt cứng theo maxSymbols (Free 0 / Pro 8 / VIP 10 —
  mã vượt giới hạn ghi vào `skippedSymbols` kèm lý do, không quét lặng
  lẽ). Admin bypass (`entitlement.audit !== null`) → 10 mã/lượt (giới
  hạn hiệu năng TC-35). `canUse("scanner.realtime")` vẫn khóa Free như cũ.
- **Scan list (O-V11-5-3):** localStorage key
  `goldpulse.scanner.scanlist.v1` (JSON, theo mẫu `licenseStore.ts` —
  try/catch, không bao giờ crash); `parseScanList` chuẩn hóa (viết hoa,
  bỏ rỗng/trùng, tối đa 10). Mặc định XAUUSD/XAGUSD/BTCUSDT/ETHUSDT.
  Demo symbols bị bỏ qua (`sourceStates[s].source === "demo"` — nguồn
  UI của store; `sourceFor` là private trên engine, không dùng được).
- **Tự quét:** subscribe bus `candle:close`, chỉ khi 1 nến M15 đóng
  (`(c.ts + 60_000) % (15 * 60_000) === 0`) + chặn 1 lần / bucket M15.
  Không tự quét lúc mount. Mọi truy cập engine trong effect/handler đều
  try/catch (không có engine — test/SSR — panel không crash).
- **Worker:** lỗi/chết → service tạo lại 1 lần + thử lại; vẫn lỗi → trả
  kết quả kèm `error` (UI hiện lỗi, không crash app). Không tạo được
  Worker → chạy đồng bộ (`viaWorker: false`, ghi rõ trên panel).
- **D-64 — ÁP ĐÚNG 3 CHỖ, CHỈ COMMENT, KHÔNG ĐỔI LOGIC:** block comment
  nguyên văn §9.6 phía trên `PLAN_FEATURES` + 1 dòng trên label
  `backtest.live` + 1 dòng trên label `scanner.realtime` trong
  `FEATURE_LABELS` (diff `plans.ts` chỉ có comment — đã kiểm). Dòng khóa
  trên ScannerPanel ghi rõ "Pro Full ($18/tháng)" (không ghi
  "Pro Execution"); panel backtest hiện có không đổi ở PR4 (label
  gating "Pro" theo nghĩa D-64 — R5 rà toàn bộ từ ngữ V11-5 ở bước 9).
- **Số đo thật (test):** TC-35 — 10 mã × 5.000 nến M1 tổng hợp, deps
  thật: **tookMs = 205 ms** (giới hạn 2.000 ms), 2 lượt quét cho cùng
  quyết định + điểm từng mã (xác định). 0 credit — Hub thật +
  ReplayProvider thật (1 ngày XAUUSD) + ledger bật: credit dùng
  trước/sau sweep không đổi, `provider.history` không được gọi thêm.
  Tích hợp thật — fixture 45 ngày, entry M15: INSUFFICIENT_DATA
  (warm-up H4 600 nến không đạt — fixture chỉ có ~270 nến H4; hành vi
  trung thực, KHÔNG nới warm-up). Dữ liệu tổng hợp đủ warm-up (600 H1 +
  600 H4 + 300 M15): điểm thật (buyScore/sellScore không null, hữu hạn),
  quyết định xác định qua 2 lần quét.
- **Điểm mở mang sang bước 9 (không chạm ở PR4):** L-01 QC PR3 (pin số
  trade M5 — 3 trades, pnlMoney −37,48/+106,70/−42,80 — ở PR5); L-02
  QC PR3 (emaOfSeries mirror — backstop TC-36 ở PR5); L-01 PR2 (WF PF
  stddev NaN — clamp ở bước 9); L-02 PR1 (comment panel cũ — PR4 không
  chạm DecisionPanel nên vẫn mở, "next touch").
- **Chưa kiểm được ở PR4 (ghi rõ):** panel chưa eye-check trên app thật
  (chỉ render SSR trong test); sweep qua Worker thật trên trình duyệt
  chưa chạy (worker chỉ kiểm qua handler thuần trong Node + Vite build
  bundle thành công); tự quét khi nến M15 đóng chưa kiểm trên app thật
  (chỉ kiểm logic bucket bằng code). Cả 3 chờ hand-check / QC trên bản
  build sau merge.

## Còn bổ sung ở bước 9

TC-36 parity (§7 — xem lưu ý fixture ở mục PR3 trên),
BacktestPanel v2 (§10.1), hộp giả định đầy đủ trên panel/CSV + wiring
report-store vào DesktopStorage, JournalTab cột mới (Fee / Theo plan /
Quyết định), trường fee Paper Settings, producer đặt lệnh từ plan ở
Decision Panel (decisionId flow).
