# ADR-0004 — GĐ2: chốt quy ước seed và quy tắc PSAR theo TA-Lib

Ngày: 2026-11-29 · Trạng thái: Chấp nhận · Phạm vi: Giai đoạn 2 (15 chỉ báo)

## Bối cảnh

Đặc tả GD2 ban đầu (`docs/gd2-indicator-spec.md`) viết công thức theo
Wilder/sách giáo khoa, nhưng một số điểm có nhiều cách đọc (cửa sổ seed,
nến bắt đầu, quy tắc clamp/flip của PSAR). Agent tham chiếu độc lập đã cài
được TA-Lib 0.8.3 (pip wheel manylinux, không cần build C) và đối chiếu
tham chiếu Python với TA-Lib trên fixture 5000 nến. Ba điểm lệch lớn
(ADX ~1.5, ATR 0.073, PSAR 41 nến lệch) đều do quy ước seed/khởi tạo,
không phải lỗi công thức. Điều phối viên đã phân xử bằng thực nghiệm
(script thăm dò độc lập so với TA-Lib) thay vì đoán.

## Quyết định

### 1. ADX/DMI — seed làm mịn trên nến 1..14, nến 1 = 0

TR, +DM, -DM tại nến 1 coi bằng 0 (chưa có nến trước). Seed làm mịn Wilder
= trung bình 14 giá trị đầu (nến 1..14); giá trị làm mịn đầu tiên tại
nến 14; +DI/-DI khác null từ nến 15; ADX seed = trung bình 14 giá trị DX
đầu (nến 15..28), khác null từ nến 28. Cách đọc cũ (seed trên nến 2..15)
lệch tới ~1.5 và bị loại. Kiểm chứng: max diff vs TA-Lib ~4e-14 trên
5000 nến (cả +DI, -DI, ADX).

### 2. ATR — TR chỉ tồn tại từ nến 2, seed trên nến 2..N+1

TR cần giá đóng nến trước nên TR đầu tiên ở nến 2. Seed ATR(N) = trung
bình N TR đầu (nến 2..N+1); ATR khác null từ nến N+1 (ATR(14) từ nến 15,
ATR(10) từ nến 11). Cách đọc cũ (TR nến 1 = h-l, seed nến 1..14) lệch
tới 0.073 và bị loại. Kiểm chứng: max diff vs TA-Lib 1.8e-15.
Hệ quả: warmup ATR 14 → 15, SuperTrend 10 → 11 (do ATR(10) bên trong);
warmup OB giữ 15.

### 3. MACD signal — bắt đầu ở nến 34, không phải 35

Signal = EMA(9) của MACD, seed = SMA của 9 giá trị MACD đầu (nến 26..34);
seed NÀY CHÍNH LÀ giá trị signal tại nến 34. Bản đặc tả trước ghi nhầm 35.
TA-Lib và pandas-ta đều bắt đầu signal ở nến 34. Warmup MACD giữ 26
(output chính = đường macd).

### 4. MACD macd — GIỮ định nghĩa chuẩn, không theo quirk của TA-Lib

Hàm MACD của TA-Lib có seed nội bộ khác: macd của nó ≠ EMA12−EMA26
standalone của chính nó (lệch tối đa 0.016 @ nến 34, hội tụ về ~0 ở nến
~500; thử seed EMA bằng close đầu tiên còn tệ hơn: 0.234). Định nghĩa
chuẩn (mỗi EMA seed bằng SMA) được giữ vì: khớp pandas-ta tuyệt đối (0.0),
nhất quán nội bộ với chỉ báo EMA của chính thư viện, và đúng tài liệu
thiết kế (MACD = EMA12 − EMA26). Lệch transient vs hàm MACD của TA-Lib
được ghi nhận công khai, không giấu.

### 5. PSAR — chốt quy tắc clamp và flip theo TA-Lib (reverse-engineer)

Khởi tạo như đặc tả (trend từ close[2]>=close[1]; SAR = low[1]/high[1];
EP = max(high[1],high[2]) / min(low[1],low[2]); AF = step). Hai điểm
chốt sau khi thử nhiều biến thể và đối chiếu từng nến:

- **Clamp**: SAR clamp theo cực trị 2 nến trước, NHƯNG không dùng nến
  khởi tạo (nến 1) làm mốc — tương đương: nến tính đầu tiên (nến 3)
  không clamp. (Biến thể clamp đủ từ nến 3 lệch 41 nến; clamp 1 nến
  lệch 1500 nến.)
- **Flip**: kiểm tra trên SAR ĐÃ CLAMP, với so sánh BAO GỒM BẰNG —
  uptrend đảo khi low <= SAR, downtrend đảo khi high >= SAR. (So sánh
  nghiêm ngặt </> lệch 28 nến; kiểm tra trên SAR chưa clamp lệch 461 nến.)
- Khi đảo chiều, SAR mới = EP (đã cập nhật với cực trị nến hiện tại nếu có).

Kiểm chứng: 0 nến lệch > 1e-6, max diff 4.5e-13 trên 5000 nến.

### 6. Các chỉ báo còn lại — không đổi

SMA, EMA, RSI, Bollinger (std quần thể), Stochastic khớp TA-Lib ở mức
sai số float (≤ ~5e-12); STOCH chỉ khác null-pattern (TA-Lib bắt đầu cả
k và d ở nến 18, đặc tả k từ nến 16 — giá trị giống nhau). VWAP, Pivot,
Liquidity, Order Block không có trong TA-Lib; giữ định nghĩa đặc tả.

## Hệ quả

- `docs/gd2-indicator-spec.md` đã cập nhật: mục 3 (warmup ATR 15,
  SuperTrend 11; MACD signal từ 34), mục 4 (ATR, SuperTrend, PSAR, MACD,
  ADX), mục 7 mới (bảng đối chiếu TA-Lib).
- Tham chiếu Python (`fixtures/reference/reference.py`) và file kỳ vọng
  phải cập nhật theo các quyết định 1–3, 5 rồi sinh lại
  `expected_5000.json` (SHA sẽ đổi — ghi lại SHA mới).
- Code TypeScript implement theo đặc tả đã sửa; harness đối chiếu
  (`reference.test.ts`) so với tham chiếu Python ở mức ≤ 1e-6.
- Tiêu chí xong GD2 không đổi; các lệch transient đã biết vs TA-Lib
  (chỉ còn MACD macd 0.016 đầu series) được báo cáo công khai trong biên
  bản bàn giao, không tính là fail TC-02 (TC-02 so với tham chiếu Python
  theo đặc tả đã chốt; TA-Lib là cross-check).
