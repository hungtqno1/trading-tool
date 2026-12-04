# Fixtures — dữ liệu mẫu

- `xauusd_m1.csv` — 48 nến M1 XAUUSD, từ 2026-11-28 00:00 UTC.
- `btcusdt_m1.csv` — 48 nến M1 BTCUSDT, cùng mốc thời gian.
- `xauusd_m1_1day.csv` — 1440 nến M1 XAUUSD, thứ Sáu 2026-11-27 00:00 → 24:00 UTC (TC-01).
- `xauusd_m9_expected.csv` — 160 nến M9 kỳ vọng, gộp độc lập bằng script Python từ file 1day (TC-01).
- `xauusd_m1_weekend.csv` — 240 nến M1 XAUUSD, 2 khối: thứ Sáu 2026-11-27 21:00–23:00 UTC và Chủ nhật 2026-11-29 21:00–23:00 UTC (TC-11).
- Cột: `ts,open,high,low,close,volume` (ts = epoch ms).

Sinh lại 3 file mới bằng script (seed cố định, tái tạo được):

```sh
python3 fixtures/generate_fixtures.py
```

Script: `generate_fixtures.py` (random walk từ ~3669, seed 20261127 cho
ngày thứ Sáu, seed 20261129 cho khối cuối tuần; khối cuối tuần nối tiếp
giá đóng cuối ngày thứ Sáu; file 5000 nến dùng lại seed 20261127 nên
1440 nến đầu giống hệt file 1day rồi nối tiếp).

**Đây là dữ liệu mẫu tổng hợp (random walk), KHÔNG phải giá thật.**
Chỉ dùng cho unit test / replay (TC-01...). Giá trị kỳ vọng cho đối chiếu
chỉ báo với TA-Lib (mục 12, TC-02) sẽ được bổ sung ở Giai đoạn 2.

## V11-4b — TC-30 / TC-37 / TC-38 (Decision Engine)

**Tất cả là dữ liệu mẫu tổng hợp, KHÔNG phải giá thật.** Sinh lại:

```sh
python3 fixtures/generate_fixtures.py    # TC-30 (CSV + JSON tham chiếu)
python3 fixtures/generate_tc37_tc38.py  # TC-37 + TC-38 (đoạn làm tay)
```

- **TC-30** — `xauusd_h4_600.csv` (600 nến H4 XAUUSD) +
  `reference/tc30_ema200_expected.json` (EMA200 tham chiếu).
  Sinh bởi `gen_tc30()` trong `fixtures/generate_fixtures.py`:
  random walk từ 4260,00, **seed 20261204**, lưới H4 chỉ trong giờ mở cửa
  (bỏ qua các slot nằm trọn trong cửa sổ đóng cửa cuối tuần) từ thứ Hai
  2026-11-30 00:00 UTC; 598 nến thật + **2 nến filler thứ Bảy 05/12/2026
  00:00 và 04:00 UTC** (OHLC phẳng = giá đóng nến thật trước đó), chèn
  theo đúng thứ tự thời gian. EMA200 tham chiếu: **TA-Lib 0.8.3**
  (`talib.EMA(close, 200)`) trên 598 giá đóng **đã lọc filler** (M-01),
  đối chiếu chéo với implementation EMA Python độc lập thứ hai
  (seed = SMA 200 nến đầu, cùng quy ước với `fixtures/reference/
reference.py` và `packages/indicators/src/ema.ts`) — lệch lớn nhất
  **2,274e-11**, ghi trong `meta`. Nếu TA-Lib không có sẵn, script dùng
  implementation độc lập làm tham chiếu chính và ghi rõ `method` trong
  `meta` (cài TA-Lib: `pip install --break-system-packages TA-Lib`).
  JSON dạng `{"meta": {...}, "values": {"ema200": [...]}}` (598 giá trị,
  null ở 199 nến đầu, xếp theo 598 nến đã lọc). Test:
  `packages/indicators/src/tc30-ema200.test.ts` (EMA200 lệch ≤ 1e-6,
  cả toàn bộ 399 giá trị khác null lẫn riêng 100 nến cuối),
  `packages/core/src/tc30-warmup.test.ts` (lọc → 598, nến straddle
  thứ Sáu 20:00 được giữ, crypto không bị lọc),
  `packages/decision/src/tc30-insufficient-data.test.ts` (provider trả
  < 600 nến → `warmupReady = false` → INSUFFICIENT_DATA).
