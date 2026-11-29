# ADR-0016 — GĐ4 tích hợp: sửa các điểm nối A/B/C/D còn lại

Ngày: 2026-11-29 · Trạng thái: Chấp nhận · Phạm vi: Giai đoạn 4, tích hợp
· Liên quan: ADR-0012 (rule engine), ADR-0013 (alert engine),
ADR-0014 (dispatcher + Telegram), ADR-0015 (tray + UI desktop),
docs/gd4-rule-spec.md (mục 3.2a)

## Bối cảnh

4 nhóm A/B/C/D đã xong trên cùng working tree, để lại thay đổi chưa
commit. Kiểm chứng đầu phiên: `tsc --noEmit -p tsconfig.json` còn 3 lỗi
ở `packages/alerts/src/dispatcher.test.ts` (fake AlertLog thiếu method);
barrel `packages/alerts/src/index.ts` chỉ export types + state-machine;
`apps/desktop/package.json` đã thêm `@goldpulse/alerts: workspace:*`
nhưng `pnpm-lock.yaml` chưa tái sinh (CI `--frozen-lockfile` sẽ fail);
toast Windows chưa thật; Alt+A chưa dùng giá con trỏ; cảnh báo không bắn
trên demo replay; `AlertLogEntry` thiếu symbol/side. Môi trường: Node 24,
vitest 3.2.4 (chạy bằng `./node_modules/.bin/vitest run` vì pnpm không có
trên PATH), không có cargo/rustc.

## Quyết định

### 1. Giao cắt "giữ đến đóng nến" (crossAbove/crossBelow)

**Vấn đề:** cross dạng tick thuần chỉ đúng đúng 1 tick (tick sau giao cắt
`prev` đã ở phía bên kia nên điều kiện tắt). Với preset "Xu hướng +
Động lượng" (điều kiện `rsi.value crossAbove rsi.ma` trong AND): rule
không bao giờ thỏa liên tục đủ 3s + 3 tick để PRE, và nếu PRE được thì
lúc đóng nến điều kiện đã tắt nên CANCEL thay vì CONFIRM.

**Quyết định** (chi tiết ở `docs/gd4-rule-spec.md` mục 3.2a): cross đúng
khi `left > right` hiện tại VÀ (`prev` tick ở phía bên kia HOẶC giá trị
commit của **nến đã đóng trước** ở phía bên kia). Engine giữ
`prevClosedSnapshot` cho mỗi rule trong `engine.ts` và thăng cấp nó
**sau** mỗi lần đánh giá đóng nến (ưu tiên snapshot của lần
`onCandleUpdate` cuối cùng của nến đó — tính trên mảng nến kết thúc ở
nến đó — hơn snapshot lúc đóng nến nếu provider đã thay nến mới; nến
không có update nào thì dùng snapshot lúc đóng nến). Nến đầu tiên chưa
có nến trước thì chỉ còn đường tick (hành vi cũ). Sang nến kế tiếp, nến
vừa đóng thành mốc mới nên giao cắt không "rò" sang nến sau. Không đổi
ngữ nghĩa ổn định 3s/3 tick, không đổi hành vi TC-04/05/06/07/10 (dùng
toán tử `>`, không dùng cross). Kiểm chứng: preset BUY PRE lúc còn 87s
rồi CONFIRM đúng lúc đóng nến 12:05:00 (`engine.test.ts`); unit test
evaluator cho cross giữ trong nến / không rò sang nến sau / thiếu nến
trước thì chỉ còn đường tick.

**Lưu ý desktop:** `AlertValuesProvider.refresh()` lúc đóng nến tính
trên mảng nến đã gồm nến mới nên snapshot đóng nến ở desktop là xấp xỉ;
engine ưu tiên snapshot update cuối của nến đó nên mốc "nến trước" vẫn
đúng trong luồng `pumpAlertsFor` thông thường.

### 2. Sửa 3 lỗi tsc ở `packages/alerts/src/dispatcher.test.ts`

Fake log chỉ có `markDelivered` không khớp kiểu `AlertLog` thật (thiếu
`entries`/`add`/`list`/`toJSON`). Đổi sang `AlertLog` thật: ghi trước
event `evt-1` vào log rồi assert qua `log.list()[0].deliveredChannels`.
Logic test không đổi (vẫn assert dispatcher ghi đúng kênh đã gửi thật).
`tsc --noEmit -p tsconfig.json` sạch.

### 3. Barrel + import

