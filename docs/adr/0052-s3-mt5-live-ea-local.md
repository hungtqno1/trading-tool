# ADR-0052 — S3 MT5 Live: EA local (Rust TCP server + LocalTransport)

- **Ngày:** 2026-12-07
- **Người viết:** R4 (coder PR A)
- **Trạng thái:** Chấp nhận — thiết kế G0 đã đạt (R3, 2026-12-04); PR A (bước 1–2) đã merge (PR #41, 735b8f0); PR B (bước 3–4) đã code (xem mục "Quyết định của PR B" cuối file), PR C (bước 5–6) tiếp sau
- **Liên quan:** Thiết kế `workspace/goals/goldpulse-desktop/files/Thiet-ke-S3-MT5-Live-R3.md` (582 dòng, nền main 7bf749a); PR A nhánh `s3-mt5-transport`
- **Nền:** `origin/main` **0ecba74** (PR #39 + PR #40 đã merge). Baseline đo lại trên worktree trước khi code: **196 file, 1766/1766 passed**.

## Bối cảnh

GoldPulse v1.x chỉ có Paper (mô phỏng). S3 đưa lệnh thật lên MT5 qua EA chạy local: app Rust làm TCP server `127.0.0.1:17342`, EA `GoldPulseBridge.mq5` là client. Mọi lệnh live đều qua hộp xác nhận từng lệnh, không có flag/config/env nào tắt confirm; paper không đổi một dòng hành vi (MT5-31); live chỉ mở cho tài khoản demo ở S3 (tiền thật chặn cứng — cổng G2 ngoài S3).

Nhịp PR (R6 quyết): PR A bước 1–2 (TS thuần) → PR B bước 3–4 (Rust + EA) → PR C bước 5–6 (service + UI + unlock). Mỗi PR draft → R7 QC (≥80/100 + 0 Critical) + CI xanh → R6 quyết merge.

## Quyết định của PR A (bước 1–2)

### Bước 1 — Seam transport (§4.1–4.3)

- `OrderResult` mở rộng (bắt buộc, không optional): status thêm `PARTIALLY_FILLED | UNKNOWN`, thêm `retcode: number | null` + `retcodeText: string | null`. Paper giữ `retcode: null` (PaperBroker + mọi test literal đã cập nhật).
- `OrderRouterDeps` thêm `liveTransport?: IOrderTransport` (tùy chọn). Không có = hành vi GD8: LIVE → REJECTED. Lot-null check dời lên TRƯỚC nhánh mode (cùng guard cho cả 2 mode).
- `confirmIntent` (execution-service.ts):
  - `ExecutionServiceDeps` thêm `liveTransport?` (tùy chọn, truyền xuống router). Production PR A chưa truyền — chưa nối thật, chỉ test tiêm FakeTransport.
  - **Lock gửi trùng MT5-28:** `sendingIntents: Set<string>` theo clientOrderId. Lấy khóa NGAY sau check state + hết hạn, TRƯỚC `await buildRiskContext` (nhánh manual) — nếu không, 2 lần confirm đồng thời đều vượt check state rồi gửi trùng. Lần 2 trả `{ok:false, reason:"Lệnh đang gửi, không gửi lại"}`. Trả khóa ở mọi đường return sớm sau khi lấy khóa + `finally` quanh `settleSend`.
  - Logic sau SENDING tách thành `settleSend(sending, now)` (router.send + map kết quả). Map theo bảng §4.3:
    - FILLED: `retcode = result.retcode ?? RETCODE_DONE` (live giữ retcode thật, vd 10008 PLACED; paper giữ 10009 như cũ).
    - PARTIALLY_FILLED (chỉ live): SENT → PARTIALLY_FILLED, ghi ticket/fillPrice/retcode (mặc định 10010); **mở vị thế với volume ĐÃ KHỚP** (truyền bản sao intent với `lot = result.volume` cho `tracker.openFromFill`; intent lưu lot yêu cầu ban đầu); notify "khớp 1 phần — phần còn lại không tự gửi thêm"; không tự gửi thêm.
    - UNKNOWN (transport trả về, vd retcode 10011/10012): cùng đường với transport throw — dùng chung helper `markUnknown` (SENT → UNKNOWN + log `ORDER_UNKNOWN` + banner đỏ + KHÔNG gửi lại).
    - REJECTED: `rejectCode = retcodeCode(result.retcode)` (tên mã ngắn, vd `NO_MONEY`) khi retcode non-null, `rejectReason = result.reason` (diễn giải vi + comment broker); paper giữ `rejectCode: null`.
    - Chuỗi notify/log dùng nhãn mode (`Live`/`Paper`) thay vì hard-code "Paper"; với paper, chuỗi giữ nguyên từng ký tự (MT5-31).
  - Journal (§4.3): ở `onTick` khi đóng vị thế, nếu intent gốc đang PARTIALLY_FILLED thì append note " — Khớp 1 phần, phần còn lại không tự gửi thêm" (cùng pattern append như note DEMO; volume journal là volume đã khớp của vị thế).
  - **KHÔNG ĐỔI ở PR A:** mode/unlock (bước 6), `liveUnlocked` snapshot, `createIntent` (vẫn ép PAPER). `buildRiskContext` vẫn hard-code `mode: "PAPER"` — live intent ở PR A chỉ tồn tại trong test, nên cổng live chưa áp dụng; **bước 6 (PR C) phải chuyển context mode theo `intent.mode`** để `LIVE_NOT_UNLOCKED` có hiệu lực trước khi mở khóa.

### Bước 2 — LocalTransport (§2)

Package mới `packages/providers/src/mt5/` (providers thêm dep `@goldpulse/execution: workspace:*` — không vòng tròn: execution chỉ phụ thuộc core + risk):

- `protocol.ts`: `MT5_PROTOCOL_VERSION = 1`, `MT5_DEFAULT_PORT = 17342`, `MT5_DEFAULT_TIMEOUT_MS = 5000`; `Mt5Envelope` + payload types cho 8 message + HELLO/BYE/ERROR; `createMt5RequestId()` (`req-<uuid>`, uuid local — providers không import execution); `createMt5Request()`, `parseMt5Line()` (null khi JSON sai / sai protocol / thiếu field), `isMt5Envelope()`.
- `retcodes.ts`: hằng số retcode + `describeRetcode()` map đủ bảng §2.4 (10009 FILLED, 10010 PARTIALLY_FILLED, 10004 REQUOTE → REJECTED, 10011/10012 → UNKNOWN, 10013–10019 → REJECTED với mã đúng, 10008 PLACED → FILLED kèm note) + diễn giải tiếng Việt mỗi mã; `retcodeCode()` (tên mã ngắn); `orderResultFromOrderResultPayload()` (FILLED → reason null trừ khi có pendingNote; REJECTED reason = diễn giải vi + comment broker; volume: FILLED = payload.volume ?? order.volume, PARTIALLY_FILLED = payload.volume ?? 0, còn lại 0; retcodeText passthrough, fallback `TRADE_RETCODE_<CODE>`).
- `local-transport.ts`: `LocalTransport implements IOrderTransport` — `send` (PLACE_ORDER, deviation 10, magic từ order, comment = clientOrderId) + `getSymbolSpec` (found:false → `Mt5SymbolNotFoundError`) + `getSymbols` + `getPositions(magic?)` + `getAccount` + `closePosition` + `modifyOrder` + `getDeals`; timeout 5s → reject `Mt5TimeoutError` (service map thành UNKNOWN), KHÔNG gửi lại; idempotency cache + in-flight map theo clientOrderId (gửi lại cùng id → 1 kết quả, không gửi broker lần 2); response muộn sau timeout → bỏ qua + gọi `onDiagnostic` (`kind: "mt5-late-response"`, detail `{id, clientOrderId, retcode, delayMs}`, không chứa token; entry timeout được dọn sau 60s); `port.send` reject `EA_NOT_CONNECTED` → reject `Mt5NotConnectedError`; `setAuthToken()` (xoay token khi server restart — Q-01, PR C nối); `pendingCount`, `dispose()`.
- `fake-port.ts`: `FakePort implements Mt5ServerPort` (CHỈ dùng trong test, không export ra index chính): `sentLines`, `autoRespond` (trả lời ở microtask sau để transport kịp đăng ký pending), `setConnected()`, `setFailSend()`, `emitLine()`.
- `index.ts` (barrel): export protocol + retcodes + local-transport (KHÔNG export fake-port — test import trực tiếp ./fake-port.js, theo thiết kế §11 file 8). Desktop import sâu `@goldpulse/providers/src/mt5/index.js`.
- `apps/desktop/src/engine/mt5-port.ts`: `TauriMt5ServerPort` — glue (invoke `mt5_send` + listen `mt5-message`/`mt5-status`, `start()` đăng ký 1 lần, `isConnected()` theo status cuối, `getLastStatus()`); invoke/listen tiêm được qua opts để test Node (dynamic import `@tauri-apps/api/*` theo pattern `sqlite-store.ts`). **Rust server + 4 command chưa có ở PR A (PR B) — port này chưa được dùng thật.**

## Lệch so với thiết kế (nền 7bf749a → 0ecba74) — làm theo CODE HIỆN TẠI

- `confirmIntent` ở execution-service.ts **~986** (thiết kế ghi :853 — số dòng trôi, cấu trúc khớp).
- `ContractSpecStore` + form xác nhận **đã có** (V11-4b đã merge) — S3 tái dùng theo §3.3, không tạo store thứ 2. `getPaperSpec` import từ `@goldpulse/execution` (không phải `@goldpulse/core` như thiết kế gợi ý ở một chỗ).
- **Retcode lạ → UNKNOWN (fail-safe) — LỆCH có ghi chú so với §2.4 hàng "Khác":** thiết kế ghi "REJECTED hoặc UNKNOWN tùy EA báo", nhưng response PLACE_ORDER không mang tín hiệu nào khác ngoài retcode, nên mã không có trong bảng map về UNKNOWN và để đồng bộ (bước 7) quyết định; đã ghi trong comment code + ADR này.
- Timeout (5s) → transport **reject `Mt5TimeoutError`** (không trả UNKNOWN trực tiếp); `confirmIntent` map throw → UNKNOWN theo hành vi GD8 có sẵn. UNKNOWN trả về trực tiếp chỉ xảy ra với retcode 10011/10012 (và mã lạ).
- `SYMBOL_SPEC` có thêm `found: boolean` (phân biệt "symbol không tồn tại" với spec rỗng).

## Ghi chú ADR từ thiết kế §11 (giữ nguyên cho PR B/C)

- **Q-01:** EA đọc lại token trước mỗi lần reconnect + thử lại 1 lần khi AUTH_FAILED. `setAuthToken()` đã có ở PR A; PR C nối khi server restart.
- **Q-02:** thêm cột `user_saved_at` + định nghĩa mới MT5-23 (§8.3) — PR C (symbol map UI).
- **2 message bổ sung** so với thiết kế gốc: GET_SYMBOLS + GET_DEALS (đã có trong protocol + LocalTransport ở PR A).
- **Cắt comment 31 ký tự, giữ đầu** (clientOrderId → comment MT5) — PR B (EA).
- **Dung sai xác nhận 0,5%** — PR C (service, bước 5).
- **Không migration mới** — 3 bảng mới qua `Mt5Store.ensureSchema`; v6 giữ làm dự phòng.
- **O-S3-5:** retcode 10019 NO_MONEY — xác minh lại số mã khi code EA (PR B); PR A chỉ map theo bảng §2.4.
- Tuyên bố rủi ro: wording là việc của R5 (Founder đã duyệt verbatim 2026-12-07 08:29, `disclaimer_version "1.0"`); S3 chỉ làm checkbox + lưu version — PR C bước 6.
- **Nguy cơ đã biết, KHÔNG sửa ở PR A (để bước 7):** vị thế live mở qua confirmIntent nằm trong `PositionTracker` chung, và `onTick` (mô phỏng Paper TP/SL) sẽ đóng chúng bằng cost model Paper. Không chạm được trong production ở PR A (chưa nối liveTransport, `createIntent` ép PAPER); bước 7 phải loại vị thế live khỏi mô phỏng Paper.

## Kiểm chứng (PR A)

- Baseline nền 0ecba74: **196 file, 1766/1766 passed**.
- Sau PR A: full suite **201 file, 1823/1823 passed** (nền 196/1766 → +5 file test mới, +57 test, 0 fail, 0 hồi quy — MT5-31). Chạy lại toàn bộ sau khi sửa lỗi typecheck + Prettier: kết quả giữ nguyên.
- Test mới: protocol (5), retcodes (13), fake-port (6), local-transport (18 — đủ bảng §2.4, idempotency, timeout 5s bằng fake timer, late response + diagnostic, EA_NOT_CONNECTED, 7 message còn lại, setAuthToken), mt5-port (4), execution-service S3 (8 — PARTIALLY_FILLED + journal note, UNKNOWN + ORDER_UNKNOWN, FILLED giữ retcode thật, REJECTED 10019, transport throw, MT5-09 paper không gọi liveTransport, MT5-28 double-confirm 1 send, confirm lần 2 sau FILLED).
- Typecheck root (`tsc --noEmit -p tsconfig.json`) exit 0; typecheck apps/desktop exit 0; ESLint (file đổi) exit 0; Prettier `--check` (file đổi) exit 0 (sau 1 lần `--write` sửa format 8 file); Vite build từ trong apps/desktop exit 0 (built 7.9s; cảnh báo chunk >500kB có sẵn từ trước).
- **Rust KHÔNG biên dịch được trên VM này (không có cargo — ADR-0016); CI Windows là cổng bắt buộc cho PR B.** PR A không có file Rust nào.
- **D-check chưa làm (cần tài khoản MT5 demo Q5 — Founder):** kết nối EA thật, đặt lệnh live demo, đồng bộ vị thế/deals, mở khóa live. Code viết xong, D-check đợi Q5.

## Quyết định của PR B (bước 3–4)

### Bước 3 — Rust TCP server (§1)

- `apps/desktop/src-tauri/src/mt5_server.rs` (mới, ~1090 dòng incl. test) + `main.rs` đăng ký 4 commands + `tauri.conf.json` `bundle.resources`: `["../../../mt5-ea/GoldPulseBridge.mq5"]` (C-01, PR #42: ban đầu ghi thiếu 1 `../` — `../../mt5-ea/...` trỏ nhầm vào `apps/mt5-ea/` không tồn tại, Tauri build lỗi; đã sửa ở commit f7a2ba7, CI build thật pass + .msi 5,43 MB).
- Listener `127.0.0.1:17342` (chỉ loopback — `start()` không nhận host, chỉ nhận port; test assert `local_addr().is_loopback()`); 1 kết nối EA duy nhất (thứ 2 → `ERROR ALREADY_CONNECTED` + đóng, không thay thế kết nối cũ); `std::thread` + `std::net`, không thêm crate (`serde`/`serde_json` đã có).
- Khung: JSON-lines, giới hạn 64 KB/dòng (dòng dài hơn → đóng + `LINE_TOO_LONG`); mỗi dòng EA gửi phải có `protocol: 1` + `auth` == token (sai → `ERROR AUTH_FAILED`/`VERSION_MISMATCH` + đóng, không forward). PING → PONG `{serverTime}` (không forward lên TS); mọi dòng hợp lệ đều cập nhật `lastPingAtMs`; im lặng >15 s → đóng + `mt5-status HEARTBEAT_TIMEOUT` (test dùng `cfg(test)` = 200 ms).
- 4 commands đúng tên PR A đã gọi trong `TauriMt5ServerPort`: `mt5_start_server {token, port} → {port}` (đang chạy → no-op, trả cổng hiện tại), `mt5_stop_server` (gửi BYE nếu kịp + xóa session file), `mt5_send {message}` (chưa có EA → lỗi đúng chuỗi `"EA_NOT_CONNECTED"` mà TS match), `mt5_export_ea → {path}` (copy resource ra `%APPDATA%\GoldPulse\GoldPulseBridge.mq5`). 2 events: `mt5-message {line}`, `mt5-status {connected, eaVersion, accountLogin, lastPingAtMs, reason}` (`accountLogin` string theo `Mt5StatusPayload` của TS).
- Token: frontend sinh (PR C nối), Rust chỉ lưu + so khớp + ghi file; token không bao giờ xuất hiện trong log/event.
- `mt5_export_ea` thử 2 vị trí resource (`GoldPulseBridge.mq5` flat và `mt5-ea/GoldPulseBridge.mq5` nested) và lỗi rõ ràng nếu không tìm thấy — địa chỉ mối lo "resource path sai là lỗi im lặng" (§6.5).
- Test Rust (chạy trên CI Linux, không cần Windows/MT5): bind loopback, session file, start 2 lần no-op, `send` khi chưa có EA, PING/PONG, HELLO forward + status, AUTH_FAILED/VERSION_MISMATCH, dòng >64 KB, ALREADY_CONNECTED, heartbeat timeout. Sink event trừu tượng (`Mt5EventSink`) để test không cần AppHandle.

### Bước 4 — EA (§6)

- `mt5-ea/GoldPulseBridge.mq5` (mới, ~900 dòng, v1.0.0): chỉ thực thi lệnh app gửi; magic 20261130; comment = clientOrderId cắt 31 ký tự giữ đầu; `OrderCheck` trước mọi `OrderSend` (PLACE/MODIFY/CLOSE); deviation mặc định 10 (input 3–50); filling mode theo symbol (IOC > FOK > RETURN); ticket trả về ưu tiên deal (`result.deal`, rồi mới `result.order`).
- Đủ 8 message §2.2 + HELLO/PING/BYE; `GET_SYMBOL_SPEC` trả `found:false` khi symbol không tồn tại; `GET_SYMBOLS` từ Market Watch; `GET_DEALS` chỉ deal BUY/SELL, giới hạn 200 deal/response (giữ response dưới 64 KB) + cờ `truncated` (delta 2026-12-07 — xem "Lệch #4" dưới); thời gian trả về đơn vị ms (`POSITION_TIME`/`DEAL_TIME` × 1000), `GET_DEALS` nhận `from`/`to` ms.
- MQL5 không có JSON parser sẵn — EA dùng helper tối thiểu (`JsonGetString`/`JsonGetDouble`/`JsonGetLong`, escape khi ghep JSON).
- **Q-01:** đọc lại session file trước MỖI lần reconnect; `AUTH_FAILED` → đọc lại 1 lần + thử lại ngay 1 lần, rồi về backoff 1 s/2 s/5 s/tối đa 30 s; không bao giờ gửi token rỗng/cũ; file không đọc được thì chờ trong backoff; HELLO gửi lại sau mỗi reconnect; không `Sleep()` dài trong `OnTimer` (poll socket 100 ms + timer 1 s).
- **O-S3-5 ĐÃ ĐÓNG (2026-12-07):** 10019 = `TRADE_RETCODE_NO_MONEY` (MQL5 Reference, "Return Codes of the Trade Server") — đã xác minh ở PR B, R3 xác nhận đóng; ghi trong header EA + comment `retcodes.ts`.
- Log EA chỉ ghi `clientOrderId` + retcode + ticket (không token, không giá chi tiết thừa).

### Lệch so với thiết kế — PR B (ghi chú, có lý do)

**Quyết định R3 về cả 4 lệch (2026-12-07, R3 đọc trực tiếp ADR + body PR #42 + code EA trên nhánh `s3-mt5-rust-ea`): cả 4 đều CHẤP NHẬN — #1, #2, #3 chấp nhận không điều kiện; #4 chấp nhận CÓ ĐIỀU KIỆN (cờ `truncated`, đã thực hiện trong delta PR B, xem dưới). Thiết kế đã cập nhật theo (nay 585 dòng).**

- **Đường dẫn session file (§1.3/§6.2): CHẤP NHẬN.** Thiết kế ghi `%APPDATA%\GoldPulse\mt5-session.json`. MQL5 `FileOpen` chỉ đọc được `MQL5\Files` hoặc Common Files (`FILE_COMMON`) — "Work with files from other directories is prohibited" (MQL5 Reference, "File Functions", đã kiểm chứng 2026-12-07). Đường dẫn thiết kế KHÔNG đọc được từ EA thuần MQL5 nếu không dùng DLL (bị cấm §6.1). Rust ghi file vào `%APPDATA%\MetaQuotes\Terminal\Common\Files\GoldPulse-mt5-session.json`, EA đọc bằng `FILE_COMMON`; cùng biên bảo mật `%APPDATA%` của user. EA kiểm tra `port` trong file khớp cổng đã cấu hình trước khi nối (bảo vệ multi-terminal). File export `.mq5` vẫn ở `%APPDATA%\GoldPulse\` theo thiết kế (người dùng copy tay — không liên quan EA đọc). R3 đã bác 2 phương án khác: `MQL5\Files` (đường dẫn chứa hash terminal, mong manh) và ghi cả 2 nơi (2 nguồn sự thật, rủi ro token cũ).
- **Dạng dòng PING/HELLO (§1.4/§6.2): CHẤP NHẬN.** Thiết kế viết PING dạng rút gọn `{"type":"PING","auth":"…"}` (không có `protocol`), nhưng Rust kiểm `protocol == 1` trên MỌI dòng — EA gửi PING/HELLO/BYE dưới dạng envelope đầy đủ `{protocol:1, id, type, auth, payload}` (thống nhất khung; TS `parseMt5Line` cũng chấp nhận). Đây còn là sửa một mâu thuẫn nội bộ trong thiết kế gốc: §1.4 bắt mọi dòng đều có `protocol == 1` + `auth`, nhưng §2.2 lại viết HELLO dạng trần và PING thiếu protocol — HELLO trần sẽ bị Rust từ chối `VERSION_MISMATCH` và EA không bao giờ nối được. Envelope đầy đủ còn giúp mọi dòng kể cả HELLO đều được xác thực. Dòng điều khiển Rust → EA giữ đúng dạng thiết kế: PONG `{protocol:1,type:"PONG",serverTime}`, ERROR `{protocol:1,type:"ERROR",code,message}`.
- **Ticket trong ORDER_RESULT (§2.2): CHẤP NHẬN.** Thiết kế không nói rõ ticket nào — EA trả `result.deal` khi có (vị thế thật trên broker), rồi mới `result.order`. Position ticket = deal ticket mở vị thế nên deal ticket giúp service match fill → vị thế trực tiếp; khi không có deal (lệnh bị từ chối) thì trả order ticket để giữ audit trail. Lưu ý: với PARTIALLY_FILLED nhiều deal, ticket trả về là deal cuối — vị thế vẫn được đồng bộ theo magic+comment (§7.2) làm căn cứ cuối.
- **Giới hạn GET_DEALS: CHẤP NHẬN CAP 200, CÓ ĐIỀU KIỆN — EA phải trả cờ `truncated`.** Tối đa 200 deal/response (thiết kế không giới hạn) để response không vượt 64 KB/dòng — cap là cần thiết. Điều kiện: EA phải báo khi cắt bớt, vì `HistoryDealGetTicket` duyệt theo thời gian tăng dần nên EA trả 200 deal CŨ nhất; cắt im lặng sẽ mất đúng các deal MỚI nhất mà sync bước 7 cần đối soát (MT5-27). **Delta PR B (2026-12-07) thực hiện điều kiện này:** `HandleGetDeals` quét tiếp sau khi đủ 200 deal BUY/SELL (không append thêm) và trả `truncated: true` nếu còn deal chưa trả, `false` nếu không; nhánh `HistorySelect` fail trả `{"deals":[],"truncated":false}`. TS: `DealsPayload` thêm `truncated: boolean`; `LocalTransport.getDeals` trả `{deals, truncated}` (bước 7 phân trang khi `truncated=true`: chia đôi cửa sổ from/to, gọi lại tới khi `false` — thiết kế §2.2 hàng 8 + §7.1). Test: 2 trường hợp `truncated=false/true` qua FakePort (`local-transport.test.ts`).
- **Đường dẫn resource:** `tauri.conf.json` khai đúng `../../../mt5-ea/GoldPulseBridge.mq5` theo §6.5 (sửa C-01 ở PR #42 — bản PR B đầu ghi `../../mt5-ea/...` thiếu 1 `../`); code thử cả dạng flat và nested trong thư mục resource (hành vi bundler khác nhau theo phiên bản) thay vì đoán 1 dạng. Đây là defensive implementation, không phải lệch thiết kế (R3 ghi nhận).

## Kiểm chứng (PR B)

- Baseline nền 735b8f0 (sau merge PR #41): **201 file, 1823/1823 passed**.
- Sau PR B: full suite **201 file, 1823/1823 passed** (giữ nguyên nền 735b8f0 — PR B không thêm test TS; thay đổi TS duy nhất là comment O-S3-5 trong `retcodes.ts`; test Rust chạy trên CI).
- Delta cờ `truncated` (2026-12-07): full suite **201 file, 1824/1824 passed** (+1 test mới `getDeals: truncated=true` qua FakePort; test cũ cập nhật shape `{deals, truncated}` + assert `truncated=false`).
- Typecheck root + apps/desktop, ESLint (file đổi), Prettier, Vite build: (xem handover R4).
- **Rust KHÔNG biên dịch được trên VM này (không có cargo — ADR-0016); CI Windows/Linux là cổng bắt buộc cho PR B** (biên dịch + chạy test Rust). Test Rust viết để chạy được trên CI Linux (không cần Windows/MT5).
- **EA CHƯA biên dịch F7** (không có MetaEditor/Windows trên VM này); CI không có MQL5 — kiểm tay ở bước D (gắn EA lên chart demo → HELLO → app hiện EA connected + Q-01 restart app).
- **D-check chưa làm (cần tài khoản MT5 demo Q5 — Founder):** kết nối EA thật, đặt lệnh live demo, đồng bộ vị thế/deals, mở khóa live. Code viết xong, D-check đợi Q5.

## Quyết định của PR C (bước 5–6 + tồn đọng)

### Bước 5 — Symbol map + spec (§3)

- `apps/desktop/src/engine/mt5-symbol-map.ts` (mới) + `mt5-symbol-map.test.ts`: `Mt5SymbolMap` (deps: store, specStore, transport, nowMs) — `resolve`/`getMapRow`/`listMaps`/`getSpec`/`fetchAndSet`/`listBrokerSymbols`/`refreshStaleSpecs`/`checkStopsLevel` + helper thuần `roundPriceToTick`/`roundVolumeDown`. Map theo account (login HELLO khác → map cũ không dùng); spec hết hạn 7 ngày (`DEFAULT_CONTRACT_SPEC_MAX_AGE_MS`) → `getSpec` trả null (fail-closed), refresh nền qua `GET_SYMBOL_SPEC` khi EA nối. `fetchAndSet` chỉ lưu khi CẢ map row lẫn ContractSpec đều hợp lệ (`source: "broker"`, `verifiedByUser: false`); `found:false` → `Mt5SymbolNotFoundError`, không lưu gì. `point` (SYMBOL_POINT) lưu thêm so với §8.2 để kiểm stopsLevel (khoảng cách tối thiểu = stopsLevel × point). `MT5_MAPPABLE_SYMBOLS = ["XAUUSD","XAGUSD","BTCUSDT","ETHUSDT"]`.
- Làm tròn: giá theo `digits` (tránh float dust), volume làm tròn XUỐNG theo `volumeStep`, kẹp [min, max], dưới min → null (service từ chối thay vì gửi volume sai).

### Bước 6 — Live unlock + mode + EA UI (§5)

- `apps/desktop/src/engine/mt5-store.ts` (mới) + `mt5-store.test.ts`: `Mt5Store` (`SqlJsMt5Store` + `InMemoryMt5Store`), `ensureMt5Schema()` — 4 bảng `CREATE TABLE IF NOT EXISTS`, KHÔNG migration mới (§8): `mt5_accounts` (id = login@server), `mt5_symbol_map` (PK goldpulse_symbol+account_id), `live_unlocks` (account_id PK), `mt5_settings` (key/value — mode + live_account, MT5-12).
- `apps/desktop/src/engine/mt5-live.ts` (mới) + `mt5-live.test.ts`: `Mt5LiveService` — HELLO (upsert account; tên server thật lấy từ `GET_ACCOUNT` vì HELLO không mang server; fallback "MT5" khi GET_ACCOUNT lỗi), `getLiveOrderContext()` cho ExecutionService, wizard 5 bước (`getUnlockState`/`acceptDisclaimer`/`setLiveToggle`), mode switch (`setMode`: Paper→Live cần checkbox "Tôi hiểu đây là tiền thật" + unlocked + EA nối + kill switch tắt + MT5-23; Live→Paper ngay + event MODE_SWITCH), checklist §5.3 (6 mục), diagnostic `mt5-ea-disconnect` khi EA ngắt sau khi đã nối (không ghi khi chưa từng nối), `startServer` (sinh token 32 byte hex qua `crypto.getRandomValues` → `setAuthToken` → `mt5_start_server`), `stopServer`, `exportEa`. `DiagnosticEventKind` thêm `"mt5-ea-disconnect"` (chỉ union + comment, không migration).
- `apps/desktop/src/engine/mt5LiveStore.ts` (mới): zustand store (`bindMt5LiveService`/`useMt5LiveStore`, mẫu như executionStore).
- UI: `Mt5Settings.tsx` (mới) — mount sau `RiskSettingsSection` trong SettingsModal; checklist §5.3, map symbol (dropdown GET_SYMBOLS), wizard mở khóa (tuyên bố rủi ro NGUYÊN VĂN R5, version "1.0", keys `mt5.unlockDisclaimerTitle/Body/Ack`), mode switch có màn hình xác nhận riêng; KHÔNG nút "Đồng bộ vị thế" (bước 7). `TopBar` badge động PAPER (xám/xanh) / LIVE đỏ + login account. `ConfirmOrderDialog` theo mode (Live: tiêu đề "Xác nhận lệnh Live", chữ đỏ "LIVE — LỆNH THẬT", bỏ ghi chú "mô phỏng"). Footer SettingsModal cập nhật: Live chỉ demo đã mở khóa, tiền thật chặn cứng.
- Engine wiring (`engine.ts`): `initMt5Live()` sau `initExecutionService()`; ExecutionService nhận thêm deps `getTradingMode`/`getLiveContext` (đọc từ Mt5LiveService, mặc định PAPER/null khi chưa có); `sqlite-store.ts` thêm `mt5` vào `DesktopStorage` (cả memory + SqlJs).

### Q-02 (§8.3) — cột `user_saved_at`

- `RiskPolicy` += `userSavedAt?: number | null`; `risk_policies` thêm cột `user_saved_at INTEGER NULL` qua `ensureExecutionSchema` ALTER (kiểm PRAGMA trước, tiền lệ GD8 `pending_json`). `saveRiskPolicy` (cả SqlJs + InMemory) đọc giá trị DB hiện tại trước khi ghi và giữ lại (`policy.userSavedAt ?? <DB> ?? null`); CHỈ `ExecutionService.savePolicy()` (đường Save ở Risk Settings, sau `validateRiskPolicy` pass) set timestamp mới; `seedPoliciesIfEmpty`/`applyPendingIncreases` không bao giờ set. `policyFromRow`: NULL → `undefined` (seeded policy vẫn `toEqual` DEFAULT). MT5-23: `getRiskPolicy("LIVE").userSavedAt != null` mới được vào Live (kiểm ở `Mt5LiveService.setMode`); user cũ NULL sau ALTER → bị chặn tới khi Save 1 lần (fail-closed); admin cũng phải qua, không bypass.

### Service integration (§4) — nối mode vào

- `ExecutionService`: `buildRiskContext` theo `intent.mode` (LIVE: LIVE RiskPolicy + `canUse("execution.live")` + `liveUnlocked` từ context + broker spec + live equity + live daily-loss tracker; `openPositions`/`pendingIntentsForSymbol` đếm THEO MODE). `onAlertConfirm`/`onDecisionPlanOrder` tạo intent theo `deps.getTradingMode()` (LIVE → `mode: "LIVE"`, `isPaper: false`). `gateAndPresent` giải live data trước (fail → `LIVE_UNAVAILABLE`), kiểm stopsLevel sau RiskGate "allowed" (fail → `STOPS_LEVEL`), `setPendingConfirm` theo mode (accountLabel "Live — MT5 <login>", leverage thật từ GET_ACCOUNT, margin không ghi "mô phỏng"). `confirmIntent` giải lại live data (EA có thể rớt từ lúc mở dialog) + MT5-17 (lệch giá >0,5% → EXPIRED) + stopsLevel kiểm lại trên SL/TP hiệu lực + volume làm tròn xuống theo broker step. Snapshot thêm `mode` + `liveAccount` (TopBar + store).
- **REQUOTE retry (e):** retry dùng clientOrderId MỚI (intent mới: id mới, entryPrice = ask BUY / bid SELL từ OrderResult `bid`/`ask`, lot/risk tính lại qua RiskGate, SL/TP giữ nguyên) — vì cache idempotency của LocalTransport trả lại REJECTED đã cache cho cùng id. Tối đa 1 lần (intent retry bị REQUOTE nữa thì không retry). `OrderResult` += `bid?`/`ask?` (Paper/FakeTransport bỏ trống); `OrderRouter.send(intent, brokerSymbol?)` — live dùng broker symbol, paper bỏ qua param.
- **L-02:** `confirmIntent` bọc `add()` + body trong try/finally (`confirmIntentLocked` riêng) — mọi throw trước try cũ (vd. `getLiveOrderData`/`buildRiskContext` throw) đều trả lock. Test: `getSpec` throw → confirm lần 2 vẫn throw lỗi gốc, không báo "Lệnh đang gửi".
- **Live daily-loss tracker:** tracker riêng (lazy, seed từ journal live hôm nay + floating live) — không trộn với tracker Paper; `ensureDay` rollover cả 2; `onTick` BỎ QUA vị thế live (`if (!pos.isPaper) continue`) — TP/SL live do broker đóng, đồng bộ bước 7 đối soát; không mô phỏng đóng bằng cost model Paper. Floating chia theo mode (paper chỉ cộng paper, live chỉ cộng live).
- **Test PR A cập nhật theo (không nới lỏng):** 8 test `confirmIntent` live cũ giờ phải có live context fixture (confirmIntent live yêu cầu context từ PR C); test PARTIALLY_FILLED: `onTick` ở giá TP KHÔNG đóng vị thế live nữa (giữ mở, không journal) — đúng hành vi mới, note "Khớp 1 phần" sẽ ghi ở bước 7 khi sync đóng.

### E7 — write lock Rust

- `mt5_server.rs`: thêm `write_lock: Mutex<()>` trên `Mt5Server`; `send()` + `send_to_ea()` + `stop()` (BYE) đều lấy write lock TRƯỚC state lock (thứ tự duy nhất write → state, không deadlock với `mark_disconnected` chỉ lấy state lock). Hành vi còn lại giữ nguyên (lỗi `"EA_NOT_CONNECTED"` khi chưa có EA). Test Rust mới `concurrent_sends_arrive_intact` (8 thread × 25 send → 200 dòng JSON hợp lệ, đủ id, không xen byte).

### D5 — 2 dòng ADR stale (từ re-QC PR #42)

- Dòng ~77 + ~102 sửa `../../mt5-ea/GoldPulseBridge.mq5` → `../../../mt5-ea/GoldPulseBridge.mq5` (C-01, PR #42 commit f7a2ba7). Ghi chú: thiết kế `Thiet-ke-S3-MT5-Live-R3.md` §6.5 vẫn còn đường dẫn cũ — file của R3, R6/R3 quyết sửa (không tự sửa trong PR C).

### Delta is_demo (R3 quyết 07/12 — làm trên PR C, trước merge)

- **Vấn đề (R4 tìm ra ở PR C):** `is_demo` không có nguồn dữ liệu — EA `GET_ACCOUNT` không trả trade mode, HELLO không mang cờ demo, `registerAccount` hard-code `isDemo: true` → chốt chặn demo-only (§5 bước 5) không bao giờ kích được ở production. Chốt chặn fail-open này không được merge lên main — làm delta trên PR C (nhỏ, có ranh giới).
- **Quyết R3 (ghi trong thiết kế §2.2/§5.1/§8, 586 dòng):** nguồn is_demo duy nhất là terminal MT5 — EA trả số nguyên thô `tradeMode` = `AccountInfoInteger(ACCOUNT_TRADE_MODE)` (0 DEMO / 1 CONTEST / 2 REAL) ở CẢ HELLO (lúc nối, `registerAccount` dùng ngay) VÀ GET_ACCOUNT (poll 10s live / 60s paper, nguồn thật liên tục, thắng khi xung đột). TS map `isDemo = (tradeMode === 0 || tradeMode === 1)` ở 1 hàm dùng chung (`packages/providers/src/mt5/trade-mode.ts`: `tradeModeToIsDemo` + `parseMt5TradeMode` + `mt5AccountTypeKey`) — EA chỉ trả số thô, giữ nguyên tắc "EA là ống ngây". Contest = demo (được mở khóa — chặn này nhằm chặn tiền thật gặp rủi ro; contest giao dịch tiền ảo).
- **Fail-closed ở mọi tầng:** `mt5_accounts.is_demo` bỏ `NOT NULL DEFAULT 1` → `INTEGER NULL` (NULL = chưa biết = chặn mở khóa; chỉ `is_demo = 1` mới mở khóa); thêm cột `trade_mode INTEGER NULL` (số thô, UI hiện đúng loại Demo/Contest/Tiền thật/Chưa xác định); HELLO/GET_ACCOUNT thiếu `tradeMode` → parser coi NULL, không bao giờ mặc định demo; `getUnlockState` sửa dòng fail-open `account?.isDemo !== false` → `=== true`; `setLiveToggle` chặn thêm trường hợp NULL (báo "Chưa xác định được loại tài khoản — đang chờ EA báo"). Cùng 1 accountId mà `tradeMode` đổi giữa các lần poll → thu hồi mở khóa + diagnostic `mt5-trade-mode-changed` + journal note `MT5_TRADE_MODE_CHANGED` (qua `logRiskEvent`, actor "system"); nếu đang LIVE thì về Paper (giống đường tắt toggle — MT5-11). Phát hiện theo accountId (login@server) — cùng mô hình định danh như unlock.
- **File đổi (delta):** EA `SendHello` + `HandleGetAccount` (+ ghi chú header); `protocol.ts` (`HelloPayload`/`BrokerAccountPayload` += `tradeMode?`); `trade-mode.ts` (mới) + export qua `mt5/index.ts`; `local-transport.ts` (`getAccount` chuẩn hóa tradeMode, chỉ trả số thô, không map); `mt5-store.ts` (schema mới + ALTER `trade_mode` có kiểm PRAGMA cho DB cũ; `isDemo: boolean | null`, `tradeMode: number | null`); `mt5-live.ts` (`registerAccount` dùng HELLO + GET_ACCOUNT thắng xung đột, `refreshAccount` áp tradeMode, `applyAccountTradeMode` tập trung phát hiện đổi mode, `getUnlockState`/`setLiveToggle` fail-closed, `getLiveAccount`/`Mt5UnlockState` += `tradeMode`); `Mt5Settings.tsx` (hiện loại tài khoản ở header + bước 5); `types.ts` + `sqlite-migrations.ts` (kind `mt5-trade-mode-changed`, union 8 kind, không migration); `i18n.ts` (4 key `mt5.accountTypeDemo/Contest/Real/Unknown` vi+en). KHÔNG đụng `tradeMode` (chuỗi) của `SYMBOL_SPEC` — đó là trading mode của symbol, khác tradeMode tài khoản. KHÔNG sửa code Rust production (G8 chỉ sửa test Rust — xem dưới).
- **Lưu ý DB cũ:** đổi constraint `is_demo` (bỏ NOT NULL DEFAULT 1) chỉ áp dụng cho DB tạo mới (CREATE TABLE) — SQLite không ALTER được constraint cột cũ; PR C chưa merge nên chưa có DB production nào mang schema cũ (DB dev cũ có thể xóa/tái tạo). Cột `trade_mode` thêm được cho DB cũ qua ALTER (test: tạo bảng schema cũ → `ensureSchema` → cột xuất hiện).
- **Test mới:** `trade-mode.test.ts` (map 3 mode + thiếu/lạ → null + key UI); `local-transport.test.ts` (ACCOUNT có/không tradeMode, tradeMode lạ → null); `protocol.test.ts` (HELLO/ACCOUNT giữ tradeMode qua parseMt5Line); `mt5-store.test.ts` (null round-trip SqlJs + InMemory, tradeMode 2 → false, ALTER trên DB schema cũ); `mt5-live.test.ts` (contest cho mở khóa, REAL chặn, thiếu tradeMode → NULL chặn, GET_ACCOUNT thắng HELLO, HELLO thắng khi ACCOUNT thiếu, đổi tradeMode cùng login → thu hồi + diagnostic + journal + về Paper, đổi khi chưa mở khóa vẫn ghi diagnostic).
- **G8 (R7 QC, Medium — chặn cổng merge vì CI đỏ, R6 quyết làm trong delta):** race trong TEST `concurrent_sends_arrive_intact` (`mt5_server.rs`) — test không có điểm đồng bộ chờ server accept, sender thread gửi trước khi `on_accept` set `writer` → 8 thread panic `EA_NOT_CONNECTED` (CI run #47758441692: cargo 14/1). Sửa CHỈ TEST: sau connect + HELLO, gửi PING và đọc PONG trước khi spawn 8 sender — PONG chỉ trả về sau khi `on_accept` đã set writer, nên mọi `send()` sau điểm này đều thấy writer. KHÔNG đổi logic lock production (lock đúng — không đổi). Kiểm chứng: test concurrent + 14 test Rust còn lại chỉ chạy được trên CI Windows (VM này không có cargo).
- **O-a (R7 QC, Medium — R6 quyết làm nếu gọn 1 dòng):** `execution-service.ts` nhánh retry REQUOTE — `void gateAndPresent(...)` không `.catch` → thêm `.catch(() => undefined)` đúng 1 dòng để tránh unhandled rejection nếu gate throw bên trong (intent retry khi đó kẹt ở PENDING_RISK, không mở dialog — không crash app). Test hồi quy `execution-service.test.ts`: getSpec throw ở lần gọi thứ 3 (gate của intent retry) → không unhandled rejection, không mở dialog; kiểm chứng bằng mutation (bỏ `.catch` → vitest exit 1 với unhandled-rejection error). O-b (hard-code "USD") và O-d (`unlockedBy` hard-code "user") là follow-up theo quyết R6 — KHÔNG làm trong delta này.

## Kiểm chứng (PR C)

- Baseline nền 23a0556 (sau merge PR #43): **201 file, 1834 test**; sau rebase lên main 52e3b94 (merge PR #44): **201 file, 1842 test**.
- Sau PR C (R4 xác minh độc lập trên cây đã rebase, commit 59e51998d84111b4ce73ac787f344090edfaa93b): full suite **204 file, 1891/1891 test PASS** (1842 nền + 49 test mới); typecheck root + desktop exit 0; ESLint (file đổi) exit 0; Prettier exit 0; Vite build exit 0; secret scan trên dòng thêm sạch.
- Sau delta is_demo + G8 + O-a (R4 xác minh độc lập trên cây delta, commit d9e30a0f37ac62808a4cd450cbe0ebe356e3b446): full suite **205 file, 1912/1912 test PASS** (1891 nền PR C + 20 test is_demo mới + 1 test hồi quy O-a); typecheck root + desktop exit 0; ESLint (file đổi) exit 0; Prettier exit 0; Vite build exit 0; secret scan trên dòng thêm sạch. Test Rust G8 chỉ chạy được trên CI Windows (không có cargo trên VM).
- **Rust KHÔNG biên dịch được trên VM này (không có cargo — ADR-0016); CI Windows là cổng bắt buộc cho PR C** (biên dịch + chạy test Rust, gồm test E7 mới).
- **EA CHƯA biên dịch F7** (không có MetaEditor/Windows trên VM này); CI không có MQL5 — kiểm tay ở bước D.
- **D-check chưa làm (cần tài khoản MT5 demo Q5 — Founder):** kết nối EA thật, đặt lệnh live demo, đồng bộ vị thế/deals, mở khóa live. Code viết xong, D-check đợi Q5.
- **Lưu ý rebase:** main đã tiến (PR #44 merge 52e3b94, 2026-12-07 ~12:13) sau khi nhánh PR C cắt từ 23a0556 — chỉ `i18n.ts` trùng (PR #44 thêm `decision.retryHtf`/`retryingHtf`); rebase trước khi đẩy.
