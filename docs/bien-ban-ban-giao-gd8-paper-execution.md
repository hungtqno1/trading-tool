# Biên bản bàn giao — GD8: Execution Paper + RiskGate + Journal (S2, PAPER ONLY)

Ngày: 2026-11-30 · Nhánh: `v2-gd8-paper-execution` · ADR: `docs/adr/0033-gd8-paper-execution-riskgate-journal.md`
· Baseline: main 0f0dd28 (sau merge GD7, 768/768 test, coverage 97,41% lines)
· Thiết kế R3: `workspace/goals/goldpulse-desktop/files/Kien-truc-Lat-cat-MT5-Risk-R3.md` (S2)
· Brief founder 2026-11-30 21:10 thắng tài liệu mẹ khi mâu thuẫn; mọi độ lệch ghi ở ADR-0033 §4 (24 mục).

## 1. Phạm vi GD8 (đã làm — chỉ chừng này)

- Package mới `packages/risk/` (pure TS, dependency-free): `calcLot`,
  `DailyLossTracker` (ngày Asia/Ho_Chi_Minh), `KillSwitch`,
  `checkRisk` (đúng thứ tự R3 §3.7, mọi REJECT có code + reason tiếng Việt),
  `validateRiskPolicy`, `DEFAULT_RISK_POLICY_PAPER/LIVE`.
- Package mới `packages/execution/` (phụ thuộc `@goldpulse/risk` +
  `@goldpulse/core`): Intent state machine (§2.5), `OrderRouter` (paper →
  PaperBroker; live → REJECTED sạch), `PaperBroker` (khớp mô phỏng tại giá
  tick cuối + trượt giá cấu hình, mặc định 0), `PositionTracker`,
  `IOrderTransport` + `FakeTransport`, `SqlJsExecutionLog` +
  `MemoryExecutionLog` (7 bảng: execution_intents / positions /
  journal_trades / risk_policies / kill_switch_state / risk_events /
  order_events), `computeJournalStats` + `filterTrades`,
  `DEFAULT_PAPER_SPECS` + `getPaperSpec()`.
- `apps/desktop/src/engine/execution-service.ts`: điều phối alert:confirm →
  Intent (DRAFT) → RiskGate → hộp xác nhận (30s) → SENDING → PaperBroker →
  vị thế → Journal; TP/SL tự động chốt ở Paper; news pause qua FxMacroData
  (keyless) + MarketContext (cache 1h, fail-open); kill switch; policy;
  tài khoản Paper (mặc định 10.000 USD, localStorage).
- `apps/desktop/src/engine/executionStore.ts`: zustand store nhận snapshot
  từ service + actions gọi lại service; helper `journalTradesToCsv`
  (luôn có cột `is_paper`).
- UI: `ConfirmOrderDialog` (đủ §6.3, SL tay khi ATR null, đếm ngược 30s),
  `OrdersTab`, `JournalTab` (tách Paper/Live, không gộp PnL, export CSV),
  `RiskSettingsSection` (policy Paper/Live + equity Paper + kill switch,
  lưu cần checkbox xác nhận, ghi log cả Admin),
  `execution-format.ts` (helper format thuần, có test).
- Wiring: engine tạo service sau khi storage mở (cả SQLite lẫn fallback
  bộ nhớ); `onAlertBus` CONFIRM gọi service sau dispatch, không sửa
  AlertEngine; gate AlertEngine đọc thêm cờ kill switch; tick →
  `service.onTick`; TopBar badge PAPER + nút DỪNG KHẨN đỏ (Ctrl+Shift+K
  chỉ BẬT); banner đỏ toàn app khi kill switch bật; RightPanel thêm tab
  Lệnh / Nhật ký; SettingsModal thêm mục Rủi ro + cập nhật footer
  ("Paper chỉ mô phỏng, không đặt lệnh thật. Lệnh Live chưa hỗ trợ.").
- Sửa build: `packages/market-context/src/{fred,fxmacrodata,marketaux}.ts`
  import `fetchJson`/`ApiKeyStore` trực tiếp từ
  `@goldpulse/providers/src/base.js` thay vì barrel (barrel export
  `replay.ts` dùng `node:fs`, làm vỡ Vite build khi desktop thêm dep
  market-context — xem §5).

## 2. Không làm trong GD8 (ghi rõ để không ngộ nhận)

- **Không có lệnh thật.** Không MT5/EA/TCP server, không live unlock,
  không đồng bộ vị thế MT5 (S3/GD9).
