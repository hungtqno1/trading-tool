# ADR-0015 — GĐ4 nhóm D: slice cảnh báo + tích hợp UI desktop + system tray

Ngày: 2026-11-29 · Trạng thái: Chấp nhận · Phạm vi: Giai đoạn 4, nhóm D
(tích hợp UI desktop + tray) · Liên quan: tài liệu thiết kế §8–§11, FR-21,
ADR-0010 (engine chỉ báo tăng dần), ADR-0012 (rule engine),
ADR-0013 (alert engine), ADR-0014 (dispatcher + Telegram),
docs/gd3-ui-spec.md, docs/gd4-rule-spec.md

## Bối cảnh

Nhóm D làm song song với nhóm A/B/C trên cùng working tree. Khi nhóm D
bắt đầu, `packages/alerts` chỉ có `types.ts` + `state-machine.ts` trong
barrel — chưa có module GĐ4. **Trong lúc nhóm D làm việc, nhóm A/B/C đã
hạ cánh** `rules.ts` (RuleStore), `evaluator.ts`, `engine.ts`
(AlertEngine), `dispatcher.ts` (NotificationDispatcher), `telegram.ts`
(TelegramChannel), `log.ts` (AlertLog), `presets.ts` — nhưng barrel
`packages/alerts/src/index.ts` **vẫn chỉ export types + state-machine**.
Nhóm D không được sửa `packages/alerts/src/*` (kể cả `index.ts`) nên
tích hợp bằng **deep import** theo đúng tiền lệ ADR-0010 (providers):
`@goldpulse/alerts/src/engine.js`, `.../dispatcher.js`, `.../rules.js`,
`.../telegram.js`, `.../log.js`, `.../presets.js`, `.../evaluator.js`
(chỉ lấy kiểu). Khi barrel được cập nhật thì đổi về import từ
`@goldpulse/alerts` và ghi ADR mới — **báo điều phối viên**: barrel
chưa export module GĐ4.

Môi trường làm việc: VM này không có `pnpm`, `cargo`/`rustc` — không
build được Rust, không chạy `pnpm install` để tái sinh lockfile.
`apps/desktop` chưa có `@tauri-apps/api` lẫn
`@tauri-apps/plugin-notification` trong `node_modules`.

## Quyết định

### 1. Định nghĩa "số cảnh báo đang chạy" (StatusBar + tab Alerts)

Số rule **đang bật** (`rule.enabled`) mà máy trạng thái của nó đang ở
**ARMED hoặc PRE_ALERT**. Rule tắt, IDLE, CONFIRMED, CANCELLED,
COOLDOWN đều không tính. Hàm `countRunningAlerts()` trong `store.ts`
là nguồn chân lý duy nhất cho con số này (StatusBar và RightPanel cùng
dùng); engine đồng bộ trạng thái máy vào store qua `setAlertState()`
sau mỗi lần bơm tick/nen (no-op khi không đổi nên không gây re-render
liên tục).

### 2. Store slice cảnh báo (`apps/desktop/src/store.ts`)

- `rules: AlertRule[]` persist localStorage key
  `goldpulse.alerts.rules.v1` qua **`RuleStore.toJSON()/fromJSON()`**
  của nhóm A (validate + điền mặc định) — **chỉ lưu rule, không lưu
  key/token nào**.
- `AlertRule` đã có `enabled: boolean` và `name: string` (nhóm A thêm
  trong lúc làm song song) nên bật/tắt giữ trực tiếp trên rule
  (`setAlertRuleEnabled` = patch `enabled` + persist), không còn bảng
  riêng ở store.
- `activeAlerts: AlertEvent[]` giữ sự kiện PRE/CONFIRM mới nhất theo
  rule; CANCEL xóa mục của rule đó. `alertLog: AlertLogEntry[]` dùng
  **kiểu của nhóm B** (`packages/alerts/src/log.ts`: AlertEvent +
  `note?`); engine sync toàn bộ log qua `setAlertLog()` (mới nhất
  trước, tối đa 200 mục). `markAlertDelivered` ở store đã bỏ — kênh
  đã gửi do Dispatcher ghi vào AlertLog chung rồi sync về.
