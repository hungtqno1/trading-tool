# Biên bản bàn giao — Giai đoạn 4 (GĐ4): Rule & Alert Engine + Dispatcher + Tray

Ngày: 2026-11-29 · Dự án: GoldPulse Desktop · Tài liệu thiết kế: §5, §8,
§11–§12 (GĐ4: FR-12–15 + FR-21), TC-04 đến TC-11 · Người nhận bàn giao:
điều phối viên / người dùng

> **Biên bản này do agent kiểm chứng độc lập viết.** Mọi số liệu ở mục 3
> đều do agent tự chạy lại trên cây làm việc (không lấy từ báo cáo của
> các nhóm). Thay đổi GĐ4 đã được commit/push sau khi kiểm chứng xong
> (xem mục 1); hai lỗi CI gặp sau push và cách sửa ghi ở mục 1 và 6.1.
>
> **v1.0 CHỈ phân tích + cảnh báo, KHÔNG đặt lệnh thật.** Mọi thông báo
> cảnh báo mang dòng "Không phải khuyến nghị đầu tư."

## 1. Link repo + commit

- Repo: https://github.com/hungtqno1/trading-tool.git — nhánh `main`
- Commit mã nguồn GĐ4: local `7f1b7f1` → remote `95f9131`; sửa timeout test TC-10: local `4a06177` → remote `3c6133f`; sửa feature tray-icon: local `037d3dd` → remote **`69d77d2`** (remote main hiện tại).
- **Trạng thái: ĐÃ PUSH.** Toàn bộ thay đổi GĐ4 (50 file, +6793/−31 dòng) đã lên main.
- Trạng thái CI: chạy "Windows build" **#46285483443 — success** (head `69d77d2`, ~6 phút, https://github.com/hungtqno1/trading-tool/actions/runs/46285483443). Artifact `goldpulse-desktop-msi` **3.014.701 byte**, id 15319837541, tạo 16:47:39Z 29/11/2026, chưa hết hạn — tải được từ trang run. Hai lần chạy trước fail và đã sửa: #46280852437 fail ở test TC-10 ngắt mạng (timeout 5015ms > mặc định 5s — sửa bằng timeout 30s cho test đó, commit `4a06177`); #46282177581 fail ở bước Build Tauri (lỗi E0432 `tauri::tray` — module tray bị gate sau feature `tray-icon` mà Cargo.toml chưa bật — sửa bằng `features = ["tray-icon"]`, commit `037d3dd`). Sau 2 lần sửa, test 477/477 + build Tauri đều xanh ở #46285483443.

## 2. Hướng dẫn build / cài đặt

### Chạy trên máy phát triển (Windows / macOS / Linux)

```bash
git clone https://github.com/hungtqno1/trading-tool.git
cd trading-tool
# pnpm không có sẵn trên PATH của VM này — dùng pnpm qua npx (pnpm 10.34.9)
pnpm install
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
pnpm tauri:dev
```

### Cài đặt từ .msi (Windows 10/11 64-bit)

- Tải artifact `goldpulse-desktop-msi` từ lần chạy CI "Windows build"
  **#46285483443** (Actions → run → Artifacts): **3.014.701 byte**,
  id 15319837541, tạo 16:47:39Z 29/11/2026. Đây là bản .msi đầu tiên
  biên dịch thành công code Rust tray + plugin notification (xem mục 6.1).
- Chạy file `.msi`, mở app: mặc định chế độ **Demo** với dữ liệu mẫu —
  không cần key. Lần đầu mở app: màn hình chào mừng liệt kê key còn
  thiếu (xem mục 6.5), chọn nguồn Demo/Live, có thể áp preset mẫu
  (Xu hướng + Động lượng).
- **Chưa ký mã (code signing):** bước ký trong CI vẫn là placeholder
  (`if: false`, chưa có chứng chỉ) — Windows có thể hiện cảnh báo
  SmartScreen khi cài; bấm "More info" → "Run anyway". Chứng chỉ ký là
  việc của GĐ6.

## 3. Báo cáo test tự động (agent kiểm chứng tự đo)

