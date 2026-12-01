# ADR-0033 — GD8: Execution Paper + RiskGate + Journal (S2, PAPER ONLY)

Ngày: 2026-11-30. Nhánh: `v2-gd8-paper-execution`. Trạng thái: đang triển khai
(R4), chờ QC R7 theo chuẩn v2.0 (≥80/100, 0 Critical). Thiết kế gốc:
`workspace/goals/goldpulse-desktop/files/Kien-truc-Lat-cat-MT5-Risk-R3.md`
(S2). Brief founder 2026-11-30 21:10 thắng tài liệu mẹ khi mâu thuẫn.

## 1. Phạm vi

S2 duy nhất: Paper Execution + RiskGate + Journal. PAPER ONLY — không
MT5 live, không lệnh thật, không EA MQL5, không TCP server, không live
unlock, không backtest thật / optimizer / scanner / cloud / mobile /
copy-trading / AI-as-Pro.

## 2. Kiến trúc

- `packages/risk/` (mới, pure TS, không phụ thuộc): `calcLot`,
  `DailyLossTracker`, `KillSwitch`, `checkRisk` (đúng thứ tự R3 §3.7),
  `validateRiskPolicy`, `DEFAULT_RISK_POLICY_PAPER/LIVE`.
- `packages/execution/` (mới, phụ thuộc `@goldpulse/risk` + `@goldpulse/core`):
  Intent state machine (§2.5), `OrderRouter` (paper → PaperBroker; live →
  REJECTED sạch), `PaperBroker` (khớp mô phỏng tại giá tick cuối + trượt
  giá cấu hình, mặc định 0), `PositionTracker`, `IOrderTransport` +
  `FakeTransport`, `SqlJsExecutionLog` + `MemoryExecutionLog`
  (execution_intents / positions / journal_trades / risk_policies /
  kill_switch_state / risk_events / order_events), `computeJournalStats` +
  `filterTrades`, `DEFAULT_PAPER_SPECS` + `getPaperSpec()`.
- `apps/desktop/src/engine/execution-service.ts`: điều phối
  alert:confirm → Intent (DRAFT) → RiskGate → hộp xác nhận (30s) →
  SENDING → PaperBroker → vị thế → Journal; TP/SL tự động chốt ở Paper;
  news pause qua FxMacroData (keyless) + MarketContext; kill switch;
  policy; tài khoản Paper.
- `apps/desktop/src/engine/executionStore.ts`: zustand store nhận snapshot
  từ service (intents, positions, journal, stats Paper/Live, kill switch,
  policies, paper account, daily loss, pendingConfirm).
- UI: `ConfirmOrderDialog`, `OrdersTab`, `JournalTab`,
  `RiskSettingsSection` (xem §5); TopBar badge PAPER + nút DỪNG KHẨN
  (Ctrl+Shift+K chỉ BẬT, không tắt); banner đỏ toàn app khi kill switch
  bật; RightPanel thêm tab Lệnh / Nhật ký; SettingsModal thêm mục Rủi ro.
- Wiring engine (`engine.ts`): service tạo sau khi storage mở (cả bản
  SQLite lẫn fallback bộ nhớ); `onAlertBus` CONFIRM gọi
  `service.onAlertConfirm` SAU dispatch, không chạm AlertEngine; gate
  AlertEngine đọc thêm cờ kill switch (`paused`); tick → `service.onTick`
  (floating PnL + chốt TP/SL Paper); `dispose()` dừng service trước khi
  flush DB.
- DB (`sqlite-store.ts`): `DesktopStorage` thêm `execution` +
  `killSwitchStore` (SqlJs khi bền, Memory khi fallback). Không sửa bảng cũ.

## 3. Quyết định an toàn (không thương lượng)

1. Mode luôn PAPER ở GD8; `liveUnlocked = false`. Đường live duy nhất
   (`OrderRouter.send` mode LIVE) trả REJECTED "Chưa hỗ trợ đặt lệnh Live
   ở GD8" — không có transport live.
2. `OrderRouter.send()` CHỈ được gọi từ `confirmIntent()` SAU KHI người
   dùng bấm "Xác nhận lệnh Paper". Không nhánh nào RiskGate PASS → send()
   mà không qua confirm; không flag/env nào tắt confirm.
