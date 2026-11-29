# ADR-0026 — GĐ6 tích hợp: gộp 4 nhóm (đóng gói/ký mã, auto-update, SQLite bền, hướng dẫn + tồn đọng)

- **Ngày:** 2026-11-30
- **Người viết:** Agent tích hợp GĐ6
- **Trạng thái:** Chấp nhận
- **Liên quan:** ADR-0022 (nhóm A — đóng gói + ký mã), ADR-0023 (nhóm B —
  auto-update), ADR-0024 (nhóm C — SQLite bền), ADR-0025 (nhóm D — hướng
  dẫn + tồn đọng), ADR-0021 (trạng thái GĐ5), tài liệu thiết kế §11 (tiêu
  chí GĐ6), NFR-09 (.msi ≤ 30 MB, ký số)

> **Không phải khuyến nghị đầu tư.** v1.0 chỉ phân tích + cảnh báo,
> không đặt lệnh thật.

## 1. Bối cảnh

Bốn nhóm GĐ6 làm song song trên cùng cây làm việc (remote main
`eaf7415`, trạng thái GĐ5: 592/592 test pass, coverage 97,15%). Nhiệm vụ
tích hợp: đọc toàn bộ diff, gộp các file chung nhiều nhóm cùng chạm, sửa
mọi lỗi do tích hợp gây ra, chạy kiểm tra đầy đủ, ghi biên bản này.
**Không commit, không push** — điều phối viên lo sau khi kiểm chứng độc
lập.

## 2. Những gì đã gộp

### 2.1 Nhóm A — đóng gói + ký mã (ADR-0022)

- `.github/workflows/windows.yml`: bỏ placeholder `if: false`, thêm 3
  bước — ký `.msi` bằng signtool khi có secret `WINDOWS_CERTIFICATE`
  (kèm `WINDOWS_CERTIFICATE_PASSWORD`), in `CHUA KY` khi chưa có chứng
  chỉ, kiểm tra `.msi` ≤ 30 MB (fail CI nếu vượt).
- Mới: `apps/desktop/src/bundle-config.test.ts` (3 test: `targets ==
["msi"]`, icon đầy đủ, version nhất quán 4 nơi).
- Không chạm `Cargo.toml` / `package.json` / `tauri.conf.json`.

### 2.2 Nhóm B — auto-update (ADR-0023 + `docs/release-flow.md`)

- Mới: `packages/updater/` (`semver`, `latestJson`, `decide` + test);
  `apps/desktop/src/updater/` (`updater.ts`, `updateStore.ts`,
  `UpdateSettingsSection.tsx`, `updater.test.ts`,
  `updater-config.test.ts`).
- `tauri.conf.json` chỉ thêm khối `plugins.updater` (endpoint GitHub
  Releases `latest.json`, `dialog: false`, pubkey placeholder
  `"PLACEHOLDER-CHUA-CO-KHOA-KY"`); `Cargo.toml` chỉ thêm
  `tauri-plugin-updater = "2"`; `main.rs` chỉ thêm plugin updater;
  `capabilities/default.json` chỉ thêm `"updater:default"`;
  `apps/desktop/package.json` chỉ thêm `@goldpulse/updater` +
  `@tauri-apps/plugin-updater`.
- `i18n.ts`: 17 key `update.*` × 2 ngôn ngữ. `App.tsx`: 1 `useEffect`
  auto-check khi mở app. `SettingsModal.tsx`: `<UpdateSettingsSection
/>`. `StatusBar.tsx`: banner bản mới.
- Không tạo tag / release / khóa nào.

### 2.3 Nhóm C — SQLite bền (ADR-0024)

- Mới: `packages/core/src/sqlite-db.ts`, `sqlite-candle-store.ts`,
  `sqlite-node-io.ts` (+ test), `packages/alerts/src/sqlite-log.ts`
  (+ test), `apps/desktop/src/engine/sqlite-store.ts` (+ test).
- Sửa: `packages/core/src/index.ts` (export sqlite),
  `packages/alerts/src/index.ts` (export sqlite-log),
  `packages/alerts/src/log.ts` (+ `SwitchableAlertLog`),
  `apps/desktop/src/engine/engine.ts` (nối storage, `storageInfo()`,
  `initStorage()` + `persistClosedCandles()`),
  `main.rs` (chỉ comment GĐ6 + `db_path` / `db_read` / `db_write`).
- `packages/core/package.json` + `apps/desktop/package.json` +
  `pnpm-lock.yaml`: thêm `sql.js@1.13.0` (+ `@types/sql.js@1.4.9`
  dev cho core).

### 2.4 Nhóm D — hướng dẫn + tồn đọng (ADR-0025)

- Mới: `docs/huong-dan-su-dung.md`, `docs/user-guide.md`,
  `packages/core/src/weekend-filler.ts` (+ test),
  `packages/core/src/gold-market-hours.ts`.
