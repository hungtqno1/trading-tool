# Đặc tả triển khai Giai đoạn 2 — 15 chỉ báo chuẩn

Tài liệu làm việc chung cho agent implement (A) và agent tham chiếu độc lập (B).
Nguồn chính: tài liệu thiết kế mục 7 (bảng 15 chỉ báo + hợp đồng
IndicatorDef/IndicatorState), mục 10, mục 12 (TC-02/TC-03, NFR-02, NFR-06).
Mọi quyết định ở đây đều ràng buộc cả hai phía; nếu phát hiện mâu thuẫn
với tài liệu thiết kế thì ghi ADR và báo điều phối viên, không tự đổi.

## 1. Bố cục module (packages/indicators/src/)

Một file cho một chỉ báo, tên file = id:

| File                                                                                                                                                                | Export chính                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| sma.ts, ema.ts, ema-cloud.ts, supertrend.ts, psar.ts, vwap.ts, bollinger.ts, atr.ts, rsi.ts, stochastic.ts, macd.ts, adx.ts, pivot.ts, liquidity.ts, order-block.ts | `export const <camel>Def: IndicatorDef<Params>` + kiểu `Params`                                                 |
| defs.ts                                                                                                                                                             | `INDICATOR_DEFS: readonly IndicatorDef<unknown>[]` (đủ 15, cùng thứ tự registry), `getDef(id)`                  |
| index.ts                                                                                                                                                            | export registry + defs + từng module                                                                            |
| registry.ts                                                                                                                                                         | CẬP NHẬT outputs thành key cụ thể (mục 2); giữ id, name, group, placement, defaults; warmup cập nhật theo mục 3 |

Kiểu dùng `IndicatorDef<P>` / `IndicatorState` từ `@goldpulse/core`
(`packages/core/src/types.ts`). TypeScript strict, không `any`, không import
React hay API Tauri.

## 2. Output keys (chính xác — tham chiếu độc lập đối chiếu theo key này)

| id          | Keys (Record<string, number \| null>)          | Ghi chú                                  |
| ----------- | ---------------------------------------------- | ---------------------------------------- |
| sma         | `value`                                        |                                          |
| ema         | `value`                                        |                                          |
| ema-cloud   | `fast`, `slow`                                 | 2 đường EMA; UI tô dải từ 2 đường        |
| supertrend  | `value`, `dir`                                 | dir = 1 (tăng) / -1 (giảm)               |
| psar        | `value`                                        |                                          |
| vwap        | `value`                                        |                                          |
| bollinger   | `upper`, `middle`, `lower`                     |                                          |
| atr         | `value`                                        |                                          |
| rsi         | `value`, `ma`                                  | ma = SMA(9) của RSI                      |
| stochastic  | `k`, `d`                                       |                                          |
| macd        | `macd`, `signal`, `histogram`                  |                                          |
| adx         | `adx`, `plusDi`, `minusDi`                     |                                          |
| pivot       | `p`, `r1`, `r2`, `r3`, `s1`, `s2`, `s3`        | mức của ngày trước, không đổi trong ngày |
| liquidity   | `swingHigh`, `swingLow`                        | mức swing đang hoạt động gần nhất        |
| order-block | `buyTop`, `buyBottom`, `sellTop`, `sellBottom` | hộp OB đang hoạt động gần nhất mỗi phía  |

Registry `outputs` cập nhật thành các key trên (giữ `type`: line cho các
đường/mức, `marker` cho supertrend.dir và psar.value, `histogram` cho
macd.histogram, `box` cho 4 key của order-block). Test registry hiện tại chỉ
ràng buộc `order-block` outputs[0].type = "box" và warmup > 0 — giữ đúng.

## 3. Ngữ nghĩa chung

- **warmup(p)** = số nến (đếm từ 1) phải commit thì output CHÍNH đầu tiên
  mới khác null. Cập nhật registry cho khớp ở tham số mặc định:
  sma 20, ema 21, ema-cloud 55, supertrend 11, psar 2, vwap 1, bollinger 20,
  atr 15, rsi 15, stochastic 18, macd 26, adx 28, pivot 1, liquidity 5,
  order-block 15. (RSI 15 vì cần 14 lần thay đổi giá = 15 nến; stochastic 18
  vì %K cần 16, %D cần 18; ATR 15 và SuperTrend 11 vì TR chỉ tồn tại từ
  nến 2 — xem ADR-0004; xem mục 4.)