Chạy ngày 2026-11-29 trên VM (Node v24.22.1, vitest 3.2.4), trên cây làm
việc chưa commit (head `e6cdef4`):

| Hạng mục                                      | Kết quả (tự đo)                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Test (lần 1, coverage)                        | **477/477 pass, 67 file, 0 fail**                                                                                                                                                                                                                                                                                                                                                                                                        |
| Test (lần 2, không coverage)                  | **477/477 pass, 67 file, 0 fail** — không bắt được test flaky; không có fail/timeout ở lần nào (xem 3.2)                                                                                                                                                                                                                                                                                                                                 |
| Coverage (dòng)                               | **97,16% tổng** (ngưỡng NFR-10: ≥ 80% — đạt)                                                                                                                                                                                                                                                                                                                                                                                             |
| Coverage (nhánh / hàm)                        | 87,72% / 96,91% (ngưỡng 70% / 80% — đạt)                                                                                                                                                                                                                                                                                                                                                                                                 |
| TypeScript strict                             | sạch (root + `apps/desktop`, 0 lỗi)                                                                                                                                                                                                                                                                                                                                                                                                      |
| ESLint                                        | sạch (0 lỗi, 0 cảnh báo)                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Prettier                                      | sạch ("All matched files use Prettier code style!") — 6 file ADR-0016 ghi còn fail đã được điều phối viên format (8 file)                                                                                                                                                                                                                                                                                                                |
| Vite build (desktop, chạy từ `apps/desktop/`) | thành công (`dist/` — JS **568,38 kB**, gzip 181,01 kB; có cảnh báo chunk > 500 kB, đã có từ GĐ3 — xem mục 6.4)                                                                                                                                                                                                                                                                                                                          |
| pnpm lockfile                                 | `npx -y pnpm@10.34.9 install --frozen-lockfile --lockfile-only` **pass**; lockfile **không đổi** sau lệnh → đồng bộ với `package.json`. `pnpm-lock.yaml` đã chứa `@goldpulse/alerts: link:../../packages/alerts` và `@tauri-apps/plugin-notification@2.8.1` (+ `@tauri-apps/api@2.13.0`). Lưu ý: `pnpm install` không có cờ `--dry-run` (báo `Unknown option`) nên dùng `--lockfile-only` thay thế — không cài đặt thật, không sửa file. |

### 3.1 Kết quả từng test case (đọc test + chạy riêng từng file)

