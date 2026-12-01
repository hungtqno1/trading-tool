# ADR-0034 — Hotfix #3: mã vàng AllTick GOLD + đường tick không được xóa đường chỉ báo

Ngày: 2026-11-30. Trạng thái: đã triển khai trên nhánh `hotfix/alltick-gold-indicators`, chờ CI Windows + kiểm tay của Founder trên bản Windows thật. Addendum 01/12/2026 (§6): sửa check FRED (`limit=1`) gộp vào cùng nhánh / PR #3, chưa merge. Addendum 01/12/2026 (§7): sửa checkbox Telegram trong dialog tạo cảnh báo, gộp vào cùng nhánh / PR #3 sau khi CI của addendum FRED xanh, chưa merge.

## 1. Vấn đề (báo từ Founder, bản hotfix #2, 22:03)

1. **AllTick "Kiểm tra kết nối" báo đỏ** — "Máy chủ nhà cung cấp lỗi (HTTP 604) — thử lại sau".
2. **Thêm chỉ báo không vẽ lên chart** — bấm "Thêm" thì chỉ báo có vào danh sách nhưng không vẽ; bấm X thì không thêm gì, bấm ra ngoài (backdrop) thì chỉ báo lại vẽ lên chart; vẽ được một lúc thì tự biến mất.

## 2. Bug 1 — AllTick 604: sai mã vàng, không phải lỗi máy chủ

Luồng kiểm tra: `checkAllTick` → `provider.serverTime()` → `latestQuotes(["XAUUSD"])` → `toCode` → `"XAUUSD"`. AllTick trả `ret 604 "code unauthorized"` cho `XAUUSD`; mã `GOLD` trả `ret 200` (parent xác minh live 30/11: giá 3666.83).

Hai lỗi riêng biệt:

- **Sai mã mặc định:** `DEFAULT_CODES` trong `packages/providers/src/alltick.ts` để `XAUUSD: "XAUUSD"`. Mã vàng đúng trên AllTick là `GOLD`.
- **Báo lỗi sai bản chất:** 604 là mã `ret` riêng của AllTick (không phải HTTP status), nhưng `describeError` trong `connectionCheck.ts` xếp mọi mã `>= 500` vào "Máy chủ nhà cung cấp lỗi" — 604 > 500 nên rơi vào nhánh đó. Lỗi 604 còn chứng tỏ đường Rust `http_fetch` của hotfix #2 HOẠT ĐỘNG (request đã tới server — CORS đã sửa xong).

### Quyết định

- `DEFAULT_CODES.XAUUSD` đổi thành `"GOLD"`. Cơ chế `symbolCodes` override giữ nguyên — tài khoản nào dùng `XAUUSD` thì truyền `{ XAUUSD: "XAUUSD" }`. `checkAllTick` tự dùng GOLD theo (qua `serverTime()`), không đổi thêm code.
- `describeError`: thêm nhánh `604` TRƯỚC nhánh `>= 500` — "Mã giao dịch chưa được phép trên AllTick (604 — code unauthorized) — kiểm tra mã symbol hoặc quyền tài khoản". Đồng thời rà lại toàn bộ `describeError`: thêm nhánh `400/404` ("Yêu cầu không hợp lệ — kiểm tra lại tham số"), giữ nguyên `401/403` (key), `429` (giới hạn tần suất), `>= 500` (lỗi máy chủ thật), timeout và lỗi mạng/CORS.
- Mã bạc `XAGUSD` CHƯA xác minh live — giữ nguyên, cần kiểm tra riêng (ghi trong comment code).

### Đã rà các check kết nối khác (FRED, MarketAux, Twelve Data, goldApi.dev, CoinGecko, Telegram, OANDA)

Đọc code từng check, đối chiếu với client gốc trong `packages/market-context` (FRED `DGS10` + `/series/observations`, MarketAux `symbols=GOLD`): endpoint và mã đều đúng, đều đi qua Rust `http_fetch` sau hotfix #2. Không có bằng chứng sai ở các check này nên không sửa. Founder kiểm lại FRED trên bản .msi mới.

> Addendum 01/12/2026: đoạn rà soát trên chỉ kết luận **endpoint/mã đúng** — lỗi FRED nằm ở **kích thước phản hồi**, không phải endpoint (xem §6). Founder báo FRED vẫn lỗi trên .msi hotfix #3 (09:07).