- **Giá trị null** cho mọi key cho tới khi đủ dữ liệu. Riêng macd:
  `macd` khác null từ nến 26, `signal`/`histogram` từ nến 34. Riêng adx:
  `plusDi`/`minusDi` từ nến 15, `adx` từ nến 28.
- **update(c)**: tính tạm trên nến đang chạy, KHÔNG ghi đè trạng thái đã
  commit. Gọi update nhiều lần với các biến thể của cùng nến đang chạy
  không được làm sai kết quả commit sau đó (TC-03). Cách làm: trạng thái
  chỉ lưu dữ liệu của nến ĐÃ ĐÓNG; update tính từ trạng thái đó + nến c.
- **commit(c)**: chốt nến c vào trạng thái, trả giá trị tính tới c.
- **Nến thiếu dữ liệu** (`missing === true`): bỏ qua hoàn toàn ở cả update
  và commit, trả lại record giá trị đã biết gần nhất (hoặc toàn null nếu
  chưa có gì). Không làm sai lệch trạng thái.
- **Tham số**: người dùng sửa được mọi tham số; `create(p)` dùng đúng p
  được truyền; validate tham số (period >= 1, v.v.), throw lỗi rõ ràng khi
  không hợp lệ.
- **Tính tăng dần**: không tính lại toàn bộ lịch sử mỗi tick; trạng thái chỉ
  giữ cửa sổ lăn / giá trị đệ quy cần thiết.

## 4. Công thức (mỗi bên implement ĐỘC LẬP từ đặc tả này)

Ký hiệu: nến đánh số từ 1; close[i], high[i], low[i], volume[i].
Mọi phép chia cho 0 xem mục "Trường hợp biên" bên dưới.

- **SMA(N)**: trung bình N giá đóng gần nhất. Khác null từ nến N.
- **EMA(N)**: k = 2/(N+1). Seed = SMA của N giá đóng đầu tiên (EMA tại
  nến N = seed); sau đó EMA = close*k + EMA_prev*(1-k). Khác null từ nến N.
- **EMA Cloud (fast=21, slow=55)**: 2 EMA độc lập, mỗi cái seed bằng SMA
  của chính nó. Null theo từng key: `fast` khác null từ nến 21, `slow`
  từ nến 55 (warmup 55 = lúc dải đầy đủ cả 2 đường). Quy tắc chung:
  mỗi key khác null ngay khi nó tính được; warmup(p) là lúc output
  CHÍNH đầy đủ (xem thêm macd/adx ở mục 3).
- **ATR(N) Wilder**: TR chỉ tồn tại từ nến 2 (cần giá đóng nến trước):
  TR = max(h-l, |h - prevClose|, |l - prevClose|). Seed = trung bình N TR
  đầu tiên (nến 2..N+1); sau đó ATR = (ATR_prev*(N-1) + TR)/N. Khác null
  từ nến N+1 (ATR(14) từ nến 15). Quy ước này khớp TA-Lib tới ~1e-15
  (ADR-0004); TR của nến 1 (h-l) KHÔNG dùng để seed ATR.
- **SuperTrend(atrPeriod=10, mult=3)**: hl2 = (h+l)/2; atr = ATR Wilder(10)
  theo quy ước trên (ATR(10) khác null từ nến 11).
  basicUpper = hl2 + mult*atr; basicLower = hl2 - mult*atr.
  Tại nến đầu tiên tính được (nến 11): trend = 1, finalUpper = basicUpper,
  finalLower = basicLower. Các nến sau:
  - finalUpper = (basicUpper < prevFinalUpper || prevClose > prevFinalUpper)
    ? basicUpper : prevFinalUpper
  - finalLower = (basicLower > prevFinalLower || prevClose < prevFinalLower)
    ? basicLower : prevFinalLower
  - trend: nếu prevTrend == 1 và close <= finalUpper → -1; nếu
    prevTrend == -1 và close >= finalLower → 1; còn lại giữ nguyên.
  - value = trend == 1 ? finalLower : finalUpper; dir = trend.
    Khác null từ nến 11 (do ATR(10) khác null từ nến 11).