| TC    | Nội dung kiểm chứng                                                                   | Kết quả  | Bằng chứng tự chạy                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----- | ------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-04 | Pre lúc còn ~87s + Confirm ≤ 2s sau đóng nến                                          | **PASS** | `engine.test.ts` 8/8. Rule `rsi > 60` thỏa lúc nến M5 còn 90s → PRE lúc còn **87s** (`firedAt` = mở nến + 213.000 ms, `remainingSec` = 87), CONFIRM đúng lúc đóng nến (+0s ≤ 2s), 0 CANCEL.                                                                                                                                                                                                                                                                                                                                            |
| TC-05 | Pre + Cancel, không Confirm                                                           | **PASS** | `engine.test.ts` 8/8. 1 PRE + 1 CANCEL (note `"Đã hủy"`), 0 CONFIRM, trạng thái COOLDOWN.                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| TC-06 | Nhấp nháy < 3s → 0 cảnh báo                                                           | **PASS** | `engine.test.ts` 8/8. Điều kiện chỉ thỏa 2 tick / 2 giây → 0 PRE/CONFIRM/CANCEL, log trống, trạng thái IDLE.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| TC-07 | M1 lead time 60 → 30 + thông báo giải thích                                           | **PASS** | `engine.test.ts` 8/8 + `state-machine.test.ts`. PRE lúc còn 42s (< 60s yêu cầu), note chứa `"Lead time hiệu dụng 30s cho khung M1 (yêu cầu 60s)"`, `effectiveLeadTimeSec` = 30, `requestedLeadTimeSec` = 60.                                                                                                                                                                                                                                                                                                                           |
| TC-08 | Cooldown: 2 tín hiệu cùng rule trong cooldown → chỉ gửi 1                             | **PASS** | `dispatcher.test.ts` 8/8. PRE lần 2 trong 60s trả `[]`, sender chỉ gọi 1 lần; CONFIRM cùng rule vẫn gửi được (stage khác khóa khác); sau 60.001 ms gửi lại được.                                                                                                                                                                                                                                                                                                                                                                       |
| TC-09 | Telegram lỗi mạng → retry thành công; 401 không retry; chưa cấu hình → không gọi mạng | **PASS** | `telegram.test.ts` 7/7. Lỗi mạng 2 lần rồi thành công (3 lần gọi fetch, `ok: true`); HTTP 500 rồi thành công; 500 kéo dài → `retryable: true` sau đúng 1 + `maxRetries` lần gọi; 401 → không retry (1 lần gọi); chưa cấu hình (store `null` hoặc token/chatId rỗng) → 0 lần gọi mạng. `dispatcher.test.ts` cũng assert telegram chưa cấu hình bị bỏ qua, không tính delivered.                                                                                                                                                         |
| TC-10 | Ngắt mạng + nến thiếu dữ liệu → không bắn cảnh báo sai                                | **PASS** | `engine-gating.test.ts` 5/5 + `market-data-hub.test.ts` (nửa Hub). Nửa cảnh báo: ngắt mạng giữa phiên → tick lúc provider vừa down bị gate chặn, reset lặng về IDLE (không CANCEL giả); nối lại thì ARMED lại, PRE lại trên cùng nến, 1 CONFIRM đúng lúc đóng. Nến M5 chứa phút `missing` → đóng lặng, không CONFIRM/CANCEL, báo lại bình thường ở nến sau. Nửa Hub: mất mạng 3 phút rồi vá gap khi nối lại (`candle:patched`) — chạy trong `market-data-hub.test.ts`, gộp chung 36/36 với `memory-replay.test.ts` + `replay.test.ts`. |
| TC-11 | Vàng cuối tuần đóng cửa → 0 cảnh báo                                                  | **PASS** | `engine-gating.test.ts` 5/5. XAUUSD thứ Bảy: `alertsPaused` = true, điều kiện thỏa nhưng 0 PRE/CONFIRM/CANCEL, log trống. Đối chứng: BTCUSDT cùng khung giờ thứ Bảy vẫn PRE + CONFIRM bình thường (crypto không đóng cửa).                                                                                                                                                                                                                                                                                                             |

Chạy riêng từng file (độc lập với lần chạy full):

| File                                                                                                                                   | Kết quả |
| -------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `packages/alerts/src/engine.test.ts`                                                                                                   | 8/8     |
| `packages/alerts/src/engine-gating.test.ts`                                                                                            | 5/5     |
| `packages/alerts/src/dispatcher.test.ts`                                                                                               | 8/8     |
| `packages/alerts/src/telegram.test.ts`                                                                                                 | 7/7     |
| `packages/alerts/src/evaluator.test.ts`                                                                                                | 27/27   |
| `packages/alerts/src/presets.test.ts`                                                                                                  | 8/8     |
| `apps/desktop/src/engine/alert-runtime.test.ts`                                                                                        | 1/1     |
| `apps/desktop/src/engine/alert-wiring.test.ts`                                                                                         | 1/1     |
| `packages/core/src/market-data-hub.test.ts` + `packages/providers/src/memory-replay.test.ts` + `packages/providers/src/replay.test.ts` | 36/36   |

### 3.2 Ghi chú về test flaky

- Nhóm tích hợp từng thấy `alert-runtime.test.ts` timeout 1 lần dưới
  tải (ADR-0016) và đã thêm timeout 30s cho test đó. Agent kiểm chứng
  chạy full suite **2 lần liên tiếp: cả 2 lần đều 477/477, không có
  fail/timeout** — flaky không tái hiện trong 2 lần chạy này, nhưng 2
  lần chạy không chứng minh được đã hết hẳn; nếu CI tải nặng vẫn timeout
  thì xem lại ngân sách thời gian của test này.

### 3.3 Ba tuyên bố tích hợp — kiểm chứng độc lập

