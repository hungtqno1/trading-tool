# ADR-0003: Quyết định triển khai Giai đoạn 1 — Hub, provider, replay

- **Ngày:** 2026-11-29
- **Trạng thái:** Đã chấp nhận (Giai đoạn 1)
- **Bối cảnh:** Tài liệu thiết kế mục 5, 6, 10, 11 (GD1), 12 (TC-01/TC-10/TC-11).

## 1. MarketDataHub đồng bộ ServerClock lúc start

- `Hub.start()` gọi `clock.sync(() => provider.serverTime())` sau `connect()`
  (NFR-07, lệch ≤ 1 giây). Lỗi sync không làm fail start — clock giữ offset
  hiện tại (mặc định 0 = giờ máy). Chỉ đồng bộ 1 lần lúc start, không đồng bộ
  định kỳ (Twelve Data `serverTime()` qua `/quote` tốn 1 credit/call; gói
  free chỉ có 800 credit/ngày).

## 2. TwelveData `subscribe()` yêu cầu `connect()` trước

- `ApiKeyStore.getKey()` là async, còn `subscribe()` trong interface là hàm
  đồng bộ nên không thể lấy key trong `subscribe()`. Thiết kế: `connect()`
  kiểm tra key và lưu vào bộ nhớ; `subscribe()` không có key cache thì throw
  lỗi thiếu key ngay. Khớp tiền lệ `ReplayProvider` (subscribe throw nếu chưa
  connect). `connect()` của Twelve Data chỉ kiểm tra key, không gọi mạng
  (khỏi tốn 1 credit cho mỗi lần connect).

## 3. `connect()` không emit "connected" — chỉ WS `onopen` mới emit

- Trước đây `connect()` của Binance (sau REST `/time`) và Twelve Data (sau
  khi kiểm tra key) đều emit "connected", trong khi stream thật chưa mở — đèn
  nguồn báo xanh sớm. Nay trạng thái "connected" chỉ emit khi WebSocket
  `onopen`, đúng nghĩa "đang có stream". `connect()` thất bại vẫn emit "down".

## 4. Hub có cờ `preloadHistory` (mặc định true)

- Mặc định `start()` tải lịch sử M1 (FR-02, tối thiểu 5.000 nến) rồi mới
  subscribe. Đặt `preloadHistory: false` khi chạy replay: để tick tự dựng
  toàn bộ nến, tránh việc lịch sử tải trước chứa các phút mà tick replay
  sẽ phát lại (tick cho phút đã có trong lịch sử bị bỏ qua vì "trễ").
  Cờ này cũng sẽ dùng cho test cảnh báo ở Giai đoạn 4.

## 5. ReplayProvider có chế độ `ohlcTicks`

- Mặc định mỗi nến chỉ phát 1 tick mang giá đóng — Hub dựng lại nến M1 sẽ
  có open = giá đóng (sai OHLC). Bật `ohlcTicks: true` để phát 4 tick/nến
  theo thứ tự open, high, low, close (volume chỉ ở tick close) thì Hub
  dựng lại đúng OHLC gốc. Chế độ mặc định giữ 1 tick/nến để các test tốc
  độ cũ không đổi.

## 6. Nến gộp kế thừa cờ missing / gapFilled từ nến M1

- Tài liệu không quy định cờ cho nến gộp. Quy tắc GĐ1: nến N phút chứa bất
  kỳ phút M1 nào còn `missing=true` (chưa vá) thì mang `missing=true`;
  nếu các phút thiếu đã vá xong thì mang `gapFilled=true`. Nến M1 trả
  trực tiếp bản sao (không qua `CandleAggregator.aggregate`) để giữ cờ
  và trạng thái `closed` của nến đang chạy.

## 7. Quy tắc đóng cửa cuối tuần vàng (đơn giản hoá)

- Vàng (XAUUSD/XAGUSD) đóng cửa thứ Sáu 22:00 UTC đến Chủ nhật 22:00 UTC.
  Giờ mở/đóng chính xác theo broker và DST sẽ tinh chỉnh sau khi có dữ
  liệu thật; tài liệu thiết kế không quy định giờ chính xác.

## 8. Giới hạn backfill của Twelve Data

- `history()` yêu cầu `outputsize = min(5000, số phút + 1)`; với cửa sổ
  5.000 phút thì API chỉ trả tối đa 5.000 nến mới nhất nên phút cũ nhất
  của cửa sổ bị rơi. Hub vẫn nhận đủ 5.000 nến (đạt tối thiểu FR-02),
  cửa sổ thực tế phủ 4.999 phút + hiện tại. Chấp nhận ở GĐ1.
