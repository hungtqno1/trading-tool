# ADR-0038 — V12-04: Sửa hằng số credit history /time_series 5 → 1

Ngày: 2026-12-02. Trạng thái: đã triển khai trên nhánh `hotfix/credit-history-1` (từ main `dcc0ddd`), chưa push, chưa mở PR, chờ R7 QC + CI Windows.
Phát hiện: R7 (V12-R7-01) — đã xác minh theo tài liệu chính thức Twelve Data. R6 cho sửa ngay (không phải tính năng v1.2).

## 1. Vấn đề

`packages/core/src/credit-ledger.ts` đặt `REST_HISTORY_CREDITS_PER_CALL = 5`.
Giá trị này là của endpoint `/time_series/cross` (5 credits/request), nhưng
provider Twelve Data của app chỉ gọi `/time_series` (`packages/providers/src/twelvedata.ts:169`),
theo tài liệu chính thức Twelve Data (twelvedata.com/docs/market-data) có giá
**1 credit/symbol** (cùng nguồn: `/quote` = 1/symbol; bài hỗ trợ "Credits" xác
nhận `/time_series` cho 3 symbol = 3 credits).

Hậu quả: ledger ghi quá 5 lần chi phí history thật. `Hub.start()` thật tốn
3 credits (quote 1 + history 1 + WS subscribe 1) nhưng ledger ghi 7. Mọi ước
tính số dư / cảnh báo gần hạn / dừng poll silver đều lệch sớm. Phép đo M1–M7
của V12-R4-01 đối chiếu ledger với header `api-credits-used` cũng không khớp
được nếu đo bằng ledger sai.

## 2. Quyết định

- `REST_HISTORY_CREDITS_PER_CALL`: **5 → 1**, kèm chú thích nguồn chính thức
  trong code (số 5 là của `/time_series/cross`, provider không dùng).
- Không đổi gì khác: WS 1 credit/symbol, /quote 1/lần, hạn 800/ngày UTC,
  ngưỡng cảnh báo còn ≤ 100, logic warning/exceeded giữ nguyên.
- ADR-0037 §4 và biên bản bàn giao V11-1 §1/§3 ghi giá trị cũ (5 / 7) là hồ
  sơ lịch sử của V11-1 — không sửa lại, bản sửa này (V12-04) là đính chính.
  R7 đã đính chính tương tự vào báo cáo QC V11-1 §9; phán quyết V11-1
  (100/100) giữ nguyên vì đó là lỗi giá trị hằng số so với API thật, không
  phải lỗi triển khai.

## 3. Test

- Test pin mới trong `credit-ledger.test.ts` (V12-04): hằng số = 1 và
  `creditCost("twelvedata", "history")` = 1, kèm lý do trong tên test.
- Test `creditCost` cũ đổi tên "history 5/lan" → "history 1/lan".
- Test Hub L3 (`market-data-hub.test.ts`): `start()` ghi 3 (không phải 7);
  warning bắn ở used 700 (còn 100); exceeded ở used 800 (không phải 802).
  Các vòng lặp ghi credit điều chỉnh theo bước 1 credit/lần (697 + 100 lần
  thay vì 140 + 19 lần); các mốc biên (warning 1 lần/ngày, exceeded 1 lần/
  ngày, dừng poll silver) giữ nguyên ý định test.

## 4. Kiểm chứng (chạy thật trong worktree, 2026-12-02)

- Test credit (`credit-ledger.test.ts` + phần credit của `market-data-hub.test.ts`): 2 file, 49 test pass.
- Vitest toàn bộ + coverage: **134 file, 1107/1107 test pass** (1106 baseline V11-1 + 1 test pin mới); coverage Lines 97.83% | Branches 89.37% | Functions 97.65% (bằng đúng baseline V11-1).
- Typecheck root + apps/desktop: pass. ESLint: pass. Prettier: pass trên mọi file đổi. Vite build: pass (built in 5.21s).