1. **(a) Preset BUY "Xu hướng + Động lượng" PRE rồi CONFIRM được trên
   replay — ĐÚNG.** `engine.test.ts` (chạy riêng 8/8): preset BUY PRE
   lúc còn 87s (`firedAt` = mở nến + 213.000 ms, `remainingSec` = 87)
   rồi CONFIRM đúng lúc đóng nến 12:05:00, 0 CANCEL, trạng thái
   COOLDOWN; log có `symbol: "XAUUSD"`, `side: "BUY"`. Ngữ nghĩa giao
   cắt "giữ trong nến" (`docs/gd4-rule-spec.md` mục 3.2a) được kiểm
   chứng thêm ở `evaluator.test.ts` 27/27 (cross giữ trong nến / không
   rò sang nến sau / thiếu nến trước thì chỉ còn đường tick).
2. **(b) Cảnh báo bắn được trên demo replay (ohlcTicks trải
   +0/+15/+30/+45s) — ĐÚNG.** `alert-runtime.test.ts` (chạy riêng 1/1):
   rule giá M1 PRE → CONFIRM trên demo replay, rule M9 cũng PRE →
   CONFIRM ở lúc đóng nến M9; tắt rule → IDLE, đếm về 0; log có
   symbol/side. Giới hạn cũ ở ADR-0015 mục 7 (1 tick/nến thì chỉ lên
   ARMED) đã hết hiệu lực sau khi `MemoryReplayProvider` trải thời gian
   4 tick ohlcTicks và desktop bật `ohlcTicks: true`.
3. **(c) Barrel `packages/alerts/src/index.ts` export đủ module và
   không module nào import `node:fs` — ĐÚNG.** Barrel export đủ 9
   module: types, state-machine, rules, evaluator, presets, engine,
   log, dispatcher, telegram; không export `test-harness.ts` (chỉ dùng
   cho test). Grep toàn `packages/alerts/src/`: không có import
   `node:fs`/`fs` thật nào (2 dòng nhắc `node:fs` chỉ nằm trong comment
   của `index.ts`); không còn deep import `@goldpulse/alerts/src/*`
   nào trong `apps/desktop/src/`. `vite build` xanh xác nhận barrel an
   toàn cho build browser.

### 3.4 An toàn secret (kiểm chứng độc lập trên toàn bộ diff)

- Grep toàn bộ `git diff` (23 file sửa) + file mới theo pattern chung
  (`apikey`, `botToken`, `secret`, `password`, `bearer`…): **không
  thấy credential thật nào**.
- File duy nhất match pattern "token" là `telegram.test.ts` với token
  giả rõ ràng `"123456:ABC-DEF"` / chatId `"987654321"` — placeholder
  cho test, không phải token thật.
- Đã đọc `packages/alerts/src/telegram.ts`: token + chatId không
  hard-code, không ghi file/log — chỉ lấy từ
  `TelegramCredentialStore` và đi trong bộ nhớ tới
  `api.telegram.org` (NFR-08). Store tạm ở desktop
  (`apps/desktop/src/engine/engine.ts:268`) trả `null` → Telegram tắt,
  không gọi mạng.
- **Key Twelve Data của người dùng KHÔNG xuất hiện ở đâu trong repo,
  diff, log hay biên bản** (đúng như yêu cầu: key này không lưu ở đâu).
  Không copy giá trị key nào vào báo cáo này.

## 4. Việc đã làm

### 4.1 Phạm vi FR-12–15 + §5, §8 (đã xong)

- **FR-12 — Rule tạo cảnh báo:** `AlertRule` có `name` (bắt buộc),
  `enabled` (mặc định `true`), `projected?`; `RuleStore` in-memory
  (CRUD + validate + `toJSON()`/`fromJSON()`, `list()`/`get()` trả bản
  sao); preset mẫu "Xu hướng + Động lượng" (BUY/SELL, 4 điều kiện:
  EMA nhanh/chậm + SuperTrend + RSI cắt MA + ADX > 20, SL 1.5×ATR /
  TP 3×ATR) và `createPriceRule` (cảnh báo giá).
