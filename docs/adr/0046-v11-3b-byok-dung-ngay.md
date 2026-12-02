# ADR-0046 — V11-3b (P1 BYOK + "Dùng ngay"): mode ready, nguồn theo từng mã, tạm dừng cảnh báo demo, nhãn DEMO cho Paper, bỏ OANDA

- **Ngày:** 2026-12-02
- **Người viết:** R4
- **Trạng thái:** Chấp nhận (chờ R5 rà từ ngữ + R7 QC + R6 quyết merge)
- **Liên quan:** Spec P1 `Spec-P1-BYOK-Dung-ngay_2026-12-02.md`; rà soát R3 `Ra-soat-Spec-P1-BYOK-R3.md`; R5 `R5_V12_Tu_ngu_v1.2_2026-12-02.md`; D-37, D-38, D-39, D-40, D-41, D-42, D-45
- **Số ADR:** dùng **0046** theo D-45 (R6 chốt 02/12 ~11:43: V11-3 = ADR-0045, V11-3b = ADR-0046).

## Bối cảnh

Founder chọn P1 (BYOK + "Dùng ngay") thay vì nhúng key dùng chung hay proxy (phân tích 3 blocker: quota dùng chung chỉ phục vụ tối đa 1 người; key nhúng trích xuất được + rủi ro ToS/thu hồi; Telegram là của riêng Founder). Vấn đề P1 giải quyết: người dùng mới mở app lần đầu chưa có key thì vàng không có giá thật, mà bắt nhập key ngay thì rào cản cao; coin thì live được ngay qua Binance không cần key.

V11-3b là lát P1, nằm sau V11-3, trước V11-4a, thuộc bản phát hành sau v0.2.0 (D-39). Không đụng v0.2.0, không sửa poller/L-06 (V11-3) hay M-01 (V11-4b).

## Quyết định

### 1. Mode mới "ready" ("Dùng ngay") — D-40 (§2 spec, R3 §3)

- `SourceMode` thành `"demo" | "live" | "ready"` (i18n key `source.ready`, nhãn "Dùng ngay" / "Ready").
- Nguồn quyết theo **từng mã bằng LUẬT SUY RA trong `engine.createProvider`**, KHÔNG thêm state theo từng mã: mode ready → XAUUSD/XAGUSD live nếu có key Twelve Data, demo nếu chưa có key; coin live Binance ngay (không cần key). Mode demo/live giữ hành vi hiện tại (live chặn vàng khi chưa key như cũ, không rơi về demo lặng lẽ).
- `SourceStateView` thêm trường `source: "demo" | "live"` để UI hiển thị nhãn theo từng mã (TopBar badge, ChartCell, RightPanel, StatusBar, LeftToolbar replay).
- **Mặc định "ready" CHỈ cho desktop lần chạy đầu** (R3 §3.4): `readPersistedSourceMode() ?? (isTauri() ? "ready" : "demo")`. Bản web demo giữ mặc định demo (ô nhập key bị vô hiệu hóa trên web).
- Mode được **lưu bền** qua localStorage (`goldpulse.sourcemode`, đọc/ghi có validate) — lần mở sau giữ nguyên lựa chọn (spec §2.7). Trước lát này store không lưu mode, engine ép mặc định mỗi lần mở.
- **Chuyển đổi khi key đổi (§2.7 spec + R3 §3.3 — điểm rủi ro nhất):** nhập/xóa key Twelve Data → chỉ đồng bộ lại XAUUSD/XAGUSD (dừng + start lại 2 mã đó) qua method chọn lọc mới `resyncGoldSymbols()` — KHÔNG tái dùng `syncNow` nguyên khối (syncNow dừng hết rồi start lại). Coin không gián đoạn (giữ provider/nến/`lastTickAt`). Mode demo: key đổi không đổi nguồn mã nào nên bỏ qua resync (tránh phát lại fixture vô ích). `syncNow` vẫn là đường duy nhất đổi mode toàn cục.
- Bạc (XAGUSD): chưa key thì demo — không có đường live nào khác (poller REST 180s đã nối ở V11-3, chỉ chạy khi có key live). `pollSilver` gate theo `sourceFor("XAGUSD") === "live"`.
- Nến đã đóng chỉ persist khi nguồn live theo từng mã (`persistClosedCandles` skip mã demo) — vàng demo trong mode ready không ghi fixture vào store thật.

