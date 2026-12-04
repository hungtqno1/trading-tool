# ADR-0053 — V11-5: Backtest nâng cao, Paper Trading, Journal, Scanner

> **Trạng thái:** bản nháp — ghi các quyết định của PR1 (bước 1–2: cost model +
> fill model, TC-21/TC-22). ADR đầy đủ (metrics K1, OOS/WF, TC-36, scanner,
> journal) bổ sung ở bước 9. Thiết kế: `Thiet-ke-V11-5-Backtest-Paper-Scanner-R3.md`.
> Nền: main `aa5d12b` (V11-4b đã merge PR #31 — C1–C4 giờ là code thật, không
> còn là hợp đồng trên giấy; thiết kế V11-5 viết trên `7bf749a` nên bảng
> §0.2 dòng "packages/decision chưa có ScoreCalculator/writer" giờ đã cũ).

## O-V11-5-7 — Vị trí của `cost-model.ts`: `packages/core` (quyết 04/12)

Thiết kế đề xuất mặc định `packages/backtest/src/cost-model.ts`, giao R4 quyết
khi review ranh giới package. Quyết định: **đặt ở `packages/core/src/cost-model.ts`**.

Lý do:

- Module phải được import bởi cả `packages/backtest` (runner §2/§3) lẫn
  `packages/execution` (paper lúc đóng lệnh §8.1, bước 6).
- `packages/execution` hiện chỉ phụ thuộc `core` + `risk`; `packages/backtest`
  phụ thuộc `core` + `alerts` + `indicators`. Đặt module ở backtest sẽ bắt
  execution phụ thuộc thêm vào backtest — đảo chiều tầng (execution là gói
  dịch vụ tầng thấp, backtest là gói phân tích tiêu thụ).
- `packages/core` đã chứa `ContractSpec` (mà `computeTradeCosts` cần) và cả
  hai consumer đều đã phụ thuộc core — không thêm cạnh phụ thuộc mới.
- `@goldpulse/backtest` re-export API cost model từ core để consumer của
  backtest vẫn import từ một chỗ (theo §11 hàng 11).

## D-3 — Thay đổi hành vi fill model so với v1.0 (có chủ ý)

### TC-21 — vào lệnh ở giá mở nến sau

- Trước (v1.0): CONFIRM tại đóng nến i → khớp tại giá đóng nến i
  (`entryPrice = p.price`, `entryTs = barTs + barMs`).
- Sau (V11-5): CONFIRM tại đóng nến i → khớp tại giá **mở nến i+1**
  (`entryPrice = open(i+1)`, `entryTs = ts(i+1)`). Không khớp ngược tại
  giá đóng nến i vì giá đó chỉ biết được sau khi nến đã đóng (dùng dữ
  liệu tương lai).
- Không có nến i+1 (tín hiệu ở nến cuối cùng) → không mở lệnh, không bịa
  giá khớp; CONFIRM vẫn đếm vào `confirmedCount`, đếm riêng vào
  `BacktestResult.unfilledCount` để báo cáo ghi "tín hiệu cuối khoảng
  chưa khớp (hết dữ liệu)".

### TC-22 — thoát lệnh đánh giá theo nến, SL trước + cờ ambiguous

- Trước (v1.0): thoát kiểm trên 4 tick mô phỏng theo thứ tự O→H→L→C —
  nến chạm cả TP (ở H) lẫn SL (ở L) thoát ở **TP** (kết quả có lợi).
- Sau (V11-5): sau khi xử lý xong 4 tick mô phỏng của 1 nến (tick vẫn
  chạy AlertEngine như cũ), lấy H/L thật của nến đã đóng để đánh giá
  thoát. BUY: `low ≤ SL` và `high ≥ TP` trong cùng 1 nến → thoát ở **SL**,
  `ambiguous = true`, `exitReason = "SL"`. Chỉ chạm SL → SL
  (`ambiguous = false`); chỉ chạm TP → TP (`ambiguous = false`). SELL
  đối xứng. `exitPrice` = mức SL/TP (đã áp chi phí §1.2),
  `exitTs` = giờ đóng nến.
- Lý do: chỉ có OHLC, không có thứ tự tick thật trong nến — mọi thứ tự
  intrabar đều là giả định. Đánh giá theo H/L của nến là trung thực nhất
  với dữ liệu đang có; khi cả 2 mức đều chạm thì giả định bất lợi nhất
  (SL) + gắn cờ để người đọc biết kết quả này không chắc chắn.
- Lệnh ambiguous vẫn tính vào win rate/PF (đã thoát ở SL nên là lệnh
  thua) nhưng được gắn cờ (`BacktestTrade.ambiguous`,
  `BacktestResult.ambiguousCount`, cột Ambiguous trong CSV + panel, dòng
  "Số lệnh mơ hồ: N").

### Báo cáo cũ giữ hành vi v1.0

- Các lần chạy backtest đã lưu trong `backtest_runs` **không tính lại**
  theo model mới. Mỗi báo cáo mới ghi `costModelVersion` + `fillModelVersion`
  (`v11.5.0`) để phân biệt với báo cáo cũ (`v1.0`).

## Phạm vi PR1 — PnL vẫn theo đơn vị giá

- Runner cũ giữ PnL theo 1 đơn vị, đơn vị giá (như v1.0). Giá vào/ra đã
  áp slippage + spread/2 qua CostModel (mặc định spread null / slippage 0 /
  fee 0 nên giá không đổi so với v1.0 khi dùng mặc định).
- PnL tiền (`pnlMoney`, `pnlR`) + fee trừ lúc đóng thuộc runner quyết định
  (§3, bước 5) và paper (§8.1, bước 6) — hai hàm thuần đã có sẵn trong
  `cost-model.ts` và đã được test ở PR1 (cross-check TC-31: 0,10 lot,
  risk 50 USD → 100 USD = 2,0R), chỉ chưa được runner cũ gọi vì runner cũ
  không có spec/volume.

## Còn bổ sung ở bước 9

Metrics K1 (§4), fingerprint/determinism TC-23 (§6), OOS/walk-forward (§5),
decision runner (§3, §3.5 PRE trong nến không mô phỏng), TC-36 parity (§7),
paper + journal (§8), scanner (§9), BacktestPanel v2 (§10.1).
