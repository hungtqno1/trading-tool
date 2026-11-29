# ADR-0007 — Package market-context: tin tức + lịch kinh tế + bối cảnh vĩ mô

Ngày: 2026-11-29 · Trạng thái: Chấp nhận · Phạm vi: Mở rộng đa nguồn dữ liệu (sau GĐ2)

## Bối cảnh

Thiết kế (mục 5, 6, 10) yêu cầu app có bối cảnh thị trường để người dùng
hiểu tin/lịch nào đang tác động lên symbol đang xem, nhưng v1.0 chỉ phân
tích + cảnh báo (không đặt lệnh). Cần một package đọc dữ liệu từ nguồn
miễn phí, cắm được thêm nguồn sau này (NFR-11), không sửa `core` hay
`providers`, không tự nối EventBus/UI (đó là GĐ3), không tạm dừng cảnh báo
quanh sự kiện (đó là GĐ4).

## Quyết định

### 1. Package mới `@goldpulse/market-context`, chỉ import public API

- Kiểu chung trong `src/types.ts`: `NewsItem`, `EconomicEvent`,
  `MacroContextPoint`, `INewsSource`, `ICalendarSource`,
  `IMacroContextSource`, `NewsQuery`, `CalendarQuery`, `SymbolEventRule`.
- Nguồn cắm được qua interface: GĐ sau thêm nguồn mới chỉ cần implement
  `INewsSource` / `ICalendarSource`, không sửa module tổng hợp.
- `MarketContext` (src/context.ts) gộp nhiều nguồn, khử trùng (tin theo
  url, sự kiện theo id, vĩ mô theo ngày), lọc theo symbol / khoảng thời
  gian / `minImpact`, và expose `subscribeNews` / `subscribeEvents`
  (polling, chỉ phát item mới, `onError` khi TẤT CẢ nguồn đều lỗi; một
  nguồn lỗi thì chỉ bỏ qua nguồn đó).
- Poll mặc định tôn trọng hạn mức free: tin 60 phút, lịch 6 giờ
  (MarketAux và FXMacroData USD đều 100 req/ngày).
- Dùng chung `fetchJson` + `ApiKeyStore` của `@goldpulse/providers`:
  không hard-code key, không log URL chứa key/token, chỉ HTTPS.
  Mọi parse đều phòng thủ (guard runtime, bỏ dòng lỗi thay vì crash).

### 2. Tin tức — MarketAux (`src/marketaux.ts`)

- Base `https://api.marketaux.com/v1`,
  `GET /v1/news/all?symbols=...&filter_entities=true&language=en&api_token=...`.
- Token miễn phí qua `ApiKeyStore` (providerId `"marketaux"`); free
  100 req/ngày, 3 bài/request (mặc định `limit=3`).
- Sentiment theo entity (-1..1): lấy sentiment của entity được hỏi có
  `match_score` cao nhất; `symbols` của bài suy ra bằng map ngược
  entity -> symbol app.
- **Chưa xác minh, ghi rõ để khỏi ai ngộ nhận:**
  - Điều khoản thương mại / attribution của gói free CHƯA đọc được.
  - Mapping entity cho vàng (mặc định thử `GOLD`/`XAU`, bạc
    `SILVER`/`XAG`, coin `BTC`/`ETH`) CHƯA kiểm chứng thực tế — hàm
    `mapSymbolToNewsEntities` nhận `entityMap` riêng để ghi đè khi đã
    thử qua `/v1/entity/search` của MarketAux.
  - Shape response dùng trong fixture/test theo tài liệu công khai của
    MarketAux (article `uuid/title/snippet/url/published_at/source`,
    `entities[].symbol/sentiment_score/match_score`); test live cần
    token thật.

### 3. Lịch kinh tế — FXMacroData (`src/fxmacrodata.ts`)