`packages/alerts/src/index.ts` nay export tất cả module GĐ4: types,
state-machine, rules, evaluator, presets, engine, log, dispatcher,
telegram. **Không** export `test-harness.ts` (chỉ dùng cho test).
Kiểm chứng: không module nào import `node:fs` nên barrel an toàn cho
build browser — `vite build` từ `apps/desktop/` xanh (JS 568 kB, cảnh
báo chunk > 500 kB đã có từ GĐ3). Các deep import `@goldpulse/alerts/src/*`
trong `apps/desktop/src` (store, AlertDialog, engine, 2 file test) đã
đổi về import barrel `@goldpulse/alerts`. Deep import providers giữ
nguyên theo ADR-0010 (barrel providers kéo `replay.ts` chứa `node:fs`).

### 4. Lockfile cho dep mới — ĐÃ XONG, CI không fail vì lockfile

`npx -y pnpm@10.34.9` tải được từ registry (pnpm/corepack vốn không có
trên PATH). `pnpm install` tái sinh lockfile: `apps/desktop` có thêm
`@goldpulse/alerts: link:../../packages/alerts`; `pnpm install
--frozen-lockfile` pass. **Sự cố EPERM:** `pnpm add` (thêm plugin
notification, mục 5) fail ở bước chown file tạm `package.json.<số>` —
VM này không cho chown dù chạy root. Cách xử lý: lockfile + node_modules
đã kịp có dep nên tự thêm dòng dep vào `apps/desktop/package.json` rồi
chạy `pnpm install` thường (không chown package.json) — lockfile khớp,
`--frozen-lockfile` pass. Ghi nhớ cho lần sau: tránh `pnpm add` trên VM
này, thêm dep tay + `pnpm install`.

### 5. Toast thật — ĐÃ NỐI, chờ CI Windows biên dịch Rust

- `@tauri-apps/plugin-notification` **2.8.1** đã cài
  (`apps/desktop/package.json` + lockfile; kéo theo `@tauri-apps/api`
  2.13.0). `Cargo.toml`: thêm `tauri-plugin-notification = "2"`.
  `main.rs`: thêm `.plugin(tauri_plugin_notification::init())`.
  `capabilities/default.json`: thêm quyền `notification:default`.
- `engine.ts` `sendToast()` đổi từ import động + `@vite-ignore` sang
  **import tĩnh** — phát hiện trong lúc nối: import động giữ bare
  specifier trong bundle production nên webview không resolve được, toast
  không bao giờ gửi được dù plugin đã cài. Import tĩnh được Vite bundle;
  vẫn chỉ gọi khi chạy Tauri thật (`isTauri()`), chưa cấp quyền thì xin
  quyền (`requestPermission()` phải trả `"granted"` mới gửi), thất bại
  thì trả `false` → sender throw → Dispatcher không tính là delivered
  (không làm giả). `tsc` desktop + `vite build` + test desktop xanh với
  import tĩnh (an toàn lúc import trong môi trường test).
- **Chưa kiểm chứng được trên VM này:** không có cargo/rustc nên Rust
  chưa biên dịch; không có `Cargo.lock` (cargo sẽ resolve mới trên CI).
  CI Windows (`tauri build`) là nơi kiểm chứng: nếu tên quyền
  `notification:default` hoặc API `tauri_plugin_notification::init()`
  lệch ở bản plugin/crate được resolve thì sửa theo lỗi biên dịch của
  CI — logic TS không đổi. Toast chỉ được coi là thật sau khi CI build
  Tauri xanh và test tay trên Windows.

### 6. Alt+A dùng giá con trỏ — ĐÃ NỐI

`ChartCell` (chart chính) gọi `setLastCrosshairPrice(cell.id, price)`
trong handler crosshair: ưu tiên giá tại tọa độ Y của chuột trên main
series (`coordinateToPrice`), fallback giá của nến dưới con trỏ / giá
tick mới nhất. Handler pane không ghi (trục Y của pane là thang chỉ
báo, không phải giá); `ChartArea` chỉ đồng bộ crosshair giữa các cell
nên không cần ghi thêm (handler của ChartCell đã bao hết chart chính +
pane). `AlertDialog.openPriceAlertDialog` giữ nguyên fallback giá tick
khi chưa di chuột qua chart. Kiểm chứng: test hiện có + `vite build`
xanh (không có test render ChartCell để assert trực tiếp handler).

### 7. Cảnh báo bắn được trên demo replay — ĐÃ BẬT ĐƯỢC

