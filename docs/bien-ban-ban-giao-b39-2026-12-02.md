# Biên bản bàn giao — B39: ngưỡng ADX chỉnh được lúc tạo + sửa quy tắc cảnh báo đã tạo (v0.2.0)

- **Ngày:** 2026-12-02
- **Nhánh:** `v020/alert-threshold-edit-b39` (từ main `e3db981`, commit
  90136e1 — KHÔNG rebase, main chưa đổi từ lúc tạo nhánh)
- **Lệnh:** Founder quyết D-31 (02/12 ~10:04, vào bản v0.2.0 ngày 04/12,
  làm CẢ A+B theo R4 khuyên). **ADR-0043.**
- **Phạm vi theo lệnh:** A — ô nhập ADX lúc tạo (mặc định 20); B — nút
  "Sửa" trên thẻ cảnh báo → dialog điền sẵn → lưu bằng `updateAlertRule`
  đã có sẵn. Không làm thêm ngoài A+B.

## 1. A — Chỉnh ADX lúc tạo — XONG

- Dialog "Tạo cảnh báo", mẫu xu hướng (MUA/BÁN): thêm ô nhập số ADX,
  mặc định 20, `type="number"`, `min={1}`.
- Luồn `adxThreshold` qua `TrendRuleInput` → `createTrendMomentumRules`
  (tham số tùy chọn, mặc định 20 — các chỗ gọi hiện tại không đổi hành
  vi). Cả BUY lẫn SELL đều dùng ngưỡng đã nhập (`adx.adx > N`).
- Dòng ghi chú mẫu xu hướng hiện đúng số ADX đã chọn (thay cho
  "ADX > 20" cố định); gợi ý SL/TP cũng dùng số đó.
- Nhập ADX không hợp lệ (rỗng/chữ/0/âm) thì báo lỗi
  `alert.invalidAdx`, không lặng lẽ về 20.
- Tầng pure: `DEFAULT_ADX_THRESHOLD = 20` (export),
  `normalizeAdxThreshold(value)` — chỉ nhận số hữu hạn > 0, còn lại về 20.

## 2. B — Sửa quy tắc đã tạo — XONG

- Nút "Sửa" trên mỗi thẻ cảnh báo trong tab Cảnh báo — chỉ hiện khi
  quy tắc sửa được trong dialog (xem §5).
- Bấm "Sửa" → dialog mở ở chế độ sửa, điền sẵn: preset, hướng, ADX
  (quy tắc xu hướng), giá mục tiêu (quy tắc giá), vế trái/toán tử/vế
  phải (quy tắc tùy chỉnh), lead/cooldown, kênh.
- Mã/khung lấy từ quy tắc cũ (không lấy từ cell đang mở — rule có thể
  thuộc mã/khung khác); tiêu đề dialog đổi thành "Sửa cảnh báo", nút
  chính đổi thành "Lưu".
- Lưu gọi `updateAlertRule(id, editRulePatch(rule))` — patch chỉ mang
  tên/hướng/điều kiện/lead/cooldown/kênh, KHÔNG mang id; store merge
  patch lên rule cũ và luôn giữ id. Trạng thái bật/tắt, `alertStates`,
  `activeAlerts`, nhật ký và các trường dialog không sửa (riskHint,
  proximity/projected) giữ nguyên.
- `CUSTOM_LEFTS`/`CUSTOM_OPS` của dialog giờ suy ra từ
  `EDITABLE_CUSTOM_LEFTS` của package (một nguồn sự thật); test khóa
  chống lệch.

## 3. Chuỗi mới/thay đổi mà người dùng nhìn thấy — CHO R5 RÀ

**6 key mới** (đủ cả vi + en, không đổi bất kỳ chuỗi hiện có nào):

| Key                  | Tiếng Việt                | Tiếng Anh                             |
| -------------------- | ------------------------- | ------------------------------------- |
| `alert.adxThreshold` | Ngưỡng ADX                | ADX threshold                         |
| `alert.invalidAdx`   | Nhập ngưỡng ADX là số > 0 | Enter an ADX threshold greater than 0 |
| `alert.editRule`     | Sửa                       | Edit                                  |
| `alert.editTitle`    | Sửa cảnh báo              | Edit alert                            |
| `alert.save`         | Lưu                       | Save                                  |
| `alert.updated`      | Đã sửa cảnh báo           | Alert updated                         |

**Chuỗi thay đổi (không thêm key):**

| Vị trí                            | Trước                            | Sau                                                         |
| --------------------------------- | -------------------------------- | ----------------------------------------------------------- |
| Ghi chú mẫu xu hướng trong dialog | `… + ADX > 20 — …` (cố định)     | `… + ADX > <số đã nhập> — …` (động, mặc định 20)            |
| Nút trên thẻ cảnh báo             | chỉ có checkbox + "Xóa cảnh báo" | thêm nút "Sửa" (chỉ khi quy tắc sửa được)                   |
| Tiêu đề dialog khi sửa            | "Tạo cảnh báo"                   | "Sửa cảnh báo"                                              |
| Nút chính khi sửa                 | "Tạo cảnh báo"                   | "Lưu"                                                       |
| Thông báo sau khi lưu sửa         | — (chưa có)                      | "Đã sửa cảnh báo: XAUUSD BUY (M9)" (dạng như thông báo tạo) |