### 2. Tạm dừng cảnh báo trên mã demo — D-41 (mở rộng D-36, §2.5)

- **Một luật duy nhất theo nguồn từng mã, không theo mode:** gate `paused` trong `syncAlertEngines` = `killSwitchOn || sourceFor(s) === "demo" || hub.alertsPaused(s, nowMs(s))`. Áp cho **CẢ mã demo trong mode ready VÀ chế độ Demo toàn cục**. Rule trên mã demo ở trạng thái IDLE, không PRE/CONFIRM, không gửi kênh nào (kể cả Telegram).
- `nowMs(symbol?)` / `demoFinished(symbol?)` / `replayDemo(symbol?)` theo từng mã: mã demo dùng giờ giả lập của replay, mã live dùng đồng hồ thật. `isReliable` cũng dùng `nowMs(s)`.
- StatusBar ghi "Cảnh báo tạm dừng (dữ liệu demo)" ở cả hai trường hợp (note demo = `DEMO_NOTE + " · " + alertPausedText()`, song ngữ vi/en theo ngôn ngữ hiện tại).
- **D-46 (R6 chốt 02/12, O-V11-3b-1 ĐÓNG): GIỮ D-41 MỞ RỘNG, không thu hẹp, không đổi dòng gate.** Lý do: D-41 đã chốt từ rà soát R3 (R6 chấp nhận, không thu hẹp) — lập luận an toàn là về dữ liệu demo, không phải mode. Ở mode ready, vàng/bạc chưa key là dữ liệu demo (fixture 27/11/2026); nếu chỉ tạm dừng cảnh báo ở Demo toàn cục thì cảnh báo vẫn đánh giá trên giá demo và có thể gửi Telegram từ giá giả — đúng mối nguy D-41 chặn.

### 3. Lệnh Paper trên mã demo chỉ thêm nhãn "DEMO" — D-37 (§2.6)

- Nhãn DEMO ở 3 chỗ: hộp xác nhận lệnh (`PendingConfirmView.demo`, hiển thị "• DEMO — dữ liệu mẫu" cạnh "PAPER — GIẢ LẬP"), nhật ký (`journalTrade.note = "DEMO"`, đóng dấu lúc ĐÓNG lệnh — theo nguồn lúc đóng, không phải lúc mở), CSV xuất nhật ký (cột `note` thêm CUỐI, index 18; các cột cũ giữ nguyên index). Không hạn chế thêm (Paper là mô phỏng; nhãn đủ để phân biệt). Badge "DEMO" cạnh mã trong JournalTab khi `trade.note === "DEMO"`.
- `ExecutionService` nhận thêm dep tùy chọn `isDemoSymbol?: (symbol) => boolean`; engine truyền `sourceFor(s) === "demo"`.

### 4. Bỏ field OANDA + check OANDA khỏi Cài đặt — D-38 (§3.2)

- Xóa cả 2 field (`oanda`, `oanda-account`) + check kết nối OANDA + hint liên quan khỏi Settings. `OandaProvider` KHÔNG xóa khỏi repo (adapter không dùng, giữ như hiện tại). Các ID credential `oanda`/`oanda-account` vẫn tồn tại ở tầng store + allowlist HTTP Tauri (người dùng cũ đã lưu key vẫn lưu được, không gì đọc nữa) — không xóa vì ngoài phạm vi "khỏi Cài đặt".
- Settings còn 8 field / 7 nhóm (trước: 10 field / 8 nhóm); `MISSING_KEY_GROUPS` còn 3 dòng (trước: 4).

### 5. Màn key duy nhất — D-42 + §3.3/§3.5

