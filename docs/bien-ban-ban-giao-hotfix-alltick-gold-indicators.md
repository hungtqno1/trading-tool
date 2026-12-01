# Biên bản bàn giao — Hotfix #3: mã vàng AllTick GOLD + đường tick xóa đường chỉ báo

Ngày: 2026-11-30. Nhánh: `hotfix/alltick-gold-indicators` (từ `afcc13c` = main `0f0dd28`). ADR: `docs/adr/0034-hotfix-alltick-gold-tick-indicators.md`.

## 1. Vấn đề (Founder báo 22:03, bản hotfix #2)

1. AllTick "Kiểm tra kết nối" báo đỏ — "Máy chủ nhà cung cấp lỗi (HTTP 604)".
2. Thêm chỉ báo không vẽ lên chart (vào danh sách nhưng không vẽ; X không thêm gì, backdrop thì vẽ; vẽ được một lúc tự biến mất).

GD8 TẠM DỪNG trong lúc làm hotfix này (nhánh `v2-gd8-paper-execution` ở commit `c050be7`, không động vào).

## 2. Nguyên nhân + sửa

### Bug 1 — AllTick 604 (2 lỗi riêng biệt)

- **Sai mã mặc định:** `DEFAULT_CODES` trong `packages/providers/src/alltick.ts` để `XAUUSD: "XAUUSD"`; mã vàng đúng trên AllTick là `GOLD` (xác minh live 30/11: ret 200, giá 3666.83; `XAUUSD` trả ret 604 "code unauthorized"). Đổi mặc định thành `"GOLD"`, giữ cơ chế `symbolCodes` override (tài khoản dùng `XAUUSD` thì truyền `{ XAUUSD: "XAUUSD" }`). `checkAllTick` tự dùng GOLD qua `serverTime()`.
- **Báo lỗi sai bản chất:** 604 là mã `ret` riêng của AllTick, không phải HTTP status, nhưng `describeError` (`apps/desktop/src/settings/connectionCheck.ts`) xếp mọi mã `>= 500` vào "Máy chủ nhà cung cấp lỗi" — 604 rơi vào nhánh đó. Thêm nhánh `604` TRƯỚC `>= 500`: "Mã giao dịch chưa được phép trên AllTick (604 — code unauthorized) — kiểm tra mã symbol hoặc quyền tài khoản". Rà lại toàn bộ `describeError`: thêm nhánh `400/404` (yêu cầu không hợp lệ), giữ `401/403` (key), `429`, `>= 500` (lỗi máy chủ thật), timeout, lỗi mạng/CORS.
- Lỗi 604 chứng tỏ đường Rust `http_fetch` của hotfix #2 HOẠT ĐỘNG (request đã tới server).
- Đã rà các check khác (FRED `DGS10`, MarketAux `GOLD`, Twelve Data, goldApi.dev, CoinGecko, Telegram, OANDA): endpoint và mã đều đúng, đều qua Rust `http_fetch` — không sửa.
- Mã bạc `XAGUSD` CHƯA xác minh live — giữ nguyên, cần kiểm tra riêng.

### Bug 2 — Đường tick xóa đường chỉ báo (`apps/desktop/src/components/ChartCell.tsx`)

- **Nguyên nhân duy nhất giải thích cả 3 triệu chứng:** effect vẽ có đường structural (vẽ đủ điểm) và đường tick (chỉ điểm mới 1–2 điểm). Điều kiện cũ `points[0].time <= lastProcessed` nhận nhầm điểm chạy (cùng mốc với điểm cuối đã xử lý) thành "engine reset" → `setData` chỉ 1 điểm, xóa toàn bộ đường ngay sau tick đầu tiên. Cùng lỗi cho cả overlay (SMA) và pane (RSI) và nhánh order-block.
- **Đã loại trừ bằng tái hiện Node:** `engine.advance` không throw (RSI 14/SMA 20, 5000 nến); `toLineData` không rỗng (SMA >4900/5000 điểm có giá trị); pane có chiều cao inline 140, effect tạo pane chạy trước effect vẽ.
- **Sửa:** tách quyết định thành hàm pure `tickNeedsReload(firstPointTime, lastProcessedTime, lastSeriesTime)` và đổi thành so sánh nghiêm ngặt `<` — chỉ reload khi điểm mới bắt đầu TRƯỚC điểm đã xử lý (engine reset thật, lúc đó `advance()` trả toàn bộ chuỗi). Điểm chạy / nến mới đóng → `update()` từng điểm. Nhánh order-block dùng chung hàm.