- **PSAR(af=0.02, step=0.02, max=0.2)** — thuật toán Wilder, các quy tắc
  đã xác minh khớp TA-Lib tới ~5e-13 trên 5000 nến (ADR-0004):
  - trend_up = close[2] >= close[1] (2 nến đóng đầu tiên).
  - Nếu trend_up: sar = low[1]; ep = max(high[1], high[2]); af = step.
    Ngược lại: sar = high[1]; ep = min(low[1], low[2]); af = step.
  - Từ nến thứ 3 trở đi, với mỗi nến i:
    - sar_thô = sar_prev + af*(ep - sar_prev).
    - Clamp: trend_up thì sar = min(sar_thô, low[i-1], low[i-2]);
      trend_down thì sar = max(sar_thô, high[i-1], high[i-2]).
      NGOẠI LỆ: nến tính đầu tiên (nến 3) KHÔNG clamp — clamp chỉ dùng
      2 nến trước và không dùng nến khởi tạo (nến 1) làm mốc clamp.
    - Cập nhật EP/AF: trend_up và high[i] > ep thì ep = high[i],
      af = min(af + step, max); trend_down và low[i] < ep thì ep = low[i],
      af = min(af + step, max).
    - Đảo chiều — kiểm tra trên sar ĐÃ CLAMP, với so sánh BAO GỒM BẰNG:
      trend_up và low[i] <= sar → đảo chiều: trend_up = false; sar = ep;
      ep = low[i]; af = step. trend_down và high[i] >= sar → đảo chiều:
      trend_up = true; sar = ep; ep = high[i]; af = step. (Khi đảo chiều,
      sar mới = ep ĐÃ cập nhật với cực trị của nến hiện tại nếu có.)
  - value = sar của nến hiện tại. Khác null từ nến 2.
- **VWAP(session="UTC")**: reset khi ngày UTC của nến đổi (dựa trên ts).
  typical = (h+l+c)/3; value = Σ(typical*v)/Σ(v) từ đầu phiên tới nến
  hiện tại. Khác null từ nến đầu tiên của phiên (nếu Σv = 0 thì null).
- **Bollinger(N=20, stdDev=2)**: middle = SMA(N); sd = độ lệch chuẩn
  QUẦN THỂ (chia cho N) của N giá đóng gần nhất; upper = middle + stdDev*sd;
  lower = middle - stdDev*sd. Khác null từ nến N.
- **RSI(N=14) Wilder**: change = close - prevClose; gain = max(change, 0);
  loss = max(-change, 0). avgGain/avgLoss đầu tiên = trung bình N gain/loss
  đầu tiên (các lần thay đổi ở nến 2..N+1); sau đó
  avg = (avg_prev*(N-1) + giá trị hiện tại)/N. RS = avgGain/avgLoss;
  value = 100 - 100/(1+RS). ma = SMA(9) của các giá trị RSI. Khác null:
  value từ nến N+1 (= 15), ma từ nến N+9 (= 23).
- **Stochastic(kPeriod=14, smooth=3, dPeriod=3)**: rawK =
  100*(close - LL)/(HH - LL), LL/HH là min/max của low/high trong
  kPeriod nến gần nhất (kể cả nến hiện tại). k = SMA(smooth) của rawK;
  d = SMA(dPeriod) của k. Khác null: k từ nến 16, d từ nến 18.
- **MACD(fast=12, slow=26, signal=9)**: macd = EMA(fast) - EMA(slow)
  (mỗi EMA seed bằng SMA của chính nó). signal = EMA(signal) của macd,
  seed = SMA của 9 giá trị macd đầu tiên (nến 26..34) — seed NÀY CHÍNH LÀ
  giá trị signal tại nến 34. histogram = macd - signal. Khác null: macd
  từ nến 26, signal/histogram từ nến 34. (Bản đặc tả trước ghi nhầm 35;
  TA-Lib và pandas-ta đều bắt đầu signal ở nến 34 — ADR-0004.)
