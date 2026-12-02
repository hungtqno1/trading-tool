# Biên bản bàn giao — V11-3b (P1 BYOK + "Dùng ngay")

- **Ngày:** 2026-12-02
- **Người làm:** R4 (AI Developer)
- **Nhánh:** `v11-3b-byok-dung-ngay` (worktree `~/workspace/goldpulse-v113b`, nền origin/main `3c065fb` — merge commit PR #20 V11-3)
- **Thiết kế:** Spec P1 `Spec-P1-BYOK-Dung-ngay_2026-12-02.md` + rà soát R3 `Ra-soat-Spec-P1-BYOK-R3.md` + memo từ ngữ R5 `R5_V12_Tu_ngu_v1.2_2026-12-02.md`
- **Trạng thái:** Code + test + docs xong. **Chưa push, chưa mở PR** (R4 push sau khi kiểm độc lập, như V11-3). Chờ R5 rà từ ngữ → R7 QC → R6 quyết merge.
- **Head commit:** xem `git log 3c065fb..HEAD` để biết head hiện tại (biên bản viết tới head `2c51b5b`, 9 commit; commit cuối chỉ sửa bảng kiểm chứng trong biên bản này).

## 1. Đã làm (đúng phạm vi D-37..D-42)

**(A) Mode "ready" ("Dùng ngay") — D-40:** `SourceMode` = `"demo" | "live" | "ready"`; nguồn theo từng mã bằng luật suy ra trong `engine.createProvider` (ready → vàng live nếu có key Twelve Data, demo nếu chưa; coin live Binance ngay); `SourceStateView.source` để UI ghi nhãn theo từng mã; mặc định ready CHỈ desktop lần đầu (`isTauri() ? "ready" : "demo"`), web giữ demo; mode lưu bền qua localStorage (`goldpulse.sourcemode`); `resyncGoldSymbols()` mới — nhập/xóa key chỉ dừng + start lại XAUUSD/XAGUSD, coin không gián đoạn (điểm rủi ro nhất, R3 §3.3); `pollSilver` gate theo `sourceFor("XAGUSD")`; nến đã đóng chỉ persist khi nguồn live theo từng mã.

**(B) Tạm dừng cảnh báo trên mã demo — D-41 (mở rộng D-36):** gate `paused` trong `syncAlertEngines` theo nguồn từng mã (`sourceFor(s) === "demo"`), áp cho cả mã demo trong mode ready VÀ Demo toàn cục; `nowMs`/`demoFinished`/`replayDemo` theo từng mã; note "Cảnh báo tạm dừng (dữ liệu demo)" song ngữ; StatusBar + ChartCell + LeftToolbar + RightPanel hiển thị theo nguồn từng mã.

**(C) Nhãn DEMO cho lệnh Paper — D-37:** hộp xác nhận (`PendingConfirmView.demo`), nhật ký (`note = "DEMO"` lúc đóng lệnh), CSV (cột `note` cuối, index 18), badge DEMO trong JournalTab. Không hạn chế thêm.

**(D) Bỏ OANDA — D-38:** xóa 2 field + check kết nối + hint khỏi Cài đặt (còn 8 field / 7 nhóm); `OandaProvider` giữ nguyên trong repo; ID credential + allowlist HTTP Tauri giữ nguyên (ngoài phạm vi "khỏi Cài đặt").

**(E) Màn key duy nhất + D-42:** Cài đặt 2 mục ("Vàng live — bắt buộc" chỉ Twelve Data / "Tùy chọn" với vai trò thật từng key); link đăng ký chính thức theo nhóm; AllTick chỉ ghi nhãn "dự phòng (chưa dùng cho biểu đồ)", KHÔNG nối fallback; nút "Nhập key vàng live" ở FirstRunModal + StatusBar mở Cài đặt đúng nhóm Twelve Data (scrollIntoView); FirstRunModal thêm lựa chọn "Dùng ngay" đầu tiên; nhãn demo có ngày fixture từ CSV, không hard-code.

**Ngoài phạm vi — KHÔNG làm:** Decision Engine (V11-4b); Scanner (V11-5); AllTick fallback (cần thiết kế riêng, D-42); sửa poller/L-06 (V11-3) hay M-01 (V11-4b); sửa D-2 (V11-4b); D-5.

## 2. Kiểm chứng (số thật)

| Kiểm tra                                               | Kết quả                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full suite lần 1 (trước fix CSP)                       | **1295/1296 pass** (154 file) — 1 fail, chưa xác định tên lúc đó                                                                                                                                                                                                                   |
| Full suite lần 2 (trước fix CSP, chạy lại để xác định) | **1295/1296 pass** — fail `csp.test.ts` (xem §3)                                                                                                                                                                                                                                   |
| Full suite lần 3 (sau fix CSP)                         | **1296/1296 pass** (154 file, 66,65s)                                                                                                                                                                                                                                              |
| Full suite lần 4 (sau fix CSP)                         | **1296/1296 pass** (154 file, 67,25s)                                                                                                                                                                                                                                              |
| Full suite lần 5 (head f33eecd, sau prettier code)     | **1295/1296 pass** — 1 fail transient, chạy lại ngay sau đó 1296/1296 (đúng mẫu flaky đã biết — xem §3)                                                                                                                                                                            |
| Full suite lần 6 (head a750589)                         | **1296/1296 pass** (154 file, 66,17s)                                                                                                                                                                                                                                              |
| Full suite lần 7 (R4 kiểm độc lập, head 2c51b5b)       | **1296/1296 pass** (154 file, 61,04s)                                                                                                                                                                                                                                             |
| Baseline 3c065fb                                       | 153 file, 1287/1287 → **+1 file, +9 test mới**                                                                                                                                                                                                                                     |
| Test V11-3b chạy riêng (7 file chạm)                   | **92/92 pass** (ready 6, alert-runtime 1, execution-service 35, execution-ui 17, engine 1, settingsLogic 16, connectionCheck 16)                                                                                                                                                   |
| Coverage (`vitest run --coverage`)                     | **1296/1296 pass**; tổng 97,84% lines / 89,5% branches / 97,86% funcs. V11-3b không đổi file `packages/*` nào nên config coverage (chỉ đo `packages/*`) không đo được phần mới/sửa ở `apps/desktop` — phần desktop được bao bởi 9 test mới + test sửa đích danh (như V11-3 đã ghi) |
| Typecheck root (`tsc --noEmit`)                        | Sạch                                                                                                                                                                                                                                                                               |
| Typecheck desktop (`apps/desktop`, `tsc --noEmit`)     | Sạch                                                                                                                                                                                                                                                                               |
| ESLint (`eslint .`)                                    | Sạch                                                                                                                                                                                                                                                                               |
| Prettier (file đổi)                                    | 8 file cần `--write` rồi sạch                                                                                                                                                                                                                                                      |
| Vite build (trong `apps/desktop`)                      | Pass, 4,71s (cảnh báo chunk > 500 kB có từ trước)                                                                                                                                                                                                                                  |

## 3. Test mới (12 test)

- `apps/desktop/src/engine/engine-v11-3b-ready.test.ts` (6): desktop lần đầu chưa key → mode ready, vàng demo / coin live Binance, `creditUsage.used === 0`, không fetch tới twelvedata; nhãn demo chứa ngày fixture từ CSV (27/11/2026, không hard-code); lưu key → vàng live, coin giữ nguyên nến + `lastTickAt`; xóa key → vàng về demo, coin không gián đoạn; tick vàng demo chảy thật nhưng rule không PRE/CONFIRM, không Telegram, ở IDLE; chuyển mode demo ↔ ready không mất rule.
- `apps/desktop/src/engine/execution-service.test.ts` (+2): mã demo → `pendingConfirm.demo = true` + journal trade `note = "DEMO"`; mã live → `demo = false` + `note = null`.
- `apps/desktop/src/components/execution-ui.test.ts` (+1): cột `note` CSV ở index 18 (cuối cùng), DEMO cho lệnh demo, trống cho lệnh live, cột cũ `is_paper` index 15 không đổi.
- `apps/desktop/src/components/confirm-order-dialog.test.ts` (+3, sửa R5): render hộp xác nhận lệnh — vi demo hiện "DEMO — dữ liệu mẫu", en demo hiện "DEMO — sample data" (key `execution.demoFill`), lệnh live không hiện nhãn DEMO.

**Test cũ sửa theo hành vi đổi có chủ ý (liệt kê đủ):**

- `apps/desktop/src/engine/alert-runtime.test.ts` — viết lại cho D-41: demo không còn PRE/CONFIRM (trước đây assert có PRE + CONFIRM); cơ chế PRE/CONFIRM vẫn được chứng minh ở `alert-wiring.test.ts` (gate riêng, không bị ảnh hưởng).
- `apps/desktop/src/settings/settingsLogic.test.ts` + `connectionCheck.test.ts` — D-38: 8 field / 7 nhóm (trước 10/8), `MISSING_KEY_GROUPS` 3 dòng (trước 4), bỏ test OANDA, thêm test Telegram thiếu chatId + section required/optional + hint AllTick D-42.
- `apps/desktop/src/engine/engine.test.ts` — +1 assert: web (không Tauri) giữ mặc định demo (R3 §3.4).
- `apps/desktop/src/security/csp.test.ts` — thêm 6 host link đăng ký vào `EXCLUDED_HOSTS` (xem §4.11): link mở trình duyệt ngoài, không phải fetch webview nên `connect-src` không áp dụng; KHÔNG mở rộng CSP allowlist.

**Fail duy nhất trước fix CSP — KHÔNG phải lỗi logic V11-3b:** `csp.test.ts` > "moi host code that fetch deu nam trong connect-src" — link đăng ký mới (`alltick.co` đầu tiên) không có trong `connect-src`. Đã fix bằng `EXCLUDED_HOSTS` (theo đúng mẫu `github.com` đã có trong test); 2 lần chạy full suite sau fix đều 1296/1296.

**Fail transient 1 lần ở lần 5 (1295/1296):** chỉ xảy ra 1 lần duy nhất trên head f33eecd, chạy lại ngay sau đó 1296/1296; diff giữa head f33eecd và các lần chạy sạch trước đó chỉ là prettier (khoảng trắng) + docs nên không phải hồi quy logic. Mẫu này khớp test flaky đã biết dưới tải song song (`series.test.ts` timeout, R6: điều tra riêng sau 04/12, không đụng vào lúc này). Tên test fail ở lần 5 không được ghi lại lúc đó — ghi nhận trung thực ở đây thay vì đoán.

## 4. Lệch khỏi spec / rà soát R3 (chi tiết ở ADR-0046 §3)

1. Lưu mode bền qua localStorage (spec §2.7) — kiến trúc cũ ép mặc định mỗi lần mở.
2. Link đăng ký theo NHÓM, không theo field (spec §3.5 nói theo field; Telegram có 2 field).
3. Nút StatusBar dùng "Nhập key vàng live" (spec §3.1 ghi "Nhập key để xem giá live") — theo brief nhiệm vụ.
4. Badge LIVE ở ChartCell chỉ hiện khi đã có nến.
5. Note engine cũ hard-code tiếng Việt giữ nguyên; chỉ note mới D-41 là song ngữ.
6. Nhãn DEMO của journal đóng dấu lúc ĐÓNG lệnh, không phải lúc mở.
7. Spec §2.4 ghi "poller bạc chưa nối" là stale — V11-3 đã merge poller (D-33).
8. Bài học test — "mồi" CredentialStore trước `createEngine()` (lazy verify backend qua dynamic import + invoke làm kẹt sync đầu + double-start nếu không mồi).
9. Không nhảy thời gian ngược với fake timer (nhắc lại từ ADR-0045).
10. Từ ngữ R5 là bản nháp, Founder chưa phê duyệt.
11. Link đăng ký làm fail test CSP → thêm 6 host vào `EXCLUDED_HOSTS`, không mở rộng CSP.

## 5. Đối chiếu checklist chấp nhận spec §5 (13 mục)

Tự động hóa bằng test được 7 mục; 6 mục còn lại cần kiểm tay trên bản build Windows thật (Founder/R7):

| #   | Mục                                                                                                                                 | Trạng thái                                                                      |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 1   | FirstRunModal mặc định "Dùng ngay", bấm tiếp tục không lỗi                                                                          | Kiểm tay (UI render chưa có test)                                               |
| 2   | Ô XAUUSD nến demo chạy, nhãn "DEMO — dữ liệu mẫu ngày 27/11/2026…"; StatusBar ghi "Dữ liệu mẫu (demo) — không phải giá thật"        | Test (nhãn + note) + kiểm tay (nến chạy trên UI)                                |
| 3   | Ô BTCUSDT giá live Binance, nhãn "LIVE"; TopBar badge "Dùng ngay"                                                                   | Test (nhãn nguồn) + kiểm tay (khớp giá thị trường)                              |
| 4   | Lần chạy đầu chưa key: không gọi Twelve Data, ledger = 0 credit                                                                     | **Test** (`creditUsage.used === 0`, `twelveDataCalls === 0`)                    |
| 5   | Nhập key → vàng/bạc live, coin không khởi động lại                                                                                  | **Test** (start/stop counts + nến/`lastTickAt` coin) + kiểm tay (không giật UI) |
| 6   | Xóa key → vàng/bạc về demo, không trống, không crash                                                                                | **Test**                                                                        |
| 7   | Chưa cấu hình Telegram: cảnh báo trên vàng demo → không tin Telegram, không popup; StatusBar ghi "Cảnh báo tạm dừng (dữ liệu demo)" | **Test** (alertLog + activeAlerts rỗng)                                         |
| 8   | Lệnh Paper trên vàng demo → nhật ký ghi "DEMO"                                                                                      | **Test** (journal + CSV)                                                        |
| 9   | Demo chạy hết fixture (~69s): đèn vàng, nút ▶ phát lại từ đầu                                                                       | Kiểm tay (luồng replay có sẵn; gate replay theo nguồn demo đã đổi)              |
| 10  | Chuyển mode Dùng ngay → Demo → Live → Dùng ngay: không mất rule/preset/template, đúng nguồn từng mã                                 | **Test** (rule giữ nguyên qua demo ↔ ready) + kiểm tay (preset/template + Live) |
| 11  | i18n: chuỗi mới đủ vi + en                                                                                                          | Code có đủ vi+en (R5 rà từ ngữ trước merge; sửa R5: thêm key execution.demoFill + test render 3 case)                                     |
| 12  | Hướng dẫn sử dụng cập nhật "Dùng ngay" + bảng key                                                                                   | **Xong** (`docs/huong-dan-su-dung.md` + `docs/user-guide.md`)                   |
| 13  | Không key/bí mật trong code, log, file build                                                                                        | Test dùng `FAKE-*`; R7 kiểm ở QC                                                |

## 6. Điểm mở còn tồn (làm sau merge, không làm trong lát này)

- **O-V11-3b-1 ĐÃ ĐÓNG (D-46, R6 02/12):** giữ D-41 mở rộng, không thu hẹp, không đổi dòng gate (xem ADR-0046 §2).
- **O-V11-3-2:** từ ngữ R5 là bản nháp — chờ Founder phê duyệt; nếu Founder sửa, cập nhật ở V11-4a.
- **O-V11-3-1 / D-5** vẫn mở (xác minh live /quote ở M7, cần key live của Founder) — không thuộc lát này.
- **K-U vòng 1** do R7 làm trên bản V11-3 (K-U1 / một phần K-U2 / K-U7).
- **Render thật chưa kiểm bằng mắt:** TopBar 3 tab nguồn, Settings 2 mục + link đăng ký, badge DEMO/LIVE trên ChartCell/RightPanel — cần Founder/R7 nhìn trên bản build thật (như V11-3 đã ghi cho Decision Panel).

## 7. Ghi chú cho R5 / R7 QC / R6

- File đổi: 31 file (+1364/−353 so với 3c065fb, gồm ADR-0046 + biên bản này + 2 guide) + prettier. `git diff --stat 3c065fb HEAD` để xem đủ.
- Rủi ro cần soi: `resyncGoldSymbols()` (chỉ vàng/bạc, coin không gián đoạn — test §3.3 bắt buộc đã có), gate D-41 (`sourceFor(s) === "demo"`), `createProvider` suy ra nguồn theo từng mã, `PendingConfirmView.demo` + `note = "DEMO"` lúc đóng lệnh, `EXCLUDED_HOSTS` của CSP test (không mở rộng allowlist thật).
- Không có thay đổi nào về hành vi cũ ngoài: mode mặc định desktop lần đầu thành "ready" (web vẫn demo), cảnh báo demo bị tạm dừng (trước đây vẫn đánh giá — D-41 cố ý), OANDA biến mất khỏi Cài đặt, tab "Quyết định" không đổi.
- Từ ngữ user-visible mới chờ R5 rà trước merge: "Dùng ngay", "DEMO — dữ liệu mẫu ngày 27/11/2026, không phải giá live", "Cảnh báo tạm dừng (dữ liệu demo)", "dự phòng (chưa dùng cho biểu đồ)", "Vàng live — bắt buộc", "Lấy key miễn phí ↗", "Nhập key vàng live".
