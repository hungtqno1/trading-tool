# ADR-0021 — GĐ5 tích hợp: kiểm chứng độc lập 4 nhóm song song (FR-11, FR-16–18, FR-20)

- **Ngày:** 2026-11-30
- **Người viết:** Agent kiểm chứng độc lập + tích hợp GĐ5 (không thuộc nhóm A/B/C/D)
- **Trạng thái:** Chấp nhận
- **Liên quan:** ADR-0017 (nhóm A, FR-16), ADR-0018 (nhóm B, FR-17/18),
  ADR-0019 (nhóm C, FR-11), ADR-0020 (nhóm D, FR-20/tray),
  ADR-0016 (tích hợp GĐ4), tài liệu thiết kế §11 (tiêu chí GĐ5)

> **Không phải khuyến nghị đầu tư.** v1.0 chỉ phân tích + cảnh báo,
> không đặt lệnh thật.

## Bối cảnh

4 nhóm làm song song trên cùng cây (head `11e0854`, nhánh `main`):
A = FR-16 thống kê cảnh báo, B = FR-17 SL/TP + FR-18 backtest,
C = FR-11 presets JSON, D = Settings + first-run + tray.
Nhiệm vụ tích hợp: kiểm tra cây, giải quyết xung đột/trùng lặp ở các
file cùng bị nhiều nhóm sửa, sửa lỗi biên dịch nếu có, đồng bộ
lockfile, chạy kiểm chứng độc lập toàn bộ, xác minh từng tuyên bố
của các nhóm bằng code + test chạy lại.

## Quyết định / kết quả tích hợp

### 1. Không có xung đột hợp nhất cần giải quyết

Các file cùng bị nhiều nhóm sửa (`RightPanel.tsx`, `i18n.ts`,
`store.ts`, `App.tsx`, `TopBar.tsx`, `presets.ts`, `engine.ts`,
`log.ts`, `chrome.css`, `pnpm-lock.yaml`) đều đã hợp nhất sạch trong
cây làm việc: không còn marker xung đột, không trùng key, không trùng
import. Bằng chứng đo được:

- `tsc --noEmit` root + `apps/desktop` + từng package
  (`alerts`, `backtest`, `providers`): **sạch, 0 lỗi**.
- `eslint .`: **sạch**. `prettier --check .`: **sạch**.
- `vite build` từ `apps/desktop/`: **xanh** (11,28 s).
- `i18n.ts`: **205 key riêng biệt, mỗi key đúng 2 lần** (vi + en),
  không key nào thừa/thiếu bản dịch.
- CSS `.gp-stats-table` xuất hiện 6 lần nhưng là 6 selector khác nhau
  (base / `th, td` / `th` / căn phải cột số) — không trùng block.
- Không có `any` mới trong bất kỳ file GĐ5 nào.
- Không file tạm/thừa nào còn lại (`git status` chỉ có 51 entry đúng
  phạm vi 4 nhóm + lockfile + 2 tài liệu tích hợp này; `coverage/`,
  `dist/`, `node_modules/` đều đã gitignore).

Vì vậy **tích hợp không sửa hành vi sản phẩm của nhóm nào**; thay đổi
duy nhất của agent tích hợp ngoài tài liệu là lockfile (xem §2).

### 2. Lockfile đã đồng bộ (thay đổi duy nhất ngoài tài liệu)

Nhóm D thêm `@tauri-apps/api@^2.13.0` vào `apps/desktop/package.json`
nhưng lockfile chưa tái sinh: `pnpm install --frozen-lockfile
--lockfile-only` **fail** với `ERR_PNPM_OUTDATED_LOCKFILE`
(`@tauri-apps/api@^2.13.0` thiếu trong `importers.apps/desktop`).
Chạy `npx pnpm@10.34.9 install` (pnpm không có sẵn trên PATH của VM):

- Không gặp lỗi EPERM (chạy với quyền root, lockfile ghi được) nên
  **không cần** cách chown trong biên bản đa nguồn.
- Lockfile thêm đúng 3 dòng: `@tauri-apps/api` specifier `^2.13.0` →
  version `2.13.0` dưới `importers.apps/desktop`. (Toàn bộ diff
  lockfile so với HEAD là 9 dòng: 6 dòng link workspace
  `@goldpulse/backtest` / `@goldpulse/indicators` của nhóm B/C +
  3 dòng này.)
- Kiểm tra lại `pnpm install --frozen-lockfile --lockfile-only`:
  **pass** ("Done in 2.6s").
- Symlink tay `apps/desktop/node_modules/@tauri-apps/api` của nhóm D
  (tạo 20:04 29/11 để build tạm) nay đã thừa — `pnpm install` quản lý
  lại đúng; không cần xóa tay vì `node_modules/` gitignore.

