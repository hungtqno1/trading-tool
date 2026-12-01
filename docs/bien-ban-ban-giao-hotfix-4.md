# Biên bản bàn giao — Hotfix #4: panel phải tràn + ghi chú Telegram sai + áp preset trùng rule

Ngày: 2026-12-01. Nhánh: `hotfix/right-panel-scroll-telegram` (từ nền tái tạo local của main `753b46f`, tree khớp byte-identical với remote — xem §4). ADR: `docs/adr/0036-hotfix-right-panel-scroll-telegram.md`. **Chưa push, chưa mở PR, chưa merge** (theo yêu cầu nhiệm vụ).

## 1. Vấn đề (Founder báo, ảnh chụp 13:57, bản .msi 10:52 của PR #3)

1. Nội dung panel phải tràn xuống dưới thanh trạng thái — thẻ cảnh báo SELL bị cắt đôi ở đáy.
2. Ghi chú Telegram cuối tab Cảnh báo vẫn hiện "nhập bot token + chatId ở Cài đặt" dù Founder đã nhập từ 13:55.
3. Áp preset mẫu 2 lần tạo 2 thẻ XAUUSD BUY M9 giống hệt nhau.

## 2. Nguyên nhân + sửa

### Bug 1 — Panel tràn (`.rp-body` không cuộn được)

- **Nguyên nhân:** `.app { height: 100vh }` + `.main { flex: 1; min-height: 0 }` đã giới hạn chiều cao, nhưng `.right-panel` không có `min-height: 0` và `.rp-body` chỉ có `padding: 10px` — không `flex: 1; min-height: 0; overflow-y: auto` nên nội dung dài tràn ra ngoài panel, vẽ đè xuống vùng StatusBar.
- **Sửa (`apps/desktop/src/styles.css`):** `.right-panel { min-height: 0; }`, `.rp-body { flex: 1; min-height: 0; overflow-y: auto; }`. Không đổi `.main`, `.app`, StatusBar, chiều rộng panel.

### Bug 2 — Ghi chú Telegram hardcode "chưa cấu hình"

- **Nguyên nhân:** `AlertsTab` (`RightPanel.tsx`) render cố định key `alert.telegramOff`, không đọc CredentialStore. Hotfix #3 chỉ sửa checkbox trong `AlertDialog`, không sửa ghi chú này.
- **Sửa:** dùng lại `checkTelegramConfigured(store)` của hotfix #3 (cùng điều kiện engine dùng để gửi: CẢ bot token VÀ chatId đều có; lỗi đọc store → chưa cấu hình); kiểm tra lại mỗi lần mở tab Cảnh báo. Đã cấu hình → "Telegram: đã cấu hình" (key mới `alert.telegramOn`, thêm cả vi/en); chưa → giữ câu nhắc nhập. Hàm chọn key tách thành hàm pure export `telegramNoteKey(configured)` để test được.
- **Giới hạn:** nhập key ở Cài đặt trong lúc tab Cảnh báo đang mở thì ghi chú cập nhật ở lần mở tab sau (Cài đặt là overlay, tab không unmount) — chỉ là thông tin, không chặn gửi.

### Bug 3 — Áp preset trùng rule (chỉ tránh trùng theo `id`)

- **Nguyên nhân:** `handleApplyPreset` cũ chỉ kiểm tra trùng `id`: trùng id thì cấp id mới và thêm lại → áp cùng preset 2 lần tạo 2 thẻ giống hệt nhau, chỉ khác id.
- **Sửa:** logic thuần mới `packages/alerts/src/preset-apply.ts` — `sameRuleContent` (cùng nội dung = symbol + side + timeframe + logic + conditions + channels; thứ tự conditions tính, thứ tự channels không) và `planPresetApply(existing, incoming, nextId)`: trùng nội dung → bỏ qua; trùng id nhưng khác nội dung → thêm với id mới; rule mới thật sự → thêm giữ nguyên id. `handleApplyPreset` chỉ gọi nó rồi thêm theo kế hoạch; thông báo ghi rõ số rule đã thêm / đổi id / trùng nội dung đã bỏ qua.

