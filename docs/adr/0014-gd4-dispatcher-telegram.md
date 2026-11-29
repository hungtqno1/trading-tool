# ADR-0014 — GĐ4: Notification Dispatcher + kênh Telegram

Ngày: 2026-11-29 · Trạng thái: Chấp nhận · Phạm vi: Giai đoạn 4, nhóm C
(Dispatcher + Telegram) · Tài liệu thiết kế: §5 Notification Dispatcher,
FR-15, TC-08, TC-09 · File: `packages/alerts/src/dispatcher.ts`,
`packages/alerts/src/telegram.ts` · Test:
`packages/alerts/src/dispatcher.test.ts` (8 test),
`packages/alerts/src/telegram.test.ts` (7 test)

> **Không phải khuyến nghị đầu tư.** Mọi thông báo cảnh báo do
> dispatcher soạn đều kết thúc bằng dòng này (doc §8).

## Bối cảnh

FR-15 yêu cầu cảnh báo đi qua 4 kênh — popup, âm thanh, Windows toast,
Telegram bot — có cooldown chống spam. TC-08: 2 tín hiệu cùng quy tắc
trong thời gian cooldown → chỉ gửi 1. TC-09: Telegram lỗi mạng tạm thời
→ gửi lại thành công khi có mạng, nhật ký ghi đúng kênh đã gửi.
Dispatcher nhận `AlertEvent` + `AlertRule` từ Rule & Alert Engine và là
nơi duy nhất quyết định "gửi qua kênh nào, gửi lại hay không, ghi log
ra sao" — các kênh popup/sound/toast do UI/Tauri cung cấp qua callback,
Telegram gọi trực tiếp Bot API từ Node.

## Quyết định

### 1. Cooldown theo rule + stage, mặc định 60.000 ms

Khóa cooldown là `ruleId:stage`. Cùng rule + cùng stage trong
`cooldownMs` (mặc định 60.000 ms, truyền qua `DispatcherOptions`) thì
chỉ gửi lần đầu; lần sau bỏ qua và trả `[]`, không ghi log. PRE và
CONFIRM không chặn nhau vì stage khác nhau thì khóa khác nhau — một tín
hiệu Sớm không nuốt mất Xác nhận sau đó.

Mốc cooldown được ghi ngay khi bắt đầu gửi lần đầu, kể cả khi một kênh
lỗi: TelegramChannel đã tự retry bên trong, và việc gửi lại toàn bộ
dispatcher khi tín hiệu lặp liên tục sẽ phá đúng mục đích chống spam
của TC-08. Hệ quả chấp nhận: nếu lần đầu mọi kênh đều lỗi thật thì tín
hiệu đó mất cho tới khi hết cooldown; kênh Telegram vẫn còn cơ chế
retry riêng của nó.

### 2. Retry Telegram: chỉ lỗi tạm thời, tối đa 3 lần, backoff hàm mũ

`TelegramChannel.send()` POST
`https://api.telegram.org/bot<token>/sendMessage` với
`{ chat_id, text }`:

- Lỗi mạng (fetch throw) hoặc HTTP 5xx → retry với backoff
  `baseDelayMs * 2^(n-1)` (mặc định 200 ms), tối đa `maxRetries` lần
  (mặc định 3 → tối đa 4 lần gọi API). Hết lượt vẫn lỗi → trả
  `{ ok: false, retryable: true }`.
- HTTP 4xx (vd. 401 token sai) → KHÔNG retry, trả
  `{ ok: false, retryable: false }` — retry cũng không bao giờ thành
  công, chỉ tốn quota.
- HTTP 200 nhưng body Telegram `{ ok: false }` → xét `error_code`:
  ≥ 500 thì retryable, còn lại không.

### 3. Kênh tắt khi chưa cấu hình — không bao giờ làm giả đã gửi

`TelegramCredentialStore.getCredentials()` trả `null` (hoặc token /
chatId rỗng) thì `send()` trả `{ ok: false, retryable: false }` và
KHÔNG gọi mạng; dispatcher bỏ qua kênh đó và không tính vào
`delivered`. Token + chatId không hard-code, không ghi vào file hay
log — chỉ đi trong bộ nhớ từ store tới `api.telegram.org` (NFR-08).

### 4. Chỉ tính kênh gửi THÀNH CÔNG thật là delivered

`dispatch()` trả về đúng các kênh đã gửi thành công, theo thứ tự
`rule.channels`. Kênh không có sender bị bỏ qua; lỗi ở một kênh không
chặn kênh khác (try/catch từng kênh, gom lỗi); Telegram chỉ tính khi
`send()` trả `ok: true`. Sau đó dispatcher gọi
`log.markDelivered(event.id, delivered)` nếu có log, và cập nhật
`event.deliveredChannels`. Lỗi ghi log không làm hỏng luồng cảnh báo.

### 5. Nội dung thông báo tiếng Việt, disclaimer bắt buộc

