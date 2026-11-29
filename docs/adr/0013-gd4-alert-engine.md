# ADR-0013 — GD4 AlertEngine + State Machine Runtime (nhóm B)

- Ngày: 2026-11-29
- Trạng thái: Chấp nhận
- Liên quan: doc §8 (máy trạng thái + lead time), TC-04/05/06/07/10/11,
  `packages/alerts/src/engine.ts`, `packages/alerts/src/log.ts`,
  `packages/core/src/market-data-hub.ts` (`isDataReliable`).

## Bối cảnh

Engine phải chạy được trong Node (không React/Tauri), dùng evaluator
(`evaluateRule`) và `RuleStore` của nhóm A, `AlertStateMachine` có sẵn
(§8, TC-07), phát sự kiện qua `EventBus` (`alert:pre` / `alert:confirm` /
`alert:cancel`), và chặn cảnh báo sai khi dữ liệu thiếu / thị trường đóng
cửa / mã chưa có dữ liệu thật (nửa còn lại của TC-10 + ghi chú GD1).

## Quyết định

### 1. Tính ổn định theo timestamp tick, không dùng Date.now()

- Mỗi rule enabled có 1 `AlertStateMachine` + bộ đếm riêng:
  `metSinceMs` (timestamp tick đầu tiên điều kiện liên tục thỏa),
  `metCount` (số lần đánh giá liên tiếp thỏa).
- Điều kiện được đánh giá đúng 1 lần / tick, tại `onCandleUpdate`
  (harness/app đưa nến theo khung của rule vào sau mỗi tick).
  `onTick` chỉ ghi nhận timestamp tick theo symbol, KHÔNG đánh giá —
  đánh giá cả ở `onTick` lẫn `onCandleUpdate` sẽ đếm trùng độ ổn định.
- PRE chỉ bắn khi `nowMs - metSinceMs >= stabilitySec` (giây, theo
  timestamp tick) VÀ `metCount >= 3`, VÀ thời gian còn lại của nến
  `>= machine.effectiveLeadTimeSec(rule.leadTimeSec)`.
- `nowMs` = timestamp tick mới nhất của symbol; chưa có tick thì dùng
  mốc mở nến. `firedAt` của event cũng là timestamp tick (không phải
  wall-clock) để replay test xác định được thời điểm bắn.

### 2. Nến đưa vào engine do tầng gọi chịu trách nhiệm

- Bus của Hub chỉ phát nến M1, còn `Candle` không mang symbol/timeframe,
  nên engine KHÔNG tự gom nến từ bus: `start()` chỉ đăng ký `"tick"`
  trên bus; nến theo khung của rule do tầng gọi (app / harness test)
  đưa vào qua `onCandleUpdate` / `onCandleClose`.
- Engine đánh giá mỗi nến nhận được với mọi rule enabled; gate theo
  symbol (`paused` / `hasRealData` / `isReliable`) là lớp bảo vệ khi
  nến sai symbol lọt vào. Trong thực tế mỗi engine instance phục vụ
  một symbol + một khung, hoặc app lọc trước khi gọi.
- `RuleStore` được đồng bộ lại ở mỗi lần đánh giá (`syncRules()`):
  rule mới thêm / tắt / xóa có hiệu lực ngay mà không cần restart
  engine; rule bị tắt thì runtime bị bỏ lặng, không phát event.

### 3. Cooldown đếm theo nến đóng

- Sau CONFIRMED/CANCELLED, engine chuyển máy sang COOLDOWN ngay
  (`cooldownDone`) với `cooldownLeft = rule.cooldownBars` (mặc định 1).
- Mỗi `onCandleClose` trong lúc COOLDOWN trừ 1; về 0 thì chuyển
  `cooldownDone` → IDLE. Trong cooldown, mọi `onCandleUpdate` đều bị
  bỏ qua. `cooldownBars = 0` → về IDLE ngay sau khi bắn.
- Đã kiểm chứng (test cooldown): điều kiện thỏa liên tục qua 3 nến M5
  nhưng chỉ có 2 PRE (nến 12:00 và 12:10), nến 12:05 trong cooldown
  không bắn gì.

### 4. Hành vi ở các biên chưa có trong bảng §8

- **ARMED lúc đóng nến** (chưa từng đạt PRE): reset lặng về IDLE,
  không xác nhận — độ ổn định đo trên nến cũ không được mang sang
  nến mới.
- **PRE_ALERT mà điều kiện mất giữa nến**: giữ nguyên PRE_ALERT,
  chờ đóng nến mới quyết định (TC-05: Hủy chỉ bắn lúc đóng nến).
- **Gate chặn trong lúc đánh giá**: reset lặng về IDLE, không phát
  event — kể cả đang PRE_ALERT. Gate chỉ được kiểm tra khi có đánh
  giá (tick/nến tới); trong khoảng lặng hoàn toàn không có đánh giá
  thì trạng thái giữ nguyên, lần đánh giá đầu tiên sau đó mới reset
  nếu gate vẫn chặn.
