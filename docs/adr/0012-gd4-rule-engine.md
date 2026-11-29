# ADR-0012 — GD4 Rule Engine (nhóm A): ngữ nghĩa evaluator, key thật, preset

Ngày: 2026-11-29 · Trạng thái: Chấp nhận · Phạm vi: `packages/alerts/src`
(`types.ts` thêm trường, `rules.ts`, `evaluator.ts`, `presets.ts`) · Tài liệu
đặc tả: `docs/gd4-rule-spec.md` · Tài liệu thiết kế: mục 8, FR-12–13

> **Không phải khuyến nghị đầu tư.**

## Bối cảnh

Giai đoạn 4 xây Rule & Alert Engine theo mục 8 của tài liệu thiết kế: rule
chạy qua máy trạng thái 5 bước, cảnh báo Sớm có ba kiểu kích hoạt (điều kiện
đang hình thành, giá tiến gần ngưỡng, dự phóng giao cắt). Nhóm A phụ trách
định nghĩa rule, kho rule, bộ đánh giá điều kiện và preset mẫu; engine,
dispatcher, log, Telegram do các nhóm khác làm song song trên cùng working
tree.

## Quyết định

1. **Trường mới trên `AlertRule`**: `name: string`, `enabled: boolean`
   (mặc định `true`), `projected?: { left; right; withinSec }`
   (`withinSec` mặc định 60). Không đổi trường cũ. `validateRule()` điền
   mặc định khi dữ liệu thiếu các trường này.
2. **RuleStore in-memory, không persist**: app desktop tự persist qua
   `toJSON()`/`fromJSON()`. `list()`/`get()` trả bản sao để caller không sửa
   lén state của store. `add` throw khi trùng id; `update` throw khi không
   tìm thấy id hoặc đổi id; `remove`/`setEnabled` trả `false` khi id không
   tồn tại (không throw) để caller xử lý nhẹ.
3. **Ngữ nghĩa evaluator** (chi tiết: `docs/gd4-rule-spec.md`):
   - So sánh số gặp `null` → `false` (không throw, không coi `null` là 0).
   - `crossAbove`/`crossBelow` yêu cầu đủ 4 giá trị (hiện tại + tick trước),
     so sánh với tick trước theo bất đẳng thức không nghiêm ngặt
     (`prevLeft <= prevRight` rồi `left > right`).
   - `enterZone`/`exitZone`: dải `[right − k·ATR, right + k·ATR]`,
     `k = rule.proximity?.atrMult ?? 0.3`; cần ATR và giá trị tick trước.
   - Proximity và projected đều là **OR** với điều kiện; thứ tự ưu tiên
     `kind`: `conditions` > `proximity` > `projected`. Trường `projected`
     vẫn báo `true` độc lập dù điều kiện đã thỏa.
   - Dự phóng chỉ tính khi gap và prevGap cùng dấu, khác 0, và `|gap|`
     đang giảm; `etaSec = |gap| / tốc độ thu hẹp`; đạt khi
     `etaSec <= withinSec`. Mọi dòng details của dự phóng đều mang nhãn bắt
     buộc "Dự phóng — độ tin cậy thấp".
   - `EvalContext.candleRemainingSec` chỉ mang theo cho engine, evaluator
     không dùng (gating theo lead time thuộc máy trạng thái/engine).
4. **Preset dùng key output thật, không dùng key trong tài liệu khi khác
   nhau**: `ema-cloud.fast`/`ema-cloud.slow` thay cho `emaCloud.fast`/
   `emaCloud.slow` trong JSON mẫu mục 8 (xem "Độ lệch" dưới).
5. **Preset bỏ `proximity`** vì zone mẫu `"orderBlock.buy"` không tồn tại
   trong order-block thật (xem dưới).

## Độ lệch so với tài liệu thiết kế

| #   | Tài liệu viết                                                          | Thực tế trong code                                                                                     | Xử lý                                                                                                                                 |
| --- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `emaCloud.fast` / `emaCloud.slow` (mục 8, JSON mẫu)                    | defId thật là `ema-cloud` (`ema-cloud.ts`, `registry.ts`); output `fast`/`slow` khớp                   | Preset + spec dùng `ema-cloud.fast`/`ema-cloud.slow`. Dùng key tài liệu thì `resolveOperand` trả `null`, điều kiện không bao giờ thỏa |
| 2   | `"proximity": { "zone": "orderBlock.buy", "atrMult": 0.3 }` (JSON mẫu) | defId thật là `order-block`, outputs là `buyTop`/`buyBottom`/`sellTop`/`sellBottom` — không có `buy`   | Preset **không** kèm proximity. Cần quyết định zone thật (`buyTop` hay `buyBottom` cho BUY) trước khi thêm lại                        |
| 3   | Toán tử `turnUp`, `turnDown` cũng liệt kê ở mục 8                      | `AlertOperator` hiện có (từ GĐ0) không gồm hai toán tử này; nhiệm vụ nhóm A không đổi các trường đã có | Không implement. Nếu cần, nhóm engine/types quyết định riêng ở vòng sau                                                               |

## Việc còn mở (không thuộc nhóm A)

- Engine nhóm khác: kiểm tra `rule.enabled` trước khi đánh giá; gating
  lead time / stability 3 giây / 3 tick và máy trạng thái (đã có
  `state-machine.ts`); `candleRemainingSec` dùng ở đó.
- Quyết định zone proximity thật cho preset (mục "Độ lệch" #2).
- `turnUp`/`turnDown` nếu sản phẩm cần (mục "Độ lệch" #3).
- `tsc --noEmit` toàn repo còn 1 lỗi ngoài phạm vi nhóm A:
  `packages/alerts/src/dispatcher.ts` import `./log.js` chưa tồn tại
  (file của nhóm khác, đang làm song song).
- Sửa phụ kèm theo (không phải file nhóm A, nhưng bắt buộc vì thêm trường
  bắt buộc vào `AlertRule`): `packages/backtest/src/runner.test.ts` thêm
  `name` + `enabled: true` vào rule literal stub, nếu không tsc lỗi
  TS2739. Thay đổi tối thiểu, chỉ để test cũ biên dịch được.

## Kiểm chứng

- `./node_modules/.bin/vitest run packages/alerts/src/`: 68/68 pass
  (nhóm A: `rules.test.ts` 14, `evaluator.test.ts` 25, `presets.test.ts` 8;
  còn lại là test có sẵn / của nhóm khác trên cùng tree).
- `./node_modules/.bin/tsc --noEmit -p tsconfig.json`: chỉ còn lỗi
  `dispatcher.ts` → `./log.js` (nhóm khác, xem trên).
- TypeScript strict, không `any` trong file nhóm A.
