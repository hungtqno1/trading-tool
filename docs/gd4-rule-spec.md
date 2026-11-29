# GD4 — Rule Engine: đặc tả ngữ nghĩa (nhóm A)

Phạm vi: `packages/alerts/src/types.ts` (chỉ thêm trường), `rules.ts`,
`evaluator.ts`, `presets.ts` + test. Không import React/Tauri; evaluator
chạy được trong Node. Không phải khuyến nghị đầu tư.

## 1. AlertRule — trường mới (GD4)

| Trường       | Kiểu                                                 | Mặc định / ghi chú                                                                              |
| ------------ | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `name`       | `string` (bắt buộc, không rỗng)                      | Tên hiển thị của rule                                                                           |
| `enabled`    | `boolean`                                            | Mặc định `true`. `false` = tạm dừng, engine bỏ qua (engine nhóm khác chịu trách nhiệm kiểm tra) |
| `projected?` | `{ left: string; right: string; withinSec: number }` | Dự phóng giao cắt, tùy chọn; `withinSec` mặc định 60                                            |

Các trường cũ không đổi. `validateRule()` điền mặc định khi dữ liệu thiếu
`enabled` / `leadTimeSec` (60) / `stabilitySec` (3) / `cooldownBars` (1) /
`projected.withinSec` (60), và throw `Error` mô tả rõ trường sai.

## 2. RuleStore (`rules.ts`)

In-memory, không đọc/ghi file hay localStorage — app desktop tự persist qua
`toJSON()` / `RuleStore.fromJSON()`.

- `constructor(initial?: AlertRule[])` — validate từng rule, throw khi trùng id.
- `list()` / `get(id)` — trả **bản sao** (sửa bản sao không ảnh hưởng store).
- `add(rule)` — throw khi trùng id hoặc rule không hợp lệ.
- `update(id, patch)` — throw khi không tìm thấy id, khi patch đổi id, hoặc
  khi kết quả hợp nhất không hợp lệ; trả về rule sau cập nhật.
- `remove(id): boolean` — `false` khi id không tồn tại.
- `setEnabled(id, enabled): boolean` — `false` khi id không tồn tại.
- `toJSON(): AlertRule[]`, `static fromJSON(data: unknown): RuleStore` —
  throw khi data không phải mảng, có rule sai, hoặc trùng id.

## 3. Evaluator (`evaluator.ts`)

### 3.1 resolveOperand

- `number` → chính nó; `"price"` → `ctx.price`; `"atr"` → `ctx.atr`;
- `"<defId>.<output>"` → `indicators[defId]?.[output]` (tách ở dấu `.` đầu
  tiên, nên defId chứa `-` như `ema-cloud` vẫn đúng);
- còn lại, thiếu dữ liệu, hoặc giá trị `null` → `null`.

Tick trước dùng cùng luật trên `ctx.prevPrice` / `ctx.prevIndicators`
(`"atr"` ở tick trước không có trong `EvalContext` nên luôn là `null`).

### 3.2 Toán tử điều kiện

| Toán tử                | Ngữ nghĩa (`left`/`right` đã resolve; gặp `null` → `false`)                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| `>` `<` `>=` `<=` `==` | So sánh số trực tiếp                                                                             |
| `crossAbove`           | `prevLeft <= prevRight && left > right`                                                          |
| `crossBelow`           | `prevLeft >= prevRight && left < right`                                                          |
| `enterZone`            | `left` đi **vào** dải `[right − k·ATR, right + k·ATR]`: tick trước ngoài dải, hiện tại trong dải |
| `exitZone`             | Ngược lại: tick trước trong dải, hiện tại ngoài dải                                              |

`k = rule.proximity?.atrMult ?? 0.3`. `enterZone`/`exitZone` cần ATR khác
`null` và có giá trị tick trước, nếu không → `false`. `crossAbove`/
`crossBelow` cần đủ 4 giá trị (hiện tại + tick trước), nếu không → `false`.

### 3.2a Giao cắt "giữ đến đóng nến" (tích hợp GĐ4, 2026-11-29)

