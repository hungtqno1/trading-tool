# Kiểm chứng nhà cung cấp dữ liệu — GoldPulse Desktop v1.0

- **Ngày kiểm chứng:** 29/11/2026
- **Phạm vi:** kiểm chứng mục 6 tài liệu thiết kế (nguồn dữ liệu realtime) theo quy tắc 5, mục 11: "Kiểm tra endpoint và giới hạn của nhà cung cấp dữ liệu trên tài liệu chính thức của họ."
- **Phương pháp:** đọc trực tiếp trang docs chính thức của từng nhà cung cấp (Binance Developers, Twelve Data Docs, AllTick). Số liệu nào chỉ có ở nguồn thứ cấp (blog, trang so sánh) thì ghi rõ nguồn và đánh dấu chưa xác minh trực tiếp trên trang chính thức. Cái gì không tìm thấy thì ghi **CHƯA XÁC MINH**, không bịa số.
- **Bối cảnh v1.0:** app desktop Windows, chỉ phân tích/cảnh báo, KHÔNG giao dịch. Cần: BTCUSDT/ETHUSDT realtime + lịch sử tối thiểu 5.000 nến M1 (FR-02), XAUUSD/XAGUSD realtime + lịch sử, tick → biểu đồ ≤ 500 ms (NFR-01).

---

## 1. Binance Spot — Coin (BTCUSDT, ETHUSDT, …)

### 1.1. Endpoint đã xác minh (docs chính thức)

| Hạng mục           | Giá trị đã xác minh                                                                                                                                               |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REST base URL      | `https://api.binance.com` (các mirror `api1`–`api4`, `api-gcp`); mirror chỉ-dữ-liệu-thị-trường `https://data-api.binance.vision`                                  |
| WebSocket base URL | `wss://stream.binance.com:9443` hoặc `wss://stream.binance.com:443`; mirror chỉ-market-data `wss://data-stream.binance.vision` (không có user-data stream)        |
| Raw stream         | `wss://stream.binance.com:9443/ws/<streamName>` — ví dụ `wss://stream.binance.com:9443/ws/btcusdt@kline_1m`                                                       |
| Combined stream    | `wss://stream.binance.com:9443/stream?streams=btcusdt@trade/ethusdt@kline_1m` — event bọc dạng `{"stream":"<tên>","data":{...}}`                                  |
| Trade stream       | `<symbol>@trade` (symbol **chữ thường**, ví dụ `btcusdt@trade`), tốc độ **real-time**, mỗi giao dịch thô                                                          |
| Kline stream       | `<symbol>@kline_<interval>` (ví dụ `btcusdt@kline_1m`); interval: `1s, 1m, 3m, 5m, 15m, 30m, 1h, 2h, 4h, 6h, 8h, 12h, 1d, 3d, 1w, 1M`; nến đóng khi `k.x == true` |
| REST klines        | `GET /api/v3/klines?symbol=BTCUSDT&interval=1m&limit=1000&startTime=...&endTime=...` — **weight 2**, `limit` mặc định 500, **tối đa 1.000** nến/call              |
| REST server time   | `GET /api/v3/time` — **weight 1**, trả `{"serverTime": <ms>}`; `GET /api/v3/ping` weight 1                                                                        |
| REST exchangeInfo  | `GET /api/v3/exchangeInfo` — **weight 20**, trả kèm mảng `rateLimits` (nên đọc lúc khởi động thay vì hard-code)                                                   |

### 1.2. Xác thực

- **Public market data (REST + WebSocket streams): KHÔNG cần API key, không cần đăng ký.** Xác minh: docs ghi các endpoint market data có security type `NONE`; chỉ endpoint tài khoản/giao dịch mới cần key ký. Vì v1.0 không đặt lệnh nên Binance adapter không cần key.

### 1.3. Giới hạn (docs chính thức)

| Giới hạn                    | Giá trị                                                                                                                                                              |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REST request weight         | **6.000 weight/phút/IP** (tính theo IP, không theo key); header `X-MBX-USED-WEIGHT-1M` cho biết mức đã dùng                                                          |
| REST raw requests           | 300.000 request/5 phút/IP (theo `exchangeInfo`; nguồn thứ cấp đọc ngày 04/11/2026 — **CHƯA XÁC MINH trực tiếp trên trang docs chính thức trong lần kiểm chứng này**) |
| Vượt limit                  | HTTP **429** + header `Retry-After`; tiếp tục vi phạm → HTTP **418** (ban IP từ 2 phút đến 3 ngày)                                                                   |
| WebSocket: tin nhắn gửi lên | tối đa **5 message/giây/connection** (ping, pong, SUBSCRIBE/UNSUBSCRIBE); vượt → bị ngắt kết nối, lặp lại có thể bị ban IP                                           |
| WebSocket: số stream        | tối đa **1.024 stream/connection**                                                                                                                                   |
| WebSocket: số connection    | tối đa **300 connection/5 phút/IP**                                                                                                                                  |
| WebSocket: thời gian sống   | **tối đa 24 giờ/connection** — server gửi event `serverShutdown` trước 10 phút; app phải tự reconnect                                                                |
| WebSocket: ping/pong        | server ping mỗi 20 giây; phải trả pong (kèm payload của ping) trong 1 phút nếu không bị ngắt                                                                         |

