# ADR-0009 — GĐ3: hoãn SQLite bền tới GĐ6, giữ InMemoryCandleStore

Ngày: 2026-11-29 · Trạng thái: Chấp nhận (bản nháp cho điều phối viên
duyệt) · Phạm vi: Giai đoạn 3 (FR-04–10) · Liên quan: đặc tả GD3 mục 9,
doc §10 (lưu trữ), ADR-0006 (đa nguồn — tổng hợp/lưu trữ)

## Bối cảnh

GĐ3 cần biểu đồ tải tối đa 5.000 nến M1 (preloadHistory của Hub, FR-02).
Câu hỏi: có cần nối SQLite bền ngay trong GĐ3 không, hay giữ
InMemoryCandleStore trong bộ nhớ và nối SQLite ở GĐ6 như kế hoạch gốc?

## Quyết định

**Giữ `InMemoryCandleStore`; nối SQLite bền ở GĐ6. Không nối SQLite
trong GĐ3** — trừ khi có bằng chứng biểu đồ thực sự cần (ví dụ: bộ nhớ
tăng vọt, tải lại lịch sử chậm trên máy thật), khi đó mới xem xét lại.

## Lý do

- **Bộ nhớ không đáng kể:** 5.000 nến M1 × ~100 byte/nến ≈ 0,5 MB.
  Ngay cả khi giữ thêm nến gộp đa khung và 4 cell, tổng vẫn ở mức vài
  MB — không đáng kể so với bộ nhớ của một app desktop Tauri.
- **Dữ liệu GĐ3 đã có nguồn nạp lại:** demo phát lại từ fixture trong
  bộ nhớ; live nạp lại qua `history()` của provider khi khởi động
  (Hub `preloadHistory`). Mất dữ liệu khi tắt app chỉ có nghĩa là nạp
  lại lúc mở app — không mất dữ liệu do người dùng tạo (vẽ, template
  đã lưu riêng ở localStorage).
- **Tránh rủi ro tích hợp sớm:** nối SQLite trong GĐ3 kéo theo driver
  Tauri/Rust, migration schema, đồng bộ ghi — trong khi GĐ3 đã có 4
  nhóm làm song song trên chart, vẽ, chrome. GĐ6 (kiểm thử + đóng gói)
  là thời điểm phù hợp để nối kho bền cùng ingestion scheduler
  (ADR-0006: dữ liệu ingestion hiện mất khi restart — đã ghi nhận là
  giới hạn chờ SQLite).

## Hệ quả

- GĐ3–GĐ5: mọi nến chỉ sống trong bộ nhớ; tắt app là mất (nạp lại khi
  mở). Tài liệu hướng dẫn phải ghi rõ điều này, không hứa hẹn lưu trữ
  bền.
- GĐ6: nối SQLite bền (khoảng 180 ngày M1 theo §10), migration từ
  InMemoryCandleStore sang SQLite, kiểm thử khôi phục sau restart.
- Nếu trong GĐ3–GĐ5 đo được bằng chứng bộ nhớ/tải lịch sử vượt ngưỡng
  (ví dụ: > 50 MB cho nến, hoặc preloadHistory > 2 s trên máy thật),
  mở lại quyết định này với số liệu đo, không nối SQLite theo cảm tính.
