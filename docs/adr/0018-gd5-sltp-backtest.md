# ADR-0018 — GĐ5: SL/TP theo ATR (FR-17) + Backtest + xuất CSV (FR-18)

Ngày: 2026-11-30 · Trạng thái: Chấp nhận · Phạm vi:

- `packages/alerts/src/sltp.ts` (mới), `presets.ts` (dùng chung hệ số),
  `apps/desktop/src/components/AlertDialog.tsx` (hiển thị gợi ý SL/TP)
- `packages/backtest/src/runner.ts` (runner thật thay stub GĐ0),
  `values.ts` (mới), `csv.ts` (mới), `index.ts`, `package.json`
- `apps/desktop/src/components/BacktestPanel.tsx` (mới),
  `store.ts` + `components/RightPanel.tsx` + `i18n.ts` (thêm tab Backtest)
- Tài liệu thiết kế: mục 3 (FR-17, FR-18), mục 7 (ATR), mục 8, mục 9
  (màn hình 6), mục 10, mục 11 (tiêu chí GĐ5)

> **Không phải khuyến nghị đầu tư.** Mọi gợi ý SL/TP và mọi kết quả
> backtest chỉ là tham khảo. v1.0 chỉ phân tích + cảnh báo, KHÔNG đặt
> lệnh thật.

## 1. Bối cảnh

GĐ5 yêu cầu FR-17 (mỗi cảnh báo mua/bán kèm gợi ý SL/TP theo ATR, chỉ
tham khảo) và FR-18 (backtest quy tắc trên dữ liệu lịch sử, xuất CSV),
với tiêu chí xong ghi ở mục 11: "Kết quả backtest khớp tính tay trên
1 bộ mẫu nhỏ" (cũng là ghi chú trong stub GĐ0 của
`packages/backtest/src/runner.ts`).

## 2. Quyết định

### 2.1 SL/TP theo ATR — FR-17

- Module thuần `packages/alerts/src/sltp.ts` (chạy Node, không import
  React/Tauri): hằng số dùng chung `DEFAULT_SL_ATR = 1,5`,
  `DEFAULT_TP_ATR = 3,0`, `SLTP_ATR_PERIOD = 14`.
- ATR dùng là **ATR(14)** của `packages/indicators` (Wilder RMA,
  warmup 15 nến) — cùng ATR mà preset GĐ4, evaluator (`"atr"`) và
  desktop (`indicatorSnapshot().atr14`) đang dùng.
- Công thức: BUY — `SL = giá vào − 1,5×ATR`, `TP = giá vào + 3×ATR`;
  SELL ngược lại. Tỷ lệ R:R mặc định = 2:1.
- `riskHintMultipliers(rule)`: lấy hệ số từ `rule.riskHint` nếu có,
  nếu không dùng mặc định. **Preset GĐ4 không còn hard-code 1,5/3,0**
  trong `presets.ts` mà dùng chung hai hằng số này — một chỗ đổi thì
  preset, dialog và backtest cùng đổi.
- `suggestSlTp()` trả `null` (không đưa ra con số) khi chưa có ATR hợp
  lệ (null, ≤ 0, không hữu hạn — vd. chưa đủ 15 nến warmup); throw
  `RangeError` khi giá vào hoặc hệ số không hợp lệ.
- Dialog tạo cảnh báo (`AlertDialog.tsx`) hiển thị gợi ý SL/TP tính
  được (preset xu hướng: hệ số từ `rule.riskHint`, giá vào = giá tick
  hiện tại; preset giá: hệ số mặc định, giá vào = giá mục tiêu) kèm
  chữ "chỉ tham khảo"; chưa có ATR thì hiện ghi chú "Chưa đủ dữ liệu
  ATR(14) để gợi ý SL/TP." thay vì đưa số giả. ATR tính trực tiếp từ
  nến của Hub (`computeIndicatorSeries` với def `"atr"`) nên hiện được
  ngay cả khi tạo rule đầu tiên cho mã/khung đó. Mọi thông báo mang
  dòng "Không phải khuyến nghị đầu tư."

