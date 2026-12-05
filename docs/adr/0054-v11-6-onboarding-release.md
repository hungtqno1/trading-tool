# ADR-0054 — V11-6: Onboarding + cảnh báo rủi ro/disclaimer + sửa L-01

> **Trạng thái:** ĐANG CODE (R6 giao 05/12 sau khi cổng G5 đóng) — slice
> cuối của v1.2 (hạn Founder: v1.2 xong 06/12). **Bản 06/12 GIỮ phạm vi
> dùng thử nội bộ — KHÔNG phát hành rộng.** Spec chuẩn: file từ ngữ R5
> `R5_V11-6_Tu_ngu_Release_2026-12-04.md` (chuỗi vi+en trong file là
> nguyên văn, dùng đúng chữ). Nền: main `d74e3dd` (sau merge PR #37).
> Nhánh: `v11-6-onboarding-release`.

## Phạm vi

1. Onboarding người mới (Bước 0, 1, 1b, 2, 3, 4, 5 + checklist "Tuần đầu
   với Decision Support" + tooltip/nhắc nhẹ lần đầu thấy thiết lập trong
   ngày + copy màn hình trống/trạng thái đặc biệt).
2. Cảnh báo rủi ro + disclaimer: §2.1 ngắn, §2.2 đầy đủ, §2.3 theo bối cảnh.
3. L-01: "MUA/BÁN" → "Tăng/Giảm" ở preset + hướng dẫn.

## D-65 — Người dùng cũ được grandfathered, không bắt học lại

Người dùng đã có `firstRunAck = true` trước V11-6 (không có state
onboarding lưu) được grandfathered: Decision Support đã bật sẵn, không
bắt học lại onboarding. Lý do: không phá vỡ bản cài hiện có của Founder
(người duy nhất đang dùng thử nội bộ). Onboarding mở lại theo yêu cầu
qua nút "Xem lại hướng dẫn người mới" ở chân Decision Panel.
Người mới: FirstRunModal → OnboardingModal (tự hiện) → bật Decision
Support.

## D-66 — Fail-open khi localStorage không có

Khi localStorage không dùng được (môi trường Node/test), onboarding
không bao giờ chặn Decision Panel (`isOnboardingBlocking` trả false).
Lý do: tránh kẹt người dùng trong vòng onboarding không lưu được state;
cũng giữ các test SSR hiện có render panel bình thường mà không cần
prime state onboarding.

## D-67 — Điều kiện §K1 trong app là checkbox xác nhận (không tick sẵn)

Bước 5 có 2 checkbox bắt buộc, KHÔNG tick sẵn: (1) trách nhiệm ("Tôi
hiểu điểm số không phải xác suất thắng…", nguyên văn R5); (2) xác nhận
chiến lược phiên bản hiện tại (CURRENT_STRATEGY_VERSION, v1.2.0) đã qua
tiêu chí Founder phê duyệt (§K1) — key này do R4 thêm (R5 chỉ viết
"chiến lược qua §K1" mà không cho câu chữ checkbox). Lý do: Founder
phê duyệt §K1 diễn ra ngoài app (quy trình release, D-10); không có
nguồn tự động trong app để kiểm — `BacktestRunRecord.metrics` là
K1Metrics (7 chỉ số) và KHÔNG có trường segments, nên không thể kiểm
"tồn tại báo cáo K1 đủ 3 đoạn" từ store nếu không đổi schema (ngoài
phạm vi V11-6). Kèm nút "Xem báo cáo backtest" mở tab Backtest để đối
chiếu trước khi tick.

## D-68 — §2.3: chỉ 4 hàng mới; không giả lập cảnh báo tin

Bảng §2.3 có 10 hàng, nhưng 5 hàng đã hiển thị nguyên văn ở chỗ khác
(không lặp lại): không có tài khoản rủi ro (`risk.sourceNone`), nguồn
thủ công (`risk.sourceManual` + tip), thiếu thông số hợp đồng
(`contract.specMissing` + giải thích + nút "Nhập thông số"), không có
dữ liệu spread (`decision.spreadNotAdded`), mẫu thông số
(`decision.contractSpecPreset`). Hàng "Gần tin/sự kiện" KHÔNG render:
chưa có lịch tin đáng tin cậy nào được tích hợp — type
`ContextualWarningKind` cố ý không có kind "news" nên không thể render
hàng tin bằng hàm chọn cảnh báo. 4 hàng mới: spread cao, ATR spike,
tương quan, chạm giới hạn lỗ ngày / sụt giảm.

Ngưỡng: spread/ATR > 1 (tái dùng ngữ nghĩa `spreadAtrRatio` của
data-quality); tương quan từ 2 vị thế mở cùng hướng; ATR spike khi
`regime.entry === "HIGH_VOLATILITY"` (ATR percentile ≥ 90, logic có
sẵn). `spreadAtrRatio` được tính ở `buildDecisionPanelView`
(spread / ATR khung vào lệnh) vì `hub.dataQuality()` không nhận ATR
nên `spreadAbnormal` luôn false trong production — không sửa hub
(ngoài phạm vi).

## D-69 — Hàng lỗ ngày / sụt giảm tách làm 2 (lệch khỏi file R5)

File R5 gộp 1 hàng "Bạn đã chạm giới hạn lỗ ngày / sụt giảm … cho tới
[thời điểm reset]". Tách làm 2 hàng vì sụt giảm (drawdown) KHÔNG có
thời điểm reset — chỉ mở lại khi vốn hồi phục. Hàng lỗ ngày giữ
"[thời điểm reset]" = kỳ VN 00:00 tiếp theo (`nextVietnamMidnightMs`).
Giới hạn sụt giảm lấy từ `paperPolicy.maxDrawdownPct` (mặc định 0.1).

## D-70 — "Lâu" trong copy CHỜ hiểu là CHỜ có lý do chặn đã biết

Không có dữ liệu thời lượng CHỜ trong app nên không suy diễn "lâu" từ
thời gian. Ánh xạ: WAIT + không điểm + không lý do → "Hôm nay chưa có
thiết lập…"; WAIT + không điểm + có lý do → "Hệ thống đang CHỜ vì
[lý do]…"; NO_TRADE + GATE_DATA → "Dữ liệu đang gián đoạn…".

## D-71 — Checklist "Tuần đầu": chỉ mục 2 tự động, mục 3 có điều kiện

- Mục 2 (3 lệnh Paper có Journal đầy đủ) tự động: đếm lệnh Paper đã
  đóng (có kết quả). Mục 3 (xem lại 1 lệnh Paper sai kế hoạch) là tick
  thủ công, chỉ bật khi có lệnh Paper sai kế hoạch thật — không cho
  tick khi không có lệnh nào để xem (tránh tick ảo). Mục 1, 4, 5 là
  tick thủ công (không theo dõi "đã xem" giả — không có nguồn dữ liệu
  xem thật trong app).

## D-72 — Tooltip + nhắc nhẹ: 1 lần / ngày (giờ VN)

Tooltip lần đầu thấy thiết lập MUA/BÁN trong ngày + nhắc nhẹ "Đã đọc
lý do phản đối chưa?" khi bấm vào tiêu đề thiết lập lần đầu trong ngày
— mỗi thứ hiện 1 lần/ngày theo ngày Việt Nam (Asia/Ho_Chi_Minh), lưu
ngày đã hiện vào localStorage. Tiêu đề thiết lập là nút bấm (giữ nguyên
hình thức, thêm gạch chân khi hover).

## D-73 — Wording guard KHÔNG mở rộng sang key `onboarding.*`

Dòng streak trong Journal ("…đừng chỉ nhìn win rate") nhắc tới "win
rate" ở dạng CẢNH BÁO (khuyên không dùng win rate làm thước đo duy
nhất), không phải trình bày điểm như xác suất thắng. Test i18n
onboarding (`onboarding-i18n.test.ts`) kiểm tra từ cấm nghiêm ngặt trên
mọi key mới và kiểm tra mẫu win-probability sau khi cắt mệnh đề phủ
định — với allowlist tường minh 2 key: `onboarding.step1.quizWrong1`
(đáp án SAI của quiz Bước 1, người dùng phải nhận ra và loại) và
`empty.paperStreak` (dòng cảnh báo trên). Guard chính
(`decision-wording.test.ts`) vẫn chỉ quét `decision.`/`risk.`/`contract.`.

## D-74 — Bước 3: không đi tiếp khi chưa lưu giới hạn rủi ro

Nút "Tiếp tục" ở Bước 3 bị khóa cho tới khi vừa lưu giới hạn rủi ro
(vốn / % rủi ro / giới hạn lỗ ngày, qua `savePolicy` + `setPaperAccount`
— cùng luồng với PolicyBlock ở Cài đặt) vừa vượt quiz Bước 3. Lý do:
nút "Bật Decision Support" chỉ hiện khi đã đặt giới hạn rủi ro — khóa
đi tiếp ở Bước 3 đảm bảo người dùng không tới Bước 5 mà thiếu điều
kiện rồi thắc mắc vì sao không thấy nút bật.

## L-01 — Đã đúng trên main, chỉ còn comment + test ghim

Kiểm tra trên main `d74e3dd` (05/12): cả 3 chỗ R5 nêu đã đúng —
`preset-io.ts:63` "(2 quy tắc Tăng/Giảm)", hướng dẫn VI:219
"**Xu hướng + Động lượng — Tăng / Giảm**", VI:212 "chọn hướng
Tăng/Giảm", EN:233 "**Trend + Momentum — Up / Down**" (số dòng của R5
đã cũ). V11-6 chỉ đổi comment `preset-io.ts:57–61` ("2 rule BUY/SELL"
→ "2 rule Tăng/Giảm") + thêm test ghim: `preset-io.test.ts` assert
mô tả preset chứa "Tăng/Giảm" và `onboarding-i18n.test.ts` đọc file
preset-io + 2 guide để ghim các chuỗi. KHÔNG đổi: hướng dẫn VI:462 /
EN:491 "**MUA / BÁN** / **BUY / SELL**: các điều kiện đang đồng thuận…"
— đó là giải thích nhãn quyết định MUA/BÁN (panel vẫn hiện quyết định
MUA/BÁN), không phải lỗi L-01 (L-01 là tên quy tắc preset gây nhầm với
tín hiệu quyết định).

