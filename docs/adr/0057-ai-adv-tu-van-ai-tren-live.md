# ADR-0057 — AI-ADV giai đoạn A: AI giải thích quyết định + skill tài chính S1–S4 (mẫu câu xác định, không LLM)

> **Trạng thái:** ĐÃ CODE giai đoạn A (R6 giao 08/12 ~15:10). Nền: main `33fb35f4`
> (merge PR #49 TPO). Nhánh: `ai-adv-phase-a`.
> Thiết kế: `files/Thiet-ke-AI-ADV-Tu-van-AI-tren-live-R3.md` (R3, 47 KB, bản đã
> bổ sung theo hướng Founder 15:01).
> **Không thuộc slice này:** giai đoạn B (panel góc nhìn AI, snapshot độ chính
> xác, tự tắt, ghi nhật ký — chỉ khi qua cổng §3 + §5); vòng 3 đo lường
> (Track 1/2, đa nguồn N1–N7); skill S5 (Track 2); tuyên bố AI + luật sư.

## Bối cảnh

Founder hỏi (chat R4, 08/12 ~14:48): key người dùng để join trường hợp trả phí
thì khi nào thực hiện, và bổ sung tư vấn AI / AI tài chính hỗ trợ trực tiếp
trên live. R6 giao R3 thiết kế AI-ADV; Founder **chốt 08/12 ~15:03** (chat
chính, bấm nút): phạm vi A + B (B chỉ bật khi qua cổng) + **D-AI-01..08** như
thiết kế đã trình. R6 giao R4 code **giai đoạn A** 08/12 ~15:10 (mẫu câu giải
thích + skill S1–S4 + test TC-29/AI-15, nền main 33fb35f4; S5 thuộc Track 2,
chưa làm).

Trạng thái AI trước slice (thiết kế §0.2, đọc trực tiếp từ repo + ADR):
`ai-trend` held-out 40,7% (baseline đoán lớp đa số 38,0%, +2,66 điểm); `ai-score`
không phải học máy (gộp luật 12 chỉ báo, `conf = |S|` không phải xác suất
đúng); vòng cải thiện 2 không đạt chuẩn tích hợp (tốt nhất 51,11% BTC+ETH,
49,47% vàng — còn thiếu ~29 điểm so với 80%); AI ngoài Decision Gate, ở gói
Free với nhãn tham khảo, không bán làm Pro. Chưa có tính năng AI giải thích
trong code (grep `explain` trên cây main = 0 kết quả).

## Quyết định đã chốt (Founder, 08/12 ~15:03 — D-AI-01..08)

| Mã      | Quyết định                                                                                                                                                                                                                                         |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-AI-01 | Hai giai đoạn: A (giải thích, làm ngay) và B (tư vấn, chỉ khi qua cổng §3 + §5). Giai đoạn A dùng **mẫu câu xác định** (deterministic templates), **không dùng LLM** bên ngoài.                                                                    |
| D-AI-02 | Giới hạn cứng (cả hai giai đoạn): AI không tự sinh tín hiệu mua/bán; không ghi đè Gate/RiskGate/Trade Plan; không gợi ý khối lượng/đòn bẩy/giá vào ra; không đặt/điền sẵn lệnh; không hứa hẹn kết quả; không khuyên riêng cho tiền thật khác demo. |
| D-AI-03 | **Giữ ngưỡng 80%** cho tư vấn hướng (tiêu chí ADR-0030, không hạ): đo ngoài mẫu (OOS) bởi **R7 độc lập**; kiểm lại hàng tháng, rớt dưới chuẩn thì tự tắt góc nhìn AI kèm thông báo.                                                                |
| D-AI-04 | Hai track cho giai đoạn B: **Track 1** (dự báo hướng — chuẩn §3.2, có thể không bao giờ tới); **Track 2** (cảnh báo rủi ro biến động — chuẩn riêng §3.4, chỉ được khuyên **giảm** rủi ro, không bao giờ khuyên vào lệnh).                          |
| D-AI-05 | Đầu ra AI **không bao giờ là đầu vào** của ScoreCalculator/Gate/RiskGate/Trade Plan writer. Gate thắng khi xung đột; xung đột hiển thị công khai + ghi nhật ký. ABSTAIN không bao giờ tạo ExecutionIntent.                                         |
| D-AI-06 | Giai đoạn B cần **tuyên bố rủi ro AI riêng** (`disclaimer_ai_version` 1.0, R5 soạn, Founder duyệt nguyên văn) + **ý kiến luật sư bằng văn bản TRƯỚC khi bật**; tiền thật chỉ ở G2; demo được bật sau khi Founder duyệt + tick tuyên bố AI.         |
| D-AI-07 | Mọi lời khuyên AI hiển thị trên tài khoản live đều **ghi nhật ký** (nội dung, thời điểm, symbol/khung, confidence, bản snapshot độ chính xác, quyết định Gate lúc đó).                                                                             |
| D-AI-08 | Lộ trình: thiết kế này → giai đoạn A → vòng 3 đo lường → pháp lý → giai đoạn B (chỉ khi qua cổng). Không đảo thứ tự.                                                                                                                               |

### D-AI-09 — ĐỀ XUẤT, CHƯA CHỐT (ghi rõ để không nhầm với D-AI-01..08)

R3 đề xuất thêm sau khi Founder chốt D-AI-01..08 (bổ sung theo hướng Founder
15:01: tối ưu chỉ báo AI dựa trên nhiều nguồn dữ liệu + skill tài chính cho
AI): mỗi nguồn dữ liệu mới đo **riêng** (ablation) trước khi gộp — không cải
thiện Δ so với baseline trên cùng tập đã dự báo thì loại; skill tài chính là
module luật xác định (S1–S5, §2.4), không phải LLM, không tạo tín hiệu, không
vượt giới hạn cứng D-AI-02. R6 đã trình Founder 08/12 ~15:09, **chờ trả lời**.
D-AI-09 sẽ chốt cùng thiết kế vòng 3 (hoặc xác nhận riêng của Founder) trước
khi vòng 3 bắt đầu.

**D-AI-09 KHÔNG chặn giai đoạn A:** nửa skill của nó đã nằm trong D-AI-01/02
đã chốt (§2.4 chỉ là định nghĩa cụ thể của mẫu câu xác định + giới hạn cứng);
nửa ablation chỉ ràng buộc thiết kế vòng 3. Giai đoạn A code được ngay dưới
D-AI-01..08 đã chốt. Phần bổ sung **không đổi bất kỳ quyết định nào** trong
D-AI-01..08 (xác nhận kỹ thuật cuối của R3, thiết kế §0.3).

## Cách làm (giai đoạn A — đúng 7 mục §7, không thêm)

- **A1 — Explainer thuần** (`packages/decision/src/decision-explainer.ts`,
  mới): `explainDecision(snapshot, plan = null, lang = "vi"): string[]` —
  chỉ dùng field của `DecisionSnapshot` (+ `TradePlan` nếu có). Không
  `Date.now`, không `Math.random`, không đọc Hub/store. Mỗi dòng truy vết
  được tới 1 field (TC-29). Cấu trúc dòng: (1) dòng quyết định + điểm
  (chỉ khi BUY/SELL/WAIT — NO_TRADE/INSUFFICIENT_DATA chỉ nêu cổng chặn,
  AI-02); (2) nhóm điểm cao nhất của phía dẫn đầu (chỉ nhóm có điểm > 0);
  (3) regime khung vào lệnh (+ độ tin cậy khi có); (4) lý do cổng chặn
  (mã Gate → câu mô tả; mã lạ thì in nguyên mã); (5) mức vô hiệu (chuỗi
  điều kiện — xem lệch #6); (6) kế hoạch (chỉ khi BUY/SELL — xem lệch #9);
  (7) cờ chất lượng dữ liệu (stale / gap chưa vá).
  Guard từ ngữ AI-03: `AI_FORBIDDEN_WORDING_VI/EN` + helper
  `containsForbiddenAiWording()` (danh sách gồm 6 cụm của thiết kế §8 +
  "nên mua/nên bán" / "should buy/should sell" — xem lệch #11).
  Hàm phụ trợ xuất ra dùng chung: `fmtScore` / `fmtPrice` / `fmtRr` /
  `fmtPct` / `fmtInt` (định dạng số vi/en bằng Intl, như DecisionPanel) và
  `invalidationCondition(price, decision, lang)` (xem lệch #6).
- **A6 — Skill tài chính S1–S4** (`packages/decision/src/ai-financial-skills.ts`,
  mới): module luật xác định, không LLM. Mỗi skill nhận input rõ ràng
  (field đã tính sẵn) + `lang`, trả `string[]` (rỗng khi không có gì để
  nói — không bịa câu).
  - S1 `skillRegimeContext({entry, setup, trend, decision})`: mô tả regime
    khung thiết lập + khung xu hướng và quan hệ cùng phía / ngược phía với
    quyết định (khi quyết định có phía); không lặp regime khung vào lệnh
    (explainer đã nêu). UNCERTAIN / null → không dòng.
  - S2 `skillRiskContext({riskPct, dailyLossLimitPct, drawdownLimitPct,
maxOpenPositions, dailyLossPctUsed, openRiskPct, drawdownPct,
openPositionsCount, plan, equity})`: rủi ro kế hoạch (% tài khoản so
    với giới hạn mỗi lệnh), lỗ ngày đã dùng / còn lại, tổng rủi ro mở,
    drawdown, số vị thế. Không nêu số vào lệnh / khối lượng / đòn bẩy.
  - S3 `skillMarketContext({nowMs, events})`: phiên giao dịch theo giờ UTC
    (cửa sổ chuẩn XAUUSD — xem lệch #13) + tối đa 3 sự kiện kinh tế
    high-impact trong 24h tới (chỉ sự kiện **đã xác minh**; không suy đoán
    lịch từ tin tức, không dùng cảm xúc tin tức). **O-AI-7: chọn MarketAux**
    (xem lệch #10).
  - S4 `skillCostContext({plan})`: R:R sau chi phí + spread đã trừ hay
    chưa (spread null → nói rõ "chưa trừ spread vì không có dữ liệu
    spread", giống spreadNote của plan).
  - **S5 không làm** (chế độ biến động — Track 2, D-AI-04).
- **A3 — View-model** (`apps/desktop/src/engine/decision-panel-view.ts`):
  `DecisionPanelView.aiExplanation: string[] | null` (null khi chưa có lần
  chạy Decision).
- **Engine** (`apps/desktop/src/engine/engine.ts`):
  - `runDecisionInner` xây `DecisionSnapshot` của lần chạy và lưu vào
    `decisionLastRun.snapshot` (null khi `quality` null — không bịa
    snapshot). Điểm / breakdown: lấy điểm quyết định của Gate; khi Gate
    chặn sớm (điểm null) thì lấy điểm thô của ScoreCalculator — cùng quy
    tắc như `decision_events` records (`recordScores` ở decision-service).
    `reasonsFor: []` (Gate không phát lý do ủng hộ; phần ủng hộ nằm ở điểm
    nhóm); `reasonsAgainst` = mã Gate. `id` / `dataSnapshotId` là tham
    chiếu xác định tới lần chạy + cửa sổ dữ liệu (không phải id DB —
    snapshot này chỉ dùng cho panel). `strategyVersion` từ
    `decisionConfig.version`. `invalidation` = chuỗi điều kiện qua
    `invalidationCondition` (xem lệch #6).
  - `buildDecisionPanelView` gộp `aiExplanation` = explainer + S1–S4 từ
    snapshot + field đã tính sẵn (regime 3 khung, `decisionRiskState`,
    `paperPolicy`, vị thế mở, `nowMs`); `decisionRiskState` được hoist ra
    khỏi IIFE `riskAccount` để dùng chung 1 lần gọi. S3 truyền `events: []`
    (xem lệch #10).
  - Không gửi thông báo riêng cho phần giải thích (dispatcher không đổi).
- **A2 — Panel** (`apps/desktop/src/components/DecisionPanel.tsx`): section
  "AI giải thích" (mục 2a, ngay dưới điểm số), mỗi dòng một
  `gp-decision-note`, kèm nhãn bắt buộc "Không phải khuyến nghị đầu tư"
  - dòng số đo độ chính xác (§1.3). Chỉ hiện khi `aiExplanation` non-null
    và non-empty.
- **A4 — i18n** (`apps/desktop/src/i18n.ts`): chỉ 3 key giai đoạn A, vi+en,
  theo nguyên văn Phụ lục thiết kế (R5 chốt trước merge — O-AI-3):
  `ai.explanationTitle` ("AI giải thích" / "AI explanation"),
  `ai.notInvestmentAdvice` ("Không phải khuyến nghị đầu tư." /
  "Not investment advice."),
  `ai.accuracyNote` ("Độ chính xác đo được: 40,7% (held-out, +2,66 điểm so
  với đoán lớp đa số) — chưa đạt chuẩn 80% để làm tín hiệu." /
  "Measured accuracy: 40.7% (held-out, +2.66 pts vs majority-class
  baseline) — below the 80% bar for signals.").
  Các key giai đoạn B (`ai.adviceTitle`, `ai.gateWins`,
  `ai.disabledBelowBar`, `ai.accuracyStale`, `ai.notConfident`) **chưa thêm**.
- **A5 — Test mới**: `decision-explainer.test.ts` (TC-29 + AI-01/02/03) và
  `ai-financial-skills.test.ts` (AI-15), xem mục Kiểm chứng. Panel test
  thêm 4 test render section AI (vi/en/null/key đủ vi+en).
- **Không đụng** (§7): `score-calculator.ts`, `decision-gate.ts`,
  `trade-plan.ts`, `packages/regime/*`, `packages/mtf/*`,
  `packages/execution/*`, `packages/backtest/*`, WS/poller, Scanner.

## Lệch khỏi thiết kế (ghi rõ + lý do)

1. **`explainDecision` thêm tham số `lang` (mặc định `"vi"`).** Thiết kế
   §2.2 ghi `explainDecision(snapshot)`. UI song ngữ vi/en nên mẫu câu cần
   ngôn ngữ; chữ ký `explainDecision(snapshot)` vẫn đúng (lang có mặc định).
   Mẫu câu song ngữ nằm trong module thuần (không dùng `i18n.ts` của desktop
   vì package phải Node-testable, không import React/Tauri).
2. **Ví dụ "nhóm Xu hướng đóng góp 20/25" không tái hiện.** Con số đóng góp
   cần trọng số nhóm (weights: trend 25, momentum 20, volume 15, structure
   20, volatility 10, mtf 10 — `DEFAULT_V12_WEIGHTS`), mà DecisionSnapshot
   KHÔNG có weights lẫn `applicableGroups`. Giai đoạn A chỉ nêu điểm thô
   của nhóm (field thật, thang 0–100) và xếp hạng nhóm cao nhất — không
   tuyên bố đóng góp theo trọng số. Ví dụ ở §2.2 là mẫu kỹ thuật, không
   phải câu chữ cuối (R5 chốt — O-AI-3).
3. **Ví dụ TP1 "(kháng cự gần nhất)" không tái hiện.** TradePlan KHÔNG ghi
   nguồn gốc của TP1 (vùng kháng cự hay ATR fallback — `assumptions.method`
   chỉ nói nguồn gốc của SL). Dòng kế hoạch chỉ nêu số TP1, không tuyên bố
   nguồn gốc.
4. **Dòng quyết định không nói PRE/CONFIRM.** DecisionSnapshot không có
   trạng thái máy; trạng thái thiết lập (PRE/CONFIRM) do panel hiện ở mục
   riêng. Dòng explainer chỉ nói quyết định (MUA/BÁN/CHỜ/...).
5. **Nhóm điểm 0 không được diễn giải là "yếu".** Điểm nhóm 0 có thể là
   "không tính" (nhóm bị loại — vd. Volume = 0 khi `volumeKind` là "none",
   MTF = 0 khi `noMtf`), không phải "yếu". Explainer chỉ xếp hạng nhóm có
   điểm > 0 và không bao giờ nêu nhóm 0 là yếu nhất.
6. **`DecisionSnapshot.invalidation` là `string | null`, không phải giá.**
   Phát hiện khi code: `types.ts` định nghĩa invalidation của snapshot là
   **chuỗi điều kiện** ("Điều kiện làm setup mất hiệu lực"), trong khi mọi
   `invalidation` khác trong codebase (`DecisionResult`, `TradePlan`,
   `DecisionEventRecord`, `GateInput`) đều là `number | null` (mức giá) và
   chưa có code production nào dựng DecisionSnapshot trước slice này. Cách
   xử lý: engine chuyển mức giá thành chuỗi điều kiện bằng helper thuần mới
   `invalidationCondition(price, decision, lang)` — hướng vượt mức theo
   D-63 (SL đặt vượt mức vô hiệu về phía bất lợi: BUY → "giá xuống dưới
   X", SELL → "giá lên trên X"; quyết định không có phía thì chỉ nêu mức
   giá, không tuyên bố hướng). Explainer in nguyên văn chuỗi đó
   ("Mức vô hiệu: …"). Helper có test riêng (BUY/SELL/WAIT × vi/en).
7. **`reasonsFor` luôn `[]`.** Gate chỉ phát mã chặn (lý do phản đối); phần
   ủng hộ quyết định nằm ở điểm nhóm (explainer in dòng nhóm). Không bịa
   lý do ủng hộ từ mã Gate.
8. **Điểm thô khi Gate chặn sớm.** Khi Gate chặn sớm (điểm quyết định null),
   snapshot lấy điểm thô của ScoreCalculator — cùng quy tắc như
   `decision_events` records. Explainer chỉ in điểm khi quyết định có điểm
   (BUY/SELL/WAIT) nên điểm thô không bao giờ hiện khi bị chặn (AI-02
   assert rõ: dòng INSUFFICIENT_DATA không chứa điểm thô).
9. **Dòng kế hoạch chỉ khi BUY/SELL.** WAIT/NO_TRADE vẫn có thể giữ kế
   hoạch CONFIRM cũ còn hạn (`output.plan` = confirmedPlan) — dòng explainer
   không nêu kế hoạch đó vì nó không thuộc về quyết định hiện tại; mục Kế
   hoạch của panel hiện riêng.
10. **O-AI-7 — S3 dùng lịch kinh tế từ MarketAux (không phải FRED).**
    Lý do: FRED chỉ có dữ liệu **đã công bố** (lịch sử) — ghi rõ ở đầu
    `packages/market-context/src/fred.ts` ("KHÔNG phải lịch sự kiện sắp
    tới … không giả làm lịch tương lai") — nên FRED **không thể** cung cấp
    lịch tin sắp ra; MarketAux là tin tức, nội dung về sự kiện sắp tới có
    thể kiểm chứng qua bài viết, và app đã có sẵn luồng tin MarketAux
    (`subscribeNews`). **Giới hạn ở giai đoạn A:** chưa có luồng đưa sự
    kiện đã xác minh vào engine — `buildDecisionPanelView` truyền
    `events: []` nên dòng lịch chưa hiện, chỉ có dòng phiên; việc map tin
    MarketAux → sự kiện đã xác minh (tên + giờ + mức ảnh hưởng) là lát
    riêng sau giai đoạn A, không phình lát này. Skill S3 đã hoàn chỉnh +
    có test với input tường minh (AI-15).
11. **Guard từ ngữ AI-03 mở rộng thêm "nên mua/nên bán" + "should buy /
    should sell".** Thiết kế §8 liệt kê 6 cụm; ranh giới giải thích/khuyên
    (§2.3: "nên mua" là khuyên, phải sửa thành diễn đạt) cần chặn cả hai
    cụm này trong mẫu câu. Test AI-03 quét mọi dòng explainer + skill
    (vi/en, mọi quyết định).
12. **S1 không lặp regime khung vào lệnh; dùng "cùng phía / ngược phía".**
    Explainer đã nêu regime khung vào lệnh nên S1 chỉ nói khung thiết lập +
    khung xu hướng. Ví dụ thiết kế viết "điểm MUA phù hợp bối cảnh" — câu
    S1 dùng "cùng phía với quyết định MUA" (quan hệ giữa hai field, ít
    diễn giải hơn "phù hợp").
13. **Phiên S3 là cửa sổ UTC chuẩn, không phải giờ broker.** XAUUSD: Á
    22:00–07:00, London 07:00–12:00, London+New York 12:00–16:00, New York
    16:00–21:00, nghỉ giữa phiên 21:00–22:00, đóng cuối tuần (Thứ Bảy +
    Chủ Nhật trước 22:00 UTC + Thứ Sáu sau 21:00 UTC). Câu chữ ghi rõ
    "giờ UTC" để không giả làm giờ broker cụ thể.
14. **Key i18n chỉ thêm 3 key giai đoạn A.** Các key giai đoạn B trong Phụ
    lục chưa thêm (xem Cách làm — A4).
15. **D-AI-09 ghi là ĐỀ XUẤT trong ADR này** (xem mục trên) — tuyệt đối
    không ghi là đã chốt.

## Điểm mở (theo thiết kế §10)

- **O-AI-3** — Câu chữ ngắn cho dòng số đo độ chính xác (§1.3) + câu chữ mẫu
  giải thích (§2.2): R5 chốt trước khi merge giai đoạn A. ADR này dùng
  nguyên văn Phụ lục thiết kế làm câu chữ ban đầu.
- **O-AI-7 (phần còn lại)** — Luồng sự kiện kinh tế đã xác minh từ MarketAux
  vào engine (map tin → tên + giờ + mức ảnh hưởng, quota, cache): lát
  riêng sau giai đoạn A, chưa xếp lịch.
- **D-AI-09** — Chờ Founder chốt cùng thiết kế vòng 3 (hoặc xác nhận riêng)
  trước khi vòng 3 bắt đầu; không chặn giai đoạn A.
- **O-AI-2** — GoldPulse có cần giấy phép tư vấn đầu tư không (R1 tư vấn →
  luật sư); không giả định trong slice này.
- **O-AI-6** — Vị trí lưu `disclaimer_ai_version` + log lời khuyên (§5.2/§5.4):
  quyết khi code giai đoạn B, không phải giai đoạn A.

## Kiểm chứng

- Test mới: `decision-explainer.test.ts` 13 test (AI-01 vi/en, SELL, WAIT,
  AI-02 INSUFFICIENT_DATA/NO_TRADE/WAIT+plan cũ, TC-29 audit số trên ma trận
  5 quyết định × vi/en × có/không plan, mã lạ, stale/gap, xác định, AI-03
  guard) + `ai-financial-skills.test.ts` 19 test (S1/S2/S3/S4 + AI-15 + AI-03
  trên mọi dòng skill) + 4 test render section AI trong
  `decision-panel.test.ts` — **36 test mới, tất cả xanh**.
- Full suite (worktree, 08/12): **211 file / 2019 test, tất cả PASS, 0 fail** —
  baseline main 33fb35f4 là 209 file / 1983 test → +2 file / +36 test mới
  (13 explainer + 19 skill + 4 render panel), 0 hồi quy. TC-29 xanh;
  TC-36 xanh; test V11-4b/V11-5/TPO không đổi.
- Typecheck root + desktop exit 0; ESLint exit 0; Prettier pass; Vite build
  exit 0.
- Không đổi: `score-calculator.ts`, `decision-gate.ts`, `trade-plan.ts`,
  `packages/regime/*`, `packages/mtf/*`, `packages/execution/*`,
  `packages/backtest/*`, WS/poller, Scanner. Test TC-29 xanh; TC-36 xanh;
  test V11-4b/V11-5/TPO không đổi.
- R5 rà câu chữ trên bản hiển thị thật trước khi merge (§2.3, O-AI-3);
  R7 QC theo chuẩn cũ (≥80/100 + 0 Critical + CI xanh) + TC-29 + guard từ
  ngữ (AI-01..04).
