# Biên bản bàn giao — V11-3: poller bạc + sửa L-06 + ledger SQLite + Decision Panel

- **Ngày:** 2026-12-02
- **Người làm:** R4 (AI Developer)
- **Nhánh:** `v11-3-decision-panel` (worktree `~/workspace/goldpulse-v113`), nền origin/main `69650fa`
- **Thiết kế:** R3 `Thiet-ke-V11-3-Decision-Panel-R3.md` (331 dòng) + memo từ ngữ R5 `R5_V12_Tu_ngu_v1.2_2026-12-02.md` + báo cáo đo M1–M6
- **Trạng thái:** Code + test + docs xong. **Chưa push, chưa mở PR** (R4 push sau khi kiểm độc lập, như V11-1b). Chờ R7 QC → R6 quyết merge.
- **Head commit:** xem `git log` (commit cuối trước khi bàn giao).

## 1. Đã làm (đúng phạm vi 3 phần)

**(A) Nối poller bạc — D-33 (§1):** `TwelveDataProvider.latestQuote()` qua `/quote`; `Hub.ingestTick()` công khai (tước `volume` ở tầng Hub); `pollSilver()` trên timer 1s với đúng thứ tự 8 gate; 401/403 dừng hẳn + note "key lỗi", 429/mạng/tick lỗi cooldown 30s; chỉ ghi ledger khi poll thành công; `staleThresholdFor` XAGUSD = 540s; nhập key mới reset cờ key-lỗi để poll thử lại.

**(B) Sửa L-06 — D-34 (§2) + ledger SQLite — L-07/D-43 (§3):** `onStatus` ghi ws-subscribe khi `reconnecting → connected` (connect đầu không ghi, tránh trùng; Binance ghi 0). Migration v3 (`LATEST` 2→3, bảng `credit_usage_daily`, down chỉ drop bảng này); `CreditUsageStore` + `InMemoryCreditUsageStore` + `SwitchableCreditUsageStore`; `SqlJsCandleStore` load/save/prune/clear credit usage; `DesktopStorage.creditUsage`; prune 30 ngày ở `openDesktopStorage()`.

**(C) Decision Panel UI (§4):** Không thêm tab thứ 7 — panel là mục trên cùng của tab "Luồng tín hiệu" đổi tên "Quyết định" (`panel.decision`); `buildDecisionPanelView()` (caller đầu tiên của `snapshotFingerprint`); `DecisionPanel.tsx` chỉ đọc store; hiện WAIT + dữ liệu thật (chất lượng dữ liệu, warm-up, credit, rủi ro GD8, thông số hợp đồng, cảnh báo điều kiện); từ ngữ R5 nguyên văn theo §4.4; class `gp-notif--decision` vàng / `gp-notif--condition` xanh cho popup trong app.

**Ngoài phạm vi — KHÔNG làm:** Decision Engine (V11-4b); máy PRE/CONFIRM/CANCEL (V11-4a); Scanner (V11-5); P1 (V11-3b); sửa M-01 (V11-4b); sửa D-2 (V11-4b); D-5.

## 2. Kiểm chứng (số thật)

| Kiểm tra                                             | Kết quả                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full suite lần 1                                     | **153 file, 1287/1287 pass** (95,37s). Baseline 69650fa: 1231 test → **+56 test mới**                                                                                                                                                                                                                                                                                                                                                                 |
| Full suite lần 2                                     | 1286/1287 — 1 fail là test flaky đã biết (xem §3)                                                                                                                                                                                                                                                                                                                                                                                                     |
| Full suite lần 3 (sau fix typecheck + prettier)      | 1286/1287 — cùng 1 fail flaky đó                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Test V11-3 chạy riêng (8 file)                       | **59/59 pass**                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Coverage toàn bộ (`vitest run --coverage`)           | **1287/1287 pass**; tổng 98% lines / 90,03% branches / 97,96% funcs. File đổi: `credit-ledger.ts` 100%, `market-data-hub.ts` 97,09%, `sqlite-candle-store.ts` 100%, `sqlite-migrations.ts` 100%, `twelvedata.ts` 98,2%, `types.ts` 100% (đều ≥ 90% lines). Config coverage chỉ đo `packages/*` — phần desktop (engine/DecisionPanel/store) không có số % coverage, được bao bởi 59 test đích danh (poll 10, panel-demo 5, render 5, prune 1, core 34) |
| Typecheck root (`pnpm typecheck`)                    | Sạch                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Typecheck desktop (`apps/desktop`, `pnpm typecheck`) | Sạch                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ESLint (`pnpm lint`)                                 | Sạch                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Prettier (file đổi)                                  | Sạch                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Vite build (trong `apps/desktop`)                    | Pass, 12,31s (cảnh báo chunk > 500 kB có từ trước)                                                                                                                                                                                                                                                                                                                                                                                                    |

## 3. Test mới (56 test)

