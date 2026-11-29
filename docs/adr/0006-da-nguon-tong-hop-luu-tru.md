# ADR-0006: Tổng hợp đa nguồn + lấy dữ liệu chủ động + lưu trữ nến

- **Ngày:** 2026-11-29
- **Trạng thái:** Đã chấp nhận (mở rộng đa nguồn — song song với AllTick / OANDA / MT5)
- **Bối cảnh:** Tài liệu thiết kế mục 5, 6, 10, 11; ADR-0002 (provider mặc định),
  ADR-0003 (Hub, replay, vá gap). Phạm vi: `packages/core/src/multi-source.ts`,
  `ingestion.ts`, `candle-store.ts` (+ test, + export ở `index.ts`).
  Không sửa `market-data-hub.ts`, `event-bus.ts`, `types.ts` hay bất kỳ provider nào.

## 1. Quy tắc bắt buộc — KHÔNG gộp bừa giá vàng các nguồn

- Vàng không có sàn tập trung: giá XAUUSD/XAGUSD các nguồn lệch nhau vài pip
  là bình thường. **Không bao giờ lấy trung bình (hay bất kỳ phép gộp nào)
  giá các nguồn thành một giá chung.**
- Giá chuẩn để dựng nến / làm chỉ báo luôn là giá của **nguồn chính**
  (người dùng chọn nguồn trùng broker của mình). Nguồn phụ chỉ dùng để:
  đối chiếu (báo lệch), và fallback khi nguồn chính down.
- Module `MultiSourceAggregator` chỉ chọn _nguồn nào_ là nguồn chuẩn tại
  mỗi thời điểm (`activeProvider()`), không bao giờ tính toán giá tổng hợp.

## 2. Tổng hợp đa nguồn (`multi-source.ts`)

- Mỗi symbol có một nguồn chính cấu hình được trong `SymbolSourceConfig`
  (`primary` + `fallbacks` theo thứ tự ưu tiên). Mặc định theo ADR-0002
  (`defaultSymbolSourceConfig()`): coin → Binance, vàng → Twelve Data.
- **Phát hiện lệch giá:** so sánh giá mới nhất của từng nguồn phụ với nguồn
  chính trên mỗi tick. Đơn vị ngưỡng cấu hình được theo từng symbol:
  - Vàng/forex: **pip** (`divergenceUnit: "pips"`, `divergenceThreshold` tính
    theo pip, `pipSize` mặc định XAUUSD = 0.1, XAGUSD = 0.01, forex = 0.0001;
    mặc định 5 pip).
  - Coin: **%** (`divergenceUnit: "pct"`, mặc định 0.1%).
  - Vàng so sánh bằng **bid** (giống MT5, theo ADR-0002), coin bằng giá khớp.
- Event chỉ phát khi **chuyển trạng thái** (vượt ngưỡng → `source:divergence`,
  trở về dưới ngưỡng → `source:divergence-resolved`) để không spam EventBus
  khi lệch kéo dài. Payload mang cả `diffPips` và `diffPct` (một trong hai
  là `null` tùy đơn vị), kèm giá hai nguồn và `ts`.
- **Fallback:** theo dõi `status$` của mọi provider (NFR-05). Nguồn chính
  down → chuyển sang fallback connected đầu tiên theo thứ tự ưu tiên,
  emit `source:failover` (`reason: "primary-down"` / `"active-down"`).
  Hết fallback connected → active quay về nguồn chính (giữ giá chuẩn),
  emit `source:unavailable` đúng 1 lần cho tới khi có nguồn trở lại.
- **Không có hysteresis:** nguồn chính hồi phục (`connected`) thì quay về
  ngay, emit `source:failover` (`reason: "primary-recovered"`). Lý do:
  nguồn chính là nguồn người dùng chọn trùng broker nên phải là giá chuẩn
  ngay khi có lại; nguy cơ flap (chính chập chờn → chuyển qua lại liên tục)
  được ghi nhận — nếu thực tế xảy ra sẽ bổ sung hysteresis (vd. chính phải
  ổn định N giây mới failback) trong một ADR sau, không làm trước khi có
  bằng chứng.
- Module nhận vào các provider đã có sẵn (`IMarketDataProvider[]`), không
  tự tạo provider, không gọi mạng trực tiếp, không đặt lệnh giao dịch.

## 3. Lấy dữ liệu chủ động (`ingestion.ts`)

- `IngestionService` chạy nền theo lịch: danh sách symbol + chu kỳ
  (`intervalMs`, có thể khác nhau theo symbol — mỗi nhóm chu kỳ dùng một
  timer riêng). Mỗi chu kỳ gọi `history()` của **provider nguồn chính**
  để tải nến M1 mới và vá lỗ hổng, lưu qua `CandleStore`.
- **Không viết lại logic vá gap của Hub:** Hub vẫn là đường realtime — tự
  đánh dấu placeholder `missing` và gọi `history()` khi nối lại
  (`patchGaps`, event `candle:patched`). Ingestion dùng cùng nguồn
  `history()` đó ở mức chủ động: mỗi chu kỳ tải lại cửa sổ từ watermark
  đến phút đã đóng gần nhất, nên các phút trước đây thiếu sẽ được tải lại;
  `patchGaps()` tải lại đúng các khoảng do `CandleStore.findGaps()` chỉ ra.