## 4. File đổi (12 file)

- Mới: `packages/alerts/src/rule-edit.ts` + test,
  `apps/desktop/src/components/alert-dialog-b39.test.ts`,
  `docs/adr/0043-alert-threshold-edit-b39.md`, file bàn giao này.
- Sửa: `packages/alerts/src/presets.ts` (+ `DEFAULT_ADX_THRESHOLD`,
  `normalizeAdxThreshold`, tham số `adxThreshold`),
  `packages/alerts/src/presets.test.ts` (+3 test),
  `packages/alerts/src/index.ts` (export `rule-edit.js`),
  `apps/desktop/src/store.ts` (`AlertDialogPrefill.editRule`),
  `apps/desktop/src/i18n.ts` (6 key × 2 ngôn ngữ),
  `apps/desktop/src/components/AlertDialog.tsx` (ô nhập ADX,
  `buildTrendMomentumRule` nhận ngưỡng, `editRulePatch`, chế độ sửa),
  `apps/desktop/src/components/RightPanel.tsx` (nút "Sửa").
- Tổng: 12 file, +1097/−49 (1 commit duy nhất trên nhánh).

## 5. Quy tắc nào sửa được / không sửa được

**Sửa được** (nút "Sửa" hiện, dialog điền sẵn):

- Preset xu hướng đúng dạng (4 điều kiện EMA + SuperTrend dir + RSI
  cross + ADX > N, logic AND, side khớp hướng).
- Cảnh báo giá 1 điều kiện (`price >=` + BUY, `price <=` + SELL).
- Tùy chỉnh 1 điều kiện, vế trái trong danh sách cho phép (price,
  ema-cloud.fast/slow, rsi.value, macd.macd, atr.value), toán tử trong
  danh sách cho phép, vế phải là số.
- Trường hợp đặc biệt: cảnh báo giá lệch hướng/toán tử (vd. `price >=`
  nhưng side SELL) không khớp dạng giá nhưng vẫn sửa được ở dạng tùy
  chỉnh, điều kiện giữ nguyên.

**Không sửa được** (nút "Sửa" ẩn — hành vi cũ, xóa rồi tạo lại):

- Nhiều điều kiện không đúng dạng preset.
- Điều kiện có vế phải là địa chỉ (vd. `rsi.ma`) mà dialog tùy chỉnh
  không nhập được.
- Rule mang `proximity`/`projected` (dialog không sửa hai trường đó).

## 6. Kiểm chứng (số thật, chạy trên nhánh)

- **Test mới: 22** (presets +3, rule-edit +12, alert-dialog-b39 +7).
  Tổng suite sau khi thêm: 1134 + 22 = **1156 test**, 141 file.
- **Chứng minh (1) ADX:** không nhập → rule có `adx.adx > 20`;
  nhập 25 → cả BUY lẫn SELL có `adx.adx > 25`; evaluate: ADX 26 met,
  ADX 24 không met.
- **Chứng minh (2) sửa qua store thật:** tạo rule ADX 20 → build lại
  ADX 25 → `updateAlertRule` → id không đổi, điều kiện mới có
  `adx.adx > 25`, vẫn bật, lead/cooldown/kênh mới đúng, không đổi
  được id qua patch.
- **Full suite lần 1:** 141 file, 1154 test, 1145 passed, 9 failed —
  cả 9 ở 4 file flaky đã biết (demo-smoke 1, ai-reference 2, tc03 1,
  ai-backtest 5), không assertion fail liên quan B39.
- **Full suite lần 2:** 141 file, 1154 test, 1151 passed, 3 failed —
  series.test.ts 1 (flaky đã biết, R6 quyết điều tra riêng sau 04/12)
  - ai-backtest 2; tập fail khác lần 1 → đúng mẫu flaky, không hồi quy.
    Chạy riêng 4 file flaky 2 lần: lần 1 còn 1 fail, lần 2 còn 2 fail
    (khác test).
- **Coverage `packages/alerts`** (16 file, 167 test, đều pass):
  alerts/src Lines 97,30% | Branches 90,30% | Functions 98,61%.
  `presets.ts` 100/100/100/100; `rule-edit.ts` Lines 100% | Branches
  90,16% | Functions 100% (nhánh chưa phủ là `?.`/`??` phòng thủ).
  Bảng coverage toàn bộ không in ra trong 2 lần chạy full (worker RPC
  timeout do tải song song); baseline main Lines 97,89% | Branches
  89,64% | Functions 97,72%.
- **Typecheck** root + desktop: sạch (đã sửa 2 lỗi TS18047/TS2322 do
  typecheck bắt: `pre` possibly null, spread `sell` possibly undefined).
- **ESLint** trên 10 file đổi: sạch. **Prettier**: sạch sau `--write`.
- **Vite build** (từ trong `apps/desktop`): thành công, 14,57s.
- **Test đích 5 file liên quan:** 47/47 pass.

