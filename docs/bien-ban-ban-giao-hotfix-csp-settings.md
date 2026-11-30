# Biên bản bàn giao — HOTFIX: CSP chặn fetch live + màn Cài đặt không cuộn/đóng

- Ngày: 2026-11-30 · Nhánh: `hotfix/csp-settings` (từ main GD6, bc7f9fa)
- ADR: `docs/adr/0029-hotfix-csp-settings.md`
- Ưu tiên trên GD8. Không động vào nhánh GD7 `v2-p1-nen-tang-pro` (PR #1 draft).

## 1. Phạm vi (chỉ 3 lỗi người dùng gặp trên Windows thật)

| #          | Lỗi                                                                 | Sửa                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 CRITICAL | CSP không có `connect-src` → WebView2 chặn mọi fetch/WebSocket live | Thêm `connect-src` với 17 origin đối chiếu code thật (xem ADR-0029 §1). `default-src`/`style-src` giữ nguyên. Không thêm `stream.binance.com` (code không dùng), `example.*` (placeholder test), `github.com` (updater do plugin Rust gọi)                                                                                                                                                    |
| 2 HIGH     | Màn Cài đặt không cuộn, không thấy nút Đóng                         | Nguyên nhân thật: `.modal` trong `chart.css` (nạp sau `chrome.css`, cùng độ đặc hiệu 1 class) đè `overflow-y: auto` của `.gp-settings-modal` bằng `overflow: hidden` → nội dung quá 84vh bị cắt, nút Đóng nằm dưới phần cắt. Sửa bằng `.modal.gp-settings-modal` (2 class), chia modal thành head (nút X) / body cuộn / footer sticky; thêm đóng bằng Esc và bấm backdrop; thanh cuộn nhìn rõ |
| 3 nhỏ      | Kết quả "Kiểm tra kết nối" cũ còn sau khi Xóa key                   | Lưu/Xóa key thành công thì xóa kết quả cũ của nhóm đó (`clearCheckResultForField`)                                                                                                                                                                                                                                                                                                            |

## 2. File thay đổi

| File                                                  | Nội dung                                                                                                                        |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `apps/desktop/src-tauri/tauri.conf.json`              | Thêm `connect-src` vào CSP                                                                                                      |
| `apps/desktop/src/components/SettingsModal.tsx`       | Nút X, Esc, bấm backdrop đóng, chia head/body/footer, xóa results cũ khi Lưu/Xóa                                                |
| `apps/desktop/src/chrome.css`                         | `.modal.gp-settings-modal`, `.gp-settings-head`, `.gp-settings-close`, `.gp-settings-body` (cuộn + scrollbar rõ), footer sticky |
| `apps/desktop/src/settings/settingsLogic.ts`          | Thêm `isEscapeKey()`, `clearCheckResultForField()` (thuần, test được)                                                           |
| `apps/desktop/src/security/csp.test.ts` (mới)         | Test CSP allowlist: đọc `tauri.conf.json` thật, assert đủ/không thừa origin, quét host code thật phải nằm trong CSP             |
| `apps/desktop/src/settings/settingsLogic.test.ts`     | Thêm test xóa results + Esc                                                                                                     |
| `docs/adr/0029-hotfix-csp-settings.md` (mới)          | ADR: vì sao test không bắt được lỗi CSP + cách phòng ngừa                                                                       |
| `docs/bien-ban-ban-giao-hotfix-csp-settings.md` (mới) | Biên bản này                                                                                                                    |

## 3. Kết quả kiểm tra (số liệu thật, đo ngày 30/11/2026)

| Kiểm tra                                        | Kết quả                                                                                                                                                                                                                                                                         |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test` (đầy đủ)                            | **691/691 pass (93 file)** — 685 cũ (main GD6) + 6 mới (CSP 4, settingsLogic 2), không test cũ nào fail, không flake ở lần chạy này                                                                                                                                             |
| `pnpm typecheck`                                | Sạch (0 lỗi)                                                                                                                                                                                                                                                                    |
| `pnpm lint`                                     | Sạch (0 lỗi)                                                                                                                                                                                                                                                                    |
| Prettier (`--check` trên file đổi)              | Sạch                                                                                                                                                                                                                                                                            |
| `pnpm --filter @goldpulse/desktop build` (Vite) | Build xong (11,91 s), `dist/assets/index-*.js` 345,91 kB, CSS 16,92 kB                                                                                                                                                                                                          |
| Xác minh trong bản build                        | CSP đọc lại từ `tauri.conf.json` đủ 17 origin; CSS build có `.modal.gp-settings-modal` (flex column, `overflow: hidden`) + `.gp-settings-body` (`overflow-y: auto`, scrollbar); JS build có class `gp-settings-close`/`gp-settings-body`/`gp-settings-head` và handler `Escape` |

## 4. Giới hạn kiểm chứng — chưa kiểm trên Windows thật

Hotfix này **chưa được kiểm tay trên máy Windows thật** (không có máy
trong môi trường làm việc). Kiểm chứng gồm: unit test + typecheck/lint/
prettier + build Vite + đọc lại CSP/CSS/JS trong bản build. Cần người
dùng kiểm tay sau khi có .msi mới từ nhánh này:

**Bước kiểm tay (người dùng làm trên Windows):**

1. Cài .msi mới build từ nhánh `hotfix/csp-settings`.
2. Mở app → **Cài đặt** → nhập key Twelve Data → **Lưu** → bấm
   **"Kiểm tra kết nối"** → phải báo OK (trước hotfix luôn fail).
   Nhập key sai rồi Lưu → kết quả OK cũ (nếu có) phải biến mất.
3. Màn Cài đặt: cuộn xuống được tới cuối, thấy nút **Đóng** ở đáy
   mà không cần cuộn; bấm **X** góc trên-phải, phím **Esc**, bấm ra
   ngoài backdrop — cả 3 đều đóng được modal.
4. Xóa key một nhóm → kết quả kiểm tra cũ của nhóm đó biến mất.

## 5. Rủi ro & việc chưa làm

1. **CSP allowlist là danh sách tĩnh.** Provider mới / đổi host mà quên
   sửa `tauri.conf.json` sẽ lại bị chặn — test CSP mới sẽ fail trước
   (đó là mục đích của test), nhưng người thêm provider vẫn phải nhớ
   chạy test.
2. **Esc wiring kiểm bằng code-read**, chưa có test DOM (vitest chạy
   Node, không có DOM). Logic phím (`isEscapeKey`) có unit test.
3. **Chưa kiểm tay trên WebView2 thật** — xem §4. Nếu trên máy thật
   vẫn không cuộn được thì nguyên nhân nằm ngoài cascade CSS và cần
   báo lại kèm ảnh màn hình.
4. Nút "Cài đặt" ở TopBar vẫn chỉ mở, không toggle (ngoài phạm vi).
5. Nhánh GD7 (`v2-p1-nen-tang-pro`, PR #1 draft) **cần nhận CSP fix này
   khi rebase/merge** — CSP fix nằm trên main, GD7 rebase lên main sẽ
   có; không tự merge GD7 trong hotfix này.

## 6. Bước tiếp theo (cần phê duyệt, không tự làm)

1. Parent push nhánh `hotfix/csp-settings` qua github.py → CI build
   Windows → lấy .msi mới → người dùng kiểm tay theo §4.
2. Sau khi kiểm tay đạt: merge hotfix vào main (ưu tiên trên GD8).
3. GD7 rebase lên main sau khi hotfix merge để nhận CSP fix.