- `packages/core/src/v11-3-credit-ledger-store.test.ts` (11): `CreditUsageStore` + `SwitchableCreditUsageStore` (chuyển sang SQLite cộng dồn lấy max, `isDurable`).
- `packages/core/src/v11-3-ingest-tick-l06.test.ts` (7): `ingestTick` tước volume; L-06 ghi reconnect, không ghi connect đầu, Binance ghi 0.
- `packages/core/src/v11-3-sqlite-credit-usage.test.ts` (6): `SqlJsCreditUsageStore` load/save/prune/clear + DDL đúng thiết kế.
- `packages/core/src/sqlite-migrations.test.ts` (+2 ròng): cập nhật LATEST 2→3, 10 bảng, down 3→2 chỉ drop bảng credit + describe V3 mới.
- `packages/providers/src/twelvedata-latest-quote.test.ts` (9): parse close/bid/ask/timestamp/datetime, lỗi 401/429, thiếu close/timestamp → throw.
- `apps/desktop/src/engine/engine-v11-3-poll-silver.test.ts` (10): market đóng/mở, poll lần đầu + ledger +1, chưa đủ 180s, lỗi mạng + cooldown 30s, in-flight không chồng, 401 dừng hẳn + panel báo key lỗi, nhập key mới poll lại, chưa chạy thì không poll, vượt hạn 800 dừng poll, stale bạc 540s.
- `apps/desktop/src/engine/engine-v11-3-panel-demo.test.ts` (5): `buildDecisionPanelView` trên dữ liệu demo thật (WAIT, chất lượng + fingerprint + warm-up, volume, credit, rủi ro, spec, cảnh báo điều kiện).
- `apps/desktop/src/components/decision-panel.test.ts` (5): render WAIT + từ ngữ R5 nguyên văn vi+en, không có token BUY/SELL/Trade Plan/điểm số dạng số, i18n đủ vi+en, tab "Quyết định" đủ 6 tab không còn "Luồng tín hiệu".
- `apps/desktop/src/engine/sqlite-store.test.ts` (+1): prune credit usage giữ hôm nay + 29 ngày trước (ngày 30 và 35 bị xóa, ngày 29/5/0 giữ lại).

**Test cũ không sửa để cho qua**, trừ `sqlite-migrations.test.ts` (hành vi đổi có chủ ý, liệt kê ở trên).

**Fail duy nhất trong 2/3 lần chạy full suite — KHÔNG phải V11-3:** `packages/indicators/src/series.test.ts` > "advance 1 nen moi nhanh" — ngưỡng thời gian 62,2ms so với 50ms khi chạy song song (không lỗi assertion logic). Đây là test flaky đã biết (R6: điều tra riêng SAU 04/12, không đụng vào lúc này). Chạy riêng file này: **10/10 pass**.

## 4. Lệch khỏi thiết kế (chi tiết ở ADR-0045 §3)

1. Số ADR là **0045**, không phải 0042 như thiết kế ghi (0042 = B38, 0043 = B39, 0044 = B31; D-45 chốt).
2. "L-01-mem" trong thiết kế = **L-07** (D-44).
3. `buildDecisionPanelView()` trả view không-null (trạng thái trống trung thực) thay vì `| null`.
4. Tick không hợp lệ dùng cooldown 30s (thiết kế không định backoff).
5. `ingestTick` tước `volume` ở tầng Hub (phòng thủ, vì volume /quote là tích lũy ngày).
6. Thêm `SwitchableCreditUsageStore` + trường `DesktopStorage.creditUsage` (theo mẫu htf/contractSpecs).
7. Đọc test §5.2 về "điểm số": cấm token trình bày (`BUY`/`SELL`/`Trade Plan`/`81,2`/`/100`), không cấm từ trong dòng WAIT nguyên văn (dạng phủ định).
8. O-V11-3-1 chưa xác minh live (xem §5).

## 5. Điểm mở còn tồn (làm sau merge, không làm trong lát này)

- **O-V11-3-1:** tên trường response /quote — xác minh live ở M7 với key live của Founder (R6 đã hỏi).
- **O-V11-3-2:** từ ngữ R5 là bản nháp — chờ Founder phê duyệt; nếu Founder sửa, cập nhật ở V11-4a.
- **D-5** vẫn mở — chỉ đóng khi M7 đối chiếu live khớp.
- **M4 đo lại (kỳ vọng 20 lần/giờ) và K-U vòng 1** làm SAU merge (K-U vòng 1 chỉ đo K-U1 / một phần K-U2 / K-U7).

## 6. Ghi chú cho R7 QC / R6

- File đổi: 24 file (+2846/−56 so với 69650fa) + file ADR-0045 này. `git diff --stat 69650fa HEAD` để xem đủ.
- Rủi ro cần soi: `pollSilver()` (8 gate + 401/cooldown), `ingestTick` tước volume, migration v3 + `SwitchableCreditUsageStore`, `buildDecisionPanelView` (view-model đầu tiên dùng `snapshotFingerprint`), từ ngữ R5 nguyên văn trong `DecisionPanel.tsx` + `i18n.ts`.
- Không có thay đổi nào về hành vi cũ ngoài: migration LATEST 2→3 (DB cũ tự migrate lên v3 khi mở app), tab đổi tên "Luồng tín hiệu" → "Quyết định", `panel.signals` key đã xóa.