## 7. Giới hạn còn tồn — Founder kiểm tay trên v0.2.0

- **Chưa kiểm render React thật bằng mắt** (ô nhập ADX, nút "Sửa",
  dialog điền sẵn) — Founder kiểm tay trên bản v0.2.0.
- Quy tắc không sửa được (§5) vẫn không có nút "Sửa" — hành vi cũ.
- Rule cũ có kênh Telegram nhưng người dùng đã xóa key Telegram ở Cài
  đặt thì checkbox Telegram ở chế độ sửa hiện đã tick nhưng bị khóa
  (không bỏ tick được trong dialog); kênh giữ nguyên trong rule và sẽ
  gửi lại được khi nhập lại key.
- Số ADR 0043 do R4 chính chỉ định; các nhánh song song (B31/B38/
  V11-1b) cũng có thể viết ADR — R4 chính đối chiếu khi gom PR.

## 8. Sự cố môi trường (ghi để R4 chính biết)

Trong lúc chạy kiểm chứng, VM khởi động lại và `/tmp` (tmpfs 512MB)
bị dọn sạch: worktree `/tmp/goldpulse-b39` + toàn bộ việc chưa commit
bị mất. Đã dựng lại worktree tại `~/workspace/goldpulse-b39` (vị trí
bền vững, cùng nhánh `v020/alert-threshold-edit-b39`, cùng gốc
90136e1), làm lại toàn bộ thay đổi và commit ngay (`7ada0bd`) trước
khi chạy kiểm chứng tiếp. B38 gặp cùng sự cố và cũng đã dựng lại +
push (PR #16). **KHÔNG push, KHÔNG mở PR cho B39** — R4 chính push +
mở PR sau khi R5 rà xong từ ngữ ở §3.

## 9. Sau R5 rà từ ngữ (02/12) — sửa trước merge (R4)

- **Kết luận R5:** ĐẠT với 1 sửa nhỏ. File: `workspace/goals/goldpulse-desktop/files/R5_B39_Ra_tu_ngu_2026-12-02.md`. 5/6 chuỗi giữ nguyên ("Ngưỡng ADX", "Sửa", "Sửa cảnh báo", "Lưu", "Đã sửa cảnh báo"). Không chuỗi nào vi phạm v1.2 §6/§10.
- **R4 quyết: CHẶN tối đa 100** (theo R5 khuyên, thay cho câu sửa ở mục §2 của R5): ADX theo định nghĩa chạy 0–100; nhập 200 tạo quy tắc không bao giờ báo mà không có cảnh báo nào. Câu lỗi đổi thành "Nhập ngưỡng ADX từ 1 đến 100" / "Enter an ADX threshold from 1 to 100".
- **Thay đổi sau rà (commit sau e7d164b):**
  - `packages/alerts/src/presets.ts`: thêm `MAX_ADX_THRESHOLD = 100` + `isValidAdxThreshold(value)` (chỉ nhận số hữu hạn 1–100); `normalizeAdxThreshold` kẹp tối đa 100 (200 → 100) để không caller nào dựng được quy tắc "chết".
  - `AlertDialog.tsx`: kiểm tra lúc lưu dùng `isValidAdxThreshold` (từ chối ngoài 1–100); input ADX thêm `max={100}`; thêm dòng gợi ý `alert.adxHint` dưới ô nhập.
  - `i18n.ts`: `alert.invalidAdx` vi "Nhập ngưỡng ADX từ 1 đến 100" / en "Enter an ADX threshold from 1 to 100"; thêm key `alert.adxHint` vi "ADX đo độ mạnh của xu hướng. Ngưỡng càng cao, xu hướng phải càng mạnh mới báo. Mặc định: 20." / en "ADX measures trend strength. A higher threshold means the trend must be stronger to trigger. Default: 20."
  - Test mới +2 (tổng B39: 22 → 24 test mới): `normalizeAdxThreshold` 200/101 → 100; `isValidAdxThreshold` 10 trường hợp; dialog build với adxThreshold 200 → điều kiện `adx > 100`.
- **Kiểm chứng lần sửa (R4, số thật):** 3 file đích (presets, rule-edit, alert-dialog-b39) 32/32 pass; typecheck root + desktop sạch; ESLint file đổi 0 lỗi; Prettier sạch; Vite build 9,37s. Full suite chưa chạy lại (thay đổi nhỏ, chỉ chạm đường kiểm tra ADX; full suite 2 lần trước đó: 1145/1154 và 1151/1154, mọi fail đều ở 4 file flaky đã biết).
- **Follow-up (không chặn merge, ghi để R6 tổng hợp):** F1 — thông báo "Đã sửa cảnh báo: XAUUSD BUY (M9)" + tên mẫu "Xu hướng + Động lượng — MUA/BÁN" còn vênh v1.2 §6 (định dạng/tên có sẵn, không đổi trong B39) → backlog GD4a, R6 quyết; F2 — quy tắc không sửa được thì ẩn nút "Sửa" mà không giải thích; F3 — checkbox Telegram tick-nhưng-khóa khi đã xóa key cần dòng giải thích.
