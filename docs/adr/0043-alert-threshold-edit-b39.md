# ADR-0043 — B39: ngưỡng ADX chỉnh được lúc tạo + sửa quy tắc cảnh báo đã tạo

Ngày: 2026-12-02. Trạng thái: đã triển khai trên nhánh
`v020/alert-threshold-edit-b39` (từ main `e3db981`, commit 90136e1),
đã push (remote 0672c03 + bổ sung sau R5 rà), draft PR #18 đã mở;
R5 rà xong (ĐẠT, đã sửa theo — chặn ADX tối đa 100 + gợi ý ADX),
R7 QC ĐẠT 98/100 — chờ CI xanh, R6 quyết merge.
Lệnh: Founder quyết D-31 (02/12, vào bản v0.2.0 ngày 04/12, làm CẢ A+B
theo R4 khuyên). Cơ sở: chẩn đoán B39 của R4 (02/12).

## 1. Phạm vi

- **A — Chỉnh ADX lúc tạo:** khi chọn mẫu xu hướng (MUA/BÁN) trong
  dialog "Tạo cảnh báo", thêm ô nhập số ADX (mặc định 20, chỉ nhận số
  > 0, nhập sai thì báo lỗi chứ không lặng lẽ về 20). Luồn
  > `adxThreshold` qua `TrendRuleInput` → `createTrendMomentumRules`
  > (tham số tùy chọn, mặc định 20 — các chỗ gọi hiện tại không đổi hành
  > vi). Dòng ghi chú trong dialog hiện đúng số ADX đã chọn.
- **B — Sửa quy tắc đã tạo:** nút "Sửa" trên mỗi thẻ cảnh báo trong tab
  Cảnh báo → mở dialog điền sẵn giá trị của quy tắc đó (mở rộng prefill
  mang theo id quy tắc + các trường) → bấm lưu gọi `updateAlertRule(id,
patch)` đã có sẵn (giữ nguyên id). Sau khi sửa, quy tắc vẫn bật/tắt
  được, nhật ký/trạng thái không mất.
- **Không làm thêm:** không sửa các mẫu khác (giá/tùy chỉnh giữ nguyên
  hành vi), không sửa engine/máy trạng thái, không đổi cách lưu trữ.

## 2. Quyết định

### 2a. Ngưỡng ADX là tham số, không ghi cứng (A)

`packages/alerts/src/presets.ts`:

- `DEFAULT_ADX_THRESHOLD = 20` (export) — giá trị mặc định duy nhất,
  dùng chung cho preset, dialog và test.
- `normalizeAdxThreshold(value)` — chỉ nhận số hữu hạn > 0, còn lại
  (undefined/NaN/0/âm/vô cực) về 20. Dùng ở tầng pure để mọi caller
  không bao giờ tạo rule có ngưỡng ADX vô nghĩa.
- `createTrendMomentumRules(symbol, timeframe, adxThreshold = 20)` —
  cả hai điều kiện BUY/SELL đều dùng `adx.adx > <ngưỡng>`. Các điều
  kiện còn lại vẫn là cấu trúc (EMA, SuperTrend dir, RSI cross) —
  chỉ ADX là số chỉnh được (theo chẩn đoán B39).

Dialog (`AlertDialog.tsx`): ô nhập `type="number"`, `min={1}`, state
`adxInput` mặc định `"20"`. `handleCreate` chặn giá trị không hợp lệ
(`alert.invalidAdx`) TRƯỚC khi build rule — không dựa vào normalize
để lặng lẽ sửa số người dùng nhập. Ghi chú mẫu xu hướng và gợi ý
SL/TP dùng `adxDisplay` (số đang hiển thị trong ô nhập, không hợp lệ
thì hiển thị 20).

### 2b. Nhận dạng quy tắc sửa được ở tầng pure (B)

`packages/alerts/src/rule-edit.ts` (mới) — `draftRuleEdit(rule):
RuleEditDraft | null`:

- **Sửa được (3 dạng, đúng dạng dialog tạo ra):**
  - `trend-buy`/`trend-sell`: đúng 4 điều kiện preset xu hướng
    (EMA nhanh/chậm + SuperTrend dir ±1 + RSI cross MA + ADX > N),
    logic AND, side khớp hướng điều kiện. ADX trích từ điều kiện
    `adx.adx` (chấp nhận cả số và chuỗi số — rule cũ lưu dạng chuỗi).
  - `price`: 1 điều kiện duy nhất trên `price` (`>=` + BUY hoặc
    `<=` + SELL), giá mục tiêu là số > 0.
  - `custom`: 1 điều kiện duy nhất, vế trái trong
    `EDITABLE_CUSTOM_LEFTS` (price, ema-cloud.fast/slow, rsi.value,
    macd.macd, atr.value), toán tử trong `EDITABLE_CUSTOM_OPS`
    (>, <, >=, <=, crossAbove, crossBelow), vế phải là số.
- **Không sửa được (trả null — nút "Sửa" ẩn, người dùng vẫn xóa rồi
  tạo lại như trước):** nhiều điều kiện không đúng dạng preset; điều
  kiện có vế phải là địa chỉ (vd. `rsi.ma`) mà dialog tùy chỉnh không
  nhập được; rule mang `proximity`/`projected` (dialog không sửa hai
  trường đó — sửa điều kiện mà giữ nguyên chúng sẽ lệch nhau).

### 2c. Luồng sửa qua store đã có sẵn (B)

- `store.ts`: `AlertDialogPrefill` thêm `editRule?: AlertRule`.
- `RightPanel.tsx`: nút "Sửa" chỉ hiện khi `draftRuleEdit(rule)` khác
  null; bấm mở `openAlertDialog({ preset: draft.preset, editRule: rule })`.
- `AlertDialog.tsx`:
  - `editing` = quy tắc đang sửa (chỉ khi draft khác null). Mã/khung
    lấy từ quy tắc cũ (`editSymbol`/`editTimeframe`), không lấy từ
    cell đang mở (rule có thể thuộc mã/khung khác); gợi ý SL/TP, giá
    tick và lead-time hiệu dụng cũng dùng mã/khung của rule cũ.
  - `useEffect` mở dialog: chế độ sửa điền sẵn preset/side/ADX/giá/
    trường tùy chỉnh/lead/cooldown/kênh từ draft; chế độ tạo giữ
    nguyên giá trị mặc định cũ.
  - `editRulePatch(built)` (export, pure) — chỉ lấy các trường dialog
    được sửa (tên/hướng/điều kiện/lead/cooldown/kênh); KHÔNG mang id.
  - Lưu ở chế độ sửa: `updateAlertRule(editing.id,
editRulePatch(rule))` rồi thông báo `alert.updated`. `updateAlertRule`
    merge patch lên rule cũ và luôn giữ id, nên trạng thái bật/tắt,
    `alertStates`, `activeAlerts`, nhật ký và các trường dialog không
    sửa (riskHint, proximity/projected — rule không sửa được thì không
    vào được chế độ sửa) đều giữ nguyên. Chế độ tạo không đổi:
    `addAlertRule` + `alert.created`.
- `CUSTOM_LEFTS`/`CUSTOM_OPS` của dialog giờ suy ra từ
  `EDITABLE_CUSTOM_LEFTS` của package (một nguồn sự thật duy nhất);
  cả hai đều export để test khóa chống lệch (xem §4).

### 2d. Từ ngữ mới (cho R5 rà — đầy đủ trong biên bản bàn giao §3)

6 key `alert.*` mới, đủ cả vi + en trong `i18n.ts`: `alert.adxThreshold`
"Ngưỡng ADX"/"ADX threshold", `alert.invalidAdx` "Nhập ngưỡng ADX là số