### 1.4. Độ trễ

- Docs ghi `@trade` là "Real-time"; `@kline_1m` cập nhật mỗi **2.000 ms** (riêng `1s` là 1.000 ms). **Binance KHÔNG công bố con số độ trễ ms** cho stream → **CHƯA XÁC MINH** độ trễ tuyệt đối; chỉ biết kline WS có granularity 2 giây.
- Hệ quả cho NFR-01 (tick → biểu đồ ≤ 500 ms): **không được dùng `@kline_1m` làm nguồn tick** — phải dùng `@trade` (hoặc `@bookTicker`) cho giá realtime, `@kline_1m` chỉ để cập nhật nến. Tài liệu thiết kế không nêu điểm này.

### 1.5. Chi phí

- **Miễn phí** cho toàn bộ market data public (REST + WS). Không có gói trả phí nào cần mua cho v1.0.

### 1.6. Lưu ý khác (đã xác minh)

- **Geo-blocking:** `api.binance.com` trả HTTP 451 với IP Mỹ; mirror `data-api.binance.vision` / `wss://data-stream.binance.vision` truy cập được. Người dùng ở Việt Nam không bị ảnh hưởng trực tiếp, nhưng **CI GitHub Actions (runner Mỹ) phải dùng mirror `.vision`** khi test, nếu không sẽ fail.
- FR-02 (5.000 nến M1): klines tối đa 1.000/call → cần **5 call phân trang** bằng `startTime`/`endTime` cho mỗi symbol; mỗi call weight 2 → tổng 10 weight, không đáng kể so với ngân sách 6.000/phút.
- REST symbol viết **HOA** (`BTCUSDT`); WebSocket stream viết **thường** (`btcusdt@...`).

### 1.7. Kết luận — Binance cho v1.0

✅ **Dùng được, là lựa chọn đúng cho coin.** Miễn phí, không cần key, giới hạn rất rộng so với nhu cầu (vài symbol). Cần lưu ý: (1) reconnect trước 24 giờ; (2) lấy tick từ `@trade`, không lấy từ `@kline_1m`; (3) CI dùng mirror `.vision`; (4) tuân thủ 429/418 bằng backoff, không retry dồn dập.

**Nguồn:**

- https://developers.binance.com/docs/binance-spot-api-docs/web-socket-streams (bản crawl 21/05/2026)
- https://developers.binance.com/docs/binance-spot-api-docs/rest-api/market-data-endpoints (bản crawl 10/06/2026)
- https://github.com/binance/binance-spot-api-docs/blob/master/rest-api.md (mirror GitHub của docs chính thức — dùng để xác minh `/api/v3/time` weight 1)
- https://developers.binance.com/docs/binance-spot-api-docs/websocket-api/general-requests (xác minh limit 6.000 weight/phút)

---

## 2. Twelve Data — Vàng XAUUSD / XAGUSD / Forex (adapter mặc định cho vàng)

### 2.1. Endpoint đã xác minh (docs chính thức)

| Hạng mục                    | Giá trị đã xác minh                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REST base URL               | `https://api.twelvedata.com`                                                                                                                                                                                                                                                                                                                                        |
| Time series (lịch sử OHLCV) | `GET https://api.twelvedata.com/time_series?symbol=XAU/USD&interval=1min&outputsize=5000&apikey=...` — **1 API credit/symbol**; `outputsize` tối đa **5.000**; mặc định 30                                                                                                                                                                                          |
| Quote (giá mới nhất + OHLC) | `GET https://api.twelvedata.com/quote?symbol=XAU/USD&interval=1min&apikey=...` — **1 credit/symbol**                                                                                                                                                                                                                                                                |
| Price (chỉ giá hiện tại)    | `GET https://api.twelvedata.com/price?symbol=XAU/USD&apikey=...` — route `/price` có trong danh sách endpoint chính thức; **mức credit CHƯA XÁC MINH trên trang docs đã đọc** (các nguồn thứ cấp ghi 1 credit/symbol như `/quote`)                                                                                                                                  |
| Interval hỗ trợ             | `1min, 5min, 15min, 30min, 45min, 1h, 2h, 4h, 8h, 1day, 1week, 1month` — **không có `3min`, `9min`, `20min`** (không ảnh hưởng thiết kế vì app gộp nến từ M1)                                                                                                                                                                                                       |
| Symbol vàng                 | `XAU/USD` (trang thị trường chính thức "Gold Spot / US Dollar (XAU/USD)" ghi: truy cập `/time_series` "starting from the Basic plan"); bạc `XAG/USD` cùng dạng                                                                                                                                                                                                      |
| WebSocket base URL          | `wss://ws.twelvedata.com/v1/quotes/price?apikey=...` (hoặc truyền key qua header `X-TD-APIKEY`)                                                                                                                                                                                                                                                                     |
| WebSocket subscribe         | Gửi JSON `{"action":"subscribe","params":{"symbols":"XAU/USD"}}` (nhiều symbol cách nhau bằng dấu phẩy; có thể kèm `exchange`/`mic_code`/`type` dạng mở rộng). Event trả về: `price` (gồm `symbol`, `timestamp`, `price`, và `bid`/`ask` khi có — ví dụ mẫu chính thức dùng đúng `XAU/USD` với `bid`/`ask`), `subscribe-status`, `heartbeat` (nên gửi mỗi ~10 giây) |
| WebSocket credits           | **1 credit/symbol** đã subscribe; không dùng API credit                                                                                                                                                                                                                                                                                                             |