`formatText()` gồm mã (`rule.symbol`), khung (`rule.timeframe`), hướng
MUA/BÁN, giá (dạng số gốc, vd. `3669.13`), giai đoạn (Sớm / Xác nhận /
Đã hủy), tên quy tắc (`rule.name` + `rule.id`), thời gian theo giờ
Việt Nam (Asia/Ho_Chi_Minh). Nếu `event.payload?.projected === true`
thì thêm nhãn "Dự phóng — độ tin cậy thấp" (doc §8). MỌI text kết thúc
bằng dòng "Không phải khuyến nghị đầu tư." — test assert
`trimEnd().endsWith(...)`.

## Độ lệch so với thiết kế / ghi chú tích hợp

1. **Tên quy tắc:** lúc bắt đầu viết, `AlertRule` chưa có trường tên
   nên bản nháp dùng `rule.id`; trong lúc làm, nhóm A bổ sung
   `name: string` và `enabled: boolean` vào `types.ts` — bản cuối dùng
   `rule.name (rule.id)`. Test của nhóm C đã cập nhật theo.
2. **Cooldown theo ms, không theo số nến:** thiết kế (§8) diễn tả
   cooldown bằng "1 nến" (`cooldownBars`), nhưng dispatcher là tầng
   gửi tin, không biết độ dài nến hiện tại; nên cooldown nhận
   `cooldownMs` (mặc định 60.000 ms ≈ 1 nến M1). Engine (nhóm B) chịu
   trách nhiệm đổi `cooldownBars` × độ dài nến ra ms khi tạo
   dispatcher — cần xác nhận ở tích hợp GĐ4.
3. **Chưa có hàng đợi gửi lại bền (persistent retry queue):** thiết kế
   §5 nhắc "hàng đợi gửi lại" — TelegramChannel chỉ retry trong bộ
   nhớ trong một lần `send()`; nếu app tắt giữa chừng, tin nhắn lỗi
   sẽ mất. Hàng đợi bền (SQLite) là việc GĐ6, không làm trong GĐ4.
4. **Popup / sound / toast là callback do bên ngoài tiêm vào:**
   dispatcher không tự gọi Tauri hay `tauri-plugin-notification` —
   `ChannelSenders` nhận `{ popup, sound, toast }` từ tầng UI/desktop
   (GĐ5 nối dây thật). Trong Node/test chúng là hàm ghi nhận.
5. **`AlertLog` (nhóm B) chưa có mặt lúc bàn giao nhóm C:**
   `dispatcher.ts` chỉ `import type { AlertLog } from "./log.js"` nên
   vitest chạy được (import kiểu bị xóa khi biên dịch), nhưng `tsc
--noEmit` báo 1 lỗi duy nhất `TS2307: Cannot find module
'./log.js'` cho tới khi nhóm B tạo `log.ts` với
   `markDelivered(eventId, channels)`. Không tự tạo file này vì đó là
   phần của nhóm B.
6. **Đồng hồ test:** `DispatcherOptions.now` (mặc định `Date.now`)
   chỉ phục vụ test xác định cho TC-08; code chạy thật không truyền.

## Kiểm chứng

- `vitest run packages/alerts/src/` — 35/35 pass (nhóm C: 15 test;
  state-machine: 6; rules nhóm A: 14).
- TC-08: test cooldown — dispatch PRE lần 2 trong 60 s trả `[]` và
  chỉ gọi sender 1 lần; CONFIRM cùng rule vẫn gửi được; sau 60.001 ms
  gửi lại được.
- TC-09: test Telegram — lỗi mạng 2 lần rồi thành công (3 lần gọi
  fetch, `ok: true`); HTTP 500 rồi thành công; 500 kéo dài →
  `retryable: true` sau đúng 1 + `maxRetries` lần gọi; 401 → không
  retry; chưa cấu hình → không gọi mạng.
- `tsc --noEmit -p tsconfig.json` — còn 2 lỗi toàn repo, đều không
  phải do nhóm C sửa được: (a) `TS2307 ./log.js` (xem mục 5 trên);
  (b) `packages/backtest/src/runner.test.ts` thiếu `name`/`enabled`
  sau khi nhóm A đổi `AlertRule` (file của nhóm khác).

## Việc chưa xong / cần người dùng

1. **Để bật Telegram, người dùng phải nhập bot token + chatId ở màn
   Cài đặt (GĐ5):** tạo bot qua @BotFather lấy token, nhắn cho bot rồi
   lấy chatId (vd. qua `getUpdates`), nhập vào Cài đặt — app lưu vào
   Windows Credential Manager, không lưu dạng rõ (NFR-08). Chưa nhập
   thì kênh Telegram ở trạng thái tắt, các kênh còn lại vẫn chạy.
2. **Cần nhóm B tạo `log.ts`** để `tsc` sạch (xem mục 5 trên) và để
   TC-09 "nhật ký ghi đúng kênh đã gửi" được kiểm chứng đầu-cuối.
3. **Cần tích hợp GĐ4:** engine đổi `cooldownBars` ra `cooldownMs`
   (mục 2), UI tiêm sender popup/sound/toast thật (mục 4).
