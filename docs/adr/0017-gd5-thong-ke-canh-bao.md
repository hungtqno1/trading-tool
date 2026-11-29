# ADR-0017: Thống kê cảnh báo (GĐ5, FR-16)

- **Ngày:** 2026-11-30
- **Nhóm:** A — FR-16 (Nhật ký & thống kê cảnh báo), Giai đoạn 5
- **Trạng thái:** Đã triển khai, test 14/14 pass
- **Liên quan:** FR-16 (doc §8, §11), ADR-0013 (Alert Engine), ADR-0014
  (Dispatcher + Telegram), `packages/alerts/src/log.ts` (AlertLog, GĐ4),
  `packages/alerts/src/dispatcher.ts` (markDelivered, GĐ4)

## Bối cảnh

FR-16 yêu cầu: "Nhật ký cảnh báo và thống kê: số tín hiệu, % bị hủy,
% đúng hướng sau N nến" (P1). GĐ4 đã có nhật ký (`AlertLog`,
`AlertLogEntry` mở rộng `AlertEvent`, có `symbol`/`side` denormalize)
và Dispatcher 4 kênh (popup/sound/toast/telegram, cooldown 60s) ghi
kênh đã gửi thật qua `markDelivered`. GĐ5 nhóm A chỉ làm phần thống kê
trên nhật ký đã ghi — không làm backtest, không chạm code nhóm khác
(backtest, presets, Settings, tray).

## Quyết định

### 1. Module thuần `packages/alerts/src/stats.ts`

`computeAlertStats(entries, rules?)` là hàm thuần: nhận mảng
`AlertLogEntry`, trả object `AlertStats`. Không import React/Tauri,
chạy được trong Node, test được bằng Vitest không cần browser.
Không đọc dữ liệu nến, không gọi mạng, không ước lượng.

### 2. Định nghĩa các chỉ số

| Chỉ số                         | Định nghĩa                                   |
| ------------------------------ | -------------------------------------------- |
| Tổng tín hiệu                  | `entries.length`                             |
| Số theo stage                  | Đếm `PRE` / `CONFIRM` / `CANCEL`             |
| % hủy                          | `CANCEL / PRE × 100`                         |
| % xác nhận                     | `CONFIRM / PRE × 100`                        |
| Tỷ lệ gửi theo kênh            | `delivered / attempted × 100` theo từng kênh |
| Theo rule / symbol / timeframe | Đếm + số theo stage trong từng nhóm          |

- **Mẫu số của % hủy / % xác nhận là số PRE, không phải tổng entry.**
  Mỗi chu kỳ cảnh báo bắt đầu bằng 1 PRE rồi mới CONFIRM hoặc
  CANCEL, nên PRE là tập hợp các tín hiệu có thể bị hủy/xác nhận.
  PRE + CONFIRM + CANCEL không nhất thiết bằng nhau (cooldown, hết
  phiên giữa chừng, rule bị xóa) — vì vậy % hủy + % xác nhận có thể
  khác 100%.
- **Tỷ lệ % làm tròn 1 chữ số thập phân** (vd. 66,7%). Mẫu số = 0
  thì tỷ lệ là `null` (UI hiện "—"), không bịa 0%.
- **Tỷ lệ gửi chỉ tính kênh `markDelivered` thật.** Tử số = số event
  có kênh đó trong `deliveredChannels` (Dispatcher GĐ4 chỉ ghi kênh
  gửi thành công thật; kênh không có sender hoặc gửi lỗi không được
  tính). Mẫu số = số event mà rule của nó cấu hình kênh đó
  (`rule.channels`). Kênh delivered nhưng rule không cấu hình (rule
  đã đổi/xóa sau khi gửi) vẫn đếm vào tử số để không mất dữ liệu,
  không đếm vào mẫu số.
- **Bảng rule không bắt buộc.** Không có `rules` thì tên rule mặc
  định là `ruleId`, tỷ lệ gửi = `null` (không xác định được mẫu số),
  nhưng số lượng vẫn đếm đúng. Entry cũ thiếu `symbol`/`timeframe`
  thì fallback về rule; không có cả rule thì nhóm `"unknown"`.

### 3. Denormalize `timeframe` vào `AlertLogEntry`

