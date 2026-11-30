# ADR-0030 — Vòng cải thiện AI 2: KHÔNG TÍCH HỢP mô hình mới, giữ v1

Ngày: 2026-11-30 · Trạng thái: Chấp nhận · Phạm vi: chỉ báo AI
`ai-trend` (mô hình dự báo xu hướng), ngoài phạm vi GD2 · Báo cáo đầy
đủ: `docs/ai-improvement-v2-data.md` (Bước A),
`docs/ai-improvement-v2-selective.md` (B1),
`docs/ai-improvement-v2-long.md` + `docs/ai-improvement-v2-long-gold.md`
(B2), `docs/ai-improvement-v2-vol.md` +
`docs/ai-improvement-v2-vol-gold.md` (B3) · Biên bản bàn giao + kiểm
chứng độc lập Bước C: `docs/bien-ban-ban-giao-cai-thien-ai-v2.md` ·
ADR trước: `docs/adr/0011-ai-cai-thien-giu-v1.md` (vòng 1) · Tài liệu
mô hình: `docs/ai-model.md` · Backtest: `docs/ai-backtest.md`

> **Không phải khuyến nghị đầu tư.** Mọi số liệu dưới đây là đo trên dữ
> liệu lịch sử, chưa tính phí / trượt giá / khớp lệnh.

## Bối cảnh

Người dùng giữ mục tiêu **accuracy ≥ 80% cho mô hình dự báo
(`ai-trend`)**. Vòng cải thiện 2 (2026-11-30) được giao sau vòng 1
(ADR-0011: giữ v1, accuracy v2 chỉ 0,4627 trên held-out vàng 45 ngày)
để thử ba hướng mới trên dữ liệu lớn hơn nhiều: **BTC/ETH mỗi loại
1.051.200 nến M1, 2 năm (2024-11-30 → 2026-11-29 UTC, 0 lỗ)** và
**vàng 2.530.315 nến M1, 6,6 năm (2020-04-06 06:40 → 2026-11-30 UTC)
— toàn bộ lịch sử Twelve Data có thể có**, với 22 fold walk-forward
BTC/ETH (88 tuần held-out không trùng lặp/symbol) và 82 fold vàng
full (328 tuần held-out). Tiêu chí tích hợp giữ nguyên và không hạ:
accuracy ≥ 80% trên tập đã dự báo, coverage ≥ 5%, Δ ≥ +3 điểm so với
baseline tính trên CÙNG tập đã dự báo, ≥ 4 tuần held-out không trùng
lặp, n ≥ 100, cận dưới Wilson ≥ 70%, hiệu chuẩn chuyển được sang
held-out.

Ba hướng đã thử:

- **B1 — Dự báo có chọn lọc + hiệu chuẩn đúng cách:** Platt/isotonic
  fit trên dự báo out-of-fold, ngưỡng τ đặt trên confidence ĐÃ hiệu
  chuẩn, baseline tính trên cùng tập đã dự báo.
- **B2 — Khung dài H1/H4:** cùng mô hình v1, đổi khung nến và chân
  trời (M1-H5 tham chiếu, H1-H1, H1-H4, H4-H1, H1-H24, H4-H6).
- **B3 — Đổi bài toán:** dự báo biến động (H=5, k=2,0), đảo chiều,
  biên độ — thay vì hướng giá 5 phút.

## Bằng chứng tóm tắt (Bước C tính lại độc lập từ JSON — xem biên bản mục 5)

| Hướng        | Số tốt nhất đo được (held-out)                                                                                                                                                                 | Kết luận                                                                    |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| B1 BTC+ETH   | Platt H=60 τ=0,5: acc **0,5111** / 198.541 mẫu, coverage 11,2%, baseline 0,4804, Δ +0,0307, Wilson [0,5089, 0,5133]                                                                            | KHÔNG ĐẠT — Δ vừa đủ +3 điểm nhưng accuracy thiếu ~29 điểm                  |
| B1 vàng full | Raw H=60 τ=0,5: acc **0,4947** / 437.192 mẫu, coverage 22,1%, baseline 0,5000, Δ **−0,0053** [KTC −0,0066, −0,0040]                                                                            | KHÔNG ĐẠT — Δ âm có ý nghĩa; vàng là symbol duy nhất thua cả đoán lớp đa số |
| B2           | M1-H5 tốt nhất: ETH Δ **+1,69pp** (acc 0,3994); BTC +1,00pp; vàng +0,32pp. H1-H1 Δ = 0,00 (acc 0,66–0,68 nhưng = baseline). Chân trời dài: Δ −5 đến −8pp                                       | KHÔNG ĐẠT — mọi cấu hình                                                    |
| B3 biến động | BTC: acc **0,6152**, Δ **+0,0314** [CI +0,0305, +0,0322], 20/22 fold +, AUC 0,56–0,63 — tín hiệu thật đầu tiên của chương trình, nhưng không tái lập trên ETH (Δ +0,0025) hay vàng (Δ +0,0093) | KHÔNG ĐẠT — accuracy thiếu ~19 điểm                                         |
| B3 đảo chiều | BTC acc **0,8328**, ETH **0,8163** — nhưng Δ = **0,0000** (mô hình đoán "đảo chiều" ở gần như mọi mẫu; TN = 0 ở 18/22 fold BTC)                                                                | KHÔNG ĐẠT — bẫy số tuyệt đối                                                |

