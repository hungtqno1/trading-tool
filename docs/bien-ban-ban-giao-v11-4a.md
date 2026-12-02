# Biên bản bàn giao — V11-4a (Alerts: PRE window/earliest + tách nhãn 2 loại cảnh báo)

- **Ngày:** 2026-12-02
- **Người làm:** R4 (AI Developer)
- **Nhánh:** `v11-4a-alerts-window-labels` (worktree `~/workspace/goldpulse-v114a`, nền origin/main `73cc56d` — PR #21 V11-3b đã merge)
- **Thiết kế:** `Thiet-ke-V11-4a-Alerts-R3.md` (R3) + v1.2 §2/§6/§9 (docx) + memo từ ngữ R5 `R5_V12_Tu_ngu_v1.2_2026-12-02.md`
- **Trạng thái:** Code + test + docs xong, đã commit + push nhánh (xem §6). **Chưa mở PR** (R4 mở draft PR bằng trình duyệt sau). Chờ R5 rà từ ngữ (N4) → R7 QC → R6 quyết merge.
- **ADR:** `docs/adr/0047-v11-4a-alerts-window-labels.md` (D-49..D-53 + mọi lệch khỏi thiết kế).

## 1. Đã làm (đúng phạm vi thiết kế §5.1)

**(A) PRE theo pseudo-code v1.2 §2 (§1 thiết kế):** `AlertRule.preMode?` ("window" mặc định / "earliest") + `minReactionSec?` (mặc định 10) qua `validateRule` (thiếu → điền mặc định; `preMode` lạ → reject; `minReactionSec` phải là số nguyên ≥ 0); `effectiveLeadTimeSec = min(requested, candleSec/2)` không điều kiện (**D-19**: M1/20 → 20 là thay đổi hành vi, ghi trong ADR); `handleUpdate` viết lại theo pseudo-code (ổn định → kiểm stale PRE riêng → window/earliest); kiểm stale riêng **D-22** (`now` + `staleMsFor`, `defaultPreStaleMs`: vàng 5000ms, còn lại 3000ms; `lastTickMs === null` → không PRE); **CONFIRM muộn TC-04c** trong `handleClose` (ARMED + thỏa + ổn định lúc đóng nến → CONFIRM không cần PRE trước); busNote mới `Khung ${tf} chỉ báo trước tối đa ${eff} giây`; `fire()` set `kind: "condition"`. Desktop truyền `now` theo từng key engine trong `syncAlertEngines`; harness test + wiring test nối `now` vào đồng hồ mô phỏng.

**(B) Dispatcher + tách nhãn (§2 thiết kế):** `AlertEvent.kind?` ("condition"|"decision", mặc định condition khi thiếu); `formatText` 2 nhánh — condition live (tag `[SỚM]`/`[XÁC NHẬN]`/`[HỦY]`, "còn {n} giây" chỉ PRE, dòng cắt lead chỉ khi `eff < requested`, không MUA/BÁN/BUY/SELL, CANCEL không bịa mã lý do) và decision format-only theo đúng mẫu R5 §1.2 (payload phẳng `buyScore?`/`sellScore?`/`tradeEntry?`/`tradeSl?`/`tradeTp?`/`tradeRr?`/`cancelReason?`, test bằng event giả — **D-52, chưa có producer**); `formatAlertPopup` cùng 2 nhánh, giữ 1 dòng + disclaimer; dòng giải thích R5 đặt 1 lần ở đầu tab Cảnh báo + trong AlertDialog (dùng lại key `decision.conditionExplain`).

**(C) Từ hướng Tăng/Giảm — D-51 (§2.3):** helper mới `alert-direction.ts` (`directionLabel`: BUY → "Tăng"/"Up", SELL → "Giảm"/"Down", pure, có test); thông báo sau lưu dùng tên rule (bỏ token side); tên 2 rule preset → "— Tăng"/"— Giảm" (`presets.ts` + giá trị key `alert.presetTrendBuy`/`Sell`); selector hướng: giá trị key `alert.buy`/`sell` → Tăng/Giảm, Up/Down; thẻ rule + log trong RightPanel dùng `directionLabel`.

**(D) Dialog + tab (§3):** select `preMode` trong AlertDialog (mặc định window, prefill khi sửa) + dòng cắt lead dưới ô lead time (chỉ khi `eff < requested`); **F2** — nút "Sửa" luôn render, disabled + title = `alert.editDisabledHint` khi `draftRuleEdit(rule) === null`; **F3** — đang sửa + rule cũ có kênh telegram + key đã xóa → hiện dòng `alert.telegramKeyRemovedHint` dưới checkbox Telegram (checkbox vẫn ticked + disabled).

**(E) Dọn dẹp + hướng dẫn (§4):** **D-50** xóa 3 key i18n thừa `decision.noGap`/`creditCap`/`volumeUnavailable` khỏi cả 2 dict (kèm dọn danh sách `DECISION_KEYS` hardcode trong `decision-panel.test.ts` — xem §4); **N1** `formatDemoDateLabel` nhánh en → "27 Nov 2026" (Intl en-GB, UTC), vi giữ `dd/MM/yyyy`; **N2** thêm dòng AllTick Free chỉ demo products vào cả 2 bản hướng dẫn; **N3** đã xác minh URL đăng ký AllTick (xem §5); **B31** dịch đúng diff PR #17 sang `docs/user-guide.md` §7 + §14 theo đúng chuỗi EN thiết kế §4.5 (kèm sửa hệ quả D-51 ở §8 hai guide: "(BUY/SELL)" → "(Up/Down)", "MUA/BÁN" → "Tăng/Giảm").

**Không tăng version StrategyConfig (D-49).** Không thêm fixture file mới (D-25). Không đụng `packages/decision/*`, `packages/risk/*`, `packages/execution/*`, `packages/core/src/market-data-hub.ts`, gate D-41/D-46 trong `syncAlertEngines`, `packages/alerts/src/telegram.ts` — trừ 1 ngoại lệ ghi ở §4 (runner.ts).

## 2. Kiểm chứng (số thật)

| Kiểm tra                                           | Kết quả                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Baseline (worktree, main 73cc56d, trước khi code)  | **1299/1299 pass, 155 file** (thiết kế ghi 1296/154 là số cũ trước fix M-01)                                                                                                                                                                                                                                                         |
| Full suite sau khi code xong (head hiện tại)       | **1339/1339 pass, 159 file** — **+40 test mới, 0 hồi quy**                                                                                                                                                                                                                                                                           |
| Test mới (40)                                      | TC-04a/b/c/d, TC-33-analogue, TC-07 cập nhật, `effectiveLeadTimeSec`, `validateRule`, `defaultPreStaleMs`, PRE stale (2 + 1 null), `formatText` 2 nhánh (4), `formatAlertPopup` 2 nhánh (4), `directionLabel` (3), dialog preMode/F2/F3/cap line (12), RightPanel F2/D-51 (5), N1 ngày (3), preset-io (0 mới, sửa 1 kỳ vọng), xem §3 |
| Typecheck root (`tsc --noEmit`)                    | Sạch                                                                                                                                                                                                                                                                                                                                 |
| Typecheck desktop (`apps/desktop`, `tsc --noEmit`) | Sạch                                                                                                                                                                                                                                                                                                                                 |
| ESLint (file chạm)                                 | Sạch                                                                                                                                                                                                                                                                                                                                 |
| Prettier (file chạm)                               | Sạch sau `--write`                                                                                                                                                                                                                                                                                                                   |
| Vite build (trong `apps/desktop`)                  | Pass (cảnh báo chunk > 500 kB có từ trước)                                                                                                                                                                                                                                                                                           |

## 3. Test mới/sửa (40 test mới ròng)

**File test mới (23 test):**

- `packages/alerts/src/engine-pre-stale.test.ts` (3): `defaultPreStaleMs` (XAUUSD/XAGUSD → 5000; BTCUSDT/ETHUSDT → 3000); tick cũ 8s (vàng) → không PRE, vẫn ARMED, tick tươi sau → PRE được; `lastTickMs === null` → không PRE.
- `apps/desktop/src/components/alert-dialog-v114a.test.ts` (12): build*Rule preMode mặc định window / giữ earliest; `editRulePatch` mang preMode; `leadTimeCappedText` (M1/30, M5/60, vi+en, không còn placeholder); lưu rule earliest qua store thật; SSR render — tạo mới có select preMode + dòng R5, không dòng cắt lead (M9); sửa rule M1 → dòng cắt lead hiện; sửa rule M5 → không hiện; F3 hint hiện khi sửa rule có kênh telegram (key đã xóa); F3 âm khi rule không có kênh telegram.
- `apps/desktop/src/components/right-panel-v114a.test.ts` (5): dòng R5 ở đầu tab; thẻ rule "XAUUSD Tăng" / "BTCUSDT Giảm", không "BUY"/"SELL"; dòng log "XAUUSD Tăng"; F2 — rule proximity → nút "Sửa" disabled + đúng title; F2 — rule trend → nút "Sửa" không disabled.
- `apps/desktop/src/components/alert-direction.test.ts` (3): BUY → Tăng/Up; SELL → Giảm/Down (vi+en).

**File test cũ (17 test ròng mới):**

- `packages/alerts/src/engine.test.ts` (+4): TC-04 cũ → TC-04a (window, PRE 12:04:00/còn 60s) + TC-04d (earliest, PRE 12:03:33/còn 87s, giữ assertion cũ); TC-04b mới (thỏa lúc còn 40s → PRE còn 37s + `formatText` chứa "còn 37 giây"); TC-04c mới (thỏa lúc còn 8s → không PRE, 1 CONFIRM lúc đóng); TC-33-analogue mới (dao động trong cửa sổ → tối đa 1 PRE/nến, không CANCEL giữa nến, CONFIRM lúc đóng); TC-05 (rớt giá dời 12:04:00 → 12:04:30 — xem §4); TC-07 cập nhật (PRE 12:03:30/còn 30s + chuỗi busNote mới — thay đổi có chủ ý); projected test (remainingSec 83 → 60).
- `packages/alerts/src/dispatcher.test.ts` (+2): `formatText` condition (tag, "còn N giây" chỉ PRE, dòng cắt lead khi `eff < requested`, không MUA/BÁN, CANCEL không bịa mã) + decision (mẫu R5 §1.2, PRE/CONFIRM/CANCEL, thiếu trường → bỏ dòng) + thiếu kind → mặc định condition.
- `packages/alerts/src/rules.test.ts` (+2): `validateRule` điền `preMode`/`minReactionSec` mặc định, giữ giá trị khi có, reject `preMode` lạ / `minReactionSec` âm / không nguyên.
- `packages/alerts/src/state-machine.test.ts` (+1): D-19 (M1/20 → 20, H1/90 → 90).
- `packages/alerts/src/presets.test.ts` (+1): tên preset Tăng/Giảm, không MUA/BÁN.
- `apps/desktop/src/engine/alert-wiring.test.ts` (+4): `formatAlertPopup` 2 nhánh (condition PRE/CONFIRM/CANCEL + decision event giả + thiếu kind → condition); engine nối `now` mô phỏng (xem §4).
- `apps/desktop/src/engine/demo-data.test.ts` (+3): N1 — 27/11/2026 → en "27 Nov 2026", vi "27/11/2026"; 05/06/2026 → en "5 Jun 2026", vi "05/06/2026"; không nến → "—".
- `packages/alerts/src/engine-gating.test.ts` (0 mới, sửa 2): TC-10 cả 2 test pin `preMode: "earliest"` (xem §4).
- `packages/alerts/src/preset-io.test.ts` (0 mới, sửa 1): kỳ vọng parse điền thêm `preMode`/`minReactionSec` mặc định.
- `packages/alerts/src/stats.test.ts` (0 mới, sửa 1): fixture TC-05 dời rớt giá 12:04:00 → 12:04:30.
- `apps/desktop/src/components/alert-dialog-b39.test.ts` (0 mới, sửa 1): kỳ vọng `editRulePatch` thêm `preMode: "window"`.
- `apps/desktop/src/components/decision-panel.test.ts` (0 mới, sửa 1): bỏ `noGap`/`creditCap` khỏi `DECISION_KEYS` (xem §4).

**Chạy lại, không đổi hành vi:** TC-06, TC-08, TC-09, TC-11, cooldown, log/markDelivered, preset integration (đổi sang window: PRE 12:04:00/còn 60s).

## 4. Lệch khỏi thiết kế (đầy đủ trong ADR-0047)

1. **CONFIRM muộn TC-04c** — thiết kế §1.4 chỉ viết lại `handleUpdate`; CONFIRM muộn trong `handleClose` là hệ quả bắt buộc của docx §2/§9. TC-04c lộ bug thật: nhánh này tham chiếu `rule` không tồn tại (ReferenceError) — đã sửa thành `rt.rule.stabilitySec`.
2. **`packages/backtest/src/runner.ts` (ngoài phạm vi):** lái AlertEngine trên nến lịch sử; không nối `now` thì kiểm stale D-22 chặn mọi PRE (0 giao dịch). Sửa tối thiểu: theo dõi `lastTickTs` + `now: () => lastTickTs`. Hành vi giữ nguyên.
3. **Preset creators set `preMode`/`minReactionSec` tường minh** (thiết kế §1.2 nói không set): để round-trip serialize/parse preset giống hệt. Giá trị bằng mặc định, hành vi không đổi.
4. **"còn N giây" viết thường:** thiết kế §2.2 viết "Còn {n} giây" nhưng §5.2 TC-04b assert literal "còn 37 giây" — làm theo §5.2.
5. **TC-10 pin `earliest`:** với window mặc định, kịch bản "ngắt sau PRE" không xảy ra (PRE window 12:04:00, ngắt 12:03:40). Pin cả 2 test sang `earliest` để giữ kịch bản; không nới `staleMs`.
6. **Fixture TC-05 + stats TC-05:** rớt giá dời 12:04:00 → 12:04:30 (phải sau PRE window 12:04:00).
7. **D-50 mở rộng sang test:** `decision-panel.test.ts` hardcode `DECISION_KEYS` vẫn liệt kê `noGap`/`creditCap` đã xóa — bỏ 2 mục (grep xác nhận 0 chỗ dùng trong code).
8. **Dạng `now` desktop:** `() => this.nowMs(keyRules[0]?.symbol ?? "")` theo từng key engine (thiết kế viết gọn `() => this.nowMs(symbol)`).
9. **Worktree `node_modules` sai (sửa môi trường):** `node_modules` gốc + `apps/desktop/node_modules` là symlink tuyệt đối sang worktree **v113** (cũ) → test desktop import `@goldpulse/alerts` cũ (`DEFAULT_PRE_MODE` = `undefined`, probe xác nhận). Đã chạy `pnpm install --frozen-lockfile` trong worktree để tạo `node_modules` đúng. Baseline 1299 giữ nguyên giá trị so sánh (code không đổi, chỉ đường resolve module về đúng).
10. **Tên preset đầy đủ:** `"Xu hướng + Động lượng — Tăng — XAUUSD M9"` (chuỗi thiết kế + hậu tố `— {symbol} {timeframe}` đã có sẵn).

## 5. N3 — kết quả xác minh URL đăng ký AllTick

- Tìm kiếm web + đọc trang chủ **alltick.co** (crawl 2026-12-02 09:10 UTC): **không có trang đăng ký riêng**. Đăng ký qua nút "Get a free key" / "Generate a free API key in seconds... by registering" trên trang chủ; FAQ ghi "Visit the official AllTick website and find the registration page".
- **Giữ `https://alltick.co`** trong `settingsLogic.ts`, không đổi code, không đoán URL. FAQ cũng xác nhận "The free tier includes real-time data for a limited set of symbols" (khớp N2).

## 6. Push / PR

- Nhánh `v11-4a-alerts-window-labels`, 1 commit từ xa qua script `goldpulse-push-branch.py` (verify compare ahead_by 1 / behind_by 0 — xem báo cáo R4 cho parent).
- **Chưa mở PR** — R4 mở draft PR bằng trình duyệt sau (theo quy trình: PR draft → CI xanh → R5 rà từ ngữ → R7 QC → R6 quyết merge).

## 7. Checklist kiểm tay cho Founder (mốc GD4a, ~08–10/12, D-30)

Kiểm trên bản nội bộ GD4a (sau khi V11-4a merge + build), cùng các mục GD4a khác:

1. **PRE window:** tạo rule xu hướng M5, lead 60 — điều kiện ổn định từ sớm → PRE bắn lúc nến còn **60 giây** (không phải ngay khi ổn định); thông báo ghi "còn 60 giây".
2. **PRE earliest:** đổi rule sang "Báo ngay khi ổn định" → PRE bắn ngay khi điều kiện ổn định 3 giây.
3. **M1:** rule M1, lead 60 → dialog + thông báo ghi "Khung M1 chỉ báo trước tối đa 30 giây"; PRE bắn lúc còn 30 giây.
4. **Không PRE khi quá muộn:** điều kiện hình thành khi nến còn < 10 giây → không PRE, chỉ CONFIRM khi nến đóng.
5. **Nhãn Tăng/Giảm:** thẻ rule + log + selector hướng + tên preset hiện "Tăng"/"Giảm", không còn "MUA"/"BÁN"/"BUY"/"SELL" ở tab Cảnh báo và dialog.
6. **F2:** rule có proximity/projected → nút "Sửa" hiện nhưng mờ + tooltip "Quy tắc này không sửa được trong dialog — hãy xóa rồi tạo lại."
7. **F3:** sửa rule có kênh Telegram sau khi đã xóa key ở Cài đặt → hiện dòng "Đã xóa key Telegram ở Cài đặt — kênh giữ nguyên, nhập lại key để gửi được"; checkbox Telegram vẫn ticked + khóa.
8. **Nhãn DEMO ngày:** nhãn demo bản tiếng Anh hiện "27 Nov 2026" (không phải "27/11/2026").
9. **Hướng dẫn:** `docs/user-guide.md` §7 (xóa hình vẽ: chọn bằng mọi công cụ, thanh nổi, menu chuột phải, xóa tất cả 2 bước) + §14 (hàng Delete) đã đúng bản tiếng Việt mới.
10. **Không hồi quy:** TC-10 (ngắt mạng 30s → nối lại vẫn PRE/CONFIRM đúng, không cảnh báo sai) + TC-05 (PRE rồi mất điều kiện → CANCEL lúc đóng, không CONFIRM).

## 8. Điểm mở / việc chưa làm

- **N4 / O-V11-4a-2:** R5 rà lại từ ngữ trước merge; Founder chưa phê duyệt từ ngữ v1.2. Nếu Founder sửa từ ngữ thì cập nhật trong V11-4a.
- **O-V11-4a-1:** K-U vòng 1 (n=1 pilot) chạy trên bản V11-3; V11-4a không chờ kết quả này.
- **O-V11-4a-4:** Producer event quyết định (`kind: "decision"`) — V11-4b.
- **D-5 / M7 (riêng):** đo credit ledger-vs-header vẫn mở sau 2 lần thử 429 ngày 02/12; Founder kiểm dashboard Twelve Data rồi mới thử lại.
- Test flaky `series.test.ts` (timeout khi chạy song song) không đụng — điều tra riêng sau 04/12 theo lệnh R6.
