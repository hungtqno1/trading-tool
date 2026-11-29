# ADR-0020 — GĐ5 nhóm D: màn Cài đặt + CredentialStore + First-run + số cảnh báo trên tray

Ngày: 2026-11-30 · Trạng thái: Chấp nhận · Phạm vi: Giai đoạn 5, nhóm D
(Cài đặt + First-run + tray) · Tài liệu thiết kế: §5 (Bí mật: keyring),
FR-20 (Cài đặt, P0), FR-21 (tray), NFR-08, TC-13, §11 (GĐ5) ·
File chính: `packages/providers/src/credentials.ts`,
`apps/desktop/src/credentials/tauriCredentialStore.ts`,
`apps/desktop/src/settings/settingsLogic.ts`,
`apps/desktop/src/settings/connectionCheck.ts`,
`apps/desktop/src/components/SettingsModal.tsx`,
`apps/desktop/src/components/FirstRunModal.tsx`,
`apps/desktop/src/tray.ts`, `apps/desktop/src-tauri/src/main.rs`

> **Không phải khuyến nghị đầu tư.** Mọi thông báo trong màn Cài đặt
> và First-run đều mang dòng này; v1.0 chỉ phân tích + cảnh báo, không
> đặt lệnh thật.

## Bối cảnh

GĐ3–GĐ4 để lại 3 việc cho GĐ5: (1) chưa có chỗ nhập key — Twelve Data
bị chặn cứng ở engine ("vàng live luôn báo thiếu key"), Telegram dùng
credential store tạm trả `null` nên kênh luôn tắt; (2) màn chào mừng
GĐ3 liệt kê key thiếu bằng danh sách cứng; (3) số cảnh báo trên menu
tray là số lúc mở app, chưa cập nhật khi đang chạy (ADR-0015 mục 5).
Thiết kế §5 chỉ định bí mật lưu bằng `keyring (Windows Credential
Manager)` và NFR-08 yêu cầu không ghi key vào log, chỉ kết nối
HTTPS/WSS; TC-13 quét mã nguồn/log/DB tìm API key dạng rõ.

## Quyết định

### 1. CredentialStore: interface chung + 2 backend, không plaintext

`packages/providers/src/credentials.ts` định nghĩa 10 id
(`twelvedata`, `alltick`, `oanda`, `oanda-account`, `marketaux`,
`fred`, `goldapi`, `coingecko`, `telegram-bot-token`,
`telegram-chat-id`), interface `CredentialStore`
(`get/set/delete/has`, async để backend Tauri và backend bộ nhớ dùng
chung), `InMemoryCredentialStore` (chỉ giữ trong bộ nhớ phiên, `clear()`
khi cần), `maskSecret()` (chỉ lộ 4 ký tự cuối), `normalizeCredentialValue()`
(cắt khoảng trắng, từ chối rỗng/quá 2048 ký tự) và 2 adapter:
`createApiKeyStore()` (provider id lạ → `null`, không throw) và
`createTelegramCredentialStore()` (thiếu token hoặc chatId → `null`).
Kiểu Telegram được định nghĩa lại tại đây theo đúng cấu trúc của
`packages/alerts/src/telegram.ts` để `packages/providers` không import
ngược `@goldpulse/alerts`; `TelegramChannel` nhận trực tiếp adapter
này nhờ tương thích cấu trúc.

### 2. Backend bền thật: Windows Credential Manager qua crate `keyring` 3.x

Đánh giá phương án Tauri 2 (xem thêm mục "Phương án đã cân nhắc"):
`keyring` 3.x (`Entry::new(service, id)`, `set_password` /
`get_password` / `delete_credential`, feature `windows-native` theo
tài liệu docs.rs/crate/keyring/3.6.1) là phương án thiết kế đã chỉ
định, nhẹ nhất và đúng NFR-08 — trên Windows nó dùng Windows
Credential Manager (DPAPI), service `"GoldPulse Desktop"`. Rust thêm
5 lệnh `credential_backend/get/set/delete/has` + allowlist 10 id (id lạ
bị từ chối) + validate rỗng/quá dài; mọi lỗi trả chuỗi chung chung,
không kèm giá trị key. `credential_has` để màn hình liệt kê key thiếu
mà không cần kéo giá trị về bộ nhớ frontend.

