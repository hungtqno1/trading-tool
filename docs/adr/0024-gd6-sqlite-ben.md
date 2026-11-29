# ADR-0024 — GĐ6 (nhóm C): kho bền SQLite bằng sql.js (goldpulse.db)

- **Ngày:** 2026-11-30
- **Người viết:** Nhóm C — SQLite bền, Giai đoạn 6
- **Trạng thái:** Chấp nhận
- **Liên quan:** Tài liệu thiết kế §10 (lưu trữ), ADR-0006 (CandleStore
  - giữ 180 ngày M1), ADR-0009 (hoãn SQLite tới GĐ6), ADR-0017 (thống
    kê GĐ5), ADR-0020 (mẫu Tauri command + fallback, credential)

> **Không phải khuyến nghị đầu tư.** v1.0 chỉ phân tích + cảnh báo,
> không đặt lệnh thật.

## Bối cảnh

ADR-0009 hoãn SQLite tới GĐ6; ADR-0006 để lại giới hạn: dữ liệu
ingestion mất khi restart, thống kê GĐ5 reset khi tắt app (AlertLog
chỉ ở bộ nhớ). §10 yêu cầu một file SQLite `goldpulse.db` trong
`%APPDATA%\GoldPulse\` giữ toàn bộ dữ liệu cục bộ. Nhiệm vụ nhóm C:
chọn driver, triển khai kho nến M1 bền (giữ 180 ngày + prune) và
AlertLog bền, nối vào app (Tauri → SQLite, fallback in-memory có ghi
chú rõ), migration từ kho bộ nhớ, test khôi phục sau restart.

## 1. Quyết định: sql.js 1.13.0 (thuần JS/WASM)

**Chọn sql.js.** Logic `packages/*` vẫn test được trong Node
(Vitest) và chạy được trong webview Tauri (browser) mà không cần
build native hay plugin Rust. `sql.js@1.13.0` ở `dependencies` của
`@goldpulse/core` (runtime + `loadSqlJs`) và `@goldpulse/desktop`
(để Vite resolve file wasm `sql-wasm.wasm?url`); `@types/sql.js@1.4.9`
ở `devDependencies` của core (sql.js không kèm type).

### 1.1. better-sqlite3 — LOẠI (đã thử cài thật trên VM này)

- **Không chạy được trong webview Tauri:** module native của Node,
  không import được từ code browser — muốn dùng phải đi qua lệnh
  Rust, tức là rơi về phương án tauri-plugin-sql (xem 1.2).
- **Không cài được trên VM này:** `better-sqlite3@11.10.0` không có
  prebuild dùng được (không có file `.node` nào; `require` lỗi
  `Could not locate the bindings file`), `npm install` rơi về
  node-gyp build rồi lỗi `There was a fatal problem while
downloading/extracting the tarball` (tải Node headers). Dù lỗi này
  có thể do mạng/toolchain của VM, nó cho thấy chi phí vận hành
  native module là thật — CI Windows cũng phải build lại cho đúng
  phiên bản Node/Electron mỗi lần đổi toolchain.
- Kết luận: nhanh hơn trong Node (ghi tăng dần, không ghi lại toàn
  bộ file) nhưng không phục vụ được app desktop — loại.

### 1.2. tauri-plugin-sql (phương án gốc của §10) — LOẠI làm phương án chính

- **Không test được trong Node:** logic chạy phía Rust, test Vitest
  không chạm tới được — vi phạm quy tắc "mọi logic packages/* phải
  có unit test và chạy được trong Node".
- **API bất đồng bộ, không khớp interface hiện có:** `CandleStore`
  (ADR-0006) là đồng bộ; plugin trả Promise nên nối vào đồng nghĩa
  viết lại Hub/IngestionService sang async — ngoài phạm vi nhóm C
  và rủi ro cao khi 4 nhóm làm song song.
- **Giữ làm hướng thay thế:** schema SQL không phụ thuộc driver;
  nếu chi phí ghi lại toàn bộ file của sql.js (xem §4) vượt ngưỡng
  trên máy thật, có thể thay `SqlJsDb` bằng một backend
  tauri-plugin-sql mà không đổi `CandleStore`/`AlertLog` hay người
  gọi. Không làm trước khi có số đo trên Windows thật.

### 1.3. Bằng chứng đo được cho sql.js (VM này, Node 24)

- `initSqlJs()` chạy ngay trong Node (tự tìm file wasm);
  export → mở lại đọc đúng (test `sqlite-db.test.ts`).
- 43.200 nến M1 (30 ngày, 1 mã): file export **3,7 MB (~86
  byte/nến)**, export **~6 ms**. Ngoại suy: 180 ngày × 2 mã
  (XAUUSD + BTCUSDT) ≈ **44 MB**.
- **Ghi không giao dịch rất chậm:** 43.200 `INSERT` auto-commit
  mất **~15,2 s** → mọi `save()` bắt buộc chạy trong 1 transaction
  (đã làm trong `SqlJsCandleStore.save`); test save 5.000 nến 1 lần
  pass nhanh.
- `vite build` desktop xanh; file `sql-wasm-*.wasm` (659,81 kB)
  được emit vào `dist/assets/` qua import động `?url`. Vite cảnh
  báo `fs`/`path`/`crypto` của sql.js bị externalize cho browser —
  lành tính (nhánh Node-only của sql.js; trình duyệt dùng fetch),
  nhưng việc wasm có nạp thật trong webview Tauri vẫn cần kiểm
  chứng trên Windows thật (xem §7.1).

## 2. Schema (doc §10 + 2 cột mở rộng)

File: **`goldpulse.db`**, `%APPDATA%\GoldPulse\goldpulse.db`
(lệnh Rust `db_read`/`db_write` dùng đúng `APPDATA`, không dùng
`app_data_dir()` — nó trả `%APPDATA%\com.goldpulse.desktop`).

```sql
CREATE TABLE IF NOT EXISTS candles_m1 (
  symbol TEXT NOT NULL, ts INTEGER NOT NULL,
  o REAL NOT NULL, h REAL NOT NULL, l REAL NOT NULL,
  c REAL NOT NULL, v REAL NOT NULL,
  source TEXT,                       -- §10; hien NULL (xem §7.5)
  gap_filled INTEGER NOT NULL DEFAULT 0,
  closed INTEGER NOT NULL DEFAULT 1, -- them so voi §10
  missing INTEGER NOT NULL DEFAULT 0, -- them so voi §10
  PRIMARY KEY (symbol, ts)
);
CREATE INDEX IF NOT EXISTS idx_candles_m1_symbol_ts
  ON candles_m1 (symbol, ts);

CREATE TABLE IF NOT EXISTS alert_events (
  id TEXT PRIMARY KEY,               -- <ruleId>-<stage>-<barTs>
  rule_id TEXT NOT NULL, stage TEXT NOT NULL,   -- PRE/CONFIRM/CANCEL
  bar_ts INTEGER NOT NULL, fired_at INTEGER NOT NULL,
  price REAL NOT NULL,
  symbol TEXT, side TEXT, timeframe TEXT, note TEXT,  -- denormalize GD5
  payload_json TEXT,                              -- payload goc (JSON)
  delivered_channels TEXT NOT NULL DEFAULT '[]'   -- mang kenh (JSON)
);
CREATE INDEX IF NOT EXISTS idx_alert_events_fired_at
  ON alert_events (fired_at);
```

- 2 cột thêm so với §10 (`closed`, `missing`) để giữ đủ kiểu
  `Candle`: nến chưa đóng và placeholder thiếu dữ liệu (TC-10).
- `alert_events` thêm `symbol/side/timeframe/note` so với §10 để 1
  dòng DB là đủ cho thống kê GD5 mà không cần tra rule.
- Các bảng §10 khác (`chart_layouts`, `indicator_instances`,
  `drawings`, `alert_rules`, `settings`) **không làm** trong phạm vi
  này: vẽ/template vẫn ở localStorage như trước, rule vẫn ở
  zustand store — không đụng tới, không mất lặng lẽ dữ liệu người
  dùng tạo.

## 3. Kiến trúc

```
SqlJsDb (packages/core/src/sqlite-db.ts)
  wrapper mong sql.js Database: exec/run/all/get/scalar/transaction,
  exportBytes(), onPersist — goi sau moi mutation, KHONG goi giua
  transaction (tranh ghi file o trang thai nua voi).
  |
  +-- SqlJsCandleStore (sqlite-candle-store.ts) implements CandleStore
  |    save/get/getAggregated/findGaps/latest/count/symbols/prune/clear
  |    — cung hop dong nhu InMemoryCandleStore (ADR-0006).
  +-- SqlJsAlertLog (packages/alerts/src/sqlite-log.ts) extends AlertLog
       add()/markDelivered() ghi xuong DB; khoi tao nap lai entry cu;
       loi ghi DB khong lam hong luong canh bao (entry van o bo nho,
       onPersistError tuy chon de test).
```

- **Persist = export toàn bộ + ghi file** (`db.export()` rồi ghi
  qua callback `onPersist`). Đơn giản, đúng (không mất một nửa
  transaction), giá là ghi lại toàn bộ file mỗi lần đổi — xem §4.
- **Node** (`sqlite-node-io.ts`, KHÔNG export qua barrel vì import
  `node:fs` — cùng lý do với `replay.ts`): `openNodeSqliteFile()`
  ghi **đồng bộ ngay** sau mỗi mutation — test đóng/mở lại xác
  định được.
- **Desktop** (`apps/desktop/src/engine/sqlite-store.ts`):
  `openDesktopStorage()` mở qua lệnh Tauri `db_read`/`db_write`
  (Rust chỉ đọc/ghi bytes, không hiểu SQL — theo mẫu
  `credential_*` GD5). Ghi **debounce 5 s** (`TauriDbFile`) +
  `flush()` khi dispose. `db_write` nhận `Vec<u8>` (JSON number[]
  qua invoke).
- **Wasm ở browser:** `loadSqlJs({ locateFile: () => wasmUrl })`
  với `wasmUrl` từ import động `sql.js/dist/sql-wasm.wasm?url`
  (chỉ chạy trong nhánh Tauri; test Node tiêm loader riêng nên
  không cần file wasm).

## 4. Chi phí ghi lại toàn bộ file + cách giảm

- File ~44 MB ở mức đầy (180 ngày × 2 mã); export ~6 ms ở 3,7 MB
  (tuyến tính theo cỡ DB, vẫn nhỏ so với ghi đĩa). Ghi đĩa ~44 MB
  mỗi phút (1 lần đóng nến/mã) là mức chấp nhận được cho SSD
  desktop nhưng không rẻ — vì vậy desktop debounce 5 s và chỉ ghi
  khi có mutation (không ghi định kỳ).
- **Cửa sổ mất dữ liệu desktop:** crash/mất điện trong 5 s debounce
  → mất tối đa ~5 s ghi gần nhất. Nến live tải lại được qua
  `history()` lúc mở app (Hub `preloadHistory`); alert event thì
  mất thật — ghi nhận là giới hạn có chủ đích, đổi lấy việc không
  block UI thread mỗi phút. Nếu thực tế ghi 44 MB gây khựng UI,
  chuyển sang tauri-plugin-sql (§1.2).
- Node/test không có cửa sổ này (ghi đồng bộ).

## 5. Nối vào app (engine)

`apps/desktop/src/engine/engine.ts` (nhóm C sở hữu mã nối):

- `alertLog` đổi từ `AlertLog` sang **`SwitchableAlertLog`**
  (mới, `packages/alerts/src/log.ts`): uy quyền mọi thao tác sang
  log đích; `switchTo()` sao chép entry đã ghi trong phiên sang
  log mới trước khi đổi — AlertEngine/Dispatcher giữ nguyên tham
  chiếu nên không cần sửa.
- `initStorage()` (async, không chặn khởi động): `openDesktopStorage()`
  → nếu bền: `migrateCandleStore()` (kho bộ nhớ → SQLite),
  `alertLog.switchTo(sqliteLog)`, đổi `candleStore` sang SQLite,
  `syncAlertStore()` để thống kê GD5 hiện dữ liệu cũ ngay.
- `persistClosedCandles()` trên bus `candle:close` /
  `candle:patched`: lưu nến M1 **thật đã đóng** (`closed`, không
  `missing`) của các symbol đang chạy vào kho bền. **Chỉ chế độ
  live** — demo phát lại fixture nên không ghi dữ liệu mẫu vào kho
  thật; demo vẫn nạp từ fixture như trước. Placeholder `missing`
  không lưu (nếu lưu, `findGaps()` sẽ coi là đủ nến và làm mất gap
  cần vá).
- Mở app: `prune(retentionCutoff(now))` — dọn nến cũ hơn 180 ngày,
  số nến đã dọn ghi trong `note`.
- `EngineHandle.storageInfo()` trả `{ durable, note }` để UI/báo
  cáo biết kho đang bền hay tạm. Fallback (bản web hoặc lỗi mở):
  bộ nhớ tạm + ghi chú rõ — không hứa hẹn lưu bền, không throw.
- `dispose()` flush rồi mới đóng DB.
- **Hub không sửa:** chưa có API seed nến từ store (xem §7.2).

## 6. Migration

- `migrateCandleStore(source, target)` (core): đọc toàn bộ nến của
  mỗi symbol 1 lần rồi ghi sang đích theo lô 30 ngày (mỗi lô 1
  transaction); ghi đè theo `(symbol, ts)` nên chạy lại an toàn.
- `migrateAlertLog(source, target)` (alerts): sao chép `list()` theo
  thứ tự ghi; ghi đè theo `id` nên chạy lại an toàn.
- Trong app, migration chạy 1 lần lúc `initStorage()` cho dữ liệu
  ghi trong phiên trước khi SQLite mở xong — thực tế lúc khởi động
  kho bộ nhớ còn trống nên là no-op, nhưng đường đi đã có test.

## 7. Việc còn lại / giới hạn (cho agent tích hợp + GĐ sau)

1. **Chưa kiểm chứng trên Windows thật** (VM không có cargo):
   `db_read`/`db_write` trong `main.rs` chưa biên dịch — CI Windows
   kiểm chứng (tiền lệ keyring/notification, ADR-0016/0020); wasm
   có nạp thật trong webview Tauri không; file có xuất hiện tại
   `%APPDATA%\GoldPulse\goldpulse.db` không; khôi phục sau restart
   trong app thật (đặc biệt thống kê GD5).
2. **Hub chưa seed nến từ SQLite:** Hub vẫn preload từ provider
   `history()` (tốn credit Twelve Data mỗi lần mở app). Muốn dùng
   kho bền làm nguồn preload cần thêm API Hub (vd. seed/merge nến
   từ store trước khi gọi provider) — cố tình không làm ở nhóm C
   để tránh sửa Hub khi nhóm khác đang làm việc trên đó.
3. **IngestionService chưa nối vào desktop:** service đã nhận
   `CandleStore` (ADR-0006) nhưng engine chưa khởi nó (cân nhắc
   credit Twelve Data — không tự bật chạy nền khi chưa có quyết
   định chu kỳ).
4. **Cửa sổ mất dữ liệu ≤ 5 s trên desktop** khi crash/mất điện
   (xem §4); alert event trong cửa sổ đó mất hẳn.
5. **Cột `source` đang NULL:** kiểu `Candle` không mang nguồn;
   điền khi IngestionService ghi kèm provider nguồn chính.
6. **Bundle tăng:** JS desktop ~720 kB + wasm 660 kB (asset riêng);
   chunk `index` 345 kB — vẫn cảnh báo chunk > 500 kB của Vite như
   GĐ5 (ADR-0021 §6.7), chưa tách chunk.
7. **pnpm trên VM không ghi được package.json** (lỗi EPERM chown
   khi rename file tạm): `pnpm add sql.js` chỉ ghi được lockfile +
   node_modules; 2 dòng `dependencies` trong
   `packages/core/package.json` và `apps/desktop/package.json`
   (cùng `@types/sql.js` devDep) đã thêm tay cho khớp lockfile.
   Agent tích hợp chạy `pnpm install --frozen-lockfile
--lockfile-only` để xác nhận.

## 8. Kiểm chứng (VM này, 2026-11-30)

- Test mới nhóm C: **34/34 pass** — `sqlite-db` 5, `sqlite-candle-
store` 12 (hợp đồng InMemory + đóng/mở lại + prune 180 ngày +
  migration), `sqlite-node-io` 3, `sqlite-log` 6 (khôi phục +
  thống kê GD5 còn nguyên sau mở lại + migration), `log` +3
  (SwitchableAlertLog), `sqlite-store` desktop 5 (fallback web,
  fallback lỗi, bền qua restart với backend Tauri giả lập, prune
  khi mở lại, debounce).
- Test bắt buộc theo nhiệm vụ: ghi → đóng/mở lại → đọc lại đúng
  (nến + alert event); prune 180 ngày; migration từ in-memory;
  AlertLog persist qua restart (thống kê `computeAlertStats`
  trước/sau mở lại bằng nhau).
- Toàn suite: **684/685** — fail duy nhất `tc03.test.ts` timeout
  5 s do tải CPU khi chạy cùng lúc với các job khác (không thuộc
  phạm vi nhóm C); chạy riêng lại **18/18 pass** — flaky đã biết
  (cùng mẫu ADR-0021 §5), không phải hồi quy.
- `tsc --noEmit` (root): sạch. `eslint` các file nhóm C: sạch.
  `prettier --check` các file nhóm C: sạch. `vite build` desktop:
  xanh (24,2 s), wasm emit đúng `dist/assets/sql-wasm-*.wasm`.
- Không key/secret/token thật nào đưa vào repo (grep theo mẫu
  apikey/secret/password/bearer: chỉ trúng từ khóa trong comment
  và test dùng giá trị giả).

## 9. File thay đổi (nhóm C)

- Mới: `packages/core/src/sqlite-db.ts`,
  `packages/core/src/sqlite-candle-store.ts`,
  `packages/core/src/sqlite-node-io.ts` (Node-only, không qua barrel),
  `packages/core/src/sqlite-db.test.ts`,
  `packages/core/src/sqlite-candle-store.test.ts`,
  `packages/core/src/sqlite-node-io.test.ts`,
  `packages/alerts/src/sqlite-log.ts`,
  `packages/alerts/src/sqlite-log.test.ts`,
  `apps/desktop/src/engine/sqlite-store.ts`,
  `apps/desktop/src/engine/sqlite-store.test.ts`,
  `docs/adr/0024-gd6-sqlite-ben.md` (file này).
- Sửa: `packages/core/src/index.ts` (export 2 module sqlite),
  `packages/core/src/candle-store.ts` (chỉ comment đầu file: trỏ
  sang ADR-0024 thay cho kế hoạch tauri-plugin-sql cũ),
  `packages/core/package.json` + `apps/desktop/package.json` +
  `pnpm-lock.yaml` (thêm `sql.js@1.13.0`; core thêm
  `@types/sql.js@1.4.9` devDep),
  `packages/alerts/src/index.ts` (export `sqlite-log.js`),
  `packages/alerts/src/log.ts` (thêm `SwitchableAlertLog`),
  `packages/alerts/src/log.test.ts` (thêm 3 test),
  `apps/desktop/src/engine/engine.ts` (nối storage: xem §5),
  `apps/desktop/src-tauri/src/main.rs` (thêm `db_read`/`db_write`
  - đăng ký handler + ghi chú GĐ6; chưa biên dịch trên VM).
- Không commit, không push (agent tích hợp lo phần đó).
