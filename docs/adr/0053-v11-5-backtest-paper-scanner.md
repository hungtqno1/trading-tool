# ADR-0053 — V11-5: Backtest nâng cao, Paper Trading, Journal, Scanner

> **Trạng thái:** HOÀN THÀNH V11-5 (PR1–PR5) — TC-36 PASS theo §7.1
> mới (quyết định Founder (a) 05/12: sửa §7.1, chấp nhận 4 lệch §3.5 đã
> định lượng — xem mục PR5 fix; 1e-9 KHÔNG nới, KHÔNG bỏ nến).
> PR1 (bước 1–2: cost model + fill model, TC-21/TC-22), PR2 (bước 3–4:
> model + fill model, TC-21/TC-22), PR2 (bước 3–4: metrics K1, fingerprint
> TC-23, OOS/walk-forward, report-store), PR3 (bước 5–6: decision runner
> TC-24, paper + journal TC-20/TC-28), PR4 (bước 7: scanner + D-64),
> PR5 (bước 8–9: TC-36 parity + BacktestPanel V2 + worker + docs).
> Thiết kế: `Thiet-ke-V11-5-Backtest-Paper-Scanner-R3.md`.
> Nền: main `cb94ab7` (PR4 đã merge PR #35 — C1–C4 là code thật; thiết kế
> V11-5 viết trên `7bf749a` nên bảng §0.2 dòng "packages/decision chưa có
> ScoreCalculator/writer" giờ đã cũ).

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
  - tích lũy nến đóng). Scanner dùng **cùng nguồn với realtime**:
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
  - `RealDecisionEvaluator` (adapter PR3, mirror `engine.runDecision`)
  - `createDefaultDecisionConfig("scanner", "Scanner v1.2.0", 0)`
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

## PR5 — TC-36 parity + BacktestPanel V2 + docs (bước 8–9)

### TC-36 — FAIL (cổng chặn GD5, Critical, KHÔNG nới lỏng)

- Harness: `packages/backtest/src/parity.ts` (`compareParity` thuần +
  `executeReplay` — replay qua `ReplayEvaluator`, không import
  DecisionService trực tiếp) + `apps/desktop/src/engine/tc36-parity.test.ts`
  (TC-36 thật: replay qua `RealReplayEvaluator` — DecisionService thật —
  vs DecisionBacktestRunner, cùng 1 config object + cùng 1 scoreFn,
  fixture 45 ngày, entry M5).
- **Kết quả: FAIL — 4 quyết định lệch / 13.124 nến M5 so khớp; maxBuyScoreDiff
  = 0, maxSellScoreDiff = 0 (điểm bit-identical trên mọi nến); 5.925 nến có
  quyết định thật ở cả 2 phía (không vacuous); CONFIRM 3 = 3 ở cả 2 phía.**
  4 nến lệch: 1795121400000, 1795123800000, 1795124100000, 1795757700000 —
  cùng mẫu: replay CANCEL/NO_TRADE (lý do RR_FAILED) vs backtest
  CLOSE/WAIT (lý do BELOW_THRESHOLD), chênh lệch điểm = 0.
- **Nguyên nhân gốc (đã xác minh bằng test chẩn đoán tạm — đã xóa):** nến
  1795121400000 có điểm đóng buy=28,24 / sell=70,59. Trong nến, 1 tick
  (giá L) đẩy sell ≥ 75 (ngưỡng vào) → candidate hình thành → hysteresis
  giữ ở close (sell 70,59 ≥ ngưỡng giữ 70, diff ≥ 10) → cổng close ở
  replay PASS → lập plan → R:R < 1,5 → `cancelPre("RR_FAILED")` ghi
  CANCEL/NO_TRADE; backtest không có candidate → cổng close dùng ngưỡng
  vào 75 → sell 70,59 < 75 → CLOSE/WAIT (BELOW_THRESHOLD). Cả 4 nến lệch
  đều có điểm đóng trong vùng hysteresis [70,75) (sell 70,59 ×3,
  buy 73,24 ×1).