**Vấn đề:** `crossAbove`/`crossBelow` dạng tick thuần chỉ đúng đúng 1 tick
(tick giao cắt: `prevLeft <= prevRight && left > right`; tick sau đó
`prevLeft` đã ở phía bên kia nên điều kiện tắt). Hệ quả kép với preset
"Xu hướng + Động lượng" (điều kiện 3 là `rsi.value crossAbove rsi.ma`):
(1) rule AND không bao giờ thỏa liên tục đủ `stabilitySec` (3s) + 3 tick
trong cùng 1 nến nên không bao giờ PRE; (2) nếu PRE bằng cách nào đó thì
lúc đóng nến điều kiện đã tắt nên engine CANCEL thay vì CONFIRM.

**Quyết định — giao cắt được "giữ" trong nến nó xảy ra:**
`crossAbove` đúng khi `left > right` hiện tại VÀ (`prev` tick ở phía bên
kia HOẶC giá trị commit của **nến đã đóng trước** ở phía bên kia), tức
`prevCandleLeft <= prevCandleRight` (đối xứng `>=` cho `crossBelow`).
`prevCandle*` là snapshot commit của nến đóng gần nhất trước nến đang
đánh giá; engine (`engine.ts`) giữ `prevClosedSnapshot` cho mỗi rule và
thăng cấp nó **sau** mỗi lần đánh giá đóng nến (ưu tiên snapshot của lần
`onCandleUpdate` cuối cùng của nến đó; nến không có update nào thì dùng
snapshot lúc đóng nến). Nến đầu tiên chưa có nến trước thì chỉ còn đường
tick (hành vi cũ). Sang nến kế tiếp, nến vừa đóng thành mốc mới nên giao
cắt của nến trước không "rò" sang nến sau.

**Hệ quả:** giao cắt xảy ra trong nến thì điều kiện cross thỏa liên tục
đến hết nến (miễn `left > right` còn giữ), đủ ổn định để PRE, và lúc
đóng nến kiểm tra dạng mức trên giá trị commit (`left` hiện tại >
`right` hiện tại VÀ `left` nến đóng trước `<=` `right` nến đó) nên
CONFIRM được thay vì CANCEL. Không đổi hành vi các TC đã pass
(TC-04/05/06/07/10 dùng toán tử `>`, không dùng cross). Kiểm chứng:
`engine.test.ts` — preset BUY PRE lúc còn 87s rồi CONFIRM đúng lúc
đóng nến 12:05:00; `evaluator.test.ts` — cross giữ trong nến / không rò
sang nến sau / thiếu nến trước thì chỉ còn đường tick.

### 3.3 Logic tổng hợp

- `AND` = tất cả điều kiện đúng; `OR` = một điều kiện đúng.
- Rule không có điều kiện nào → `met=false`, `kind=null`.
- `EvalContext.candleRemainingSec` được mang theo cho engine (gating theo
  lead time ở máy trạng thái), evaluator không dùng.

### 3.4 Proximity (OR với điều kiện)

Nếu `rule.proximity` có và `ctx.atr != null`:
`|price − resolveOperand(proximity.zone)| <= atrMult · atr` thì `met=true`,
`kind="proximity"`. Zone resolve ra `null` (ref lạ, thiếu dữ liệu) → không met.

### 3.5 Projected — dự phóng giao cắt (OR với hai kiểu trên)

`rule.projected = { left, right, withinSec }`. Đặt `gap = left − right`,
`prevGap` tương tự ở tick trước, `dtSec = (nowMs − prevNowMs)/1000`.

- Chỉ tính khi `prevNowMs` có, `nowMs > prevNowMs`, `gap` và `prevGap`
  **cùng dấu, khác 0** (chưa cắt nhau), và `|gap|` đang **giảm**.
- Tốc độ thu hẹp = `(|prevGap| − |gap|) / dtSec`; `etaSec = |gap| / tốc độ`.
- `projected = true` khi `etaSec <= withinSec`.
- Mọi `details` của phép dự phóng (đạt hay không) đều chứa nhãn bắt buộc
  **"Dự phóng — độ tin cậy thấp"** (mục 8).
- `gap == 0`, đổi dấu, gap mở rộng, hoặc thiếu dữ liệu/thời gian → không dự phóng.

### 3.6 Thứ tự ưu tiên `kind` và `EvalResult`