`MemoryReplayProvider` **đã có** chế độ `ohlcTicks` (4 tick/nến) nhưng
4 tick cùng 1 ts nên elapsed luôn 0s → engine không đủ ổn định 3s.
**Sửa:** 4 tick ohlcTicks nay được trải thời gian trong phút
(+0s/+15s/+30s/+45s). Hub gom tick theo phút nên OHLC không đổi.
`ReplayProvider` (đọc file) giữ nguyên cùng-ts vì test của nó pin hành
vi đó — hai provider hiện lệch nhau ở điểm này, thống nhất sau nếu cần.
Desktop `createProvider()` bật `ohlcTicks: true`, tốc độ 12 ms/tick
(~48 ms/nến, gần bằng 50 ms/nến trước; phát hết fixture 1440 nến hết
~69s nên test GD3 với ngân sách 72s vẫn xanh). **Không đổi** ngữ nghĩa
ổn định 3s/3 tick của engine. Kiểm chứng end-to-end
(`alert-runtime.test.ts`, viết lại từ test khẳng định giới hạn cũ):
rule giá M1 PRE → CONFIRM trên demo; thêm rule M9 (khung mặc định của
cell, lead time hiệu dụng 60s) cũng PRE → CONFIRM ở lúc đóng nến M9;
tắt rule về IDLE, đếm về 0. Giới hạn cũ ở ADR-0015 mục 7 hết hiệu lực.

### 8. AlertLogEntry có symbol/side — ĐÃ THÊM

`AlertLogEntry` thêm `symbol?: string; side?: AlertSide` (tùy chọn để
tương thích log cũ đã persist). Engine ghi 2 trường này lúc `fire()`
cho mọi PRE/CONFIRM/CANCEL. `RightPanel` tab Alerts đọc trực tiếp từ
entry, chỉ tra rule theo `ruleId` khi entry cũ thiếu 2 trường. Kiểm
chứng: test preset BUY assert log có `symbol: "XAUUSD"`,
`side: "BUY"`; test runtime demo assert entry PRE có symbol/side.

## Kiểm chứng cuối phiên (chạy sau mọi sửa đổi, 2026-11-29)

- `vitest run --coverage` (toàn repo): **477/477 pass, 67 file**;
  coverage **97.17% statements / 87.72% branches / 96.91% functions /
  97.17% lines**. (Lưu ý: 1 lần chạy coverage giữa phiên fail 1 test
  `alert-runtime.test.ts` do timeout 5s mặc định dưới tải coverage +
  chạy song song; đã thêm timeout 30s cho test đó và 2 lần chạy full sau
  đó đều 477/477.)
- `tsc --noEmit -p tsconfig.json`: sạch (0 lỗi; trước đó 3 lỗi).
- `tsc --noEmit -p apps/desktop/tsconfig.json`: sạch.
- `eslint .`: sạch (0 lỗi; đã sửa 1 lỗi `calls` thừa ở
  `dispatcher.test.ts` và assert thật "không gọi mạng").
- `prettier --check .`: **còn fail 6 file có sẵn từ trước, không thuộc
  nhịp này** (`docs/adr/0012`, `0014`, `0015`,
  `packages/alerts/src/{presets,rules,telegram}.test.ts`) — mọi file
  nhịp này chạm tới đã format sạch. Không format 6 file đó để tránh
  nhiễu diff vào file của nhóm khác.
- `vite build` từ `apps/desktop/`: xanh (JS ~568 kB).
- `pnpm install --frozen-lockfile`: pass (mục 4 + 5).

## Việc còn mở cho điều phối viên

1. **Rust tray + toast chưa biên dịch:** không có cargo trên VM này.
   CI Windows phải xanh `tauri build` (đặc biệt `tauri-plugin-notification
= "2"` + quyền `notification:default` + tray `MenuItemBuilder` /
   `TrayIconBuilder` chưa từng biên dịch) rồi mới coi toast/tray là thật;
   test tay toast trên Windows sau khi CI xanh.
2. **Số cảnh báo trên menu tray** vẫn là số lúc mở app (ADR-0015 mục 5)
   — chưa làm trong nhịp này.
3. **Telegram** vẫn tắt (chưa có bot token + chat ID; màn Cài đặt GĐ5).
4. **Lệch ohlcTicks** giữa `MemoryReplayProvider` (trải +0/+15/+30/+45s)
   và `ReplayProvider` (cùng ts) — thống nhất sau nếu cần.
5. Các thay đổi chưa commit/push theo yêu cầu (kể cả lockfile đã tái
   sinh) — điều phối viên tự commit khi duyệt xong.