## 3. Bug 2 — Đường tick xóa đường chỉ báo (`ChartCell.tsx`)

### Triệu chứng giải thích được bằng một nguyên nhân duy nhất

- "Thêm" → vào danh sách nhưng không vẽ: nhánh structural vẽ đủ 5000 điểm, tick đầu tiên ngay sau đó xóa về 1 điểm.
- Vẽ được một lúc rồi tự biến mất: tick/nến mới về kích hoạt đường tick, đường bị xóa.
- X đóng / backdrop "thêm": cả hai đều chỉ gọi `closeLibrary` (đọc code `IndicatorLibrary.tsx`) — không đường nào thêm chỉ báo. Chênh lệch là do thời điểm: bấm "Thêm" lần nữa làm structural vẽ lại, nhìn thấy đường ngay lúc bấm backdrop; X bấm lúc đường đã bị tick xóa. Không có lỗi ở handler đóng panel.

### Nguyên nhân (đọc code + tái hiện bằng test)

Effect vẽ chỉ báo trong `ChartCell.tsx` có hai đường:

- **Structural** (đổi chỉ báo/params/mã/khung): `engine.advance(candles)` trên engine mới → `setData` toàn bộ điểm.
- **Tick** (chỉ nến đổi): `engine.advance(candles)` chỉ trả điểm MỚI (1–2 điểm: nến chay cập nhật / nến vừa đóng + nến chạy mới). Điều kiện cũ để "nap lai toan bo" là:

```ts
const reset = (points[0]?.time ?? Infinity) <= lastProcessed;
// ...
if (reset || firstTime <= lastTime) {
  series.setData(toLineData(points, out.key));
}
```

Điểm chạy có cùng mốc thời gian với điểm cuối đã xử lý (`T_last <= T_last` → đúng), nên **mọi tick bình thường đều bị nhận nhầm thành "engine reset"** và `setData` chỉ 1 điểm — xóa toàn bộ đường vừa vẽ. Cùng lỗi áp cho cả overlay (SMA) và pane (RSI) vì chung đường tick, và cho cả nhánh order-block (dùng chung biến `reset`).

Đã loại trừ bằng tái hiện Node (`chartcell-indicator-draw.test.ts`, 9 test):

- (a) `engine.advance` KHÔNG throw với RSI 14 / SMA 20 trên 5000 nến (và tick sau đó chỉ trả 2 điểm mới, đúng thiết kế).
- (c) `toLineData`/`toHistogramData` KHÔNG rỗng — SMA >4900/5000 điểm có giá trị, RSI value + ma >4900/5000, RSI trong [0, 100].
- (b) Pane không phải nguyên nhân: pane-wrap có chiều cao inline 140, effect tạo pane khai báo TRƯỚC effect vẽ, và lỗi xóa đường xảy ra chung cho cả overlay lẫn pane.

### Quyết định

Tách quyết định thành hàm pure xuất từ `ChartCell.tsx` và sửa thành so sánh nghiêm ngặt:

```ts
export function tickNeedsReload(
  firstPointTime: number,
  lastProcessedTime: number,
  lastSeriesTime: number,
): boolean {
  return firstPointTime < lastProcessedTime || firstPointTime < lastSeriesTime;
}
```

- Chỉ reload khi điểm mới bắt đầu TRƯỚC điểm đã xử lý / điểm cuối của series (engine reset thật do lịch sử bị patch — lúc đó `advance()` trả toàn bộ chuỗi nên `setData` an toàn).
- Điểm chạy (cùng mốc) hoặc nến mới đóng → `update()` từng điểm như đường `else` vốn có.
- Nhánh order-block dùng chung `tickNeedsReload` (truyền `lastProcessed` cho cả hai mốc).

Test đỏ → xanh đã kiểm chứng: với `<=` cũ, 2 test tick (điểm chạy, nến mới đóng) đỏ; với `<`, 9/9 xanh, gồm test chuỗi đầy đủ structural 5000 điểm → tick → series vẫn đủ 5000 điểm.

## 4. Kiểm chứng

- Test toàn bộ: **781/781 pass, 104/104 file** (trước hotfix: 768/768, 103 file; +13 test mới, +1 file).
- Coverage đo lại: Lines **97.41%** | Statements 97.41% | Branches **88.28%** | Functions 97.23%.
- Typecheck pass, ESLint (file hotfix) pass, Prettier (file hotfix) pass, Vite build desktop pass (4.18s).
- Prettier `--check .` vẫn fail 26 file — toàn nội dung PR #2 có sẵn trên main (`docs/ai-improvement-v2-*`, `ai2_*`, `fixtures/ai2_*`), không file hotfix nào; CI không có bước prettier nên không phải cổng.
- Chưa kiểm tay trên Windows thật — Founder kiểm theo §5 khi có .msi mới.