- **ADX/DMI(period=14) Wilder**: TR, +DM, -DM chỉ tồn tại từ nến 2
  (cần nến trước); tại nến 1 coi cả ba bằng 0. +DM = (high - prevHigh)
  nếu > 0 và > (prevLow - low), ngược lại 0; -DM = (prevLow - low) nếu
  > 0 và > (high - prevHigh), ngược lại 0. Làm mịn Wilder: seed = trung
  > bình 14 giá trị đầu tiên KỂ CẢ nến 1 (= 0), tức các nến 1..14; giá trị
  > làm mịn đầu tiên tại nến 14; sau đó smoothed = (prev*(N-1) + giá trị)/N.
  > plusDi = 100*smoothedPlusDM/smoothedTR; minusDi =
  > 100*smoothedMinusDM/smoothedTR. DX =
  > 100*|plusDi - minusDi|/(plusDi + minusDi). adx = làm mịn Wilder của DX,
  > seed = SMA của 14 giá trị DX đầu tiên (DX từ nến 15..28). Khác null:
  > plusDi/minusDi từ nến 15, adx từ nến 28. Quy ước seed này khớp TA-Lib
  > tới ~4e-14 trên 5000 nến (ADR-0004); cách đọc cũ (seed trên nến 2..15)
  > lệch tới ~1.5 và đã bị loại.
- **Pivot Points Classic, ngày**: khi ngày UTC đổi, tính từ H/L/C của
  NGÀY TRƯỚC (ngày đã đóng đủ): P = (H+L+C)/3; R1 = 2P - L; S1 = 2P - H;
  R2 = P + (H - L); S2 = P - (H - L); R3 = H + 2*(P - L); S3 = L - 2*(H - P).
  Mức không đổi trong ngày. Toàn null trong ngày đầu tiên (chưa có ngày
  trước); từ nến đầu tiên của ngày 2, mức = ngày 1.
- **Swing High/Low Liquidity (fractal=5)**: tâm i là swing high nếu
  high[i] > high[i-1], high[i] > high[i-2], high[i] >= high[i+1],
  high[i] >= high[i+2]; swing low tương tự với low (dấu ngược lại).
  Xác nhận được khi commit nến i+2. Mức còn hoạt động tới khi bị quét:
  swing high bị quét khi có nến đóng cửa với close > mức; swing low bị
  quét khi close < mức. Output: mức swing high/low ĐANG HOẠT ĐỘNG gần
  nhất (null nếu chưa có).
- **Order Block (displacementAtr=1.5)**: ATR(14) Wilder như trên; swing
  high/low theo luật fractal-5 như liquidity. Bullish OB: khi một nến
  đóng cửa trên swing high gần nhất (break), tìm nến GIẢM gần nhất
  (close < open) TRƯỚC nến break; displacement = close của nến break -
  low của nến giảm đó; nếu displacement >= 1.5 * ATR tại thời điểm break
  thì nến giảm đó là bullish OB: buyBottom = low, buyTop = high của nó.
  Bearish OB đối xứng (break xuống dưới swing low; nến TĂNG gần nhất
  trước break; displacement = high của nến tăng - close của nến break;
  sellTop = high, sellBottom = low). OB mất hiệu lực khi có nến đóng cửa
  xuyên qua hộp: bullish OB hết khi close < buyBottom; bearish OB hết khi
  close > sellTop. Output: OB đang hoạt động gần nhất mỗi phía.

**Quy ước break OB (đã chốt 29/11/2026 — "Model S"):** kiểm tra break
dùng ĐÚNG MỘT swing high/low MỚI XÁC NHẬN GẦN NHẤT (biến đơn: cập nhật
khi fractal mới xác nhận; bị xóa khi bị quét — swing đã bị quét không
gây break nữa, KHÔNG fallback về swing cũ hơn cho mục đích break).
Thứ tự xử lý mỗi nến: (a) kiểm tra quét/hết hiệu lực OB cũ → (b) kiểm
tra break với swing đã xác nhận TRƯỚC nến này → (c) xác nhận swing mới
(tâm = nến hiện tại − 2). Một swing chỉ gây break 1 lần (kể cả khi
displacement < 1.5×ATR nên không tạo OB). Khác với output liquidity
(mức ĐANG HOẠT ĐỘNG gần nhất, có fallback) và output OB (OB đang hoạt
động gần nhất, có fallback khi OB mới nhất mất hiệu lực). Cách đọc này
được xác nhận bằng thực nghiệm: hai implement độc lập (Python tham chiếu
và TypeScript) khớp 0 lệch / 5000 nến × 4 key; cách đọc có fallback
lệch 608 buy / 755 sell, cách đọc sweep bằng râu lệch 1492 / 1334.

