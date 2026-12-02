# ADR-0044 — B31: cải thiện UX xóa hình vẽ (bản v0.2.0)

- **Ngày:** 2026-12-02
- **Người viết:** R4
- **Trạng thái:** Chấp nhận (chờ R7 QC + R6 quyết merge)
- **Liên quan:** ADR-0025 §4 (phím Delete xóa drawing, GĐ6); docs/huong-dan-su-dung.md §7, §14
- **Số ADR:** dùng **0044** — số 0041 đã được thiết kế V11-1b của R3 lấy
  (tài liệu thiết kế, chưa có file trong repo); 0042/0043 để dành cho
  B38/B39. Không dùng 0041 để tránh trùng.

## Bối cảnh

Founder báo 2026-12-01 trên bản release v0.1.0: không tìm ra cách xóa
hình vẽ đã vẽ trên chart. Cơ chế xóa có từ GĐ6 (ADR-0025) nhưng khó
tìm:

1. Công cụ tẩy "⌫ Xóa" + click hình → xóa ngay.
2. Công cụ con trỏ "↖ Con trỏ" + click hình để chọn → nút nổi "✕ Xóa".
3. Con trỏ + đã chọn + phím Delete/Backspace.

**Điểm yếu (nguyên nhân Founder không tìm ra):** khi đang cầm một công
cụ VẼ (fib/trend/rect/…) thì click lên hình vẽ có sẵn KHÔNG chọn được
nó — `onDrawingClick` trong `DrawingsOverlay.tsx` chỉ xử lý tool
"erase" (xóa) và "cursor" (chọn); tool vẽ khác thì không làm gì, nút
xóa không hiện, phím Delete không tác dụng (handler Delete cũng chỉ
chạy khi tool là "cursor"). Người dùng đang cầm tool vẽ phải tự mò về
tool Con trỏ mới xóa được — không có gì trong giao diện chỉ ra điều đó.

