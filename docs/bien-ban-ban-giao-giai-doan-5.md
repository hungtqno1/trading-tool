# Biên bản bàn giao — Giai đoạn 5 (GĐ5): Thống kê, SL/TP, Backtest, Presets, Cài đặt + First-run + Tray

Ngày: 2026-11-30 · Dự án: GoldPulse Desktop · Tài liệu thiết kế: §5, §8,
§11 (GĐ5: FR-11, FR-16–18, FR-20, FR-21 tray), NFR-08, TC-13 · Người nhận
bàn giao: điều phối viên / người dùng

> **Biên bản này do agent kiểm chứng độc lập + tích hợp viết.** Mọi số
> liệu ở mục 3 đều do agent tự chạy lại trên cây làm việc (không lấy từ
> báo cáo của các nhóm). 4 nhóm A/B/C/D làm song song trên cùng cây;
> việc tích hợp, đối chiếu xung đột và xác minh từng tuyên bố ghi ở
> ADR-0021.
>
> **v1.0 CHỈ phân tích + cảnh báo, KHÔNG đặt lệnh thật.** Mọi thông báo
> cảnh báo mang dòng "Không phải khuyến nghị đầu tư."

## 1. Link repo + commit

- Repo: https://github.com/hungtqno1/trading-tool.git — nhánh `main`
- Commit GĐ5: local **`1ef629d`** → remote **`ce4cdac`** (đã push, nhánh `main`).
- Trạng thái CI: chạy "Windows build" **#46307073499 — success** (head `ce4cdac`, https://github.com/hungtqno1/trading-tool/actions/runs/46307073499). Code Rust mới (`keyring` + lệnh `set_tray_alert_count`) ĐÃ biên dịch thành công trên CI Windows — xem mục 6.1.
- Artifact `goldpulse-desktop-msi` **3.055.627 byte**, id 15328362269, tạo 20:39:53Z 29/11/2026, chưa hết hạn — tải được từ trang run.
- Thay đổi duy nhất của agent tích hợp ngoài tài liệu:
  `pnpm-lock.yaml` +3 dòng (đồng bộ `@tauri-apps/api`, xem ADR-0021
  §2). Không sửa mã nguồn hay test nào của các nhóm.

## 2. Hướng dẫn build / cài đặt

### Chạy trên máy phát triển (Windows / macOS / Linux)

```bash
git clone https://github.com/hungtqno1/trading-tool.git
cd trading-tool
# pnpm không có sẵn trên PATH của VM này — dùng pnpm qua npx (pnpm 10.34.9)
npx -y pnpm@10.34.9 install
# Chạy test + kiểm tra chất lượng (vitest 3.2.4, Node 24):
./node_modules/.bin/vitest run --coverage
./node_modules/.bin/tsc --noEmit -p tsconfig.json
./node_modules/.bin/tsc --noEmit -p apps/desktop/tsconfig.json
./node_modules/.bin/eslint .
./node_modules/.bin/prettier --check .
# Build desktop (Vite; tsc đã chạy ở trên) — PHẢI chạy từ apps/desktop/
# (chạy từ repo root với --config apps/desktop/vite.config.ts sẽ fail
# vì Vite không thấy index.html):
cd apps/desktop && ../../node_modules/.bin/vite build
# Hoặc chạy app Tauri (cần Rust + Tauri CLI):
npx -y pnpm@10.34.9 tauri dev
```

Lưu ý: lần `pnpm install` đầu tiên sau khi lấy code GĐ5 là **bắt buộc**
(lockfile đã đồng bộ `@tauri-apps/api` 2.13.0; cài với
`--frozen-lockfile` sẽ fail nếu dùng lockfile cũ). Trên VM kiểm chứng
không gặp lỗi EPERM khi ghi lockfile (chạy root) nên không cần chown.

### Cài đặt từ .msi (Windows 10/11 64-bit)

