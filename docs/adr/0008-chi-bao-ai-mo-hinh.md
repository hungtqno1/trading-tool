# ADR-0008 — Chỉ báo AI: mô hình, đặc trưng, dữ liệu, market-context

Ngày: 2026-11-29 · Trạng thái: Chấp nhận (bản nháp cho điều phối viên
duyệt) · Phạm vi: 2 chỉ báo AI (`ai-trend`, `ai-score`), ngoài phạm vi
GD2 (đặc tả GD2 mục 8) · Tài liệu mô hình đầy đủ: `docs/ai-model.md` ·
File trọng số: `packages/indicators/src/ai/weights-v1.json` · Script:
`scripts/train_ai_trend.py`

## Bối cảnh

Người dùng đã chọn (29/11/2026) làm CẢ HAI chỉ báo AI sau GD2: (1) AI dự
báo xu hướng — xác suất tăng/giảm/đi ngang; (2) AI chấm điểm tín hiệu —
điểm 0–100 + độ tin cậy từ 15 chỉ báo chuẩn. Cả hai phải cắm vào đúng
hợp đồng `IndicatorDef` hiện có (chỉ nhận `Candle`), suy luận xác định
trong TypeScript, không gọi API AI bên ngoài lúc chạy, và phải backtest
ngoài mẫu với nhãn "Không phải khuyến nghị đầu tư".

## Quyết định 1 — Hồi quy logistic đa lớp thay vì cây / quy tắc / mạng nơ-ron

**Chọn:** hồi quy logistic đa lớp (softmax) tuyến tính, 3 lớp, 10 đặc
trưng — toàn bộ mô hình là ma trận 3×10 + bias 3 số.

**Lý do:**

- Minh bạch hoàn toàn: mọi hệ số đọc được trong `docs/ai-model.md`
  mục 1.5, suy luận là một phép nhân ma trận + softmax — đúng yêu cầu
  "mô hình nhỏ minh bạch" của người dùng.
- Chạy đồng bộ trong TypeScript mà không cần thư viện ML, không cần
  ONNX, không cần mở rộng hợp đồng `IndicatorDef` (đặc tả GD2 mục 8 đã
  dự phòng trường hợp mô hình nặng — không cần tới).
- Cây quyết định / rừng khó diễn giải hệ số từng đặc trưng và khó cài
  đặt tay chính xác trong TypeScript strict; mạng nơ-ron là hộp đen và
  thừa cho 10 đặc trưng trên dữ liệu M1 nhiễu.
- Kết quả đo được (mục "Hậu quả") cho thấy mô hình tuyến tính chỉ hơn
  baseline một chút — đó là giới hạn của dữ liệu, không phải của họ mô
  hình; một mô hình phức tạp hơn trên cùng dữ liệu này có nguy cơ overfit
  cao hơn mà không có bằng chứng cải thiện ngoài mẫu.

## Quyết định 2 — 10 đặc trưng, chuẩn hoá theo ATR

Danh sách và định nghĩa toán học đầy đủ ở `docs/ai-model.md` mục 1.1:
độ dốc EMA21/ATR, khoảng cách giá–EMA55/ATR, độ tách EMA Cloud/ATR,
RSI−50, ADX/100, MACD histogram/ATR, lợi suất 5 nến/ATR, vị trí giá
trong Bollinger, Stochastic %K−50, SuperTrend dir.

**Lý do chọn:**

- Tất cả tính được từ nến + đầu ra của 15 chỉ báo chuẩn ở tham số mặc
  định — chỉ báo AI tự chạy các chỉ báo con bên trong qua cùng
  update/commit, không cần dữ liệu ngoài `Candle`.
- Chuẩn hoá theo ATR (thay vì giá tuyệt đối) để cùng một mô hình dùng
  được cho BTC (giá ~60.000) và vàng (~4.000) mà không cần huấn luyện
  lại thang đo — quan trọng vì v1 chỉ có dữ liệu BTC (Quyết định 4).
- Nhỏ và giải thích được: mỗi đặc trưng có ý nghĩa kinh tế rõ ràng
  (xu hướng / động lượng / vị trí trong biên độ / độ mạnh xu hướng).
  Không dùng đặc trưng từ pivot / liquidity / order-block vì chúng là
  mức giá, không phải tín hiệu hướng theo thời gian thực.
- Warmup 55 nến (do EMA55) — chấp nhận được cho M1 (55 phút dữ liệu).

## Quyết định 3 — Horizon H = 5 nến, ngưỡng đi ngang ±0,5 ATR

**Lý do:** H = 5 phút khớp chu kỳ cảnh báo của app (Pre-signal ≥ 60 s
trước khi nến đóng). Ngưỡng ±0,5 ATR chuẩn hoá theo biến động và cho
lớp đi ngang chiếm 21,9% tập train — không quá hiếm, không áp đảo.

**Các phương án đã thử và loại** (đo trên tập train, không chỉnh trên
held-out): H = 15 (train 0,4650 so baseline 0,4536, vẫn suy biến lớp
sideways), H = 30 (train 0,4790 so baseline 0,4727, vẫn suy biến),
ngưỡng ±1,0 ATR (lớp sideways áp đảo, mô hình đoán toàn sideways),
trọng số lớp cân bằng tần suất (train 0,3742 — thấp hơn cả baseline
train 0,4027).