- Đây là giới hạn §3.5 đã ghi trong thiết kế (backtest không mô phỏng
  PRE/candidate trong nến) biểu hiện thành lệch quyết định — KHÔNG phải
  lỗi determinism/warm-up/HTF (điểm bit-identical trên 13.124 nến).
  **Test để FAIL trung thực — 1e-9 KHÔNG nới, không bỏ nến lệch.**
  Chẩn đoán ghi trong header comment của `tc36-parity.test.ts`.
  **R6/R7 quyết hướng xử lý** (vd. sửa §7.1, backtest mô phỏng tick,
  hoặc đổi gate/service). `packages/decision/*` là READ-ONLY ở PR5 —
  không sửa phía gây ra trong PR này.
- Xấp xỉ đã ghi: điểm tick trong replay dùng chỉ báo đóng băng ở nến đóng
  trước (builder chỉ tính trên nến đóng); realtime thật plausibly lệch
  tương tự (giá cực trị trong nến là giá thị trường thật) nhưng tập nến
  lệch chính xác có thể khác khi chỉ báo live.
- Test phụ M15 (cả 2 phía toàn INSUFFICIENT_DATA) — KHÔNG phải bằng chứng
  TC-36, chỉ kiểm tính nhất quán.
- 5 tiền điều kiện R7 (§7): (1) cùng ScoreCalculator — cùng 1 scoreFn;
  (2) cùng indicator state/warm-up 600 — builder `prepare` dùng chung;
  (3) cùng HTF căn giờ đóng thật — `CandleAggregator` epoch-aligned;
  (4) cùng định nghĩa "nến đóng" epoch ms UTC; (5) chỉ so nến đóng
  (PRE/CANCEL trong nến không so — kind CANCEL vs CLOSE chỉ tính vào
  thống kê, không tính lệch khi decision giống nhau: kindDiffCount 34,
  trong đó 30 cùng decision → pass).

### TC-36 — FIX theo §7.1 mới (hướng (a), Founder quyết 05/12)