### 2.2. Xác thực

- **Bắt buộc API key** cho mọi request REST và WebSocket (query `apikey=...` hoặc header `Authorization: apikey <key>` / `X-TD-APIKEY` cho WS). Đăng ký miễn phí, không cần thẻ (theo `llms.txt` chính thức).

### 2.3. Giới hạn và gói (docs + trang pricing chính thức, crawl 29/11/2026)

| Gói (cá nhân)    | Giá/tháng (trả theo tháng)                                                         | API credits/phút       | API credits/ngày          | WebSocket                                                                      |
| ---------------- | ---------------------------------------------------------------------------------- | ---------------------- | ------------------------- | ------------------------------------------------------------------------------ |
| **Basic (Free)** | $0                                                                                 | **8**                  | **800** (reset 00:00 UTC) | **8 trial credits — chỉ symbol trial, 1 connection, tối đa 8 symbol cùng lúc** |
| **Grow**         | **$79** (mức "từ $29" theo `llms.txt` chính thức — xem ghi chú mâu thuẫn bên dưới) | 377 (nguồn thứ cấp)    | Không giới hạn ngày       | 8 trial credits (như Basic)                                                    |
| **Pro**          | **$229** ("từ $99" theo `llms.txt`)                                                | 1.597 (nguồn thứ cấp)  | Không giới hạn ngày       | **1.500 WS credits — full access**                                             |
| **Ultra**        | **$999** ("từ $329" theo `llms.txt`)                                               | 10.946 (nguồn thứ cấp) | Không giới hạn ngày       | 10.000 WS credits; SLA 99,95%                                                  |

Ghi chú về giá:

- Trang pricing chính thức đọc ngày 29/11/2026 hiển thị Grow **$79/tháng**, Pro **$229/tháng**, Ultra **$999/tháng** (trả theo tháng); `llms.txt` chính thức ghi "Grow from $29/mo; Pro from $99/mo; Ultra from $329/mo". Hai nguồn chính thức mâu thuẫn nhau — nhiều khả năng giá là **một khoảng trong mỗi tier** tùy mức credit chọn (nguồn thứ cấp tổng hợp: Grow $29–$79, Pro $99–$229, Ultra $329–$999). **Cần xác nhận lại giá chính xác trên trang pricing lúc đăng ký; không hard-code giá vào app.**
- Số credits/phút 377 / 1.597 / 10.946 lấy từ nguồn thứ cấp (apis.io đọc từ trang pricing ngày 28/10/2026; apio.sh; stockmarketstack) — **CHƯA XÁC MINH trực tiếp trên trang pricing chính thức** vì trang này render động, bản crawl không hiện các con số đó.

Giới hạn WebSocket khác (docs chính thức):

- Tối đa **3 connection trong toàn bộ vòng đời ứng dụng** (Pro trở lên; mở connection thứ 4 sẽ đóng connection cũ nhất). Basic/Grow: **1 connection**.
- Server nhận tối đa **100 event từ client**; message subscribe tối đa **1 MB**; số symbol subscribe không giới hạn số lượng (ngoại trừ giới hạn credit/symbol).
- **Full WebSocket access chỉ từ gói Pro (cá nhân) / Venture (doanh nghiệp) trở lên.** Basic và Grow chỉ stream được symbol trong danh sách trial.

### 2.4. Độ trễ — "170 ms" trong tài liệu thiết kế là ĐÚNG