Kiểm chứng độc lập (Bước C): mọi số headline khớp khi tính lại từ
JSON (4 chênh lệch làm tròn/đếm ≤ 0,01 điểm, xem biên bản mục 5.5);
kỷ luật walk-forward PASS (0 cặp held-out chồng lấn; lựa chọn chỉ
trên validation); hiệu chuẩn không tạo lợi thế (ECE/Brier không cải
thiện sau Platt trên held-out; confidence cao nhất có ý nghĩa chỉ
~0,51). Điểm chung cả ba hướng: **mọi họ mô hình đều hội tụ về
baseline** — dấu hiệu bài toán không có tín hiệu dự báo hướng giá
được bằng giá quá khứ trên M1, không phải mô hình chưa đủ mạnh.

## Quyết định — GIỮ NGUYÊN v1 trong app

**`ai-trend` trong app tiếp tục dùng `weights-v1.json`, H = 5. KHÔNG
tích hợp mô hình mới nào từ vòng 2. `weights-v2.json` (vòng 1, đã
loại) không tích hợp lại. Vòng 2 không tạo file trọng số mới.**

### Lý do

1. **Không hướng nào đạt tiêu chí tích hợp.** Điểm chặn ở mọi nơi
   là accuracy 80%: số tốt nhất (B3 biến động BTC 61,5%; B1 51,1%;
   B2 ~40%) còn cách 19–41 điểm. Hai trường hợp "đạt một phần" đều
   không cứu được: B1 Δ vừa đủ +3 điểm nhưng accuracy chỉ 51%;
   B3 đảo chiều accuracy > 80% nhưng Δ = 0.
2. **Tín hiệu thật duy nhất (biến động BTC) không đủ chuẩn và
   không tái lập.** Δ +3,14 điểm trên 886.930 mẫu, 20/22 fold dương,
   AUC 0,56–0,63 — nhưng accuracy 61,5%, ETH chỉ +0,25 điểm, vàng
   chỉ +0,93 điểm. Đây là hiệu ứng biến động chùm, không phải mô
   hình "thông minh", và là bài toán quản lý rủi ro — không phải
   tín hiệu hướng mua/bán.
3. **Kỷ luật đo lường đã được kiểm chứng độc lập.** Thất bại là
   thất bại thật (không rò rỉ, không chọn trên held-out), nên giữ v1
   là quyết định dựa trên bằng chứng, không phải do thiếu dữ liệu —
   vòng này đã dùng tới 6,6 năm dữ liệu vàng và 2 năm dữ liệu
   BTC/ETH.

## Hệ quả

- App không đổi: `ai-trend` vẫn H=5 / `weights-v1.json`; không đổi
  TypeScript, không đổi web artifact `goldpulse-desktop`.
- **AI ở gói Free với nhãn tham khảo** ("Không phải khuyến nghị đầu
  tư"), **không vào Pro dưới bất kỳ hình thức nào, kể cả beta**.
  Không bán AI làm tính năng Pro khi chưa có mô hình đạt chuẩn.
- **Hợp đồng abstention trong kiến trúc R3** (ABSTAIN + confidence
  đã hiệu chuẩn + nhãn coverage trong UI; ABSTAIN không bao giờ tạo
  ExecutionIntent) **vẫn để dành cho vòng sau nếu có** mô hình đạt
  chuẩn — vòng này không kích hoạt nó.
- Vòng 2 không tạo `weights-v3.json`: các hướng chỉ đo bằng script
  Python, không xuất trọng số — tránh để lại artifact "ứng viên"
  gây nhầm lẫn như vòng 1.
- Tài liệu cập nhật: `docs/ai-model.md` + `docs/ai-backtest.md`
  (thêm mục Vòng 2), biên bản này là hồ sơ đầy đủ của vòng.
- Đề xuất cho vòng sau (nếu có): cần **đặc trưng / nguồn dữ liệu
  mới**, không phải thêm nến M1 — thêm dữ liệu cùng loại nhiều khả
  năng chỉ làm số đo vững hơn; hoặc đổi mục tiêu theo các phương án
  trong ADR-0011. Biến động BTC có thể nghiên cứu tiếp như bài toán
  quản lý rủi ro với tiêu chí thành công riêng (không dùng chuẩn
  80% accuracy hướng giá).