## Quyết định 4 — Dữ liệu thật BTCUSDT thay vì fixture tổng hợp

**Chọn:** nến M1 thật của BTCUSDT từ Binance public REST qua mirror
`data-api.binance.vision` (không cần key), 43.666 nến,
2026-10-30 → 2026-11-29 UTC, lưu `fixtures/btcusdt_m1_30d.csv`.

**Lý do:** fixture `btcusdt_m1.csv` hiện có chỉ có 48 nến random walk —
không đủ và không phải giá thật. Dữ liệu tổng hợp không chứa cấu trúc
thị trường thật (biến động theo cụm, mean-reversion nội ngày) nên mô
hình học từ đó là vô nghĩa. Binance mirror đã kiểm chứng gọi được từ
máy này, không cần key, không tốn phí.

**Hệ quả:** mô hình v1 là mô hình **của BTC, dùng tạm cho vàng**.
Huấn luyện riêng cho XAUUSD cần dữ liệu vàng thật (cần key Twelve Data
— chưa được cấp). Ghi rõ trong tài liệu và trong file trọng số; không
khẳng định hiệu quả trên vàng.

## Quyết định 5 — Market-context: KHÔNG dùng ở v1

**Chọn:** chỉ báo AI v1 không nhận cờ sự kiện kinh tế.

**Lý do:**

1. Hợp đồng `IndicatorState` chỉ nhận `Candle`; đưa sự kiện vào đòi mở
   rộng hợp đồng trước khi có nhu cầu đã chứng minh.
2. Không có bằng chứng đo được rằng cửa sổ ±30 phút quanh sự kiện tác
   động cao thay đổi phân phối hướng giá 5 phút của BTCUSDT theo cách
   mô hình tuyến tính dùng được. Tier free của FXMacroData không có giá
   trị forecast (ADR-0007), lịch poll 6 giờ/lần — dữ liệu quá thưa cho
   đặc trưng M1.
3. Giảm độ tin cậy máy móc quanh mọi sự kiện "high" sẽ làm nhiễu đúng
   lúc thị trường biến động mạnh nhất mà không có căn cứ định lượng.

**Đề xuất tương lai (không implement):** phương thức tùy chọn
`setEventContext(events)` chỉ trên state của riêng chỉ báo AI, mặc
định tắt; khi nến nằm trong ±30 phút của sự kiện `impact = "high"`
cùng symbol thì nhân confidence với 0,5 và gắn cờ — không đổi xác suất
hay score. Chỉ áp dụng sau khi có backtest đo được tác động.

## Quyết định 6 — Trọng số chấm điểm tín hiệu đặt tay, không fit

**Chọn:** `ai-score` là quy tắc gộp có trọng số đặt bằng lập luận
(`docs/ai-model.md` mục 2): 12/15 chỉ báo chuẩn có luật chuyển thành
tín hiệu hướng sᵢ ∈ [−1, +1] + trọng số wᵢ (tổng 16,0);
`score = 50 + 50·Σ(wᵢ·sᵢ)/Σwᵢ`; `confidence = |Σ(wᵢ·sᵢ)/Σwᵢ|`
(độ đồng thuận, không phải xác suất).

**Lý do:**

- Minh bạch và kiểm chứng được bằng tay (ví dụ tính tay đầy đủ trong
  tài liệu mục 2.3: nến 2026-11-29 07:45 UTC → score 28,31,
  confidence 0,4338, đồng thuận 10/12).
- Liquidity và order-block bị loại có lý do ghi rõ: mức giá không mang
  hướng nếu không kèm ngữ cảnh.
- Không fit trọng số trên held-out: tập held-out chỉ để đo, không để
  chỉnh. Fit trọng số trên 8.729 mẫu M1 nhiễu sẽ overfit và tạo cảm
  giác chính xác giả.
- Cơ chế lọc nhiễu chính là ADX: tín hiệu ADX nhân với ADX/100 nên xu
  hướng yếu thì tín hiệu yếu theo; khi các chỉ báo triệt tiêu nhau thì
  confidence → 0 và score → 50.

## Hậu quả và giới hạn (đo thật, 2026-11-29)

- `ai-trend` v1: accuracy held-out **0,4066** vs baseline lớp đa số
  **0,3800** (+2,66 điểm). **Mô hình không bao giờ đoán lớp sideways
  theo argmax** (precision/recall lớp này = 0) — UI phải hiển thị cả 3
  xác suất, không chỉ nhãn argmax. Chi tiết đầy đủ: `docs/ai-model.md`
  mục 1.6.
- Trọng số có phiên bản (`weights-v1.json`): huấn luyện lại chỉ cần
  thay file JSON + cập nhật tài liệu, không đổi code TypeScript.
- Chưa làm (cho agent implement sau): `ai-trend.ts` / `ai-score.ts`
  trong `packages/indicators/src/`, đăng ký def + registry, test đối
  chiếu suy luận TS với Python (sai số ≤ 1e-6), test warmup/null và
  TC-03. Chưa có backtest `ai-score` trên held-out (quy tắc đặt tay —
  đo sau khi implement, không chỉnh trọng số theo kết quả đo).
- Mọi đầu ra gắn nhãn "Không phải khuyến nghị đầu tư"; cấm từ
  "tín hiệu VIP"; không hứa lợi nhuận.