- ✅ Xác minh trên nguồn chính thức: `twelvedata.com/llms.txt` ghi "Real-time WebSocket streaming latency averages **~170 ms**"; trang chủ ghi "170ms average latency"; tài liệu tiêu chuẩn chất lượng (support.twelvedata.com) ghi "institutional-grade low-latency (**170ms**) data streaming via WebSocket".
- Nhưng: con số này là **trung bình của luồng WebSocket nói chung**, và **chỉ áp dụng cho gói có full WebSocket (Pro trở lên)**. Gói Basic/Grow không có full WS nên không được hưởng cam kết này cho symbol tự chọn.

### 2.5. Gói miễn phí có dùng thử realtime XAUUSD được không? — CÓ, nhưng hạn chế nặng

- **REST:** `/time_series` và `/quote` cho `XAU/USD` khả dụng **từ gói Basic** (trang thị trường XAU/USD chính thức xác nhận). Lịch sử 5.000 nến M1 chỉ tốn **1 credit** (1 call `outputsize=5000`) → FR-02 làm được trên gói free.
- **WebSocket realtime:** Basic/Grow chỉ stream được **symbol trong danh sách trial** (xem trang Exchanges). **CHƯA XÁC MINH** `XAU/USD` có nằm trong danh sách trial chính thức hay không: docs WS dùng `XAU/USD` làm ví dụ bid/ask, và một dự án GitHub thử nghiệm báo cáo XAU/USD "thường khả dụng" trên free tier — nhưng đó không phải danh sách trial chính thức. **Phải kiểm tra trang Exchanges / thử bằng key free trước khi chốt.**
- **Ngân sách free không đủ để polling realtime bằng REST:** 800 credit/ngày; polling `/quote` mỗi phút cho 2 symbol = 2.880 credit/ngày > 800. Realtime trên gói free **bắt buộc phải qua WebSocket trial** (nếu XAU/USD nằm trong trial), không được polling REST.
- **Giấy phép:** gói Basic là **phi thương mại, internal non-display, chỉ để đánh giá/phát triển** (theo docs và nguồn thứ cấp thống nhất). Gói cá nhân (Individual) chỉ dành cho cá nhân; công ty/đội nhóm phải dùng gói Business (Venture từ $149/tháng theo nguồn thứ cấp — **CHƯA XÁC MINH** giá này trên trang chính thức). **App desktop phân phối cho người dùng cuối rất có thể không được dùng gói Basic/Individual — cần hỏi Twelve Data (sales/terms) trước khi phát hành, nếu không sẽ vi phạm điều khoản (NFR-12).**

### 2.6. Kết luận — Twelve Data cho v1.0

⚠️ **Dùng được cho phát triển/test trên gói free, nhưng KHÔNG đủ cho bản phát hành production nếu chỉ dùng gói free/Basic.** Muốn realtime XAUUSD ổn định cho người dùng cuối cần tối thiểu **gói Pro ($99–$229/tháng)** để có full WebSocket, cộng với việc xác nhận giấy phép thương mại/phân phối. Cần lưu ý: (1) xác minh XAU/USD có trong trial list trước khi code adapter WS free; (2) không polling REST realtime trên gói free; (3) giá theo khoảng, xác nhận lại lúc mua; (4) WS price event cho vàng có `bid`/`ask` (khớp thiết kế dựng nến bằng bid), nhưng **không có volume** cho forex/vàng — trường `volume` trong `Tick` giữ optional như thiết kế đã làm.

**Nguồn:**

- https://twelvedata.com/docs/market-data (time_series, quote; crawl 29/11/2026)
- https://twelvedata.com/docs/websocket (crawl 29/11/2026)
- https://twelvedata.com/pricing (crawl 29/11/2026 — Grow $79, Pro $229, Ultra $999; Basic 8 credits/800 ngày, 8 trial WS)
- https://twelvedata.com/llms.txt ("latency averages ~170 ms"; "Grow from $29/mo; Pro from $99/mo; Ultra from $329/mo")
- https://support.twelvedata.com/en/articles/5335783-trial (trial: 1 connection, tối đa 8 symbol)
- https://support.twelvedata.com/en/articles/5549842-twelve-data-quality-standards (170 ms)
- Nguồn thứ cấp cho credits/phút và giá Business: https://apis.io/providers/twelvedata/, https://apio.sh/apis/twelvedata-forex, https://stockmarketstack.com/tools/twelvedata

---

## 3. AllTick — Phương án thay thế cho vàng (tick XAUUSD)

### 3.1. Endpoint — CHƯA XÁC MINH đầy đủ

