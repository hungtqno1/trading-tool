# ADR-0031 — Hotfix #2: gọi HTTP từ phía Rust để vượt CORS (AllTick/FRED)

Ngày: 2026-11-30. Trạng thái: đã triển khai trên nhánh `hotfix/cors-rust-fetch`, chờ CI Windows biên dịch Rust.

## 1. Vấn đề

Sau hotfix #1 (CSP connect-src, ADR-0029), "Kiểm tra kết nối" của AllTick và
FRED trên bản Windows thật vẫn báo "Không kết nối được", dù key đúng.

Nguyên nhân là **CORS — một lớp chặn khác với CSP**:

- Webview Tauri chạy ở origin `https://tauri.localhost`. Khi frontend `fetch`
  tới một origin khác, trình duyệt áp quy tắc CORS: phản hồi phải có header
  `Access-Control-Allow-Origin` (ACAO) thì trình duyệt mới cho code đọc kết
  quả. Thiếu ACAO, fetch bị chặn ngay cả khi máy chủ đã trả 200/401/400.
- AllTick (`quote.alltick.co`) và FRED (`api.stlouisfed.org`) **không trả
  ACAO** (kiểm chứng bằng curl có `Origin`, xem §2). Mọi REST qua fetch
  trình duyệt tới 2 host này đều bị chặn — không chỉ nút kiểm tra.
- CSP `connect-src` (hotfix #1) chỉ cho phép _kết nối_ — nó không thay thế
  CORS. Hai lớp chặn độc lập: CSP cho qua nhưng CORS vẫn chặn.
- WebSocket không chịu CORS nên tick live (Binance WS, AllTick WS) vẫn vào
  được — đó là lý do chart live có 1 nến (tick mới nhất) mà không có lịch
  sử (lịch sử đi qua REST fetch).

## 2. Kiểm chứng bằng curl (có header Origin)

| Host                                                                       | Kết quả         | ACAO                   |
| -------------------------------------------------------------------------- | --------------- | ---------------------- |
| AllTick `quote.alltick.co` (OPTIONS preflight tới `/quote-b-api/v1/quote`) | 401             | **không có** → bị chặn |
| FRED `api.stlouisfed.org` (GET `/fred/series/observations`)                | 400             | **không có** → bị chặn |
| MarketAux `api.marketaux.com`                                              | 401 (token giả) | `*` → gọi được         |
| Binance vision `data-api.binance.vision` (`/api/v3/ping`)                  | 200             | `*` → gọi được         |
| Twelve Data, goldApi.dev, CoinGecko, Telegram (parent kiểm chứng trước)    | OK              | `*` → gọi được         |

## 3. Vì sao unit test không bắt được

- Test dùng `fetch` mock: mock không áp CORS, trả về đúng payload nên mọi
  test đều xanh. Node cũng không áp CORS.
- Test CSP (hotfix #1, `csp.test.ts`) chỉ kiểm tra _cấu hình_ `connect-src`
  trong `tauri.conf.json`, không kiểm tra hành vi CORS thật của từng host.
- Bài học: với mỗi host mới, phải kiểm tra ACAO thật bằng curl có Origin
  (hoặc gọi thật từ webview), không suy ra từ việc "CSP đã cho phép".

## 4. Giải pháp: lệnh Tauri `http_fetch` (Rust + reqwest)

- Lệnh mới `http_fetch` trong `apps/desktop/src-tauri/src/main.rs`: nhận
  `{method, url, headers, body}`, gọi HTTP bằng `reqwest` từ phía Rust —
  code Rust chạy ngoài webview nên không chịu CORS.
- **Allowlist 2 lớp**: Rust chỉ cho phép đúng 16 host (17 origin trong CSP
  connect-src — `quote.alltick.co` có cả `https` + `wss`); chỉ `https`,
  không userinfo, không port lạ; chỉ method GET/POST. TypeScript
  (`createTauriFetch`) kiểm tra lại trước khi invoke. Thêm host mới phải
  sửa cả 3 chỗ: `tauri.conf.json`, `main.rs`, `tauriHttp.ts`.
- **An toàn**: timeout 10s; body trả về giới hạn 1 MB; lỗi trả về là chuỗi
  chung chung, KHÔNG bao gồm URL (URL có thể chứa key); log chỉ ghi host
  - status, không query.
- **Nối dây** (`connectionCheck.ts`): khi chạy trong Tauri thật
  (`__TAURI_INTERNALS__`), `testProviderConnection` dùng fetch qua Rust
  cho cả 8 nhóm; bản web demo giữ fetch trình duyệt; `fetchImpl` tiêm
  tường minh (test) luôn được ưu tiên hơn cả hai.
- Không đổi URL, tham số hay cách parse của bất kỳ provider nào — chỉ đổi
  đường truyền.

## 5. AllTick REST history: KHÔNG làm trong hotfix này

Engine desktop hiện chỉ nối `TwelveDataProvider` (vàng) và
`BinanceProvider` (crypto) làm nguồn live (`engine.ts`); AllTick không
phải nguồn live trong app — nó chỉ là một mục "Kiểm tra kết nối". Vì vậy
không có đường history AllTick nào để chuyển qua Rust. Nối AllTick làm
nguồn dự phòng là thay đổi tính năng (multi-source ingestion), ngoài
phạm vi hotfix.

Hệ quả cho triệu chứng "chart chỉ có 1 nến": lịch sử vàng đi qua Twelve
Data, host này CÓ ACAO:* nên fetch trình duyệt gọi được. Lúc 12:05 key
Twelve Data trên máy người dùng hiển thị "Chưa nhập" — khả năng cao đó
mới là nguyên nhân thiếu lịch sử, không phải CORS của AllTick. Sau khi
nhập key, kiểm tay theo biên bản sẽ xác nhận.

## 6. Giới hạn kiểm chứng

- **Rust chưa được biên dịch ở đâu cả**: VM này không có cargo; lần biên
  dịch đầu tiên của lệnh `http_fetch` (kể cả test unit Rust trong
  `main.rs`) là CI Windows. Lỗi biên dịch Rust (nếu có) sẽ hiện ở CI,
  không phải ở `pnpm test` / `pnpm build` local.
- Không có máy Windows thật: kiểm chứng bằng code-read + build Vite +
  test (mock invoke). Bước kiểm tay cho người dùng ghi trong biên bản.

## 7. Phòng ngừa

- `tauriHttp.test.ts`: assert allowlist TS khớp đúng host trong CSP
  connect-src (thêm host mà quên sửa 1 trong 3 chỗ sẽ fail test).
- `connectionCheck.test.ts`: assert cả 8 nhóm đi qua `http_fetch` khi
  `isTauri: true`, và `fetchImpl` tiêm vẫn được ưu tiên.
- Khi thêm provider/host mới: kiểm tra ACAO thật bằng curl có Origin
  trước khi quyết định nó đi qua fetch trình duyệt hay đường Rust.