- `alertStates: Record<ruleId, AlertState>` do engine cập nhật;
  `soundEnabled` (mặc định bật), `alertDialogOpen` +
  `alertDialogPrefill` phục vụ Alt+A / nút chuông.
- Thêm `"@goldpulse/alerts": "workspace:*"` vào
  `apps/desktop/package.json` (import đúng tên package). **Lưu ý cho
  điều phối viên:** `pnpm-lock.yaml` chưa được tái sinh trên VM này
  (không có pnpm) — cần chạy `pnpm install` trước CI; nếu CI dùng
  `--frozen-lockfile` thì phải cập nhật lockfile trước. Symlink
  `apps/desktop/node_modules/@goldpulse/alerts` đã tạo tay để test/build
  local chạy được.

### 3. Nối AlertEngine thật (`apps/desktop/src/engine/engine.ts`)

- **1 AlertEngine + 1 RuleStore + 1 AlertValuesProvider cho mỗi
  (symbol, timeframe)** có rule. AlertEngine của nhóm B phục vụ một
  symbol + một khung (ghi trong doc của họ: "mỗi engine instance phục
  vụ một symbol + một khung, hoặc app lọc trước khi gọi"), nên desktop
  lọc rule theo key và đồng bộ RuleStore từng key từ zustand store
  (`syncAlertEngines`, chạy mỗi lần store đổi + mỗi lần bơm tick).
  Rule mới/sửa/xóa/tắt được phản ánh vào RuleStore tương ứng; key hết
  rule thì hủy engine.
- **AlertValuesProvider** (class trong `engine.ts`, export để test):
  snapshot cho `evaluateRule` — `indicators` dạng
  `{[defId]: {[output]: value}}`, `prevIndicators`, `price`,
  `prevPrice`, `atr` (ATR(14)). Dùng chung engine chỉ báo tăng dần
  (ADR-0010): mỗi defId giữ 1 `IndicatorEngine`, `advance()` chỉ tính
  điểm mới, không có điểm mới thì giữ giá trị cũ. Chỉ tính các defId
  rule dùng + ATR(14). Quy ước địa chỉ theo evaluator của nhóm B:
  `"price"`, `"atr"`, `"<defId>.<output>"`.
- **Lái engine:** bus `tick` → `pumpAlertsFor(symbol, price)`:
  phát hiện rollover (mốc mở nến đổi) → `onCandleClose(nến trước)`
  rồi `onCandleUpdate(nến đang chạy)`; bus `candle:close` (không mang
  symbol) chỉ bắt rollover còn sót qua `pumpAlertsOnClose()`. Candle
  không mang symbol/timeframe nên desktop tự định tuyến theo key.
  `AlertEngine.start()` tự đăng ký `tick` để ghi `lastTickMs`.
- **DataGate** nối thẳng Hub: `isReliable` =
  `hub.isDataReliable`, `paused` = `hub.alertsPaused(symbol,
nowMs())`, `hasRealData` = có nến M1 thật (`missing !== true`).
  Lưu ý nhóm B đã sửa `isDataReliable` (GD4): symbol chưa từng
  `start()` thì trả `false` thay vì `true`.
- **Máy trạng thái / TC-07 / stability / cooldown** thuộc về
  AlertEngine của nhóm B (IDLE → ARMED → PRE_ALERT →
  CONFIRMED/CANCELLED → COOLDOWN → IDLE; ổn định ≥ stabilitySec **và**
  ≥ 3 tick; PRE chỉ khi còn lại ≥ lead time hiệu dụng; ARMED chưa đạt
  PRE thì reset lặng ở lúc đóng nến). Desktop không can thiệp.
- **Reset:** đổi/sửa rule, tắt rule (engine tự bỏ runtime), xóa rule,
  `stopSymbol()` (hủy engine của mã đó, state về IDLE), đổi chế độ
  nguồn.
- `EngineHandle` thêm `indicatorSnapshot(symbol, timeframeMinutes)`
  (đọc từ provider của key tương ứng; `null` khi chưa có rule cho
  key đó) và `alertStateOf(ruleId)` (đọc trực tiếp `stateOf` của
  engine, fallback store).

### 4. Dispatcher thật (`NotificationDispatcher` của nhóm C)

- Một `NotificationDispatcher` dùng chung, log là `AlertLog` chung
  với các AlertEngine. Bus `alert:pre/confirm/cancel` →
  `onAlertBus`: tìm entry trong log chung → `recordAlertEvent` (hiện
  ở tab Alerts ngay) → `dispatcher.dispatch(entry, rule)` →
  `syncAlertStore()` (log + state về zustand store).
- **Senders do desktop cung cấp:**
  - **popup:** `store.setNotice(formatAlertPopup(event, rule))` —
    1 dòng + "Không phải khuyến nghị đầu tư." (App đã có toast
    trong app tự xóa sau 4 giây).
  - **sound:** WebAudio beep (880 Hz sine; PRE 1 tiếng, CONFIRM 2
    tiếng). Tắt âm thanh hoặc không bip được thì **throw** để
    Dispatcher không tính là delivered (không làm giả đã gửi).
    Toggle ở store + tab Alerts.
  - **toast:** `sendToast()` import động
    `@tauri-apps/plugin-notification` với `@vite-ignore`; thất bại
    thì throw → không tính delivered. **Không fallback lặng sang
    popup** (sẽ ghi sai kênh đã gửi) — xem mục 5.
  - **telegram:** `TelegramChannel` thật của nhóm C với credential
    store tạm trả `null` → `send()` trả `{ok:false}` không gọi mạng,
    không bao giờ tính delivered. Cần bot token + chat ID của user
    (màn Cài đặt GĐ5, Windows Credential Manager) mới bật được.
- **Cooldown gửi tin 60 giây** theo rule + stage là mặc định của
  Dispatcher (TC-08, tính theo wall-clock `Date.now()`): PRE và
  CONFIRM không chặn nhau, nhưng 2 PRE cùng rule trong 60 giây
  wall-clock thì chỉ gửi lần đầu. Trên replay demo chạy nhanh hơn
  thời gian thật thì đây là giới hạn đã biết.

### 5. System tray + Windows toast (`apps/desktop/src-tauri/`)

- **Tray làm bằng Tauri 2 core, không thêm dependency:**
  `TrayIconBuilder` + menu (`MenuBuilder`/`MenuItemBuilder`) với 3 mục:
  "Hiển thị / Ẩn", "Cảnh báo đang chạy: N", "Thoát". Đóng cửa sổ thì
  ẩn xuống tray thay vì thoát (`CloseRequested` → `prevent_close()` +
  `hide()`), chỉ khi chạy Tauri thật. Thoát hẳn chỉ qua menu tray.
- **Giới hạn đã biết:**
  - Mục "Cảnh báo đang chạy: N" hiển thị **số lúc mở app** (0 khi mới
    mở). Frontend chưa có `@tauri-apps/api` nên không gọi được lệnh
    Rust để cập nhật số này khi đang chạy. Hướng sửa: thêm
    `@tauri-apps/api` + một Tauri command `set_tray_alert_count(n)`
    rồi gọi từ engine mỗi khi số lượng đổi — để cho nhịp sau, không
    làm giả số liệu.
  - Icon tray dùng icon mặc định của app (không set icon riêng).
  - **Code Rust chưa được biên dịch trên VM này** (không có cargo);
    CI Windows là nơi kiểm chứng build. Nếu `MenuItemBuilder` /
    `TrayIconBuilder` lệch API ở bản Tauri đang dùng thì CI sẽ báo và
    sửa theo lỗi biên dịch — logic không đổi.
- **Toast: KHÔNG thêm plugin.** Lý do: thêm `tauri-plugin-notification`
  cần đồng thời (a) `Cargo.toml` + `main.rs` `.plugin(...)` + quyền
  trong `capabilities/default.json`, (b) thêm
  `@tauri-apps/plugin-notification` vào `apps/desktop/package.json`
  **và** tái sinh `pnpm-lock.yaml` — việc (b) không làm được trên VM
  này (không có pnpm) nên thêm nửa vời sẽ làm hỏng build
  (`--frozen-lockfile`) hoặc chạy lỗi. `sendToast()` sẽ tự gửi toast
  thật ngay khi plugin được cài mà không cần đổi code TS. Các bước
  cài plugin khi điều phối viên quyết định (chạy trên máy có pnpm +
  cargo):
  1. `pnpm --filter @goldpulse/desktop add @tauri-apps/plugin-notification`
     (tái sinh lockfile).
  2. `Cargo.toml`: thêm `tauri-plugin-notification = "2"`.
  3. `main.rs`: thêm `.plugin(tauri_plugin_notification::init())`.
  4. `capabilities/default.json`: thêm quyền notification theo tài liệu
     plugin (`notification:default` hoặc `allow-notify` +
     `allow-request-permission` tùy bản plugin).
  5. Kiểm chứng build Windows trên CI rồi mới coi toast là thật.

### 6. UI cảnh báo

- **Dialog tạo cảnh báo** (`components/AlertDialog.tsx`, mở từ nút
  chuông TopBar, nút chuông toolbar, Alt+A): dùng **preset thật của
  nhóm A** (`createTrendMomentumRules` — 4 điều kiện: EMA nhanh cắt
  EMA chậm + SuperTrend + RSI cắt MA + ADX > 20, SL 1.5×ATR / TP
  3×ATR; `createPriceRule` cho cảnh báo giá), ghi đè id/kênh/lead/
  cooldown theo lựa chọn trong dialog; hoặc tùy chỉnh đơn giản
  (1 điều kiện: mã + khung lấy từ cell đang active, hướng, kênh,
  cooldown, lead time). Không chọn kênh nào thì báo lỗi (RuleStore
  yêu cầu channels không rỗng). Mọi thông báo mang dòng "Không phải
  khuyến nghị đầu tư." Nhãn vi + key en tương ứng trong `i18n.ts`
  (key `notice.alertGd4` đã xóa cùng mọi chỗ dùng).
- **Alt+A / nút chuông toolbar:** giá con trỏ lấy từ
  `chart-registry.getLastCrosshairPrice()`. Registry đã có hàm ghi
  (`setLastCrosshairPrice`) nhưng **ChartCell/ChartArea chưa gọi** —
  đó là file của nhóm khác, nhóm D không chạm. Cho đến khi nhóm sở
  hữu ChartCell nối 3 dòng gọi hàm này trong handler crosshair, Alt+A
  dùng giá tick mới nhất và dialog ghi rõ nguồn giá ("Không lấy được
  giá con trỏ — dùng giá tick mới nhất").
- **RightPanel tab "alerts":** danh sách rule thật (trạng thái máy,
  bật/tắt theo `rule.enabled`, xóa), sự kiện PRE/CONFIRM đang chạy,
  nhật ký (giờ, mã, hướng, giá, giai đoạn, kênh đã gửi — mã/hướng
  tra từ rule theo `ruleId` vì entry log không mang symbol/side),
  toggle âm thanh, ghi chú Telegram tắt.
- **StatusBar:** số cảnh báo đang chạy thật theo định nghĩa mục 1.
- **TC-07:** dialog dùng `AlertStateMachine.effectiveLeadTimeSec()`
  có sẵn — khung ≤ M2 thì lead time tự giảm còn 50% độ dài nến và
  hiển thị rõ số giây hiệu dụng.

### 7. Giới hạn đã kiểm chứng: cảnh báo KHÔNG bắn trên replay demo

AlertEngine (nhóm B) yêu cầu ổn định ≥ 3 tick **và** ≥ 3 giây
**trong cùng 1 nến**, và reset ARMED lặng ở mỗi lần đóng nến
(`handleClose`). Dữ liệu demo chỉ phát **1 tick/nến M1** nên
`metCount` không bao giờ đạt 3 trong một nến — rule luôn dừng ở
ARMED. Đã kiểm chứng bằng test (`alert-runtime.test.ts`): rule giá
luôn đúng chạy 100 nến demo vẫn chỉ ở ARMED, log trống. Đây là đặc
tính của engine + độ hạt dữ liệu demo, **không phải lỗi routing**
của nhóm D: cùng chuỗi đó với dữ liệu từng giây
(`alert-wiring.test.ts`, RSI thật vượt 60) thì PRE → CONFIRM →
popup chạy đủ. Hệ quả cho artifact/bàn giao (mục 8):

- Trên web artifact (chế độ demo): dialog tạo rule, tab Alerts,
  số "đang chạy" (đếm ARMED) đều chạy thật; **popup kích hoạt thì
  không bao giờ bắn** cho tới khi có dữ liệu live nhiều tick/nến
  hoặc fixture demo từng giây.
- Muốn demo bắn được cảnh báo thì cần một trong hai việc (ngoài
  phạm vi nhóm D): (a) fixture demo từng giây, hoặc (b) nhóm B
  xem lại ngữ nghĩa reset ARMED ở cuối nến / đếm ổn định xuyên
  nến cho trường hợp 1 tick/nến.

### 8. FR-21 auto-update: KHÔNG làm ở GĐ4

Theo tài liệu thiết kế §11, updater thuộc GĐ6 ("Đóng gói, ký số,
auto-update"). GĐ4 chỉ làm tray + thông báo; auto-update tách sang
GĐ6, không thêm code updater ở đây.

## Độ lệch so với nhiệm vụ gốc

1. Barrel `packages/alerts/src/index.ts` **vẫn chưa export** module
   GĐ4 dù module đã hạ cánh → nhóm D dùng deep import (tiền lệ
   ADR-0010), **không tự sửa index.ts** — báo điều phối viên.
2. `AlertRule` đã có `enabled` + `name` (nhóm A thêm trong lúc làm
   song song) → bật/tắt giữ trên rule, không còn bảng riêng ở store.
3. `AlertLogEntry` lấy từ `log.ts` của nhóm B (không còn kiểu tạm
   của nhóm D); `markAlertDelivered` ở store đã bỏ.
4. Toast Windows chưa thật (chưa cài plugin) → sender throw, không
   tính delivered, không fallback lặng sang popup (mục 4–5).
5. Số cảnh báo trên menu tray là số lúc mở app, chưa cập nhật trực
   tiếp (mục 5).
6. Giá con trỏ Alt+A chưa nối thật (chờ ChartCell) → fallback giá tick
   có ghi rõ (mục 6).
7. Cảnh báo không bắn trên replay demo 1 tick/nến (mục 7) — cần
   fixture từng giây hoặc xem lại ngữ nghĩa engine.

## Kiểm chứng (nhóm D)

- `tsc --noEmit -p apps/desktop/tsconfig.json`: sạch. (Root `tsc`
  còn 3 lỗi ở `packages/alerts/src/dispatcher.test.ts` của nhóm C —
  mock log không khớp kiểu `AlertLog` thật; không phải file nhóm D,
  không chạm.)
- `vitest run apps/desktop/src/`: 11/11 pass — store slice (5),
  runtime demo (1), wiring thật (1), engine GD3 (1), demo-data (3).
- `vitest run` toàn repo: 473/473 pass (67 file).
- `vite build` (chạy từ `apps/desktop/`): xanh, JS 566 kB
  (cảnh báo chunk > 500 kB đã có từ GĐ3). Lưu ý: lệnh trong nhiệm
  vụ (`vite build --config apps/desktop/vite.config.ts` từ repo
  root) fail vì Vite không thấy `index.html` — phải chạy từ
  `apps/desktop/` hoặc thêm `--root`.

## Hệ quả

- Khi barrel `@goldpulse/alerts` được cập nhật: đổi các deep import
  trong `engine.ts` / `store.ts` / `AlertDialog.tsx` về import từ
  barrel và ghi ADR mới. Không đổi logic.
- Khi có màn Cài đặt GĐ5: thay credential store tạm (`() => null`)
  trong `engine.ts` bằng store thật (Windows Credential Manager) để
  bật Telegram; UI đã ghi rõ trạng thái tắt.
- Khi có `@tauri-apps/api`: thêm command cập nhật số cảnh báo trên
  menu tray + cài plugin notification theo mục 5 để bật toast thật.