- Trang docs chính thức `https://apis.alltick.co/` (crawl 28/11/2026) xác nhận: AllTick cung cấp **REST + WebSocket** cho forex, cổ phiếu HK/US, **hàng hóa/kim loại quý (GOLD, Silver, USOIL) với tick data**, crypto (**BTCUSDT, ETHUSDT**). Tài liệu thiết kế ghi "có dữ liệu tick" — đúng ở mức sản phẩm có tick.
- **CHƯA XÁC MINH URL endpoint chính xác:** các bài viết thứ cấp nêu nhiều URL WS khác nhau (`wss://quote.alltick.co/quote-b-ws-api?token=...`, `wss://api.alltick.co/realtime?token=...`, `wss://api.alltick.co/stock/websocket`) và không thống nhất; **không được dùng các URL này để code khi chưa đọc trang con của `apis.alltick.co`**. REST base URL cũng **CHƯA XÁC MINH**.
- **Độ trễ ~170 ms cho AllTick: CHƯA XÁC MINH** — con số này xuất hiện trong bài DEV.to (nguồn thứ cấp, 2026) gán cho AllTick, trùng con số 170 ms của Twelve Data nên dễ nhầm lẫn; trang chính thức AllTick đọc được không công bố độ trễ.

### 3.2. Gói miễn phí — đã xác minh trên trang chính thức (crawl 29/11/2026)

Trang pricing chính thức `https://alltick.co/pricing` và bài hướng dẫn chọn gói chính thức (`https://alltick.co/blog/how-to-choose-the-right-alltick-plan`, cập nhật 14/10/2026):

| Gói              | Sản phẩm                                                                                                                                                         | API calls/phút | WebSocket connections | Tính năng                                                                                                                                                                               |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Free ($0)**    | **10 demo products** cố định: USD/JPY, **Gold (Precious Metal)**, USOil, Hang Seng, **Bitcoin/Tether**, Dow Jones, Tesla, Tencent, SSE Composite, SZSE Component | **10**         | 1                     | Latest price, close data, **historical K-line** (tối đa 500 K-line gần nhất cho stocks; lịch sử tới 1 năm). **KHÔNG có real-time tick, KHÔNG có order book, KHÔNG có real-time K-line** |
| **Basic**        | Tự chọn 100 sản phẩm                                                                                                                                             | 60             | 1                     | + Latest K-line, order book, **real-time tick**                                                                                                                                         |
| **Premium**      | Tự chọn 200 sản phẩm                                                                                                                                             | 600            | 3                     | Như Basic; lịch sử tới 3 năm                                                                                                                                                            |
| **Professional** | Tự chọn 3.000 sản phẩm                                                                                                                                           | 1.200          | 10                    | Như Basic; lịch sử tới 5 năm                                                                                                                                                            |

- **Free chỉ có hiệu lực 7 ngày sau khi kích hoạt** (FAQ chính thức trên trang pricing) — không phải gói free vĩnh viễn.
- Bài blog chính thức nói rõ: _"Free should not be treated as a production substitute when your application requires real-time tick subscriptions or order book data."_
- **Giá tiền $/tháng: CHƯA XÁC MINH trên trang chính thức** — bản crawl trang pricing không hiện con số (giá render động, chỉ hiện "USDT/mo"). Nguồn thứ cấp (tradingdatacompare, cập nhật 24/05/2026) báo: Basic **$99/tháng**, Premium **$199/tháng**, Professional **$399/tháng**, All US Stocks $799/tháng. Chỉ dùng để tham khảo, phải kiểm tra lại trên trang pricing lúc đăng ký.

### 3.3. Có tick XAUUSD miễn phí không? — KHÔNG

- Gói Free có demo product "Gold" nhưng chỉ ở mức **latest price / close / historical K-line**; **real-time tick là tính năng trả phí (từ Basic)**. Muốn tick XAUUSD realtime phải mua tối thiểu gói Basic. Tài liệu thiết kế ghi "Có gói miễn phí thử nghiệm … có dữ liệu tick" là **gây hiểu lầm** — cần sửa thành "gói free chỉ thử kết nối/giá mới nhất/K-line lịch sử, tick realtime phải trả phí".

### 3.4. Kết luận — AllTick cho v1.0

⚠️ **Dùng được làm phương án thay thế, nhưng không rẻ hơn Twelve Data và không có free tick.** Ưu điểm: một nhà cung cấp duy nhất phủ cả vàng + coin (BTCUSDT/ETHUSDT đều có), tick thật cho vàng — phù hợp nếu muốn giảm số adapter. Nhược điểm: (1) tick XAUUSD cần gói Basic trở lên (giá $ chưa xác minh chính thức, nguồn thứ cấp nói $99/tháng); (2) gói free chỉ 7 ngày; (3) **endpoint REST/WS chính xác chưa xác minh — bắt buộc đọc `apis.alltick.co` trước khi code adapter**; (4) độ trễ chưa xác minh. Không nên chọn AllTick làm mặc định cho v1.0 khi chưa xác minh endpoint và giá.

**Nguồn:**

