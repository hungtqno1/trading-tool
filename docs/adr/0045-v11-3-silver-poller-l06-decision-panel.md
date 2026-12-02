# ADR-0045 — V11-3: nối poller bạc, sửa L-06, lưu ledger xuống SQLite, Decision Panel

- **Ngày:** 2026-12-02
- **Người viết:** R4
- **Trạng thái:** Chấp nhận (chờ R7 QC + R6 quyết merge)
- **Liên quan:** Thiết kế R3 `Thiet-ke-V11-3-Decision-Panel-R3.md` (§1–§5); đo credit M1–M6 `Do-credit-M1-M6_V11-1b_2026-12-02.md`; R5 `R5_V12_Tu_ngu_v1.2_2026-12-02.md`; D-33, D-34, D-43, D-44, D-45
- **Số ADR:** dùng **0045** — thiết kế ghi 0042 nhưng 0042 đã là B38 (`docs/adr/0042-panel-overflow-b38.md`), 0043 = B39, 0044 = B31; mới nhất trên main (69650fa) là 0044. R6 chốt D-45 (02/12 ~11:43): **V11-3 = ADR-0045, V11-3b = ADR-0046**. R6 xác nhận lại nếu muốn đổi số.

## Bối cảnh

Đo credit M1–M6 trên main 69650fa (V11-1b) phát hiện 3 lỗ hổng:

1. **M4 — poller bạc chưa nối:** gate + hằng 180s đúng, nhưng không có caller — 0 lần gọi /quote thực tế. Bạc chỉ có giá khi mở app lần đầu (preload), sau đó giá bạc đứng yên.
2. **M5/L-06 — ledger đếm thiếu khi WS reconnect:** reconnect thực tế subscribe lại (+1 credit) nhưng ledger không ghi (delta 0). Mở đầu không đếm trùng (start() đã ghi) nhưng reconnect phải ghi.
3. **L-07 (trước gọi L-01-mem) — ledger chỉ nằm trong bộ nhớ:** tắt app là mất lịch sử credit ngày, không đối chiếu được M7, không chẩn đoán được vượt hạn.

Ngoài ra V11-3 là lát đầu tiên cần một nơi hiển thị "quyết định" — nhưng Decision Engine chỉ có ở V11-4b. Panel ở lát này chỉ được hiển thị WAIT + dữ liệu thật, tuyệt đối không điểm giả, không MUA/BÁN, không Trade Plan (cổng pháp lý D-10: bản public đầu tiên có BUY/SELL + Trade Plan mới cần ý kiến luật sư).

## Quyết định

### 1. Poller bạc — D-33 (§1 thiết kế)

- `TwelveDataProvider.latestQuote()` qua REST `/quote` (1 credit/call): parse `close` → `tick.last`, `bid`/`ask` nếu hữu hạn, ưu tiên `timestamp`, dự phòng `datetime` theo UTC (như `serverTime`/ADR-0025). Không map `volume` của /quote sang tick volume (volume /quote là tích lũy trong ngày).
- `Hub.ingestTick()` công khai, dùng đúng đường `onTick` — nhưng **tước `volume` trước khi gọi `onTick`** (`{...tick, volume: undefined}`) để "poll chỉ cập nhật giá" đúng ở tầng Hub bất kể caller truyền gì; `volumeKind` bạc giữ `"unknown"`.
- `pollSilver()` trên timer 1s hiện có của engine, đúng thứ tự 8 gate (§1.4): live → XAGUSD đang chạy + provider có `latestQuote` + có key → key không lỗi → chưa hết cooldown 30s → thị trường mở → đến kỳ 180s → credit chưa vượt → không có poll đang chạy. Chỉ ghi ledger khi poll thành công.
- Lỗi 401/403 → dừng hẳn + note "Key Twelve Data lỗi — poll bạc đã dừng, kiểm tra key ở Cài đặt"; 429/lỗi mạng/tick không hợp lệ → cooldown 30s rồi thử lại, không cập nhật `lastSilverPollAt`. Không throw, không spam log.
- `staleThresholdFor` XAGUSD = 540s (3×180s) để không báo stale giả trong lúc chờ poll.
- Nhập key mới ở Cài đặt → `refreshCredentialStatus()` reset cờ key-lỗi + cooldown để poll thử lại.

### 2. Sửa L-06 — D-34 (§2) + lưu ledger xuống SQLite — L-07/D-43 (§3)