### Addendum 01/12/2026 — Checkbox Telegram không tick được (Founder báo 09:29, gộp vào PR #3)

- **Nguyên nhân (đã xác minh bằng đọc code):** `AlertDialog.tsx` hardcode checkbox Telegram `checked={false} disabled` (dòng ~519–523), không có state `chTelegram` (chỉ có `chPopup`/`chSound`/`chToast`), `collectChannels()` không bao giờ push `"telegram"`. Nhãn lặp "Telegram — Chưa cấu hình Telegram…". Settings đã có 2 trường token/chatId, engine + Dispatcher đã hỗ trợ Telegram — chỉ thiếu phần nối trong dialog. Founder chưa nhập token/chatId vào app KHÔNG phải nguyên nhân (nhập rồi checkbox vẫn khóa).
- **Sửa:** hàm pure mới `checkTelegramConfigured(store)` dùng đúng adapter `createTelegramCredentialStore` của engine — chỉ bật checkbox khi CẢ bot token VÀ chatId đều có (khác rỗng); kiểm tra lại mỗi lần mở dialog; lỗi đọc store → coi như chưa cấu hình. Thêm state `chTelegram` (mặc định `false`, opt-in) + hàm pure `buildAlertChannels({popup, sound, toast, telegram})`, `collectChannels()` ủy quyền cho nó. Nhãn gọn: đã cấu hình → "Telegram"; chưa → câu trong từ điển `alert.telegramOff`, không thêm key i18n mới.
- **Test đỏ → xanh:** 12 test mới (`alert-dialog-telegram.test.ts`) — đỏ trước sửa (12/12 fail), xanh sau sửa: cấu hình đủ/thiếu từng trường/xóa sau khi đủ/store lỗi; gom kênh; rule preset BUY mang kênh telegram khi tick, không mang khi không tick.

## 3. File đổi (8 file + ADR)