- **FR-13 — Evaluator:** toán tử `>` `<` `>=` `<=` `==`, `crossAbove`/
  `crossBelow`, `enterZone`/`exitZone`; proximity và projected là OR
  với điều kiện, thứ tự ưu tiên kind `conditions` > `proximity` >
  `projected`; dự phóng mang nhãn bắt buộc "Dự phóng — độ tin cậy
  thấp"; giao cắt "giữ trong nến" (mục 3.2a) để preset cross CONFIRM
  được lúc đóng nến.
- **FR-14 — Alert Engine + máy trạng thái:** IDLE → ARMED → PRE_ALERT
  → CONFIRMED/CANCELLED → COOLDOWN → IDLE; ổn định theo timestamp tick
  (≥ `stabilitySec` VÀ ≥ 3 tick trong cùng 1 nến); PRE chỉ khi còn lại
  ≥ lead time hiệu dụng; cooldown đếm theo nến đóng; gate chặn khi
  paused / chưa có dữ liệu thật / không tin cậy / nến thiếu dữ liệu
  (`gapFilled` được coi là có dữ liệu thật); `isDataReliable` sửa theo
  ghi chú GD1 (symbol chưa `start()` → `false`).
- **FR-15 — Dispatcher + Telegram:** 4 kênh popup/sound/toast/telegram;
  cooldown 60s theo rule + stage (PRE và CONFIRM không chặn nhau);
  chỉ tính kênh gửi thành công thật là delivered; Telegram retry lỗi
  tạm thời (mạng/5xx, tối đa 3 lần, backoff hàm mũ), 401 không retry,
  chưa cấu hình thì không gọi mạng; mọi text kết thúc bằng
  "Không phải khuyến nghị đầu tư."
- **FR-21 + tray (GĐ4 chỉ làm tray + thông báo):** system tray Tauri 2
  core (menu "Hiển thị / Ẩn", "Cảnh báo đang chạy: N", "Thoát"); đóng
  cửa sổ thì ẩn xuống tray; toast Windows đã nối plugin
  `tauri-plugin-notification` 2.8.1 (import tĩnh, chỉ gọi khi chạy
  Tauri thật, xin quyền trước khi gửi). **Auto-update thuộc GĐ6 (§11),
  không làm ở GĐ4** — không có code updater nào trong cây làm việc.
- **UI desktop:** dialog tạo cảnh báo (Alt+A / nút chuông, dùng preset
  thật, giá con trỏ đã nối từ `ChartCell`); tab Alerts (rule thật,
  trạng thái máy, bật/tắt, xóa, log có symbol/side, toggle âm thanh,
  ghi chú Telegram tắt); StatusBar đếm cảnh báo đang chạy thật
  (rule bật + máy ở ARMED/PRE_ALERT); dialog hiển thị lead time hiệu
  dụng (TC-07).
- **Log cảnh báo:** `AlertLog` chung engine + dispatcher; entry có
  `symbol`/`side` (điền lúc `fire()`); `markDelivered` ghi đúng kênh
  đã gửi thật.

### 4.2 Tài liệu

- Đặc tả thực hiện: `docs/gd4-rule-spec.md`
- ADR mới: `docs/adr/0012-gd4-rule-engine.md` (nhóm A),
  `docs/adr/0013-gd4-alert-engine.md` (nhóm B),
  `docs/adr/0014-gd4-dispatcher-telegram.md` (nhóm C),
  `docs/adr/0015-gd4-tray-ui.md` (nhóm D),
  `docs/adr/0016-gd4-tich-hop.md` (tích hợp)

### 4.3 Đối chiếu tài liệu ↔ code (agent kiểm chứng tự đọc)

Không phát hiện mâu thuẫn mới giữa ADR/spec và code. Các độ lệch đã
ghi trong ADR được xác nhận đúng với code:

| #   | Tài liệu viết                                          | Thực tế trong code                                                                                   | Trạng thái                                                                     |
| --- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 1   | `emaCloud.fast` / `emaCloud.slow` (mục 8, JSON mẫu)    | defId thật là `ema-cloud` (`registry.ts:51`, output `fast`/`slow`)                                   | Preset dùng key thật `ema-cloud.fast`/`ema-cloud.slow` — đã xác nhận bằng grep |
| 2   | `"proximity": { "zone": "orderBlock.buy" }` (JSON mẫu) | order-block thật chỉ có `buyTop`/`buyBottom`/`sellTop`/`sellBottom`, không có `buy`                  | Preset **bỏ** proximity — đã xác nhận bằng grep                                |
| 3   | Toán tử `turnUp`, `turnDown` liệt kê ở mục 8           | `AlertOperator` không gồm hai toán tử này                                                            | Không implement (ADR-0012) — đã xác nhận bằng grep                             |
| 4   | Cooldown diễn tả bằng "1 nến" (`cooldownBars`)         | Dispatcher cooldown theo ms (60.000 ms ≈ 1 nến M1); engine chịu trách nhiệm đổi `cooldownBars` ra ms | Đã ghi ở ADR-0014; cần xác nhận ở tích hợp (xem mục 6.3)                       |
| 5   | Toast Windows (§5)                                     | Plugin đã cài + nối (mục 4.1) nhưng Rust chưa biên dịch                                              | Chờ CI Windows (xem mục 6.1)                                                   |
| 6   | Auto-update (§11)                                      | Không có code updater                                                                                | Thuộc GĐ6, đúng phạm vi                                                        |

## 5. Trạng thái web artifact `goldpulse-desktop`

- Artifact đã được cập nhật lên giao diện cảnh báo GĐ4 (live) bằng
  `artifact.edit` (port nguyên cấu trúc + mã nguồn `apps/desktop/src`).
  **Kiểm chứng bởi builder: audit đạt (không lỗi console, không request
  ngoài); lái thử trực tiếp:** nút chuông mở dialog preset "Cảnh báo
  giá" với giá điền sẵn và ghi chú fallback giá tick (đúng thiết kế khi
  chưa di chuột qua chart); tạo cảnh báo giá XAUUSD BUY M9 → tab Cảnh
  báo hiện "1 Đang chạy", trạng thái Sớm, popup trong app kèm
  "Không phải khuyến nghị đầu tư.", log ghi kênh đã gửi thật (popup,
  sound — toast/telegram không bị tính là đã gửi), thanh trạng thái hiện
  "Cảnh báo đang chạy: 1"; chờ tiếp: log có mục "Xác nhận" — luồng
  PRE → CONFIRM chạy thật trên demo, rule chuyển COOLDOWN ("Nghỉ") và
  bộ đếm về 0; các lần bắn sau trong 60 giây giờ thật hiện "—" ở cột
  kênh do cooldown chống spam 60s của Dispatcher (đúng TC-08 khi demo
  chạy nhanh hơn giờ thật). Nút Cảnh báo trên thanh trên mở dialog
  preset "Xu hướng + Động lượng — MUA" kèm tóm tắt 4 điều kiện và gợi ý
  SL/TP tham khảo; ở khung M1 hiện dòng "Khung ≤ M2: lead time tự giảm
  còn 30 giây (TC-07)". Chưa lái thử được phím Alt+A bằng probe (không
  gửi được tổ hợp phím) — Alt+A gọi cùng hàm mở dialog như nút chuông
  đã kiểm chứng, mã port nguyên từ monorepo (477 test pass). Lưu ý
  audit: một div TopBar cuộn ngang ở bề rộng điện thoại (hành vi có từ
  GĐ3, không thuộc phạm vi thay đổi bố cục lần này).

## 6. Việc chưa làm / làm khác + lý do

### 6.1 Chưa làm (chuyển GĐ sau hoặc cần máy thật / CI / người dùng)

1. **Rust (tray + plugin notification) ĐÃ biên dịch thành công trên CI
   Windows** (chạy #46285483443, bước Build Tauri xanh): `main.rs`
   (tray `MenuItemBuilder` / `TrayIconBuilder`,
   `.plugin(tauri_plugin_notification::init())`), `Cargo.toml`
   (`tauri-plugin-notification = "2"`, `tauri` với feature
   `tray-icon`) và quyền `notification:default` trong
   `capabilities/default.json` đều biên dịch được. Lần chạy trước
   #46282177581 từng fail với E0432 (`tauri::tray` chưa bật feature
   `tray-icon`) — đã sửa ở commit `037d3dd`. Toast chỉ được coi là
   thật sau khi test tay trên Windows thật (CI chỉ chứng minh biên
   dịch được).