- https://alltick.co/pricing (crawl 29/11/2026 — gói Free/Basic/Premium/Professional, free 7 ngày)
- https://alltick.co/blog/how-to-choose-the-right-alltick-plan (cập nhật 14/10/2026 — Free không có real-time tick/order book)
- https://apis.alltick.co/ (crawl 28/11/2026 — phạm vi sản phẩm: GOLD tick, BTCUSDT/ETHUSDT)
- Nguồn thứ cấp cho giá $: https://tradingdatacompare.com/compare/alltick-vs-financial-modeling-prep/ (cập nhật 24/05/2026)

---

## 4. Tổng kết: khuyến nghị cho Giai đoạn 1

| Nhu cầu v1.0                            | Lựa chọn                                                                                                 | Chi phí tối thiểu đã xác minh                             |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Coin BTCUSDT/ETHUSDT realtime + lịch sử | **Binance Spot WS + REST**                                                                               | $0, không cần key                                         |
| Vàng XAUUSD/XAGUSD (phát triển, test)   | Twelve Data gói **Basic free** (REST history + WS trial nếu XAU/USD nằm trong trial list — cần xác minh) | $0                                                        |
| Vàng XAUUSD/XAGUSD (production)         | Twelve Data **Pro** (full WS) — sau khi xác nhận giá và giấy phép thương mại                             | $99–$229/tháng (khoảng giá, cần xác nhận lại)             |
| Vàng (phương án thay thế)               | AllTick **Basic** trở lên mới có tick realtime                                                           | Giá $ CHƯA XÁC MINH chính thức (nguồn thứ cấp: $99/tháng) |

## 5. Điểm tài liệu thiết kế ghi sai / lỗi thời / thiếu sót

1. **§6 AllTick — SAI/GÂY HIỂU LẦM:** "Có gói miễn phí thử nghiệm … có dữ liệu tick". Thực tế theo docs chính thức: gói Free **không có real-time tick** (tick/order book/real-time K-line là tính năng trả phí từ Basic), và gói Free **chỉ có hiệu lực 7 ngày** sau kích hoạt. Cần sửa câu này.
2. **§6 Twelve Data — ĐÚNG về độ trễ nhưng THIẾU bối cảnh quan trọng:** "~170 ms" đã xác minh là đúng (nguồn chính thức), nhưng full WebSocket chỉ có từ gói **Pro**; gói Basic/Grow chỉ stream symbol trial (tối đa 8 symbol, 1 connection). Thiết kế không nêu ngưỡng này — adapter mặc định cho vàng mà chỉ dùng gói free sẽ không stream được XAUUSD trừ khi nó nằm trong trial list (chưa xác minh).
3. **§6 Binance — ĐÚNG nhưng thiếu 3 chi tiết kỹ thuật ảnh hưởng code:** (a) `@kline_1m` chỉ cập nhật mỗi **2 giây** — không dùng làm nguồn tick cho NFR-01 ≤ 500 ms, phải dùng `@trade`; (b) connection WS tối đa **24 giờ**, phải tự reconnect; (c) `/api/v3/klines` tối đa **1.000 nến/call** nên FR-02 (5.000 nến M1) cần 5 call phân trang. Ngoài ra `api.binance.com` bị chặn (HTTP 451) với IP Mỹ — CI GitHub Actions phải dùng mirror `data-api.binance.vision`.
4. **§6 Twelve Data — THIẾU giá và giấy phép:** thiết kế chỉ ghi "trả phí theo gói" mà không nêu giá (Grow $29–$79, Pro $99–$229, Ultra $329–$999/tháng — khoảng giá, hai nguồn chính thức mâu thuẫn nhau ở mức trần/sàn) và không nêu **gói Basic cấm dùng thương mại / gói cá nhân không dành cho phân phối sản phẩm** — rủi ro pháp lý cho NFR-12, cần hỏi Twelve Data trước khi phát hành.
5. **§6 không nêu giới hạn ngân sách free của Twelve Data:** 800 credit/ngày đủ cho backfill lịch sử (1 credit = 5.000 nến) nhưng **không đủ để polling REST realtime** (2 symbol × 1 phút = 2.880 credit/ngày). Thiết kế adapter phải dùng WebSocket, không polling `/quote`.
6. **§6 không nêu interval thiếu của Twelve Data:** `/time_series` không có `3min`/`9min`/`20min` — không ảnh hưởng vì thiết kế gộp nến từ M1, nhưng cần ghi chú để khỏi ai đi gọi thẳng interval đó.
7. **Tham chiếu cuối tài liệu:** mục "Nguồn tham khảo" dẫn "AllTick — so sánh API dữ liệu tick vàng 2026 (DEV Community)" — đó là bài blog thứ cấp, không phải docs chính thức; các con số độ trễ/giá trong bài đó (kể cả "170 ms" gán cho AllTick) chưa được xác minh.

---

## Phụ lục A. Kiểm chứng phần mở rộng đa nguồn — 29/11/2026

