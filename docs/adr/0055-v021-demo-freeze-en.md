# ADR-0055 — v0.2.1: Demo-freeze + EN còn tiếng Việt (Founder báo 06/12)

> **Trạng thái:** ĐÃ CODE (R6 giao 06/12, sau GD4a hand-check trên bản v0.2.1
> đã cài tay .msi). Nền: main `343cf675` (merge PR #38, V11-6).
> Nhánh: `bugs-v021-demo-freeze-en`. 1 commit.
> **Không thuộc commit này:** dòng giải thích dưới cảnh báo (bản thảo R5
> đã được Founder duyệt 06/12 — R6 giao R4 code riêng, R5 đối chiếu
> nguyên văn sau).

## Bug 1 — Click sang Demo thì đơ, không chọn được tab khác

### Đường code khi chuyển sang Demo

`TopBar.switchSource("demo")` → `Engine.setSourceMode("demo")` →
`requestSync()` → `syncNow()` (dừng symbol đang chạy, `startSymbol` theo
`wantedSymbols()`) → `createProvider` → `MemoryReplayProvider`
(`packages/providers/src/memory-replay.ts`, `DEMO_SPEED_MS_PER_TICK = 12`,
4 tick/nến M1) → `hub.start(..., { preloadHistory: false })` →
`pump()` phát tick → bus `candle:update` / `candle:close` →
`notifyCandlesChanged()` → ChartCell `load()` (`setCandles` + chart-draw
effect), `setWatchTick`, `pumpAlertsFor`, `refreshDecisionPanels()` →
`runDecision()` + `setDecisionPanel`.

### Nguyên nhân (đã đo, không đoán)

Không phải promise treo, không phải vòng lặp, không phải load demo nặng:

- `setSourceMode("demo")` **resolve bình thường** (test ready→demo→ready→demo
  đều resolve; replay chạy, M1 = 105 nến sau 5s).
- Engine-side nhẹ (đo bằng `process.cpuUsage()` trên Node, không React):
  60s replay = **3343 ms CPU (~5,6%)**, event-loop lag trung vị 0,1 ms,
  `buildDecisionPanelView` 0,5 ms, `advance()` 5 chỉ báo preset =
  0,17 ms/tick. Đường switch giống hệt nhau giữa v0.2.1 (`2cf3f75`) và
  main — không hồi quy/chữa lành ở giữa.
- **Cơ chế treo:** replay demo phát **83 tick/giây/symbol** (12 ms/tick),
  mỗi tick chạy `setWatchTick` (zustand set → RightPanel subscribe **cả
  store, không selector**, re-render toàn panel), `notifyCandlesChanged`
  (ChartCell `load()` → `setCandles` → re-render + chart effect mỗi tick);
  mỗi nến đóng (~21 nến/giây ở demo) chạy `refreshDecisionPanels()` →
  `runDecision()` + `setDecisionPanel` → re-render DecisionPanel. Tổng
  ~100 lần cập nhật store/giây ở demo (live: ~1 tick/giây + 1 nến/phút).
  Đo trước fix trong test hồi quy (10s replay): **decision=218,
  watchlist=834, onCandlesChanged=1042**. Trên máy thật, cộng thêm
  lightweight-charts vẽ lại mỗi tick và số cell layout, main thread bão
  hòa → click không phản hồi ("đơ luôn"). Tỉ lệ với số cell/symbol hiển
  thị — phù hợp việc Founder thấy đơ ngay khi chuyển Demo.

### Cách sửa (throttle ở engine, không đổi hành vi live)

1. `refreshDecisionPanelsThrottled()` cho bus `candle:close`: tối đa
   **1 lần/giây**. Live: nến đóng 1 lần/phút nên guard luôn mở; timer 1s
   và gọi trực tiếp (đổi vốn/nguồn) không qua guard.
2. `setWatchTick`: tối đa **5 lần/giây/symbol** (guard 200 ms). Chỉ hiển
   thị (watchlist, giá tick ở AlertDialog, fallback snapshot) — không
   ảnh hưởng logic cảnh báo (dùng giá tick trực tiếp từ bus).
3. `notifyCandlesChanged()`: gộp tối đa **10 lần/giây**, luôn có 1 lần
   gửi cuối (trailing) để chart không kẹt ở nến cũ; nến đóng/patch chậm
   tối đa 100 ms.

Sau fix (test hồi quy, 10s replay): **decision=20, watchlist=49,
candlesChanged=100**.

### Test

`apps/desktop/src/engine/demo-throttle.test.ts` — 10s replay demo với
fake timers, assert 3 tỉ lệ trên (ngưỡng 30/70/130). Test **FAIL trước
fix** (218/834/1042) và **PASS sau fix** (20/49/100), đã kiểm chứng bằng
cách tắt tạm 3 throttle. Thêm 1 test switch demo→ready→demo vẫn resolve.

### Còn cần Founder xác nhận trên máy thật

Fix này cắt bão cập nhật UI về mức hiển thị được, nhưng chưa đo được chi
phí render React + lightweight-charts trên máy Founder (VM Linux không
chạy được app Windows). Nếu sau bản vá vẫn đơ, cần hỏi 1 lần: đơ toàn app
hay chỉ tab, lần nào cũng bị, đơ ngay khi click hay sau vài giây, layout
mấy cell. Khả năng còn lại lúc đó: RightPanel subscribe cả store (cần
tách selector) hoặc máy yếu + nhiều cell/indicator.

## Bug 2 — Chuyển sang EN vẫn còn tiếng Việt

### Nguyên nhân thật (R5, `R5_Ra_soat_tieng_Anh_2026-12-06.md`)

Từ điển `i18n.ts` sạch (520 vi = 520 en, 0 thiếu). **106 key được code gọi
qua `t()`/`tx()` nhưng không có trong cả 2 từ điển** → `tx()` rơi về
fallback tiếng Việt ở cả 2 ngôn ngữ. Phân bố: BacktestPanel 71,
ScannerPanel 26, DecisionPanel 5, RightPanel 4.

### Cách sửa

1. Thêm đủ **105 key** vào cả 2 từ điển (vi = fallback hiện tại, en = bản
   R5 đề xuất). Ngoại lệ duy nhất: `backtest.wfStep` dùng "step" thay cho
   "slide" của R5 (N3 — ngữ cảnh `BacktestPanel.tsx:928`, biến
   `wfStepDays`: bước trượt theo ngày). `backtest.wfStep` dùng chung cho
   2 chỗ (label 928 "WF trượt (ngày)" + đơn vị inline 1065 "trượt") nên
   tách thêm key `backtest.wfStepLabel` cho label.
2. `scanner.decisionBuy`/`decisionSell` dùng đúng "BUY"/"SELL" của R5 —
   theo quyết định R3 ngày 06/12 (giữ MUA/BÁN ở Scanner: đó là quyết định
   của Decision Engine, không phải nhãn hướng; D-51 chỉ áp cho mặt hiển
   thị hướng). Ghi ở V11-5 §9.2.
3. Chuỗi hard-code ngoài i18n (N1) chuyển sang key vi+en:
   - `JournalTab.tsx`: tiêu đề, nhãn thống kê, 10 tiêu đề cột, nút CSV,
     empty state, tooltip phí, Có/Không, disclaimer (key `journal.*`).
   - `engine.ts` `formatAlertPopup` (cả 2 nhánh) + `alertStageLabel` +
     tiêu đề toast → key `alert.popup*`/`alert.toastTitle`, đọc ngôn ngữ
     từ store (popup không qua React). Nhánh decision sửa sang Tăng/Giảm
     theo D-51 ("Thiết lập tăng/giảm đạt chuẩn") — xem §5 trong file
     giao việc bổ sung.
   - `FirstRunModal.tsx`: aria-label dialog + đoạn cảnh báo rủi ro
     (`chrome.firstRunDialogLabel`, `chrome.firstRunRiskTitle/Body`).
     Nhấn `<strong>` trong đoạn cảnh báo bỏ (cả đoạn đã nằm trong div
     `.risk`).
   - `StatusBar.tsx`: dòng disclaimer dùng key `disclaimer` (đã có trong
     106); so sánh note thiếu key kiểm cả 2 bản vi/en.
   - Note nguồn (`noteFor`): `DEMO_NOTE`, `MISSING_TWELVE_DATA_KEY_NOTE`,
     `HISTORY_LOAD_FAILED_NOTE`, 2 note bạc, note WS circuit-open → cặp
     hằng `_VI`/`_EN` + helper `noteLang()` (mẫu D-41
     `ALERT_PAUSED_NOTE_VI/EN`). Hằng cũ giữ làm alias tiếng Việt để
     test/code cũ không vỡ.
   - `sideLabel`/`stateLabel` (`execution-format.ts`): thêm tham số
     `language` (mặc định "vi"), EN trả BUY/SELL + tên trạng thái tiếng
     Anh; cập nhật 4 chỗ gọi (JournalTab, OrdersTab ×2, ConfirmOrderDialog).
   - Menu tray (Rust `main.rs`): `set_tray_alert_count` nhận thêm
     `lang: Option<String>` (mặc định vi); `tray.ts` dedupe theo
     `count|lang`; `App.tsx` truyền language. Menu lúc khởi động (setup)
     vẫn tiếng Việt, đồng bộ lần đầu sau khi mở app sẽ dịch lại. Rust
     không biên dịch được trên VM — CI Windows là cổng kiểm.
4. Từ điển sau khi thêm: **665 key/ngôn ngữ** (521 gốc + 105 R5 + 39 key
   mới — xem đính chính ở cuối file: key `disclaimer` trong bảng R5 vốn
   đã có sẵn), parity vi==en, 0 key được code gọi mà thiếu (kiểm bằng
   script quét toàn `apps/desktop/src`).

### Còn lại (follow-up, không trong commit này)

- `NotificationDispatcher.formatText` (`packages/alerts/src/dispatcher.ts`):
  thân toast + tin Telegram vẫn tiếng Việt (cần thêm option `language`
  cho Dispatcher + template EN + cập nhật test pin chuỗi).
- Nhãn còn lại ở `OrdersTab.tsx` (~20 chuỗi: tiêu đề, tiêu đề cột, empty
  state, "(ngoài)") và `ConfirmOrderDialog.tsx` (~25 chuỗi: tiêu đề,
  "Hướng:", "Giá vào:", "Cách tính lot", placeholder SL/TP, lỗi nhập,
  nút) — giá trị side/state đã EN, nhãn vẫn VI.
- `DATE_TIME_FORMAT` ở `execution-format.ts` và `VN_TIME` ở StatusBar
  vẫn locale vi-VN (định dạng giờ số giống nhau ở cả 2 ngôn ngữ nên chưa
  phải lỗi hiển thị).

### Đính chính số liệu R5 (phát hiện khi code)

Bảng R5 ghi 106 key thiếu — thực tế chỉ thiếu **105**: key `disclaimer`
(trần, "Không phải khuyến nghị đầu tư." / "Not investment advice.") đã
có sẵn ở cuối cả 2 từ điển dưới dạng **không có dấu ngoặc**
(`disclaimer: "..."`, `i18n.ts:238/470` ở bản gốc) nên script quét key
có ngoặc của R5 bỏ sót. `tx(t, "disclaimer", ...)` vốn đã resolve đúng
cả 2 ngôn ngữ. Từ điển sau khi thêm: **665 key/ngôn ngữ**
(521 gốc + 105 R5 + 39 key mới).