## 5. Kiểm tay Founder cần làm trên .msi mới

1. **AllTick:** Settings → "Kiểm tra kết nối" AllTick → phải báo OK (không còn 604). Nếu tài khoản dùng mã khác thì báo lại.
2. **FRED:** kiểm tra kết nối FRED → phải báo OK (đã sửa ở §6: check chỉ xin 1 quan sát mới nhất, không còn vượt 1 MB — đây là mục kiểm tay chính của addendum).
3. **Thêm chỉ báo:** mở Thư viện → bấm "Thêm" RSI 14 → phải VẼ NGAY lên pane (không cần bấm ra ngoài); bấm "Thêm" SMA 20 → phải VẼ NGAY lên chart chính.
4. **Đóng panel:** bấm X → chỉ đóng, không thêm gì; bấm ra ngoài → chỉ đóng, không thêm gì.
5. **Giữ đường sau tick:** để chart chạy qua ít nhất 1 nến M1 mới (1 phút) → RSI và SMA vẫn còn trên chart, không tự biến mất. Ghi lại sau bao lâu nếu vẫn mất.
6. **Telegram (addendum §7):** nhập bot token + chatId ở Cài đặt (nếu chưa nhập) → mở dialog tạo cảnh báo (Alt+A hoặc nút chuông) → checkbox Telegram phải BẬT ĐƯỢC (không còn khóa) → tick Telegram → bấm "Tạo cảnh báo" → rule mới phải có kênh telegram (xem trong danh sách rule / log gửi). Chưa nhập key thì checkbox vẫn khóa và hiện gợi ý nhập ở Cài đặt — đó là hành vi đúng, không phải lỗi.

## 6. Addendum (01/12/2026) — FRED check xin toàn bộ lịch sử DGS10, vượt 1 MB

### Vấn đề (Founder báo 09:07, trên .msi hotfix #3)

FRED "Kiểm tra kết nối" vẫn lỗi, thông báo chung **"Không kết nối được — kiểm tra mạng rồi thử lại"**, không có mã HTTP. Hai sửa kia của hotfix #3 (AllTick GOLD, chỉ báo) chưa rõ kết quả kiểm tay.

Xác nhận 09:14 cùng ngày: AllTick đã OK, RSI/SMA đã OK trên .msi hotfix #3 — chỉ còn FRED lỗi, đúng như chẩn đoán (chỉ còn mỗi FRED). Hai sửa kia đã được xác minh chạy thật trên máy Founder, không động vào nữa.

### Nguyên nhân (đọc code + test, khớp chẩn đoán của parent — không có nguyên nhân khác)

Chuỗi lỗi đầy đủ, mỗi mắt xích đều có bằng chứng code:

1. **`checkFred` xin toàn bộ lịch sử** — `apps/desktop/src/settings/connectionCheck.ts:171-191`: params chỉ có `series_id=DGS10`, `file_type=json`, `api_key`. **Không có `limit`, `sort_order`, hay cửa sổ thời gian.** DGS10 là lãi suất ngày, có từ 1962 → ~15.700 quan sát, ~1,8 MB JSON.
2. **Lệnh Rust từ chối body > 1 MB** — `apps/desktop/src-tauri/src/main.rs:233-234`: `HTTP_FETCH_MAX_BODY_BYTES = 1_048_576`; `main.rs:323-325`: body lớn hơn → `Err("http response too large")`.
3. **Lỗi Rust thành lỗi chung chung** — `apps/desktop/src/settings/tauriHttp.ts:109-111`: lỗi từ invoke "truyền thẳng lên trên" dưới dạng plain `Error` (không phải `HttpError`); `connectionCheck.ts:77-108` (`describeError`): plain `Error` không phải timeout → rơi vào nhánh cuối (dòng 107): `"Không kết nối được — kiểm tra mạng rồi thử lại"`. **Khớp đúng thông báo Founder thấy, không có mã HTTP.**

Đã loại trừ các nguyên nhân khác:

- **Key không sai:** đã xác minh live 30/11 (CPIAUCSL trả 200, giá trị 337.476).
- **Host có trong allowlist cả 3 chỗ:** CSP `tauri.conf.json:23`, `TAURI_HTTP_ALLOWED_HOSTS` (`tauriHttp.ts:44`), `HTTP_FETCH_ALLOWED_HOSTS` (`main.rs` — `"api.stlouisfed.org"`). URL check hợp lệ, query string không bị chặn.
- **Khác với lần xác minh key:** lần đó dùng CPIAUCSL (tháng, ~960 quan sát, ~110 KB — dưới 1 MB nên pass). DGS10 ngày (~1,8 MB) vượt ngưỡng nên fail. Cùng một key, cùng một đường Rust — chỉ khác kích thước phản hồi.

### Quyết định

- `checkFred` thêm `limit=1` + `sort_order=desc` (`connectionCheck.ts`): chỉ xin 1 quan sát mới nhất (~300 byte) — đủ chứng minh key chạy, không cần toàn bộ lịch sử cho một lần kiểm tra kết nối. Sửa này làm lệch check khỏi client gốc (`fred.ts` không có limit) một cách có chủ ý — check kết nối chỉ cần "key sống không", không cần dữ liệu.
- **Không sửa `describeError`:** nhánh chung chung cho lỗi Rust vẫn giữ nguyên (ngoài phạm vi; sau sửa này check FRED không còn đường nào chạm ngưỡng 1 MB nữa).
- **Không sửa client FRED thật** (`packages/market-context/src/fred.ts`): `fetchSeries(seriesId, from?, to?)` cũng không có `limit` — gọi không kèm `from`/`to` thì xin toàn bộ lịch sử, cùng lỗi tiềm ẩn khi đi qua đường Rust. NHƯNG client này **hiện chưa nối vào app desktop** (grep toàn repo: `FredMacroContextSource` chỉ được định nghĩa/export, không nơi nào khởi tạo ngoài test; `getMacroSeries` không có caller; `MarketContext` không được khởi tạo trong `apps/desktop/src`; news pause GD8 dùng FxMacroData, không dùng FRED). Vì chưa có nhu cầu hiển thị nào, không cắt dữ liệu mà màn hình tương lai có thể cần. **Ghi nhận là lỗi tiềm ẩn đã biết:** khi nối client FRED vào app, phải truyền cửa sổ thời gian hẹp (`from`/`to`) hoặc thêm `limit` — quyết sau khi có màn hình dùng nó (báo parent).

### Kiểm chứng

- Test đỏ → xanh: test mới `check FRED chỉ xin 1 quan sát mới nhất: limit=1 + sort_order=desc` (1 test, `connectionCheck.test.ts`) — đỏ trước sửa (thiếu `limit` ở URL), xanh sau sửa.
- Test toàn bộ: **782/782 pass, 104/104 file** (trước addendum: 781/781; +1 test mới). Coverage: Lines **97.41%** | Statements 97.41% | Branches **88.26%** | Functions 97.23%.
- Typecheck (root + desktop) pass, ESLint (file đổi) pass, Prettier (file đổi) pass, Vite build desktop pass.
- Lưu ý: 1 lần chạy full suite có 1 test flaky ở `series.test.ts` (`advance 1 nến mới nhanh`, đường tick live/demo) — cùng test flaky đã gặp khi kiểm chứng hotfix #3; chạy lại 782/782 pass; addendum này không động vào `packages/indicators`.
- Chưa xác minh bằng chạy thật — cần .msi mới từ CI của PR #3 + key FRED thật của Founder (xem §5 mục 2).

## 7. Addendum (01/12/2026) — Checkbox Telegram trong dialog tạo cảnh báo không tick được

### Vấn đề (Founder báo 09:29, trên .msi hotfix #3)

Checkbox Telegram trong hộp thoại tạo cảnh báo không tick được (kèm ảnh chụp). Founder chưa nhập bot token + chatId vào Settings của app (mới chỉ xác minh bot chạy được ngày 30/11) — nhưng đó KHÔNG phải nguyên nhân: checkbox bị khóa cứng trong code, nhập key rồi vẫn khóa.

### Nguyên nhân (đọc code, đã xác minh — không có nguyên nhân khác)

`apps/desktop/src/components/AlertDialog.tsx`, 3 lỗi cùng một chỗ:

1. **Checkbox hardcode khóa:** dòng ~519–523: `<input type="checkbox" checked={false} disabled />` — không có bất kỳ điều kiện kiểm tra đã cấu hình nào.
2. **Không có state:** chỉ có `chPopup`/`chSound`/`chToast` (dòng ~205–207), không có `chTelegram`.
3. **Không gom kênh:** `collectChannels()` (dòng ~279–281) chỉ push popup/sound/toast, không bao giờ push `"telegram"` — nên dù checkbox có bật được thì rule tạo ra cũng không có kênh telegram.
4. Nhãn lặp chữ: `"Telegram — Chưa cấu hình Telegram — nhập ở Cài đặt (GĐ5)"` — "Telegram" xuất hiện 2 lần (một phần do fallback trong code đã cũ; từ điển i18n `alert.telegramOff` đã có câu gọn "Telegram: nhập bot token + chatId ở Cài đặt").

Phần còn lại đã có sẵn, không thiếu: Settings đã có 2 trường `telegram-bot-token` + `telegram-chat-id` (`settingsLogic.ts:99,107,130`), engine đã có `TelegramChannel` lấy credential qua `createTelegramCredentialStore` (`engine.ts:310-312`), Dispatcher đã có sender telegram. Chỉ thiếu phần nối trong dialog.

### Quyết định

- **Điều kiện bật = điều kiện gửi được thật:** dialog dùng `checkTelegramConfigured(store)` — gọi `createTelegramCredentialStore(store).getCredentials()` (cùng adapter engine dùng) và chỉ bật khi trả về khác null, tức CẢ bot token VÀ chatId đều có và khác rỗng. Checkbox bật thì gửi được, khóa thì chắc chắn chưa cấu hình — không có trạng thái "bật nhưng gửi lỗi". Lỗi đọc store → coi như chưa cấu hình, không throw ra dialog.
- **Kiểm tra lại mỗi lần mở dialog** (trong effect reset form): người dùng có thể vừa nhập key ở Cài đặt rồi quay lại mở dialog — không cần khởi động lại app. Có hủy (cancelled flag) chống set state sau khi dialog đóng.
- **State `chTelegram` riêng** (mặc định `false` — kênh gửi ra ngoài phải opt-in rõ ràng, giống toast; popup/sound mặc định bật, telegram không) + `collectChannels()` ủy quyền cho hàm pure mới `buildAlertChannels({ popup, sound, toast, telegram })` — thứ tự cố định popup/sound/toast/telegram.
- **Nhãn gọn:** đã cấu hình → chỉ hiện "Telegram"; chưa cấu hình → hiện đúng câu trong từ điển `alert.telegramOff` ("Telegram: nhập bot token + chatId ở Cài đặt"), bỏ tiền tố "Telegram —" lặp. Không thêm key i18n mới.
- **Không đổi hành vi khác:** chưa cấu hình thì checkbox vẫn khóa + gợi ý — đó là hành vi đúng, không phải lỗi. Rule không tick kênh nào vẫn báo lỗi "Chọn ít nhất một kênh gửi" như cũ.

### Kiểm chứng

- Test đỏ → xanh: 12 test mới (`apps/desktop/src/components/alert-dialog-telegram.test.ts`) — đỏ trước sửa (helper chưa tồn tại, 12/12 fail), xanh sau sửa. Bao phủ: `checkTelegramConfigured` (chưa nhập / chỉ token / chỉ chatId / đủ cả 2 / xóa chatId sau khi đủ / store lỗi → false) + `buildAlertChannels` (rỗng / chỉ telegram / đủ 4 kênh đúng thứ tự / popup+telegram) + rule preset BUY mang kênh telegram khi tick và không mang khi không tick.
- Test toàn bộ: **794/794 pass, 105/105 file** (trước addendum: 782/782; +12 test mới, +1 file). Coverage: Lines **97.41%** | Statements 97.41% | Branches **88.26%** | Functions 97.23%.
- Typecheck (root + desktop) pass, ESLint (file đổi) pass, Prettier (file đổi) pass, Vite build desktop pass (7.26s).
- Lưu ý: test ở tầng logic (vitest chạy môi trường node, không có jsdom nên không render React) — phần render checkbox do Founder kiểm tay trên .msi mới (xem §5 mục 6). Gửi Telegram thật chưa test end-to-end (cần bot token + chatId thật của Founder trong Settings + rule kích hoạt thật); Dispatcher + TelegramChannel đã có test riêng ở `alert-wiring.test.ts` (telegram không cấu hình → không bao giờ delivered).