> 0"/"Enter an ADX threshold greater than 0", `alert.editRule`
> "Sửa"/"Edit", `alert.editTitle` "Sửa cảnh báo"/"Edit alert",
> `alert.save` "Lưu"/"Save", `alert.updated` "Đã sửa cảnh báo"/"Alert
> updated". Không đổi bất kỳ chuỗi hiện có nào.

## 3. File thay đổi

| File                                                   | Thay đổi                                                                      |
| ------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `packages/alerts/src/presets.ts`                       | `DEFAULT_ADX_THRESHOLD`, `normalizeAdxThreshold`, tham số `adxThreshold`      |
| `packages/alerts/src/rule-edit.ts`                     | MỚI — `draftRuleEdit`, `EDITABLE_CUSTOM_LEFTS/OPS`, `RuleEditDraft`           |
| `packages/alerts/src/index.ts`                         | Export `rule-edit.js`                                                         |
| `packages/alerts/src/presets.test.ts`                  | +3 test (ADX 25 cả BUY/SELL, mặc định 20, normalize)                          |
| `packages/alerts/src/rule-edit.test.ts`                | MỚI — 12 test                                                                 |
| `apps/desktop/src/store.ts`                            | `AlertDialogPrefill.editRule`                                                 |
| `apps/desktop/src/i18n.ts`                             | 6 key mới × 2 ngôn ngữ                                                        |
| `apps/desktop/src/components/AlertDialog.tsx`          | Ô nhập ADX, `buildTrendMomentumRule` nhận ngưỡng, `editRulePatch`, chế độ sửa |
| `apps/desktop/src/components/RightPanel.tsx`           | Nút "Sửa" trên thẻ cảnh báo                                                   |
| `apps/desktop/src/components/alert-dialog-b39.test.ts` | MỚI — 7 test                                                                  |

Tổng: 12 file, +1097/−49 (1 commit duy nhất trên nhánh, gồm ADR + biên bản).

## 4. Kiểm chứng (số thật, chạy trên nhánh)

- Test mới: 22 test (presets +3, rule-edit +12, alert-dialog-b39 +7).
  Chứng minh (1): không nhập ADX → rule có `adx.adx > 20`; nhập 25 →
  cả BUY lẫn SELL có `adx.adx > 25` (kèm evaluate: ADX 26 met, ADX 24
  không met). Chứng minh (2): luồng sửa qua store thật — tạo rule ADX
  20, build lại ADX 25, `updateAlertRule` → id không đổi, điều kiện
  mới có `adx.adx > 25`, vẫn bật, lead/cooldown/kênh mới đúng, và
  không đổi được id qua patch.
- Full suite lần 1: 141 file, 1154 test (baseline 1134 + 20 mới),
  1145 passed, 9 failed — cả 9 đều ở 4 file flaky đã biết (demo-smoke
  1, ai-reference 2, tc03 1, ai-backtest 5), KHÔNG có assertion fail
  liên quan B39; chạy riêng 4 file đó 2 lần: lần 1 còn 1 fail, lần 2
  còn 2 fail (khác test) — đúng mẫu flaky, không phải hồi quy.
- Full suite lần 2 (sau khi thêm 2 test phủ nhánh): 141 file, 1154
  test, 1151 passed, 3 failed — series.test.ts 1 (test flaky đã biết,
  R6 quyết điều tra riêng sau 04/12) + ai-backtest 2; lại khác tập fail
  so với lần 1, đúng mẫu flaky.
- Coverage `packages/alerts` (16 file, 167 test, đều pass):
  alerts/src Lines 97,30% | Branches 90,30% | Functions 98,61%.
  File đổi: `presets.ts` 100/100/100/100; `rule-edit.ts` Lines 100% |
  Branches 90,16% | Functions 100% (nhánh chưa phủ là các `?.`/`??`
  phòng thủ). Bảng coverage toàn bộ không in ra trong 2 lần chạy full
  (worker RPC timeout do tải song song) — baseline main là Lines
  97,89% | Branches 89,64% | Functions 97,72%; nhánh này chỉ thêm code
  đã phủ gần như tuyệt đối ở alerts nên không kéo tụt ngưỡng (ngưỡng
  config: lines/functions/statements 80%, branches 70%).
