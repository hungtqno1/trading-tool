# ADR-0056 — TPO: Trade Plan Overlay (nhãn MUA/BÁN, đường Entry/SL/TP1–TP3, dấu ★ chạm mức, bảng tỷ lệ chạm mức)

> **Trạng thái:** ĐÃ CODE (R6 giao 08/12 ~12:31, sau Release v1.2.0 đã đăng +
> kiểm chứng xong, R7 QC release ĐẠT 100/100). Nền: main `8437cc5c`
> (merge PR #48, version 1.2.0). Nhánh: `tpo-trade-plan-overlay`.
> Thiết kế: `files/Thiet-ke-TPO-Trade-Plan-Overlay-R3.md` (R3, 38 KB).
> **Không thuộc slice này:** F4 EMA ribbon (§8 mục 14, TPO-14) — làm sau
> mục 1–3, merge riêng.

## Bối cảnh

Founder gửi video TradingView XAUUSD với indicator "HUNTER V3 PREMIUM"
(panel ghi V3, không phải V5): nhãn MUA/BÁN, đường Entry/SL/TP1/TP2/TP3,
dấu ★ chạm mức, bảng thống kê WIN RATE. R3 đánh giá (file
`Danh-gia-Hunter-Overlay-R3.md`): indicator đóng mã nguồn, độ tin cậy
KHÔNG kiểm chứng được (logic black-box, đếm win-rate in-sample, repaint
chưa biết); TP cố định $5/mức, SL cố định $10 (TP1 = 0,5R); EV all-in ở
TP1 ≈ hòa vốn sau spread. Founder chốt 08/12 ~10:52: xây 100% tính năng
nhìn thấy được trên Decision Engine đã kiểm chứng của GoldPulse, KHÔNG
clone logic tín hiệu HUNTER; bỏ F5 (vùng trung lập — Gate + hysteresis
tương đương).

## Quyết định đã chốt (R6, 08/12 ~12:31 — D-TPO-01..09)

| Mã       | Quyết định                                                                                                                                                                                                                                           |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-TPO-01 | TP3 = entry ± 3×(TP1 − entry); writer tính cùng lúc với TP2; R:R không đổi (vẫn theo TP1).                                                                                                                                                           |
| D-TPO-02 | Chạm chỉ trên nến đóng; râu nến tính là chạm (high/low của nến đóng).                                                                                                                                                                                |
| D-TPO-03 | SL-first: một nến chạm cả SL và TP → chỉ ghi SL, `ambiguous = true`.                                                                                                                                                                                 |
| D-TPO-04 | Vòng đời overlay tách khỏi expiry: expiry chỉ làm mờ Entry (50%) + nhãn "hết hạn"; overlay theo dõi tới SL/TP3/CANCEL/CONFIRM mới. Panel Decision vẫn ẩn Trade Plan sau expiry (hai bề mặt khác nhau — panel nói tính khả thi, overlay nói kết quả). |
| D-TPO-05 | Bảng thống kê: mẫu = 100 kế hoạch CONFIRM gần nhất (cửa sổ đọc 90 ngày); TOTAL = số kế hoạch đã phân định lần chạm đầu (TP1 hoặc SL); % ẩn khi TOTAL < 10.                                                                                           |
| D-TPO-06 | Kết quả chốt ở lần chạm đầu (TP1 hoặc SL). CANCEL/CONFIRM mới sau đó không đổi kết quả. Kế hoạch bị hủy/thay thế trước khi chạm gì → loại khỏi TOTAL, đếm vào "Đã hủy".                                                                              |
| D-TPO-07 | Không đổi ScoreCalculator/Gate/Regime/MTF; fill/backtest không đổi (chỉ thêm `tp3` vào fixture/mirror).                                                                                                                                              |
| D-TPO-08 | Bảng ghi "TỶ LỆ CHẠM MỨC", không bao giờ "WIN RATE" / "tỷ lệ thắng" / "xác suất thắng".                                                                                                                                                              |
| D-TPO-09 | Overlay + stats là Free.                                                                                                                                                                                                                             |

## Cách làm

- **TP3** (`packages/decision/src/trade-plan.ts`): writer tính
  `tp3 = entry ± 3×|TP1 − entry|` cùng lúc TP2 (TP1 fallback → TP3 =
  entry ± 6×ATR tự động). `TradePlan.tp3: number`; `isValidTradePlan`
  kiểm tp3 hữu hạn.
- **Detector thuần** (`plan-hit-detector.ts`): BUY chạm TP khi
  high ≥ TP, chạm SL khi low ≤ SL (SELL đối xứng); một nến chạm nhiều
  mức TP → ghi đủ theo thứ tự TP1→TP2→TP3; SL+TP cùng nến → chỉ SL +
  `ambiguous: true`; `hitPrice` = high (TP) / low (SL) của nến chạm.
  Không `Date.now`, không đọc store.
- **Stats thuần** (`plan-stats.ts`): `computePlanStats` — lần chạm đầu
  (TP1/SL theo `hitCandleTs`, cùng mốc thì SL thắng) quyết định; TP2/TP3
  là tập con của TP1 (chỉ đếm khi đã phân định qua TP1); SL sau TP1
  không đếm thêm; TOTAL = đã phân định; % làm tròn nguyên, null khi
  TOTAL < 10; `running` + `cancelled` + `legacyTp3Count` là phân hoạch
  rời nhau của mẫu (decided + running + cancelled = sampleCount).
- **Service** (`decision-service.ts`): slot giữ `overlay` riêng khỏi
  `confirmed` (D-TPO-04); detector chạy ở ĐẦU `runClose` (trước mọi
  chuyển trạng thái — hit ghi trước, CANCEL/CONFIRM sau, §6.2); bỏ qua
  khi `closeGapFilled`; mỗi mức ghi 1 lần (chạm đầu tiên); SL/TP3 chạm
  → overlay kết thúc; CANCEL → xóa overlay; CONFIRM mới → thay overlay;
  `overlayState()` + `restoreOverlayPlan()` cho engine. `hitEvents`
  trả trong `DecisionRunOutput`; tick không phát hiện chạm.
- **Store + migration v6** (`packages/core`): `TradePlanRecord.tp3:
number | null`; bảng `plan_hit_events` (id = `${planId}|${level}`,
  append-only, không cột outcome) + 2 index; `savePlanHitEvent` /
  `listPlanHitEvents` (InMemory + SQLite + adapter). `ensureDecisionEventsSchema`
  cũng thêm cột tp3 nếu thiếu (DB cũ mở bằng ensure trước khi migrate
  vẫn ghi được plan; production migrate trước — `openDesktopStorage`).
- **View-model** (`apps/desktop/src/engine/plan-overlay-view.ts`):
  `PlanOverlayView { plan, hitMarkers, stats, expired }`;
  `buildPlanPriceLines` (5 đường, §5.1) + `buildPlanMarkers` (MUA/BÁN +
  ★TP/SL, §5.2–5.3) + `syncPlanPriceLines` (chỉ tạo/xóa khi overlay đổi
  — test TPO-13 với mock series); `buildPlanStatsInput` đọc DB
  (CONFIRM gần nhất trong 90 ngày, cắt 100) + `findRestorableOverlayPlan`
  (TPO-08) + `tradePlanFromRecord` + `planOverlayEquals` (engine bỏ qua
  set khi view không đổi — tránh re-render ChartCell mỗi giây).
- **Engine** (`engine.ts`): `persistDecisionOutput` ghi plan (kèm tp3)
  - hit events (kèm hàng đợi pending); `refreshPlanOverlayForCell`
    sau mỗi `runDecision` (nhịp 1 giây + đóng nến); `restorePlanOverlays`
    sau `flushPendingDecisionRecords` ở `initStorage`.
- **Chart** (`ChartCell.tsx` + `chart.css` + `PlanStatsPanel.tsx`):
  price line theo spec (giữ handle, `applyOptions` khi đổi, xóa đúng
  line); marker kế hoạch gộp chung `syncMarkers` (không plugin thứ hai);
  `PlanStatsPanel` DOM góc phải dưới, cách mép phải 90px (không che
  thang giá). i18n key mới theo Phụ lục thiết kế (R5 chốt câu chữ trên
  bản hiển thị thật trước khi merge).

## API lightweight-charts đã xác minh (thiết kế §5.4)

- Bản đã pin `^5.0.8`, lockfile resolve **5.3.0**.
- `createPriceLine(options): IPriceLine` có (typings dòng 2551),
  `removePriceLine(line)` có, `IPriceLine.applyOptions()` có,
  `LineStyle.Dashed = 2` có. Chưa có code nào dùng `createPriceLine`
  trước slice này.
- **Marker shape `'text'` KHÔNG tồn tại ở 5.3.0**
  (`SeriesMarkerShape = "circle" | "square" | "arrowUp" | "arrowDown"`)
  → fallback theo thiết kế: shape `'circle'` + trường `text`
  ("MUA"/"BÁN"/"★TP1"/"SL"). Không đổi thư viện.
- `PriceLineOptions` có `title` (vẽ trên pane) nhưng không có trường
  nhãn trục riêng → dùng `title` cho nhãn ("Entry 3774.39"),
  `axisLabelVisible: true` cho giá trên thang.

## Lệch khỏi thiết kế (ghi rõ + lý do)

1. **CANCEL xóa overlay khi BẤT KỲ CANCEL nào phát ra** (không phân
   biệt cùng phia/khác phia): record CANCEL không lưu phia của kế hoạch
   bị hủy (`decision` là gate.decision, vd. WAIT/NO_TRADE) nên bộ lắp
   ráp thống kê cũng không phân biệt được; xóa mọi CANCEL giữ runtime
   và DB nhất quán (R7 §10 kiểm (c) đối chiếu stats với DB). Trường hợp
   hiếm (CANCEL phia ngược xóa overlay plan còn hiệu lực) được chấp nhận.
2. **`PlanOverlayView` mang thêm `confirmTs`** (ngoài struct §7): cần
   cho vị trí marker MUA/BÁN tại nến CONFIRM.
3. **Builder thuần (`buildPlanPriceLines`, `buildPlanMarkers`,
   `syncPlanPriceLines`) đặt trong `plan-overlay-view.ts`, không trong
   `ChartCell.tsx`**: để TPO-13 test được trong Node không cần React —
   đúng tinh thần thiết kế (test được), lệch chữ (file list ghi logic ở
   ChartCell).
4. **Màu tím TP1/TP2/TP3 (R4 chọn, §5.1)**: TP1 `#7B1FA2` (đậm nhất),
   TP2 `#9C27B0`, TP3 `#BA68C8` (nhạt nhất); Entry `#2962FF`, SL
   `#F23645`; Entry hết hạn `rgba(41, 98, 255, 0.5)` (price line v5
   không có tùy chọn opacity).
5. **Backtest/replay không phát hiện chạm overlay** (`closedCandle:
null` trong adapter): fill vẫn theo TC-21/22; overlay chỉ chạy ở
   driver realtime (engine truyền nến đóng thật). Tránh thay đổi hành vi
   TC-36.
6. **Kế hoạch cũ (tp3 NULL) khôi phục được nhưng không vẽ/không chạm
   TP3**: `tradePlanFromRecord` tính tp3 lại theo công thức chỉ để
   `TradePlan` hợp lệ (số), kèm cờ `hasTp3 = false`; detector nhận
   tp3 = null, overlay chỉ vẽ TP1/TP2, thống kê đếm `legacyTp3Count`.
   `computePlanStats` không tự cắt mẫu 100 — người gọi
   (`buildPlanStatsInput`) cắt trước khi truyền (ghi rõ trong docstring
   của hàm).
7. **`ensureDecisionEventsSchema` tự thêm cột tp3 nếu thiếu** (ngoài
   migration v6): xem "Cách làm" — tránh crash `saveTradePlan` trên DB
   mở bằng ensure mà chưa migrate (test + mọi đường mở store trực tiếp).

## Điểm mở (theo thiết kế §11)

- O-TPO-1: D-TPO-09 (Free) — R6/R7 xác nhận lại khi QC.
- O-TPO-2: marker lịch sử cho kế hoạch đã kết thúc — giữ ACTIVE-only.
- O-TPO-3: phát hiện chạm ở tick-level — giữ nến đóng (D-TPO-02).
- O-TPO-4: thêm cột "% trong số đã chạm TP1" — giữ % trên TOTAL.

## Kiểm chứng

- TPO-01..13: xem §9 thiết kế (test mới + mở rộng): detector, stats,
  TP3, service overlay, migration v6, view-model, stats từ DB,
  restore, wording guard, hiệu năng ≤ 5 ms/lần, mock series TPO-13.
- Hồi quy: full suite ≥ baseline 205 file / 1918 test (main 8437cc5c)
  - test mới, 0 hồi quy; TC-36 xanh; typecheck root + desktop,
    ESLint, Prettier, Vite build đạt.
- R5 rà từ ngữ trên bản hiển thị thật trước khi merge; R7 QC khi PR mở
  (≥80/100 + 0 Critical + CI xanh + 3 kiểm thêm §10). Founder kiểm tay
  trên máy thật ở GD4a (overlay vẽ đúng, bảng khớp).