- **Phạm vi:** 5 provider mới của phần mở rộng đa nguồn (sau GD2): AllTick (adapter đầy đủ), OANDA v20 (adapter đầy đủ), CoinGecko (tham chiếu crypto), goldapi.dev (tham chiếu vàng), Frankfurter v2 (tham chiếu tỷ giá ngày). Cầu nối MT5: đánh giá, giữ skeleton.
- **Phương pháp:** như phần chính — đọc trang docs chính thức; cái gì không tìm thấy thì ghi **CHƯA XÁC MINH**, không bịa số. Quyết định chi tiết: ADR-0005.
- **Lưu ý:** chưa có key/tài khoản thật nên chưa kiểm chứng end-to-end với server thật cho bất kỳ provider nào trong phụ lục này; các adapter được test bằng mock (fetch/WS inject được).

### A.1. AllTick — endpoint v1 đã xác minh, mã vàng chưa xác minh

| Hạng mục                          | Giá trị đã xác minh                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REST base (forex/kim loại/crypto) | `https://quote.alltick.co/quote-b-api`                                                                                                                                                                                                                                                                                                                                            |
| Auth REST v1                      | Header `X-API-Key: {token}` (không dùng `?token=` như legacy)                                                                                                                                                                                                                                                                                                                     |
| Latest quotes                     | `POST /v1/quote`, JSON body (không có `{queryData}` trên URL)                                                                                                                                                                                                                                                                                                                     |
| K-line đơn sản phẩm               | `GET /v1/kline/{queryData}` (queryData = JSON URL-encoded), tối đa **500** nến/request                                                                                                                                                                                                                                                                                            |
| K-line params                     | `code`, `kline_type` (1=1m, 2=5m, 3=15m, 4=30m, 5=1h, 6=2h, 7=4h, 8=daily, 9=weekly, 10=monthly), `kline_timestamp_end` (0 = từ nến mới nhất), `query_kline_num`, `adjust_type`                                                                                                                                                                                                   |
| WS                                | `wss://quote.alltick.co/quote-b-ws-api?token={token}`; subscribe `{ cmd_id: 22004, seq_id, trace, symbol_list: [{ code }] }` (gửi lại GHI ĐÈ subscription trước); push tick cmd_id 22998 (field `code`, `seq`, `tick_time` ms, `price`, `volume`, `turnover`, `trade_direction`); heartbeat cmd_id 22000/22001 mỗi 10s, quá 30s không heartbeat thì bị ngắt; WS không push K-line |
| Gói Free                          | 10 demo products, 10 calls/phút, tối đa 1.000 request/ngày, 1 WS; có latest price + close + K-line lịch sử **1 NĂM** (7 ngày là thời hạn hiệu lực gói Free sau kích hoạt, không phải độ sâu lịch sử — đính chính hiểu lầm ở mục 3.2); KHÔNG có real-time tick, order book, latest K-line (từ Basic trở lên)                                                                       |
| ToS                               | Cấm redistribute dữ liệu                                                                                                                                                                                                                                                                                                                                                          |

- **CHƯA XÁC MINH:** mã vàng trên bảng mã chính thức (`GOLD` hay `XAUUSD` — bảng mã dùng pattern `XAU*`); adapter dùng bản đồ mã cấu hình được, mặc định thử `XAUUSD`, test mock cả hai mã.
- **CHƯA XÁC MINH:** đơn vị của `kline_timestamp_end` (adapter giả định ms theo `tick_time`).
- **CHƯA XÁC MINH:** giá gói trả phí trên trang chính thức (trang pricing render động, chỉ hiện "USDT/mo") — không hard-code giá.
- **Sai lệch so với brief ban đầu:** brief ghi latest quote là `POST /v1/quote` — đúng theo trang mô tả địa chỉ API; bảng tổng quan trong thông báo ra mắt REST API (24/09/2026) liệt kê tắt `GET /v1/quote/{queryData}` nhưng trang mô tả địa chỉ xác nhận `/v1/quote` dùng POST với JSON body.

**Nguồn:**

- https://alltick.co/announcements/rest-api-launch (24/09/2026 — REST API live, `X-API-Key`, `/v1/kline/{queryData}`, `/v1/quote/{queryData}` trong bảng tổng quan)
- https://alltick.co/apis/en/integration-process/rest-quotes-api-address-description (xác nhận `/v1/quote` và `/v1/depth` dùng POST, JSON body, không có `{queryData}`; K-line dùng GET với `queryData`)
- https://alltick.co/apis/en/api-reference/stock/kline (kline_type, `kline_timestamp_end=0`)
- https://alltick.co/apis/en/rest-api/introduction (hai hệ thống interface: legacy HTTP vs REST v1 `/v1/...`)

### A.2. OANDA v20 — endpoint đã xác minh, instrument vàng chưa xác minh