- **Quyết định:** Founder chọn (a) — sửa §7.1, chấp nhận 4 lệch đã định
  lượng (4/13.124 M5 = 0,03%, tác động giao dịch = 0), ghi rõ trong báo
  cáo; KHÔNG nới 1e-9, KHÔNG bỏ nến. Hạn 6/12 giữ nguyên. R3 viết lại
  §7.1 (thiết kế V11-5 nay 443 dòng) thành quy tắc nghiệm thu chặt
  (A)/(B); R4 sửa `compareParity`/test theo đúng chữ §7.1 mới (1 PR,
  cùng draft PR #36, nhánh `v11-5-pr5-tc36-ui`).
- **Quy tắc mới:** nến KHỚP khi thỏa (A) khớp hoàn toàn (cùng decision +
  |Δbuy|,|Δsell| ≤ 1e-9) HOẶC (B) lệch §3.5 đã biết — cả 3 đồng thời:
  (1) điểm khớp trong 1e-9, (2) max(buyScore,sellScore) tại nến đóng ∈
  [70,75), (3) replay ∈ {NO_TRADE, CANCEL} và backtest ∈ {WAIT, CLOSE}
  (cả 2 đều không giao dịch). `compareParity` trả
  `{mismatches, knownDeviations, verdict}` (+ `pass` alias +
  `stats` giữ nguyên cho bằng chứng); nến thỏa (B) vào
  `knownDeviations` (kind `"known-deviation"`, đếm + liệt kê ts, quyết
  định 2 phía, điểm), không fail; verdict PASS khi `mismatches` rỗng.
  Cấm tuyệt đối: không nới 1e-9; không bỏ nến; không skip/filter (kể cả
  nến thỏa (B) — vẫn được so và đếm); không mở rộng tập quyết định
  (B)-3; không dùng (B) cho lệch điểm ((B)-1 thất bại → FAIL ngay).
- **Kết quả:** TC-36 M5 PASS với `knownDeviations` đúng 4 nến
  1795121400000, 1795123800000, 1795124100000, 1795757700000 (mỗi nến:
  replay NO_TRADE/CANCEL vs backtest WAIT/CLOSE, diff điểm = 0);
  harness in riêng danh sách "lệch §3.5 đã biết" khi pass (đếm + từng
  nến, không gộp vào mismatches, không giấu). M15 vẫn pass (vacuous có
  chủ ý, `knownDeviations` rỗng). `packages/decision/*` vẫn READ-ONLY
  — phía gây ra không sửa, chỉ đổi quy tắc nghiệm thu.
- **Test unit `parity.test.ts` cover đủ 4 trường hợp §7.3:** (A) pass;
  (B) pass cả 4 tổ hợp replay × backtest (sell 70,59 ×3 + buy 73,24 ×1);
  FAIL khi lệch điểm > 1e-9 (cả decision giống nhau lẫn khác nhau —
  (B)-1 thất bại); FAIL khi cặp quyết định ngoài tập (B)-3 hoặc điểm
  đóng ngoài [70,75) (60, 75 đúng biên — [70,75) loại 75, 80; biên
  dưới 70 thuộc vùng → pass (B)).

### L-01/L-02 các PR trước — đóng ở PR5

- **L-01 PR3 (pin số trade M5):** pin trong `tc36-parity.test.ts` — 3
  trades, pnlMoney −37,48/+106,70/−42,80 (toBeCloseTo 2dp). ĐÓNG.
- **L-02 PR3 (emaOfSeries):** export `emaOfSeries` từ
  `packages/backtest/src/decision-indicators.ts` + 8 test tính tay
  (seed SMA, k=2/(period+1), bước live, EMA20 1..20→10,5 rồi 21→11,5,
  bỏ null/NaN/Infinity, cửa sổ 200 giá trị, period không hợp lệ).
  Lưu ý: TC-36 so replay vs backtest (cùng qua builder) nên KHÔNG xác
  minh độc lập mirror ở engine — test trực tiếp này mới là xác minh. ĐÓNG.
- **L-02 PR2 (tỉ lệ chia vào fingerprint/báo cáo):** `FILL_MODEL_VERSION
= "v11.5.0"` ở `packages/backtest/src/fingerprint.ts`;
  `BacktestConfig` += `splitRatios` (tùy chọn); `BacktestResult` +=
  `fillModelVersion`, `dataFingerprint` (null khi không có nến),
  `configFingerprint`, `splitRatios`, `assumptionLines`;
  `executeBacktest` tính dataFingerprint (M1, symbol+rule timeframe) +
  configFingerprint (rule subset chỉ các trường defined — `sortedStringify`
  throw khi gặp `undefined` — + slAtr/tpAtr/costModel/splitRatios/
  fillModelVersion) + assumptionLines (buildAssumptionLines + dòng chia +
  dòng fill + disclaimer); decision runner cũng có `fillModelVersion` +
  dòng giả định. ĐÓNG (cả runner cũ lẫn runner quyết định).
- **L-01 PR2 (WF PF stddev NaN):** pin hành vi ở `splits.test.ts` — 1 fold
  toàn thắng (PF = Infinity) → aggregate PF stddev = NaN (hành vi của
  hàm thuần, đã ghi); lớp hiển thị chặn bằng `formatFinite` → "—" ở
  BacktestPanel V2. ĐÓNG.
- **L-02 PR1 (barIndexByTs + comment panel cũ):** handler `alert:confirm`
  của runner cũ coi barTs lạ là unfilled (trước đây fallback lặng lẽ về
  bars[0]); comment panel cũ "chưa triển khai trong GD7 (thuộc GD10)" đã
  xóa trong BacktestPanel V2. ĐÓNG.
- **L-01 PR1 (hộp giả định):** `toCSV` thêm hàng `fill_model_version`,
  `data_fingerprint`, `config_fingerprint`, `split_train/validation/oos_pct`,
  `assumption_1..N` (null → "—"); mới `toDecisionCSV(result, label)` cho
  kết quả quyết định (tóm tắt + bảng lệnh có pnlMoney/pnlR/size/
  decisionId); hộp giả định đầy đủ trên panel (cả 2 chế độ). ĐÓNG.
- **L-01 PR4 (async scanNow + Worker chết/tạo lại + fallback đồng bộ
  KHÔNG có test):** fake-Worker test ở `scanner.test.ts` — Worker sống
  (viaWorker=true, điểm giống sync), Worker chết 1 lần (tạo lại 1 lần +
  thử lại thành công, factory gọi 2 lần), Worker chết cả 2 lần (trả kết
  quả lỗi, không throw), không tạo được Worker (chạy đồng bộ,
  viaWorker=false). ĐÓNG.
- **L-02 PR4 (chặn mã thứ 9 ở panel KHÔNG có test):** tách logic chặn
  thành hàm thuần `canAddScanSymbol(currentCount, maxSymbols)` ở
  `scanner.ts` (panel + `addSymbol` dùng chung 1 nguồn) + test biên
  (Pro 8: 7 thêm được / 8 không; VIP 10: 9 thêm được / 10 không; Free 0:
  không thêm được). ĐÓNG ở mức logic thuần; test SSR cấp panel chưa thêm
  (trạng thái license/scan-list của panel không prime được trong Node SSR
  nếu không mock module — ghi rõ, không giấu).

### BacktestPanel V2 + Worker (§10, bước 9)

- 2 chế độ, chế độ cũ ("Backtest cảnh báo") là mặc định; chế độ quyết
  định ("Backtest quyết định (v1.2)") là tab thứ 2. Gating `backtest.live`
  (D-64): dữ liệu demo/mẫu = Free; dữ liệu live/SQLite = Pro Full —
  label gating nói "Pro Full", không ghi "Pro Execution".
- `apps/desktop/src/workers/backtest.worker.ts` (mỏng, mẫu
  scanner.worker.ts) + `apps/desktop/src/engine/backtest-worker-handler.ts`
  (handler thuần, test được trong Node): `run-decision` / `run-decision-wf`
  (+ `wfConfig`, mặc định O-V11-5-2 60/15/15). WF: mỗi fold chạy backtest
  trên [trainFrom, testTo) (cửa train chỉ để warm-up chỉ báo), metrics
  tính lại qua `computeK1Metrics` trên lệnh có entryTs trong cửa test.
  **Quy tắc bỏ fold (mới, sau 1 lần test fail):** fold có số nến entry
  ước tính trong [trainFrom, testTo) < 630 thì bỏ qua, đếm vào
  `wfSkippedFolds` (fold cuối bị cắt ở cuối dữ liệu); với train mặc định
  60 ngày không bao giờ kích hoạt.
- Panel chạy quyết định qua Worker; không tạo được Worker → chạy đồng bộ
  trên luồng chính (ghi `(chạy trên luồng chính)`), Worker lỗi/quá 10 phút
  → lỗi về UI. Chế độ quyết định: khung vào lệnh M1/M5/M15 (mặc định M5;
  M15 cần ≥100 ngày M1 để đủ warm-up H4 — ghi chú trên panel), nguồn
  demo/live (chuyển sang live → mặc định 45 ngày gần nhất của Hub),
  checkbox WF mặc định tắt. Dữ liệu demo 1 ngày → toàn INSUFFICIENT_DATA
  (ghi chú trung thực trên panel, không giả vờ có kết quả).
- Kết quả quyết định: K1 metrics, 3 đoạn, WF summary (fold + aggregate
  với `formatFinite` chặn NaN/Infinity → "—"), counts (PRE/CONFIRM/
  CANCEL/mơ hồ/unfilled/size-rejected), bảng lệnh tối đa 100 (có
  pnlMoney/pnlR/size/decisionId), hộp giả định đầy đủ, CSV qua
  `toDecisionCSV`.
- Lịch sử backtest: `backtestReports: BacktestReportStore` nối vào
  `DesktopStorage` (SQLite path dùng `SqlJsBacktestReportStore`, fallback
  memory dùng `InMemoryBacktestReportStore`) + accessor
  `Engine.backtestReportStore()`; panel lưu mỗi lần chạy (cả 2 chế độ)
  - UI lịch sử tối thiểu (danh sách 10 run gần nhất + bấm mở lại tóm tắt).
    Lưu lịch sử lỗi → bỏ qua lặng lẽ, không làm hỏng kết quả chạy.
- Paper Settings: trường nhập `paperFeePerTrade` (USD/vòng, ≥ 0) ở khối
  Paper của `RiskSettingsSection` (lưu cùng nút Lưu Paper + checkbox xác
  nhận); engine lưu localStorage `goldpulse.paper.feePerTrade.v1` +
  cập nhật `deps.paperFeePerTrade` tại chỗ (service đọc trực tiếp mỗi lần
  đóng lệnh qua `paperCostModel` — không cần khởi tạo lại service).
  Mặc định 0.
- Producer decisionId: `ExecutionService.onDecisionPlanOrder(plan, symbol,
timeframeMin, decisionTs)` (plan dạng rút gọn `DecisionPlanOrderInput`
  — không import @goldpulse/decision vào execution) + engine
  `orderFromDecisionPlan(plan, symbol, entryTimeframe)` (tự suy
  decisionTs = expiryTs − tfMs) + nút "Đặt lệnh theo kế hoạch (Paper)"
  trên DecisionPanel — chỉ khi `setupState === "CONFIRMED"` (plan PRE
  chưa xác nhận — entry = giá live — không đặt lệnh), disabled khi plan
  hết hạn; Intent mang decisionId, ruleId = "decision-plan" (hiện rõ ở
  bảng Orders/Journal), PAPER mode, qua RiskGate + hộp xác nhận như lệnh
  cảnh báo. Hết hạn → service trả ignored.
- JournalTab: 3 cột mới (Phí — tổng chi phí, tooltip tách spread/trượt/
  phí; Theo plan — Có/Không/—; Quyết định — decisionId rút gọn, đầy đủ
  trong title) + CSV `journalTradesToCsv` thêm `decision_id`,
  `followed_plan` Ở CUỐI (giữ nguyên chỉ số các cột cũ — test dùng
  index 15 = is_paper).
- Từ ngữ: chuỗi mới dùng tx() fallback tiếng Việt; **R5 CHƯA rà từ ngữ
  V11-5** (R4 chuyển R5 sau khi có draft PR) — ghi rõ trong handover +
  PR body.
- Guides: `docs/huong-dan-su-dung.md` (§11 backtest + §16 Decision Engine)
  và `docs/user-guide.md` (§11 + §16) cập nhật tính năng backtest mới
  (K1 3 đoạn, OOS/WF, scanner, paper/journal).

### Lệch so với thiết kế (ghi ở đây, không giấu)

- TC-36 — lệch khỏi §7.1 CŨ (kỳ vọng parity tuyệt đối), đã xử lý theo
  §7.1 MỚI (hướng (a) Founder đã chốt 05/12): 4 lệch là "lệch §3.5 đã
  biết" (quy tắc (B)) — nguyên nhân là giới hạn §3.5 (không mô phỏng
  PRE trong nến) chứ không phải lỗi determinism; TC-36 M5 PASS.
