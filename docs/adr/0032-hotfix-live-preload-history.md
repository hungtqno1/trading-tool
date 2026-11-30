# ADR-0032 — Live mode phải preload lịch sử M1 khi start symbol

Ngày: 2026-11-30. Nhánh: `hotfix/cors-rust-fetch` (cùng hotfix #2 với
ADR-0031). Trạng thái: đã triển khai, chờ CI Windows + kiểm tay.

## 1. Vấn đề (đã đối chứng, không đoán)

Người dùng cài bản hotfix #1 (CI #46361544936), key Twelve Data đã
nhập, "Kiểm tra kết nối" báo THÀNH CÔNG — nhưng chart live XAUUSD chỉ
có 1 nến M9, pane RSI/ADX trống, dù giá live + đếm ngược đóng nến vẫn
chạy. Đây là control test quan trọng: Twelve Data OK chứng tỏ CSP đã
sửa đúng, key đúng, mạng từ app ra Twelve Data thông — nên chart ít
nến KHÔNG phải do key hay mạng, cũng không phải do CORS (CORS chỉ chặn
AllTick/FRED, xem ADR-0031).

## 2. Nguyên nhân

Engine tạo Hub với `preloadHistory: false`
(`apps/desktop/src/engine/engine.ts:292`) — và đây là chỗ DUY NHẤT
tạo `MarketDataHub` trong cả app; không component chart nào gọi
`history()`/`loadMore`. `MarketDataHub.start()`
(`packages/core/src/market-data-hub.ts:122`) chỉ gọi
`provider.history(symbol, "1m", ...)` (mặc định 5000 nến M1) khi
`preloadHistory` là true; khi false thì `state.m1` bắt đầu RỖNG và chỉ
tích nến từ tick live sau lúc start. RSI 14 / ADX 14 không đủ warmup
nên pane trống. Lỗi history (nếu có) cũng bị nuốt lặng (`state.m1 = []`,
không throw, không note).

Mâu thuẫn với thiết kế:

- FR-02 yêu cầu tải tối thiểu 5000 nến M1 khi mở chart.
- Comment ở `sqlite-store.ts` nói nến live "sẽ tải lại qua history()
  lúc mở app (Hub preloadHistory)".
- Ghi chú GD6 nói Hub "vẫn preload từ provider".

Cả ba đều đúng với Hub mặc định (`preloadHistory` mặc định true),
nhưng engine đã tắt nó ở constructor — có lẽ để phục vụ demo replay
mà không tách theo mode.

## 3. Quyết định

Preload được quyết định **theo từng lần start**, không khóa cứng ở
constructor:

- `MarketDataHub.start(symbol, provider, opts?: { preloadHistory?: boolean })`
  — giá trị hiệu lực = `opts.preloadHistory ?? this.preloadHistory`
  (mặc định constructor vẫn true, tương thích các test và nơi dùng khác).
- Engine `startSymbol` truyền `{ preloadHistory: this.mode === "live" }`:
  live preload 5000 nến M1 (lọc weekend-filler như hub đã làm, rồi
  aggregate lên khung đang xem); demo replay KHÔNG preload (tick replay
  tự dựng nến; preload sẽ làm tick cho phút đã có trong lịch sử bị bỏ
  qua vì "trễ" — xem ghi chú ở option `preloadHistory` của Hub).
- Chuyển Demo↔Live không cần code riêng: `syncNow()` đã stop hết
  symbol cũ rồi `startSymbol` lại, nên preload luôn đúng theo mode mới.
- Thứ tự constructor không còn là vấn đề: Hub được tạo không kèm
  option, quyết định preload đọc `this.mode` lúc `startSymbol` gọi —
  sau khi mode đã gán.

Lỗi history: giữ nguyên hành vi tiếp tục với rỗng, không throw, không
crash (TC-10: mất mạng lúc khởi động) — NHƯNG không im lặng nữa:

- Hub ghi `state.historyFailed = true` khi preload throw, expose qua
  `SourceState.historyFailed` (`getSourceState`).
- Engine `noteFor()` trả note `HISTORY_LOAD_FAILED_NOTE` ("Chưa tải
  được lịch sử — chart chỉ có nến live từ lúc mở app; kiểm tra mạng/key
  rồi mở lại mã này") khi live + `historyFailed`. Note hiển thị ở trạng
  thái nguồn (kênh có sẵn, không bịa UI mới). App không có kênh log
  chung nên note + cờ `historyFailed` (test assert được) là bề mặt
  quan sát được của lỗi này.

Không đổi logic provider (URL/tham số/parse), trọng số AI, license GD7,
fix CORS (ADR-0031).

## 4. Vì sao test mock không bắt được

- Test Hub dùng `preloadHistory` mặc định true hoặc `ReplayProvider`
  với `preloadHistory: false` rồi assert M9 khớp fixture — cả hai đều
  không đi qua đường engine tạo Hub với `false` ở live mode.
- Test engine demo chỉ assert số nến cuối cùng sau khi replay phát hết
  fixture — replay tự dựng đủ 1440 nến nên không lộ việc preload bị tắt.
- Không có test nào assert **quyết định preload theo mode** của engine
  (live = true, demo = false) hay trạng thái lỗi history. Test mới
  (xem biên bản §3) khóa cả ba điểm này.

## 5. Rủi ro / việc chưa làm

- Preload live tốn 1 lần gọi `history()` mỗi lần start symbol (Twelve
  Data: ~1 credit/lần gọi time_series cho 5000 nến M1 — nằm trong
  800 credit/ngày của gói Basic; đã tốn 1 credit cho serverTime ở cùng
  lần start từ trước).
- Lần start đầu sau khi mở app có thể chậm hơn chút (chờ history về
  rồi mới subscribe tick) — chấp nhận được, đúng FR-02.
- AllTick REST history vẫn ngoài phạm vi (xem biên bản §4): AllTick
  không phải nguồn live trong app.
