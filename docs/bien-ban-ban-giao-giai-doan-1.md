# Biên bản bàn giao — Giai đoạn 1: GoldPulse Desktop (core + provider)

Ngày: 2026-11-29 · Dự án: GoldPulse Desktop — app desktop Windows xem biểu đồ nến
realtime vàng XAUUSD / crypto, 15 chỉ báo chuẩn, cảnh báo mua/bán 2 tầng.
v1.0 chỉ phân tích và cảnh báo, KHÔNG đặt lệnh thật.
Tài liệu thiết kế: `Ta_i_lie__u_kie__n_tru_c___thie__t_ke_____App_Trading_Desktop_Windows__Va_ng_Crypto_realtim.pdf`
(Claude, 28/11/2026, 20 trang). Phạm vi: CHỈ Giai đoạn 1 trong mục 11
(FR-01–03, FR-05; NFR-05, NFR-07, NFR-08, NFR-10).

## 1. Mã nguồn và repo

- **Repo GitHub chính: https://github.com/hungtqno1/trading-tool.git**
- **Mã nguồn local: `~/workspace/goldpulse/`** (monorepo pnpm, Git local).
- **Commit Giai đoạn 1:** local `df3ae12` ("Phase 1: core Market Data Hub +
  real Binance/Twelve Data/Replay providers"); remote `main` =
  `16339505cd91466749a5976e3abd778ef861c463` (helper đẩy rebuild lại chuỗi
  commit nên SHA remote khác SHA local, nội dung giống hệt — xem biên bản
  Giai đoạn 0). Tag `v0.1.0-phase0` giữ nguyên ở commit Giai đoạn 0 (không
  tạo tag mới cho GĐ1; tag giai đoạn sẽ chốt khi phát hành).
- **Bản web chạy được:** web artifact slug `goldpulse-desktop` (v1, live) —
  không sửa trong GĐ1, vẫn chạy được (desktop build Vite OK, JS 151,40 kB
  như GĐ0).

## 2. Hướng dẫn build / cài đặt

Yêu cầu: Node.js 22+, pnpm 10, Rust stable (chỉ cần để build Tauri ra `.msi`).
Lưu ý trên máy ảo này pnpm không có trên PATH — dùng trực tiếp
`./node_modules/.bin/<tool>` (vitest, tsc, eslint, prettier).

```bash
git clone https://github.com/hungtqno1/trading-tool.git
cd trading-tool
pnpm install
pnpm test                  # unit test (Vitest) — 91 test
pnpm test:coverage         # test + coverage
pnpm typecheck             # TypeScript strict, không dùng any
pnpm lint                  # ESLint
pnpm dev                   # chạy bản web của apps/desktop (http://localhost:1420)
pnpm build:desktop         # build Vite -> dist/index.html
```

Build `.msi` (cần máy Windows hoặc GitHub Actions sau khi push):

```bash
pnpm --filter @goldpulse/desktop tauri build
# file .msi: apps/desktop/src-tauri/target/release/bundle/msi/
```

CI (`.github/workflows/windows.yml`, không đổi ở GĐ1): windows-latest →
setup Node 22 + pnpm 10 + Rust stable → `pnpm install --frozen-lockfile` →
test → typecheck → build Vite → `tauri build` → upload `.msi` làm artifact
(`goldpulse-desktop-msi`). Bước ký số code signing đang tắt (`if: false`,
placeholder — cần chứng thư + secrets, chưa có).
Lần chạy CI cho commit GĐ1: "Windows build" #46226721361
(https://github.com/hungtqno1/trading-tool/actions/runs/46226721361) —
**success** (04:53:06Z–04:57:11Z ngày 29/11/2026, ~4 phút 05 giây): tất cả
các bước qua (test, typecheck, build Vite, build Tauri .msi, upload
artifact); artifact `goldpulse-desktop-msi` 2.603.240 byte (~2,48 MB),
tạo 04:57:07Z, chưa hết hạn, tải được từ trang lần chạy. Đã kiểm chứng
độc lập qua API.

### Cấu hình provider (FR-01)

- Coin (BTCUSDT, ETHUSDT, BNBUSDT, SOLUSDT): **Binance, không cần key**.
  Thêm mã mới qua `symbols` trong constructor `BinanceProvider`.
- Vàng (XAUUSD, XAGUSD): **Twelve Data, bắt buộc API key** qua
  `ApiKeyStore` (abstraction — implementation Windows Credential Manager
  ở Giai đoạn 6; hiện chưa có key thật của người dùng). Key không hard-code,
  không ghi vào log. Thêm mã mới qua `symbols` trong constructor.
- Gói Twelve Data free: 8 credit/phút, 800 credit/ngày, cấm dùng thương
  mại; full WebSocket chỉ từ gói Pro (~$99–$229/tháng, cần xác nhận lại
  giá + giấy phép trước khi phát hành — xem `docs/providers-verification.md`).

## 3. Báo cáo test (kiểm chứng độc lập bởi điều phối viên + 1 agent kiểm chứng riêng, 29/11/2026)

| Kiểm tra                         | Kết quả                                                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `vitest run` (chạy lại độc lập)  | **91/91 pass, 0 fail** — 13 file test                                                                                    |
| `vitest run --coverage`          | **96,18% lines · 89,78% branches · 94,52% functions** (vượt ngưỡng NFR-10 ≥ 80%); riêng `packages/core` **94,09% lines** |
| `tsc --noEmit -p tsconfig.json`  | Sạch (0 lỗi)                                                                                                             |
| `eslint .`                       | Sạch (0 lỗi, 0 warning)                                                                                                  |
| Prettier `--check .`             | Sạch                                                                                                                     |
| `vite build` (apps/desktop)      | Thành công: JS 151,40 kB (gzip 48,96 kB) — như GĐ0                                                                       |
| Kiểm chứng độc lập (agent riêng) | **ĐẠT cả 5 tiêu chí xong của GĐ1** (§11); tính lại M9 bằng script Python độc lập: **0/160 nến lệch** so với file kỳ vọng |

Số test theo file (mới GĐ1): `market-data-hub.test.ts` 15 · `binance.test.ts` 9 ·
`twelvedata.test.ts` 13 · `replay.test.ts` 13 · `base.test.ts` 9 ·
`providers.test.ts` 3. Phần GĐ0 còn lại: aggregator 5, clock 5, event-bus 4,
types 2, indicators 5, backtest 2, alerts 6. Tổng 91.

Tiêu chí xong (§11) đối chiếu:

- Unit test aggregator pass — **đạt** (5/5, bucket `floor(ts / N phút)` đúng
  mốc UTC 00:00; M1/M9/M20/M45 có từ GĐ0).
- TC-01 — replay 1 ngày M1 XAUUSD, dựng khung M9 — **đạt**: 1440 nến M1 →
  160 nến M9 khớp từng nến (ts/o/h/l/c/v) với file kỳ vọng tính độc lập
  bằng Python; có thêm test end-to-end ReplayProvider → Hub → M9.
- TC-10 — ngắt mạng, nối lại, vá nến thiếu — **đạt ở tầng Hub**: 3 test
  (placeholder `missing=true` + `isDataReliable=false`, sau vá
  `gapFilled=true` + event `candle:patched`, gap vá một phần thì phần còn
  lại giữ nguyên); nửa "không bắn cảnh báo trên nến thiếu" chưa kiểm chứng
  được vì alert engine là GĐ4 (xem mục 4).
- TC-11 — qua cuối tuần vàng — **đạt ở tầng Hub**: 3 test (giờ đóng/mở theo
  UTC, `alertsPaused=true` khi đóng cửa, replay fixture weekend qua Hub:
  2 khối dữ liệu + 2760 placeholder cho 46h đóng cửa).
- Độ phủ test core ≥ 80% (NFR-10) — **đạt** (94,09% lines).
- Typecheck/lint/prettier sạch — **đạt**.
- CI xanh sau khi push — xem mục 2 (lần chạy #46226721361).

Đã làm trong GĐ1:

- `packages/core/src/market-data-hub.ts` (mới): nhận tick, dựng nến M1 gốc
  theo price mode (vàng = bid, coin = last, tùy chọn mid), gộp mọi khung
  N phút qua `CandleAggregator`, vá gap bằng `history()` khi nối lại,
  đánh dấu nến thiếu dữ liệu (`missing`/`gapFilled`, lan cả lên nến gộp),
  đèn trạng thái nguồn xanh/vàng/đỏ + độ trễ ms, đồng bộ `ServerClock`
  với `provider.serverTime()` lúc start (NFR-07), `isDataReliable` /
  `alertsPaused` cho GĐ4, cờ `preloadHistory` cho replay.
- `packages/providers/src/binance.ts` (viết lại, thật): WS `@trade` cho
  tick realtime + REST `/api/v3/klines` phân trang (tối đa 1000/call) cho
  lịch sử; mirror `data-api.binance.vision` / `wss://data-stream.binance.vision`
  (CI ở Mỹ bị 451 với `api.binance.com`); reconnect exponential backoff
  1s→30s; retry 429 tôn trọng `Retry-After`; KHÔNG dùng `@kline_1m` làm
  tick (chỉ cập nhật mỗi 2s, phá NFR-01). Đã kiểm chứng endpoint thật
  bằng curl ngày 29/11/2026 (`/api/v3/time` + `/api/v3/klines` trả đúng).
- `packages/providers/src/twelvedata.ts` (viết lại, thật): REST
  `/time_series` (outputsize tối đa 5000) + `/quote` cho giờ server,
  WS `wss://ws.twelvedata.com/v1/quotes/price` với subscribe + heartbeat
  10s; key chỉ qua `ApiKeyStore`; parse datetime UTC; reconnect backoff
  như Binance. Test bằng mock (không có key thật nên chưa test live).
- `packages/providers/src/replay.ts` (nâng cấp): scheduler nối tiếp 1 timer,
  pause/resume, `simulateDisconnect`/`simulateReconnect`, đồng hồ giả
  `getSimulatedTime`, đổi tốc độ giữa chừng, chế độ `ohlcTicks`
  (4 tick/nến o/h/l/c, volume chỉ ở tick close).
- `packages/providers/src/base.ts`: `nextBackoffDelayMs` (1s, 2s, 4s… tối
  đa 30s), `HttpError`, `ApiKeyStore`, `fetchJson` (retry 429/5xx, message
  lỗi không kèm URL chứa key), `WebSocketFactory`.
- Fixtures mới: `xauusd_m1_1day.csv` (1440 nến M1, thứ Sáu 27/11/2026),
  `xauusd_m9_expected.csv` (160 nến M9, tính độc lập bằng Python),
  `xauusd_m1_weekend.csv` (240 nến, 2 khối Fri 21:00 + Sun 21:00 UTC),
  script sinh `fixtures/generate_fixtures.py` (seed cố định, tái tạo được).
  Dữ liệu là random walk mẫu, KHÔNG phải giá thật (đã ghi rõ).

## 4. Việc chưa làm / làm khác tài liệu (kèm lý do)

1. **Chưa test live vàng với key Twelve Data thật.** Chưa có key của người
   dùng; adapter đã viết đầy đủ và test bằng mock WS/REST. Cần người dùng
   cung cấp key (lưu qua Windows Credential Manager ở GĐ6 hoặc cấu hình
   app) rồi chạy thử 1 phiên live. Gói free không đủ cho production
   (xem mục 2).
2. **TC-10 nửa "không bắn cảnh báo trên nến thiếu" chưa kiểm chứng được.**
   Alert engine là GĐ4, chưa tồn tại; hiện chỉ kiểm được
   `isDataReliable=false` + `alertsPaused=true` ở tầng Hub. Kiểm lại ở GĐ4
   khi alert engine dùng các hàm này.
3. **Cửa sổ backfill Twelve Data lệch 1 phút ở biên.** `outputsize` tối đa
   5000 nên cửa sổ 5.000 phút chỉ phủ 4.999 phút + hiện tại; vẫn đạt tối
   thiểu FR-02 (5.000 nến). Chấp nhận ở GĐ1 (chi tiết ADR-0003 mục 8).
4. **Giờ đóng/mở vàng cuối tuần là quy tắc đơn giản hoá** (thứ Sáu 22:00 UTC
   → Chủ nhật 22:00 UTC). Giờ chính xác theo broker + DST tinh chỉnh sau
   khi có dữ liệu thật (ADR-0003 mục 7).
5. **Binance chưa reconnect chủ động trước giới hạn 24h/connection.**
   Hiện dựa vào `onclose` → backoff (server gửi `serverShutdown` trước
   10 phút rồi mới đóng) — đủ dùng cho GĐ1.
6. **`isDataReliable()` trả `true` khi symbol chưa `start()`.** Hành vi mặc
   định, GĐ4 cần biết khi dùng (chỉ gọi sau khi Hub đã start symbol).
7. **`onStatus` chạy async fire-and-forget** (qua emit của EventBus);
   status flapping nhanh có thể làm 2 lần `patchGaps` chạy xen kẽ — rủi ro
   thấp, chưa có test bao phủ nhánh này (nằm trong các dòng chưa cover
   của `market-data-hub.ts`).
8. **Code signing chỉ là bước placeholder** trong CI (`if: false`) — chưa có
   chứng thư + secrets, không bịa secret nào.
9. **Chưa gọi mạng thật cho vàng, chưa xử lý API key thật.** 3 adapter
   AllTick/OANDA/MT5 giữ nguyên skeleton (ném lỗi `not implemented in
Phase 0`). Công thức 15 chỉ báo chưa implement (Giai đoạn 2); engine
   cảnh báo đầy đủ chưa implement (Giai đoạn 4); backtest chỉ stub
   (Giai đoạn 5). Không hard-code key, không ghi key vào log.
10. **Làm khác tài liệu** (quyết định đã ghi ADR-0003
    `docs/adr/0003-gd1-quyet-dinh-trien-khai.md`):
    - TwelveData `subscribe()` yêu cầu `connect()` trước (key lấy bất
      đồng bộ, interface `subscribe()` là đồng bộ).
    - `connect()` không emit "connected" — chỉ WS `onopen` mới emit
      (tránh báo xanh sớm).
    - Hub có cờ `preloadHistory` (mặc định true) cho replay.
    - ReplayProvider có chế độ `ohlcTicks` (4 tick/nến) để dựng đúng OHLC.
    - Nến gộp kế thừa cờ `missing`/`gapFilled` từ nến M1 thành phần.
    - Test ReplayProvider chuyển từ `providers.test.ts` sang
      `replay.test.ts` (chi tiết hơn); `providers.test.ts` chỉ giữ test
      tổng quan.
11. **File `docs/bien-ban-ban-giao-giai-doan-0.md` bị sửa nhẹ** trong commit
    GĐ1 — chỉ là Prettier reflow bảng (nội dung không đổi). Tránh chạy
    Prettier lên file GĐ0 ở các giai đoạn sau.

## Kết luận Giai đoạn 1

Tiêu chí xong theo mục 11 đạt **đầy đủ ở phía code + test**: aggregator pass,
TC-01 M9 khớp file kỳ vọng (kiểm chứng độc lập 0/160 lệch), TC-10/TC-11 có
test ở tầng Hub, core coverage 94,09%, typecheck/lint/prettier sạch.
Phần còn lại: kiểm tra live vàng khi có key Twelve Data thật của người
dùng. Đề xuất: chuyển sang Giai đoạn 2 (15 chỉ báo theo hợp đồng
update/commit, đối chiếu TA-Lib ≤ 1e-6) khi người dùng đồng ý.