- **TC-37** — `tc37_regime_segments.json`: 6 đoạn regime làm tay
  (uptrend, downtrend, range, high_volatility_atr, uncertain,
  high_volatility_priority), mỗi đoạn = 1 `RegimeInput` trực tiếp cho
  `detectRegime` + 10 nến đóng tay làm minh họa hướng giá (giá đóng
  nến cuối = `input.close`). Giá trị chỉ báo (EMA/ADX/DI/phân vị) **đặt
  tay theo đúng ngưỡng thiết kế §2** (HIGH_VOLATILITY: phân vị ATR ≥ 90
  hoặc spread/ATR > 0,15; UPTREND/DOWNTREND: ADX ≥ 25; RANGE: ADX < 20
  và phân vị độ rộng Bollinger ≤ 50) — không tính ngược từ nến, vì mục
  đích là kiểm tra logic phân loại của detector, không phải tính chỉ báo;
  xem trường `method` từng đoạn. Sinh bởi script
  `fixtures/generate_tc37_tc38.py` (không đưa vào `generate_fixtures.py`
  vì đoạn làm tay, không phải random walk — muốn sinh lại thì chạy script
  đó; nội dung JSON đã commit là nguồn chính). Test: `packages/regime/src/tc37-fixture.test.ts`
  (đọc từ fixture file, không hard-code lại số trong test).
- **TC-38** — `tc38_sell_capped.json`: 1 `ScoreInput` làm tay (entry H1,
  UPTREND) + input Gate. SELL mạnh toàn diện: EMA50 < EMA200, close <
  EMA50, EMA21 < EMA55, SuperTrend down, −DI > +DI, ADX 30; RSI 38 <
  50 và < MA9 45, MACD hist −0,8 < 0 và giảm, Stoch %K 30 < %D 40;
  S1–S3 SELL đạt hết với ATR14 = 5 (vùng kháng cự [2992, 3000] cách
  close 2 ≤ 0,5×ATR; close < swing low 2996; hỗ trợ gần nhất phía dưới
  cách 20 ≥ 1,5×ATR); X1 = 1 (phân vị ATR 50, spread null → hệ số 1);
  MTF DOWNTREND cả 2 khung → F1 = F2 = 1 cho SELL; volume "none" →
  nhóm Volume loại khỏi A (A = 85) → raw SELL = 100, raw BUY = 11,76
  → Gate chặn trần SELL = 60 < 75 → WAIT, lý do REGIME_CAP. Sinh bởi
  script `fixtures/generate_tc37_tc38.py` (lý do như TC-37). Test:
  `packages/decision/src/tc38-fixture.test.ts`.

## Dữ liệu thật cho huấn luyện AI (2026-11-29)

- `btcusdt_m1_30d.csv` — **43.666 nến M1 BTCUSDT THẬT**, 2026-10-30 00:00
  → 2026-11-29 07:45 UTC, 0 khoảng trống. Nguồn: Binance public REST qua
  mirror `https://data-api.binance.vision/api/v3/klines` (không cần key),
  44 lần gọi, tối đa 1000 nến/lần, phân trang theo thời gian. Tải lại:
  `python3 scripts/train_ai_trend.py --download`.
- `reference/ai_backtest_heldout.json` — số liệu backtest ngoài mẫu của
  2 chỉ báo AI trên tập held-out (8.729 mẫu, 2026-11-23 06:12 →
  2026-11-29 07:40 UTC), sinh bởi harness
  `packages/indicators/src/ai/eval.ts`, đối chiếu bằng test
  `packages/indicators/src/ai/ai-backtest.test.ts`. Báo cáo đọc:
  `docs/ai-backtest.md`. Sinh lại:
  `UPDATE_AI_BACKTEST_REPORT=1 ./node_modules/.bin/vitest run packages/indicators/src/ai/ai-backtest.test.ts`.