- Typecheck root + desktop: sạch (đã sửa 2 lỗi TS18047/TS2322 do
  typecheck bắt được: `pre` possibly null, spread `sell` possibly
  undefined).
- ESLint trên 10 file đổi: sạch. Prettier: sạch sau `--write`.
- Vite build (từ trong `apps/desktop`): thành công, 14,57s.
- Test đích 5 file liên quan (sau khi thêm 2 test phủ nhánh): 47/47
  pass (presets 11 + rule-edit 12 + alert-dialog-b39 7 +
  alert-dialog-telegram 12 + store.alerts 5).

## 5. Giới hạn còn tồn

- **Chưa kiểm render React thật bằng mắt** — Founder kiểm tay trên
  bản v0.2.0 (ô nhập ADX, nút "Sửa", dialog điền sẵn).
- Quy tắc không sửa được (multi-điều kiện lạ, có proximity/projected)
  vẫn không có nút "Sửa" — hành vi cũ (xóa rồi tạo lại), không phải lỗi.
- Nếu rule cũ có kênh Telegram nhưng người dùng đã xóa key Telegram ở
  Cài đặt thì checkbox Telegram ở chế độ sửa hiện đã tick nhưng bị khóa
  (không bỏ tick được trong dialog); kênh được giữ nguyên trong rule
  (không bị lặng lẽ xóa) và sẽ gửi lại được khi nhập lại key.
- Bảng coverage toàn bộ không in ra được trong cả 2 lần chạy full
  (worker RPC timeout do tải song song) — coverage `packages/alerts`
  đo riêng ở §4 (alerts/src 97,30%/90,30%/98,61%; presets 100%;
  rule-edit 100% dòng).
- Số ADR 0043 do R4 chính chỉ định; các nhánh song song (B31/B38/
  V11-1b) cũng có thể viết ADR — R4 chính đối chiếu khi gom PR để
  tránh trùng số.

## 6. Sự cố môi trường (ghi để R4 chính biết)

Trong lúc chạy kiểm chứng, VM khởi động lại và `/tmp` (tmpfs 512MB)
bị dọn sạch: worktree `/tmp/goldpulse-b39` + toàn bộ việc chưa commit
bị mất. Đã dựng lại worktree tại `~/workspace/goldpulse-b39` (vị trí
bền vững, cùng nhánh `v020/alert-threshold-edit-b39`, cùng gốc
90136e1), làm lại toàn bộ thay đổi và commit ngay (`7ada0bd`) trước
khi chạy kiểm chứng tiếp. B38 gặp cùng sự cố và cũng đã dựng lại +
push (PR #16).

## 7. Bổ sung sau R5 rà từ ngữ (02/12, trước merge)

- R5 kết luận ĐẠT với 1 sửa nhỏ (5/6 chuỗi giữ nguyên). R4 quyết chặn ADX tối đa 100 theo R5 khuyên: thêm `MAX_ADX_THRESHOLD = 100` + `isValidAdxThreshold` (1–100), `normalizeAdxThreshold` kẹp tối đa 100; `alert.invalidAdx` thành "Nhập ngưỡng ADX từ 1 đến 100" / "Enter an ADX threshold from 1 to 100"; input `max={100}`; thêm dòng gợi ý `alert.adxHint` (vi/en theo R5).
- Follow-up không chặn merge (ghi ở biên bản §9): F1 (BUY trong thông báo + tên mẫu MUA/BÁN vênh §6 — backlog GD4a), F2 (nút "Sửa" ẩn không giải thích), F3 (checkbox Telegram tick-nhưng-khóa cần dòng giải thích).