- Sửa: `packages/core/src/event-bus.ts` (+4 event `source:divergence` /
  `source:divergence-resolved` / `source:failover` /
  `source:unavailable` + test), `multi-source.ts` (chỉ comment),
  `market-data-hub.ts` + `ingestion.ts` (nối bộ lọc filler),
  `packages/providers/src/twelvedata.ts` (sửa `serverTime`: ưu tiên
  trường timestamp epoch + `timezone=UTC` cho `/quote`) + test,
  `DrawingsOverlay.tsx` (Delete/Backspace xóa drawing),
  `ChartCell.tsx` (giữ zoom khi đổi pane), `SettingsModal.tsx` (mục
  Trợ giúp), `i18n.ts` (3 key mới × 2 ngôn ngữ), `shortcuts.ts`
  (chỉ comment), `vite.config.ts` (`manualChunks`).

## 3. File chung nhiều nhóm cùng chạm — cách gộp

Tất cả các file chung đều chứa thay đổi của các nhóm ở **dòng khác
nhau**, không có xung đột nội dung nào phải lựa chọn bên nào. Kiểm tra
bằng `git diff` từng file, giữ **tất cả** các phần:

| File chung                   | Nhóm A           | Nhóm B                       | Nhóm C                 | Nhóm D                                          |
| ---------------------------- | ---------------- | ---------------------------- | ---------------------- | ----------------------------------------------- |
| `tauri.conf.json`            | bundle không đổi | `plugins.updater`            | —                      | —                                               |
| `Cargo.toml`                 | —                | `tauri-plugin-updater = "2"` | không chạm             | —                                               |
| `main.rs`                    | —                | plugin updater               | `db_read` / `db_write` | —                                               |
| `apps/desktop/package.json`  | —                | 2 dòng deps updater          | `sql.js`               | —                                               |
| `pnpm-lock.yaml`             | —                | mục updater                  | mục sql.js             | —                                               |
| `packages/core/src/index.ts` | —                | —                            | export sqlite          | export weekend-filler                           |
| `i18n.ts`                    | —                | 17 key `update.*`            | —                      | 3 key (`settings.help*`, `drawings.deleteHint`) |
| `SettingsModal.tsx`          | —                | `UpdateSettingsSection`      | —                      | mục Trợ giúp                                    |
| `App.tsx` / `StatusBar.tsx`  | —                | auto-check + banner          | —                      | —                                               |
| `engine.ts`                  | —                | —                            | nối storage SQLite     | —                                               |

Không có import thiếu, export trùng, hay key i18n trùng/mất nào được
phát hiện (kiểm tra: mỗi key `update.*` xuất hiện đúng 2 lần — 1 vi +
1 en; không có `: any` / `as any` trong code mới GĐ6; quét secret không
thấy key/token thật nào trong repo).

## 4. Sửa đổi do tích hợp: KHÔNG CÓ

**Không phải sửa một dòng code nào để gộp.** Cây làm việc của 4 nhóm
đã tích hợp sạch ngay từ đầu: toàn bộ kiểm tra ở §5 pass ngay lần chạy
đầu tiên, không có lỗi tsc / eslint / prettier / test / vite build nào
do tích hợp gây ra. Vì vậy không có sửa đổi nào ngoài tài liệu các nhóm
để ghi ở đây.

### 4.1 Lưu ý (không sửa, chỉ ghi nhận)

1. **`packages/core/src/index.ts` không export trực tiếp
   `gold-market-hours.js`** — trái với tóm tắt bàn giao của nhóm D
   (chỉ có `export * from "./weekend-filler.js"` được thêm). Không phải
   lỗi: `market-data-hub.ts` đã re-export `goldMarketStatus` từ
   `gold-market-hours.js`, nên hàm này vẫn tới được qua barrel
   `@goldpulse/core`. **Không thêm** dòng export trực tiếp, vì hai
   `export *` cùng tên `goldMarketStatus` sẽ tạo export mơ hồ và tên
   đó sẽ biến mất khỏi barrel (hành vi `export *` khi trùng tên).
   `gold-market-hours.ts` chỉ export đúng 1 hàm này nên không thiếu
   gì khác.
2. **Vite build phát cảnh báo externalize `fs` / `path` / `crypto`**
   từ `sql.js/dist/sql-wasm.js` (browser compatibility). Đây là cảnh
   báo đã biết của sql.js trên web build, không phải lỗi: `vite build`
   vẫn thành công, `sql-wasm.wasm` được emit thành asset
   `dist/assets/sql-wasm-*.wasm` (659,81 kB), và `sqlite-store.ts`
   nạp wasm qua `import("sql.js/dist/sql-wasm.wasm?url")` +
   `locateFile`. Chạy thật trên Tauri vẫn cần kiểm chứng tay (xem §6).
3. **Chunk JS lớn nhất 345,21 kB** (`dist/assets/index-*.js`) — khớp
   con số nhóm D báo (~345 kB). Ngoài ra còn asset
   `sql-wasm-*.wasm` 659,81 kB (không phải chunk JS, không tính vào
   ngưỡng cảnh báo 500 kB của Vite). Cả hai đều làm tăng kích thước
   `.msi`; bước kiểm tra ≤ 30 MB trong CI (nhóm A) sẽ bắt nếu vượt —
   `.msi` GĐ5 là 3.055.627 byte nên còn dư địa lớn.