- **Ngắt mạng giữa phiên**: tick tới đúng lúc provider vừa down bị
  gate chặn → reset lặng; sau khi nối lại, rule ARMED lại và PRE lại
  trên cùng nến (2 PRE / 1 nến, chỉ 1 CONFIRM, không có CANCEL giả).
  Đây là hành vi đã ghi nhận trong test TC-10; Dispatcher cooldown
  60s / rule+stage (TC-08, nhóm C) sẽ chặn gửi trùng PRE đó.

### 5. Gate: nến `gapFilled` được coi là có dữ liệu thật

- Engine chặn khi `c.missing === true && c.gapFilled !== true`.
  Nến `gapFilled: true` (đã vá bằng dữ liệu thật) KHÔNG bị chặn —
  `isDataReliable` của Hub cũng trả `true` cho nến này.
- Gate kiểm tra cả 4 điều kiện: `paused(symbol)`,
  `!hasRealData(symbol)`, `!isReliable(symbol, candleTs)`,
  nến mang cờ thiếu dữ liệu. Thứ tự này cố ý: mã chưa từng `start()`
  bị chặn ngay ở `hasRealData` / `isReliable`.

### 6. Sửa `isDataReliable` (ghi chú GD1)

- `MarketDataHub.isDataReliable(symbol, candleTs)` trước đây trả
  `true` khi symbol chưa từng được `start()` — đổi thành `false`:
  chưa có dữ liệu thật nào để tin. `alertsPaused` không đổi (gate
  "chưa có dữ liệu" đã có `hasRealData` lo).
- Không có test cũ nào phụ thuộc hành vi `true` (đã kiểm tra:
  `isDataReliable` chỉ được gọi trong test với symbol đã start).
  Thêm 2 test mới: chưa start → `false`; sau `stop()` → `false` lại.

### 7. Ghi chú cho Dispatcher (nhóm C)

- `AlertEvent.payload.projected: boolean` + `payload.kind`
  (`"conditions" | "proximity" | "projected"`) để Dispatcher nhận
  biết dự phóng; note trên bus của PRE = kind, cộng thêm
  `"Dự phóng — độ tin cậy thấp"` khi projected, và cộng thêm giải
  thích lead time hiệu dụng khi `effectiveLeadTimeSec < leadTimeSec`
  (TC-07). Note của CANCEL là `"Đã hủy"` (cả bus lẫn log entry).
- Engine tạo `AlertLog` riêng; app lấy qua `engine.log` để truyền
  vào `NotificationDispatcher` (nhóm C gọi `markDelivered` sau khi
  gửi). `AlertLogEntry = AlertEvent + { note?: string }`
  (`deliveredChannels` đã có sẵn trên `AlertEvent`).

## Độ lệch / việc còn mở

1. **Ngắt 30 giây không tự tạo được nến thiếu.** Một khoảng trống
   30s không bao giờ bỏ qua trọn một phút M1 (cần ≥ 60s không tick),
   nên test TC-10 kết hợp cửa sổ provider-down (đại diện 30s bằng
   60ms wall-clock, không dùng `setTimeout` dài) với một bước nhảy
   thời gian 90s trong fixture để thực sự tạo nến M1 `missing`.
   Hành vi "không bắn trên nến thiếu" được kiểm chứng trên bước nhảy
   đó; đường vá gap (`candle:patched`) đã có test ở Hub (TC-10).
2. **Rule `crossAbove` / `crossBelow` khó CONFIRM ở đóng nến.**
   Evaluator chỉ phát hiện giao cắt tại tick chuyển tiếp; nếu giao cắt
   xảy ra giữa nến thì đánh giá lại lúc đóng nến (prev = tick áp cuối)
   không thấy chuyển tiếp nữa → CANCEL thay vì CONFIRM. Cần nhóm A
   quyết định tiêu chí xác nhận cho rule cross (vd. kiểm tra "mức"
   `left > right` vẫn giữ lúc đóng nến thay vì kiểm tra chuyển tiếp).
   Các TC bắt buộc (04/05/07, điều kiện mức `rsi > 60`) không bị ảnh
   hưởng.
3. **PRE trùng trên cùng nến sau khi gate reset** (mục 4): cần
   Dispatcher cooldown (nhóm C, TC-08) chặn gửi trùng; nếu cần, GD
   sau có thể gộp PRE theo `barTs` ngay trong engine.
4. **`tsc --noEmit` toàn repo còn 7 lỗi, không lỗi nào thuộc nhóm B**
   (xem biên bản bàn giao): 4 lỗi ở `apps/desktop` (nhóm khác đang
   làm) và 3 lỗi ở `dispatcher.test.ts` (nhóm C fake `AlertLog` chỉ
   có `markDelivered`, thiếu các method của class thật — phía nhóm C
   cần dùng `AlertLog` thật hoặc ép kiểu).
5. **Chưa kiểm chứng trên dữ liệu thật / Windows**: toàn bộ test
   chạy bằng `MemoryReplayProvider` + `MarketDataHub` trong Node;
   chưa chạy engine với provider thật hay trên app desktop.

## Kiểm chứng

- `vitest run packages/alerts/src/ packages/core/src/market-data-hub.test.ts`:
  100/100 test pass (gồm TC-04/05/06/07, TC-10 nửa cảnh báo, TC-11,
  cooldown, dự phóng, log).
- `tsc --noEmit -p tsconfig.json`: 0 lỗi trong file nhóm B.
