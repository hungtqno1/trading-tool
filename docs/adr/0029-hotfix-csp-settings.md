# ADR-0029 — Hotfix: CSP chặn fetch live + màn Cài đặt không cuộn/đóng được

- Ngày: 2026-11-30
- Trạng thái: Đã triển khai trên nhánh `hotfix/csp-settings` (từ main GD6)
- Bối cảnh: Người dùng cài .msi từ main (CI #46331362431, GD6) lên Windows thật,
  kẹt ở 3 lỗi. Hotfix ưu tiên trên GD8.

## 1. Lỗi 1 — CRITICAL: CSP chặn mọi fetch/WebSocket live

### Vấn đề

`apps/desktop/src-tauri/tauri.conf.json`:

```json
"csp": "default-src 'self'; style-src 'self' 'unsafe-inline'"
```

Không có `connect-src` nên WebView2 áp `default-src 'self'` cho mọi
fetch/WebSocket ra origin ngoài → "Kiểm tra kết nối" luôn fail và không
có dữ liệu live nào chạy được trong bản desktop, dù key đúng.

### Vì sao unit test + CI không bắt được

- Logic provider chạy trong Node (vitest) — Node không áp CSP của
  WebView2, nên mọi test provider đều xanh trong khi bản desktop thật
  bị chặn.
- Không có test nào đọc `tauri.conf.json` thật. CSP là config tĩnh,
  nằm ngoài mọi đường test.

### Cách phòng ngừa (làm trong hotfix này)

- Test mới `apps/desktop/src/security/csp.test.ts` đọc thẳng
  `tauri.conf.json` thật và assert:
  1. `connect-src` tồn tại, đúng đủ 17 origin, không thừa origin;
  2. `default-src` / `style-src` giữ nguyên;
  3. không wildcard, không `stream.binance.com`, không `example.*`;
  4. **mọi host mà code thật fetch** (quét `packages/providers/src`,
     `packages/market-context/src`, `apps/desktop/src`, trừ test)
     đều nằm trong `connect-src` — thêm provider mới mà quên thêm CSP
     sẽ fail test này trước khi lên máy người dùng.
- Quy tắc từ nay: thêm provider/origin mới = sửa `tauri.conf.json` +
  cập nhật test CSP trong cùng commit.

### Allowlist đã chốt (đối chiếu code thật)

| Origin                                                                    | Nguồn trong code                                                         |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `https://api.twelvedata.com`, `wss://ws.twelvedata.com`                   | `packages/providers/src/twelvedata.ts`                                   |
| `https://quote.alltick.co`, `wss://quote.alltick.co`                      | `packages/providers/src/alltick.ts`                                      |
| `https://api-fxpractice.oanda.com`, `https://stream-fxpractice.oanda.com` | `packages/providers/src/oanda.ts` (mặc định)                             |
| `https://api-fxtrade.oanda.com`, `https://stream-fxtrade.oanda.com`       | `oanda.ts` — code hỗ trợ đổi sang live qua config, nên cần sẵn trong CSP |
| `https://api.marketaux.com`                                               | `market-context` + `connectionCheck.ts`                                  |
| `https://api.stlouisfed.org`                                              | `market-context` (FRED) + `connectionCheck.ts`                           |
| `https://goldapi.dev`                                                     | `packages/providers/src/goldapi.ts`                                      |
| `https://api.coingecko.com`                                               | `packages/providers/src/coingecko.ts`                                    |
| `https://api.telegram.org`                                                | `packages/alerts/src/telegram.ts`, `connectionCheck.ts`                  |
| `https://data-api.binance.vision`, `wss://data-stream.binance.vision`     | `packages/providers/src/binance.ts`                                      |
| `https://api.frankfurter.dev`                                             | `packages/providers/src/frankfurter.ts`                                  |
| `https://api.fxmacrodata.com`                                             | `packages/market-context/src`                                            |

**Không thêm:**

- `stream.binance.com` — code không dùng, Binance dùng
  `data-stream.binance.vision`. Nếu sau này code đổi sang đó thì phải
  thêm CSP + test cùng lúc, không thêm lặng lẽ.
- `example.com` / `example.test` — chỉ là placeholder trong test/mock.
- `github.com` — endpoint updater do **plugin Rust** gọi, không đi qua
  fetch của webview nên không chịu CSP này.

## 2. Lỗi 2 — HIGH: màn Cài đặt không cuộn, không thấy nút Đóng

### Nguyên nhân thật (tìm bằng code-read, không đoán)

Hai file CSS cùng định nghĩa `.modal` và `.gp-settings-modal`:

- `apps/desktop/src/chrome.css` (nạp qua `TopBar`):
  `.gp-settings-modal { max-height: 86vh; overflow-y: auto; }`
- `apps/desktop/src/components/chart.css` (nạp qua `ChartArea`, SAU
  `chrome.css` theo thứ tự import của Vite):
  `.modal { display: flex; flex-direction: column; max-height: 84vh; overflow: hidden; }`

Cả hai selector đều là 1 class (độ đặc hiệu bằng nhau) nên **quy tắc
nạp sau thắng**: `overflow: hidden` của `.modal` đè `overflow-y: auto`
của `.gp-settings-modal`. Modal thành flex column bị cắt ở 84vh, không
có thanh cuộn — nút "Đóng" ở cuối modal nằm dưới phần bị cắt nên không
nhìn thấy, không bấm được. Nút "Cài đặt" ở TopBar chỉ mở, không toggle,
nên người dùng không còn cách nào thoát ngoài tắt app.

Bằng chứng trong bản build: file CSS build (`dist/assets/*.css`) vẫn
chứa `.modal` của `chart.css` ở vị trí sau các quy tắc settings.

### Cách sửa (không phá layout hiện tại)

- Dùng `.modal.gp-settings-modal` (2 class, độ đặc hiệu cao hơn) nên
  thắng `.modal` bất kể thứ tự nạp.
- Chia modal thành 3 vùng: header (tiêu đề + nút X, luôn nhìn thấy),
  `.gp-settings-body` (vùng duy nhất được cuộn, `flex: 1`, `min-height: 0`),
  footer `.gp-settings-actions` sticky ở đáy (nút Đóng luôn nhìn thấy).
- Thanh cuộn nhìn rõ: `scrollbar-width: thin` + `::-webkit-scrollbar`
  10px, thumb `#4a5064`.
- Thêm 3 cách đóng: nút X góc trên-phải, phím Esc (listener `keydown`
  khi modal mở), bấm ra ngoài backdrop (`e.target === e.currentTarget`).
- Esc: logic phím tách ra thành `isEscapeKey()` trong `settingsLogic.ts`
  (có unit test); phần wiring listener kiểm bằng code-read (vitest chạy
  môi trường Node, không có DOM để test handler thật).

## 3. Lỗi 3 — nhỏ: kết quả "Kiểm tra kết nối" cũ còn sau khi Xóa key

- Nguyên nhân: state `results` trong `SettingsModal` chỉ bị ghi đè khi
  bấm "Kiểm tra kết nối", không bị xóa khi Lưu/Xóa key.
- Sửa: helper thuần `clearCheckResultForField()` trong `settingsLogic.ts`
  (dùng `groupOf()` có sẵn) — `handleSave`/`handleDelete` gọi sau khi
  Lưu/Xóa thành công; có unit test (xóa đúng nhóm, giữ nhóm khác,
  không sửa record gốc).

## 4. Phạm vi và giới hạn

- Không chạm logic provider, trọng số AI, license GD7 (nhánh GD7
  `v2-p1-nen-tang-pro` không động vào; khi rebase/merge GD7 cần nhận
  CSP fix này — CSP nằm trên main, GD7 rebase lên main sẽ có).
- Không có máy Windows thật để kiểm: kiểm chứng bằng unit test +
  typecheck/lint/prettier + build Vite + đọc lại CSP và CSS/JS trong
  bản build. Bước kiểm tay cho người dùng ghi trong biên bản bàn giao.
- Nút "Cài đặt" ở TopBar vẫn chỉ mở, không toggle — chưa đổi (ngoài
  phạm vi hotfix; đã có 3 cách đóng mới).
