# Biên bản bàn giao — Vòng cải thiện chỉ báo AI `ai-trend` (giữ v1)

Ngày: 2026-11-29 · Dự án: GoldPulse Desktop · Tài liệu thiết kế: §11
(quy tắc bàn giao: repo + commit, hướng dẫn build/cài, báo cáo test,
việc chưa xong) · Báo cáo thử nghiệm:
`docs/ai-improvement-experiments.md` · Quyết định: `docs/adr/0011-ai-cai-thien-giu-v1.md`
· Người nhận bàn giao: điều phối viên / người dùng

**Kết luận trước: mục tiêu accuracy ≥ 80% cho mô hình dự báo
(`ai-trend`) KHÔNG đạt theo bất kỳ định nghĩa hợp lý nào đã thử.
App GIỮ NGUYÊN v1 (`weights-v1.json`, H=5). Ứng viên v2 ở lại trong
repo với nhãn `"v2-candidate"`, không nối vào code chạy. Vòng này chỉ
làm tài liệu + format — không sửa code TypeScript, không sửa
`ai-score`, không sửa `weights-v1.json`, không cập nhật web artifact.**

## 1. Link repo + commit

- Repo: https://github.com/hungtqno1/trading-tool.git — nhánh `main`
- Commit vòng thử nghiệm (đã có trước vòng tài liệu này): `3f0cf72`
  ("Vong cai thien ai-trend: thi nghiem tren vang that, weights-v2
  ung vien (H=60)").
- Commit vòng tài liệu này (ADR-0011 + cập nhật `ai-model.md` /
  `ai-backtest.md` + format prettier + biên bản này): commit local
  ngay sau `3f0cf72` — xem `git log` và báo cáo bàn giao gửi điều
  phối viên để lấy hash chính xác. **CHỈ commit local — KHÔNG push,
  KHÔNG tạo tag** (điều phối viên sẽ push sau).

## 2. Hướng dẫn build / cài đặt

Yêu cầu: Node.js 22+, pnpm 10. Python 3 + numpy chỉ cần để chạy lại
script huấn luyện / tái tạo số v2 (không cần lúc chạy app). **Không
cần key Twelve Data** — dữ liệu vàng đã có sẵn trong repo
(`fixtures/xauusd_m1_45d.csv`).

```bash
git clone https://github.com/hungtqno1/trading-tool.git
cd trading-tool
pnpm install
# Test + kiem tra chat luong:
./node_modules/.bin/vitest run --coverage
./node_modules/.bin/tsc --noEmit -p tsconfig.json
./node_modules/.bin/prettier --check .
# Build desktop (Vite; tsc da chay o tren):
./node_modules/.bin/vite build --config apps/desktop/vite.config.ts
```

Tái tạo số liệu v2 (đọc CSV local, không gọi API, deterministic,
seed 42):

```bash
# Sanity-check v1 (BTC) — phai ra 0,4066:
python3 scripts/train_ai_trend.py
git checkout -- packages/indicators/src/ai/weights-v1.json
# Kham pha tren validation (KHONG cham held-out):
python3 scripts/train_ai_trend_v2.py --mode explore --horizon 60
# CHOT — fit lai tren toan bo vung train + danh gia held-out MOT LAN:
python3 scripts/train_ai_trend_v2.py --mode final --horizon 60 --features base --model logreg
# Ket qua ky vong: held-out n=7.688, accuracy 0,4627, baseline 0,4632.
# Danh sach day du cac lenh explore xem docs/ai-improvement-experiments.md muc 10.
```

## 3. Báo cáo test tự động

Chạy ngày 2026-11-29 trên VM (Node 24, vitest), sau khi vòng tài
liệu hoàn tất — không đổi code nên số test giữ nguyên như GĐ3:

| Hạng mục                 | Kết quả                                                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Test                     | **387/387 pass, 56 file, 0 fail** (3 lần chạy độc lập: 2 lần kèm `--coverage`, 1 lần không — cả 3 đều xanh ngay lần đầu) |
| Coverage (dòng)          | **97,07% tổng** — core 95,37% · indicators 98,66% · ai 97,41% · providers 95,88% (ngưỡng NFR-10: ≥ 80% — đạt)            |
| Coverage (nhánh / hàm)   | 86,28% / 96,55% (ngưỡng 70% / 80% — đạt)                                                                                 |
| TypeScript strict (root) | sạch (0 lỗi)                                                                                                             |
| Prettier `--check .`     | sạch (sau khi format lại — xem ghi chú dưới)                                                                             |

**Ghi trung thực về quan sát test fail thoáng qua:** điều phối viên
đã thấy **1 test fail ở lần chạy đầu rồi xanh ở 2 lần chạy lại**.
Trong 3 lần chạy của vòng tài liệu này (tổng cộng 3 × 387 test),
**không tái lập được lần fail nào** — mọi lần chạy đều 387/387
ngay từ đầu. Vì không tái lập được nên **không kết luận nguyên
nhân** ở đây; ghi nhận quan sát để điều phối viên / vòng sau theo
dõi nếu hiện tượng lặp lại (nghi vấn thường gặp: test chạy song
song / timeout trên máy ảo chậm, nhưng chưa có bằng chứng).

**Ghi chú format (prettier):** đã chạy `prettier --write` cho
`docs/ai-improvement-experiments.md`,
`packages/indicators/src/ai/weights-v2.json` (chỉ format lại;
kiểm chứng bằng so sánh JSON: giá trị **không đổi** — version vẫn
`"v2-candidate"`, horizon 60, held-out accuracy 0,4627) và cho 3
file tài liệu mới/sửa của vòng này (`docs/adr/0011-*.md`,
`docs/ai-model.md`, `docs/ai-backtest.md`). Ngoài ra
`docs/adr/0010-gd3-tich-hop-engine-tang-dan.md` cũng chưa đạt
prettier **từ trước vòng này** (đã kiểm chứng bản ở HEAD cũng
fail) nên đã format luôn — diff chỉ 1 dòng, chỉ khoảng trắng, không
đổi nội dung. Sau đó `prettier --check .` sạch toàn repo.

## 4. Việc chưa làm / làm khác + lý do

### 4.1. Việc đã làm trong vòng tài liệu này

- **ADR mới `docs/adr/0011-ai-cai-thien-giu-v1.md`:** bối cảnh
  (mục tiêu 80%, dữ liệu vàng 45 ngày), bảng tóm tắt các đòn bẩy
  đã thử + kết quả, quyết định GIỮ v1 + lý do, trạng thái
  `weights-v2.json` (ứng viên, không nối vào code), phát hiện dữ
  liệu cuối tuần là filler + hệ quả, đề xuất mục tiêu thực tế hơn.
- **`docs/ai-model.md` — thêm mục 1.8 (v2):** dữ liệu vàng, quyết
  định loại nến đóng cửa (ranh giới Fri 22:00–Sun 22:00 UTC +
  lookback), bảng kết quả từng đòn bẩy (tóm tắt), kết quả
  held-out chốt, quyết định giữ v1. Không viết lại các mục v1.
- **`docs/ai-backtest.md` — thêm mục 6 (v2):** ghi rõ các số v2
  trên vàng được đo bằng Python
  (`scripts/train_ai_trend_v2.py`), KHÔNG phải bằng harness
  TypeScript `eval.ts` (harness vẫn chỉ bao BTC/H=5/v1). Không
  sửa các bảng v1, không tái tạo
  `fixtures/reference/ai_backtest_heldout.json`, không đổi số v1.
- **Biên bản này** (đủ 4 mục theo §11).
- **Format:** prettier sạch toàn repo (xem mục 3); `tsc` root sạch.

### 4.2. Chưa làm / quyết định còn mở

1. **v2 KHÔNG tích hợp vào TypeScript — có chủ đích, theo quyết
   định của điều phối viên.** Ứng viên v2 (logreg, 10 đặc trưng
   gốc, H=60) trên held-out vàng đạt accuracy **0,4627** so với
   baseline lớp đa số **0,4632 (Δ −0,05 điểm)** — không có cải
   thiện thật ngoài mẫu; quy tắc vòng này là chỉ đổi khi đo được
   cải thiện thật. Mô hình đoán down 98,8% mẫu; gating conf ≥ 0,5
   trên held-out chỉ 0,4306 (thấp hơn toàn tập). `weights-v2.json`
   ở lại trong repo với nhãn `"v2-candidate"` như artifact thử
   nghiệm đã đo.
2. **Quyết định sản phẩm H=60 còn mở.** v2 dự báo 1 giờ tới,
   không khớp chu kỳ cảnh báo Pre-signal/Confirmed (5 phút) của
   app. Nếu sau này muốn một chỉ báo chân trời dài riêng thì cần
   quyết hiển thị như chỉ báo riêng hay giữ H=5 — quyết định sản
   phẩm, không phải kỹ thuật.
3. **Lọc nến filler cuối tuần ở tầng dữ liệu app (chưa làm).**
   Nến vàng cuối tuần của Twelve Data là filler (open đóng băng,
   biên độ nhỏ hơn ~15 lần, nhãn H=60 lệch 88,6% về sideways).
   Vòng huấn luyện đã loại các mẫu này, nhưng app vẫn sẽ đưa nến
   đóng cửa vào các chỉ báo đệ quy (EMA/RSI/ATR) khi chạy live —
   cần lọc ở tầng dữ liệu nếu Twelve Data tiếp tục trả nến dạng
   này.
4. **Held-out chỉ 1 tuần trong một xu hướng giảm 45 ngày — số đo
   chưa bền.** Mọi Δ đều đo trên 7 ngày val + 7 ngày held-out;
   baseline H=60 khác nhau tới ~9 điểm giữa val (55,0%) và
   held-out (46,3%) và làm đảo ngược hiệu ứng gating (val
   conf ≥ 0,5: 0,6071; held-out: 0,4306). Không suy ra hiệu quả
   trên thị trường sideway/tăng hay ngoài 15/10–29/11/2026.
5. **Mục tiêu 80% chưa đạt + đề xuất mục tiêu thực tế (để người
   dùng quyết):** (a) Δ ≥ +3 điểm so với baseline lớp đa số, đo
   trên ≥ 4 tuần held-out không trùng lặp, khoảng tin cậy 95%
   không chứa 0 (hiện Δ tốt nhất đo được là +1,99, 1 tuần — chưa
   đạt); (b) accuracy nhị phân có điều kiện (confidence ≥ 0,6
   và coverage ≥ 5% — hiện không cấu hình nào thỏa cả hai);
   (c) đổi bài toán (dự báo biến động / đảo chiều, hoặc khung
   H1/H4); (d) giữ 80% nhưng đổi chân trời + nhãn (ví dụ H=1440,
   ngưỡng ±2 ATR — chưa đo). Chi tiết xem ADR-0011 và báo cáo
   thử nghiệm mục 8.
6. **Không sửa `ai-score`, không sửa code TypeScript, không sửa
   `weights-v1.json`, không cập nhật web artifact** — đúng phạm vi
   vòng này; app chạy v1 như trước, không thay đổi hành vi người
   dùng thấy.
7. **Không cần key Twelve Data cho vòng này** (dùng CSV local sẵn
   có). Nếu sau này cần thêm dữ liệu vàng (nhiều tháng, nhiều chế
   độ thị trường), vẫn cần key — nhưng thêm dữ liệu nhiều khả năng
   chỉ làm số đo vững hơn, không đưa accuracy từ ~46% lên 80%.

### 4.3. Điểm cần lưu ý khi đọc tài liệu gốc (phát hiện của vòng tài liệu)

- **Không phát hiện mâu thuẫn số liệu** giữa báo cáo thử nghiệm và
  các tài liệu v1: số v1 tái tạo khớp tuyệt đối 0,4066 trên BTC;
  số held-out v2 (0,4627 / baseline 0,4632 / confusion
  `[[37, 0, 3314], [14, 0, 762], [41, 0, 3520]]`) khớp giữa báo cáo
  thử nghiệm, trường `training` trong `weights-v2.json` và kiểm
  chứng độc lập của điều phối viên.
- **Một điểm cần đọc đúng:** báo cáo thử nghiệm mục 2.1.3 sửa lại
  phát hiện ban đầu về `open[t]==close[t−1]` (XAU 0,0%, BTC 51,3%
  chứ không phải 48,7%) và diễn giải đây là khác biệt quy ước feed,
  không phải lỗi dữ liệu — các tài liệu v2 trong vòng này dùng số
  đã sửa (51,3%), không dùng số cũ.
- **Giới hạn ghi rõ trong báo cáo nhưng dễ đọc lướt:** mọi con số
  "tốt nhất" (ví dụ gating val 0,6071) đều đo trên **validation**,
  không phải held-out — và hiệu ứng đó đã đảo ngược trên held-out.
  Các mục v2 mới trong `ai-model.md` / `ai-backtest.md` đều ghi rõ
  cửa sổ đo kèm theo từng con số để tránh đọc nhầm thành kết quả
  ngoài mẫu.