### 2.2 Backtest thật — FR-18

- `BacktestRunner` (class cùng tên thay `BacktestRunnerStub` GĐ0) giữ
  nguyên interface `BacktestConfig` / `BacktestResult` /
  `BacktestTrade` đã có, chỉ mở rộng:
  - `BacktestConfig` thêm `candles: Candle[]` (bắt buộc — nến M1 lịch
    sử, lấy từ `MemoryReplayProvider.history()` /
    `ReplayProvider.history()` theo mục 10: test cảnh báo bắt buộc
    dùng replay; runner không đọc file trực tiếp nên chạy được cả
    trong browser) và `slAtr?` / `tpAtr?` (ghi đè hệ số; mặc định
    `rule.riskHint ?? 1,5/3,0`).
  - `BacktestResult` thêm `preCount`, `confirmedCount`,
    `cancelledCount` (số sự kiện PRE / CONFIRMED / CANCELLED của
    AlertEngine trong đợt chạy).
  - `BacktestTrade` thêm `side?`, `exitReason?` (`"SL" | "TP" |
"END"`), `stopLoss?`, `takeProfit?` (mức SL/TP của lệnh đó).
- Runner chạy rule qua **AlertEngine thật** (không mô phỏng riêng
  logic rule), với `BacktestValuesProvider` (`values.ts`) tính chỉ báo
  tăng dần y hệt `AlertValuesProvider` của desktop.
- **Không look-ahead**: mỗi tick chỉ thấy dữ liệu tới thời điểm đó
  (các nến đã đóng + nến đang chạy ở dạng partial `closed: false`;
  `IndicatorEngine.advance()` chỉ commit nến đã đóng).
- **Tick mô phỏng**: 4 tick/nến theo thứ tự open, high, low, close,
  trải đều trong nến (+0/+25%/+50%/+75% độ dài nến) — giống
  `ohlcTicks` của `MemoryReplayProvider`. Nhờ đó AlertEngine đo được
  độ ổn định ≥ 3 giây và ≥ 3 tick để PRE (1 tick/nến thì không bao giờ
  PRE, xem ADR-0015 mục 7). Khung của rule ≠ M1: gộp nến M1 thành
  khung đó bằng `CandleAggregator` trước khi mô phỏng.
- **Vào lệnh**: tại CONFIRM của rule, giá = giá đóng của nến xác
  nhận, `entryTs` = thời điểm đóng nến. Chỉ 1 vị thế mở tại 1 thời
  điểm (không thêm lệnh); CONFIRM trong lúc đã có vị thế vẫn đếm vào
  `confirmedCount` nhưng không mở thêm lệnh.
- **Thoát lệnh** (quy ước, kiểm tra theo thứ tự dưới đây trên từng
  tick sau khi vào):
  1. Chạm SL → thoát **tại mức SL**, lý do `"SL"`;
  2. Chạm TP → thoát **tại mức TP**, lý do `"TP"`;
  3. Hết khoảng chạy → thoát theo giá đóng nến cuối, lý do `"END"`.

  SL/TP lấy từ ATR(14) **tại thời điểm vào lệnh**, tính bằng
  `suggestSlTp` dùng chung của FR-17 (không tính lại ATR sau đó).
  Trong cùng 1 tick, thứ tự tick O→H→L→C quyết định chạm mức nào
  trước trong nến đó. Chưa đủ warmup ATR(14) lúc vào → lệnh không có
  SL/TP, chỉ thoát ở cuối khoảng chạy (`"END"`).
  Chưa hỗ trợ thoát theo rule ngược (chỉ chạy 1 rule/đợt) — ghi ở
  mục 5.

- **Gate thị trường** (tạm dừng / thiếu dữ liệu / đóng cửa cuối tuần)
  của AlertEngine live KHÔNG áp dụng ở backtest: backtest chạy trên
  nến lịch sử đã có sẵn. Nến `missing` vẫn bị loại trước khi chạy
  (giống gate live: nến thiếu thì reset lặng, không bắn cảnh báo giả).