3. Admin KHÔNG bypass RiskGate / confirm / kill switch / daily loss (chỉ
   bypass license/thanh toán theo GD7); bypass license ghi audit vào
   `risk_events` (kind `ADMIN_BYPASS`); dữ liệu test của admin gắn
   `is_admin_test = 1`.
4. Mọi chuyển trạng thái ghi `order_events`; mọi sự kiện rủi ro ghi
   `risk_events`. SENDING/SENT flush DB ngay (không chờ debounce 5s).
5. Transport throw → SENT → UNKNOWN, KHÔNG gửi lại tự động.
6. Kill switch bật = 1 click, chặn Intent mới (KILL_SWITCH_ON) + pause
   AlertEngine (trạng thái PAUSED sẵn có, không xóa rule) + banner đỏ;
   KHÔNG tự đóng vị thế; KHÔNG dừng chart/data. Tắt cần nút "Tiếp tục
   giao dịch" + checkbox "Tôi đã kiểm tra trạng thái tài khoản"; phím tắt
   Ctrl+Shift+K CHỈ bật, không tắt.
7. Hộp xác nhận bắt buộc trước mỗi lệnh (§6.3): badge PAPER — GIẢ LẬP,
   symbol, side, rule, timeframe, entry, lot + cách tính, SL/TP (giá +
   khoảng cách $ + R:R), riskAmount ($ + % equity), daily loss hôm nay,
   tài khoản, magic 20261130, clientOrderId rút gọn, 30s tự hủy.
8. PnL Paper KHÔNG cộng vào PnL Live; không màn hình nào hiện PnL gộp;
   cột `is_paper` bắt buộc mọi nơi kể cả export CSV.
9. Mọi màn hình lệnh/backtest/tín hiệu kèm "Không phải khuyến nghị đầu tư."

## 4. Độ lệch so với thiết kế R3 (ghi rõ lý do)

1. **Lot > max → REJECT, không clamp; lot < min → REJECT, không làm tròn
   lên.** Brief founder thắng R3 §3.2 (Vexecutable = clamp...). An toàn
   hơn: không bao giờ đặt lot khác lot đã tính/hiển thị.
2. **`calcLot` so vRaw (trước floor) với volumeMax** (R3 §3.2 không nói rõ
   so trước hay sau floor). Đọc chặt của R4; test khóa hành vi này
   (vRaw 0.205 vs max 0.20 → REJECT dù lot floor 0.20 vừa).
3. **`calcLot` thêm tham số `side` (tùy chọn)** — cần để kiểm tra SL đúng
   hướng (INVALID_SL). Không đổi công thức.
4. **`KillSwitch.enable/disable` bỏ fallback `Date.now()`** — quy tắc dự
   án: không `Date.now()` ẩn trong logic; bên gọi truyền `nowMs`.
5. **`validateRiskPolicy` thêm kiểm tra** (maxLot dương-hoặc-null, không
   trùng symbol, kiểm tra số nguyên) — chặt hơn R3 §3.3, không nới.
6. **`DailyLossTracker.dailyLoss()` không clamp ≥ 0** (lãi ròng → âm);
   `isLimitHit()` vẫn đúng (âm < ngưỡng).
7. **Gate áp `policy.maxLot` qua `min(maxLot, spec.volumeMax)`** làm
   volumeMax hiệu dụng — R3 §3.3 nói maxLot = volumeMax broker, không
   nói cách kết hợp khi policy đặt maxLot nhỏ hơn.
8. **`RiskContext` mang cả `maxOpenPositions` top-level và
   `policy.maxOpenPositions`**; gate dùng top-level (R3 §3.7 viết cả hai
   dạng, không thống nhất).
9. **R3 §5 không có bảng `orders` riêng** — "ghi orders ở SENDING" thực
   hiện bằng dòng `execution_intents` đổi state + `order_events` audit.
10. **Thêm bảng `order_events`** (R3 §5 không định nghĩa) — cần cho "mọi
    chuyển trạng thái đều được log".
