# ADR-0048 — P1: dừng poller bạc khi 404 + giữ message lỗi API (D-54, D-55)

- **Ngày:** 2026-12-03
- **Người viết:** R4
- **Trạng thái:** Chấp nhận (R6 đã chốt D-54 + D-55; chờ R7 QC + R6 quyết merge)
- **Liên quan:** Thiết kế R3 `Thiet-ke-P1-Silver-404-R3.md`; điều tra `Dieu-tra-404-quote-XAGUSD-R3.md`; báo cáo M7 `Do-M7_2026-12-03.md`; D-5, D-33, D-42
- **Nền:** `origin/main` **79f6a3d** (PR #22 V11-4a đã merge). Baseline đo lại trên worktree trước khi code: **1346/1346, 159 file**.

## Bối cảnh

Probe P0 của R4 (03/12 ~07:27, đúng 2 credit) đã chứng minh H1: bạc (XAG/USD) hoàn toàn ngoài gói Basic của Twelve Data — cả `/quote` lẫn `/time_series` đều trả HTTP 404 với message "This symbol is available starting with the Grow or Venture plan. Consider upgrading now at https://twelvedata.com/pricing". Trên Basic, `pollSilver` (V11-3) rơi vào nhánh lỗi tạm thời → cooldown 30s rồi thử lại mỗi 180s, mãi mãi — 480 call lỗi/ngày, mỗi call tốn credit bucket phút, ledger ghi 0 (chỉ ghi khi thành công) nên ledger thiếu tới 480/ngày; giá bạc đứng yên, cảnh báo bạc tạm dừng sau ngưỡng stale 540s, nhưng không có gì hiện lên UI. Đồng thời `fetchJson` vứt body lỗi non-2xx nên M7 lần 3 đã mất `message` của 404 — chính bằng chứng quyết định lại không ghi được.

## Quyết định

### 1. 404 là lỗi dừng poller (D-54, R6 chốt)

- Mọi HTTP 404 từ `latestQuote("XAGUSD")` trong `pollSilver` → dừng poll bạc trong phiên (cờ mới `silverPollPlanError`, soi gương `silverPollKeyError`): không soi message (404 với symbol đã tồn tại nghĩa là "không có dữ liệu cho key này"), không set cooldown, không cập nhật `lastSilverPollAt`, log 1 dòng warn, `refreshSourceState("XAGUSD")`.
- Gate đầu `pollSilver`: `if (this.silverPollPlanError) return;` cạnh kiểm `silverPollKeyError`.
- `silverPollStoppedReason`: thứ tự plan-error → key-error → exceeded → cooldown → none (hai cờ loại trừ nhau trong thực tế, nhưng thứ tự xác định để cooldown cũ không che lý do dừng).
- View-model `stoppedReason` thêm `"plan-error"`; Decision Panel + ô trạng thái mã bạc hiện đúng câu R6 giao: "Bạc không có trong gói Basic — giá bạc đứng yên, cảnh báo bạc tạm dừng" (key `decision.silverPlanError`, vi + en, nguyên văn).
- `noteFor`: nhánh plan-error ngay sau nhánh key-error, **trước** `historyFailed` (nguyên nhân gốc thắng triệu chứng).
- Phục hồi: cờ chỉ sống trong bộ nhớ — khởi động lại app là thử lại; nhập lại key ở Cài đặt reset cả hai cờ (`refreshCredentialStatus` +1 dòng). Không nút thử lại riêng (soi gương key-error). Hướng dẫn khởi động lại nằm trong 2 guide (§1.4 thiết kế), không thêm vào note panel.
- Không đổi: ngưỡng stale bạc 540s, `preloadM1`/`historyFailed`, WS, ledger (không backfill — P1a đóng khe hở về sau), StrategyConfig.

### 2. `fetchJson` giữ lại `message` của body lỗi (D-55, R6 chốt)

- Chỉ ở điểm throw cuối: `readErrorMessage(res, status)` — đọc `message` từ body JSON (trim, cắt 300 ký tự); body không JSON / không message / message rỗng → chuỗi chung chung cũ. Không kèm URL/key.
- Đường retry + `onResponse` khi lỗi giữ nguyên (không đọc body ở các lần sẽ retry; `onResponse` chỉ gọi khi `res.ok`).
- Áp dụng cho mọi provider dùng `fetchJson` — mọi lỗi 4xx sau này đều chẩn đoán được, không riêng Twelve Data.

## File thay đổi

| File                                                       | Thay đổi                                                                                                                               |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/providers/src/base.ts`                           | P1b: `readErrorMessage` + dùng ở điểm throw cuối của `fetchJson`; cập nhật 1 dòng comment của `fetchJson`                              |
| `packages/providers/src/base.test.ts`                      | 7 test mới P1b (§4.2 thiết kế)                                                                                                         |
| `apps/desktop/src/engine/engine.ts`                        | P1a: cờ `silverPollPlanError` + gate + nhánh catch 404 + `silverPollStoppedReason` + `noteFor` + reset trong `refreshCredentialStatus` |
| `apps/desktop/src/engine/decision-panel-view.ts`           | Union `stoppedReason` += `"plan-error"`                                                                                                |
| `apps/desktop/src/components/DecisionPanel.tsx`            | Khối note khi `stoppedReason === "plan-error"`                                                                                         |
| `apps/desktop/src/i18n.ts`                                 | Key mới `decision.silverPlanError` (vi + en)                                                                                           |
| `apps/desktop/src/engine/engine-v11-3-poll-silver.test.ts` | 4 test mới P1a (§4.1 thiết kế)                                                                                                         |
| `docs/huong-dan-su-dung.md`                                | Đoạn giới hạn bạc gói Basic (§1.4 thiết kế)                                                                                            |
| `docs/user-guide.md`                                       | Đoạn tương tự, bản tiếng Anh (§1.4 thiết kế)                                                                                           |
| `docs/adr/0048-p1-silver-404-stop-polling.md`              | File này                                                                                                                               |
| `packages/market-context/src/marketaux.test.ts`            | Cập nhật 1 test 401 (xem Lệch #3 — ngoài §3, bắt buộc vì P1b đổi semantics của `HttpError.message`)                                    |

Không đụng: `twelvedata.ts`, `market-data-hub.ts`, `packages/alerts/*`, `packages/decision/*`, `packages/risk/*`, `packages/execution/*`, WS, ledger, StrategyConfig.

## Kiểm chứng

- `base.test.ts`: 13 → 20 test (+7 P1b), 0 hồi quy; test 404 cũ (body `{msg:"no"}`) pass không sửa; test `onResponse` cũ (dòng 143) pass không sửa.
- `engine-v11-3-poll-silver.test.ts`: 10 → 14 test (+4 P1a), 0 hồi quy; test 401 cũ và các test khác pass không sửa.
- Full suite trên worktree: **1357/1357** (baseline 1346 + 11 test mới), 159 file. Lần 1: 1356/1357 — chỉ fail test marketaux (xem Lệch #3); lần 2 sau khi cập nhật test đó: 1357/1357, 0 hồi quy.

## Lệch khỏi thiết kế

1. **§4.2, hàng 7 ("Message không kèm URL — mở rộng test cũ"):** làm thành test **mới** thay vì mở rộng test 404 cũ — để test cũ giữ nguyên không sửa (quy tắc "test cũ vẫn pass, không sửa" được ưu tiên hơn hình thức "mở rộng"). Nội dung kiểm giống hệt: body có message thật + URL chứa apikey → message đúng bằng message body, không chứa apikey/host.
2. **§4.1, vị trí 4 test P1a:** đặt ở **cuối file** (sau test vượt hạn credit + test stale) thay vì xen ngay sau test 401 — vì file dùng state chung với số đếm tích lũy hard-code (`quoteCalls`, ledger `used`); xen giữa sẽ phá các assert số đếm của test sau. Để 4 test mới có poller chạy lại được sau khi test vượt hạn đã nạp ledger ngày Thứ Tư lên 800, test 404 đầu tiên dừng mã rồi nhảy **tiến** đồng hồ giả sang Thứ Năm 12:00 (ledger tính theo ngày UTC nên về 0 — `creditUsage()` đọc theo ngày) rồi chạy lại mã; không nhảy ngược giờ (đúng CAUTION trong file). Các test cũ giữ nguyên không sửa số đếm.
3. **§2.1, khẳng định "không test nào khác assert chuỗi message chung chung" — SAI:** `marketaux.test.ts:112` assert `rejects.toThrow(/status 401/)` trên message của `HttpError` (grep của thiết kế không bắt được vì assert bằng regex, không phải chuỗi nguyên văn). P1b giữ message body ("unauthorized") nên test này fail sau P1b — full suite lần 1: 1356/1357, chỉ fail đúng test này. Đã cập nhật test đó theo đúng semantics mới: assert `HttpError` status 401 + message đúng bằng message body + không chứa token + chỉ gọi 1 lần (không retry). Ý định test giữ nguyên (401 → HttpError, không retry, không lộ token); không đổi code app thêm. Đây là test duy nhất ngoài `base.test.ts` bị ảnh hưởng (full suite lần 2 xác nhận 0 fail khác).

## Điểm mở (từ §5 thiết kế)

- O-P1-1: P2 (nguồn dự phòng bạc live hoặc nâng gói) — chờ Founder chọn, R6 giao R3 thiết kế riêng.
- O-P1-2: nút "thử lại" thủ công cho poll bạc — không có trong P1.
- O-P1-3: `nextPollAtMs` vẫn hiện mốc giờ cũ trong trường hợp hiếm (đã poll được rồi mới 404) — chấp nhận, không sửa.
