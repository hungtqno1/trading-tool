# ADR-0036 — Hotfix #4: panel phải tràn dưới thanh trạng thái + ghi chú Telegram sai + áp preset trùng rule

Ngày: 2026-12-01. Trạng thái: đã triển khai trên nhánh `hotfix/right-panel-scroll-telegram` (từ nền tái tạo local của main `753b46f`, tree khớp byte-identical với remote — xem §5), chưa push, chưa mở PR, chờ CI Windows + kiểm tay của Founder trên bản Windows thật.

## 1. Vấn đề (Founder báo, ảnh chụp 13:57, bản .msi 10:52 của PR #3)

1. **Nội dung panel phải tràn xuống dưới thanh trạng thái** — tab Cảnh báo dài thì thẻ cảnh báo SELL bị cắt đôi ở đáy, phần dưới hiển thị xuyên qua/dưới StatusBar.
2. **Ghi chú Telegram hiển thị sai** — cuối tab Cảnh báo vẫn hiện "Telegram: nhập bot token + chatId ở Cài đặt" dù Founder đã nhập token + chatId từ 13:55 (checkbox Telegram đã bật được).
3. **Áp preset 2 lần tạo rule trùng** — ảnh chụp có 2 thẻ XAUUSD BUY M9 giống hệt nhau. Preset mặc định chỉ có 2 rule (BUY + SELL) nên bản trùng đến từ việc áp lại preset.

## 2. Bug 1 — Panel tràn: `.rp-body` không cuộn được

### Nguyên nhân (đọc code, khớp chẩn đoán của parent)

- `.app { height: 100vh; display: flex; flex-direction: column; }` và `.main { flex: 1; min-height: 0; }` đã giới hạn chiều cao vùng giữa (chart + panel) — StatusBar là flex item cuối, luôn ở đáy.
- Nhưng `.right-panel` (flex item của `.main`, `display: flex; flex-direction: column`) KHÔNG có `min-height: 0` — flex item mặc định `min-height: auto` nên nội dung cao đẩy panel phình ra; và `.right-panel .rp-body` (`styles.css:165`) chỉ có `padding: 10px`, KHÔNG có `flex: 1; min-height: 0; overflow-y: auto` — nội dung dài hơn panel thì tràn ra ngoài, vẽ đè xuống vùng StatusBar thay vì cuộn trong panel.

### Quyết định

- `.right-panel { min-height: 0; }` và `.right-panel .rp-body { flex: 1; min-height: 0; overflow-y: auto; }` (giữ `padding` + màu cũ). Không đổi `.main`, `.app`, StatusBar, không đổi chiều rộng panel.
- CSS không có test unit — kiểm chứng bằng Founder kiểm tay trên bản Windows thật (mục §6).

## 3. Bug 2 — Ghi chú Telegram hardcode "chưa cấu hình"

### Nguyên nhân (đọc code)

- `AlertsTab` trong `RightPanel.tsx` render cố định `tx(t, "alert.telegramOff", ...)` ở cuối tab, không hề đọc CredentialStore. Đây là câu viết từ GĐ5 khi Telegram chưa có cấu hình; hotfix #3 chỉ sửa checkbox trong `AlertDialog`, không sửa ghi chú này.

### Quyết định

- Dùng lại đúng hàm `checkTelegramConfigured(store)` của hotfix #3 (`AlertDialog.tsx`) — cùng điều kiện engine dùng để gửi (CẢ bot token VÀ chatId đều có; lỗi đọc store → coi như chưa cấu hình). `AlertsTab` kiểm tra lại mỗi lần mở tab (component unmount khi đổi tab nên `useEffect` chạy lại — cùng pattern `cancelled` như `AlertDialog`).
- Đã cấu hình → hiển thị "Telegram: đã cấu hình" (key i18n mới `alert.telegramOn`, thêm cả 2 từ điển vi/en); chưa → giữ câu nhắc nhập `alert.telegramOff`.
- Hàm chọn key tách thành hàm pure export `telegramNoteKey(configured)` để test được (vitest chạy node, không render React).
- **Giới hạn đã biết:** nếu Founder nhập key ở Cài đặt trong lúc tab Cảnh báo đang mở (không đổi tab), ghi chú chỉ cập nhật ở lần mở tab sau — Cài đặt là overlay, `AlertsTab` không unmount. Chấp nhận được (nhập key xong thường đóng Cài đặt rồi nhìn lại tab; ghi chú chỉ là thông tin, không chặn gửi).

## 4. Bug 3 — Áp preset trùng rule: chỉ tránh trùng theo `id`