**Giới hạn kiểm chứng:** VM này không có cargo nên code Rust CHƯA
được biên dịch tại đây (tiền lệ ADR-0015/0016: plugin notification
cũng hạ cánh chưa biên dịch, CI Windows kiểm chứng). Frontend vì vậy
có fallback có chủ đích (mục 3) và UI báo rõ đang lưu ở đâu — không
bao giờ giả vờ đã lưu bền khi chưa xác minh được.

### 3. Phân tầng fallback — luôn báo rõ nơi lưu, không làm giả

`LazyCredentialStore` (singleton engine + UI dùng chung, constructor
đồng bộ, backend xác minh lười biếng ở lần dùng đầu):

- Trong Tauri + lệnh `credential_*` trả lời → `credential-manager`.
- Trong Tauri nhưng lệnh thiếu (bản build cũ) → bộ nhớ phiên.
- Bản web artifact demo (không có `__TAURI_INTERNALS__`) → chế độ
  demo: SettingsModal VÔ HIỆU HÓA toàn bộ ô nhập, không cho nhập/lưu
  key thật.
- Nút Lưu báo rõ đã lưu ở đâu (`savedWhereNote`); banner màn Cài đặt
  hiện đúng 1 trong 3 trạng thái trên. Không có đường nào ghi key ra
  file/localStorage/log (test assert `JSON.stringify(store)` không chứa
  key; TC-13: xem mục Kiểm chứng).

### 4. Màn Cài đặt (FR-20, phần API key)

`SettingsModal.tsx` (mở từ TopBar "Cài đặt" và từ FirstRunModal):
8 nhóm — Twelve Data, AllTick, OANDA (token + accountID), MarketAux,
FRED, goldApi.dev, CoinGecko Demo, Telegram (bot token + chatId).
Secret hiển thị masked (chỉ 4 ký tự cuối, state chỉ giữ bản masked);
định danh (OANDA accountID, Telegram chatId) hiển thị đủ để đối
chiếu. Validate từng field (token bot phải dạng `<số>:<chuỗi>`,
chatId là dãy số, accountID chỉ chữ/số/`-`). Lưu/xóa xong refresh
trạng thái; lưu/xóa key Twelve Data gọi
`engine.refreshCredentialStatus()` để mở/đóng nguồn vàng live.
Nhãn vi + key en tương ứng trong `i18n.ts`; chuỗi lý do cổng/kiểm
tra kết nối hiện chỉ có tiếng Việt (ghi chú ở "Việc chưa xong").

### 5. Kiểm tra kết nối: chỉ gọi mạng khi đã nhập key

`testProviderConnection()` (mock fetch trong test): cổng
`canCheckConnection()` chặn khi thiếu key của nhóm và KHÔNG gọi
`fetch` lần nào; đủ key mới gọi endpoint nhẹ nhất của từng nhà cung
cấp qua provider có sẵn (Twelve Data `history` 1 nến XAUUSD M1 —
tốn 1 credit/lần bấm; AllTick/OANDA/goldApi `serverTime()`;
CoinGecko `/ping`; Telegram `getMe`). MarketAux/FRED không import
được client gốc ở desktop (client import barrel providers →
`node:fs`, ADR-0010) nên check gọi thẳng endpoint nhẹ, mirror đúng
tham số của client gốc (`news/all?symbols=GOLD…`, `series/observations?
series_id=DGS10…`). Lỗi chỉ báo theo mã HTTP (401/403 = key sai,
429 = giới hạn tần suất, 5xx/mạng = thử lại sau) — không kèm URL hay
key. Timeout 10 giây/lần kiểm tra. Lưu ý: nút kiểm tra của CoinGecko
yêu cầu nhập key trước dù provider chạy được keyless — theo đúng quy
tắc "chỉ gọi mạng khi đã nhập key" của nhiệm vụ.