- Artifact `goldpulse-desktop-msi` **3.055.627 byte**, id 15328362269, tạo 20:39:53Z 29/11/2026, từ run CI #46307073499 — tải được từ trang run.
- Kiểm tra tay trên Windows: nhập key Twelve Data thật ở màn Cài đặt → đèn vàng live chuyển xanh + nến M1 về; nhập bot token + chatId Telegram → bấm "Kiểm tra kết nối" Telegram OK.
- Mặc định app mở ở chế độ **Demo** với dữ liệu mẫu — không cần key.
  Lần đầu mở app: màn hình chào mừng đọc trạng thái key thật qua
  CredentialStore (không còn danh sách cứng), chọn nguồn Demo/Live,
  có thể áp preset mẫu (Xu hướng + Động lượng) và mở màn Cài đặt.
- **Chưa ký mã (code signing):** bước ký trong CI vẫn là placeholder
  (`if: false`, chưa có chứng chỉ) — việc của GĐ6.

## 3. Báo cáo test tự động (agent kiểm chứng tự đo)

### 3.1 Toàn suite — 2 lần chạy

| Lần chạy                                                            | Kết quả                            | Ghi chú                                                                  |
| ------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------ |
| Lần 1 — `vitest run --coverage` (chạy đồng thời với `pnpm install`) | **590/592 pass**, 2 fail           | Xem §3.2 — cả 2 đều là test nhạy thời gian từ trước GĐ5, fail do tải CPU |
| Lần 2 — `vitest run --coverage` (chạy sạch, không chạy gì khác)     | **592/592 pass, 80 file, 59,16 s** | **Kết quả chốt**                                                         |

**Coverage (lần 2, v8): lines 97,15% · statements 97,15% · branches
87,92% · functions 96,99%.** (GĐ4: 97,16% lines — tương đương.)

Per-package (lines): alerts 97,12% · backtest 96,68% · core 95,37%.
File GĐ5 mới: `stats.ts` 92,74% · `preset-io.ts` 97,87% · `sltp.ts`
100% · `runner.ts` 96,29% · `csv.ts` 100% · `values.ts` 96,1%.

### 3.2 Ghi chú về test flaky (lần 1)

1. `packages/indicators/src/series.test.ts:234` — đo hiệu năng
   `advance 1 nến mới`: **62,13 ms > ngưỡng 50 ms**. Nhóm D cũng ghi
   1 lần 591/592 đúng test này. Test đo thời gian thực trên VM chỉ
   1,5 CPU chia sẻ nên mong manh dưới tải.
2. `packages/indicators/src/ai/ai-backtest.test.ts:164` — timeout 5 s
   mặc định khi chạy backtest AI trên ~65k nến dưới tải CPU (test
   này không set timeout riêng; describe set 30 s cho hook setup).

Cả 2 đều **pass ở lần 2** và đều thuộc code trước GĐ5 (GD2/GD3-AI),
không liên quan file GĐ5. Không sửa test, không nới ngưỡng. Nếu CI
Windows chậm, 2 test này có thể fail thoáng qua lần nữa — chạy lại
là qua.

### 3.3 Kiểm tra chất lượng khác (tự đo)