- Không backtest thật, optimizer, scanner, cloud sync, mobile,
  copy-trading/signal sharing.
- Không bán AI indicators làm Pro (ai-trend chưa đạt 80%).
- Không đổi giá (Q2 vẫn mở: R1 10/18/29 vs R7 19/49); không sửa logic
  licensing GD7; không động `packages/indicators` hay file AI.

## 3. Kết quả kiểm chứng (chạy thật, ngày 2026-11-30)

- **Test: 953/953 pass, 120 file** (baseline 768/768, 103 file → +185 test,
  +17 file). Không fail, không skip. Gồm: risk 79, execution 62,
  execution-service 28, execution-ui 16, còn lại là test cũ + test
  market-context sau sửa import (40/40).
- **Coverage (vitest --coverage): tổng Lines 97,67% / Branches 88,92% /
  Functions 97,45% / Statements 97,67%** (baseline 97,41 / 88,22 /
  97,23). Riêng: `packages/risk/src` Lines 100% / Branches 98,51% /
  Functions 100%; `packages/execution/src` Lines 99,16% / Branches
  91,84% / Functions 98,7% — đều vượt mục tiêu ≥90% (tối thiểu 85%).
  Coverage desktop src không đo (config include chỉ `packages/*`, có sẵn
  từ trước).
- **Typecheck:** `tsc --noEmit` root + desktop + risk + execution +
  market-context — sạch, 0 lỗi.
- **Lint:** eslint toàn bộ file GD8 (packages risk/execution,
  execution-service/store, engine, sqlite-store, App, TopBar, RightPanel,
  SettingsModal, 4 component mới, format helper, shortcuts, store,
  market-context 3 file) — 0 lỗi, 0 cảnh báo.