- **L-06, Hub-side duy nhất:** `onStatus` ghi `ws-subscribe` khi `reconnecting → connected`; connect đầu (`down → connected`) KHÔNG ghi vì `start()` đã ghi — tránh đếm trùng. Áp cho mọi provider (Binance ghi 0 credit).
- **L-07:** migration v3 (`LATEST` 2→3, bảng `credit_usage_daily`, down chỉ drop bảng này); interface `CreditUsageStore` + `InMemoryCreditUsageStore`; `CreditLedger` nhận opts `{store}`; `SqlJsCandleStore` có `loadCreditUsage`/`saveCreditUsage`/`pruneCreditUsage`/`clearCreditUsage` (DDL lấy từ migrations, không copy DDL); engine nối store vào Hub qua `SwitchableCreditUsageStore` (giữ trong bộ nhớ rồi chuyển sang SQLite khi kho bền mở xong, cộng dồn lấy max theo key); `DesktopStorage` thêm trường `creditUsage`; `openDesktopStorage()` prune giữ 30 ngày (hôm nay + 29 ngày trước).
- Đã bác: đọc lại header `api-credits-used` lúc mở app; localStorage.

### 3. Decision Panel — §4

- **Không thêm tab thứ 7** (bài học B38 — thanh tab 300px đã tràn với 6 tab). Panel là mục trên cùng của tab "Luồng tín hiệu" hiện có; tab đổi tên **"Quyết định"** (i18n `panel.decision`, key cũ `panel.signals` đã xóa).
- Engine xây view-model `buildDecisionPanelView()` — caller đầu tiên của `snapshotFingerprint` (L-03) — lưu vào store (`decisionPanels`), component `DecisionPanel.tsx` chỉ đọc store, không chạm Hub.
- Chỉ hiện WAIT + dữ liệu thật: chất lượng dữ liệu, warm-up H1/H4/D1, volume, credit (+ poll bạc), rủi ro GD8, thông số hợp đồng, cảnh báo điều kiện, ghi chú khung M1. Mọi mục chưa có dữ liệu thật hiện trạng thái trống trung thực ("chưa có", "ở V11-4b"), không mock, không số giả.
- Từ ngữ R5 theo §4.4, dùng nguyên văn ở chỗ dữ liệu đã có (bản nháp, Founder chưa phê duyệt — O-V11-3-2): nhãn "Cảnh báo điều kiện" + dòng giải thích cố định, "Tick volume", "Không khả dụng", "Khung M1 chỉ báo trước tối đa 30 giây", "không có dữ liệu spread". Nhãn exchange giữ **"Khối lượng khớp lệnh"** (V11-2, R3 chốt — không dùng "Volume sàn giao dịch" của R5). Màu popup trong app: quyết định PRE vàng (`gp-notif--decision`), cảnh báo điều kiện xanh (`gp-notif--condition`); OS toast/Telegram phân biệt bằng chữ, không bằng màu.
- Hoãn sang V11-4a/4b (không có trong UI): mọi dòng điểm số (ví dụ 81,2), nhãn "Thiết lập MUA/BÁN đạt chuẩn" + máy PRE/CONFIRM/CANCEL, dòng "Khối lượng: — (chưa có thông số hợp đồng đã xác nhận)" + nút "Nhập thông số", dòng nguồn tài khoản rủi ro, disclaimer (cần luật sư duyệt).

## §3 — Lệch khỏi thiết kế, hiệu đính, và bài học test

