# ADR-0005: Provider đa nguồn dữ liệu — AllTick, OANDA, CoinGecko, goldapi.dev, Frankfurter; MT5 giữ skeleton

- **Ngày:** 2026-11-29
- **Trạng thái:** Đã chấp nhận (phần mở rộng đa nguồn, sau GD2)
- **Bối cảnh:** Sau GD2 (15 chỉ báo chuẩn), người dùng yêu cầu chỉ báo phải lấy dữ liệu từ nhiều nguồn uy tín; hệ thống chủ động thu thập từ nhiều nguồn để tổng hợp, phân tích, dự báo và làm giàu dữ liệu. ADR-0002 đã chốt Binance (coin) + Twelve Data (vàng) làm mặc định. ADR này chốt thêm 5 provider và quyết định về cầu nối MT5. Thứ tự ưu tiên: nguồn mặc định (ADR-0002) vẫn là nguồn chính; các provider dưới đây là nguồn thay thế / đối chiếu / tham chiếu, không thay mặc định.
- **Ngày kiểm chứng:** 29/11/2026 (chi tiết trong `docs/providers-verification.md`, phụ lục A).

## Quyết định

### 1. AllTick — nguồn thay thế cho vàng/forex/coin (adapter đầy đủ)

- REST v1 mới: base `https://quote.alltick.co/quote-b-api`, header `X-API-Key`;
  latest quote `POST /v1/quote` (JSON body `{ trace, data: { symbol_list: [{ code }] } }`);
  K-line `GET /v1/kline/{queryData}` (queryData = JSON URL-encoded,
  `kline_type` 1=1m … 8=daily, 9=weekly, 10=monthly; tối đa 500 nến/request;
  `kline_timestamp_end=0` = từ nến mới nhất).
- WS tick: `wss://quote.alltick.co/quote-b-ws-api?token={token}`; subscribe
  `{ cmd_id: 22004, seq_id, trace, symbol_list: [{ code }] }` — gửi lại sẽ
  GHI ĐÈ subscription trước nên adapter luôn gửi toàn bộ danh sách; push tick
  cmd_id 22998; heartbeat cmd_id 22000 mỗi 10s (quá 30s không heartbeat thì bị ngắt);
  WS không push K-line.
- Gói Free: 10 demo products, 10 calls/phút, tối đa 1.000 request/ngày, 1 WS;
  có latest price + close + K-line lịch sử 1 NĂM (7 ngày là thời hạn hiệu lực
  gói Free sau kích hoạt, không phải độ sâu lịch sử); KHÔNG có real-time tick,
  order book, latest K-line (từ Basic trở lên). Giá gói tra phí CHƯA XÁC MINH
  chính thức — không hard-code giá vào app.
- ToS: cấm redistribute dữ liệu.
- **CHƯA XÁC MINH:** mã vàng trên bảng mã chính thức (`GOLD` hay `XAUUSD` —
  bảng mã dùng pattern `XAU*`). Adapter dùng bản đồ mã cấu hình được
  (`symbolCodes`), mặc định thử `XAUUSD`; test mock cả hai mã. Cần xác minh
  bằng key thật trước khi dùng production.
- **CHƯA XÁC MINH:** đơn vị của `kline_timestamp_end` — adapter giả định ms
  theo `tick_time`; cần xác minh bằng key thật.
- **Sai lệch so với brief ban đầu:** brief ghi latest quote là `POST /v1/quote`
  (đúng) — tài liệu công bố REST API của AllTick (24/09/2026) liệt kê tắt
  `GET /v1/quote/{queryData}` trong bảng tổng quan nhưng trang mô tả địa chỉ
  API xác nhận `/v1/quote` dùng POST với JSON body, không có `{queryData}`
  trên URL; adapter theo bản POST. K-line vẫn là `GET /v1/kline/{queryData}`.

### 2. OANDA v20 — nguồn vàng/forex (adapter đầy đủ)

- REST practice `https://api-fxpractice.oanda.com`, live
  `https://api-fxtrade.oanda.com`; stream practice
  `https://stream-fxpractice.oanda.com`. Adapter mặc định practice.