11. **`mt5_accounts` KHÔNG làm ở GD8** (chưa có MT5); không có
    `mt5_symbol_map` (S3).
12. **`execution_intents` thêm cột `is_paper`, `is_admin_test`** (ngoài
    §5); `broker_ticket` TEXT (ticket Paper là `paper-<uuid>`), không phải
    INTEGER như §5 viết; `risk_policies` thêm cột `max_pending_intents`
    (bảng R3 thiếu); `RiskPolicy` không có `updatedAt` (DB đóng dấu thời
    gian lúc ghi).
13. **Thêm outcome `needs-sl` cho RiskGate** (brief, mục 7): ATR không đủ
    dữ liệu → dialog bắt nhập SL tay hoặc hủy; sau khi nhập SL thì chạy
    lại `checkRisk` đầy đủ trước SENDING. R3 không định nghĩa outcome này.
14. **Thêm `DEFAULT_PAPER_SPECS`** — Paper mô phỏng cần spec (tickSize,
    tickValue, min/max/step); spec thật của broker sẽ thay thế từ S3/GD9
    và luôn thắng.
15. **`risk.custom` không tồn tại trong 12 feature key của GD7** — sửa
    RiskPolicy gate bằng `canUse(execution.paper)` (policy Paper) /
    `canUse(execution.live)` (policy Live), không tạo feature riêng.
16. **Tài khoản Paper: equity mặc định 10.000 USD**, sửa được ở Risk
    Settings, lưu localStorage (`goldpulse.paper-account.v1`). Không có
    MT5 GET_ACCOUNT ở GD8 nên không lấy equity thật được.
17. **`riskAmount` = equity × riskPct (ngân sách rủi ro), KHÔNG phải
    lot × riskPer1Lot sau floor.** Contract của `calcLot`
    (`position-sizing.ts`): lot làm tròn xuống nên rủi ro thực tế có thể
    nhỏ hơn ngân sách (ví dụ lot 0.06 → rủi ro thực 90 USD, riskAmount
    hiển thị 100 USD = 1% equity). Hộp xác nhận hiển thị 100 USD;
    `pnlR = PnL / riskAmount` dùng 100 làm mẫu số. Nếu founder muốn
    pnlR dùng rủi ro thực tế thì đổi ở `calcLot` (ảnh hưởng cả test
    risk) — chưa đổi ở GD8.
18. **News pause ở confirm: Intent EXPIRED thay vì hoãn lại.** State
    machine không có AWAITING_CONFIRM → PENDING_RISK; cửa sổ xác nhận
    30s cũng hết hiệu lực khi hết pause tin. Alert mới sẽ tạo Intent mới.
    (Hoãn + retry chỉ áp dụng cho Intent đang PENDING_RISK, trước khi mở
    hộp xác nhận.)
19. **Re-gate ở confirm bị REJECT: giữ AWAITING_CONFIRM, không chuyển
    REJECTED.** State machine không có AWAITING_CONFIRM → REJECTED; giữ
    dialog mở để người dùng sửa SL hoặc hủy; hết 30s sẽ EXPIRED. Chỉ ghi
    `risk_events` (kind `RISK_REJECT`, at `confirm`).
20. **Re-gate ở confirm không đếm chính Intent đang xét vào
    `pendingIntentsForSymbol`** — nếu không, Intent tự đếm chính mình và
    luôn chạm `maxPendingIntents = 1`.
21. **`OrderResult` chỉ có FILLED | REJECTED** (không có
    PARTIALLY_FILLED) — PaperBroker khớp toàn bộ hoặc từ chối; khớp một
    phần chỉ xảy ra ở live S3.
22. **Ngưỡng daily loss = equity ĐẦU NGÀY × pct** (`tracker.limitAmount()`),
    không phải equity hiện tại × pct (R3 §3.4). Đổi equity Paper giữa ngày
    không đổi ngưỡng hôm nay; chỉ dùng cho tính lot lệnh mới và làm equity
    đầu ngày mới khi sang ngày.
23. **Kill switch resume qua phím tắt bị cấm** — Ctrl+Shift+K chỉ bật;
    tắt bắt buộc qua UI có checkbox kiểm tra tài khoản (§3.6).
