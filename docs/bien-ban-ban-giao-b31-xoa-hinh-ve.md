# Biên bản bàn giao — B31: cải thiện UX xóa hình vẽ (bản v0.2.0)

- **Ngày:** 2026-12-02
- **Người làm:** R4 (subagent)
- **Nhánh:** `v020/drawing-delete-ux` (từ main `e3db981`, sau merge PR #15)
- **ADR:** `docs/adr/0044-b31-xoa-hinh-ve-ux.md`
- **Phạm vi:** Founder chốt 2026-12-01 15:05 — vào bản v0.2.0 ngày 04/12.

## 1. Vấn đề (Founder báo trên bản v0.1.0)

Không tìm ra cách xóa hình vẽ đã vẽ. Cơ chế xóa có từ GĐ6 nhưng khó
tìm: đang cầm tool vẽ (fib/trend/…) thì click lên hình vẽ không chọn
được nó → không có nút xóa, phím Delete không tác dụng. Phải tự mò về
tool Con trỏ mới xóa được.

## 2. Thay đổi (đúng 4 điểm, không làm thêm)

1. **Chọn hình khi đang cầm tool vẽ:** click lên hình vẽ có sẵn thì
   CHỌN hình đó (mọi tool), hiện nút xóa + cho phép Delete. Click vùng
   trống vẫn vẽ mới. Đang vẽ dở mà click lên hình khác: hủy điểm đầu
   đang chờ, chọn hình đó.
2. **Phím Delete/Backspace với mọi tool:** có hình đang chọn thì Delete
   xóa hình đó (trước đây chỉ tool Con trỏ). Đang vẽ dở thì Delete hủy
   điểm đầu thay vì xóa hình cũ. Nút nổi "✕ Xóa" cạnh hình cũng hiện
   với mọi tool.
3. **Thanh công cụ xóa nổi:** khi biểu đồ có hình vẽ, góc trên-phải
   chart (lệch trái 80px để không che trục giá) luôn có "✕ Xóa hình đã
   chọn" (mờ khi chưa chọn hình nào) + "🗑 Xóa tất cả hình vẽ". "Xóa
   tất cả" xác nhận 2 bước ngay trên thanh, chỉ xóa hình của biểu đồ
   đang xem (đúng mã + khung).
4. **Chuột phải lên hình vẽ → menu ngữ cảnh:** "Xóa hình vẽ này" /
   "Xóa tất cả hình vẽ". Đóng menu bằng chọn mục / click ra ngoài /
   chuột phải ra ngoài / Escape / đổi tool. Chuột phải vùng trống vẫn
   ra menu mặc định của trình duyệt.

Không đổi: công cụ tẩy "⌫ Xóa", kéo đầu mút, lưu localStorage theo mã

- khung, format dữ liệu. Không thêm state vào store (lý do xem ADR
  §5).

## 3. File thay đổi

| File                                            | Thay đổi                                                                                                                    |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `packages/core/src/drawings.ts`                 | +3 hàm thuần: `resolveDrawingClickAction`, `deleteDrawingById`, `deleteAllDrawingsFor`                                      |
| `packages/core/src/drawings.test.ts`            | +8 test mới (file 11 → 19 test)                                                                                             |
| `apps/desktop/src/drawings/DrawingsOverlay.tsx` | Chọn hình với mọi tool; Delete với mọi tool (pending → hủy điểm đầu); thanh nổi; menu chuột phải; nút xóa hiện với mọi tool |
| `apps/desktop/src/drawings/drawings.css`        | CSS thanh nổi + menu ngữ cảnh + backdrop                                                                                    |
| `apps/desktop/src/i18n.ts`                      | +5 key `drawings.*` (vi + en)                                                                                               |
| `docs/huong-dan-su-dung.md`                     | §7 + §14 theo hành vi mới (chỉ bản tiếng Việt)                                                                              |
| `docs/adr/0044-b31-xoa-hinh-ve-ux.md`           | ADR mới                                                                                                                     |
| `docs/bien-ban-ban-giao-b31-xoa-hinh-ve.md`     | File này                                                                                                                    |

## 4. Kiểm chứng (số liệu thật)

- Full suite: **139 file, 1141/1142 test pass** (baseline 1134 + 8 test
  mới = 1142). 1 fail duy nhất là test flaky đã biết
  `ai-backtest.test.ts` ("không nhìn trước tương lai") — chạy riêng
  file đó: **8/8 pass**; các lần chạy full suite trước đó fail 7 test
  ở 5 file khác nhau (demo-smoke, ai-reference, series, tc03,
  ai-backtest) và **cả 5 file đều pass riêng lẻ (45/45)** — mẫu flaky
  do tải CPU khi chạy song song (ghi từ hotfix #3, R6 quyết điều tra
  riêng sau 04/12), không phải hồi quy của B31 (B31 không động vào
  các file đó).
- Coverage: **Lines 97,89% | Branches 89,66% | Functions 97,73% |
  Statements 97,89%** — ngang baseline V11-2 (97,89/89,64/97,72).
- Typecheck root + desktop: sạch, 0 lỗi.
- ESLint trên file đổi: 0 lỗi (1 warning duy nhất là file `.css` bị
  bỏ qua vì lỡ đưa vào lệnh eslint — không phải lỗi code).
- Prettier trên file đổi: sạch.
- Vite build (chạy đúng cách từ `apps/desktop`): ✓ built in 12,02s.
- Test logic thuần `drawings.test.ts`: 19/19 pass.

## 5. Giới hạn còn tồn (nói thẳng)

1. **Chưa kiểm render React thật bằng mắt** (không có test infra cho
   component React trong repo, GĐ6 đã ghi): vị trí thanh nổi, menu
   chuột phải, nút xóa với mọi tool — Founder kiểm tay trên bản
   v0.2.0.
2. Hướng dẫn tiếng Anh (`docs/user-guide.md`) chưa cập nhật theo hành
   vi mới — chỉ bản tiếng Việt đã sửa.
3. Thanh nổi đặt `right: 80px` theo chiều rộng mặc định của trục giá;
   có `flex-wrap` + `max-width` chống tràn khi cửa sổ hẹp — chưa kiểm
   bằng mắt.

## 6. Founder kiểm tay trên bản v0.2.0 (checklist)

1. Cầm tool Fibonacci, click lên một trendline có sẵn → hình được chọn
   (đậm lên, có tay nắm), nút "✕ Xóa" hiện, bấm Delete xóa được.
2. Cầm tool Trendline, click vùng trống → vẫn vẽ đường mới bình thường.
3. Góc trên-phải chart có thanh "Xóa hình đã chọn" / "Xóa tất cả" khi
   có hình vẽ; không có hình vẽ thì thanh biến mất.
4. Bấm "Xóa tất cả" → hỏi xác nhận 2 bước; xác nhận xong chỉ mất hình
   của biểu đồ đang xem, hình ở mã/khung khác còn nguyên.
5. Chuột phải lên một hình vẽ → menu "Xóa hình vẽ này" / "Xóa tất cả";
   chọn "Xóa hình vẽ này" chỉ xóa đúng hình đó.
6. Đang vẽ dở (đã đặt điểm đầu) bấm Delete → hủy điểm đầu, hình đã
   chọn trước đó không bị xóa.