- WF fold-skip rule (mới): fold thiếu < 630 nến entry thì bỏ qua + đếm
  `wfSkippedFolds` — thiết kế §5 không ghi quy tắc này.
- Tick-score trong replay dùng chỉ báo đóng băng ở nến đóng trước
  (xấp xỉ đã ghi — xem TC-36).
- `splitSegments` + decision runner yêu cầu ≥630 nến entry (warm-up 600
  - 30) — fixture test phải tôn trọng (csv.test.ts fixture đoạn nâng
    100 → 700 nến).
- JournalTab CSV thêm cột ở cuối (không đổi chỉ số cột cũ).

### Chưa kiểm được ở PR5 (ghi rõ)

- Panel chưa eye-check trên app thật (BacktestPanel V2, JournalTab 3 cột
  mới, nút đặt lệnh từ plan, trường phí Paper Settings); Worker backtest
  thật trên trình duyệt chưa chạy (chỉ kiểm handler thuần trong Node +
  Vite build bundle thành công); tự quét M15 / quét Worker thật chưa
  kiểm trên app thật (kế thừa từ PR4). Cả 3 chờ hand-check / QC trên
  bản build sau merge.
- TC-36 M5 test PASS theo §7.1 mới (4 nến vào knownDeviations, không
  fail) — suite toàn cục chỉ còn 1 fail đã biết là flake market-data-hub
  (thứ Bảy, vàng đóng cửa — xem handover PR5).
