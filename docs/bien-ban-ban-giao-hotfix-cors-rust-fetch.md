# Biên bản bàn giao — Hotfix #2: CORS chặn kiểm tra kết nối AllTick/FRED + live không tải lịch sử

Ngày: 2026-11-30. Nhánh: `hotfix/cors-rust-fetch` (từ `hotfix/csp-settings`
= remote main 9a04759). CHƯA push, CHƯA merge, KHÔNG tạo tag — parent sẽ
push qua github.py.

Hotfix #2 gồm 2 fix chung 1 bản .msi: (A) CORS (ADR-0031) và (B) live
không tải lịch sử (ADR-0032).

## 1. Vấn đề (đã kiểm chứng bằng curl, không đoán)

"Kiểm tra kết nối" AllTick và FRED trên bản Windows thật (hotfix #1, CI
#46361544936) vẫn báo "Không kết nối được" dù key đúng. Nguyên nhân:
AllTick (OPTIONS preflight → 401) và FRED (GET → 400) đều KHÔNG trả header
`Access-Control-Allow-Origin` nên WebView2 chặn mọi fetch trình duyệt tới
2 host này. MarketAux và Binance vision CÓ `ACAO:*` (kiểm tra lại bằng
curl có Origin ngày 2026-11-30: MarketAux 401 với token giả nhưng có
`access-control-allow-origin: *`; Binance `/api/v3/ping` 200, ACAO `*`) —
2 host này gọi được qua fetch trình duyệt, nhưng vẫn đi qua đường Rust
mới cho đồng nhất. Xem ADR-0031.

## 1b. Vấn đề B — live không tải lịch sử, chart chỉ có 1 nến (ADR-0032)

Người dùng báo: key Twelve Data đã nhập, "Kiểm tra kết nối" THÀNH CÔNG
trên bản hotfix #1 (đối chứng: CSP sửa đúng, key đúng, mạng thông) —
nhưng chart live XAUUSD chỉ có 1 nến M9, RSI/ADX trống, dù giá live +
đếm ngược vẫn chạy. Nguyên nhân (đọc code): engine tạo Hub với
`preloadHistory: false` (`engine.ts:292`, chỗ duy nhất tạo Hub), nên
`state.m1` bắt đầu rỗng, chỉ tích nến từ tick live; lỗi history cũng bị
nuốt lặng. Mâu thuẫn FR-02 (tối thiểu 5000 nến M1 khi mở chart). Xem
ADR-0032.

| File                                                                                          | Nội dung                                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/desktop/src-tauri/Cargo.toml`                                                           | Thêm `reqwest 0.12` (default features, native-tls/SChannel trên Windows)                                                                                                                                                                                                                                                      |
| `apps/desktop/src-tauri/src/main.rs`                                                          | Lệnh `http_fetch` (async): allowlist 16 host (= 17 origin CSP), chỉ https, không userinfo/port lạ, chỉ GET/POST, timeout 10s, body tối đa 1 MB, lỗi chung chung không kèm URL, log chỉ host + status; đăng ký trong `generate_handler!`; kèm 3 test unit Rust (`#[cfg(test)]`)                                                |
| `apps/desktop/src/settings/tauriHttp.ts` (mới)                                                | `createTauriFetch(invokeFn)`: fetch qua `http_fetch`, kiểm tra allowlist trước khi invoke, chỉ body string, trả về `Response` đúng status + body                                                                                                                                                                              |
| `apps/desktop/src/settings/connectionCheck.ts`                                                | `testProviderConnection` tự chọn fetch qua Rust khi chạy trong Tauri thật (`isTauriRuntime()`); `fetchImpl` tiêm tường minh vẫn được ưu tiên; bản web giữ fetch trình duyệt                                                                                                                                                   |
| `apps/desktop/src/credentials/tauriCredentialStore.ts`                                        | Export `defaultInvoke` (đã có sẵn, chỉ thêm `export`)                                                                                                                                                                                                                                                                         |
| `apps/desktop/src/settings/tauriHttp.test.ts` (mới)                                           | 9 test: allowlist khớp CSP, chặn URL ngoài/host giả mạo/http/port lạ, gọi đúng lệnh + method/headers/body, status lỗi đi qua, lỗi invoke/sai định dạng                                                                                                                                                                        |
| `apps/desktop/src/settings/connectionCheck.test.ts`                                           | Thêm 4 test: AllTick + FRED qua `http_fetch`, cả 8 nhóm qua `http_fetch`, `fetchImpl` được ưu tiên, invoke lỗi → lý do chung chung không lộ key                                                                                                                                                                               |
| `docs/adr/0031-hotfix-cors-rust-fetch.md`, `docs/bien-ban-ban-giao-hotfix-cors-rust-fetch.md` | ADR + biên bản này                                                                                                                                                                                                                                                                                                            |
| `packages/core/src/market-data-hub.ts` (fix B)                                                | `start(symbol, provider, opts?: { preloadHistory?: boolean })` — preload theo từng lần start (mặc định = giá trị constructor); lỗi history thì `historyFailed = true`, expose qua `SourceState.historyFailed`; vẫn tiếp tục với rỗng, không throw (TC-10)                                                                     |
| `apps/desktop/src/engine/engine.ts` (fix B)                                                   | Hub tạo không kèm option; `startSymbol` truyền `{ preloadHistory: this.mode === "live" }` (live preload 5000 nến M1, demo replay không preload); `noteFor()` trả `HISTORY_LOAD_FAILED_NOTE` khi live + `historyFailed` — note hiển thị ở trạng thái nguồn                                                                     |
| `packages/core/src/market-data-hub.test.ts` (fix B)                                           | Thêm 5 test: live preload mặc định 5000 nến + M9 556 nến có nến cũ; per-start false thắng constructor true; per-start true thắng constructor false (120 nến + M9 14 nến); history lỗi → start vẫn xong, m1 rỗng, `historyFailed=true`, tick live sau đó vẫn tích nến; start lại thành công → `historyFailed=false`            |
| `apps/desktop/src/engine/engine-demo-preload.test.ts` (mới, fix B)                            | 1 test: startSymbol demo truyền `preloadHistory: false` cho `hub.start` (spy)                                                                                                                                                                                                                                                 |
| `apps/desktop/src/engine/engine-live-preload.test.ts` (mới, fix B)                            | 1 test: startSymbol live (window giả Tauri + key Twelve Data giả) truyền `preloadHistory: true`; preload lỗi thật (provider giả) → `historyFailed=true` → timer 1s làm mới trạng thái nguồn → note đúng `HISTORY_LOAD_FAILED_NOTE`; mock `sql.js` để tránh Emscripten unhandled rejection trong Node (xem ghi chú trong file) |
| `docs/adr/0032-hotfix-live-preload-history.md` (fix B)                                        | ADR: nguyên nhân `preloadHistory: false`, vì sao test mock không bắt được, rủi ro (1 credit history/lần start)                                                                                                                                                                                                                |

Phạm vi bắt buộc: cả 8 nhóm "Kiểm tra kết nối" (Twelve Data, AllTick,
OANDA, MarketAux, FRED, goldApi.dev, CoinGecko Demo, Telegram) đều đi
qua đường Rust khi chạy trong Tauri. Không chạm logic provider (không
đổi URL/tham số/parse), trọng số AI, license GD7. Không secret nào trong
repo/log.

## 3. Số liệu thật (tự chạy, 30/11/2026)

- `pnpm test`: **711/711 pass (96 file)** — 704 (sau fix CORS) + 7 mới
  (5 hub + 1 demo engine + 1 live engine), không flake
- `pnpm typecheck`, `pnpm lint`, Prettier trên file TS đổi: sạch
- `pnpm --filter @goldpulse/desktop build`: xong (4,97 s); đã đọc lại
  trong bản build — chuỗi `http_fetch` có trong bundle `index-*.js`
- `cargo check`: **KHÔNG chạy được** (VM này không có cargo). Lần biên
  dịch Rust đầu tiên là CI Windows — xem §4.

## 4. Việc chưa làm / rủi ro

- **Triệu chứng "chart chỉ có 1 nến" (fix B) ĐÃ có nguyên nhân thật:**
  engine tạo Hub với `preloadHistory: false` — không phải do key chưa
  nhập như phỏng đoán ban đầu ở bản nháp biên bản này. Đã sửa (ADR-0032):
  live preload 5000 nến M1 khi start symbol, demo replay không preload,
  lỗi history thì hiển thị note thay vì im lặng.
- **AllTick REST history KHÔNG đưa qua Rust.** Lý do: engine desktop
  hiện chỉ nối `TwelveDataProvider` (vàng) và `BinanceProvider`
  (crypto) làm nguồn live; AllTick không phải nguồn live trong app, chỉ
  là mục kiểm tra kết nối — không có đường history AllTick nào để
  chuyển. Nối AllTick làm nguồn dự phòng là thay đổi tính năng
  (multi-source ingestion), ngoài phạm vi hotfix.
- **Rust chưa biên dịch ở đâu cả** (không cargo trên VM). Nếu CI Windows
  báo lỗi biên dịch Rust (vd. phiên bản reqwest, feature), cần sửa theo
  log CI — lỗi này không lộ ở `pnpm test` / build local.
- Test unit Rust trong `main.rs` cũng chưa chạy lần nào (chỉ biên dịch
  khi chạy `cargo test`); CI hiện tại chỉ build, không chạy `cargo test`.
- Nút "Cài đặt" ở TopBar vẫn chỉ mở, không toggle (ngoài phạm vi, đã
  ghi từ hotfix #1).

## 5. Bước kiểm tay cho người dùng (sau khi cài .msi mới từ CI)

1. Cài đặt → nhập key Twelve Data → Lưu → "Kiểm tra kết nối" phải báo OK
   (đối chứng: Twelve Data có ACAO:* nên bản cũ cũng phải OK — nếu bản cũ
   cũng lỗi thì đó là vấn đề khác, không phải CORS, báo lại ngay).
2. "Kiểm tra kết nối" AllTick và FRED đều phải báo OK (bản cũ báo lỗi).
3. Các nhóm còn lại (OANDA, MarketAux, goldApi.dev, CoinGecko, Telegram)
   kiểm tra kết nối vẫn OK như trước.
4. Chuyển sang Live, mở chart XAUUSD: M1 phải có nhiều trăm nến ngay sau
   khi mở app (không chỉ 1 nến), RSI/ADX vẽ được; chuyển M1↔M9 vẫn đủ
   nến. Nếu vẫn ít nến mà có note "Chưa tải được lịch sử" thì báo lại
   (lỗi tải history, khác với lỗi key/CORS).

## 6. Lưu ý cho parent

- **Nhánh GD7 cần nhận cả CSP fix (hotfix #1) + hotfix này (CORS +
  history) khi rebase/merge** — đừng tự merge GD7.
- Lỗi tag 422 khi push qua github.py là vô hại (tag đã tồn tại), không
  tạo tag mới.