### 6. Vàng live mở khi có key Twelve Data

Engine (`engine.ts`, sửa tối thiểu): Telegram dùng
`createTelegramCredentialStore(getCredentialStore())` thay cho store
tạm trả `null`; `createProvider()` live cho vàng tạo
`TwelveDataProvider` với `createApiKeyStore()`; `startSymbol()` live
cho vàng kiểm tra key trước (chưa có → đỏ + note thiếu key như cũ);
`noteFor()` hết báo thiếu key khi đã có key; `refreshCredentialStatus()`
mới (thêm vào `EngineHandle`) cho SettingsModal gọi sau khi lưu/xóa
key, và `syncNow()` tính cả trạng thái key vào khóa đồng bộ để mở/
đóng nguồn khi key đổi. `hub.start()` gọi `provider.connect()` (kiểm
tra key) + `serverTime()` (đồng bộ đồng hồ NFR-07, tốn 1 credit/lần
start). Kiểm chứng bằng test mock store + mock fetch (không dùng key
thật): có key giả → `connect()`/`history()`/`serverTime()` chạy
được; không có key → mọi thao tác throw lỗi "chưa cấu hình".

### 7. First-run nối với CredentialStore

`FirstRunModal.tsx` bỏ danh sách cứng GĐ3, đọc trạng thái thật qua
`store.has()` cho 8 id key dữ liệu live (4 dòng như cũ, tính thiếu
khi bất kỳ field nào của dòng chưa có) và refresh lại khi đóng màn
Cài đặt; đủ key thì hiện "Đã cấu hình đủ key live."; thêm nút "Mở
Cài đặt". Không nhập key ở màn chào mừng (giữ nguyên quy tắc GĐ3).
Chọn nguồn Demo/Live + áp preset mẫu giữ nguyên.

### 8. Số cảnh báo trên menu tray theo thời gian thực

Rust: tray đặt id `"main-tray"` (`TrayIconBuilder::with_id`); lệnh
mới `set_tray_alert_count(count)` rebuild menu với số mới qua
`tray_by_id` + `set_menu` (mẫu dynamic menu của Tauri 2; handler
`on_menu_event` gắn trên TrayIcon nên vẫn nhận sự kiện theo id).
Frontend: `apps/desktop/src/tray.ts` (`createTraySync`, dedupe theo
số đã gửi thành công, lỗi thì bỏ qua lặng và thử lại lần sau, web
artifact là no-op) + `App.tsx` theo dõi `countRunningAlerts()` và
gọi sync mỗi khi số đổi. Cần thêm `@tauri-apps/api` 2.13.0 vào
`apps/desktop/package.json` (đã có sẵn ở dạng transitive dep
2.13.0 trong lockfile; **cần chạy `pnpm install` để tái sinh
lockfile trước CI `--frozen-lockfile`** — tiền lệ ADR-0015).

## Phương án đã cân nhắc

- **tauri-plugin-stronghold:** két mã hóa tốt nhưng cần mật khẩu/
  salt do app quản lý + thêm plugin Rust/JS + migration; quá nặng
  cho GĐ5 khi thiết kế đã chỉ định keyring và Windows đã có
  Credential Manager sẵn. Không chọn.
- **Lưu mã hóa vào file/SQLite (DPAPI tự viết):** tự quản lý khóa,
  file, migration; kém hơn dùng Credential Manager sẵn có của OS.
  Không chọn.
- **Chỉ lưu trong phiên (như phương án dự phòng của nhiệm vụ):**
  chỉ dùng làm fallback khi lệnh Rust chưa có (mục 3), không phải
  phương án chính — vì thiết kế §5 đã chỉ định keyring và Rust viết
  được theo tiền lệ plugin notification.