**Đã xác minh trực tiếp ngày 29/11/2026** (đọc
https://fxmacrodata.com/documentation + gọi thật 2 endpoint):

- Base `https://api.fxmacrodata.com/v1`.
- Tier free CÓ endpoint lịch tương lai, không chỉ announcements đã xảy
  ra: `GET /v1/calendar/{currency}` — USD không cần key, 100 req/ngày.
  Row đã kiểm chứng: `calendar_event_id`, `name`, `release` (slug),
  `country_code`, `announcement_datetime` (epoch GIÂY),
  `announcement_datetime_utc` (ISO), `event_importance`
  (`"high"|"medium"|"low"`, fallback `market_tier` 1/2/3), `source`,
  `unit`, `frequency`. Fixture `fxmacrodata-calendar.json` rút gọn từ
  response thật ngày 29/11/2026.
- `GET /v1/announcements/{currency}/latest` (luôn free) trả
  `latest.{val, announcement_datetime}` + `previous.{val,
announcement_datetime}` theo từng `indicator`; dùng trong
  `enrichWithActuals()` để điền `actual`/`previous` cho sự kiện đã
  công bố, chỉ khi `scheduledAt` khớp chính xác `announcement_datetime`
  của giá trị mới nhất (cùng một kỳ công bố).
- Forecast (consensus) CẦN Individual API key kể cả với USD (theo doc)
  nên ở tier free `forecast` luôn `undefined` — không bịa số liệu.
  Announcements free delay 15 phút.
- **Chưa xác minh:** điều khoản thương mại của tier free không tìm thấy
  trên trang doc — cần xác nhận trước khi dùng thương mại.
- Lịch chỉ có USD ở tier free; tiền tệ khác cần key trả phí.

### 4. Bối cảnh vĩ mô — FRED (`src/fred.ts`)

- Base `https://api.stlouisfed.org/fred`,
  `GET /fred/series/observations?series_id=...&api_key=...&file_type=json`;
  key miễn phí qua `ApiKeyStore` (providerId `"fred"`).
- Series hữu ích: `CPIAUCSL`, `UNRATE`, `FEDFUNDS`, `DGS10`
  (hằng `FRED_SERIES`).
- **FRED là dữ liệu ĐÃ công bố (lịch sử), KHÔNG phải lịch sự kiện sắp
  tới** — implement làm nguồn bối cảnh (`IMacroContextSource`), không
  giả làm lịch tương lai.
- Dùng thương mại + phi thương mại đều được, CẦN attribution
  `"Federal Reserve Bank of St. Louis"` — hằng `FRED_ATTRIBUTION` để
  UI (GĐ3) hiển thị kèm dữ liệu.

### 5. Mapping sự kiện <-> symbol (`src/mapping.ts`)

- Bảng quy tắc MỞ (`SymbolEventRule`, mặc định
  `DEFAULT_SYMBOL_EVENT_RULES`): Fed/lãi suất/FOMC, CPI/lạm phát,
  NFP/việc làm Mỹ -> cả 4 symbol (XAUUSD, XAGUSD, BTCUSDT, ETHUSDT);
  từ khóa gold -> chỉ vàng/bạc; từ khóa crypto -> chỉ coin.
- Một sự kiện khớp quy tắc khi định danh khớp (slug indicator HOẶC từ
  khóa trong title — một trong hai là đủ) VÀ currency khớp (nếu có).
  Sự kiện không khớp quy tắc nào -> `symbols: []` (không đoán mò).
- Cờ tác động cao: `isHighImpact(event)` = `impact === "high"`;
  `filterEvents` lọc theo symbol / khoảng / `minImpact`, sắp theo thời
  gian. Không có logic tạm dừng cảnh báo — đó là GĐ4.

### 6. Nguồn đã loại (để khỏi ai làm lại)

- Forex Factory: không có API chính thức, cấm sao chép nội dung.
- Yahoo Finance: không API chính thức, rủi ro điều khoản.
- NewsAPI free: delay 24h, cấm production.
- Finnhub / Trading Economics: lịch kinh tế chỉ ở gói trả phí cao —
  ghi làm upgrade path khi có ngân sách (thêm một `ICalendarSource`
  mới, không sửa module).

## Chưa làm / cần làm tiếp

- Test live với token thật (MarketAux, FRED) và kiểm chứng mapping
  entity vàng qua `/v1/entity/search`; xác nhận điều khoản thương mại
  gói free của MarketAux và FXMacroData.
- Nối UI + EventBus (GĐ3), tạm dừng cảnh báo quanh sự kiện high-impact
  (GĐ4).
- `pnpm install` ngày 29/11/2026 từng lỗi `EPERM chown` khi ghi
  `pnpm-lock.yaml` (pnpm chown file tạm theo owner cũ `root:nogroup` mà
  namespace này cấm). Đã sửa bằng `chown root:root pnpm-lock.yaml` rồi
  chạy lại install: lockfile ĐÃ có importer `packages/market-context`,
  `install --frozen-lockfile --offline` pass. Lưu ý cho lần sau: nếu
  install lại lỗi EPERM chown thì chown file lock về `root:root` trước.

## Kiểm chứng

- `vitest run packages/market-context`: 40/40 test pass (mock fetch +
  fixture, không gọi mạng thật).
- `tsc --noEmit -p packages/market-context/tsconfig.json`: sạch.
- `eslint packages/market-context` và `prettier --check`: sạch.