- Auth: header `Authorization: Bearer <token>`; gần như mọi endpoint cần
  accountID dạng `XXX-XXX-XXXXXXX-XXX`, truyền qua config, không hard-code.
- Candles: `GET /v3/instruments/{instrument}/candles` (không cần accountID),
  granularity M1, price=B (vàng dựng nến bằng bid theo thiết kế), count tối đa
  5.000/request, from/to RFC3339; chỉ nến `complete=true` dùng cho tín hiệu
  (`closed = complete`).
- Pricing snapshot: `GET /v3/accounts/{accountID}/pricing`.
- Pricing stream: `GET /v3/accounts/{accountID}/pricing/stream` — HTTP chunked,
  JSON từng dòng, KHÔNG phải WebSocket (adapter đọc bằng fetch +
  ReadableStream reader); tối đa 4 giá/giây/mã, heartbeat 5s.
- Tài khoản practice miễn phí, không cần nạp tiền. REST 120 req/giây/IP.
- Chỉ dùng endpoint market data, không gọi order endpoints.
- **CHƯA XÁC MINH:** chuỗi instrument vàng `XAU_USD` chưa xác minh trong docs
  API (suy ra từ quy ước `BASE_QUOTE`); crypto qua v20 chưa chắc chắn —
  OANDA chỉ làm nguồn vàng/forex, KHÔNG coi là nguồn crypto chính.
- Adapter dùng `instruments` cấu hình được; `serverTime()` dùng candles
  count=1 nên không cần accountID; `subscribe()` bắt buộc có accountID.

### 3. CoinGecko — nguồn tham chiếu crypto (adapter đầy đủ, polling)

- Base `https://api.coingecko.com/api/v3`;
  `GET /simple/price?ids=bitcoin,ethereum&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true`;
  lịch sử `GET /coins/{id}/market_chart/range?vs_currency=usd&from=<unix>&to=<unix>`.
- Key Demo miễn phí qua header `x-cg-demo-api-key` (lấy qua ApiKeyStore, key là
  optional — không có key vẫn chạy keyless).
- Giới hạn Demo: 10.000 calls/tháng, 100 calls/phút, độ tươi dữ liệu 60s,
  lịch sử tối đa 1 năm. Demo KHÔNG có quyền thương mại; mọi chỗ hiển thị công
  khai phải ghi attribution **"Data provided by CoinGecko"**.
- `subscribe()` = polling `/simple/price` theo chu kỳ cấu hình được (mặc định
  60s); `history()` bucket các điểm giá từ market_chart thành nến M1
  (volume từ `total_volumes` nếu có, không thì 0).
- Vai trò: chỉ đối chiếu / dự phòng cho Binance, KHÔNG thay Binance làm nguồn
  crypto chính.

### 4. goldapi.dev — nguồn tham chiếu vàng (adapter đầy đủ, polling)

- Base `https://goldapi.dev/api/v1`; `GET /api/v1/price/XAU/USD`
  (trả thêm giá/gram, updatedAt); bắt buộc key qua header `X-API-Key`
  (key miễn phí, lấy qua ApiKeyStore).
- Free: 100 requests/giờ, giá spot live, 5 kim loại. Với 1 symbol poll 60s =
  60 request/giờ (vừa đủ); 2 symbol poll 60s = 120 request/giờ (VƯỢT free) —
  khi dùng 2 symbol phải tăng `pollIntervalMs` lên ≥ 120s.
- KHÔNG có daily history/OHLC trên free: `history()` throw lỗi rõ ràng,
  không bịa nến.
- Free cho phép dùng thương mại với điều kiện hiển thị link tới goldapi.dev
  gần chỗ hiển thị giá.
- `subscribe()` = polling theo chu kỳ cấu hình được (mặc định 60s).
- Vai trò: chỉ đối chiếu / dự phòng cho Twelve Data, KHÔNG thay Twelve Data
  làm nguồn vàng chính.

