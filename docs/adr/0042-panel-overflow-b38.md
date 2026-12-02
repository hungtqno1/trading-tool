# ADR-0042: Sửa tràn giao diện panel phải (B38) — v0.2.0

- Ngày: 2026-12-02
- Trạng thái: Đã triển khai, chờ R7 QC + merge (vào bản v0.2.0 ngày 04/12)
- Quyết định: D-31 (Founder, 2026-12-02) — B38 + B39 vào bản v0.2.0 ngày 04/12
- Liên quan: ADR-0036 (hotfix #4: panel phải cuộn trong rp-body), ảnh Founder
  `workspace/user/media_library/image/image-2d4d4a8e.png` (tab Nhật ký),
  `workspace/user/media_library/image/image-ab29d9e3.png` (tab Cảnh báo)

## 1. Bối cảnh

Founder kiểm tay trên bản release v0.1.0, báo panel phải (cố định 300px) bị tràn:
(1) thanh tab 6 mục, nhãn gãy 2 dòng, khó đọc, có mũi tên ▶; (2) hàng preset bị
cắt chữ ("Xu hướng + Độ…", "test (3 quy…"); (3) trục giá bị che một phần.

R4 chẩn đoán bằng đọc code + ảnh (không chẩn đoán lại trong ADR này):

- Thanh tab: `.rp-tabs` (`apps/desktop/src/styles.css`) là flex, không wrap,
  không overflow-x. 6 nút tab + nút ▶ chia 288px khả dụng (300px trừ padding
  6px mỗi bên) → nút co lại, nhãn tiếng Việt gãy 2 dòng. ▶ là nút
  "Thu gọn panel", KHÔNG phải mũi tên tràn — không có tab thứ 7 nào bị giấu;
  cả 6 tab đều hiện đủ, chỉ bị bóp.
- Hàng preset: `.gp-preset-name` (`apps/desktop/src/chrome.css:170`) là
  `flex: 1` + `min-width: 0` + `overflow: hidden` + `text-overflow: ellipsis`
  - `white-space: nowrap`. Panel 300px trừ padding 10px mỗi bên còn 280px;
    2–3 nút ("Áp dụng", "Xuất (.json)", "×") chiếm ~180–205px nên tên chỉ còn
    ~75–100px → "Xu hướng + Độ…", "test (3 quy…". Tên preset — thứ cần đọc
    nhất — lại là thứ bị cắt.
- Trục giá: KHÔNG có cơ chế nào trong code che trục giá. Layout chính là flex
  (toolbar 44px + vùng chart `min-width: 0` + panel 300px, đều co được);
  ChartCell resize theo ResizeObserver đúng kích thước vùng chứa; trục giá vẽ
  trong canvas. Cửa sổ có `minWidth: 1280` (`tauri.conf.json`) nên chart tối
  thiểu còn 936px. Số trục bị cắt trong ảnh 1 nằm đúng mép trái của ẢNH, ảnh 2
  cùng trục đó hiện đủ (3700.00–3560.00) → nhiều khả năng là ảnh crop, KHÔNG
  phải lỗi app. B38 KHÔNG sửa code cho trục giá (xem §5).

## 2. Quyết định

Chỉ sửa CSS, không đổi logic (2 file, +6/−4 dòng):

### 2.1 Thanh tab — `apps/desktop/src/styles.css` (`.rp-tabs`)

```css
.right-panel .rp-tabs {
  display: flex;
  flex-wrap: wrap; /* mới: 6 tab hiện đủ nhãn trên 2 hàng */
  gap: 4px;
  padding: 6px;
  border-bottom: 1px solid var(--border);
}
.right-panel .rp-tabs button {
  flex: none; /* mới: nút giữ đúng chiều rộng nội dung, không bị co */
  white-space: nowrap; /* mới: nhãn không gãy dòng trong nút */
}
```

Nút ▶ "Thu gọn panel" nằm cuối hàng 2, luôn nhìn thấy được. Không dùng
`overflow-x: auto` (cuộn ngang giấu tab) — wrap cho thấy tất cả tab ngay,
phù hợp panel hẹp cố định 300px.

### 2.2 Hàng preset — `apps/desktop/src/chrome.css` (`.gp-preset-name`)

```css
.gp-preset-name {
  flex: 1 1 100%; /* mới: tên chiếm hết chiều rộng hàng 1 */
  min-width: 0;
}
```

Bỏ `overflow: hidden` + `text-overflow: ellipsis` + `white-space: nowrap`:
tên không còn bị cắt thành "…"; tên dài tự xuống dòng trong hàng 1, các nút
("Áp dụng", "Xuất (.json)", "×") xuống hàng 2 (hàng `.gp-preset-row` đã có
`flex-wrap: wrap` từ trước, không đổi). Hàng lưu preset (input + 2 nút) không
chứa `.gp-preset-name` nên không bị ảnh hưởng.

### 2.3 Trục giá — không sửa code

Không có thay đổi nào cho trục giá. Cần Founder kiểm tay bằng ảnh toàn cửa sổ

- kích thước cửa sổ để khẳng định trục giá không bị che (xem §5).

## 3. Thay đổi ngoài phạm vi (không làm)

- Không đổi chiều rộng panel 300px, không làm panel kéo giãn được (việc lớn
  hơn, không thuộc B38).
- Không sửa B39 (ngưỡng preset / nút "Sửa" quy tắc) — việc riêng, cùng bản
  v0.2.0 nhưng nhánh riêng.
- Không sửa V11-1b (đang code song song, nhánh riêng).

## 4. Kiểm chứng

Chạy thật trên worktree `/tmp/goldpulse-b38`, nhánh `v020/panel-overflow-b38`,
từ commit 90136e1 (cây 28f04b9 == main e3db981 sau merge PR #15):

- Full suite (chạy 2 lần trên cùng diff, log `~/b38-verify.log` và
  `~/b38-verify3.log`): cả 2 lần đều 139 file, 1127/1134 test pass — 7 test
  fail đều do TIMEOUT trong đúng 4 file flaky đã biết (demo-smoke 1,
  ai-reference 2, tc03 1, ai-backtest 3; thêm lỗi vitest-worker
  "Timeout calling onTaskUpdate"). Chạy riêng 4 file đó: demo-smoke,
  ai-reference, ai-backtest pass ngay; tc03 timeout 1 lần rồi pass 22/22 ở lần
  chạy lại — tất cả đều là timeout do tải (4 subagent chạy song song trên VM
  1,5 CPU), không phải assertion fail, và diff này chỉ có CSS nên không thể
  làm sai logic indicator/backtest. Bảng coverage không in ra trong cả 2 lần
  chạy full (worker RPC timeout trước khi in bảng); diff không chạm file .ts
  nào nên coverage không đổi so với baseline main sau merge PR #15
  (Lines 97,89% | Branches 89,64% | Functions 97,72%).
- Typecheck root + desktop: OK (exit 0 cả hai).
- ESLint toàn repo: OK. Prettier trên 2 file đổi: OK.
- Vite build (chạy đúng cách từ `apps/desktop`): OK, 10,60s.

Ghi chú chạy kiểm chứng (trung thực, kể cả sự cố):

- Lần chạy full suite đầu tiên không thu được dòng tổng kết (lỗi `&&` trong
  lệnh khi grep không khớp) nên typecheck lần đó không được xác minh.
- Lần chạy 2 (log đầy đủ `~/b38-verify.log`) và lần chạy cuối
  (`~/b38-verify3.log`, trên cây đã commit): cả 2 lần đều 1127/1134 — 7 test
  fail đều TIMEOUT trong đúng 4 file flaky đã biết từ hotfix #3 / V11-2
  (demo-smoke 60s; ai-reference, tc03, ai-backtest 5s + lỗi vitest-worker
  "Timeout calling onTaskUpdate"), xảy ra khi 4 subagent chạy song song trên
  VM 1,5 CPU + /tmp đầy. Không liên quan tới thay đổi CSS (không có logic nào
  trong diff). Chạy riêng 4 file: demo-smoke, ai-reference, ai-backtest pass;
  tc03 pass 22/22 ở lần chạy lại. Bảng coverage không in ra (worker timeout);
  diff không chạm file .ts nên coverage giữ baseline (97,89/89,64/97,72).
- Sự cố môi trường: /tmp là tmpfs 512MB. Khi 7 worktree cùng tồn tại, /tmp đầy
  100% — lần ghi ADR đầu tiên lỗi "no space left on device" (file tạo ra
  0 byte). Sau đó VM khởi động lại (hoặc /tmp bị dọn): toàn bộ worktree trong
  /tmp bị xóa, tiến trình kiểm chứng lần 3 bị SIGTERM giữa chừng, thay đổi
  chưa commit bị mất. Đã dựng lại worktree từ nhánh `v020/panel-overflow-b38`
  (nhánh còn nguyên trong repo chính, trỏ đúng commit gốc 90136e1), áp lại
  đúng diff cũ (xác minh bằng `git diff`: 2 file, +6/−4), viết lại ADR, và
  commit ngay trước khi chạy kiểm chứng lại — để lần sau /tmp có bị xóa thì
  commit vẫn còn trong repo chính. Bài học: commit sớm, đừng để thay đổi chưa
  commit qua đêm trên /tmp.

## 5. Giới hạn còn tồn

1. Chưa kiểm render thật bằng mắt — CSS sửa trên lý thuyết bố cục flex;
   Founder kiểm tay trên bản v0.2.0 (04/12): tab hiện đủ nhãn 2 hàng, tên
   preset đọc đủ, nút ▶ thu gọn vẫn bấm được.
2. Trục giá: chưa khẳng định được từ code + ảnh crop. Founder chụp ảnh toàn
   cửa sổ + cho biết kích thước cửa sổ; nếu trục giá vẫn bị che trên ảnh toàn
   cửa sổ thì mở lỗi mới, chẩn đoán lại từ đầu.
3. Panel vẫn cố định 300px: trên màn hình rất hẹp, tên preset dài vẫn chiếm
   2 dòng trong hàng 1 (đọc được, không bị cắt) — chấp nhận được cho v0.2.0.