| Kiểm tra                                                        | Kết quả                                                                                                                                                                        |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tsc --noEmit -p tsconfig.json` (root)                          | **Pass, 0 lỗi**                                                                                                                                                                |
| `tsc --noEmit -p apps/desktop/tsconfig.json`                    | **Pass, 0 lỗi**                                                                                                                                                                |
| `tsc --noEmit` từng package `alerts` / `backtest` / `providers` | **Pass, 0 lỗi**                                                                                                                                                                |
| `eslint .`                                                      | **Pass, 0 lỗi**                                                                                                                                                                |
| `prettier --check .`                                            | **Pass** ("All matched files use Prettier code style!")                                                                                                                        |
| `vite build` từ `apps/desktop/`                                 | **Pass, 11,28 s** — `dist/index.html` 0,40 kB; JS `index-sxbSoJen.js` **652,23 kB** (gzip 205,59 kB); CSS 15,98 kB. Vite vẫn cảnh báo chunk > 500 kB (GĐ4: ~568 kB) — xem §6.2 |
| `pnpm install --frozen-lockfile --lockfile-only` (sau đồng bộ)  | **Pass** ("Done in 2.6s")                                                                                                                                                      |

### 3.4 Kết quả từng nhóm — chạy riêng từng file (tự đo)

14 file, **117/117 pass**:

| Nhóm          | File                                                        | Pass  |
| ------------- | ----------------------------------------------------------- | ----- |
| A (FR-16)     | `packages/alerts/src/stats.test.ts`                         | 14/14 |
| B (FR-17)     | `packages/alerts/src/sltp.test.ts`                          | 9/9   |
| B (FR-18)     | `packages/backtest/src/runner.test.ts`                      | 7/7   |
| B (FR-18)     | `packages/backtest/src/csv.test.ts`                         | 4/4   |
| B (FR-18)     | `packages/backtest/src/demo-smoke.test.ts`                  | 1/1   |
| C (FR-11)     | `packages/alerts/src/preset-io.test.ts`                     | 19/19 |
| C (FR-11)     | `apps/desktop/src/chart-template-io.test.ts`                | 11/11 |
| C (FR-11)     | `apps/desktop/src/rule-presets.test.ts`                     | 5/5   |
| D (FR-20)     | `packages/providers/src/credentials.test.ts`                | 10/10 |
| D (FR-20)     | `apps/desktop/src/credentials/tauriCredentialStore.test.ts` | 8/8   |
| D (FR-20)     | `apps/desktop/src/settings/settingsLogic.test.ts`           | 14/14 |
| D (FR-20)     | `apps/desktop/src/settings/connectionCheck.test.ts`         | 8/8   |
| D (tray)      | `apps/desktop/src/tray.test.ts`                             | 4/4   |
| D (vàng live) | `apps/desktop/src/engine/gold-live-key.test.ts`             | 3/3   |

### 3.5 Tuyên bố các nhóm — đối chiếu độc lập (ĐÚNG/SAI)

- **A — stats: % hủy/% xác nhận tính đúng định nghĩa ADR-0017, mẫu
  số 0 → null: ĐÚNG.** Đọc `stats.ts`: `% hủy = CANCEL/PRE`,
  `% xác nhận = CONFIRM/PRE`, `rate()` trả `null` khi mẫu số ≤ 0;
  test assert đúng các định nghĩa này, kể cả trường hợp chỉ có PRE
  (% = 0), không có entry (null), kênh delivered nhưng rule không cấu
  hình (đếm delivered, không đếm attempted, không đếm trùng).
- **B — tính tay 24 nến khớp runner: ĐÚNG.** Đọc phép tính tay trong
  `runner.test.ts` và đối chiếu từng mốc: ATR(14) = 4,00 từ nến 15
  (True Range luôn = 4); trade 1 vào 102, SL 96/TP 114, thoát TP 114
  ở tick high nến 20 (+15 s), lãi +12; trade 2 vào 110, SL 104/TP 122,
  thoát SL 104 ở tick low nến 23 (+30 s), lỗ −6; 2 trade, winRate 0,5,
  profitFactor 2, maxDrawdown 6, PRE/CONFIRMED/CANCELLED 4/4/0. Test
  chạy lại 7/7.
- **B — số liệu mẫu 1 ngày trong ADR-0018 §4 khớp runner: ĐÚNG,
  KHỚP CHÍNH XÁC.** Agent chạy lại bằng test tạm (đã xóa sau khi
  chạy) trên `fixtures/xauusd_m1_1day.csv` (1440 nến XAUUSD M1,
  27/11/2026) qua `ReplayProvider` + runner thật: preset BUY 0 lệnh,
  preset SELL 0 lệnh; preset bỏ điều kiện RSI cross 50 lệnh,
  winRate 0,32, profitFactor 0,9257, maxDrawdown 33,68,
  PRE/CONF/CANC 232/232/0; RSI > 50: 56 lệnh, winRate 0,3393,
  profitFactor 1,0008, maxDrawdown 28,21, PRE/CONF/CANC 335/335/0.
  Số 0 của preset là trung thực (RSI cross gần như không xảy ra
  trong ngày demo) — không phải lỗi runner.
- **B — "29 test nhóm B": KHÔNG KHỚP TRỰC TIẾP.** File nhóm B chứa
  21 test (9 + 7 + 4 + 1). Chênh 8 đúng bằng số test của
  `presets.test.ts` (file GĐ4; nhóm B có sửa `presets.ts` để dùng
  chung hằng số SL/TP nên có thể đã cộng gộp khi đếm). Tuyên bố
  "toàn suite 592/592" của nhóm B thì **ĐÚNG** (khớp lần chạy 2).
- **B — "6 lỗi tsc ở runner.ts" (nhóm D ghi, nhóm B báo sạch):
  KHÔNG TÁI HIỆN ĐƯỢC — lỗi không có thật trên cây hiện tại.**
  tsc sạch ở cả 4 cấu hình (root, desktop, package backtest, file
  trực tiếp). Không sửa gì ở `runner.ts`. Nguyên nhân khả dĩ nhất:
  `node_modules` lúc nhóm D kiểm tra chưa đồng bộ (lockfile lệch,
  xem §3.6). Chi tiết: ADR-0021 §3.
- **C — presets: round-trip export/import + JSON sai bị từ chối:
  ĐÚNG.** `preset-io.test.ts` 19/19: round-trip giống hệt (preset
  mẫu 2 rule, preset 1 rule), JSON sai cú pháp / sai kind / version
  v0–v2 / thiếu trường / rule không hợp lệ / trùng id đều bị từ chối
  với thông điệp tiếng Việt chỉ rõ vị trí; `tryParse*` không throw.
  `chart-template-io.test.ts` 11/11 và `rule-presets.test.ts` 5/5
  cũng pass (tổng C = 35/35, khớp tuyên bố).
- **D — Settings: mock store cho vàng live; cổng kiểm tra kết nối 0
  lần gọi mạng khi chưa có key: ĐÚNG.** `gold-live-key.test.ts` 3/3
  (có key giả → connect/history/serverTime chạy; không key → throw
  "chưa cấu hình"); `connectionCheck.test.ts` 8/8, trong đó test
  assert rõ "chưa cấu hình → fetch không được gọi" cho từng nhóm
  (kể cả OANDA thiếu accountID dù đã có token). Đọc
  `connectionCheck.ts`: gate `canCheckConnection` chạy trước mọi
  `fetch`; lỗi chỉ báo theo mã HTTP, không kèm URL/key.
- **D — không key thật nào trong repo: ĐÚNG.** Grep toàn bộ diff
  theo pattern apikey/botToken/secret/password/bearer + quét literal
  gán secret trong `apps/` + `packages/`: chỉ trúng lệnh `keyring`
  trong Rust và từ khóa trong comment/test dùng giá trị `FAKE-*` /
  mock. `JSON.stringify(store)` không chứa key (assert trong test).
- **D — 47/47: ĐÚNG** (10 + 8 + 14 + 8 + 4 + 3, khớp từng file ở
  §3.4). **A — 14/14: ĐÚNG. C — 35/35: ĐÚNG.**

### 3.6 An toàn secret (kiểm chứng độc lập trên toàn bộ diff)

- Không API key / bot token / secret thật nào trong mã nguồn, test,
  tài liệu, log hay file DB (xem §3.5).
- `.gitignore` đã có `.env`, `.env.*` ("KHÔNG bao giờ commit API key /
  secret"); key chỉ nhập qua màn Cài đặt → Windows Credential Manager
  (DPAPI), không ghi file/localStorage/log.
- Mọi test dùng giá trị giả (`FAKE-*`) hoặc mock fetch/store.

## 4. Việc đã làm

### 4.1 Phạm vi FR-11, FR-16–18, FR-20 + tray (đã xong)

- **Nhóm A — FR-16 thống kê cảnh báo** (`packages/alerts/src/stats.ts`,
  ADR-0017): `computeAlertStats()` thuần — tổng tín hiệu, đếm theo
  stage, % hủy/% xác nhận (mẫu số PRE), tỷ lệ gửi theo kênh (chỉ kênh
  `markDelivered` thật), tách theo rule/symbol/timeframe; mẫu số 0 →
  `null`; entry cũ thiếu field fallback về rule/`"unknown"`.
  `AlertLogEntry` thêm `timeframe?` (engine ghi cùng `symbol`/`side`).
  Section "Thống kê cảnh báo" trong tab Cảnh báo của RightPanel
  (4 bảng + dòng tổng quan), i18n `alert.stats*` vi/en.
- **Nhóm B — FR-17 SL/TP theo ATR** (`packages/alerts/src/sltp.ts`,
  ADR-0018): `suggestSlTp()` — BUY `SL = giá − 1,5×ATR(14)`,
  `TP = giá + 3×ATR(14)` (SELL ngược lại), R:R 2:1; hằng số dùng chung
  `DEFAULT_SL_ATR`/`DEFAULT_TP_ATR` (preset GĐ4 bỏ hard-code); chưa đủ
  warmup ATR → `null` (không bịa số). AlertDialog hiển thị gợi ý kèm
  "chỉ tham khảo".
- **Nhóm B — FR-18 backtest + CSV** (`packages/backtest/src/runner.ts`,
  `values.ts`, `csv.ts`, ADR-0018): `BacktestRunner` chạy rule qua
  AlertEngine thật, không look-ahead, 4 tick/nến O/H/L/C, gộp khung
  bằng `CandleAggregator`, vào lệnh tại CONFIRM (1 vị thế), thoát
  SL/TP/END, chỉ số winRate/profitFactor/maxDrawdown; `toCSV()` xuất
  tóm tắt + bảng trade. Tab Backtest mới ở RightPanel (chạy trên dữ
  liệu mẫu demo 1 ngày XAUUSD M1, nút Tải CSV). Tiêu chí §11 "kết quả
  backtest khớp tính tay trên 1 bộ mẫu nhỏ" — **đạt** (xem §3.5).
- **Nhóm C — FR-11 presets JSON** (`packages/alerts/src/preset-io.ts`,
  `apps/desktop/src/chart-template-io.ts`, `rule-presets.ts`,
  `json-file.ts`, ADR-0019): preset quy tắc
  (`kind: goldpulse.rule-preset`, v1) + template chart
  (`kind: goldpulse.chart-template`, v1); validate tất cả-hoặc-không
  (JSON lỗi/sai kind/sai version/rule-chỉ báo không hợp lệ/trùng id
  → từ chối cả file, lỗi tiếng Việt chỉ rõ vị trí); preset mẫu
  "Xu hướng + Động lượng" mặc định; UI lưu/áp dụng/xuất/xóa preset
  trong tab Cảnh báo, xuất/nhập template trong menu Template (TopBar).
- **Nhóm D — FR-20 Cài đặt + First-run + tray** (ADR-0020):
  `CredentialStore` 10 id + `InMemoryCredentialStore` + `maskSecret`
  (chỉ lộ 4 ký tự cuối); backend bền Windows Credential Manager qua
  crate `keyring` 3.x (5 lệnh `credential_*` + allowlist, lỗi chung
  chung không kèm key); `LazyCredentialStore` fallback có báo rõ nơi
  lưu (credential-manager / bộ nhớ phiên / demo vô hiệu hóa ô nhập);
  `SettingsModal` 8 nhóm key (Twelve Data, AllTick, OANDA token +
  accountID, MarketAux, FRED, goldApi.dev, CoinGecko Demo, Telegram
  bot token + chatId) + kiểm tra kết nối từng nhà cung cấp (chỉ gọi
  mạng khi đã nhập key, timeout 10 s); vàng live mở khi có key Twelve
  Data (`refreshCredentialStatus()`); FirstRunModal đọc trạng thái key
  thật (bỏ danh sách cứng); `set_tray_alert_count` cập nhật số cảnh
  báo trên menu tray theo thời gian thực (cần `@tauri-apps/api`
  2.13.0 — lockfile đã đồng bộ ở lần tích hợp này).

### 4.2 Tích hợp (agent kiểm chứng)

- Đối chiếu 10 file cùng bị nhiều nhóm sửa: hợp nhất sạch, không
  xung đột, không trùng key i18n (205 key × 2 ngôn ngữ), không trùng
  import, không `any` mới, không file tạm/thừa (ADR-0021 §1).
- Đồng bộ lockfile: `pnpm install` (pnpm 10.34.9 qua npx) thêm
  `@tauri-apps/api` 2.13.0; `--frozen-lockfile` pass sau đó.
- Xác minh "6 lỗi tsc runner.ts" không tái hiện được (ADR-0021 §3);
  không sửa `runner.ts`.
- Kiểm chứng độc lập toàn suite 2 lần + chạy riêng 14 file nhóm
  (117/117) + chạy lại số liệu mẫu 1 ngày ADR-0018 §4 bằng test tạm
  (đã xóa).

### 4.3 Tài liệu

- `docs/adr/0017-gd5-thong-ke-canh-bao.md` (nhóm A)
- `docs/adr/0018-gd5-sltp-backtest.md` (nhóm B)
- `docs/adr/0019-gd5-presets.md` (nhóm C)
- `docs/adr/0020-gd5-settings-credentials.md` (nhóm D)
- `docs/adr/0021-gd5-tich-hop.md` (tích hợp — kết quả kiểm chứng,
  lockfile, lỗi tsc không tái hiện, flaky)
- `docs/bien-ban-ban-giao-giai-doan-5.md` (file này)

### 4.4 Đối chiếu tài liệu ↔ code (agent kiểm chứng tự đọc)

- Thiết kế §11 (bảng giai đoạn): GĐ5 = FR-11, FR-16–18, tiêu chí
  "kết quả backtest khớp tính tay trên 1 bộ mẫu nhỏ" — **đạt**.
- FR-11 "preset chiến lược (bộ chỉ báo + quy tắc) lưu/xuất/nhập bằng
  file JSON" — làm được nhưng tách 2 loại file (xem §6.2).
- FR-16 "nhật ký + thống kê: số tín hiệu, % bị hủy, % đúng hướng sau
  N nến" — làm được 2/3 (xem §6.1: % đúng hướng chưa tính).
- FR-17 "mỗi cảnh báo mua/bán kèm gợi ý SL/TP theo ATR (chỉ tham
  khảo)" — **đủ**.
- FR-18 "backtest quy tắc trên dữ liệu lịch sử, xuất CSV" — **đủ**
  trên dữ liệu mẫu demo (chưa nối live, xem §6.1).
- FR-20 "Cài đặt: nguồn dữ liệu, API key (lưu mã hóa), múi giờ, ngôn
  ngữ Việt/Anh, giao diện tối/sáng" — **mới làm phần API key** (§6.1).
- FR-21 (tray) — số cảnh báo trên menu tray đã cập nhật thời gian
  thực; auto-update vẫn thuộc GĐ6 (§11) như GĐ4.
- NFR-08 "API key lưu bằng Windows Credential Manager (DPAPI); không
  ghi key vào log; chỉ kết nối HTTPS/WSS" — code đúng thiết kế;
  **chưa biên dịch được Rust trên VM** nên phần keyring chờ CI (§6.1).
- TC-13 (quét mã nguồn/log/DB tìm API key dạng rõ) — **pass** (§3.6).

## 5. Trạng thái web artifact `goldpulse-desktop`

- Artifact đã được cập nhật lên giao diện GĐ5 (**v4, live**) bằng
  `artifact.edit` (port nguyên cấu trúc + mã nguồn `apps/desktop/src`).
  **Kiểm chứng bởi builder: audit đạt (không lỗi console, không request
  ngoài — egress 0); lái thử trực tiếp bằng probe:** FirstRunModal liệt
  kê đủ 4 nhóm key còn thiếu + nút Mở Cài đặt; màn Cài đặt hiện banner
  "Bản demo trên web — các ô nhập bị vô hiệu hóa, không nhập/lưu key
  thật ở đây" và toàn bộ ô key/nút Lưu/nút Kiểm tra kết nối đều
  DISABLED, trạng thái "Chưa nhập"; dialog tạo cảnh báo hiện khối SL/TP
  tính thật từ demo (SL 3670.40 • TP 3698.91 • ATR(14) 6.34 — chỉ tham
  khảo) và tạo cảnh báo thành công; tab Cảnh báo hiện mục Preset chiến
  lược (preset mẫu + Áp dụng/Xuất .json/Nhập preset) và mục Thống kê với
  trạng thái rỗng trung thực; Backtest chạy qua UI cho kết quả + nút Tải
  CSV (preset đầy đủ cho 0 lệnh trên ngày demo — khớp kỳ vọng ADR-0018);
  chạy module backtest đã port trực tiếp với rule 3 điều kiện cho 50
  lệnh, win rate 32%, PF 0,926, max DD 33,68, PRE/CONFIRM 232/232, CSV
  chứa dòng disclaimer. Module stats/sltp/preset-io kiểm chứng số học
  trực tiếp trên code artifact. Key Twelve Data của người dùng không
  xuất hiện trong source đã ship. Lưu ý audit: một div cuộn ngang ở bề
  rộng điện thoại (hàng điều khiển terminal có từ các giai đoạn trước,
  verdict mobile layout vẫn pass, không thuộc phạm vi GĐ5).

## 6. Việc chưa làm / làm khác + lý do

### 6.1 Chưa làm (chuyển GĐ sau hoặc cần máy thật / CI / người dùng)

1. **Rust chưa biên dịch trên VM này (không có cargo):** crate
   `keyring` 3.x + 6 Tauri command (`credential_backend/get/set/
