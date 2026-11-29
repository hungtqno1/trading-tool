# ADR-0002: Provider mặc định — Binance cho coin, Twelve Data cho vàng

- **Ngày:** 2026-11-29
- **Trạng thái:** Đã chấp nhận (Giai đoạn 0)
- **Bối cảnh:** Tài liệu thiết kế mục 6.
- **Quyết định:**
  - Coin (BTCUSDT, ETHUSDT, ...): **Binance Spot WebSocket** — miễn phí,
    không cần key cho dữ liệu công khai; WSS `@trade` / `@kline_1m`,
    REST `/api/v3/klines` cho lịch sử.
  - Vàng (XAUUSD, XAGUSD): **Twelve Data** — adapter mặc định, REST +
    WebSocket, trả phí theo gói. WebSocket đẩy giá với độ trễ công bố tới
    khoảng 170 ms.
  - Phương án thay thế: AllTick (có gói miễn phí thử nghiệm, có dữ liệu tick),
    OANDA v20 (nếu người dùng có tài khoản), cầu nối MT5 cục bộ (giá trùng
    broker; nền cho vào lệnh v2.0 — ngoài phạm vi v1.0).
- **Quy tắc dữ liệu (mục 6):**
  - Nến M1 là dữ liệu gốc duy nhất; mọi khung khác gộp từ M1, mốc mở nến
    tính theo UTC từ 00:00.
  - Giá dựng nến vàng = bid (giống MT5), có tùy chọn mid; coin dùng giá khớp lệnh.
  - Mất kết nối: đánh dấu nến "thiếu dữ liệu", gọi `history()` để vá khi nối
    lại, không phát cảnh báo khi nến thiếu dữ liệu hoặc nguồn ở trạng thái down.
  - Vàng nghỉ cuối tuần: hiện nhãn "Thị trường đóng cửa", tạm dừng cảnh báo.
- **Bảo mật (NFR-08):** API key lưu bằng Windows Credential Manager (DPAPI),
  không hard-code, không ghi key vào log, chỉ kết nối HTTPS/WSS.
  Giai đoạn 0 chưa xử lý key thật — các adapter chỉ là skeleton.