2. **Toast chưa kiểm chứng trên Windows thật:** xem (1). Trong Node/
   test, sender toast throw → Dispatcher không tính là delivered
   (không làm giả đã gửi) — đúng thiết kế.
3. **Số cảnh báo trên menu tray là số lúc mở app:** mục
   "Cảnh báo đang chạy: N" hiển thị số lúc mở app (0 khi mới mở).
   Frontend chưa gọi được lệnh Rust để cập nhật số này khi đang chạy
   (cần `@tauri-apps/api` + Tauri command `set_tray_alert_count(n)`).
   Không làm giả số liệu — để cho nhịp sau.
4. **Telegram tắt (cần bot token + chatId ở màn Cài đặt GĐ5):** xem
   mục 6.5. Chưa nhập thì kênh Telegram ở trạng thái tắt, các kênh
   còn lại vẫn chạy.
5. **Test TC-10/TC-11 trên Windows thật:** thuộc phần người dùng (cài
   .msi, mở cửa sổ) — như mọi giai đoạn trước.

### 6.2 Làm khác tài liệu (đã ghi ADR)

- Giao cắt "giữ trong nến" (spec mục 3.2a + ADR-0016): cross đúng khi
  `left > right` hiện tại VÀ (prev tick ở phía bên kia HOẶC giá trị
  commit của nến đã đóng trước ở phía bên kia). Không đổi ngữ nghĩa
  ổn định 3s/3 tick, không đổi hành vi TC-04/05/06/07/10.
- Lệch `ohlcTicks` giữa `MemoryReplayProvider` (trải +0/+15/+30/+45s)
  và `ReplayProvider` (cùng ts) — đã xác nhận bằng grep + test 36/36;
  thống nhất sau nếu cần.
- `AlertLogEntry` thêm `symbol?`/`side?` (tùy chọn để tương thích log
  cũ đã persist); engine ghi 2 trường này lúc `fire()`.
- Alt+A dùng giá con trỏ: `ChartCell` gọi `setLastCrosshairPrice`
  trong handler crosshair (ưu tiên giá tại tọa độ Y, fallback giá nến
  dưới con trỏ / giá tick mới nhất); dialog giữ fallback giá tick khi
  chưa di chuột qua chart. Không có test render ChartCell để assert
  trực tiếp handler — chỉ kiểm chứng bằng test hiện có + `vite build`
  xanh.
- Dispatcher cooldown theo ms thay vì theo số nến (ADR-0014 mục 2);
  engine đổi `cooldownBars` ra `cooldownMs` khi tạo dispatcher — cần
  xác nhận ở tích hợp (xem mục 6.3).
- `AlertValuesProvider.refresh()` lúc đóng nến tính trên mảng nến đã
  gồm nến mới nên snapshot đóng nến ở desktop là xấp xỉ; engine ưu
  tiên snapshot update cuối của nến đó nên mốc "nến trước" vẫn đúng
  trong luồng `pumpAlertsFor` thông thường (ADR-0016 mục 1).

### 6.3 Cảnh báo / rủi ro còn lại

- **PRE trùng trên cùng nến sau khi gate reset** (ADR-0013 mục 4):
  ngắt mạng giữa phiên làm PRE bắn 2 lần trên cùng 1 nến (chỉ 1
  CONFIRM, không CANCEL giả). Dispatcher cooldown 60s/rule+stage
  (TC-08) chặn gửi trùng ở tầng gửi tin; nếu cần, GĐ sau có thể gộp
  PRE theo `barTs` ngay trong engine.
- **Test `alert-runtime.test.ts` từng timeout 1 lần dưới tải**
  (ADR-0016): đã thêm timeout 30s cho test đó; agent kiểm chứng chạy
  full suite 2 lần đều 477/477 không timeout — nhưng 2 lần chạy không
  chứng minh đã hết hẳn (xem mục 3.2).