24. **Tin tức: fail-open.** Lỗi mạng/timeout 2s khi hỏi lịch FxMacroData
    → coi như không có tin (không chặn lệnh), cache 1h theo symbol.
25. **Nới giới hạn chỉ có hiệu lực từ ngày mai (MT5-19, sửa sau QC R7
    01/12/2026).** R3 §3.4 cấm reset tay giới hạn lỗ ngày trong ngày;
    `savePolicy` cũ rebuild tracker với pct mới ngay trong ngày nên người
    đang bị chặn chỉ cần tăng pct trong Settings là giao dịch lại được —
    R7 chấm Critical. Sửa: `RiskPolicy.pendingIncrease` (lưu
    `pending_json` ở bảng `risk_policies`, có migration ALTER TABLE cho
    DB cũ) giữ giá trị nới lỏng + `effectiveDay` (ngày mai); giá trị hiệu
    lực hôm nay giữ nguyên; `applyPendingIncreases` áp dụng khi sang ngày
    mới (ensureDay / seedDailyLoss / trước khi lưu policy mới) và ghi
    `POLICY_PENDING_APPLIED`. Giảm giới hạn vẫn áp dụng ngay. Áp cùng quy
    tắc cho `maxOpenPositions` / `maxLot` tăng (null = không cap = lỏng
    nhất). Settings hiện ghi chú "có hiệu lực từ ngày …".
26. **Ký quỹ ước tính trong hộp xác nhận (MT5-15P, sửa sau QC R7
    01/12/2026).** `SymbolSpec.leverage?` — chỉ có ở Paper spec mô phỏng
    (mặc định 100, 1:100); spec thật từ broker EA ở S3 không có trường
    này. `estimateMargin = lot × contractSize × giá vào / leverage`;
    thiếu đầu vào → null, dialog hiện "—". `PendingConfirmView` mang
    `estimatedMargin` + `marginLeverage`; dialog hiện "Ký quỹ ước tính:
    $X (đòn bẩy 1:100, mô phỏng)". Đây là số mô phỏng, không phải ký quỹ
    thật của broker.

## 5. UI đã quyết

- `ConfirmOrderDialog`: không props, đọc `pendingConfirm` từ
  `useExecutionStore`; đếm ngược 30s; ô nhập SL tay khi `needsManualSl`;
  lỗi từ `confirmIntent` hiển thị trong dialog, không đóng dialog.
- `OrdersTab` / `JournalTab`: lọc Paper/Live (mặc định Paper, không có
  chế độ gộp); Journal export CSV luôn có cột `is_paper`.
- `RiskSettingsSection`: sửa policy Paper/Live + equity Paper + kill
  switch; mỗi lần lưu cần checkbox xác nhận (ghi `risk_events`
  `POLICY_CHANGE`, cả Admin); `maxPendingIntents = 1` chỉ hiển thị,
  không cho sửa.
- TopBar: badge PAPER + nút DỪNG KHẨN đỏ; App: banner đỏ toàn app khi
  kill switch bật.

## 6. Rủi ro còn lại / việc chưa xong

- Chưa kiểm tay trên Windows thật: hộp xác nhận, kill switch, TP/SL tự
  chốt Paper, news pause với tin thật (FxMacroData), restore vị thế sau
  restart. Cần founder kiểm tay (như C4 của GD7).
- News pause phụ thuộc API FxMacroData keyless (giới hạn gọi chưa rõ);
  fail-open nên xấu nhất là mất tính năng hoãn tin, không chặn lệnh sai.
- Tài khoản Paper là số mô phỏng (mặc định 10.000 USD), không liên quan
  tài khoản MT5 thật — cần ghi rõ trong release notes để người dùng
  không nhầm PnL Paper với tiền thật.
- `prettier --check` fail sẵn trên 26 file PR #2 của main (có từ trước,
  không phải GD8) — không sửa trong GD8.
- Cross-compile Rust Windows trên VM Linux vẫn không làm được (thiếu
  MSVC `lib.exe` cho crate `ring`) — chỉ CI Windows kiểm chứng được
  build Tauri.
