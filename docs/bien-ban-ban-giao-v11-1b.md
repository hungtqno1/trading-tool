# Biên bản bàn giao — V11-1b: Lịch sử đa khung + Warm-start + Hàng đợi credit

Ngày: 2026-12-02. Người làm: R4 (subagent). Nhánh:
`v11-1b-htf-warmstart`, head local `5c9cf48` (18 commit, từ main `e3db981` /
`90136e1`). **Chưa push, chưa mở PR** — R4 chính push + mở PR sau.
Thiết kế: `Thiet-ke-V11-1b-HTF-Warmstart-R3.md` (R3, ADR-0041 kèm theo).

## 1. Tóm tắt việc làm

Đúng thiết kế R3, theo thứ tự §9.1 (schema → kiểu → provider → Hub →
store → engine):

1. Migration v2 (`candles_htf` + `contract_specs`, version 1→2), một nguồn
   DDL duy nhất trong `sqlite-migrations.ts`; `migrateToLatest` nối vào
   `openDesktopStorage()`; **không seed preset (D-32)**.
2. `history()` mở rộng `"1m"|"1h"|"4h"|"1day"` cho 10 implementation; sửa
   công thức `outputsize` Twelve Data; chunk > 5000 nến theo
   `start_date`/`end_date`.
3. `HtfCandleStore` / `ContractSpecStore` riêng (M1-only giữ nguyên);
   `CreditQueue` token bucket 8/phút (chỉ twelvedata); `computeAtr` thuần
   trong core; `VolumeKind` thêm `"none"` (D-18).
4. Hub: tải HTF nối tiếp H1→H4→D1 (1 khung lỗi không fail start),
   warm-start từ seed (chỉ vá đuôi), `warmupStatus`/`htfCandles` (600 nến,
   TC-30), event `htf:divergence` (> 0,1×ATR, không throw), vá gap khi
   reconnect bằng `history(tf)` đúng khung.
5. Engine: live đọc store trước rồi seed Hub (`m1Count` 6000 khi M30/M45,
   còn lại 5000); demo không đọc store; persist HTF tải trực tiếp bằng
   REPLACE, persist gộp từ M1 bằng IGNORE; `saveContractSpec` validate rồi
   ghi store + Hub; prune HTF theo từng khung khi mở storage.
6. `ContractSpec` breaking change có chủ ý (bỏ `currency`, thêm
   `quoteCurrency`/`accountCurrency`/`verifiedByUser`, source thêm
   `"preset"`).

## 2. File đổi (45 file, +3273/−125 so với `90136e1`)

**Code mới:** `packages/core/src/htf-store.ts`, `contract-spec-store.ts`,
`credit-queue.ts`, `atr.ts`; `apps/desktop/src/engine/engine-warmstart-v111b.test.ts`
(test).

**Code sửa:** `packages/core/src/` — `sqlite-migrations.ts`, `data-quality.ts`,
`contract-specs.ts`, `types.ts`, `index.ts`, `market-data-hub.ts`,
`event-bus.ts`, `sqlite-candle-store.ts`; `packages/providers/src/` —
`base.ts`, `twelvedata.ts`, `binance.ts`, `alltick.ts`, `coingecko.ts`,
`frankfurter.ts`, `replay.ts`, `memory-replay.ts`, `oanda.ts`, `goldapi.ts`,
`mt5-bridge.ts`; `apps/desktop/src/engine/` — `sqlite-store.ts`, `engine.ts`.

**Test sửa/thêm:** `sqlite-migrations.test.ts`, `sqlite-candle-store.test.ts`,
`market-data-hub.test.ts`, `data-quality.test.ts`, `contract-specs.test.ts`,
`htf-store.test.ts`, `contract-spec-store.test.ts`, `credit-queue.test.ts`,
`atr.test.ts`, `twelvedata.test.ts`, `binance.test.ts`, `alltick.test.ts`,
`coingecko.test.ts`, `frankfurter.test.ts`, `replay.test.ts`,
`memory-replay.test.ts`, `base.test.ts`, `engine-live-preload.test.ts`,
`engine-demo-preload.test.ts`.

**Docs:** `docs/adr/0041-v11-1b-htf-warmstart-credit-queue.md` (mới),
`docs/bien-ban-ban-giao-v11-1b.md` (file này).

## 3. Test mới (+65, đối chiếu khớp)

