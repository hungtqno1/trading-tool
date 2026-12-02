# ADR-0047 — V11-4a (Alerts): PRE window/earliest + tách nhãn 2 loại cảnh báo + dọn i18n + hướng dẫn B31/N1/N2

- **Ngày:** 2026-12-02
- **Người viết:** R4
- **Trạng thái:** Chấp nhận (chờ R5 rà từ ngữ + R7 QC + R6 quyết merge)
- **Liên quan:** Thiết kế R3 `Thiet-ke-V11-4a-Alerts-R3.md`; v1.2 §2 + §6 + §9 (docx); R5 `R5_V12_Tu_ngu_v1.2_2026-12-02.md`; D-11, D-19, D-22, D-48, D-49, D-50, D-51, D-52, D-53
- **Nền:** `origin/main` **73cc56d** (PR #21 V11-3b đã merge). Baseline đo lại trên worktree trước khi code: **1299/1299, 155 file** (thiết kế ghi 1296/154 là số cũ trước fix M-01).

## Bối cảnh

Code trên 73cc56d phát PRE khi `remainingSec >= effLead` — tức chỉ có chế độ `earliest` chưa đặt tên, ngược v1.2 §2 (window yêu cầu `remaining <= eff`). Đồng thời 4 nhóm chữ MUA/BÁN cũ trong bundle (tên preset, nhãn hướng, `formatText`, thông báo sau lưu) vẫn gắn nhãn MUA/BÁN cho cảnh báo điều kiện — F1 backlog GD4a. V11-4a là nửa GD4a về Alerts: viết lại PRE theo đúng pseudo-code v1.2 §2, tách nhãn 2 loại cảnh báo, sửa dialog/tab Cảnh báo (F2/F3), dọn 3 key i18n thừa, và gộp hướng dẫn B31 (EN) + N1/N2/N3.

## Quyết định

### 1. PRE theo pseudo-code v1.2 §2 — preMode + minReactionSec + stale riêng (D-19, D-22)

- `AlertRule` thêm `preMode?: "window" | "earliest"` (mặc định `"window"`) và `minReactionSec?: number` (mặc định `10`). `validateRule` điền mặc định khi thiếu; `preMode` lạ thì reject; `minReactionSec` phải là số nguyên ≥ 0 (không giới hạn trên — lớn hơn `effLead` chỉ nghĩa là không bao giờ có PRE ở chế độ window, đó là hành vi đã ghi rõ, không phải lỗi). Rule cũ thiếu 2 field → điền mặc định khi load, không migration.
- `effectiveLeadTimeSec(requested) = Math.min(requested, candleSec / 2)` không điều kiện (**D-19**): M1/20 → **20** (code cũ trả 30 — thay đổi hành vi, ghi rõ ở đây); M1/60 → 30; M2/60 → 60; M5/60 → 60; H1/90 → 90.
- `handleUpdate` viết lại theo đúng thứ tự pseudo-code §1.4: ổn định (`elapsed >= stabilitySec && metCount >= 3`) → kiểm stale PRE riêng → window (`remaining <= eff`, `remaining >= minReaction`) hoặc earliest (`remaining >= minReaction`) → PRE. Khi chưa đủ điều kiện thì **GIỮ ARMED**, không reset `metSince`/`metCount`; mất điều kiện khi ARMED thì về IDLE; đã PRE_ALERT thì giữ tới lúc đóng nến (không CANCEL giữa nến).
- Kiểm stale riêng của PRE (**D-22**): `AlertEngineOptions` thêm `now?: () => number` (mặc định `Date.now`) và `staleMsFor?: (symbol) => number` (mặc định `defaultPreStaleMs`: XAUUSD/XAGUSD → 5000ms, còn lại → 3000ms). `dataOk = lastTickMs !== null && wallNow() - lastTickMs <= staleMs`. Cần `now` riêng vì giờ đánh giá (`updateNowMs`) chính là giờ tick nên `nowMs - lastTickMs` luôn ≈ 0 — kiểm sẽ vô nghĩa nếu dùng giờ đánh giá. Gate cũ (kill switch, D-41 demo, stale Hub, thị trường đóng, nến thiếu) vẫn chạy trước; kiểm stale PRE là cộng thêm, hai cổng AND. CONFIRM lúc đóng nến không bị kiểm này chặn. Desktop truyền `now: () => this.nowMs(keyRules[0]?.symbol ?? "")` theo từng key engine (một engine cho một cặp symbol|TF; mọi rule trong key đó cùng symbol).
- Harness test (`test-harness.ts`) nối `now` của engine vào đồng hồ mô phỏng (`() => this.simulatedNow() ?? Date.now()`); `alert-wiring.test.ts` (desktop) nối `now: () => lastTickTs ?? Date.now()` — không nối thì tick fixture 30/11/2026 luôn bị coi là stale so với `Date.now()` và không bao giờ có PRE.
- busNote của event PRE đổi thành `Khung ${tf} chỉ báo trước tối đa ${eff} giây` (chỉ khi `eff < requested` trong thông báo; busNote ghi dòng này khi bị cắt). `fire()` set `kind: "condition"`.

### 2. CONFIRM muộn — TC-04c (lấp khoảng trống thiết kế)

- Thiết kế §1.4 chỉ viết lại `handleUpdate` ("GIỮ ARMED tới lúc đóng nến"); **CONFIRM muộn là hệ quả bắt buộc** của docx v1.2 §2 ("Điều kiện hình thành khi nến còn < 10 giây → không có PRE, chỉ có CONFIRM khi nến đóng") và §9 TC-04c ("Không có PRE; 1 CONFIRM"). `handleClose`: khi state ARMED + điều kiện vẫn thỏa + đủ ổn định lúc đóng nến → CONFIRM mà không cần PRE trước đó; chưa đủ ổn định thì reset lặng, không xác nhận. Đây là lấp khoảng trống thiết kế theo đúng docx, không phải lệch khỏi v1.2.
- TC-04c phát hiện **bug thật trong code mới**: nhánh CONFIRM muộn trong `handleClose` tham chiếu `rule.stabilitySec` trong khi `rule` không tồn tại trong scope đó (ReferenceError lúc chạy). Đã sửa thành `rt.rule.stabilitySec`. Nhánh này mới hoàn toàn ở V11-4a nên không có test cũ nào chạm tới.

### 3. Tách nhãn 2 loại cảnh báo — D-51, D-52 (§2 thiết kế)

- `AlertEvent` thêm `kind?: "condition" | "decision"`; `fire()` set `kind: "condition"`; `formatText`/`formatAlertPopup` mặc định `event.kind ?? "condition"` (event cũ/test cũ không có kind vẫn chạy).
- Nhánh **condition** (chạy thật): tag `[SỚM]`/`[XÁC NHẬN]`/`[HỦY]`; PRE ghi `còn {n} giây` (n = `Math.round(payload.remainingSec)`, chỉ PRE); dòng cắt lead chỉ khi `eff < requested`; **không MUA/BÁN/BUY/SELL**; CANCEL không bịa mã lý do (mã SCORE_DROP/GATE_DATA/RR_FAILED/MTF_CONFLICT là của tín hiệu quyết định, V11-4b). `formatAlertPopup` cùng 2 nhánh, giữ dạng 1 dòng + disclaimer.
- Nhánh **decision** (chỉ format, **D-52**): theo đúng mẫu câu R5 memo §1.2 (PRE "Thiết lập MUA đạt chuẩn — Ứng viên, chờ xác nhận (PRE)", CONFIRM "… — Đã xác nhận", CANCEL "… đã hủy — {mã lý do}" + dòng "Hủy không có nghĩa là bạn đã thua một lệnh. …"), payload phẳng `buyScore?`/`sellScore?`/`tradeEntry?`/`tradeSl?`/`tradeTp?`/`tradeRr?` (số), `cancelReason?` (chuỗi); trường nào thiếu thì bỏ dòng đó, không bịa số; dòng phụ cố định dưới điểm số. Test bằng event giả — **chưa có producer** ở GD4a (producer ở V11-4b, O-V11-4a-4).
- Dòng giải thích cố định của R5 ("Đây là cảnh báo theo quy tắc bạn tự dựng. …") đặt **một lần** ở đầu tab Cảnh báo + trong AlertDialog, dùng lại key `decision.conditionExplain` đã có — không lặp trong từng thông báo.
- Từ hướng hiển thị (**D-51**): helper mới `alert-direction.ts` — `directionLabel(side, language)`: BUY → "Tăng"/"Up", SELL → "Giảm"/"Down" (pure, có test). Đổi: thông báo sau lưu dùng tên rule (bỏ token side); tên 2 rule preset → "— Tăng"/"— Giảm" (cả `presets.ts` lẫn giá trị key `alert.presetTrendBuy`/`Sell`); selector hướng: giá trị key `alert.buy`/`sell` → "Tăng"/"Giảm" (vi), "Up"/"Down" (en); thẻ rule + log trong RightPanel dùng `directionLabel`.
- Tên preset đầy đủ trong code là `"Xu hướng + Động lượng — Tăng — XAUUSD M9"` (chuỗi trong thiết kế §2.3 + hậu tố `— {symbol} {timeframe}` đã có sẵn từ trước).

### 4. Dialog + tab Cảnh báo — preMode, F2, F3 (§3 thiết kế)

- AlertDialog thêm select "Chế độ báo sớm" (key `alert.preModeLabel`), mặc định `window`, prefill từ rule khi sửa (rule cũ thiếu field → `window`); dòng cắt lead hiện dưới ô lead time khi `eff < requested` (key `alert.leadTimeCapped`, placeholder `{tf}`/`{eff}` thay bằng `.replace()` vì `tx()` không có tham số — theo mẫu ghép số sẵn có trong codebase).
- **F2:** nút "Sửa" **luôn render**; khi `draftRuleEdit(rule) === null` thì `disabled` + `title` = `alert.editDisabledHint` ("Quy tắc này không sửa được trong dialog — hãy xóa rồi tạo lại.").
- **F3:** khi đang sửa + rule cũ có kênh telegram + `telegramConfigured === false` → hiện dòng `alert.telegramKeyRemovedHint` dưới checkbox Telegram. Checkbox vẫn ticked + disabled (kênh được giữ nguyên — hành vi đúng, trước đây chỉ thiếu giải thích). Trong SSR `telegramConfigured` luôn false (useEffect không chạy) nên F3 test được qua render.

### 5. Dọn dẹp — D-50, N1, N2, N3, B31 (§4 thiết kế)

- **D-50:** xóa 3 key i18n thừa `decision.noGap` / `decision.creditCap` / `decision.volumeUnavailable` khỏi cả 2 dict vi + en. Đã grep lại trên 73cc56d: không component nào dùng 3 key này. Dọn thêm danh sách `DECISION_KEYS` hardcode trong `decision-panel.test.ts` (vẫn liệt kê `noGap`/`creditCap`) — đó là danh sách test, không phải code dùng key.
- **N1:** `formatDemoDateLabel` nhánh en → `Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })` → "27 Nov 2026"; nhánh vi giữ `dd/MM/yyyy`.
- **N2:** thêm dòng AllTick Free chỉ gồm demo products vào mục hướng dẫn lấy key ở cả 2 bản hướng dẫn (vi + en, đúng chuỗi thiết kế §4.3).
- **N3 — đã xác minh:** tìm kiếm web + đọc trang chủ alltick.co (crawl 2026-12-02 09:10 UTC) cho thấy **không có trang đăng ký riêng** — đăng ký qua nút "Get a free key" trên trang chủ; FAQ ghi "Visit the official AllTick website and find the registration page". Giữ `https://alltick.co` trong `settingsLogic.ts`, **không đổi code**. FAQ cũng xác nhận "The free tier includes real-time data for a limited set of symbols" (khớp N2).
- **B31:** dịch đúng diff PR #17 sang `docs/user-guide.md` §7 + §14 theo đúng chuỗi EN thiết kế §4.5. Kèm theo 1 sửa hệ quả của D-51 ngoài phạm vi B31: §8 guide EN "(BUY/SELL)" → "(Up/Down)", VI "MUA/BÁN" → "Tăng/Giảm" (selector hướng trong dialog đã đổi chữ).

### 6. Không tăng version StrategyConfig — D-49

Không tăng version ở V11-4a; D-16 (bỏ `dataQuality` + version → v1.2.0) vẫn ở V11-4b. Các field PRE mới tương thích ngược qua `validateRule`.

### 7. TC-33 ở V11-4a là bản tương tự — D-53

Điều kiện dao động trong cửa sổ 60s (thỏa/mất/thỏa liên tục) → tối đa 1 PRE/nến/rule, không CANCEL giữa nến; CONFIRM khi thỏa lúc đóng. Bản điểm số đầy đủ (74–77) kiểm lại ở V11-4b.

### 8. Thang điểm GD4a + K-U — D-11, D-48

- **D-11 thắng** docx §10: QC nhóm 1, 2, 3, 7 = 60đ (nhóm 4 Decision Engine + nhóm 5 Trade Plan chưa tồn tại ở GD4a nên không chấm được).
- **D-48:** K-U vòng 1 chạy n=1 (Founder duy nhất), pilot phát hiện lỗi từ ngữ, không áp ngưỡng ≥4/5, không ghi "vòng 1 đạt" vào hồ sơ V11-4b với n=1.

## Lệch khỏi thiết kế / phạm vi (ghi rõ để R7 không chấm là thiếu)

1. **`packages/backtest/src/runner.ts` — ngoại lệ ngoài phạm vi, có lý do.** Thiết kế §5.1 ghi "KHÔNG đụng `packages/backtest/*`". Nhưng runner lái AlertEngine trên nến lịch sử (fixture 30/11/2026, demo CSV 27/11/2026); với `now` mặc định là `Date.now()`, kiểm stale mới D-22 chặn mọi PRE (0 giao dịch — hồi quy). Sửa tối thiểu 4 dòng: theo dõi `lastTickTs` + truyền `now: () => lastTickTs` vào engine. Hành vi giữ nguyên (đồng hồ mô phỏng = giờ tick, như harness test). Đây là sửa wiring, không đổi logic backtest.
2. **Preset creators set `preMode`/`minReactionSec` tường minh.** Thiết kế §1.2 nói preset trend "không set `preMode` — rule preset vẫn dùng mặc định window". R4 set tường minh `"window"` + `10` trong `createTrendMomentumRules`/`createPriceRule` để round-trip serialize/parse preset giống hệt (nếu không, `parseRulePreset` → `validateRule` điền thêm 2 field mà bản gốc không có → test round-trip fail). Giá trị bằng đúng mặc định nên hành vi không đổi.
3. **"còn N giây" viết thường.** Thiết kế §2.2 (khối layout) viết "Còn {n} giây" nhưng §5.2 TC-04b assert literal `"còn 37 giây"`. R4 làm theo literal §5.2 (viết thường). Nội dung không đổi, chỉ khác hoa/thường ở đầu dòng.
4. **TC-10 pin `preMode: "earliest"`.** Thiết kế §5.2 nói TC-10 "chạy lại, không viết lại", nhưng với mặc định window mới, kịch bản "ngắt sau PRE" không xảy ra (PRE window bắn 12:04:00, ngắt lúc 12:03:40 — trước cửa sổ). Pin cả 2 test TC-10 sang `earliest` để giữ nguyên kịch bản đã kiểm (PRE 12:03:33 → ngắt 12:03:40 → nối lại → PRE lại trên cùng nến). Hành vi window được kiểm bởi TC-04a/TC-05. **Không nới `staleMs`** (đúng chỉ đạo §5.2).
5. **Fixture TC-05 (và stats TC-05) dời điểm rớt giá 12:04:00 → 12:04:30.** Với window, PRE bắn 12:04:00; rớt giá đúng 12:04:00 thì chưa có PRE nào (tick 12:04:00 đã mất điều kiện) → log rỗng, kịch bản PRE + CANCEL không xảy ra. Dời rớt giá về sau PRE để giữ kịch bản.
6. **Test `alert-wiring.test.ts` cần nối `now`.** Thiết kế không nhắc, nhưng wiring test desktop (M1, fixture 30/11) cần `now: () => lastTickTs ?? Date.now()` như harness — nếu không, kiểm stale D-22 chặn PRE fixture. Sửa test, không sửa logic.
7. **Dạng `now` desktop.** Thiết kế §1.4.1 viết `() => this.nowMs(symbol)`; code truyền `() => this.nowMs(keyRules[0]?.symbol ?? "")` theo từng key engine (một engine cho một cặp symbol|TF; mọi rule trong key đó cùng symbol nên `keyRules[0]` đủ).
8. **Worktree `node_modules` sai (sửa môi trường, không phải code).** Worktree v114a được tạo với `node_modules` gốc + `apps/desktop/node_modules` là symlink tuyệt đối sang worktree **v113** (cũ, `@goldpulse/alerts` chưa có `DEFAULT_PRE_MODE`/`kind`/`preMode`). Hậu quả: test desktop import `@goldpulse/alerts` cũ — `DEFAULT_PRE_MODE` là `undefined` (probe xác nhận), test dialog preMode fail, còn wiring test pass "nhờ" engine cũ không có kiểm stale. Đã chạy `pnpm install --frozen-lockfile` trong worktree để tạo `node_modules` đúng (resolve về `packages/*` của v114a). Baseline 1299 đo trước khi sửa môi trường vẫn giữ nguyên giá trị so sánh vì code không đổi — chỉ đường resolve module đổi về đúng.

## Kiểm chứng

- Full suite: **1299/1299 (155 file, baseline trên 73cc56d) → 1339/1339 (159 file), +40 test mới, 0 hồi quy.** 4 file test mới: `engine-pre-stale.test.ts` (3), `alert-dialog-v114a.test.ts` (12), `right-panel-v114a.test.ts` (5), `alert-direction.test.ts` (3); +17 test ròng trong file test cũ.
- Test mới theo §5.2: TC-04a/b/c/d, TC-33-analogue, TC-07 cập nhật (PRE 12:03:30/còn 30s + chuỗi busNote mới — thay đổi có chủ ý), TC-05/06/08/09/11 chạy lại, TC-10 chạy lại (pin earliest, xem lệch #4), `effectiveLeadTimeSec` (M1/20 → 20, H1/90 → 90), `validateRule`, `defaultPreStaleMs`, PRE stale (tick cũ 8s vàng → không PRE, vẫn ARMED; tick tươi sau → PRE; `lastTickMs === null` → không PRE), `formatText` 2 nhánh, `formatAlertPopup` 2 nhánh, `directionLabel`, dialog (preMode/F2/F3/cap line), i18n sau xóa 3 key, N1 ngày.
- Typecheck root + desktop sạch; ESLint sạch (file chạm); Prettier sạch; Vite build sạch (từ trong `apps/desktop`; cảnh báo chunk > 500 kB đã có từ trước).
- Test flaky `series.test.ts` (timeout khi chạy song song) **không đụng** — điều tra riêng sau 04/12 theo lệnh R6.

## Điểm mở

- **O-V11-4a-1:** K-U vòng 1 (n=1 pilot, D-48) chạy trên bản V11-3; nếu phát hiện lỗi từ ngữ về kịp trước merge thì vá trong V11-4a, không thì sang V11-4b. V11-4a không chờ kết quả này.
- **O-V11-4a-2 / N4:** Founder chưa phê duyệt từ ngữ v1.2 (R6 hỏi ~08:50 ngày 02/12); R5 rà lại từ ngữ trước merge; nếu Founder sửa thì cập nhật trong V11-4a.
- **O-V11-4a-4:** Producer cho event quyết định (`kind: "decision"`) — V11-4b. Ở GD4a nhánh format này không thể chạy trong app.
- **O-V11-4a-5:** Thông báo song ngữ — `formatText`/`formatAlertPopup` hiện chỉ tiếng Việt (như từ trước). Backlog, không phải gap GD4a.
- **O-V11-4a-6:** Hiển thị BUY/SELL trong Backtest — R5 rà lại ở V11-5 nếu cần; không thuộc V11-4a.
- **D-5 / M7 (riêng, không thuộc lát này):** đo credit ledger-vs-header vẫn mở sau 2 lần thử 429 ngày 02/12; Founder kiểm dashboard Twelve Data rồi mới thử lại (không thử lần 3 trước đó).