### 5. Frankfurter v2 — nguồn tham chiếu tỷ giá NGÀY cho FX (adapter đầy đủ, polling)

- Base `https://api.frankfurter.dev/v2` (v1 `api.frankfurter.app` đã deprecated);
  `GET /v2/rates?base=usd&quotes=eur,gbp`, `GET /v2/rate/{base}/{quote}`,
  lịch sử `GET /v2/rates?from=YYYY-MM-DD&to=YYYY-MM-DD&base=...&quotes=...`.
- Không cần key/tài khoản; không quota tháng/ngày; dùng thương mại miễn phí.
- XAU có trong v2 nhưng là reference rate NGÀY, không phải giá live
  ("isn't built for live trading") — chỉ làm nguồn tham chiếu ngày, KHÔNG
  dùng làm nguồn tick realtime hay giá vàng live.
- `history()` trả nến NGÀY (1 nến/ngày, o=h=l=c=tỷ giá ngày đó, v=0), không
  phải nến M1 — giao diện `history()` chỉ có tf `"1m"` nên ghi rõ giới hạn này.
- `subscribe()` = polling ngày theo chu kỳ cấu hình được (mặc định 1 ngày).

### 6. Cầu nối MT5 local — GIỮ SKELETON, không implement trong phần này

- Đánh giá: cầu nối local process đọc giá từ terminal MT5 không khả thi gọn
  trong phần này — cần terminal MT5 đang chạy + cơ chế IPC (file/pipe/socket)
  giữa terminal và app, cộng thêm EA/script phía MT5 để xuất giá; đó là một
  tích hợp riêng, ngoài phạm vi v1.0 (tài liệu thiết kế để MT5 cho v2).
  Không có cách gọn nào chỉ bằng đọc file/pipe mà terminal MT5 tự xuất
  (terminal không xuất giá ra file/pipe nếu không có EA/script).
- Quyết định: giữ `Mt5BridgeProvider` là skeleton như Giai đoạn 0, ghi rõ lý
  do ở đây; không implement tối thiểu giả vờ hoạt động. Xem lại ở v2 cùng
  với tính năng vào lệnh.

## Quy tắc chung cho các adapter mới

- TypeScript strict, không `any`; key chỉ qua `ApiKeyStore`, không hard-code,
  không ghi key vào log, không log URL chứa key.
- `status$` chỉ emit `"connected"` khi stream thật mở (WS onopen / stream
  HTTP mở / vòng polling đầu tiên trả về giá thật); `connect()` chỉ kiểm tra
  key, không emit `"connected"`.
- Reconnect theo `nextBackoffDelayMs` (NFR-05) cho WS/stream; provider polling
  báo `"reconnecting"` khi poll lỗi và thử lại ở vòng poll tiếp theo.
- Không đặt lệnh giao dịch; chỉ endpoint market data.
- Mọi adapter mới/cập nhật đều có unit test bằng mock fetch/WS, không gọi
  mạng thật trong test. Chưa có key/tài khoản thật nên chưa kiểm chứng
  end-to-end với server thật cho AllTick/OANDA (ghi rõ các điểm CHƯA XÁC MINH
  ở trên); CoinGecko, goldapi.dev, Frankfurter cũng chưa gọi thật trong test.

## Hệ quả

- Nguồn mặc định không đổi (ADR-0002): Binance cho coin, Twelve Data cho vàng.
- AllTick là phương án thay thế đầy đủ nhất (vàng + forex + coin, WS tick
  thật từ gói Basic); OANDA là phương án thay thế cho vàng/forex khi người
  dùng đã có tài khoản.
- CoinGecko / goldapi.dev / Frankfurter là nguồn tham chiếu: phục vụ đối
  chiếu giá, làm giàu dữ liệu và dự phòng, không dùng làm nguồn tín hiệu
  chính (độ tươi 60s/ngày, giới hạn free).
- Multi-source aggregation (nguồn chính + nguồn đối chiếu, fallback khi nguồn
  chính down, không trung bình naive giá vàng) là trách nhiệm của tầng
  tổng hợp, không của từng adapter — xem ADR-0006.