### 3. "6 lỗi tsc ở runner.ts" của nhóm D — KHÔNG tái hiện được

Nhóm D ghi nhận 6 lỗi tsc ở `packages/backtest/src/runner.ts`, nhóm B
báo sạch lúc họ kiểm tra. Agent tích hợp kiểm tra lại ở 4 cấu hình,
tất cả đều sạch, 0 lỗi:

- `tsc --noEmit -p tsconfig.json` (root, include cả `packages/*/src`)
- `tsc --noEmit -p apps/desktop/tsconfig.json`
- `tsc --noEmit -p packages/backtest/tsconfig.json`
- `tsc --noEmit` trực tiếp trên file `runner.ts` (strict, bundler)

**Kết luận: lỗi không có thật trên cây hiện tại — không sửa gì ở
`runner.ts`, giữ nguyên hành vi và test của nhóm B.** Nguyên nhân
khả dĩ nhất: lúc nhóm D kiểm tra, `node_modules` của họ chưa đồng bộ
với `package.json` mới (link workspace `@goldpulse/backtest` /
`@goldpulse/indicators` chưa có, `@tauri-apps/api` chỉ là symlink
tay) — đúng trạng thái lockfile lệch đã xác nhận ở §2. Nếu lỗi tái
hiện trên máy khác, cần báo kèm output tsc đầy đủ thay vì con số.

### 4. Tuyên bố các nhóm — đối chiếu độc lập (chi tiết: biên bản GĐ5 §3)

| Tuyên bố                                                                                                                                                                          | Kết quả kiểm chứng                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A: stats 14/14; % hủy/% xác nhận mẫu số PRE, mẫu số 0 → null                                                                                                                      | **ĐÚNG** — đọc `stats.ts` + chạy riêng `stats.test.ts` 14/14; định nghĩa khớp ADR-0017                                                                                                                                                                                                                                  |
| B: toàn suite 592/592 lúc báo                                                                                                                                                     | **ĐÚNG** (ở lần chạy sạch của agent: 592/592, 80 file)                                                                                                                                                                                                                                                                  |
| B: 29 test nhóm B                                                                                                                                                                 | **KHÔNG KHỚP TRỰC TIẾP** — file nhóm B chứa 21 test (sltp 9 + runner 7 + csv 4 + demo-smoke 1); 29 = 21 + 8 test `presets.test.ts` (file GĐ4, nhóm B có sửa `presets.ts` nên có thể đã cộng gộp khi đếm)                                                                                                                |
| B: tính tay 24 nến khớp runner (2 trade +12/−6, PF 2, DD 6, PRE/CONF 4/4)                                                                                                         | **ĐÚNG** — đọc phép tính tay trong `runner.test.ts`, chạy lại 7/7; đồng thời kiểm chứng lại bằng tay các mốc vào/thoát                                                                                                                                                                                                  |
| B: số liệu mẫu 1 ngày ADR-0018 §4 (preset 0 lệnh; bỏ RSI cross 50 lệnh WR 0,32 PF 0,9257 DD 33,68 PRE/CONF 232/232; RSI>50 56 lệnh WR 0,3393 PF 1,0008 DD 28,21 PRE/CONF 335/335) | **ĐÚNG, KHỚP CHÍNH XÁC** — chạy lại bằng test tạm trên `fixtures/xauusd_m1_1day.csv` (1440 nến) qua `ReplayProvider` + runner thật: preset BUY/SELL 0 lệnh; bỏ RSI cross 50 lệnh, WR 0,32, PF 0,92572, DD 33,676, 232/232/0; RSI>50 56 lệnh, WR 0,33929, PF 1,00076, DD 28,213, 335/335/0. Test tạm đã xóa sau khi chạy |
| C: presets 35/35 (preset-io 19 + chart-template-io 11 + rule-presets 5)                                                                                                           | **ĐÚNG** — chạy riêng từng file, tổng 35/35; round-trip + JSON sai bị từ chối đều có test tên rõ ràng                                                                                                                                                                                                                   |
| D: 47/47 (credentials 10 + tauriCredentialStore 8 + settingsLogic 14 + connectionCheck 8 + tray 4 + gold-live-key 3)                                                              | **ĐÚNG** — chạy riêng từng file, tổng 47/47                                                                                                                                                                                                                                                                             |
| D: cổng kiểm tra kết nối 0 lần gọi mạng khi chưa có key                                                                                                                           | **ĐÚNG** — đọc `connectionCheck.ts` (gate `canCheckConnection` chạy trước mọi `fetch`); test assert rõ "chưa cấu hình → fetch không được gọi" cho từng nhóm                                                                                                                                                             |
| D: không key thật trong repo                                                                                                                                                      | **ĐÚNG** — grep toàn bộ diff theo pattern apikey/botToken/secret/password/bearer + quét literal gán secret: chỉ trúng lệnh `keyring` trong Rust và từ khóa trong comment/test dùng giá trị `FAKE-*`/mock                                                                                                                |
| D: `tsc` sạch với file nhóm D                                                                                                                                                     | **ĐÚNG** (và sạch với toàn cây, xem §3)                                                                                                                                                                                                                                                                                 |
| D: `vite build` xanh, ô nhập Cài đặt bị vô hiệu hóa ở web artifact                                                                                                                | **ĐÚNG** (build xanh; vô hiệu hóa ở chế độ demo là logic trong `SettingsModal`, không kiểm chứng bằng tay trên trình duyệt)                                                                                                                                                                                             |