- **D-42: KHÔNG nối AllTick fallback.** V11-3b chỉ ghi nhãn AllTick là "dự phòng (chưa dùng cho biểu đồ)" trong UI (hint field). AllTick giữ field + nút "Kiểm tra kết nối" như hiện tại. Fallback thật cần thiết kế riêng.
- Cài đặt tổ chức lại 2 mục: **"Vàng live — bắt buộc (1 key)"** (chỉ Twelve Data; hint: "Gói miễn phí Basic: 800 credit/ngày, không cần thẻ") / **"Tùy chọn"** (các key còn lại, ghi rõ vai trò thật: AllTick dự phòng chưa dùng cho biểu đồ — hiện chỉ dùng ở "Kiểm tra kết nối"; MarketAux/FRED "App hiện chưa gọi nguồn này"; goldApi "chỉ dùng ở 'Kiểm tra kết nối' (gói Free: 100 request/giờ)").
- Link đăng ký chính thức theo từng NHÓM (Twelve Data https://twelvedata.com/register, AllTick https://alltick.co, MarketAux https://marketaux.com, FRED https://fred.stlouisfed.org, goldApi.dev https://goldapi.dev/docs/quickstart, CoinGecko https://www.coingecko.com, Telegram https://t.me/BotFather), nút "Lấy key miễn phí ↗" mở tab mới.
- `FirstRunModal` + StatusBar có nút **"Nhập key vàng live"** mở Cài đặt đúng nhóm Twelve Data (`settingsFocusProvider` + scrollIntoView tới `gp-settings-group-twelvedata`). FirstRunModal thêm lựa chọn "Dùng ngay" ĐẦU TIÊN (mặc định = sourceMode, ready trên desktop) với mô tả "Coin live ngay, vàng dùng dữ liệu mẫu tới khi nhập key".

### 6. Nhãn demo có ngày fixture — R3 §3.1, §2.2

- Nhãn ô demo vàng/bạc là dạng đầy đủ: "DEMO — dữ liệu mẫu ngày 27/11/2026, không phải giá live" (en: "DEMO — sample data from 27/11/2026, not live prices"). **Ngày lấy từ timestamp nến đầu tiên trong CSV, KHÔNG hard-code** (`formatDemoDateLabel(loadDemoCandles(), language)`). Ô demo coin chỉ ghi "DEMO" (không có fixture ngày). Test assert nhãn chứa đúng ngày đó — fixture đổi ngày mà nhãn không đổi theo thì test fail.
- Replay chỉ bật khi ô đang chọn ở nguồn demo (`LeftToolbar` đọc `sourceStates[symbol]?.source`); ô live hiện thông báo "Phát lại chỉ có ở ô dữ liệu demo".

## §3 — Lệch khỏi spec / rà soát R3, và bài học test

1. **Lưu mode bền qua localStorage (spec §2.7):** spec yêu cầu mode giữ qua lần mở sau; kiến trúc cũ ép mặc định mỗi lần mở (store không lưu mode). Code thêm `readPersistedSourceMode()` / `persistSourceMode()` (key `goldpulse.sourcemode`, validate giá trị, null khi không có localStorage/node).
2. **Link đăng ký theo NHÓM, không theo field (spec §3.5 nói theo field):** Telegram có 2 field nên link theo nhóm tránh trùng lặp; các nhóm 1 field thì nhóm = field, không khác biệt thực tế.
3. **Nút StatusBar dùng "Nhập key vàng live" (spec §3.1 ghi "Nhập key để xem giá live"):** theo đúng từ ngữ trong brief nhiệm vụ (áp cho cả FirstRunModal + StatusBar).
4. **Badge LIVE ở ChartCell chỉ hiện khi đã có nến:** vàng live nhưng chưa có nến (đang tải / bị chặn) không hiện badge LIVE — tránh nhãn sai; ghi chú thiếu key + "Chưa có dữ liệu" đã giải thích.
5. **Note engine cũ hard-code tiếng Việt giữ nguyên:** `DEMO_NOTE` và các note có sẵn vẫn chỉ tiếng Việt; chỉ note MỚI của V11-3b ("Cảnh báo tạm dừng (dữ liệu demo)") là song ngữ vi/en. Dịch toàn bộ note cũ là việc riêng, không làm trong lát này.
6. **Nhãn DEMO của journal đóng dấu lúc đóng lệnh (D-37):** nguồn được đọc lúc `onTick` đóng vị thế, không phải lúc mở lệnh — lệnh mở lúc demo nhưng đóng lúc đã live (hoặc ngược lại) sẽ mang nhãn theo nguồn lúc đóng. Đây là hành vi đã chọn, ghi rõ để R7/R6 biết.
7. **Spec §2.4 ghi "poller bạc chưa nối" là stale:** V11-3 đã merge poller (D-33, PR #20). V11-3b chỉ đổi gate của poller sang `sourceFor`.
8. **Bài học test — "mồi" CredentialStore trước `createEngine()`:** `LazyCredentialStore` xác minh backend ở lần dùng đầu tiên (dynamic import `@tauri-apps/api/core` + invoke). Nếu để engine gọi `get()` đầu tiên thì `startSymbol` kẹt ở đó, sync đầu không chạy trong `advanceTimersByTimeAsync(100)`, và sync tồn đọng chạy muộn gây double-start ở test đổi key. Test engine mới phải `await getCredentialStore().delete("twelvedata")` trước `createEngine()` (như poll-silver test đã làm với `set()`). Đây là bẫy của harness, không phải lỗi engine.
9. **Bài học test — không nhảy thời gian ngược với fake timer** (đã ghi ở ADR-0045 §3.9, nhắc lại): test mới không nhảy ngược.
10. **Từ ngữ R5 (V12-R5-01) là bản nháp, Founder chưa phê duyệt:** các nhãn mới ("Dùng ngay", "DEMO — dữ liệu mẫu ngày 27/11/2026", "Cảnh báo tạm dừng (dữ liệu demo)", "dự phòng (chưa dùng cho biểu đồ)") dùng theo memo R5 qua rà soát R3 §4. Nếu Founder sửa, cập nhật ở V11-4a. Không thêm MUA/BÁN ở đâu (cổng pháp lý D-10).
11. **Link đăng ký làm fail test CSP — phải thêm vào EXCLUDED_HOSTS:** test `csp.test.ts` quét mọi URL literal trong code (kể cả `.ts` không phải provider) và đòi host phải có trong `connect-src`. Link đăng ký (twelvedata.com, alltick.co, marketaux.com, fred.stlouisfed.org, www.coingecko.com, t.me) là điều hướng top-level mở ở trình duyệt ngoài, KHÔNG phải fetch/WebSocket của webview nên `connect-src` không áp dụng — thêm 6 host vào `EXCLUDED_HOSTS` (theo đúng mẫu `github.com` đã có), KHÔNG mở rộng CSP allowlist (test 1 vẫn assert đúng danh sách origin cũ).

## Điểm mở còn tồn

- **O-V11-3b-1 ĐÃ ĐÓNG (D-46, R6 02/12):** giữ D-41 mở rộng, không thu hẹp, không đổi dòng gate (xem §2 trên).
- **O-V11-3-2:** từ ngữ R5 là bản nháp — chờ Founder phê duyệt.
- **O-V11-3-1 / D-5** vẫn mở (xác minh live /quote ở M7, cần key live của Founder) — không thuộc lát này.
- **M4 đo lại sau V11-3** đã xong (20 lần/giờ, khớp kỳ vọng — xem `Do-lai-M4_V11-3_2026-12-02.md`); **K-U vòng 1** do R7 làm trên bản V11-3.

## File thay đổi (27 file code, +1067/−287 so với 3c065fb; chưa tính file ADR này + biên bản + 2 guide đã sửa trong cùng commit docs)

- Mới: `apps/desktop/src/engine/engine-v11-3b-ready.test.ts`, `apps/desktop/src/components/confirm-order-dialog.test.ts` (sửa R5: nhãn DEMO song ngữ).
- Sửa: `apps/desktop/src/store.ts`, `apps/desktop/src/i18n.ts`, `apps/desktop/src/chrome.css`; `apps/desktop/src/engine/engine.ts`, `demo-data.ts`, `execution-service.ts`, `executionStore.ts`; `apps/desktop/src/settings/settingsLogic.ts`, `connectionCheck.ts`; `apps/desktop/src/components/SettingsModal.tsx`, `FirstRunModal.tsx`, `TopBar.tsx`, `StatusBar.tsx`, `LeftToolbar.tsx`, `ChartCell.tsx`, `RightPanel.tsx`, `ConfirmOrderDialog.tsx`, `JournalTab.tsx`; `apps/desktop/src/security/csp.test.ts` (EXCLUDED_HOSTS, xem §3.11).
- Test sửa theo hành vi đổi có chủ ý: `apps/desktop/src/engine/alert-runtime.test.ts` (D-41), `execution-service.test.ts` (D-37), `engine.test.ts` (+1 assert web mặc định demo), `apps/desktop/src/components/execution-ui.test.ts` (cột note CSV), `apps/desktop/src/settings/settingsLogic.test.ts` + `connectionCheck.test.ts` (D-38).
- Test mới: 12 test (6 ready/resync/D-41/mode + 2 D-37 + 1 CSV note + 3 nhãn DEMO song ngữ ConfirmOrderDialog — sửa R5). Tổng test: 1287 → **1299** (xem biên bản bàn giao).