`kind`: `"conditions"` nếu điều kiện thỏa → `"proximity"` nếu chỉ proximity
thỏa → `"projected"` nếu chỉ dự phóng thỏa → `null` nếu không thỏa kiểu nào.
Trường `projected` (boolean) độc lập với `kind`: nó vẫn `true` khi dự phóng
đạt dù điều kiện đã thỏa trước. `met = condMet || proxMet || projected`.
`details: string[]` ghi từng điều kiện (kèm giá trị resolve được) + dòng
proximity + dòng dự phóng để engine/log dùng lại.

## 4. Key output đã kiểm chứng (registry + defs, `packages/indicators/src`)

| Ref dùng trong preset               | Nguồn kiểm chứng                                                                                |
| ----------------------------------- | ----------------------------------------------------------------------------------------------- |
| `ema-cloud.fast` / `ema-cloud.slow` | `ema-cloud.ts:64-67`, `registry.ts:51-59` — defId thật là **`ema-cloud`**, output `fast`/`slow` |
| `supertrend.dir`                    | `supertrend.ts:101-104` — output `value`/`dir`, `dir` ∈ {1, −1}                                 |
| `rsi.value` / `rsi.ma`              | `rsi.ts:100-103` — output `value`/`ma`                                                          |
| `adx.adx`                           | `adx.ts:122-124` — output `adx`/`plusDi`/`minusDi`                                              |

**Độ lệch so với tài liệu:** JSON mẫu mục 8 viết `emaCloud.fast` /
`emaCloud.slow` (camelCase). Trong code thật, defId là `ema-cloud`
(kebab-case, khớp `INDICATOR_DEFS` và `INDICATOR_REGISTRY`). Preset dùng
**key thật** `ema-cloud.fast` / `ema-cloud.slow`; dùng `emaCloud.fast` thì
`resolveOperand` trả `null` và điều kiện không bao giờ thỏa. Các key output
(`fast`/`slow`/`dir`/`value`/`ma`/`adx`) khớp tài liệu.

**Độ lệch thứ hai:** JSON mẫu có `"proximity": { "zone": "orderBlock.buy" }`
nhưng order-block thật (`order-block.ts:179-184`) không có output `buy`
(chỉ `buyTop`/`buyBottom`/`sellTop`/`sellBottom`), và defId thật là
`order-block`. Preset **bỏ** proximity để không tạo ref chết. Nếu muốn thêm
proximity cho preset, cần quyết định zone thật là `order-block.buyTop` hay
`buyBottom` (BUY) / `sellTop` hay `sellBottom` (SELL) — xem ADR-0012.

## 5. Preset (`presets.ts`)

### 5.1 `createTrendMomentumRules(symbol, timeframe)` — "Xu hướng + Động lượng"

Trả về `[BUY, SELL]`, `logic: "AND"`, `leadTimeSec: 60`, `stabilitySec: 3`,
`cooldownBars: 1`, `channels: ["popup","sound","toast","telegram"]`,
`riskHint: { slAtr: 1.5, tpAtr: 3.0 }` (theo JSON mẫu mục 8), `enabled: true`.

BUY:

1. `ema-cloud.fast > ema-cloud.slow`
2. `supertrend.dir == 1`
3. `rsi.value crossAbove rsi.ma`
4. `adx.adx > 20`

SELL đối xứng: `fast < slow`, `dir == −1`, `rsi crossBelow ma`, `adx > 20`.
Id: `<symbol>-<timeframe>-trend-momentum-buy|sell`.

### 5.2 `createPriceRule(symbol, timeframe, price, direction)` — FR-12

Một điều kiện duy nhất: `price >= <price>` (`"above"`, side `BUY`) hoặc
`price <= <price>` (`"below"`, side `SELL`). `name` =
`Cảnh báo giá <symbol> @ <price>`, `channels: ["popup","sound","toast"]`,
`cooldownBars: 1`, `leadTimeSec: 60`, `stabilitySec: 3`, `enabled: true`.

## 6. Test

`rules.test.ts` (14), `evaluator.test.ts` (27 — them 2 test giao cat giu
trong nen, muc 3.2a), `presets.test.ts` (8):
CRUD + validate (trùng id, rule sai), mọi toán tử (kể cả cross với prev,
`null` → false), AND/OR, proximity (đủ/gần/thiếu ATR), projected (đạt /
eta quá dài / gap mở rộng / đổi dấu / thiếu prev), preset BUY/SELL đúng
điều kiện mẫu và đánh giá đủ/thiếu điều kiện.