## 3. Test (đỏ → xanh)

- `packages/alerts/src/preset-apply.test.ts` — 13 test: áp preset lần 2 thêm 0 rule; cùng nội dung khác id vẫn bỏ qua; trùng id khác nội dung được thêm với id mới; 2 rule giống nhau trong cùng 1 preset chỉ thêm 1; rule khác symbol thêm bình thường; đổi thứ tự kênh vẫn trùng, đổi thứ tự điều kiện thì không.
- `apps/desktop/src/components/right-panel-telegram.test.ts` — 2 test: `telegramNoteKey(true)` → `alert.telegramOn`, `false` → `alert.telegramOff`.

## 4. Nền nhánh + file đổi

- Nền: remote main `753b46f` chưa có object local; tái tạo bằng merge local `v11-0-contracts` (aca80df) + `hotfix/alltick-gold-indicators` (9befc02) — không chạm file nào của nhau, merge sạch. Tree sau merge `22ba8e1591…` khớp byte-identical với tree remote main `753b46f` (kiểm qua API). Nhánh `v11-0-contracts` và `hotfix/alltick-gold-indicators` giữ nguyên, không force-reset nhánh nào.

| File                                                             | Đổi                                                                                                                                      |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/desktop/src/styles.css`                                    | `.right-panel` +`min-height: 0`; `.rp-body` +`flex: 1; min-height: 0; overflow-y: auto`                                                  |
| `apps/desktop/src/components/RightPanel.tsx`                     | `telegramNoteKey` + state/effect kiểm tra Telegram khi mở tab + ghi chú theo trạng thái thật; `handleApplyPreset` dùng `planPresetApply` |
| `apps/desktop/src/i18n.ts`                                       | Thêm `alert.telegramOn` (vi "Telegram: đã cấu hình", en "Telegram: configured")                                                          |
| `packages/alerts/src/index.ts`                                   | Export `preset-apply.js`                                                                                                                 |
| `packages/alerts/src/preset-apply.ts` (mới)                      | `sameRuleContent`, `planPresetApply`                                                                                                     |
| `packages/alerts/src/preset-apply.test.ts` (mới)                 | 13 test dedupe preset                                                                                                                    |
| `apps/desktop/src/components/right-panel-telegram.test.ts` (mới) | 2 test `telegramNoteKey`                                                                                                                 |

## 5. Kiểm chứng (tự chạy, số thật)

- Toàn bộ suite: **850/850 test pass, 114 file** (nền 835/112 + 15 test mới). Coverage: **Lines 97.5% | Branches 88.82% | Functions 97.31% | Statements 97.5%**.
- Typecheck root OK, typecheck desktop OK, ESLint OK, Prettier OK, Vite build OK (162 modules, 3.52s).
- Lưu ý: 1 lỗi typecheck trung gian ở file test mới (`noUncheckedIndexedAccess`, `buy` có thể `undefined`) đã sửa theo pattern `!` của `presets.test.ts`; 2 file mới lỗi format Prettier đã chạy `--write` — sau đó chạy lại toàn bộ kiểm chứng và đều xanh.

## 6. Chưa xác minh trên máy thật — Founder kiểm tay trên .msi sau merge

1. Panel phải: tab Cảnh báo dài thì cuộn trong panel, không tràn dưới StatusBar, thẻ SELL không bị cắt.
2. Ghi chú Telegram hiện "Telegram: đã cấu hình" (sau khi đã nhập key).
3. Áp preset mẫu 2 lần chỉ còn đúng 2 rule BUY/SELL; thông báo ghi rõ số rule trùng đã bỏ qua.
4. Mục kiểm tay số 5 của R6 (X/backdrop chỉ đóng panel + chỉ báo còn nguyên sau 1 nến M1 mới) kiểm lại cùng trên bản build này.

## 7. Bước tiếp theo (không thuộc nhiệm vụ này)

Push nhánh → mở PR (draft) → CI Windows xanh → R7 QC → Founder kiểm tay → merge. GD8 vẫn tạm dừng (nhánh `v2-gd8-paper-execution` ở commit `c050be7`, không động vào).
