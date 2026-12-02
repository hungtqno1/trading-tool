# Biên bản bàn giao — B38: Sửa tràn giao diện panel phải (v0.2.0)

- Ngày: 2026-12-02
- Nhánh: `v020/panel-overflow-b38`, từ main e3db981 (commit gốc 90136e1)
- Quyết định: D-31 (Founder, 2026-12-02) — B38 vào bản v0.2.0 ngày 04/12
- ADR: `docs/adr/0042-panel-overflow-b38.md`

## 1. Phạm vi

Sửa 2 biểu hiện tràn panel phải (300px) mà Founder báo trên bản release v0.1.0:

1. Thanh tab: 6 tab + nút ▶ chia 288px → nhãn gãy 2 dòng, khó đọc.
2. Hàng preset: tên bị cắt thành "Xu hướng + Độ…", "test (3 quy…".

Không sửa trục giá (không có cơ chế nào trong code che trục; nhiều khả năng ảnh
Founder là ảnh crop — cần Founder kiểm tay bằng ảnh toàn cửa sổ + kích thước
cửa sổ để khẳng định, xem ADR-0042 §5).

## 2. Thay đổi

Chỉ CSS, không đổi logic — 2 file, +6/−4 dòng:

| File                          | Thay đổi                                                                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/desktop/src/styles.css` | `.rp-tabs` thêm `flex-wrap: wrap`; mới `.rp-tabs button { flex: none; white-space: nowrap; }` — 6 tab hiện đủ nhãn trên 2 hàng, nút ▶ thu gọn nằm cuối hàng 2 |
| `apps/desktop/src/chrome.css` | `.gp-preset-name`: `flex: 1 1 100%`, bỏ ellipsis/nowrap — tên chiếm hết hàng 1, nút xuống hàng 2                                                              |

Không thêm test mới (thay đổi CSS thuần, không có logic mới). Không sửa khu vực
không liên quan.

## 3. Kiểm chứng

Chạy thật trên worktree `/tmp/goldpulse-b38` (xem ADR-0042 §4 đầy đủ, kể cả sự
cố /tmp đầy + VM khởi động lại làm mất thay đổi chưa commit lần đầu):

- Typecheck root + desktop: OK (exit 0 cả hai).
- ESLint toàn repo: OK. Prettier trên 2 file đổi: OK.
- Vite build (từ `apps/desktop`): OK, 21,23s (lần chạy cuối; lần đầu 10,60s).
- Full suite: 2 lần chạy full trên cùng diff đều 1127/1134 — 7 test fail đều
  TIMEOUT trong đúng 4 file flaky đã biết (demo-smoke, ai-reference, tc03,
  ai-backtest); chạy riêng 4 file đó đều pass (tc03 pass 22/22 ở lần chạy lại).
  Bảng coverage không in ra (worker RPC timeout); diff không chạm file .ts nên
  coverage giữ baseline main (97,89/89,64/97,72).

## 4. Giới hạn còn tồn (cần Founder / R7)

1. Chưa kiểm render thật bằng mắt — Founder kiểm tay trên bản v0.2.0 (04/12):
   tab hiện đủ nhãn 2 hàng, tên preset đọc đủ, nút ▶ thu gọn vẫn bấm được.
2. Trục giá: chờ ảnh toàn cửa sổ + kích thước cửa sổ của Founder; nếu vẫn bị
   che thì mở lỗi mới.
3. Panel vẫn cố định 300px; tên preset rất dài chiếm 2 dòng trong hàng 1
   (đọc được, không bị cắt).