- **Chỉ số** (`computeMetrics`, thuần, test độc lập):
  - `winRate` = số trade lãi / tổng trade (0 khi không có trade).
  - `profitFactor` = tổng lãi / tổng lỗ; = 0 khi không có trade;
    = `Infinity` khi có lãi mà không có trade lỗ nào.
  - `maxDrawdown` = mức giảm lớn nhất từ đỉnh xuống đáy của đường
    vốn cộng dồn **theo giá đóng** (đơn vị giá, ≥ 0; chưa tính
    drawdown trong nến).
  - PnL tính theo 1 đơn vị, đơn vị giá; BUY: `exit − entry`, SELL:
    `entry − exit`.

### 2.3 Xuất CSV — FR-18

- Hàm thuần `toCSV(result, ruleName?)` (`csv.ts`, chạy Node +
  browser): khối tóm tắt 2 cột `metric,value` (rule, total_trades,
  win_rate, profit_factor, max_drawdown, pre_count, confirmed_count,
  cancelled_count, note), 1 dòng trống, rồi bảng trade
  (`entry_ts,exit_ts,entry_price,exit_price,pnl,side,exit_reason,stop_loss,take_profit`;
  ts = epoch ms). Số giữ nguyên độ chính xác đầy đủ (`String(n)`) để
  đọc lại khớp kết quả; `profit_factor = Infinity` ghi đúng chữ
  `Infinity`. Dòng `note` mang disclaimer bắt buộc "Không phải khuyến
  nghị đầu tư." Tên rule chứa dấu phay/ngoặc kép được escape đúng CSV.

### 2.4 Giao diện desktop

- Tab **Backtest** mới ở RightPanel (thêm `"backtest"` vào `RightTab`
  trong `store.ts`; không đổi 3 tab cũ): chọn quy tắc (cảnh báo đã tạo
  hoặc preset mẫu "Xu hướng + Động lượng" của mã/khung đang mở), chọn
  khoảng thời gian (mặc định toàn bộ dữ liệu mẫu), nút chạy, bảng kết
  quả (số lệnh, tỷ lệ thắng, profit factor — `∞` khi không có lệnh
  lỗ, drawdown tối đa, PRE/Xác nhận/Hủy), bảng lệnh (tối đa 100 dòng
  hiện, tải CSV để xem đủ), nút **Tải CSV**, ghi chú "Dữ liệu mẫu
  (demo)" + disclaimer. Nhãn tiếng Việt + tiếng Anh (i18n `backtest.*`,
  `panel.backtest`).
- Chỉ chạy trên dữ liệu mẫu demo (`loadDemoCandles`, 1 ngày XAUUSD
  M1); chưa nối dữ liệu live. Chạy mất ~1 giây cho 1 ngày M1 (nút hiện
  "Đang chạy…" trong lúc chạy).

## 3. Kiểm chứng bằng tính tay (tiêu chí GĐ5)

Bộ mẫu 24 nến M1 trong `packages/backtest/src/runner.test.ts`
(đọc comment đầu test để xem toàn bộ phép tính tay): giá tăng 90→102
rồi lên 112, xuống 99; mọi nến có `h = c + 2, l = c − 2` nên True
Range luôn = 4 và ATR(14) = 4,00 từ nến 15. Rule BUY `price >= 100`,
M1, lead 60s (hiệu dụng 30s), stability 3s, cooldown 1 nến.

Kết quả tính tay — khớp với runner, assert trong test:

|                                                    | Tính tay                                                                                   | Runner |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------ |
| Trade 1                                            | Vào 102 (đóng nến 15), SL 96 / TP 114, thoát TP 114 ở tick high nến 20 (+15s), lãi **+12** | Khớp   |
| Trade 2                                            | Vào 110 (đóng nến 21), SL 104 / TP 122, thoát SL 104 ở tick low nến 23 (+30s), lỗ **−6**   | Khớp   |
| totalTrades / winRate / profitFactor / maxDrawdown | 2 / 0,5 / 2 / 6                                                                            | Khớp   |
| PRE / CONFIRMED / CANCELLED                        | 4 / 4 / 0                                                                                  | Khớp   |