### Nguyên nhân (đọc code)

- `handleApplyPreset` cũ chỉ kiểm tra `existingIds.has(rule.id)`: rule trùng id thì cấp id mới và thêm lại, rule khác id thì thêm thẳng. Áp cùng preset 2 lần: lần 2 rule có id đã tồn tại → được cấp id mới → thêm lại → 2 thẻ giống hệt nhau, chỉ khác id (không nhìn thấy trên UI).

### Quyết định

- Logic thuần mới trong `packages/alerts/src/preset-apply.ts` (export qua barrel), `handleApplyPreset` chỉ gọi nó rồi thêm theo kế hoạch:
  - `sameRuleContent(a, b)`: "cùng nội dung" = symbol + side + timeframe + logic + conditions + channels. id, name, enabled, leadTimeSec... không tính. Thứ tự `conditions` là một phần nội dung hiển thị nên so sánh theo thứ tự; thứ tự `channels` không mang nghĩa nên so sánh dạng tập hợp.
  - `planPresetApply(existing, incoming, nextId)`: rule trùng nội dung với rule đã có (kể cả trùng trong cùng 1 preset) → bỏ qua (`skipped`); rule trùng id nhưng khác nội dung → thêm với id mới (`renamed`, `nextId` do caller cấp — desktop dùng `nextAlertRuleId` của store); rule mới thật sự → thêm giữ nguyên id.
  - Thông báo sau khi áp preset ghi rõ số rule đã thêm, số đổi id, số trùng nội dung đã bỏ qua.
- **Test đỏ → xanh:** 13 test mới (`preset-apply.test.ts`) — đỏ trước sửa (module chưa tồn tại), xanh sau sửa: áp preset lần 2 thêm 0 rule; cùng nội dung khác id vẫn bỏ qua; trùng id khác nội dung được thêm với id mới; 2 rule giống nhau trong cùng 1 preset chỉ thêm 1; rule khác symbol thêm bình thường; đổi thứ tự kênh vẫn coi là trùng, đổi thứ tự điều kiện thì không.

## 5. Nền nhánh + file đổi

- Nền: remote main `753b46f` (PR #3 merge 13:58) chưa có object local; tái tạo bằng merge local `v11-0-contracts` (aca80df) + `hotfix/alltick-gold-indicators` (9befc02, tree == remote eaf5a270) — 2 nhánh không chạm file nào của nhau, merge sạch. Tree sau merge `22ba8e1591d7ae4e3b6704657572ac7967faa0b8` **khớp byte-identical với tree của remote main 753b46f** (kiểm qua API `GET /git/commits/753b46f`, parents 1a43725d + eaf5a270). Nhánh mới `hotfix/right-panel-scroll-telegram` tạo từ nền đó. **Không push, không mở PR, không merge.**
- File đổi (4 sửa + 3 mới + ADR + biên bản): `apps/desktop/src/styles.css` (+4), `apps/desktop/src/components/RightPanel.tsx` (+50/−17), `apps/desktop/src/i18n.ts` (+2), `packages/alerts/src/index.ts` (+1 export); mới `packages/alerts/src/preset-apply.ts` (86 dòng), `packages/alerts/src/preset-apply.test.ts` (120 dòng, 13 test), `apps/desktop/src/components/right-panel-telegram.test.ts` (19 dòng, 2 test).

## 6. Kiểm chứng + giới hạn chưa xác minh trên máy thật

- Toàn bộ suite: **850/850 test pass, 114 file** (nền sau merge PR #3 = 835 test / 112 file; +15 test mới). Coverage: **Lines 97.5% | Branches 88.82% | Functions 97.31%**. Typecheck root + desktop OK, ESLint OK, Prettier OK, Vite build OK (162 modules, 3.52s).
- **Chưa xác minh trên máy thật (Founder kiểm tay là bước cuối):** (1) panel phải cuộn trong `.rp-body`, không còn tràn dưới StatusBar, thẻ SELL không bị cắt; (2) ghi chú Telegram hiện "đã cấu hình" sau khi nhập key; (3) áp preset mẫu 2 lần chỉ còn đúng 2 rule BUY/SELL, thông báo ghi rõ số rule trùng đã bỏ qua. Vitest chạy node, không render React thật — cả 3 điểm trên đều cần kiểm trên .msi sau merge.
- Mục kiểm tay số 5 của R6 (X/backdrop chỉ đóng panel + chỉ báo còn nguyên sau 1 nến M1 mới — thuộc hotfix #3) vẫn chưa có xác nhận riêng: kiểm lại cùng trên bản build sau merge của hotfix này.