**Trường hợp biên** (không ảnh hưởng đối chiếu trên fixture random walk
nhưng hai bên phải giống nhau): Stochastic HH == LL → rawK = 50. RSI
avgLoss == 0 và avgGain > 0 → 100; avgGain == 0 và avgLoss > 0 → 0; cả hai
== 0 → 50. ADX (plusDi + minusDi) == 0 → DX = 0. VWAP Σv == 0 → null.

## 5. Tham chiếu độc lập (B)

- Thử cài TA-Lib thật (timebox ~20 phút: cần thư viện C libta-lib; nếu
  không được thì thôi — KHÔNG tốn thêm thời gian). Nếu cài được: đối chiếu
  các chỉ báo TA-Lib có (SMA, EMA, ATR, RSI, MACD, BBANDS, STOCH, ADX,
  SAR) với Python tham chiếu; báo cáo sai lệch, đặc biệt PSAR (khởi tạo
  của TA-Lib có thể khác mục 4 — nếu khác, ghi rõ, không tự ý đổi định
  nghĩa GD2).
- Tham chiếu CHÍNH (bắt buộc): script Python độc lập, viết từ ĐẶC TẢ này
  (không đọc code TypeScript), dùng numpy/pandas, tính giá trị kỳ vọng cho
  cả 15 chỉ báo trên fixture 5000 nến. Có thể dùng thêm pandas-ta làm
  cross-check thứ hai (không phải ground truth).
- Fixture: mở rộng `fixtures/generate_fixtures.py` để sinh thêm
  `xauusd_m1_5000.csv` (5000 nến M1, bắt đầu 2026-11-27 00:00 UTC, random
  walk nối tiếp, seed cố định, ghi rõ trong README). Cập nhật
  `fixtures/README.md`. File kỳ vọng (JSON) commit kèm vào repo.
- Harness đối chiếu: test vitest `packages/indicators/src/reference.test.ts`
  (chạy được trong CI): đọc fixture CSV + JSON kỳ vọng, chạy từng def với
  `create(defaults)` + `commit()` qua toàn bộ nến, assert sai số tuyệt đối
  tối đa ≤ 1e-6 cho mỗi chỉ báo (so cả null/non-null). In rõ sai số lớn
  nhất từng chỉ báo khi fail.

## 6. Test của A (ngoài reference.test.ts của B)

- Mỗi chỉ báo: test giá trị trên chuỗi nhỏ tính tay, warmup (null trước,
  khác null đúng nến), tham số khác mặc định, trường hợp biên.
- TC-03: với mỗi chỉ báo (loop qua cả 15 def): commit N nến, ghi lại giá
  trị; update nhiều biến thể nến đang chạy → commit sau đó phải bằng kết
  quả commit trực tiếp không qua update; giá trị các nến đã chốt không đổi
  (so với chạy mới từ đầu).
- Test hiệu năng NFR-02 (`perf.test.ts`): 10 chỉ báo trên 5000 nến, đo thời
  gian update() trung bình mỗi tick (200 lần đo), assert ≤ 50 ms.
- Giữ test cũ pass (registry.test.ts). Chạy: `./node_modules/.bin/vitest run`,
  typecheck, eslint, prettier (pnpm không có trên PATH của máy ảo).

## 7. Đối chiếu TA-Lib (kết quả kiểm chứng 29/11/2026)

TA-Lib 0.8.3 cài được bằng pip wheel (không cần build C). Đối chiếu tham
chiếu Python với TA-Lib trên fixture 5000 nến (`fixtures/reference/crosscheck.py`):