## Lệch khác so với file R5 (nhỏ)

- Bước 5: placeholder "[link báo cáo đủ số lệnh + chi phí]" trong câu
  §K1 được render thành nút "Xem báo cáo backtest" (mở tab Backtest)
  thay vì hiện nguyên văn "[link …]" trong câu.
- Dòng lỗ Paper sai kế hoạch: `{detail}` điền "không tuân thủ Trade
  Plan" (key `empty.paperLossOffPlanDetail`) vì `JournalTrade` không có
  trường lý do thoát để mô tả chi tiết hơn — không bịa chi tiết.
- Dòng streak chỉ hiện khi chuỗi thua ≥ 2 (chuỗi 1 lệnh không phải
  "chuỗi"); dòng lỗ Paper chỉ hiện khi có `pnlR` (không bịa R khi không
  có riskAmount).
- Bước 5: khi chưa chọn tài khoản rủi ro thì hiện thêm cảnh báo +
  nút mở Cài đặt (R5 viết "đề nghị chọn trước khi bật" — không chặn
  bật, chỉ cảnh báo + đề nghị).
- Key i18n do R4 thêm (không có trong file R5): `onboarding.stepProgress`
  ("Bước {n}/7"), `onboarding.step3.loading`, `onboarding.step3.saveFailed`,
  `decision.contextualWarnings` (tiêu đề mục §2.3), `disclaimer.internalTrial`
  (dòng phạm vi dùng thử nội bộ), `disclaimer.aboutTitle`,
  `empty.paperLossOffPlanDetail`, các đáp án sai của quiz (distractor —
  R5 chỉ cho đáp án đúng) và `onboarding.step5.k1ack` (xem D-67).

## Chưa kiểm được trên app thật

- Panel/onboarding chưa eye-check trên app thật (R5 rà bản hiển thị
  thật khi PR tới; R7 QC khi PR tới).
- Luồng onboarding đầy đủ (người mới → bật Decision Support) chưa chạy
  tay trên app thật — chỉ kiểm bằng test logic thuần + render SSR.