- **Prettier:** toàn bộ file GD8 pass. (Prettier fail sẵn trên 26 file
  PR #2 của main — có từ trước, không phải GD8, không sửa.)
- **Vite build desktop:** pass sau khi sửa import market-context
  (`✓ built in 5.45s`, 190 modules). Trước sửa: fail vì `replay.ts`
  (`readFileSync` từ `node:fs`) — xem §5.
- **CI sau merge GD7:** run #46435195238 (push, head 0f0dd28)
  completed/success — main xanh lúc giao GD8.
- **pnpm:** `pnpm install --frozen-lockfile` pass ("Already up to date").
  Lưu ý môi trường: `pnpm install` thường fail ở bước chown lockfile
  (EPERM) — lockfile GD8 sửa tay theo pattern có sẵn rồi verify frozen.

## 4. Hành vi an toàn đã kiểm chứng bằng test (đọc code + test)

- Free + user thường → REJECTED FEATURE_NOT_ALLOWED; Admin + Free →
  được bypass license (ghi `ADMIN_BYPASS` vào risk_events),
  `isAdminTest = 1`.
- Admin KHÔNG bypass kill switch: kill switch bật → REJECTED
  KILL_SWITCH_ON cả với Admin.
- ATR null → needs-sl; confirm không SL → lỗi; SL tay sai hướng →
  giữ AWAITING_CONFIRM để sửa lại (state machine không có
  AWAITING_CONFIRM → REJECTED); SL tay đúng → FILLED.
- Hết 30s → EXPIRED; Hủy → CANCELLED_BY_USER.
- Chạm TP → journal PnL +180 USD, pnlR 1,8 (riskAmount = equity ×
  riskPct = 100 USD, xem ADR-0033 §4.17); chạm SL → −90 USD, daily loss
  90; daily loss vượt ngưỡng → alert mới REJECTED DAILY_LOSS_LIMIT.
- Tin high-impact → deferred (giữ PENDING_RISK), hết pause → xét lại
  → pending-confirm; source tin lỗi → null (fail-open).
- Kill switch bật → chặn lệnh mới + `onKillSwitchChange(true)`; tắt
  không checkbox → lỗi; tắt có checkbox → mở lại; bật KHÔNG đóng vị
  thế đang mở.
- 5 lệnh/phút → lệnh thứ 6 REJECTED RATE_LIMIT.
- Restart: vị thế mở được khôi phục từ DB + chốt TP/SL được; confirm cũ
  → EXPIRED; Intent hoãn tin cũ → xét lại ngay.

## 5. Sửa lỗi tìm được trong lúc làm (không có trong thiết kế)

1. **Vite build vỡ vì market-context import barrel providers** (mới phát
   hiện khi chạy `pnpm build`): barrel export `replay.ts` (Node-only).
   Sửa 3 file market-context sang import trực tiếp
   `@goldpulse/providers/src/base.js` (cùng pattern engine.ts đã dùng).
   Không đổi hành vi; test market-context 40/40 vẫn pass; build pass.
2. **Stage bus là `"CONFIRM"` (viết hoa)**, không phải `"confirm"` —
   service ban đầu check sai sẽ bỏ qua mọi alert thật.
3. **Re-gate ở confirm tự đếm chính mình vào maxPendingIntents** (1 ≥ 1
   → REJECT sai). Sửa: loại Intent đang xét khỏi phép đếm.
4. **`riskAmount` = equity × riskPct (100 USD), không phải lot ×
   riskPer1Lot (90 USD sau floor)** — contract của `calcLot`, xem
   ADR-0033 §4.17. Test đã sửa theo contract, không sửa package.
5. **`AlertBusPayload` export từ `@goldpulse/core`**, không phải
   `@goldpulse/alerts`; `SqlKillSwitchStore` nằm ở package execution,
   không phải risk; `OrderResult` chỉ có FILLED | REJECTED;
   `RiskIntent.takeProfit` là optional-number (không nullable);
   `JournalTrade.exitTs`/`pnl` nullable; `JournalStats` dùng `count`
   (không phải `totalTrades`); `ICalendarSource` yêu cầu field `id`.
   Tất cả đã sửa theo type thật (typecheck sạch).

## 6. Việc chưa xong / cần founder kiểm tay (như C4 của GD7)

- Chưa kiểm tay trên Windows thật: hộp xác nhận, kill switch, TP/SL tự
  chốt Paper, news pause với tin thật (FxMacroData), restore vị thế sau
  restart, Risk Settings + CSV export.
- News pause phụ thuộc API FxMacroData keyless (giới hạn gọi chưa rõ);
  fail-open nên xấu nhất là mất tính năng hoãn tin, không chặn lệnh sai.
- Tài khoản Paper là số mô phỏng (mặc định 10.000 USD), không liên quan
  tài khoản MT5 thật — cần ghi rõ trong release notes.
- Cross-compile Rust Windows trên VM Linux vẫn không làm được (thiếu
  MSVC `lib.exe` cho crate `ring`) — chỉ CI Windows kiểm chứng được
  build Tauri (.msi).
- PR chưa mở (token API không có quyền PR write — founder/parent mở
  draft PR qua trình duyệt). Không merge, không chuyển ready cho tới khi
  R7 QC xong (≥80/100, 0 Critical) + CI trên PR xanh.

## 7. Sửa sau QC R7 lần 1 (01/12/2026 — 87/100, 1 Critical, KHÔNG ĐƯỢC MERGE)

- **MT5-19 (Critical) — nới giới hạn lỗ ngày có hiệu lực ngay trong ngày.**
  Sửa: `RiskPolicy.pendingIncrease` + `splitPolicyIncrease` +
  `applyPendingIncreases` (xem ADR-0033 §4 mục 25). Tăng
  `dailyLossLimitPct` / `maxOpenPositions` / `maxLot` chỉ có hiệu lực từ
  ngày mai; giảm áp dụng ngay. Test mới: tăng khi đang bị chặn → vẫn
  REJECTED trong ngày; sang ngày mới → có hiệu lực; khởi động lại giữa
  ngày không làm mất pending cũng không áp dụng sớm; ma trận
  `splitPolicyIncrease` (kể cả maxLot null). Migration `pending_json`
  cho DB cũ đã có test.
- **MT5-15P (High) — hộp xác nhận thiếu "ký quỹ ước tính".** Sửa:
  `SymbolSpec.leverage?` (Paper spec mô phỏng mặc định 100) +
  `estimateMargin` + `PendingConfirmView.estimatedMargin/marginLeverage`
  - hàng "Ký quỹ ước tính" trong dialog (xem ADR-0033 §4 mục 26). Test
    mới: đủ 8 trường, margin XAUUSD lot 0.06 @ 3650 = 219 USD.
- **Kiểm chứng sau sửa (R4 chạy lại, 01/12/2026):** toàn bộ test
  1049/1049 pass, 131/131 file (+14 test mới so với 1035); coverage
  Lines 97,74% | Branches 89,40% | Functions 97,53%; typecheck root +
  desktop OK, ESLint OK, Prettier sạch, Vite build OK. CI PR #10 đã xanh
  trước đó (run #46642113347, 19:10:48 +07) — CI của commit sửa sẽ kiểm
  riêng sau khi đẩy. Chờ R7 QC lại phần sửa rồi mới merge (theo R6).
