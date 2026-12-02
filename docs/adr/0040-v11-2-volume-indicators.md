# ADR-0040 — V11-2: chỉ báo Volume/OBV/MFI + helper + CMF chỉ hiển thị

Ngày: 2026-12-02. Trạng thái: đã triển khai trên nhánh `v11-2-indicators`
(từ main `dcc0ddd`, rebase lên main `d4236ca` sau khi PR #13 merge),
chưa push, chưa mở PR, chờ R7 QC + CI Windows.
Lệnh: R6 (Ke-hoach-trien-khai-v1.2-R6.md §3). Cơ sở: doc v1.2 §5, doc
v1.1 §B2, D-24 (R6 chốt theo R3 Q5).

## 1. Phạm vi

- **Chỉ báo mới (P1):** Volume (cột + SMA, pane), OBV (pane), MFI14
  (pane). **CMF chỉ hiển thị "Không khả dụng"** — không tính toán.
- **Helper thuần** (không đăng ký registry, scoring ở V11-4b dùng trực
  tiếp trên chuỗi đã lưu): RVOL, phân vị (ATR14/Bollinger bandwidth),
  MA9(RSI).
- **ROC không làm** (D-24 — bỏ khỏi phạm vi v1.2).

## 2. Quyết định

### 2a. Quy tắc volume nghiêm ngặt (theo doc v1.2 §5 + TC-26)

Hàm dùng chung `isVolumeValueUsable(kind, volume)` trong
`packages/core/src/data-quality.ts`:

- Chỉ `"tick"` | `"exchange"` + volume hữu hạn + ≥ 0 mới dùng được;
  `"tick"` + volume ≤ 0 → không dùng được; `"exchange"` + volume = 0
  là hợp lệ (phút không có giao dịch).
- `"unknown"` (và mọi giá trị khác, kể cả `"none"` của D-18 ở V11-1b)
  → không dùng được. Volume âm không bao giờ hợp lệ.
- Chỉ báo volume trả **null** (không bịa số) khi nến có volume không
  dùng được: Volume SMA null cho tới khi đủ `period` nến hợp lệ liên
  tiếp; MFI null cho tới khi đủ `period` dòng tiền hợp lệ; OBV giữ
  giá trị cộng dồn cũ nhưng trả null ở nến đó; `prevClose`/`prevTypical`
  vẫn cập nhật theo giá đóng mới nhất.
- Nến `missing` trả giá trị cuối (theo mẫu RSI hiện có).
- Vàng XAUUSD chỉ có **tick volume** (AllTick) — không bao giờ ghi là
  khối lượng khớp lệnh thật; chỉ crypto qua Binance mới có volume thật.
  Nhãn hiển thị qua `volumeKindLabel(kind)` cùng file: `"tick"` →
  "Tick volume", `"exchange"` → "Khối lượng khớp lệnh", `"unknown"` →
  "Không rõ loại volume". Tiêu đề pane Volume trong app hiện nhãn này
  (lấy từ nến mới nhất).

### 2b. Công thức (chuẩn, đã đối chiếu độc lập — xem §4)

- **Volume SMA:** mặc định period 20 (khớp RVOL = volume/SMA20 ở §5).
- **OBV:** nến đầu tiên = 0 (chuẩn: OBV bắt đầu từ 0, cộng/trừ từ nến
  thứ 2 theo chiều giá đóng; đóng bằng → giữ nguyên).
- **MFI14:** typical price (H+L+C)/3, dòng tiền = typical × volume;
  typical tăng → dòng dương, giảm → dòng âm, **bằng → không tính vào
  bên nào** (giống quy ước RSI khi giá không đổi); MFI =
  100 − 100/(1 + dương/âm), 100 khi âm = 0 và dương > 0, 0 khi dương =
  0 và âm > 0, 50 khi cả hai = 0. Warmup = period + 1.
- **RVOL** = volume hiện tại / SMA(period) volume, mặc định period 20.
- **Phân vị** = (# giá trị ≤ giá trị mới nhất) / (# giá trị hợp lệ)
  × 100 trong `lookback` mục gần nhất (mặc định 100 nến — §5).
- **MA9(RSI)** = SMA 9 kỳ trên chuỗi RSI. **Bollinger bandwidth** =
  (upper − lower) / middle.
- **CMF:** def luôn trả null; registry đánh dấu `unavailableReason`;
  thư viện chỉ báo tắt nút "Thêm" + hiện lý do; `addIndicator` trong
  store từ chối thêm (phòng thủ). CMF chỉ tính lại khi có nguồn
  exchange volume cho vàng (GD9/MarketAPI) — không tự bật tính từ
  tick volume.

### 2c. Nhóm registry mới

Thêm nhóm `"Khối lượng"` (Volume/OBV/MFI/CMF) vào `IndicatorGroup`

- thư viện chỉ báo; thêm trường tùy chọn `unavailableReason` vào
  `IndicatorMeta`. Registry: 17 → 21 id; defs đồng bộ 1–1 với registry
  (đã kiểm bởi defs.test.ts, kể cả CMF — def null giữ bất biến đồng bộ).

## 3. Kiểm chứng (chạy thật, 2026-12-02)

- Unit test: fixture tính tay cho Volume/OBV/MFI (kể cả edge: nến
  đầu, đóng bằng, volume 0/âm, kind unknown, nến missing, update()
  không đổi trạng thái) + helper + registry + data-quality.
- **Đối chiếu độc lập trên 5000 nến thật** (fixture
  `xauusd_m1_5000.csv`, cùng fixture của TC-02): cài đặt Python độc
  lập cho Volume SMA20/OBV/MFI14 so với output của 3 def TS —
  maxDiff: volume.value 0, volume.sma 1,4e-14, obv 0, mfi 2,8e-14
  (chỉ sai số làm tròn thứ tự cộng), **0 nullMismatch**. Script
  Python + test tạm đã xóa sau khi đối chiếu (không commit).
- Full suite + coverage, typecheck root + desktop, ESLint, Prettier,
  Vite build: **139 file, 1133/1133 pass** (baseline b8fc106:
  1106/1106, +27 test mới V11-2); coverage **Lines 97,89% |
  Branches 89,66% | Functions 97,72%** — cao hơn baseline
  (97,83/89,37/97,65), không tụt. Typecheck root + desktop OK,
  ESLint OK, Prettier OK trên file đổi, Vite build OK (14,78s).
  Sau rebase lên main d4236ca: **139 file, 1134/1134 pass**
  (1107 baseline mới + 27 test V11-2), coverage 97,89/89,64/97,72.
  **Đối chiếu số test M-01 (R7 QC PR #15, 02/12):** 27 = **23 định
  nghĩa `it(` mới trong diff + 4 case `it.each` của tc03.test.ts**
  (file này KHÔNG đổi trong diff — `it.each(INDICATOR_DEFS…)` ở
  dòng 65 sinh 1 case/định danh; registry 17 → 21 id nên tc03 tăng
  18 → 22 case, đúng +4). Giả thuyết file test tạm đã bác bỏ bằng
  chạy thật: cây đã commit, không còn file tạm, vẫn chạy 1134/1134;
  so sánh số test từng file giữa baseline d4236ca và head (JSON
  reporter) chỉ ra đúng tc03.test.ts +4, các file còn lại khớp số
  R7 đếm. Tổng số 1134 giữ nguyên — không sửa số, chỉ ghi rõ cách
  đếm này để R7 kiểm lại bằng đọc.
  Lưu ý: 1 lần chạy toàn bộ có 4 fail (ai-reference, ai-backtest,
  tc03, series perf) — chạy lại toàn bộ xanh 1133/1133; 3 file
  nghi ngờ pass 34/34 khi chạy riêng; đây là flaky khi chạy song song
  dưới tải (đã biết từ hotfix #3, R6 quyết điều tra riêng sau 04/12),
  không phải do V11-2.

## 4. Giới hạn đã biết (ghi rõ, không giấu)

- **File tham chiếu TC-02 (`expected_5000.json`) chưa có 4 chỉ báo
  mới** — chỉ đối chiếu độc lập một lần ở §3 (không ghi vào file
  tham chiếu chung; việc mở rộng file tham chiếu để R3/R7 quyết sau).
- **Render volume trên React thật chưa kiểm bằng mắt** — ChartCell
  dùng sẵn cơ chế histogram (MACD) + pane (RSI) nên không sửa logic
  vẽ; vẫn cần Founder kiểm tay trên bản v0.2.0 (cột volume + nhãn
  "Tick volume" hiện đúng).
- Dữ liệu demo/replay có volumeKind "unknown" → Volume/OBV/MFI trả
  null (đúng thiết kế: không bịa volume cho dữ liệu mẫu).
- Test hiệu năng `advance 1 nen moi nhanh` (series.test.ts) từng fail
  1 lần 72 ms > 50 ms khi chạy song song, pass 3/3 khi chạy riêng —
  flaky có sẵn do tải máy, không liên quan V11-2 (test chỉ dùng 10
  def cũ); ghi nhận để R7 biết, không sửa ngưỡng trong PR này.
- OBV bắt đầu từ 0 (không phải volume nến đầu) — quy ước chuẩn,
  chỉ ảnh hưởng giá trị tuyệt đối, không ảnh hưởng so sánh tương đối
  (OBV > EMA20(OBV) ở V11-4b).
