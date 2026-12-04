# ADR-0051 — Lát tray: single-instance + set icon tray rõ ràng (R6 quyết lát riêng)

- **Ngày:** 2026-12-04
- **Người viết:** R4
- **Trạng thái:** Chấp nhận (R6 đã quyết lát riêng 04/12 ~14:56, code sau hotfix WS; chờ R7 QC + R6 quyết merge)
- **Liên quan:** Báo cáo điều tra `R4_Dieu-tra-tray-icon-canh-bao_2026-12-04.md` §5; PR #26 (hotfix WS) đang QC song song, không trùng file
- **Nền:** `origin/main` **f27fcfa** (PR #25 đã merge). Baseline đo lại trên worktree trước khi code: **1357/1357, 159 file**.

## Bối cảnh

Founder báo mỗi lần cảnh báo lại thêm 1 ô icon ở thanh hidden bar; ảnh cho thấy tooltip "GoldPulse Desktop" trên một ô trắng trống.

Điều tra của R4 đã chứng minh cơ chế tăng số icon là **nhiều tiến trình** (không có single-instance; đóng cửa sổ chỉ ẩn xuống tray nên mở lại app tạo tiến trình thứ 2 với tray icon riêng). Lát này sửa đúng cơ chế đó + sửa ô trắng trống.

## Sửa 1 — Ô trắng trống: nguyên nhân gốc đã sửa lại so với báo cáo

Báo cáo §3 viết asset tray là "vài nét vàng mảnh trên nền trong suốt". **Sai** — kiểm lại bằng phân tích pixel: `icons/32x32.png` có 1024/1024 pixel đục, màu chủ đạo là xanh navy đậm `(11, 18, 32)`; `icons/icon.png` 82,4% là màu này với glyph vàng `(242, 183, 5)`; mọi size trong `icon.ico` (16/24/32/48/64/256) đều 100% đục. Asset gốc **đã đục**, không phải thủ phạm.

Nguyên nhân thật (đọc code `tray-icon` 0.27.0, crate mà Tauri 2.13 dùng): `TrayIconBuilder` trong `main.rs` **không gọi `.icon()`** → `attrs.icon = None` → `register_tray_icon` trên Windows chỉ set cờ `NIF_ICON` khi có `hicon`, còn không thì đăng ký `Shell_NotifyIconW(NIM_ADD)` với `hIcon` NULL → Windows hiện slot khay **không có ảnh** — đúng ô trắng trống trong ảnh Founder gửi (tooltip vẫn hoạt động vì `NIF_TIP` độc lập với icon).

Vì vậy lát này **không sửa `icon.png`/`icon.ico`** (sửa chúng sẽ đổi branding của app ở mọi nơi — cửa sổ, taskbar, installer — mà không sửa được lỗi). Thay vào đó:

- `.setup()` **bắt buộc gọi `.icon(...)`** trên builder.
- Icon dùng cho tray là file mới `icons/tray-icon.png` (256×256): **đảo màu từ icon app** — nền vàng đặc `(242, 183, 5)` + glyph xanh navy (đổi màu theo khoảng cách tới 2 màu chủ đạo, giữ nguyên hình học nến/border) — đọc được cả trên popup nền trắng lẫn taskbar nền tối. Đã kiểm bằng mắt ở 256px và xem trước ở 32px/16px (ô vàng rõ, nến vẫn nhận ra ở 32px).
- Nạp bằng `Image::from_bytes(include_bytes!("../icons/tray-icon.png"))`; nạp lỗi thì fallback `app.default_window_icon()` (vẫn hơn không có icon).
- Thêm feature `"image-png"` cho `tauri` trong `Cargo.toml`: `Image::from_bytes` với PNG bị cfg-gate sau feature này (không phải default feature, `tray-icon` cũng không kéo theo).

## Sửa 2 — Single-instance guard

- Thêm `tauri-plugin-single-instance = "2"` (plugin chính thức Tauri 2, theo `v2.tauri.app/plugin/single-instance/`).
- Đăng ký **đầu tiên** trong builder chain ở `main()`, trước mọi plugin khác (theo tài liệu chính thức). Callback khi có lần mở thứ 2: `get_webview_window("main")` → `unminimize()` + `show()` + `set_focus()` (thêm `unminimize()` so với ví dụ tài liệu vì cửa sổ có thể đang minimize; dùng `if let Some` thay vì `expect` để không panic khi không có cửa sổ "main"). Lần mở thứ 2 không tạo tiến trình/tray icon mới — số icon không bao giờ tăng do mở lại.
- **Không cần thêm quyền** vào `capabilities/default.json`: plugin không có JS API (mục Permissions của tài liệu chính thức). Cần Rust >= 1.94 (theo tài liệu).

## Không đổi

- Menu tray (Hiển thị/Ẩn, "Cảnh báo đang chạy: N", Thoát), lệnh `set_tray_alert_count`, hành vi đóng-cửa-sổ-ẩn-xuống-tray, các kênh cảnh báo (popup/sound/toast/telegram), icon app gốc (`icon.png`/`icon.ico`/`.icns`).
- Không bump version trong lát này.

## Kiểm chứng

- Full suite trên worktree: **159 file, 1357/1357 passed** (khớp đúng nền f27fcfa, 0 hồi quy — đúng kỳ vọng vì lát này không chạm file TS nào). Typecheck/ESLint/Prettier/vite build không chạy riêng: không có file TS nào đổi nên các check đó không bị ảnh hưởng; cổng thật cho phần Rust là CI Windows (xem dưới).
- **Rust KHÔNG biên dịch được trên VM này (không có cargo — xem ADR-0016): `cargo check` chưa chạy; CI Windows là cổng bắt buộc.** Code Rust viết theo API đã xác minh từ source vendored (`tauri` 2.13.0 + `tray-icon` 0.27.0 trong `~/.cargo/registry`) và tài liệu chính thức v2.tauri.app (đọc 04/12).
- **Kiểm tay của Founder (quyết định đạt hay không — CI không đo được):** mở app 2 lần → vẫn 1 tray icon, lần mở thứ 2 focus cửa sổ đang chạy; icon vàng hiện rõ trong popup hidden bar (nền trắng) và trên taskbar (nền tối).

## Điểm mở

- Nếu sau lát này số icon vẫn tăng: đếm tiến trình "GoldPulse Desktop" trong Task Manager; nếu chỉ 1 tiến trình mà vẫn tăng thì bước tiếp theo là kiểm tra lớp `winrt-notification` trên bản build Windows (theo báo cáo §5.4).
- O-HF-1 (AllTick/Binance cùng mẫu reset-on-open) không thuộc lát này.
