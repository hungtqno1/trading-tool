# ADR-0001: Giao bản web artifact trước, build .msi trên GitHub Actions sau

- **Ngày:** 2026-11-29
- **Trạng thái:** Đã chấp nhận (Giai đoạn 0)
- **Bối cảnh:** Tài liệu thiết kế mục 11 yêu cầu Giai đoạn 0 xong khi "CI xanh;
  tải về được file .msi mở ra cửa sổ trống". Muse chạy trên máy ảo đám mây
  (Linux), không xuất được bộ cài Windows .msi ký số trực tiếp.
- **Quyết định:** Giai đoạn 0 giao:
  1. Monorepo đầy đủ (Tauri 2 + React, cấu trúc đúng mục 10).
  2. Bản web artifact của `apps/desktop` (cùng mã React/TypeScript, chạy
     được trên trình duyệt) để kiểm tra giao diện Giai đoạn 0.
  3. Cấu hình Tauri (`src-tauri/`, `tauri.conf.json`, `Cargo.toml`) và
     CI `.github/workflows/windows.yml` chuẩn bị sẵn để build `.msi`
     trên runner `windows-latest` ngay khi có repo GitHub.
- **Hệ quả:**
  - Chưa có file `.msi` thật ở Giai đoạn 0; chưa xác minh được việc cài/chạy
    trên Windows 10/11 thật (TC-15) — việc này thuộc về người dùng / Giai đoạn 6.
  - Cần tạo repo GitHub (chưa có — không bịa URL repo) rồi push code để CI chạy.
  - Code signing là bước placeholder trong CI (cần chứng thư + secrets, chưa có).
- **Phương án khác đã cân nhắc:** Dùng Electron để có bộ cài ngay — bị loại vì
  tài liệu mục 5 chỉ coi Electron là phương án dự phòng nếu gặp khó với Rust,
  và bộ cài ~90 MB vi phạm NFR-09 (≤ 30 MB).
