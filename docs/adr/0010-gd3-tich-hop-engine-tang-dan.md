# ADR-0010 — GĐ3 (tích hợp): import trực tiếp module provider; engine chỉ báo tăng dần; đèn/độ trễ demo

Ngày: 2026-11-29 · Trạng thái: Chấp nhận · Phạm vi: Giai đoạn 3 (FR-04–10) ·
Liên quan: đặc tả GD3 mục 2/4/5, ADR-0009 (SQLite hoãn tới GĐ6)

## Bối cảnh

Khi tích hợp 4 nhóm GD3 (A nền tảng + engine, B chart, C vẽ, D chrome),
3 vấn đề nảy sinh mà đặc tả GD3 không lường trước:

1. **Build browser vỡ vì barrel `@goldpulse/providers`:** `engine.ts`
   import `{ BinanceProvider, MemoryReplayProvider }` từ barrel, mà barrel
   export cả `replay.ts` — module chỉ chạy Node vì `import "node:fs"`.
   Vite externalize `node:fs` rồi fail: `"readFileSync" is not exported by
   "__vite-browser-external"`. Đây là lỗi duy nhất chặn `vite build`.
2. **Tính lại toàn bộ chỉ báo mỗi tick quá chậm:** `ChartCell` cũ
   `computeIndicatorSeries()` + `setData()` lại toàn bộ mỗi khi nến đổi.
   Đo thực tế (test `series.test.ts`, fixture 1440 nến): tính lại
   10 chỉ báo = **~72 ms**, vượt khoang tick demo 50 ms và nhịp tick live
   của Binance — vi phạm NFR-01 (tick→chart ≤ 500 ms) và NFR-03 (≥ 50 FPS).
   `RightPanel` (bảng tín hiệu) cũng tính lại toàn bộ mỗi giây (~72 ms/giây).
3. **Đèn nguồn demo luôn vàng + độ trễ phi lý:** Hub tính
   `latencyMs = Date.now() - tick.ts`; tick demo mang `ts` của fixture quá
   khứ nên độ trễ luôn hàng tỷ ms → `computeLight` trả vàng. Trên web
   artifact (chế độ demo mặc định) thanh trạng thái sẽ luôn vàng và hiện
   độ trễ vô nghĩa, dù dữ liệu đang chảy bình thường.

## Quyết định

1. **Import trực tiếp từ file module, không dùng barrel providers ở
   desktop:** `engine.ts` import `BinanceProvider` từ
   `@goldpulse/providers/src/binance.js` và `MemoryReplayProvider` từ
   `@goldpulse/providers/src/memory-replay.js`, kèm comment giải thích.
   Barrel `packages/providers/src/index.ts` giữ nguyên cho phía Node/test
   (nơi `replay.ts` vẫn cần). Không sửa `replay.ts`.
2. **Engine chỉ báo tăng dần `createIndicatorEngine(def, params)`**
   (`packages/indicators/src/series.ts`): giữ `IndicatorState` sống suốt
   phiên vẽ; `advance(candles)` chỉ `commit()` nến mới đóng + `update()`
   nến đang chạy, trả đúng các điểm mới/thay đổi. Tự phát hiện lịch sử bị
   thay (đổi khung/mã, patch gap-fill, cắt bớt) bằng checksum trên các nến
   đã đóng đã commit — checksum lệch thì reset và trả toàn bộ điểm (người
   gọi `setData()` lại thay vì `update()`). `ChartCell` (nến chính +
   chỉ báo + marker PSAR/SuperTrend + box Order Block) và `RightPanel`
   (bảng tín hiệu) đều dùng engine này; chỉ đường cấu trúc (đổi chỉ báo /
   params / mã / khung / pane) mới `setData()` lại toàn bộ.
3. **Demo: độ trễ = null, đèn theo trạng thái replay** (`engine.ts`
   `refreshSourceState`): chế độ demo thì `latencyMs = null` (StatusBar
   hiện "—"), đèn xanh khi replay của mã đó đang chạy, vàng khi đã phát
   hết fixture (dữ liệu cũ — bấm Phát lại để xem tiếp), đỏ khi provider
   down. Chế độ live giữ nguyên logic Hub.
4. **Mở rộng vitest include sang `apps/desktop/src/**/*.test.ts`** để
   test `demo-data` và test tích hợp engine chạy cùng bộ test chung
   (coverage vẫn chỉ tính `packages/*`).

## Lý do

- (1) là sửa tối thiểu, đúng chỗ lỗi: chỉ desktop (browser) bị ảnh hưởng;
  barrel Node không đổi nên không động tới test/provider GD1.
- (2) bám đúng hợp đồng `update`/`commit` của tài liệu §7 — engine chỉ
  khai thác hợp đồng đã có, không phát minh cơ chế mới. Đo sau sửa:
  `advance()` 1 nến mới cho 10 chỉ báo / 1440 nến = **~2 ms** (test
  `series.test.ts`, ngưỡng < 50 ms), nhanh hơn ~40 lần so với tính lại
  toàn bộ (~72 ms). Marker và box Order Block cũng cập nhật tăng dần
  (marker tạm của nến đang chạy được rollback ở tick sau).
- (3) "độ trễ" chỉ có nghĩa với nguồn live; ở demo, `Date.now() - tick.ts`
  đo khoảng cách tới quá khứ chứ không phải độ trễ mạng. Đèn xanh/vàng
  theo replay đang chạy hay đã hết phản ánh đúng trạng thái dữ liệu demo.
- (4) test demo-data trước đây nằm ngoài include nên không chạy trong CI
  nội bộ; mở rộng include đưa nó vào bộ test chung mà không đổi ngưỡng
  coverage.

## Hệ quả

- Desktop không bao giờ import barrel `@goldpulse/providers` nữa; provider
  mới thêm vào barrel mà dùng API Node thì desktop vẫn build được, miễn là
  `engine.ts` không import nó qua barrel. Nếu sau này barrel được tách
  thành entry browser-safe thì bỏ deep import và ghi ADR mới.
- `computeIndicatorSeries()` vẫn giữ cho test/backtest và lần tính đầu;
  đường tick live/demo bắt buộc qua `IndicatorEngine`. GĐ4 (alert engine)
  nên dùng cùng engine để tránh tính lại toàn bộ mỗi tick.
- Đèn demo xanh không có nghĩa "dữ liệu live" — StatusBar vẫn ghi rõ
  "Replay (demo)" + note "Dữ liệu mẫu (demo) — không phải giá thật".
- NFR-01/NFR-03: đường dữ liệu + tính toán đã đo được trong Node
  (~2 ms/tick); FPS render thực tế (LWC canvas) chỉ đo được trên máy thật
  (Windows) — xem biên bản GĐ3, mục chưa làm.