Tổng: **1134 → 1199 test (+65), 139 → 144 file**.

| File test                                                     | Trước | Sau   | Mới                                |
| ------------------------------------------------------------- | ----- | ----- | ---------------------------------- |
| `htf-store.test.ts` (mới)                                     | —     | 6     | +6                                 |
| `contract-spec-store.test.ts` (mới)                           | —     | 3     | +3                                 |
| `credit-queue.test.ts` (mới)                                  | —     | 6     | +6                                 |
| `atr.test.ts` (mới)                                           | —     | 4     | +4                                 |
| `engine-warmstart-v111b.test.ts` (mới)                        | —     | 1     | +1                                 |
| `sqlite-candle-store.test.ts`                                 | 16    | 26    | +10                                |
| `sqlite-migrations.test.ts`                                   | 9     | 14    | +5                                 |
| `market-data-hub.test.ts`                                     | 37    | 50    | +13                                |
| `contract-specs.test.ts`                                      | 10    | 11    | +1                                 |
| `twelvedata.test.ts`                                          | 15    | 20    | +5                                 |
| `binance.test.ts`                                             | 10    | 11    | +1                                 |
| `alltick.test.ts`                                             | 13    | 15    | +2                                 |
| `coingecko.test.ts`                                           | 9     | 10    | +1                                 |
| `frankfurter.test.ts`                                         | 9     | 11    | +2                                 |
| `replay.test.ts`                                              | 13    | 14    | +1                                 |
| `memory-replay.test.ts`                                       | 6     | 7     | +1                                 |
| `base.test.ts`                                                | 9     | 13    | +4                                 |
| `data-quality.test.ts`                                        | 22    | 22    | 0 (sửa 2 test có sẵn cho `"none"`) |
| `engine-live-preload.test.ts` / `engine-demo-preload.test.ts` | 1 / 1 | 1 / 1 | 0 (sửa assertion, xem §4)          |

**TC-30 pass** (trong `market-data-hub.test.ts`): seed 600 nến H1 →
`ready: true`, EMA200 tính được (tính inline, core không import
indicators); 599 → `ready: false`; khung lỗi → `failed: true`.

## 4. Test cũ sửa theo §9.3.4 (nhóm đổi có chủ ý — liệt kê đủ)

- `history()` mở rộng: `FakeProvider.historyCalls` nay ghi thêm `tf`; 3 test
  HOTFIX #2 chỉ đếm gọi M1 (start() nay gọi thêm H1/H4/D1); test credit L3
  3→6 credits (quote 1 + M1 1 + HTF 3 + WS 1 — khớp phụ lục thiết kế);
  2 test Frankfurter `"1m"`→`"1day"` (Frankfurter chỉ D1, xem ADR §3.5);
  assertion opts `hub.start` ở `engine-live-preload` /
  `engine-demo-preload` theo shape mới (`m1Count` + `seededM1`/`seededHtf`;
  demo seed `undefined`).
- `ContractSpec` bỏ `currency`: fixture `contract-specs.test.ts` +
  `market-data-hub.test.ts:983` sang shape mới; thêm test từ chối object
  còn trường `currency` cũ.
- `data-quality.test.ts`: `VOLUME_KINDS` 3→4 giá trị, label `"none"` =
  "Không có volume", `isVolumeValueUsable("none", …)` = false.
- `sqlite-migrations.test.ts`: kỳ vọng version 2, 9 bảng, applied 2 migration.
- Ngoài 2 nhóm trên, **không sửa test cũ nào để cho qua**.

## 5. Kiểm chứng (số thật)

- Full suite lần 1: **1198/1199** (1 fail = assertion demo-preload do đổi
  shape opts — đã sửa, pass riêng). Full suite lần 2 (cuối, sau mọi
  commit): **1199/1199, 144 file, 113,30s**. Không fail ở file flaky đã
  biết trong cả 2 lần chạy (R6 đã quyết điều tra flaky sau 04/12, không
  chạm ở đây).
- File đích V11-1b chạy riêng: **246/246 pass**.
- Coverage (`vitest run --coverage`, chỉ `packages/*/src` — apps/desktop
  không nằm trong include): **All files 97,94% lines / 89,65% branches /
  97,88% functions** (baseline main 97,89 / 89,64 / 97,72). Mọi file
  mới/sửa ≥ 90% lines (thấp nhất trong nhóm đổi: `mt5-bridge.ts` 92,85%,
  `oanda.ts` 92,95% — chỉ đổi chữ ký).
