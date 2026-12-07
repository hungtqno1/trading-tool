# ADR-0052 — S3 MT5 Live: EA local (Rust TCP server + LocalTransport)

- **Ngày:** 2026-12-07
- **Người viết:** R4 (coder PR A)
- **Trạng thái:** Chấp nhận — thiết kế G0 đã đạt (R3, 2026-12-04); PR A (bước 1–2) đã code, PR B (bước 3–4) và PR C (bước 5–6) tiếp sau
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