- Dùng để huấn luyện ngoại tuyến chỉ báo AI dự báo xu hướng (`ai-trend`,
  xem `docs/ai-model.md` mục 1.4 và `scripts/train_ai_trend.py`).
  KHÁC với các file `*_m1*.csv` còn lại trong thư mục này (random walk
  tổng hợp, chỉ dùng cho unit test / replay) — không dùng file thật này
  cho test TC-01/TC-02 (kết quả kỳ vọng của chúng gắn với fixture tổng hợp).

## Giai đoạn 2 — tham chiếu độc lập 15 chỉ báo (TC-02)

- `fixtures/reference/reference.py` — tham chiếu Python độc lập, viết từ
  đặc tả `docs/gd2-indicator-spec.md` mục 4 (không đọc code TypeScript).
  Chạy lại: `python3 fixtures/reference/reference.py`.
- `fixtures/reference/expected_5000.json` — giá trị kỳ vọng cho cả 15 chỉ
  báo trên `xauusd_m1_5000.csv` (5000 nến), dạng
  `{"meta": {...}, "values": {<id>: {<key>: [v | null, ...]}}}`.
  Nến đầu tiên khác null (đếm từ 1): sma 20, ema 21, ema-cloud 21/55,
  supertrend 11, psar 2, vwap 1, bollinger 20, atr 15, rsi 15 (ma 23),
  stochastic k 16 / d 18, macd 26 (signal/histogram 34), adx 28
  (plusDi/minusDi 15), pivot 1441 (nến đầu ngày 2), liquidity 6/10,
  order-block buy 72 / sell 36. SHA256 của file sau khi cập nhật theo
  ADR-0004 (2026-11-29):
  `706f626a42ae7c7732f58ddf41147cb2bbd0ff6505be7041d9985faee87baf78`
  (SHA cũ trước ADR-0004:
  `03cc41104c866a92f0f7b091fc57d882a3a5425342e1012dfa0f7d2ac23f1b09`).
  Lưu ý: order-block sell đổi 27 → 36 là hệ quả trực tiếp của việc sửa
  seed ATR — break ở nến 27 có displacement 3.300, ngưỡng cũ
  1.5×ATR = 3.269 (đạt) nhưng ngưỡng mới 3.314 (không đạt) nên OB
  sell đầu tiên dời sang nến 36.
- `fixtures/reference/crosscheck.py` — đối chiếu tham chiếu với TA-Lib
  thật (0.8.3, `pip install --break-system-packages TA-Lib`) và pandas-ta
  (0.4.71b0, chỉ cài được trong venv — xem đầu file). Kết quả sau khi
  cập nhật theo ADR-0004 (2026-11-29): SMA 0.0, EMA ~5e-12, RSI ~4e-14,
  BBANDS ~3e-12, STOCH ~5e-13, ATR ~2e-15, ADX/+DI/-DI ≤ ~4e-14,
  PSAR 0 nến lệch > 1e-6 (max ~5e-13) — tất cả khớp TA-Lib. Chỉ còn
  MACD lệch transient vs hàm MACD của TA-Lib (macd tối đa 0.016 @ nến 34,
  signal 0.034 @ nến 34, histogram 0.018 @ nến 34; cả ba dưới 1e-6 từ
  nến ~100) do seed nội bộ của hàm MACD TA-Lib — đã biết, định nghĩa
  chuẩn được giữ vì khớp pandas-ta tuyệt đối (0.0 cả 3 đường). Chi tiết
  xem log chạy script và `docs/adr/0004-gd2-doi-chieu-ta-lib.md`.
- `packages/indicators/src/reference.test.ts` — harness vitest: đọc fixture
  CSV + JSON kỳ vọng, chạy từng def `create(defaults)` + `commit()` qua
  toàn bộ 5000 nến, assert sai số tuyệt đối tối đa ≤ 1e-6 mỗi chỉ báo.
