# Biên bản bàn giao — V11-1: Data Hub (Data Quality Gate + stale detection, D-9)

Ngày: 2026-12-01 · Nhánh: `v11-1-data-hub` · ADR: `docs/adr/0037-v11-data-quality-stale.md`
· Baseline: main `772a9db` (tag v0.1.0, 1049 test) · Task: V11-R4-03 (founder GO 19:58, R6 xác nhận start 21:42)
· Thiết kế R3: `workspace/goals/goldpulse-desktop/files/Thiet-ke-V11-1-Data-Hub-R3.md` (gates đủ: V11-0 QC đạt, GD8 merged PR #10, L2 verified, PR #3 merged)

## 1. Phạm vi V11-1 (đã làm — chỉ chừng này)

- **Data Quality Gate**: hoàn thiện `packages/core/src/data-quality.ts` (`median`, `computeStaleThresholdMs`, `computeDataQuality`) và nối gate vào `market-data-hub.ts` (`dataQuality()`, `isDataReliable()`, `alertsPaused()`, `getSourceState()`).
- **Stale detection (D-9)**: ngưỡng `max(3 × trung vị khoảng tick, 10s)` M1, nhân theo khung, cấu hình được qua `staleThresholdMs` / `staleThresholdFor`; stale > ngưỡng, provider "down" (hiệu dụng) > 2× ngưỡng; thị trường đóng cửa thì không đánh stale; chưa có tick thì cold-start grace.
- **Spread/bid/ask/mid**: vàng = null (không suy từ OHLC); crypto có bid/ask thật qua Binance `@bookTicker` (chỉ lưu trữ, không phát tick).
- **Live + quota**: cold start fetch theo TF, SQLite, gộp local, live WS; credit Twelve Data (WS 1, history 5, quote 1; hạn 800/ngày UTC); cảnh báo còn ≤ 100, vượt hạn thì dừng poll silver; silver poll 180s (60s bị cấm).
- **volumeKind theo provider**: Binance `"exchange"`, AllTick `"tick"`, OANDA `"tick"`, Twelve Data `"unknown"`, replay `"unknown"`; nến preload/live/placeholder đều mang nhãn; `volumeUnusable` cho TC-26.
- **Contract specs**: tươi 7 ngày mặc định, hết hạn thì không dùng tính size; `fetchedAt` tương lai → không tươi.
- **Fingerprint (TC-23)**: `snapshotFingerprint()` + `SqlJsCandleStore.save/get/listMarketSnapshots`, DDL đối chiếu với `G1_MIGRATION`.
- **Wiring bắt buộc**: mọi consumer `isDataReliable` đánh giá dữ liệu fixture/demo phải truyền giờ mô phỏng — đã sửa app adapter (2 chỗ), `HubDataGate` + `ReplayHarness.setSimulatedNow`, và gate của test `alert-wiring`.
- **Test + fixture**: `packages/core/src/fixtures/v11-1-replay.ts` (`staleFeedTicks`, `zeroVolumeCandles`); test mới `credit-ledger`, `snapshot-fingerprint`, `engine-stale` (replay TC-16) + mở rộng test Hub/data-quality/contract-specs/aggregator/sqlite-store/provider.

## 2. Không làm trong V11-1 (ghi rõ để không ngộ nhận)

- Không scoring/regime/MTF (V11-4), không Decision Panel UI (V11-3), không backtest cost model (V11-5), không A2 PRE flip (V11-4).
- Không poller silver trong app (chỉ có Hub API — xem §5).
- Không Scanner (chưa tồn tại), không đổi giá (Q2 vẫn mở), không động `packages/indicators` hay file AI.
- Không sửa logic licensing, không đặt lệnh thật (v1.x chỉ phân tích + cảnh báo).

## 3. Kết quả kiểm chứng (chạy thật, ngày 2026-12-01)

- **Vitest toàn bộ: 134 files, 1106/1106 test pass** (baseline 1049 + 57 test mới).
- **Coverage toàn repo: 97,83% lines / 89,37% branches / 97,65% functions**; core 97,85% lines. File mới đạt 100% lines: `data-quality.ts`, `credit-ledger.ts`, `contract-specs.ts`, `sqlite-candle-store.ts`, `fixtures/v11-1-replay.ts`. `market-data-hub.ts` 97,06% lines; `snapshot-fingerprint.ts` 96,55%; `binance.ts` 98,37%; `test-harness.ts` 98,92%.
- **Replay bắt buộc (TC-16)**: `packages/alerts/src/engine-stale.test.ts` — feed im lặng 11s → không PRE, lang về IDLE; stale > 2× ngưỡng → `alertsPaused = true`, vẫn chặn PRE; tick trở lại → PRE + CONFIRM đúng trên cùng nến M5 12:00. Test đối chứng (feed chạy liên tục) → PRE đúng hẹn.
- **TC-26**: nến tick volume = 0 → `volumeUnusable = true` (cả mức `computeDataQuality` lẫn mức Hub `dataQuality`); volume sàn = 0 vẫn dùng được.
- **TC-23**: `snapshotFingerprint` cho id `XAUUSD|M1|<ts>`, spread + `quality_flags` giải mã được (`dataSource`/`fromTs`/`toTs`/`candleCount`); SQLite save/get/list + đối chiếu DDL với G1 đều xanh.
- **Credit (L3)**: `start()` ghi quote 1 + history 5 + ws 1 = 7; warning bắn 1 lần/ngày ở used 702 (còn 98); exceeded ở 802 → `silverPollingAllowed = false`; provider khác Twelve Data không tính credit.
- Typecheck root + apps/desktop: pass. ESLint: pass. Prettier: pass trên mọi file V11-1. Vite build desktop: pass (196 modules, 3,75s).

## 4. Hành vi đã kiểm chứng bằng test (đọc code + test)

- Stale chặn PRE qua `isDataReliable = false` (không qua `alertsPaused` — stale thường chưa đủ 2× ngưỡng nên `paused` vẫn false; chặn xảy ra ở `gateBlocked` → `resetSilent` về IDLE, không phát Cancel).
- Recovery: tick mới về → hết stale, đèn xanh, provider "connected", `alertsPaused = false`.
- Thị trường đóng (thứ 7) → không đánh stale dù không có tick cả phút.
- Ngưỡng động: tick cách 5s → ngưỡng 15s; cấu hình `staleThresholdMs: 60_000` ghi đè → 11s chưa stale.
- Spread: có bid/ask → `spread = ask − bid`, `mid` đúng; tick không có bid/ask → `bid/ask/mid/spread = null`.
- Binance `@bookTicker`: không phát tick, chỉ lưu bid/ask; trade kế tiếp kèm đúng bid/ask; bookTicker sai số thì giữ giá trị cũ.
- Contract spec hết hạn (8 ngày) → `usableContractSpec = null`; spec tươi → dùng được.

## 5. Việc chưa xong / cần làm tiếp (như C4 của GD7)

1. **Poller silver trong app** (chưa có): timer 180s, trước mỗi lần poll đọc `hub.silverPollingAllowed()`; `creditUsage()` để hiển thị số dư ước tính ở StatusBar (V11-3). Không poll khi đã vượt hạn.
2. **Scanner** (chưa tồn tại): khi làm thì đọc dữ liệu Hub, không gọi REST theo mỗi lần quét.
3. **D-5 (MTF quota)** vẫn mở — chờ R6/R3 quyết.
4. **Spread vàng thật** chỉ có qua MarketAPI hoặc feed MT5 ở GD9 (Twelve Data WS + AllTick đều không có bid/ask).
5. `spreadAbnormal` thresholds cấu hình ở V11-4.
6. **Founder kiểm tay trên Windows thật** (bản .msi sau khi merge + release v0.2.0 ngày 04/12): feed im lặng > 10s → không có PRE mới (đèn nguồn chuyển đỏ sau > 20s); tick trở lại → cảnh báo hoạt động lại; StatusBar hiển thị trạng thái nguồn (V11-3 mới có số dư credit).
7. R7 QC lại bản này trước khi merge (chuẩn ≥ 80/100, 0 Critical) + CI Windows xanh.

## 6. Sửa lỗi tìm được trong lúc làm (không có trong thiết kế)

- **Test `alert-wiring` đỏ sau khi thêm stale**: gate của test gọi `isDataReliable` không truyền `nowMs` nên wall-clock làm dữ liệu fixture 2026-11-30 luôn stale → PRE không bao giờ bắn. Đã sửa gate truyền `lastTickTs` (cùng pattern với `HubDataGate` + app adapter). Quy tắc ghi ở ADR-0037 §6.
- **Test TC-11 weekend đỏ**: đánh giá `alertsPaused` ở thứ Hai 12:00 trong khi tick cuối là Chủ nhật 22:59 — 13h im lặng trong giờ mở cửa là stale đúng theo thiết kế. Đã đổi mốc đánh giá về gần tick cuối (Chủ nhật 22:59 + 5s), giữ nguyên ý định test (mở cửa → không pause).
- **Flake test recovery của Hub**: tick hồi phục ở `base+25s` — chạy vào cuối phút thì latency > 1s làm đèn vàng thay vì xanh. Đã đổi tick hồi phục về `Date.now()`, chạy lại 6 lần đều xanh.
- **Test `toEqual` history ở 5 chỗ** (binance/alltick/twelvedata/oanda providers + app `gold-live-key`): nến giờ mang thêm `volumeKind` → đã cập nhật expected, không đổi logic provider.
- **Ba lỗi typecheck trong test mới**: `VolumeKind` import sai nguồn (`./types.js` → `./data-quality.js`), `FakeTwelveProvider.id` override literal `"fake"`, `dataQuality()` có thể null. Đã sửa, typecheck root + desktop đều pass.