| File                                                           | Đổi                                                                                                                                                                     |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/providers/src/alltick.ts`                            | `DEFAULT_CODES.XAUUSD` → `"GOLD"` + cập nhật comment                                                                                                                    |
| `packages/providers/src/alltick.test.ts`                       | Cập nhật 3 test (serverTime/history/subscribe → GOLD), test override ghi đè về XAUUSD, thêm test ret 604                                                                |
| `apps/desktop/src/settings/connectionCheck.ts`                 | `describeError`: nhánh 604 trước `>= 500`, nhánh 400/404; addendum 01/12: `checkFred` thêm `limit=1` + `sort_order=desc`                                                |
| `apps/desktop/src/settings/connectionCheck.test.ts`            | Thêm 3 test: check gửi GOLD, 604 báo "chưa được phép" (không báo lỗi máy chủ), HTTP 500 vẫn báo lỗi máy chủ; addendum 01/12: +1 test FRED `limit=1` + `sort_order=desc` |
| `apps/desktop/src/components/ChartCell.tsx`                    | Hàm mới `tickNeedsReload` (`<` nghiêm ngặt), đường tick + order-block dùng chung                                                                                        |
| `apps/desktop/src/components/chartcell-indicator-draw.test.ts` | MỚI — 9 test: engine RSI/SMA 5000 nến, tick path, warmup, `tickNeedsReload`, chuỗi structural → tick giữ đủ 5000 điểm                                                   |
| `apps/desktop/src/components/AlertDialog.tsx`                  | Addendum 01/12 (Telegram): `checkTelegramConfigured` + `buildAlertChannels` + state `chTelegram`/`telegramConfigured`, checkbox bật khi đủ token+chatId, nhãn gọn       |
| `apps/desktop/src/components/alert-dialog-telegram.test.ts`    | MỚI (addendum 01/12) — 12 test: cấu hình đủ/thiếu từng trường, gom kênh, rule mang kênh telegram khi tick                                                               |
| `docs/adr/0034-hotfix-alltick-gold-tick-indicators.md`         | ADR mới + addendum 01/12 (§6: FRED `limit=1`, client FRED thật chưa nối vào app; §7: checkbox Telegram)                                                                 |

## 4. Kiểm chứng (chạy trên nhánh hotfix)

- Test toàn bộ: **781/781 pass, 104/104 file** (trước hotfix: 768/768, 103 file; +13 test mới).
- Test đỏ → xanh: Bug 2 — với `<=` cũ, 2 test tick đỏ; với `<`, 9/9 xanh. Bug 1 — 4 test GOLD đỏ trước sửa (serverTime/history/subscribe/check-GOLD), xanh sau sửa.
- Coverage: Lines **97.41%** | Statements 97.41% | Branches **88.28%** | Functions 97.23%.
- Typecheck pass, ESLint (file hotfix) pass, Prettier (file hotfix) pass, Vite build desktop pass (4.18s).
- Prettier `--check .` vẫn fail 26 file — toàn nội dung PR #2 có sẵn trên main, không file hotfix nào; CI không có bước prettier.

**Addendum 01/12/2026 (FRED `limit=1`, gộp vào PR #3):** test toàn bộ **782/782 pass, 104/104 file** (+1 test mới); coverage Lines **97.41%** | Statements 97.41% | Branches **88.26%** | Functions 97.23% (đo lại bởi parent); typecheck (root + desktop) pass, ESLint (file đổi) pass, Prettier (file đổi) pass, Vite build desktop pass. 1 lần chạy full suite có 1 test flaky ở `series.test.ts` (`advance 1 nến mới nhanh`) — cùng test flaky đã gặp khi kiểm chứng hotfix #3; chạy lại 782/782 pass; addendum không động vào `packages/indicators`.

**Addendum 01/12/2026 (Telegram checkbox, gộp vào PR #3 sau khi CI của addendum FRED xanh):** test toàn bộ **794/794 pass, 105/105 file** (+12 test mới, +1 file); coverage Lines **97.41%** | Statements 97.41% | Branches **88.26%** | Functions 97.23%; typecheck (root + desktop) pass, ESLint (file đổi) pass, Prettier (file đổi) pass, Vite build desktop pass (7.26s). 1 lỗi typecheck ở test mới (`kind` không có trong interface `CredentialStore`) đã sửa + chạy lại xanh. Không có test flaky ở lần chạy này.

## 5. Kiểm tay Founder cần làm trên .msi mới (xem ADR-0034 §5)

1. AllTick "Kiểm tra kết nối" → OK (hết 604).
2. FRED "Kiểm tra kết nối" → OK (addendum 01/12: check chỉ xin 1 quan sát mới nhất — đây là mục kiểm tay chính của addendum).
3. "Thêm" RSI 14 → vẽ NGAY lên pane; "Thêm" SMA 20 → vẽ NGAY lên chart chính.
4. Bấm X / bấm ra ngoài → chỉ đóng panel, không thêm gì.
5. Để chart chạy qua ít nhất 1 nến M1 mới → RSI + SMA vẫn còn, không tự biến mất.
6. Telegram (addendum 01/12): nhập bot token + chatId ở Cài đặt (nếu chưa nhập) → mở dialog tạo cảnh báo → checkbox Telegram phải BẬT ĐƯỢC → tick Telegram → "Tạo cảnh báo" → rule mới có kênh telegram. Chưa nhập key thì checkbox vẫn khóa + gợi ý nhập ở Cài đặt — đó là hành vi đúng.

## 6. Giới hạn / chưa kiểm chứng

- AllTick + RSI/SMA đã xác minh OK trên .msi hotfix #3 (Founder 09:14); chỉ còn FRED cần kiểm lại trên .msi mới từ CI của PR #3.
- `XAGUSD` trên AllTick chưa xác minh live.
- Tái hiện Bug 2 bằng test Node (engine + quyết định tick), không render React thật trên máy này — kiểm tay mục 3–5 ở §5 là bước xác nhận cuối.
- Addendum FRED: check FRED chưa xác minh bằng chạy thật (cần .msi mới từ CI của PR #3 + key FRED thật của Founder); client FRED thật (`fred.ts`) chưa nối vào app — lỗi xin không giới hạn là tiềm ẩn đã biết, quyết sau khi có màn hình dùng nó (xem ADR-0034 §6).
- Addendum Telegram: test ở tầng logic (vitest chạy node, không render React) — phần render checkbox do Founder kiểm tay (§5 mục 6). Gửi Telegram thật chưa test end-to-end (cần token + chatId thật trong Settings + rule kích hoạt thật); Dispatcher + TelegramChannel đã có test riêng ở `alert-wiring.test.ts`. Founder chưa nhập bot token + chatId vào Settings của app — sau sửa này checkbox chỉ bật khi nhập cả 2.