- **Tự cập nhật text MenuItem thay vì rebuild menu:** `MenuItem`
  có `set_text` ở API JS, nhưng phía Rust việc giữ handle `MenuItem`
  qua state phức tạp hơn; rebuild menu là mẫu dynamic menu được
  tài liệu Tauri ghi rõ, dùng đúng API đã có (`MenuBuilder`/
  `MenuItemBuilder`). Chọn rebuild.

## Độ lệch so với thiết kế / ghi chú tích hợp

1. FR-20 còn gồm múi giờ, ngôn ngữ (đã có), giao diện tối/sáng —
   GĐ5 nhóm D chỉ làm phần API key + nối First-run/tray; theme và
   các mục cài đặt khác thuộc nhóm khác/phạm vi khác.
2. FR-21 auto-update thuộc GĐ6 (§11) — không làm ở đây (như GĐ4).
3. OANDA `accountId` chỉ là định danh, không phải secret: vẫn lưu
   trong Credential Manager (cùng chỗ, khỏi thêm 1 backend) nhưng
   hiển thị đủ; tương tự Telegram chatId.
4. `credential_backend` + probe `has("twelvedata")` chạy 1 lần duy
   nhất lúc khởi tạo store (promise cache) — không gọi keyring mỗi
   lần đọc trạng thái.
5. Chuỗi lý do cổng kiểm tra/kết quả kiểm tra kết nối hiện chỉ có
   tiếng Việt (logic thuần chưa qua i18n) — xem "Việc chưa xong".

## Kiểm chứng

- `vitest run` file nhóm D (6 file): 47/47 pass — credentials
  (10), tauriCredentialStore (8), settingsLogic (14),
  connectionCheck (8), tray (4), gold-live-key (3).
- `vitest run` toàn repo: xem biên bản GĐ5 (nhóm D không sửa file
  nhóm khác; số liệu tổng do điều phối viên chốt).
- `tsc --noEmit -p tsconfig.json` (root) + `tsc --noEmit -p
apps/desktop/tsconfig.json`: sạch với file nhóm D (lỗi còn lại
  thuộc file nhóm khác thì ghi rõ ở biên bản, không chạm).
- `vite build` từ `apps/desktop/`: xanh (web artifact demo: ô nhập
  Cài đặt bị vô hiệu hóa).
- TC-13 (quét key dạng rõ): `grep` mã nguồn/log/file DB không thấy
  key thật; test chỉ dùng giá trị `FAKE-*`; `JSON.stringify(store)`
  không chứa key. Rust chưa biên dịch trên VM này (không có cargo)
  — CI Windows là nơi kiểm chứng `keyring` + `set_tray_alert_count`.
- Hạn chế kiểm chứng: kết nối thật với Twelve Data/Telegram chưa
  thử (cần key thật của người dùng + mạng); kiểm tra kết nối thật
  chỉ chạy được sau khi người dùng nhập key ở màn Cài đặt.

## Việc chưa xong / cần người dùng

1. **Chạy `pnpm install`** để tái sinh lockfile sau khi thêm
   `@tauri-apps/api` 2.13.0 (xem mục 8), rồi CI Windows biên dịch
   Rust (keyring + tray command) và kiểm chứng: nhập key Twelve
   Data thật → đèn vàng live chuyển xanh + nến M1 về; nhập bot
   token + chatId thật → bấm "Kiểm tra kết nối" Telegram OK.
2. **Nhập key thật ở màn Cài đặt** (Twelve Data cho vàng live;
   bot token/chatId cho Telegram). Key không gửi qua chat, không
   hard-code.
3. i18n cho chuỗi lý do kiểm tra kết nối (hiện tiếng Việt) nếu cần
   bản EN đầy đủ.
4. OANDA pricing stream vẫn cần accountID + token (đã nhập được ở
   Cài đặt); OANDA làm nguồn vàng/forex, không phải nguồn crypto
   chính (ADR-0005).