### 5. Flaky tái hiện ở lần chạy 1 — không phải lỗi GĐ5

Lần chạy toàn suite đầu tiên của agent (chạy **đồng thời** với
`pnpm install`, CPU VM chỉ 1,5 core chia sẻ): **590/592**, fail 2 test
nhạy thời gian từ trước GĐ5:

1. `packages/indicators/src/series.test.ts:234` — đo hiệu năng
   `advance 1 nến mới`: 62,13 ms > ngưỡng 50 ms (nhóm D ghi 1 lần
   591/592 cũng đúng test này).
2. `packages/indicators/src/ai/ai-backtest.test.ts:164` — timeout 5 s
   mặc định khi chạy backtest AI trên ~65k nến dưới tải CPU.

Lần chạy 2 (sạch, không chạy gì khác): **592/592, 0 fail**. Kết luận:
cả 2 đều là **flaky do tải CPU**, không phải hồi quy của GĐ5; không
sửa test, không nới ngưỡng. Ghi chú: ngưỡng 50 ms ở series.test.ts
và timeout mặc định 5 s ở ai-backtest.test.ts vẫn mong manh trên VM
yếu — nếu CI Windows chậm, 2 test này có thể fail thoáng qua lần nữa.

## Độ lệch / việc chưa xong (ghi ở đây, chi tiết: biên bản GĐ5 §6)

1. **Rust chưa biên dịch trên VM** (không có cargo): `keyring` 3.x +
   6 Tauri command (`credential_backend/get/set/delete/has`,
   `set_tray_alert_count`) trong `main.rs` chỉ được đọc code, chưa
   biên dịch — CI Windows kiểm chứng (tiền lệ GĐ4).
2. FR-16 "% đúng hướng sau N nến" **không tính** trong `stats.ts`
   (quyết định có chủ đích, ADR-0017 §5: cần dữ liệu nến sau thời
   điểm cảnh báo; backtest cho hướng đi qua PnL trade nhưng chưa có
   chỉ số per-alert nối vào `AlertStats`).
3. FR-11 tách thành 2 loại file (preset quy tắc + template chart)
   thay vì 1 file chiến lược gộp chỉ báo + quy tắc (ADR-0019).
4. FR-20 GĐ5 chỉ làm phần API key; múi giờ/giao diện tối-sáng/các mục
   cài đặt khác chưa làm. Chuỗi lý do kiểm tra kết nối hiện chỉ tiếng
   Việt (cả khi UI tiếng Anh).
5. Backtest chỉ chạy dữ liệu mẫu demo, chưa nối live; chưa phí/trượt
   giá; chưa thoát theo rule ngược hay khi tín hiệu bị hủy (CANCEL);
   max drawdown tính theo giá đóng; chưa có nút "Thử trên 30 ngày qua"
   trong dialog tạo cảnh báo.
6. Xuất/nhập preset dùng Blob + `<input type=file>` của webview, chưa
   dùng dialog file native của Tauri.
7. JS bundle desktop 652 kB (GĐ4: ~568 kB) — vẫn cảnh báo chunk
   > 500 kB của Vite; chưa tách chunk.
8. CoinGecko check yêu cầu nhập key trước dù provider chạy được
   keyless — theo đúng quy tắc "chỉ gọi mạng khi đã nhập key".

## File thay đổi bởi agent tích hợp

- `pnpm-lock.yaml`: +3 dòng (`@tauri-apps/api` 2.13.0, xem §2).
- Tài liệu: `docs/adr/0021-gd5-tich-hop.md` (file này),
  `docs/bien-ban-ban-giao-giai-doan-5.md`.
- Không sửa file mã nguồn hay test nào của các nhóm.