Nến 0–14 không có PRE/CONFIRM nào (nến 10–14 luôn có 1 tick low
< 100 phá độ ổn định) — cũng assert qua số đếm. Cùng bộ mẫu chạy qua
cả `MemoryReplayProvider.history()` và `ReplayProvider` (file CSV
tạm) cho cùng kết quả. Thêm test SELL (`price <= 99`): vào 90 ở đóng
nến 0, chưa có ATR nên không SL/TP, thoát END ở giá đóng nến cuối 99,
PnL −9, PRE/CONFIRMED = 4/4.

## 4. Số liệu thật trên dữ liệu mẫu

Dữ liệu: `fixtures/xauusd_m1_1day.csv` (cũng là dữ liệu demo của app),
XAUUSD M1, 1440 nến, 27/11/2026 00:00–23:59 UTC, chạy qua
`ReplayProvider` + runner thật (đo ngày 2026-11-30, không chỉnh sửa):

| Quy tắc                                                              | Số lệnh | Win rate | Profit factor | Max DD | PRE / CONF / CANC |
| -------------------------------------------------------------------- | ------- | -------- | ------------- | ------ | ----------------- |
| Preset BUY M1 "Xu hướng + Động lượng"                                | 0       | 0        | 0             | 0      | 0 / 0 / 0         |
| Preset SELL M1 "Xu hướng + Động lượng"                               | 0       | 0        | 0             | 0      | 0 / 0 / 0         |
| EMA fast>slow + SuperTrend↑ + ADX>20 (preset bỏ điều kiện RSI cross) | 50      | 0,32     | 0,9257        | 33,68  | 232 / 232 / 0     |
| RSI > 50                                                             | 56      | 0,3393   | 1,0008        | 28,21  | 335 / 335 / 0     |

Số 0 của preset là trung thực, không phải lỗi runner: chẩn đoán từng
điều kiện riêng trên cùng dữ liệu cho thấy EMA fast>slow bắn 405 lần,
SuperTrend↑ 681 lần, ADX>20 384 lần, EMA+SuperTrend+ADX cùng thỏa 232
lần — nhưng **RSI cắt lên MA chỉ xảy ra đúng 1 lần trong cả ngày
demo** (và lần đó không trùng lúc 3 điều kiện kia cùng thỏa), còn
**RSI cắt xuống MA không xảy ra lần nào**, nên AND 4 điều kiện không
bao giờ đủ ổn định 1 nến để PRE. Demo là random walk
mẫu (không phải giá thật), 1 ngày mẫu quá ngắn để kết luận về preset.
Không chỉnh số liệu, không nới điều kiện để "có lệnh cho đẹp".

## 5. Giới hạn / việc chưa làm

- Chỉ chạy trên dữ liệu mẫu / replay (demo 1 ngày XAUUSD M1); chưa
  nối dữ liệu live, chưa có chọn nguồn dữ liệu cho backtest.
- Chưa có phí giao dịch / trượt giá; PnL theo 1 đơn vị, đơn vị giá.
- Chưa thoát theo rule ngược (chỉ chạy 1 rule/đợt); chưa thoát khi
  tín hiệu bị hủy (CANCEL) — vị thế giữ tới SL/TP hoặc cuối khoảng.
- Max drawdown tính theo giá đóng, chưa tính drawdown trong nến.
- Một đợt chạy 1 ngày M1 mất ~1 giây (mỗi tick refresh lại toàn bộ
  mảng nến cho `advance()`); chưa tối ưu.
- Chưa có nút "Thử trên 30 ngày qua" trong dialog tạo cảnh báo như
  mục 9 gợi ý (chỉ có màn Backtest riêng).
- `BacktestRunnerStub` GĐ0 đã bỏ (chỉ `runner.test.ts` cũ dùng tới,
  đã viết lại test đó).