| Hạng mục             | Giá trị đã xác minh                                                                                                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REST practice / live | `https://api-fxpractice.oanda.com` / `https://api-fxtrade.oanda.com`                                                                                                                                                                  |
| Stream practice      | `https://stream-fxpractice.oanda.com` (HTTP chunked, JSON từng dòng, KHÔNG phải WebSocket)                                                                                                                                            |
| Auth                 | Header `Authorization: Bearer <token>`; gần như mọi endpoint cần accountID dạng `XXX-XXX-XXXXXXX-XXX`                                                                                                                                 |
| Candles              | `GET /v3/instruments/{instrument}/candles` (không cần accountID), granularity M1…, price M/B/A, count tối đa 5.000/request, from/to RFC3339; candle có `time`, `volume`, `complete`, khối `mid`/`bid`/`ask` với `o,h,l,c` dạng string |
| Pricing snapshot     | `GET /v3/accounts/{accountID}/pricing?instruments=...`                                                                                                                                                                                |
| Pricing stream       | `GET /v3/accounts/{accountID}/pricing/stream?instruments=...`, tối đa 4 giá/giây/mã, heartbeat 5s                                                                                                                                     |
| Tài khoản practice   | Miễn phí, không cần nạp tiền                                                                                                                                                                                                          |
| REST limit           | 120 req/giây/IP                                                                                                                                                                                                                       |

- **CHƯA XÁC MINH:** chuỗi instrument vàng `XAU_USD` chưa xác minh trong docs API (suy ra từ quy ước `BASE_QUOTE`); crypto qua v20 chưa chắc chắn — OANDA chỉ làm nguồn vàng/forex, KHÔNG coi là nguồn crypto chính.
- Chỉ dùng endpoint market data, không gọi order endpoints.

### A.3. CoinGecko — tham chiếu crypto

| Hạng mục      | Giá trị đã xác minh                                                                                              |
| ------------- | ---------------------------------------------------------------------------------------------------------------- |
| Base          | `https://api.coingecko.com/api/v3`                                                                               |
| Latest        | `GET /simple/price?ids=bitcoin,ethereum&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true` |
| Lịch sử       | `GET /coins/{id}/market_chart/range?vs_currency=usd&from=<unix>&to=<unix>`                                       |
| Key           | Demo key miễn phí qua header `x-cg-demo-api-key`; key là optional (keyless gọi được)                             |
| Giới hạn Demo | 10.000 calls/tháng, 100 calls/phút, độ tươi dữ liệu 60s, lịch sử tối đa 1 năm                                    |
| Giấy phép     | Demo KHÔNG có quyền thương mại; mọi chỗ hiển thị công khai phải ghi attribution "Data provided by CoinGecko"     |

### A.4. goldapi.dev — tham chiếu vàng

| Hạng mục      | Giá trị đã xác minh                                                                            |
| ------------- | ---------------------------------------------------------------------------------------------- |
| Base          | `https://goldapi.dev/api/v1`                                                                   |
| Giá spot      | `GET /api/v1/price/XAU/USD` (trả thêm giá/gram, updatedAt)                                     |
| Auth          | Bắt buộc key qua header `X-API-Key` (key miễn phí)                                             |
| Giới hạn Free | 100 requests/giờ, giá spot live, 5 kim loại; KHÔNG có daily history/OHLC trên free             |
| Giấy phép     | Free cho phép dùng thương mại với điều kiện hiển thị link tới goldapi.dev gần chỗ hiển thị giá |

### A.5. Frankfurter v2 — tham chiếu tỷ giá ngày

| Hạng mục   | Giá trị đã xác minh                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base       | `https://api.frankfurter.dev/v2` (v1 `api.frankfurter.app` đã deprecated)                                                                         |
| Endpoints  | `GET /v2/rates?base=usd&quotes=eur,gbp`, `GET /v2/rate/{base}/{quote}`, lịch sử `GET /v2/rates?from=YYYY-MM-DD&to=YYYY-MM-DD&base=...&quotes=...` |
| Auth/quota | Không cần key/tài khoản; không quota tháng/ngày; dùng thương mại miễn phí                                                                         |
| Giới hạn   | XAU có trong v2 nhưng là reference rate NGÀY, không phải giá live ("isn't built for live trading") — chỉ làm nguồn tham chiếu ngày                |

### A.6. Cầu nối MT5 local — giữ skeleton

- Cầu nối local process đọc giá từ terminal MT5 không khả thi gọn trong phần này: cần terminal MT5 đang chạy + IPC (file/pipe/socket) + EA/script phía MT5 để xuất giá; terminal không tự xuất giá ra file/pipe nếu không có EA/script. Đây là một tích hợp riêng, ngoài phạm vi v1.0 (tài liệu thiết kế để MT5 cho v2). Quyết định: giữ `Mt5BridgeProvider` là skeleton, xem lại ở v2 cùng tính năng vào lệnh. Xem ADR-0005 §6.