- **Watermark + tự phục hồi:** chỉ tiến watermark khi tải thành công; lỗi
  thì giữ nguyên watermark để chu kỳ sau tải lại cùng cửa sổ, không mất
  dữ liệu. Lỗi được ghi vào `status().lastError` và `onError`, không throw
  ra khỏi chu kỳ.
- **Chỉ lưu nến đã đóng:** cửa sổ tải kết thúc ở phút M1 đã đóng gần nhất
  (`floor(now / 1 phút) - 1 phút`); nến đang chạy không được lưu. Nến từ
  `history()` được chốtt `closed: true`.
- **Đồng hồ / timer inject được:** logic lõi không dùng `setInterval` thật
  (khe cắm `IngestionTimer`, có `RealTimer` cho chạy thật) và nhận `now()`
  inject được — test dùng `FakeTimer` + `now()` cố định, không gọi mạng
  thật, không dùng timer thật. `start()` 2 lần không tạo thêm timer;
  `stop()` hủy sạch timer.
- **Prune:** mỗi chu kỳ gọi `store.prune(retentionCutoff(now, retentionDays))`,
  mặc định 180 ngày (xem mục 4).

## 4. Lưu trữ (`candle-store.ts`) + giữ 180 ngày M1 (mục 10)

- Interface `CandleStore`: `save` / `get` / `getAggregated` / `findGaps` /
  `latest` / `count` / `symbols` / `prune(cutoffMs)` / `clear`.
- **Chỉ lưu nến M1 gốc.** Nến khung gộp được tính lại từ M1 khi đọc
  (`getAggregated`, dùng `CandleAggregator` có sẵn, chỉ gộp nến M1 đã
  đóng) — không lưu riêng khung gộp.
- `findGaps(symbol, from, to)` trả các khoảng phút M1 còn thiếu (mốc phút,
  gộp các phút thiếu liên nhau), phục vụ `IngestionService.patchGaps()`.
- `prune(cutoffMs)` xóa nến có `ts < cutoffMs`, trả số nến đã xóa;
  `retentionCutoff(nowMs, days)` mặc định 180 ngày (`M1_RETENTION_DAYS`).
  Ingestion + store đều hỗ trợ cắt nến cũ hơn 180 ngày.
- **Bản lưu bền để Giai đoạn 3/6 nối sau:** interface đã thiết kế sẵn cho
  SQLite qua `tauri-plugin-sql` trên máy Windows (Rust chỉ làm SQL —
  xem `apps/desktop/src-tauri/src/main.rs`, hiện mới là `main` tối thiểu,
  chưa có plugin SQL). **Không implement SQLite trong phần này** vì
  `packages/*` phải chạy được trong Node để test; bản implement hiện có
  là `InMemoryCandleStore` (Map + sắp xếp theo `ts`, ghi đè theo `ts`).

## 5. Event mới — chưa thêm vào `GoldPulseEvents`

- Phạm vi này không sửa `event-bus.ts`, nên 4 event mới được định nghĩa
  dạng string trong `multi-source.ts` và phát qua khe cắm
  `MultiSourceEventSink` (`emit(event: string, payload: unknown)` —
  `EventBus` thỏa mãn khe cắm này về mặt cấu trúc):
  - `source:divergence` / `source:divergence-resolved` — payload
    `DivergencePayload` (`multi-source.ts`).
  - `source:failover` — payload `FailoverPayload`.
  - `source:unavailable` — payload `SourceUnavailablePayload`.
- **Việc còn lại (Giai đoạn 6 / khi nối dây UI):** thêm 4 event này vào
  `GoldPulseEvents` trong `event-bus.ts` (kèm payload đã định nghĩa ở
  `multi-source.ts`) để có kiểm tra kiểu đầy đủ; khi đó
  `MultiSourceEventSink` có thể siết lại thành `Pick<EventBus, "emit">`
  mà không đổi logic module này.

## 6. Bảo mật / giới hạn

- Không hard-code API key, không ghi key vào log; module không nhận key.
- Không đặt lệnh giao dịch (v1.0 chỉ phân tích + cảnh báo).
- Ingestion chỉ tải qua `history()` của provider nguồn chính; tần suất
  mặc định do người gọi cấu hình — lưu ý Twelve Data `history()` tốn
  credit, nên chu kỳ ingestion cho vàng không nên đặt dày hơn nhu cầu
  vá gap thực tế (mặc định 60 s trong test, cấu hình chạy thật do GĐ3
  quyết định).
- Giới hạn đã biết: `MultiSourceAggregator` so sánh giá mới nhất của các
  nguồn mà không kiểm tra độ cũ của giá (staleness); nếu một nguồn phụ
  ngừng đẩy tick nhưng vẫn `connected`, giá cũ của nó vẫn được so sánh.
  Sẽ bổ sung cửa sổ staleness khi nối provider thật (AllTick/OANDA/MT5).