Founder chốt 2026-12-01 15:05: cải thiện UX xóa hình vẽ để vào bản
v0.2.0 ngày 04/12, cùng lát volume V11-2 (PR #15, đã merge).

## Quyết định

### 1. Click lên hình vẽ có sẵn khi đang cầm tool vẽ → CHỌN hình đó

- Logic thuần mới trong `packages/core/src/drawings.ts`:
  `resolveDrawingClickAction(tool)` — `"erase"` → `"delete"`, mọi tool
  còn lại → `"select"`. Đã có unit test cho đủ 9 tool.
- `DrawingsOverlay.onDrawingClick` dùng hàm này: tool vẽ click lên
  hình thì chọn hình (hiện nút xóa, cho phép Delete); click vùng trống
  vẫn đặt điểm vẽ mới như cũ (click-catcher nằm dưới hình, hình chặn
  event bằng stopPropagation nên hai đường không lẫn nhau).
- Đang vẽ dở (đã đặt điểm đầu, `pending != null`) mà click lên một
  hình có sẵn: hủy điểm đầu đang chờ và chọn hình đó — click lên hình
  nghĩa là "tôi muốn hình này", không phải tiếp tục nét vẽ dở.

### 2. Phím Delete/Backspace có tác dụng với mọi tool

- Handler keydown trong `DrawingsOverlay` bỏ điều kiện `tool ===
"cursor"`: có hình đang chọn thì Delete xóa hình đó, bất kể tool
  đang cầm. Vẫn giữ các guard cũ: chỉ khi cell đang active, và không
  khi đang gõ trong input/textarea/select.
- Đang vẽ dở (`pending != null`): Delete hủy điểm đầu đang chờ thay
  vì xóa hình đã chọn trước đó — tránh xóa nhầm khi đang đặt điểm.
- Nút nổi "✕ Xóa" cạnh hình đang chọn cũng hiện với mọi tool (trước
  đây chỉ khi tool là "cursor").

### 3. Thanh công cụ xóa nổi — luôn thấy khi biểu đồ có hình vẽ

- Khi `visible.length > 0`, góc trên-phải vùng chart hiện thanh gồm:
  **"✕ Xóa hình đã chọn"** (mờ đi khi chưa chọn hình nào) và
  **"🗑 Xóa tất cả hình vẽ"**.
- Thanh đặt lệch trái 80px (`right: 80px`) để không che trục giá bên
  phải của chart.
- "Xóa tất cả" là xác nhận 2 bước ngay trên thanh (bấm lần 1 → hiện
  "Xóa tất cả hình vẽ trên biểu đồ này? (N)" + nút "Xóa hết" / "Hủy";
  bấm lần 2 mới xóa) — app không dùng `window.confirm` ở đâu cả nên
  không đưa `window.confirm` vào đây.
- "Xóa tất cả" chỉ xóa hình của biểu đồ đang xem (đúng mã + khung),
  qua hàm thuần mới `deleteAllDrawingsFor` (đã có test: mã/khung khác
  giữ nguyên). Hàm xóa một hình `deleteDrawingById` cũng được tách ra
  thành hàm thuần có test (trước đây là filter inline trong overlay).

### 4. Chuột phải lên một hình vẽ → menu ngữ cảnh

- `onContextMenu` trên từng hình vẽ: chặn menu mặc định của trình
  duyệt, chọn hình đó, hiện menu nhỏ tại điểm click với 2 mục:
  **"Xóa hình vẽ này"** và **"Xóa tất cả hình vẽ"** (mục sau mở lại
  bước xác nhận của thanh công cụ nổi).
- Đóng menu bằng: chọn một mục, click ra ngoài (lớp backdrop trong
  suốt), chuột phải ra ngoài, phím Escape, đổi tool.
- Chuột phải vào vùng trống không bị chặn — menu mặc định của trình
  duyệt vẫn hiện như cũ.

### 5. Những gì KHÔNG đổi

- Công cụ tẩy "⌫ Xóa" (click hình xóa ngay) và mọi cơ chế chọn/kéo
  đầu mút/sửa hình vẽ giữ nguyên.
- Drawings vẫn lưu localStorage theo mã + khung, không đổi format.
- Không thêm state vào store: trạng thái drawings vẫn là state cục bộ
  của `DrawingsOverlay` (mỗi cell một overlay). Vì vậy thanh công cụ
  nổi đặt trong overlay (góc chart) thay vì thanh công cụ trái
  `LeftToolbar` — toolbar trái là toàn cục, không biết drawings của
  từng cell; đưa drawings lên store là refactor lớn, ngoài phạm vi B31.
- i18n: thêm 5 key `drawings.*` (deleteSelected, deleteAll,
  deleteThis, deleteAllConfirm, deleteAllGo), đủ cả vi lẫn en; nút
  "Hủy" dùng lại key `alert.cancelBtn` đã có.

## Kiểm chứng

- Unit test mới: **8 test** trong `packages/core/src/drawings.test.ts`
  (resolveDrawingClickAction 2, deleteDrawingById 3,
  deleteAllDrawingsFor 3); file drawings.test.ts từ 11 lên 19 test.
- Full suite + coverage + typecheck (root + desktop) + ESLint +
  Prettier + Vite build: xem biên bản bàn giao B31 (số liệu thật sau
  khi chạy).
- **Chưa kiểm chứng bằng mắt trên UI thật** (không có render React
  thật trong phạm vi này): vị trí thanh công cụ nổi, menu chuột phải,
  nút xóa với mọi tool — Founder kiểm tay trên bản v0.2.0.

## Việc còn lại / rủi ro

1. Founder kiểm tay trên máy thật (bản v0.2.0): chọn hình khi đang cầm
   tool vẽ, Delete với mọi tool, thanh nổi, menu chuột phải, xóa tất
   cả (kiểm cả trường hợp có hình ở mã/khung khác — phải còn nguyên).
2. Hướng dẫn sử dụng tiếng Anh (`docs/user-guide.md`) chưa cập nhật
   theo hành vi mới — chỉ bản tiếng Việt (`docs/huong-dan-su-dung.md`
   §7, §14) đã sửa trong nhánh này.
3. Thanh nổi đặt `right: 80px` theo chiều rộng mặc định của trục giá
   lightweight-charts; nếu người dùng thu hẹp cửa sổ tới mức tối thiểu
   (minWidth 1280) thì thanh có `flex-wrap` + `max-width` nên tự xuống
   2 dòng, không tràn — chưa kiểm bằng mắt.

## Ghi chú khôi phục

Nhánh này từng bị mất một lần do VM restart xóa `/tmp` (worktree
`/tmp/goldpulse-b31` bị xóa cùng toàn bộ thay đổi chưa commit). Toàn bộ
thay đổi đã được áp lại từ đầu và commit ngay sau khi kiểm chứng xong
để tránh mất lần nữa; worktree của các nhánh song song (B38/B39/V11-1b)
cũng bị xóa cùng lúc.
