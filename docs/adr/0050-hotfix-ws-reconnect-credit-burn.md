# ADR-0050 — Hotfix: vòng reconnect WS đốt credit + chart trống (v0.2.1)

- **Ngày:** 2026-12-04
- **Người viết:** R4
- **Trạng thái:** Chấp nhận (thiết kế R3; chờ R7 QC + R6 quyết merge)
- **Liên quan:** Thiết kế R3 `Thiet-ke-Hotfix-WS-Reconnect-R3.md`; điều tra tái hiện `R4_Dieu-tra-tai-hien-2026-12-04.md`; điều tra tray icon `R4_Dieu-tra-tray-icon-canh-bao_2026-12-04.md` (tách lát riêng, không trong PR này); D-10/D-47 (cổng pháp lý theo nghĩa)
- **Nền:** `origin/main` **f27fcfa** (PR #25 R-01 workflow fix đã merge; v0.2.0 đã tag). Baseline đo lại trên worktree trước khi code: **1357/1357, 159 file**.

## Bối cảnh

Chiều 04/12, sau khi v0.2.0 đã cài trên máy Founder, lỗi "không có dữ liệu" tái hiện lúc ~14:25 dưới dạng mới: M1 trống trở lại, đèn vàng, độ trễ 20.084 ms, Credit **275/800** (lúc 14:12 chỉ 21/800 — **+254 trong ~13 phút, ~20/phút**). R4 chứng minh bằng code: `ws.onopen` reset `reconnectAttempt = 0` (`twelvedata.ts:430`) nên vòng mở-rồi-rớt không bao giờ tăng backoff — lần reconnect sau luôn chờ đúng 1 giây; mỗi lần "connected" tốn 1 credit ws-subscribe + vá gap. REST đã bị chặn bởi hàng đợi D-29 (8/phút, tối đa ~112 trong 13 phút) nên ≥ ~142 trong 254 credit là ws-subscribe — không mâu thuẫn với bucket (bucket chỉ áp cho REST). Ở tốc độ ~20/phút, ngân sách ngày 800 cạn trong ~26 phút. Chart trống là lỗi hiển thị: header giá + last-value line chứng minh series có dữ liệu; cơ chế khả dĩ nhất là visible range kẹt sau chu kỳ xóa → nạp lại (chưa chứng minh tuyệt đối từ code tĩnh — xem §5 + O-HF-3).

## Quyết định

### 1. Backoff reset chỉ sau > 30 giây ổn định (sửa gốc)

- `ws.onopen` chỉ ghi `connectedAtMs = Date.now()`, **bỏ dòng reset `reconnectAttempt = 0`**.
- `handleSocketDown`: `stable = connectedAtMs !== null && Date.now() - connectedAtMs >= 30_000`. Ổn định → `reconnectAttempt = 0` **và** `fastDropCount = 0` (lần rớt này là sự cố mới). Không ổn định → giữ nguyên attempt, tăng 1 lần duy nhất như cũ (`delay = nextBackoffDelayMs(attempt); attempt += 1`). Socket chưa từng mở (`connectedAtMs === null`) → không ổn định → backoff tăng dần tới trần 30s.
- `subscribe()` giữ reset `attempt = 0` + `fastDropCount = 0` (subscribe mới có chủ ý) + đóng breaker + xóa `connectedAtMs` (subscribe mới chưa mở mà dùng moc cũ sẽ tính sai "ổn định").
- Ngưỡng 30 giây: > 3 heartbeat 10 giây (chứng minh endpoint thật sự dùng được) và bằng trần backoff.
- Hành vi sau sửa: mở → rớt sau 2s → chờ 1s → mở → rớt sau 2s → chờ 2s → … → trần 30s. Mở → sống 40s → rớt → chờ 1s (chu kỳ mới).

### 2. Circuit breaker sau 5 lần rớt nhanh → nghỉ 60 giây

- `fastDropCount` (khởi 0): mỗi lần rớt nhanh (< 30s) → +1; kết nối ổn định > 30s → về 0 (cùng lúc với reset attempt ở §1); `subscribe()` mới → về 0.
- `fastDropCount >= 5` → `openBreaker()`: hủy timer reconnect đang chờ, emit status `"circuit-open"`, ghi `breakerOpenedAtMs = Date.now()`, hẹn 1 socket thăm dò sau 60.000 ms (half-open). **Không reset `fastDropCount` khi mở breaker** — thăm dò rớt nhanh phải mở lại breaker ngay, không được thử thêm 5 lần nữa.
- Thăm dò sống > 30s → đóng breaker: timer ổn định (đặt lúc thăm dò mở, chỉ khi breaker đang mở) xóa `breakerOpenedAtMs` + `fastDropCount = 0` + `reconnectAttempt = 0`; status `"connected"` như thường. Thăm dò rớt nhanh → mở lại breaker thêm 60s (cố định, không tăng).
- Hủy: `unsubscribe()` hủy cả timer breaker + timer reconnect + timer ổn định + đóng socket; `subscribe()` mới đóng breaker ngay.
- Mức đốt tối đa sau sửa (tính tay, R7 kiểm): endpoint chết hẳn ≈ 5 subscribe nhanh (~15s) + 1 thăm dò/60s + vá gap tối đa 1 lần/60s/gap ≈ **~1–2 credit/phút** (so với ~20/phút).
- Trạng thái mới `"circuit-open"` (`ProviderStatus` += 1 member; `createStatusSubject` pass-through, không đổi): `computeLight` → **vàng** (suy giảm có chủ ý, không phải đỏ); `onStatus` ghi credit ws-subscribe khi reconnect thành công với `prevStatus === "reconnecting" || prevStatus === "circuit-open"` (thăm dò thành công là 1 subscribe mới — không ghi sẽ lệch ledger theo hướng ngược lại); `effectiveProviderStatus` pass-through sẵn, không đổi.
- Panel nguồn + StatusBar: hiển thị "WS tạm dừng N giây — quá nhiều lần rớt liên tiếp, thử lại tự động" + số giây còn lại (tính từ `breakerOpenedAtMs + 60_000 − now`, panel refresh theo timer 1 giây sẵn có — không thêm timer mới). Chuỗi chẩn đoán, không cần R5 duyệt từ ngữ.
- Provider expose: `circuitState(): { open, openedAtMs, cooldownMs }` + `lastClose` (xem §4) — Hub đọc qua provider để đưa vào source state; không thêm event bus mới.

### 3. Gap vá lỗi chờ 60 giây (không thử lại ngay vòng "connected" sau)

- `Gap` thêm field tùy chọn `nextRetryAtMs?: number` (mặc định 0 = tới hạn thử; backward compatible).
- Khi vá lỗi (catch — gồm 429 sau retry nội bộ của `fetchJson`): ghi `nextRetryAtMs = Date.now() + 60_000` thay vì đưa gap về hàng đợi thử ngay. `patchGaps`/`patchHtfGaps` bỏ qua gap chưa tới hạn (giữ trong danh sách, không gọi history). Vá thành công → gap biến mất như hiện tại.
- Bucket còn thiếu sau vá HTF (`missingBuckets`) cũng mang `nextRetryAtMs` như gap thường (cùng bản ghi — không tách loại gap mới).
- Không giới hạn số lần thử: gap vẫn hiển thị "gap chưa vá" trong data quality như hiện tại (không giấu dữ liệu thiếu); bỏ hẳn gap là quyết định dữ liệu — ngoài hotfix.
- Ngưỡng 60 giây: >> thời gian refill hàng đợi D-29 (7,5s/credit) và >> retry-after 429 thường gặp; ngăn hàng đợi D-29 (dùng chung cho `/quote` serverTime sync + silver poller) bị lấp đầy bởi retry gap.

### 4. Ghi mã/reason khi socket đóng (chẩn đoán bền)

- `ws.onclose = (e) => handleSocketDown({ code: e.code, reason: e.reason })`; `ws.onerror = () => handleSocketDown({ code: null, reason: "error" })` (error event không mang code). Lưu `lastClose: { code, reason, atMs, attempt }` trên provider; expose qua getter cho Hub/panel. Console log 1 dòng mỗi lần đóng (devtools; reason cắt 200 ký tự; không chứa key — code/reason không mang credential).
- Ghi lastClose **trước** guard reconnectTimer (onerror thường chạy trước onclose nên dòng sau — có mã thật — phải ghi đè dòng trước chỉ "error"), nhưng **sau** guard unsubscribed (đóng có chủ ý khi unsubscribe không phải là sự cố, không ghi).
- **Bảng tra mã đóng:** 1000 bình thường; 1001 going away (endpoint/server đi); 1006 đóng bất thường (không có close frame — mạng chết / server giết kết nối, hay gặp nhất với trial WS); 1008 vi phạm policy (vd. subscribe sai / vượt quyền); 1011 lỗi server; 1012 service restart; 1013 thử lại sau. Mã 1006 + reason rỗng → nghiêng về mạng/server; 1008/1011 → nghiêng về phía provider/tài khoản trial.
- **Lưu bền — bảng `diagnostic_events` (migration v4):** `id INTEGER PK AUTOINCREMENT, ts INTEGER NOT NULL, kind TEXT NOT NULL, detail TEXT NOT NULL`, `kind ∈ {"ws-close", "chart-refill", "chart-cleared"}`; `detail` là JSON. Prune 200 dòng gần nhất khi insert (mẫu prune của `credit_usage_daily`).
- **Đường ghi (mẫu `CreditUsageStore` V11-3, không thêm Rust command):** Hub giữ `lastWsClose` (dòng mới nhất, để panel hiển thị) và phát event bus `"diagnostic"`; desktop engine ghi vào SQLite qua adapter `DiagnosticEventsStore` mới (+ `DesktopStorage.diagnosticEvents`, switchable bo-nho → SQLite như credit). Không ghi log file, không viewer UI trong hotfix (O-HF-2).
- **Hiển thị:** section nguồn của Decision Panel thêm 1 dòng chẩn đoán: "Socket đóng lần cuối: mã 1006 (đóng bất thường) lúc 14:25:31, lần thử 3" (lấy từ `lastWsClose`; không có thì không hiện dòng). Chuỗi chẩn đoán, không cần R5 duyệt.
- **⚠️ VA CHẠM MIGRATION:** thiết kế V11-4b (§11) đã đăng ký migration v4 cho `risk_accounts` + `risk_config_log`. Hotfix đi trước → **hotfix lấy v4, V11-4b dời sang v5** khi R4 code (R3 đã ghi chú vào file thiết kế V11-4b; R6 nhắc R4 khi giao V11-4b).

### 5. Chart trống: reset time scale khi nạp lại sau khi rỗng

- Chỉ tách nhánh `prev === null` (trạng thái trước đó là rỗng; lần chạy đầu tạo series đã đi nhánh riêng nên `prev === null` ở đây chỉ xảy ra sau khi dữ liệu từng bị xóa) ra khỏi điều kiện nạp lại chung: nhánh này `scrollToRealTime()` (lightweight-charts v5 — đã xác minh API trên ^5.0.8 đã cài) + `savedRangeRef.current = null` (không cho code đồng bộ pane áp lại range cũ ngay sau đó) + log `chart-refill` {symbol, timeframe, m1Length, firstTs, lastTs, prevSavedRange (from/to hoặc null)}.
- Nhánh còn lại (vá lịch sử / firstTs đổi / độ dài thay đổi) giữ nguyên — **không** reset (giữ vị trí scroll của người dùng).
- Khi dữ liệu về rỗng (`displayCandles.length === 0` → `setMainData(series, [])`): log `chart-cleared` {symbol, timeframe, prevLength}.
- Không hiện log này ra UI (chỉ trong bảng diagnostic). **Không tuyên bố "đã sửa chắc chắn lỗi chart trống"** cho tới khi Founder kiểm tay — hotfix sửa cơ chế khả dĩ nhất + ghi log để lần sau xác nhận hoặc loại trừ giả thuyết range kẹt.

## File thay đổi

| File                                               | Thay đổi                                                                                                                                                                                                                                         |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/providers/src/twelvedata.ts`             | §1 (connectedAtMs, bỏ reset ở onopen, stable-gate) + §2 (fastDropCount, breaker, timer thăm dò, timer ổn định, emit "circuit-open") + §4 (bắt CloseEvent, lastClose, circuitState())                                                             |
| `packages/core/src/types.ts`                       | `ProviderStatus` += `"circuit-open"`; thêm `WsCloseInfo`, `CircuitState`, `DiagnosticEventKind`, `DiagnosticEvent`, `DiagnosticEventPayload`; `IMarketDataProvider` thêm `lastClose?` + `circuitState?()` (tùy chọn — AllTick/Binance không đổi) |
| `packages/core/src/market-data-hub.ts`             | §2 (light vàng + credit khi thăm dò thành công) + §3 (`Gap.nextRetryAtMs` + cooldown 60s) + §4 (giữ `lastWsClose`, phát event `"diagnostic"`, `SourceState` thêm `lastWsClose` + `circuitState`)                                                 |
| `packages/core/src/event-bus.ts`                   | Event `"diagnostic"` (payload `DiagnosticEventPayload`)                                                                                                                                                                                          |
| `packages/core/src/sqlite-migrations.ts`           | Migration **v4**: bảng `diagnostic_events` + `V4_SCHEMA_VERSION`/`V4_TABLES`, `LATEST_SCHEMA_VERSION` 3 → 4                                                                                                                                      |
| `packages/core/src/diagnostic-events-store.ts`     | **Mới** — adapter store (mẫu CreditUsageStore): `InMemory` + `SqlJs` + `Switchable`                                                                                                                                                              |
| `packages/core/src/index.ts`                       | Export module mới                                                                                                                                                                                                                                |
| `apps/desktop/src/engine/sqlite-store.ts`          | `DesktopStorage` += `diagnosticEvents` (SqlJs khi bền, InMemory khi fallback)                                                                                                                                                                    |
| `apps/desktop/src/engine/engine.ts`                | Nối event `"diagnostic"` → store; `logDiagnostic()` public (không throw) + `EngineHandle`; `initStorage` switchTo; `buildDecisionPanelView` thêm `lastWsClose` + `circuitBreaker`; `noteFor` thêm note breaker (StatusBar)                       |
| `apps/desktop/src/engine/decision-panel-view.ts`   | View thêm `lastWsClose` + `circuitBreaker`                                                                                                                                                                                                       |
| `apps/desktop/src/components/ChartCell.tsx`        | §5 (tách nhánh `prev === null`, `scrollToRealTime`, clear `savedRangeRef`) + log `chart-cleared`/`chart-refill`                                                                                                                                  |
| `apps/desktop/src/components/DecisionPanel.tsx`    | Dòng chẩn đoán socket đóng lần cuối + dòng trạng thái circuit breaker (số giây còn lại)                                                                                                                                                          |
| `apps/desktop/src/i18n.ts`                         | Key mới cho 2 dòng trên + bảng tra mã đóng (vi + en, chẩn đoán — không cần R5 duyệt từ ngữ)                                                                                                                                                      |
| `docs/adr/0050-hotfix-ws-reconnect-credit-burn.md` | File này                                                                                                                                                                                                                                         |
| `docs/huong-dan-su-dung.md` + `docs/user-guide.md` | 1 đoạn ngắn: trạng thái "WS tạm dừng" nghĩa là gì + Founder làm gì khi thấy                                                                                                                                                                      |

Không đụng: `packages/providers/src/alltick.ts` / `binance.ts` (O-HF-1), silver poller (P1), `packages/execution/*`, `packages/backtest/*`, `packages/decision/*` (V11-4b), ledger (không điều chỉnh số đã đốt), `packages/risk/*`, version (bump 0.2.1 là bước riêng sau merge).

## Kiểm chứng

- `twelvedata.test.ts`: 20 → 29 test (+9): backoff 1s/2s/4s sau rớt nhanh; reset sau ổn định 31s; 5 rớt nhanh → `"circuit-open"` + không mở socket trong 60s; hết 60s → thăm dò 1 lần; thăm dò ổn định → đóng breaker + counter về 0; thăm dò rớt nhanh → mở lại 60s; unsubscribe khi breaker mở → không thăm dò; close code/reason được bắt (1006, 1011, null/error); đóng khi chưa từng mở → delay tăng dần. Test "reconnect" cũ pass không sửa (lần rớt đầu: delay 1s như cũ).
- `market-data-hub.test.ts`: +5 test: gap M1 lỗi → bỏ qua khi chưa đủ 60s, thử lại sau 60s; thăm dò thành công sau `"circuit-open"` → ghi đúng 1 credit ws-subscribe; `patchHtfGaps` bỏ qua gap chưa tới hạn; Hub phát event `"diagnostic"` + `getSourceState().lastWsClose` đúng mã/reason; `computeLight` vàng khi `"circuit-open"`.
- `diagnostic-events-store.test.ts` (**mới**, 5 test): InMemory record/recent/prune/clear; SqlJs record/recent/prune-200/clear + bền qua reopen; Switchable migration bo-nho → SQLite.
- `sqlite-migrations.test.ts`: cập nhật theo v4 (11 bảng, `LATEST_SCHEMA_VERSION` = 4, down 4 → 0/1/2, bước 3 → 4) + 1 assertion `toVersion` trong `v11-3-sqlite-credit-usage.test.ts` (3 → 4); không thêm test mới ở 2 file này.
- `decision-panel.test.ts`: `fullView()`/`emptyView()` thêm `lastWsClose` + `circuitBreaker`; +3 test (dòng socket đóng hiển thị đúng "mã 1006 (đóng bất thường) lúc 19:00:00, lần thử 3" vi / "code 1011 (server error) at 19:00:00, attempt 1" en + dòng breaker + số giây còn lại; không có thì không hiện dòng) + 12 key mới vào danh sách kiểm i18n.
- Full suite trên worktree: **160 file, 1380/1380** (baseline f27fcfa 159 file, 1357/1357 → +1 file mới, +23 test), 0 hồi quy; typecheck (root + desktop) / ESLint / Prettier / `vite build` đạt. Lưu ý: 2 lần chạy full suite đầu mỗi lần có đúng 1 fail là `series.test.ts` ("advance 1 nen moi nhanh") — test flaky đã biết từ hotfix #3 (R6 đã hoãn điều tra sang sau 04/12), không liên quan hotfix này (không đụng indicators); chạy lại file đó pass, và lần chạy full suite cuối: **1380/1380**.
- Kiểm tay của Founder (quyết định đạt hay không — CI không đo được): cài v0.2.1, chạy live vàng ~30 phút, xác nhận (a) Credit chỉ tăng theo usage thật; (b) chart hiện nến; (c) nếu WS rớt: panel hiện "WS tạm dừng 60 giây" + không reconnect dồn dập; (d) nếu chart trống lại: log `chart-refill` có dòng tương ứng. R6 tổ chức 1 lần (mẫu D-30: hỏi 1 lần, không nhắc).

## Lệch khỏi thiết kế

1. **§5.2, "Hub giữ `lastWsClose` + `lastChartRefill`":** Hub chỉ giữ `lastWsClose` (dòng duy nhất panel hiển thị). `lastChartRefill` không giữ trong Hub — event chart-refill/chart-cleared do ChartCell log trực tiếp qua `engine.logDiagnostic()` vào bảng SQLite (§6.3 nói rõ "không hiện log này ra UI"), không có nơi nào đọc lại dòng mới nhất trong phiên. Đủ cho chẩn đoán lần sau (đọc bảng), không thêm API Hub → ChartCell chỉ để giữ 1 dòng không hiển thị.
2. **§7, test ChartCell:** không viết được test render ChartCell trong setup hiện tại — vitest chạy env `node`, không có jsdom/testing-library; test ChartCell duy nhất hiện có (`chartcell-indicator-draw.test.ts`) chỉ kiểm logic thuần (indicator engine), không render component. Nhánh `prev === null` nằm trong `useEffect` nên không kiểm được qua SSR (`renderToStaticMarkup` không chạy effect). Không thêm dependency test mới trong hotfix. Hành vi nhánh này được xác minh bằng typecheck + `vite build` + đọc code (8 dòng), và kiểm tay Founder §7 (c) + (d) là cổng quyết định. Nếu R6 muốn test render ChartCell sau này thì cần thêm jsdom + @testing-library/react (lát riêng).
3. **§5.1, console log:** reason cắt 200 ký tự khi log ra devtools (reason do server trả, có thể dài); `lastClose`/detail JSON trong SQLite giữ nguyên reason đầy đủ.