1. **Số ADR (xem đầu file):** thiết kế ghi 0042 là sai — 0042 = B38. V11-3 dùng 0045 theo D-45.
2. **L-01-mem = L-07 (D-44):** chuẩn hóa số hiệu L — L-01 chỉ = chunk count (R7 PR19); ledger trong bộ nhớ đổi thành L-07. Dùng L-07 trong code/docs/test.
3. **`buildDecisionPanelView()` trả view không-null thay vì `| null`:** luôn trả view với trạng thái trống trung thực, để vàng-chưa-có-key vẫn hiện panel (thay vì không có panel).
4. **Tick không hợp lệ dùng cooldown 30s:** thiết kế chỉ nói "bỏ tick, thử lại kỳ sau" mà không định backoff; code dùng chung cơ chế cooldown 30s như lỗi mạng để khỏi spam mỗi giây.
5. **`ingestTick` tước `volume` ở tầng Hub:** thiết kế giả định caller không truyền volume; code phòng thủ ở Hub vì volume /quote là tích lũy ngày, truyền vào sẽ làm sai volume bạc.
6. **`SwitchableCreditUsageStore` + trường `DesktopStorage.creditUsage`:** thiết kế nói "engine nối store vào Hub"; code thêm adapter chuyển đổi + trường storage theo mẫu htf/contractSpecs có sẵn.
7. **Đọc test §5.2 về "điểm số":** dòng giải thích WAIT mà §4.4 bắt viết nguyên văn tự nó chứa "điểm số", "MUA/BÁN", "kế hoạch giao dịch" ở dạng phủ định — nên kiểm substring thô cho các từ này mâu thuẫn với chính yêu cầu nguyên văn. Test render cấm các token **trình bày** điểm/thiết lập: `"BUY"`, `"SELL"`, `"Trade Plan"` và dạng số (`"81,2"`, `"/100"`), đồng thời assert dòng WAIT nguyên văn CÓ hiện. Chuỗi i18n tiếng Anh được viết để tránh đúng các token `"BUY"`/`"SELL"`/`"Trade Plan"`.
8. **O-V11-3-1 — tên trường response /quote chưa xác minh live:** không có key nên không đo live được; code theo thiết kế + `QuoteResponse` của client chính thức (close/datetime/timestamp/volume). Không đoán tên trường, không parse mò. Xác minh live ở M7 với key live của Founder.
9. **Bài học test — không nhảy thời gian ngược với fake timer:** test poll nhảy Chủ nhật → Thứ Tư ngược (06/12 → 02/12) làm `CreditQueue.refill()` kẹt (`elapsed <= 0` → không nạp token; bucket 8 token dùng hết sau 8 lần fetch → poll sau chờ token mãi, `silverPollInFlight` kẹt true). Đây là lỗi của test, không phải engine (thời gian thật không nhảy ngược). Test đã sửa: nhảy TIẾN sang Thứ Tư 09/12.
10. **Bài học test — zustand + SSR:** zustand v5 truyền `() => selector(api.getInitialState())` làm server snapshot cho `useSyncExternalStore`, nên `renderToStaticMarkup` chỉ thấy state ban đầu, không thấy `setState()` sau đó. Test render prime trực tiếp object initial state (chỉ trong file test, khôi phục sau mỗi test).
11. **OBV/MFI null ở demo là đúng:** nến demo không mang `volumeKind` → `candleVolumeKind` = `"unknown"` → `isVolumeValueUsable` = false → OBV/MFI trả null ("Không khả dụng", R5 §2.3). Nến live Twelve Data mang kind `"tick"` thì có số. CMF luôn null ở V11-3 (D-24).

## Điểm mở còn tồn

- **O-V11-3-1:** tên trường response /quote — xác minh live ở M7 (cần key live của Founder; R6 đã hỏi).
- **O-V11-3-2:** từ ngữ R5 (V12-R5-01) là bản nháp — chờ Founder phê duyệt; nếu Founder sửa, cập nhật ở V11-4a.
- **D-5** vẫn mở — chỉ đóng khi M7 đối chiếu live khớp.

## File thay đổi (24 file, +2846/−56 so với 69650fa; chưa tính file ADR này)

- Mới: `packages/core/src/v11-3-credit-ledger-store.test.ts`, `v11-3-ingest-tick-l06.test.ts`, `v11-3-sqlite-credit-usage.test.ts`, `packages/providers/src/twelvedata-latest-quote.test.ts`, `apps/desktop/src/engine/decision-panel-view.ts`, `engine-v11-3-poll-silver.test.ts`, `engine-v11-3-panel-demo.test.ts`, `components/DecisionPanel.tsx`, `components/decision-panel.test.ts`.
- Sửa: `packages/core/src/credit-ledger.ts`, `market-data-hub.ts`, `sqlite-candle-store.ts`, `sqlite-migrations.ts`, `sqlite-migrations.test.ts`, `types.ts`; `packages/providers/src/twelvedata.ts`; `apps/desktop/src/App.tsx`, `chrome.css`, `i18n.ts`, `store.ts`; `apps/desktop/src/engine/engine.ts`, `sqlite-store.ts`, `sqlite-store.test.ts`; `apps/desktop/src/components/RightPanel.tsx`.
- Test mới: 56 test (31 core + 3 Switchable + 10 poll + 5 panel-demo + 5 render + 1 prune + 1 migration v3). Test cũ không sửa để cho qua, trừ `sqlite-migrations.test.ts` (hành vi đổi có chủ ý: LATEST 2→3, 10 bảng, down 3→2 chỉ drop bảng credit).