## 5. Kết quả kiểm tra đầy đủ (số liệu thật, chạy trên cây đã gộp)

Chạy ngày 2026-11-30 trên VM (Node v24.22.1, `pnpm` không có trên
PATH nên dùng `./node_modules/.bin/*` trực tiếp; `pnpm` chạy qua
`npx -y pnpm@10.34.9`):

| Kiểm tra                                                                                             | Kết quả                                                                                                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vitest run --coverage` (chạy 2 lần, kết quả giống nhau)                                             | **685/685 test pass, 92 test file** (GĐ5: 592/592 — tăng 93 test GĐ6); **coverage lines 97,24% / branches 87,92% / functions 97,25%** (GĐ5: 97,15% lines). Không có test fail, không có test flaky trong 2 lần chạy. Ngưỡng coverage trong `vitest.config.ts` (lines/functions/statements 80%, branches 70%) đều vượt. |
| `tsc --noEmit` root                                                                                  | Pass                                                                                                                                                                                                                                                                                                                   |
| `tsc --noEmit` apps/desktop                                                                          | Pass                                                                                                                                                                                                                                                                                                                   |
| `tsc --noEmit` từng package (core, alerts, providers, updater, indicators, backtest, market-context) | Pass cả 7                                                                                                                                                                                                                                                                                                              |
| `eslint .`                                                                                           | Pass (exit 0, không lỗi/cảnh báo)                                                                                                                                                                                                                                                                                      |
| `prettier --check .`                                                                                 | Pass ("All matched files use Prettier code style!")                                                                                                                                                                                                                                                                    |
| `vite build` (từ `apps/desktop/`)                                                                    | Pass trong 9,03 s; chunk JS lớn nhất `index-*.js` **345,21 kB** (gzip 106,62 kB); `charts-*.js` 174,22 kB; `vendor-react-*.js` 143,45 kB; `vendor-*.js` 53,98 kB; `vendor-tauri-*.js` 4,04 kB; `sql-wasm-*.wasm` 659,81 kB                                                                                             |
| `pnpm install --frozen-lockfile --lockfile-only`                                                     | Pass ("Done in 950ms", exit 0) — lockfile đồng bộ                                                                                                                                                                                                                                                                      |
| `pnpm install --frozen-lockfile` (đầy đủ)                                                            | Pass ("Already up to date", exit 0) — lockfile không đổi sau khi chạy                                                                                                                                                                                                                                                  |
| Quét `any` trong code mới GĐ6                                                                        | Không có `: any` / `as any`                                                                                                                                                                                                                                                                                            |
| Quét secret/token/key thật trong repo                                                                | Không thấy                                                                                                                                                                                                                                                                                                             |

Lưu ý về công cụ: `pnpm` không có sẵn trên PATH của VM (không có cả
`corepack`); đã dùng `npx -y pnpm@10.34.9` để chạy 2 lệnh kiểm tra
lockfile ở trên, cả hai đều pass và không gặp lỗi EPERM chown như các
nhóm đã gặp với `pnpm add`.

## 6. Việc còn lại cho agent kiểm chứng

1. **Rust / Tauri chưa biên dịch trên VM này** (không có cargo):
   `main.rs` (plugin updater + `db_read`/`db_write`), `Cargo.toml`
   (`tauri-plugin-updater = "2"`), `tauri.conf.json`
   (`plugins.updater`), `capabilities/default.json` — cần CI Windows
   biên dịch `tauri build` và xác nhận `.msi` ra được, như mọi giai
   đoạn trước (xem ADR-0016).
2. **Updater chưa chạy end-to-end** (ADR-0023 §5): pubkey trong
   `tauri.conf.json` vẫn là placeholder
   `"PLACEHOLDER-CHUA-CO-KHOA-KY"`; chưa có khóa minisign thật, chưa
   có tag/release thật, chưa có file `latest.json` thật. Cần người dùng
   tạo khóa + release theo `docs/release-flow.md` rồi mới kiểm chứng
   được check/download/install.
3. **SQLite chưa kiểm chứng tay trên Windows thật**: mở app, chạy
   live, đóng/mở lại và xác nhận nến M1 + alert log còn trong
   `%APPDATA%\GoldPulse\goldpulse.db`; xác nhận wasm sql.js nạp được
   trong Tauri (xem §4.1 mục 2). Chỉ mới kiểm chứng bằng unit test
   (Node) + vite build.
4. **Ký số chưa kiểm chứng**: chưa có secret `WINDOWS_CERTIFICATE`
   nên CI sẽ đi nhánh `CHUA KY`, `.msi` không ký (SmartScreen có thể
   hiện). Cần chứng thư thật để kiểm chứng nhánh ký + `signtool
verify`.
5. **Giữ zoom khi đổi pane (nhóm D) chưa kiểm chứng tay** — chỉ có
   code + test pass, chưa có probe trên app chạy thật (nhóm D đã tự
   ghi nhận).
6. **Không commit, không push trong lần tích hợp này** — cây làm việc
   hiện có 31 file sửa + 26 file mới (xem `git status`); điều phối
   viên commit sau khi kiểm chứng độc lập.
