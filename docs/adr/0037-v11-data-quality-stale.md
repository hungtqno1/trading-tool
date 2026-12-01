# ADR-0037 — V11-1: Data Quality Gate + stale detection (D-9) trong MarketDataHub

Ngày: 2026-12-01. Trạng thái: đã triển khai trên nhánh `v11-1-data-hub` (từ main `772a9db`, tag v0.1.0), chưa push, chưa mở PR, chờ R7 QC + CI Windows + kiểm tay của Founder.
Thiết kế R3: `workspace/goals/goldpulse-desktop/files/Thiet-ke-V11-1-Data-Hub-R3.md` (§0 gates đã đủ: V11-0 QC đạt, GD8 merged PR #10, L2 verified, PR #3 merged; §1.3 OANDA đã bỏ, §1.4 L2/silver).

## 1. Vấn đề

V11-0 chỉ định nghĩa type Data Quality, chưa có hàm tính và Hub chưa dùng các cờ đó để chặn gì. Hệ quả:

- Feed im lặng (mất mạng, provider chết) mà AlertEngine vẫn đánh giá trên nến cũ → có thể bắn PRE trên dữ liệu cũ (A2 điều kiện 5 chưa có).
- Không có chuẩn nào cho "dữ liệu còn tươi": mỗi nơi tự đoán, test replay không tái lập được.
- Spread vàng không có nguồn thật (OANDA đã bỏ) nhưng code cũ có thể vô tình suy spread từ OHLC.
- Silver XAG/USD chỉ lấy được qua REST (trial WS giới hạn 8 symbol, XAG rớt) — poll sai chu kỳ sẽ vỡ hạn 800 credits/ngày của Twelve Data.
- Không có dấu vết nào để backtest tái lập được (nguồn + khoảng + số nến).

## 2. Quyết định — stale detection (D-9)

- Ngưỡng stale mặc định M1 live: `max(3 × khoảng tick trung vị, 10s)`, nhân với số phút của khung (`computeStaleThresholdMs` trong `data-quality.ts`). Trung vị tính trên tối đa 20 khoảng tick gần nhất, cần ≥ 3 mẫu mới dùng (chưa đủ mẫu → 10s).
- Ngưỡng cấu hình được qua Hub opts: `staleThresholdMs` (ghi đè tuyệt đối) rồi `staleThresholdFor(symbol, timeframeMinutes)`. Không hard-code ngưỡng trong logic.
- `stale = true` khi tuổi dữ liệu (nowMs − lastTickAt) > ngưỡng; `staleDown` khi > 2× ngưỡng → `providerStatus` hiệu dụng = `"down"` (trạng thái gốc từ `status$` giữ nguyên), `alertsPaused = true`, đèn đỏ.
- `isDataReliable = false` khi stale / down / có gap chưa vá → chặn PRE (A2 điều kiện 5) + Decision Gate (TC-16). Đánh giá lazy theo mốc `nowMs` truyền vào, không dùng timer.
- Thị trường đóng cửa thì KHÔNG đánh stale (vàng nghỉ cuối tuần không có tick là bình thường). Chưa có tick nào thì chưa đánh giá được (cold-start grace, không chặn).
- Tick mới về → hết stale/staleDown ngay, đèn + providerStatus trở lại bình thường.

## 3. Quyết định — spread / bid / ask / mid

- Spread vàng = **null** trong v1.1. OANDA đã bỏ (R6 01/12), Twelve Data WS không có bid/ask trong price event (L2), AllTick K-line không có bid/ask. **KHÔNG BAO GIỜ suy spread từ OHLC.**
- Crypto có bid/ask thật qua Binance WS: thêm stream `@bookTicker` cho mỗi symbol (cùng `@trade`). `bookTicker` chỉ cập nhật bid/ask lưu trữ, KHÔNG phát tick (tránh làm nhiễu đếm ổn định của AlertEngine); bid/ask gắn kèm vào tick `@trade` kế tiếp. Tick không mang bid/ask thì giữ giá trị cũ.
- `spreadAbnormal` chỉ tính khi có ngưỡng cấu hình rõ ràng (`spreadThreshold` hoặc `atr` + `spreadAtrRatio`); chưa cấu hình (V11-4 mới cấu hình) thì luôn `false`.

## 4. Quyết định — silver polling + credit (L3)

- Silver XAG/USD poll REST mỗi **180s = 480 lần/ngày** (hằng `SILVER_POLL_INTERVAL_MS = 180_000`). **60s = 1.440/ngày bị cấm** (vỡ hạn 800/ngày); hằng cấm `SILVER_POLL_INTERVAL_FORBIDDEN_MS = 60_000` ghi rõ trong code + test.
- Hạch toán credit chỉ cho Twelve Data, theo ngày UTC (reset 00:00 UTC): WS 1 credit/symbol/lần subscribe, REST history 5/lần, REST /quote (đồng bộ giờ) 1/lần. Hub tự ghi ở `start()` (quote + history preload + ws-subscribe) và `patchGaps()`; provider khác = 0 credit đối với hạn này.
- Cảnh báo khi số dư ước tính còn ≤ 100 (mặc định, cấu hình được qua `creditWarnRemaining`): event `credit:warning` 1 lần/ngày. Vượt 800 → event `credit:exceeded` 1 lần/ngày, `silverPollingAllowed() = false` → **dừng poll silver và báo rõ, không âm thầm bỏ qua**. Số dư hiển thị ở UI (V11-3) là ước tính từ ledger này (Twelve Data không có endpoint số dư).
- **Chưa có poller silver trong app**: Hub chỉ cung cấp `silverPollDue(lastPollAtMs, nowMs)`, `silverPollingAllowed()`, `creditUsage()` — app phải đọc trước mỗi lần poll (xem §7).

## 5. Quyết định — volumeKind + contract specs + fingerprint

- `volumeKind` khai báo ở provider (`IMarketDataProvider.volumeKind?`): Binance `"exchange"` (khối lượng khớp lệnh thật), AllTick `"tick"`, OANDA `"tick"` (volume OANDA là số lượt tick), Twelve Data `"unknown"` (không có tài liệu rõ volume XAU/USD là loại gì — KHÔNG suy đoán), replay/memory-replay `"unknown"`. Provider không khai → Hub mặc định `"unknown"`. Nến preload/live/placeholder/gap-filled đều mang nhãn của provider; `CandleAggregator` giữ `volumeKind` của nến đầu tiên trong bucket.
- `volumeUnusable = true` khi: volume kind `"tick"` mà `v ≤ 0`, hoặc `"unknown"` mà feature yêu cầu khối lượng sàn thật (`requiresExchangeVolume`). Volume sàn `"exchange"` bằng 0 vẫn dùng được (phiên không giao dịch là thật). Đây là TC-26.
- Contract spec: `isContractSpecFresh` với hạn mặc định 7 ngày (`DEFAULT_CONTRACT_SPEC_MAX_AGE_MS`); `fetchedAt` ở tương lai (sai đồng hồ) → coi là KHÔNG tươi; `usableContractSpec` trả null khi hết hạn — **không bao giờ tính size từ spec cũ**. Broker spec qua EA chỉ ở GD9, không chờ.
- Fingerprint (TC-23): Hub xây 1 dòng `market_snapshots` qua `snapshotFingerprint(symbol, timeframeMinutes, nowMs)` — id `${symbol}|M${tf}|${ts}`, `quality_flags` JSON = cờ DataQuality + fingerprint (`dataSource`, `fromTs`, `toTs`, `candleCount`). `SqlJsCandleStore.saveMarketSnapshot / getMarketSnapshot / listMarketSnapshots` ghi/đọc (INSERT OR REPLACE theo id). DDL `market_snapshots` trong store là bản sao của `G1_MIGRATION.up` — test đối chiếu 2 DDL bằng `PRAGMA table_info` để không lệch cột.

## 6. Quy tắc wiring bắt buộc (bài học trong lúc làm)

`isDataReliable / alertsPaused / getSourceState / dataQuality` nhận `nowMs` tùy chọn, mặc định = wall-clock. **Mọi consumer đánh giá dữ liệu fixture/replay/demo PHẢI truyền giờ mô phỏng, nếu không dữ liệu quá khứ luôn bị coi là stale.** Đã sửa:

- `apps/desktop/src/engine/engine.ts` (2 chỗ): `ExecutionService.isReliable` và gate AlertEngine đều truyền `this.nowMs()` (live = clock, demo = giờ mô phỏng).
- `packages/alerts/src/test-harness.ts`: `HubDataGate` truyền giờ mô phỏng; thêm `ReplayHarness.setSimulatedNow(ms | null)` + `simulatedNow()` để test stale tua thời gian mà không cần tick.
- `apps/desktop/src/engine/alert-wiring.test.ts`: gate của test truyền `lastTickTs` (trước đó không truyền → PRE không bao giờ bắn, test đỏ).

## 7. Việc chưa xong / mở

1. **Poller silver chưa có trong app** (chỉ có Hub API + test). App cần: timer 180s, đọc `silverPollingAllowed()` trước mỗi lần poll, đọc `creditUsage()` để hiển thị số dư ước tính ở StatusBar (V11-3).
2. **Scanner chưa tồn tại** (chỉ có chuỗi license `"scanner.realtime"` + tài liệu) — không có gì để nối; khi làm Scanner thì đọc dữ liệu Hub, không gọi REST theo mỗi lần quét.
3. **D-5 (MTF quota) vẫn mở** — R6/R3 quyết sau.
4. **Provider thiếu spread**: vàng (Twelve Data WS, AllTick), goldApi.dev (không có OHLC), CoinGecko/Frankfurter (không bid/ask). Spread thật cho vàng chỉ có qua MarketAPI hoặc feed MT5 ở GD9.
5. `spreadAbnormal` thresholds cấu hình ở V11-4 (chưa làm).
6. Test TC-11 weekend đã cập nhật: đánh giá "mở cửa → không pause" ở mốc gần tick cuối (Chủ nhật 22:59 + 5s) thay vì thứ Hai 12:00 — từ tick cuối đến thứ Hai 12:00 là ~13h im lặng trong giờ mở cửa nên Hub đánh stale là **đúng** theo thiết kế, không phải do thị trường đóng.

## 8. Kiểm chứng (chạy thật, 2026-12-01)

- Vitest toàn bộ: **134 files, 1106/1106 test pass** (baseline 1049 + 57 test mới V11-1).
- Coverage toàn repo: **97,83% lines / 89,37% branches / 97,65% functions**; core 97,85% lines; `data-quality.ts`, `credit-ledger.ts`, `contract-specs.ts`, `sqlite-candle-store.ts`, `fixtures/v11-1-replay.ts` đạt 100% lines; `market-data-hub.ts` 97,06% lines (dòng chưa phủ là nhánh cũ: connect-throw, getSourceState symbol chưa start, patchGaps lỗi history); `binance.ts` 98,37% lines.
- Replay bắt buộc: `engine-stale.test.ts` — feed im lặng 11s → không PRE, lang về IDLE; stale > 2× ngưỡng → `alertsPaused = true`; tick trở lại → PRE + CONFIRM đúng trên cùng nến (TC-16). `data-quality.test.ts` + Hub TC-26: nến tick volume = 0 → `volumeUnusable = true`.
- Typecheck root + apps/desktop: pass. ESLint: pass. Prettier: pass trên mọi file V11-1 (file cũ chưa đúng format thì không động vào). Vite build desktop: pass (196 modules, 3,75s).
- Flake đã sửa trong lúc làm: test recovery của Hub dùng tick `base+25s` — chạy vào cuối phút thì latency > 1s làm đèn vàng thay vì xanh; đã đổi tick hồi phục về `Date.now()` và chạy lại 6 lần đều xanh.

## 9. File thay đổi (nhánh `v11-1-data-hub`, 1 commit, chưa push)

Mới: `packages/core/src/credit-ledger.ts`, `packages/core/src/snapshot-fingerprint.ts`, `packages/core/src/credit-ledger.test.ts`, `packages/core/src/snapshot-fingerprint.test.ts`, `packages/core/src/fixtures/v11-1-replay.ts`, `packages/alerts/src/engine-stale.test.ts`, `docs/adr/0037-v11-data-quality-stale.md`, `docs/bien-ban-ban-giao-v11-1.md`.
Sửa: `packages/core/src/{data-quality,market-data-hub,contract-specs,candle-aggregator,sqlite-candle-store,event-bus,index,types}.ts` + test tương ứng, `packages/providers/src/{alltick,binance,twelvedata,oanda,replay,memory-replay}.ts` + test, `packages/alerts/src/test-harness.ts`, `apps/desktop/src/engine/{engine,alert-wiring.test,gold-live-key.test}.ts`.
Không động: scoring/regime/MTF (V11-4), Decision Panel UI (V11-3), backtest cost model (V11-5), A2 PRE flip (V11-4). Không commit file untracked có sẵn (`Cargo.lock`, `fixtures/*.csv`).