- Typecheck root + desktop sạch; ESLint sạch (file đổi); Prettier sạch
  (file đổi; lưu ý: base có sẵn vài chỗ lệch Prettier ngoài phạm vi này,
  `--write` chỉ chạm dòng của V11-1b); Vite build từ `apps/desktop` pass
  **7,08s**.

## 6. O-V11-1b-2 / O-V11-1b-3

- **O-V11-1b-2 — ĐÃ XÁC MINH** (tài liệu AllTick chính thức): kline_type
  5=1h, 7=4h, 8=daily; tối đa 500 nến/call → 600 nến HTF = 2 calls.
  Nguồn trong ADR-0041 §4.
- **O-V11-1b-3 — CHƯA XÁC MINH LIVE**: hook đọc header `api-credits-used`
  đã code theo giao thức R7 §3.3 (null khi không có/không parse được, không
  bịa). R4 không có key Twelve Data, không hỏi Founder lấy key. Xác minh
  live để vào lần đo M7 sau merge (cần key live do Founder cấp như L2).
  Nếu live không có header → M7 ledger-only + ghi chú.

## 7. Lệch khỏi thiết kế (đủ 8 mục, chi tiết + lý do trong ADR-0041 §3)

1. Adapter `SqlJsHtfStore`/`SqlJsContractSpecStore` (TS cấm 1 class
   implement 2 interface trùng tên method khác chữ ký).
2. Twelve Data chunk > 5000 dùng `start_date`/`end_date`; hệ quả: ledger
   đếm lần gọi `history()`, M30/M45 thiếu 1 credit so với thực tế — R7
   cộng 1/symbol M30/M45 khi đối chiếu M7.
3. `patchGaps` nay chèn nến vào lỗ seed (trước đây chỉ thay placeholder
   `missing` nên lỗ seed không bao giờ được vá).
4. `saveIfAbsent` thêm vào `HtfCandleStore` (thể hiện phân biệt
   IGNORE/REPLACE của §4.3).
5. Frankfurter `"1m"` cũng throw (trả nến ngày gắn nhãn M1 là ghi nhãn sai).
6. `filterWeekendFillerCandles` là no-op với nến HTF.
7. Core không có kênh log (seed-drop/divergence chỉ qua test/event).
8. Bucket đầu có thể rơi khỏi `[from, to]` (CoinGecko/Binance/AllTick) →
   lần tải đầu có thể trả 599 thay vì 600 nến.

## 8. Giới hạn còn tồn (cho R6/R7)

- M7 chưa đo live; **D-5 vẫn mở**. M1–M7 đo lại sau merge (R4 chạy, R7
  đối chiếu).
- Warm-start + migration chưa kiểm trên DB thật của Founder (chỉ DB mô
  phỏng v0.1.0 trong test).
- Chưa có: Decision Engine dùng HTF, Scanner, form contract-spec, Binance
  auto-fetch (V11-4b); A2/PRE (V11-4a); D-2 (V11-4b).
- D-32 đã giữ: không seed preset mẫu ở đâu trong nhánh.

## 9. Ghi chú môi trường (để R4 chính biết)

- `/tmp` là tmpfs 512MB, đã bị dọn sạch 1 lần trong ngày (02/12): worktree
  `/tmp/goldpulse-v111b` từng biến mất cùng mọi sửa chưa commit; đã dựng
  lại từ nhánh `v11-1b-htf-warmstart` trong repo chính và **commit ngay sau
  mỗi bước xong** kể từ đó. Hiện nhánh có 18 commit local, cây sạch
  (`git status` trống). Nếu worktree biến mất lần nữa: dựng lại bằng
  `git worktree add /tmp/goldpulse-v111b v11-1b-htf-warmstart` từ
  `~/workspace/goldpulse` rồi `pnpm install`, không làm lại từ đầu.

## 10. Việc tiếp theo (R4 chính)

1. Push nhánh + mở draft PR (base main, merge commit, không squash/rebase).
2. R7 QC + CI xanh → R6 quyết merge (theo cổng ra §9.3).
3. Sau merge: R4 chạy đo M1–M7 theo runbook §6.3 (cần key live của Founder
   cho M7); Founder kiểm tay warm-start + migration trên máy thật.