delete/has`, `set_tray_alert_count`) trong `main.rs` chỉ được đọc
   code, chưa biên dịch — **CI Windows kiểm chứng** (tiền lệ GĐ4:
   plugin notification cũng hạ cánh chưa biên dịch rồi CI xanh).
   Sau push, kiểm tra: nhập key Twelve Data thật → đèn vàng live
   xanh + nến M1 về; nhập bot token + chatId thật → "Kiểm tra kết
   nối" Telegram OK; đổi số cảnh báo đang chạy → menu tray cập nhật.
2. **FR-16 "% đúng hướng sau N nến" chưa tính** (quyết định có chủ
   đích, ADR-0017 §5): cần giá đóng của N nến sau thời điểm cảnh báo
   — không suy ra được từ nhật ký entry. Backtest cho hướng đi qua
   PnL trade nhưng chưa có chỉ số per-alert nối vào `AlertStats`.
3. **Backtest chưa nối dữ liệu live** (chỉ demo 1 ngày XAUUSD M1);
   chưa chọn nguồn dữ liệu cho backtest; chưa phí giao dịch/trượt
   giá; chưa thoát theo rule ngược (chỉ 1 rule/đợt); chưa thoát khi
   tín hiệu bị hủy (CANCEL); max drawdown tính theo giá đóng (chưa
   tính trong nến); một đợt chạy 1 ngày M1 mất ~1 s.
4. **FR-20 mới làm phần API key:** múi giờ, giao diện tối/sáng và các
   mục cài đặt khác chưa làm. Chuỗi lý do cổng/kiểm tra kết nối hiện
   chỉ tiếng Việt (cả khi UI tiếng Anh).
5. **Chưa có nút "Thử trên 30 ngày qua"** trong dialog tạo cảnh báo
   như mục 9 gợi ý (chỉ có màn Backtest riêng).
6. **Đã có .msi GĐ5** (run #46307073499, 3.055.627 byte) — code Rust keyring + tray command đã biên dịch được trên CI Windows.
7. UI mới chưa kiểm chứng bằng tay trên app chạy (xem §5).
8. Kết nối thật với Twelve Data/Telegram chưa thử (cần key thật của
   người dùng + mạng) — xem §6.4.

### 6.2 Làm khác tài liệu (đã ghi ADR)

1. **FR-11 tách thành 2 loại file** (ADR-0019): preset **quy tắc**
   và template **chart** (layout + cell + chỉ báo) xuất/nhập riêng,
   thay vì 1 preset gồm cả chỉ báo lẫn quy tắc. Lý do: tái dùng cơ
   chế template GĐ3 (`goldpulse.templates.v1`); một "chiến lược" đầy
   đủ = 1 template chart + 1 preset quy tắc. File chiến lược gộp là
   việc mở nếu sản phẩm yêu cầu. Preset mẫu dùng key thật
   `ema-cloud.fast` (không phải `emaCloud.fast` như mục 8) — kế thừa
   ADR-0012.
2. **Preset v1 từ chối file v0/v2** (chưa có migrator); trường thừa
   ngoài schema được bỏ qua.
3. **Xuất/nhập file dùng Blob + `<input type=file>`** của webview
   (chạy được cả Tauri lẫn web artifact); chưa dùng dialog file
   native của Tauri.
4. **OANDA accountID + Telegram chatId** chỉ là định danh nhưng vẫn
   lưu trong Credential Manager (cùng chỗ, khỏi thêm 1 backend),
   hiển thị đủ để đối chiếu.
5. **CoinGecko check yêu cầu nhập key trước** dù provider chạy được
   keyless — theo đúng quy tắc "chỉ gọi mạng khi đã nhập key".
6. **JS bundle 652 kB** (GĐ4 ~568 kB) — Vite cảnh báo chunk > 500 kB;
   chưa tách chunk (code-splitting là việc mở).
7. **Tuyên bố "29 test nhóm B"** không khớp trực tiếp (thực tế 21
   test trong file nhóm B; xem §3.5) — không ảnh hưởng tổng suite
   592/592.

### 6.3 Cảnh báo / rủi ro còn lại

- **Flaky do tải CPU:** 2 test nhạy thời gian (series.test.ts:234
  ngưỡng 50 ms; ai-backtest.test.ts:164 timeout 5 s) đã fail 1 lần
  dưới tải rồi pass khi chạy sạch (§3.2). Trên máy CI chậm có thể
  fail thoáng qua — chạy lại là qua, không phải lỗi sản phẩm.
- **Demo là random walk mẫu, 1 ngày quá ngắn** để kết luận về preset:
  preset "Xu hướng + Động lượng" cho 0 lệnh trong ngày demo là trung
  thực (RSI cross gần như không xảy ra), không phải lỗi runner —
  đừng "sửa" số liệu cho đẹp.
- **Số liệu thống kê reset khi khởi động lại app** (log chưa persist
  xuống SQLite — SQLite thuộc GĐ6 theo ADR-0009); tỷ lệ gửi theo kênh
  chỉ đúng khi bảng rule hiện tại còn đúng rule đã kích hoạt.
- **Weekend filler / nến thiếu:** backtest loại nến `missing` trước
  khi chạy; dữ liệu demo không phải giá thật.
- **Telegram alerts vẫn cần bot token + chatId thật** mới bật được
  (xem §6.4); kênh Telegram trong preset mặc định vẫn cấu hình sẵn
  nhưng Dispatcher chỉ gửi khi có credential.

### 6.4 Nhắc người dùng (nhập key để lấy dữ liệu live / bật Telegram)

Nhập key ở màn **Cài đặt** trong app (mở từ TopBar "Cài đặt") — **không
gửi key qua chat, không hard-code**. Key lưu vào Windows Credential
Manager (DPAPI), chỉ lộ 4 ký tự cuối trên màn hình.

### 6.5 Key còn thiếu để lấy dữ liệu live / bật Telegram

| Key                         | Dùng cho                                         | Trạng thái                                                                            |
| --------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------- |
| **Twelve Data**             | Vàng live (XAUUSD) + training AI theo vàng       | **Người dùng đã có** — chờ nhập vào app ở màn Cài đặt (key không lưu trong repo/chat) |
| AllTick                     | Nguồn vàng/forex dự phòng + cross-check đa nguồn | Chưa có                                                                               |
| OANDA (token + accountID)   | Nguồn vàng/forex, pricing stream                 | Chưa có                                                                               |
| MarketAux                   | Tin tức (market context)                         | Chưa có                                                                               |
| FRED                        | Dữ liệu vĩ mô (vd. DGS10)                        | Chưa có                                                                               |
| goldApi.dev                 | Giá spot XAU/USD                                 | Chưa có                                                                               |
| CoinGecko Demo              | Giá crypto (cross-check)                         | Chưa có                                                                               |
| Telegram bot token + chatId | Kênh cảnh báo Telegram                           | Chưa có                                                                               |

Sau khi nhập key Twelve Data: đèn vàng live chuyển xanh, nến M1 về,
cổng "Kiểm tra kết nối" tốn 1 credit/lần bấm. Các key còn lại nhập khi
cần dùng từng nguồn — app vẫn chạy đầy đủ ở chế độ Demo khi chưa có key.