| Chỉ báo               | Max diff vs TA-Lib             | Trạng thái                                                                                                                                                                                 |
| --------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SMA(20)               | 0.0                            | Khớp tuyệt đối                                                                                                                                                                             |
| EMA(21/55)            | ~5e-12                         | Khớp                                                                                                                                                                                       |
| RSI(14)               | 4e-14                          | Khớp                                                                                                                                                                                       |
| BBANDS (std quần thể) | 2.7e-12                        | Khớp                                                                                                                                                                                       |
| STOCH k/d             | ~5e-13                         | Khớp giá trị (TA-Lib chỉ bắt đầu k ở nến 18, đặc tả k từ nến 16 — khác null, không khác giá trị)                                                                                           |
| ATR(14)               | 1.8e-15                        | Khớp sau khi chốt quy ước seed mục 4 (TR từ nến 2)                                                                                                                                         |
| ADX/+DI/−DI           | ~4e-14                         | Khớp sau khi chốt quy ước seed mục 4 (nến 1 = 0)                                                                                                                                           |
| MACD signal/histogram | ~0 sau nến 34                  | Khớp sau khi sửa nến bắt đầu 35 → 34 (seed chính là giá trị tại 34)                                                                                                                        |
| MACD macd             | 0.016 @ nến 34 → ~0 ở nến ~500 | **Lệch transient đã biết**: hàm MACD của TA-Lib có seed nội bộ khác (macd của nó ≠ EMA12−EMA26 standalone của chính nó). Định nghĩa chuẩn (mỗi EMA seed SMA, khớp pandas-ta 0.0) được giữ. |
| PSAR                  | 4.5e-13, 0 nến lệch            | Khớp sau khi chốt quy tắc clamp/flip mục 4 (đã reverse-engineer từ TA-Lib)                                                                                                                 |

pandas-ta (cross-check thứ hai): MACD 0.0 tuyệt đối, EMA 0.0, SMA 4e-12,
ATR 3e-15, STOCH ~1e-13; RSI/ADX lệch transient do seed khác rồi hội tụ
về 0 sau nến ~500; BBANDS lệch bền vững ~0.07 vs pandas-ta vì pandas-ta
dùng độ lệch chuẩn mẫu (ddof=1), trong khi GD2/TA-Lib dùng quần thể — vs
TA-Lib vẫn khớp 2.7e-12 (xác nhận định nghĩa đặc tả đúng).

## 8. Mở rộng: chỉ báo AI (sau GD2 — NGOÀI PHẠM VI GD2)

Người dùng đã chọn (29/11/2026): làm CẢ HAI loại chỉ báo AI — (1) AI dự
báo xu hướng: xác suất tăng/giảm/đi ngang từ đặc trưng nến + 15 chỉ báo
chuẩn, mô hình nhỏ minh bạch, suy luận xác định trong TypeScript, KHÔNG
gọi API AI bên ngoài lúc chạy; (2) AI chấm điểm tín hiệu: điểm 0–100 +
độ tin cậy từ tín hiệu của 15 chỉ báo chuẩn để lọc nhiễu. Cả hai đều
phải backtest trên dữ liệu ngoài mẫu và ghi rõ không phải khuyến nghị
đầu tư. Phần AI là công việc mở rộng RIÊNG, làm SAU khi GD2 hoàn tất và
đã nộp biên bản — không thuộc phạm vi GD2, không làm thay đổi tiêu chí
xong của GD2. GD2 KHÔNG implement phần AI.

Kiến trúc giữ mở để chỉ báo AI cắm được vào đúng hợp đồng hiện có, không
cần sửa hợp đồng:

- Một chỉ báo AI cũng chỉ là một `IndicatorDef<P>` như 15 chỉ báo chuẩn:
  `id`, `name`, `placement`, `defaults`, `outputs`, `warmup(p)`,
  `create(p)` → `IndicatorState` với `update(c)` / `commit(c)`.
- Thêm vào bằng cách: tạo file module mới (ví dụ `ai-<ten>.ts`), thêm def
  vào `INDICATOR_DEFS` trong `defs.ts` và metadata vào
  `INDICATOR_REGISTRY`. Không hard-code "chỉ có 15 chỉ báo" ở đâu trong
  code ngoài test đếm registry hiện tại; `getDef(id)` và mọi vòng lặp phải
  làm việc với danh sách def có độ dài bất kỳ.
- Lưu ý cho lúc làm AI: hợp đồng hiện tại là ĐỒNG BỘ (update/commit trả
  về ngay). Nếu mô hình AI cần suy luận bất đồng bộ (gọi API / model nặng)
  thì khi đó mới quyết định: hoặc chạy suy luận đồng bộ cục bộ (model nhẹ,
  ONNX local), hoặc mở rộng hợp đồng (ví dụ `updateAsync`) — quyết định
  này để tới khi có phạm vi AI cụ thể, không làm trước trong GD2.
- Mọi logic AI (nếu cần key/model) tuân thủ cùng quy tắc: không hard-code
  key, không ghi key/log dữ liệu nhạy cảm vào log; model chạy local được
  ưu tiên để không phụ thuộc mạng lúc tính chỉ báo.