`AlertLogEntry` thêm trường tùy chọn `timeframe`, engine ghi cùng lúc
với `symbol`/`side` (tiền lệ GĐ4). Lý do: thống kê theo khung cần
khung của từng entry mà không tra rule; entry cũ không có trường này
thì stats fallback về rule (xem §2). Thay đổi cộng thêm, tương thích
ngược — không đổi chữ ký hàm nào của GĐ4.

### 4. Giao diện: section trong tab Cảnh báo của RightPanel

Chọn **section "Thống kê cảnh báo" trong tab Cảnh báo**
(`AlertsTab`, `apps/desktop/src/components/RightPanel.tsx`) thay vì
tab mới hay dialog riêng — ít xung đột nhất: không sửa `store.ts`
(không thêm `RightTab`), không sửa `App.tsx`. Hiển thị 4 bảng
(theo rule, theo kênh, theo mã, theo khung) + dòng tổng quan, số liệu
lấy trực tiếp từ `computeAlertStats(alertLog, rules)` trong store.
Nhãn tiếng Việt + i18n tiếng Anh (`apps/desktop/src/i18n.ts`,
key `alert.stats*`).

### 5. "% đúng hướng sau N nến" KHÔNG làm trong module này

FR-16 còn yêu cầu "% đúng hướng sau N nến". Chỉ số này cần giá đóng
cửa của N nến sau thời điểm cảnh báo kích hoạt — tức cần dữ liệu nến
lịch sử, không suy ra được từ nhật ký entry. Vì vậy:

- `stats.ts` **không tính** chỉ số này (không bịa, không ước lượng).
- UI ghi rõ dòng chú thích: "% đúng hướng sau N nến chưa tính ở đây
  — cần dữ liệu nến, xem Backtest (GĐ5)."
- Chỉ số này thuộc về nhóm backtest (FR-18, GĐ5) khi có dữ liệu nến;
  khi đó có thể cộng thêm vào `AlertStats` mà không đổi API hiện tại.

## Giới hạn

- Thống kê chỉ đúng trên dữ liệu đã ghi trong phiên hiện tại
  (`alertLog` trong store, giới hạn `ALERT_LOG_MAX` của store; log
  chưa persist xuống SQLite — SQLite thuộc GĐ6 theo ADR-0009, nên
  thống kê reset khi khởi động lại app).
- Tỷ lệ gửi theo kênh chỉ đúng khi bảng rule hiện tại còn đúng rule
  đã kích hoạt; rule đã xóa/đổi kênh sau khi gửi thì mẫu số thiếu —
  tử số vẫn giữ (xem §2).
- Không tính % đúng hướng sau N nến (xem §5).
- v1.0 chỉ phân tích + cảnh báo, không đặt lệnh thật. Mọi thông báo
  trong tab Cảnh báo mang dòng "Không phải khuyến nghị đầu tư."

## Kiểm tra

- `vitest run packages/alerts/src/stats.test.ts`: **14/14 pass**
  (đếm theo rule/stage, % hủy/% xác nhận, tỷ lệ gửi theo kênh,
  tách theo symbol/timeframe, fallback entry cũ, tính thuần,
  tích hợp AlertLog thật + ReplayHarness với dữ liệu nến replay
  TC-04/TC-05).
- `tsc --noEmit` root + `apps/desktop`: pass (xem báo cáo nhóm A).
- `prettier` cho các file đã sửa: pass.

## File thay đổi (nhóm A)

- Tạo `packages/alerts/src/stats.ts`, `packages/alerts/src/stats.test.ts`
- Tạo `docs/adr/0017-gd5-thong-ke-canh-bao.md` (file này)
- Sửa `packages/alerts/src/log.ts` (thêm `timeframe?` vào `AlertLogEntry`)
- Sửa `packages/alerts/src/engine.ts` (ghi `timeframe` khi tạo entry)
- Sửa `packages/alerts/src/index.ts` (export `stats.ts`)
- Sửa `apps/desktop/src/components/RightPanel.tsx` (thêm `AlertStatsView`
  - section thống kê trong `AlertsTab`)
- Sửa `apps/desktop/src/i18n.ts` (key `alert.stats*`, vi + en)
- Sửa `apps/desktop/src/chrome.css` (class `.gp-stats*`)