- **Test TC-10 ngắt mạng từng timeout trên CI** (chạy #46280852437,
  476/477): replay thật 480 tick ở 5ms/tick + cửa sổ ngắt 60ms, dưới
  tải CI setInterval trôi nên vượt timeout mặc định 5s (5015ms). Đã
  thêm timeout 30s cho test đó (commit `4a06177`, theo tiền lệ
  alert-runtime) — chạy #46285483443 xanh 477/477.
- **Ngắt 30 giây không tự tạo được nến thiếu** (ADR-0013): một khoảng
  trống 30s không bao giờ bỏ qua trọn một phút M1 (cần ≥ 60s không
  tick), nên test TC-10 kết hợp cửa sổ provider-down (60 ms
  wall-clock đại diện 30s) với bước nhảy thời gian 90s trong fixture
  để thực sự tạo nến M1 `missing`.
- **Chunk JS ~568 kB:** Vite cảnh báo chunk vượt 500 kB (đã có từ
  GĐ3, tăng từ ~522 kB lên ~568 kB). Không chặn build/chạy; có thể
  tách chunk ở GĐ6.
- **Độ trễ dispatcher trên replay demo:** cooldown gửi tin 60 giây
  tính theo wall-clock `Date.now()` — trên replay demo chạy nhanh hơn
  thời gian thật thì đây là giới hạn đã biết (ADR-0015 mục 4).
- **Chưa kiểm chứng trên dữ liệu thật / Windows:** toàn bộ test chạy
  bằng `MemoryReplayProvider` + `MarketDataHub` trong Node; chưa chạy
  engine với provider thật hay trên app desktop.

### 6.4 Nhắc người dùng (theo dặn 2026-11-29 15:55)

Khi hoàn thiện GĐ4, nhắc người dùng **cài key để lấy dữ liệu live**
(xem 6.5). Màn chào mừng lần đầu mở app cũng đã liệt kê các key này.

### 6.5 Key còn thiếu để lấy dữ liệu live / bật Telegram

| Key / tài khoản                 | Dùng cho                                           | Ghi chú                                                                                                                                                                                                             |
| ------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Twelve Data**                 | Vàng live (XAUUSD/XAGUSD) + huấn luyện AI cho vàng | **Người dùng đã có key này — chờ nhập vào app ở màn Cài đặt GĐ5.** Free: 8 credit/phút, 800/ngày, chỉ dev/test; full WebSocket từ gói Pro. Key không lưu ở đâu trong repo (đã kiểm chứng mục 3.4).                  |
| **AllTick**                     | Nguồn giá phụ (đa nguồn)                           | Free không có tick realtime (chỉ giá mới nhất + K-line 7 ngày)                                                                                                                                                      |
| **OANDA**                       | Nguồn giá phụ (đa nguồn)                           | Cần tài khoản + token + accountID                                                                                                                                                                                   |
| **MarketAux**                   | Tin tức (market-context)                           | Free tier                                                                                                                                                                                                           |
| **FRED**                        | Dữ liệu vĩ mô (market-context)                     | Free tier                                                                                                                                                                                                           |
| **goldApi.dev**                 | Giá vàng tham chiếu (đa nguồn)                     | Free tier                                                                                                                                                                                                           |
| **CoinGecko Demo**              | Giá coin tham chiếu (đa nguồn)                     | Free tier (Demo API key)                                                                                                                                                                                            |
| **Telegram bot token + chatId** | Kênh Telegram (FR-15)                              | Tạo bot qua @BotFather lấy token, nhắn cho bot rồi lấy chatId (vd. qua `getUpdates`), nhập ở màn Cài đặt GĐ5 — app lưu vào Windows Credential Manager, không lưu dạng rõ (NFR-08). Chưa nhập thì kênh Telegram tắt. |

- **Không bịa key, không hard-code key.** Key sẽ nhập ở màn Cài đặt
  (GĐ5, theo NFR-08: lưu Windows Credential Manager/DPAPI).
- Cho tới khi có key: vàng live hiện trạng thái nguồn đỏ + ghi chú
  "Chưa có key Twelve Data — vàng chưa lấy được dữ liệu live"; coin live
  chạy được qua Binance (không cần key, public).
