# ADR-0025 — GĐ6 nhóm D: hướng dẫn sử dụng + các việc tồn đọng (a–f)

- **Ngày:** 2026-11-30
- **Người viết:** Nhóm D GĐ6 (hướng dẫn sử dụng + tồn đọng)
- **Trạng thái:** Chấp nhận
- **Liên quan:** Tài liệu thiết kế §9 (giao diện), §11, §12; ADR-0006
  (đa nguồn, event source:*), ADR-0002 (provider mặc định),
  docs/ai-improvement-experiments.md mục 2 (nến filler cuối tuần),
  docs/bien-ban-ban-giao-cai-thien-ai.md §3.3 (đề xuất lọc filler),
  ADR-0015 (tray), ADR-0020 (Settings/credentials)

> **Không phải khuyến nghị đầu tư.** v1.0 chỉ phân tích + cảnh báo,
> không đặt lệnh thật.

## Bối cảnh

GĐ6 là giai đoạn cuối. Nhóm D nhận hai việc: (1) viết hướng dẫn sử dụng
đầy đủ, (2) xử lý 6 việc tồn đọng đã hẹn từ các giai đoạn trước: (a) 4
event đa nguồn vào `GoldPulseEvents`, (b) tách chunk JS ~652 kB, (c) phím
Delete xóa drawing, (d) giữ zoom khi đổi số pane, (e) lọc nến filler
cuối tuần ở tầng dữ liệu, (f) `serverTime()` Twelve Data lệch múi giờ
~11h. Các nhóm A (đóng gói/ký mã), B (auto-update), C (SQLite) làm song
song trên cùng cây; mọi thay đổi của nhóm D liệt kê chính xác ở §8 để
agent tích hợp gộp.

## Quyết định

### 1. Hướng dẫn sử dụng — `docs/huong-dan-su-dung.md` + `docs/user-guide.md`

- Bản tiếng Việt đầy đủ ở `docs/huong-dan-su-dung.md` (15 mục); bản
  tiếng Anh song song ở `docs/user-guide.md` (cùng 15 mục).
- Nội dung: cài đặt `.msi`, lần đầu mở app, nhập key ở màn Cài đặt (nêu
  rõ **không gửi key qua chat**, key lưu ở Windows Credential Manager),
  chọn nguồn Demo/Live, xem biểu đồ + chỉ báo, tạo quy tắc/cảnh báo, đọc
  thống kê, gợi ý SL/TP, chạy backtest + xuất CSV, preset/template, khay
  hệ thống, phím tắt, xử lý sự cố thường gặp (đèn nguồn đỏ, đèn vàng /
  live chưa về, Telegram chưa gửi, SmartScreen vì `.msi` chưa ký, "Chưa
  có dữ liệu", cảnh báo không kích hoạt, giờ server lệch).
- Mọi khẳng định trong hướng dẫn đều đối chiếu code: tên nút, tab, nhãn,
  luồng (ví dụ: preset mẫu "Xu hướng + Động lượng", SL 1,5×ATR / TP
  3×ATR chỉ tham khảo, backtest chỉ demo + CSV `goldpulse-backtest.csv`,
  tray menu "Hiển thị / Ẩn — Cảnh báo đang chạy: N — Thoát", giờ đóng
  cửa vàng thứ Sáu 22:00 UTC → Chủ nhật 22:00 UTC).
- Nối link từ trong app: màn Cài đặt thêm mục **Trợ giúp — Hướng dẫn sử
  dụng** (`SettingsModal.tsx`) ghi đường dẫn 2 file docs. Không dùng
  link mở file trực tiếp vì app chưa có Tauri shell plugin để mở file
  ngoài (thêm plugin là việc của nhóm đóng gói, ngoài phạm vi nhóm D).
- Key i18n mới: `settings.helpTitle`, `settings.helpText`,
  `drawings.deleteHint` — mỗi key đủ cả vi lẫn en (kiểm tra: mỗi key
  xuất hiện đúng 2 lần trong `i18n.ts`).

### 2. (a) 4 event đa nguồn vào `GoldPulseEvents` — XONG

- `packages/core/src/event-bus.ts`: thêm `source:divergence`,
  `source:divergence-resolved` (payload `DivergencePayload`),
  `source:failover` (`FailoverPayload`), `source:unavailable`
  (`SourceUnavailablePayload`) — payload import từ `multi-source.ts`
  (không tạo import cycle: `multi-source.ts` không import `event-bus`).
- `packages/core/src/multi-source.ts`: chỉ sửa comment — bỏ ghi chú
  "chưa thêm vào GoldPulseEvents", ghi rõ event đã định kiểu; giữ
  `MultiSourceEventSink` dạng rộng để test vẫn dùng fake sink đơn giản
  (EventBus thỏa mãn về mặt cấu trúc).
- Test mới trong `event-bus.test.ts`: emit/subscribe đủ 4 event, đúng
  payload.
- Chưa nối listener UI cho 4 event này (hiện chưa có màn hình nào hiển
  thị divergence/failover) — việc hiển thị là scope giai đoạn sau, không
  làm giả đã có.

### 3. (b) Tách chunk JS — XONG

- `apps/desktop/vite.config.ts`: thêm `build.rollupOptions.output.
manualChunks` — `lightweight-charts` → chunk `charts`,
  `react`/`react-dom`/`scheduler` → `vendor-react`, `@tauri-apps/*` →
  `vendor-tauri`, `node_modules` còn lại → `vendor`. Riêng
  `@goldpulse/*` (package workspace, symlink trong `node_modules`) giữ
  lại chunk chính.
- Kết quả `vite build` (đo 30/11/2026, sau khi code nhóm C vào cây):
  không còn cảnh báo chunk > 500 kB. Chunk JS lớn nhất là `index`
  345,21 kB (trước: một chunk duy nhất 652,23 kB); `charts` 174,22 kB;
  `vendor-react` 143,45 kB; `vendor` 53,98 kB; `vendor-tauri` 4,04 kB.
  Build xanh.
- Lưu ý: build hiện còn asset `sql-wasm-*.wasm` 659,81 kB của nhóm C
  (SQLite) — đó là file wasm, không phải JS chunk nên không nằm trong
  cảnh báo chunk của Vite; không thuộc phạm vi nhóm D.

### 4. (c) Phím Delete xóa drawing đã chọn — XONG

- `apps/desktop/src/drawings/DrawingsOverlay.tsx`: thêm listener
  `keydown` — Delete/Backspace xóa drawing đang chọn khi tool là cursor
  và cell này đang active; bỏ qua khi đang gõ trong input/textarea/
  select/contentEditable. Nút **✕ Xóa** có sẵn được thêm `title` dùng
  key i18n mới `drawings.deleteHint`.
- `apps/desktop/src/shortcuts.ts`: chỉ thêm 2 dòng comment ghi chú
  Delete xử lý trong `DrawingsOverlay` (không phải phím tắt toàn cục).
- Chưa có test tự động: repo không có test infra cho component React
  (không có @testing-library); kiểm chứng bằng `tsc` + `vite build`
  sạch. Hành vi đã mô tả trong hướng dẫn sử dụng (§7, §14).

### 5. (d) Giữ vùng zoom khi đổi số pane — XONG (chưa kiểm chứng bằng tay trên UI)

- Nguyên nhân: mỗi lần đổi số pane, chart pane bị hủy + tạo lại; pane
  mới về mặc định fit-all, và `setData` của series pane có thể reset
  range.
- `apps/desktop/src/components/ChartCell.tsx`:
  - `savedRangeRef`: lưu logical range mới nhất mỗi khi main chart hoặc
    pane chart đổi range.
  - Khi tạo pane chart mới: áp ngay range đã lưu (nếu có).
  - `restorePaneRanges()`: áp lại range đã lưu cho mọi pane sau nhánh
    structural của effect chỉ báo (sau `setData`).
  - Main chart không cần áp lại — series chính chỉ `setData` khi đổi
    kiểu nến / đổi lịch sử, không phải khi đổi số pane.
- Chưa kiểm chứng bằng tay trên UI thật (không có browser task trong
  phạm vi nhóm D): logic đã qua `tsc` + `vite build`; cần agent tích
  hợp hoặc người dùng kiểm tra bằng tay: zoom một pane, thêm/bớt chỉ
  báo pane, xác nhận vùng zoom giữ nguyên. Ghi rõ ở đây để không làm
  giả đã kiểm chứng.

### 6. (e) Lọc nến filler cuối tuần ở tầng dữ liệu — XONG (một phần, ghi rõ giới hạn)

- Bằng chứng (đo lại trên `fixtures/xauusd_m1_45d.csv`, 65.623 nến
  Twelve Data thật): chủ nhật 29/11 có đúng **1 giá trị open** cho cả
  **823 nến**; thứ Bảy 28/11 có 314 open khác nhau / 1.440 nến, chuỗi
  open giống nhau dài nhất 663 nến; ngày thường thật có chuỗi open
  giống nhau dài nhất **28 nến** (thứ Sáu 30/10).
- Quy tắc (`packages/core/src/weekend-filler.ts`,
  `filterWeekendFillerCandles`, hằng `FROZEN_OPEN_RUN_MIN = 30`):
  chỉ cho vàng (XAUUSD/XAGUSD); trong một lô nến history, tìm chuỗi
  liên tục các nến M1 (bước đúng 60.000 ms) có cùng giá `open`; chuỗi
  dài ≥ 30 thì loại các nến của chuỗi nằm trong cửa sổ thị trường đóng
  cửa (thứ Sáu 22:00 UTC → Chủ nhật 22:00 UTC). Ngưỡng 30 nằm ngay trên
  mức tối đa quan sát được của thị trường thật (28) nên khó loại nhầm
  nến thật kể cả khi quy tắc giờ đóng cửa lệch chút ít ở ranh giới
  (DST/broker).
- Nối vào 3 điểm nạp history: `MarketDataHub.start()` (preload),
  `MarketDataHub.patchGaps()` (vá gap), `IngestionService`
  (`fetchSymbol`/`patchGaps`/`backfill` qua helper mới `storeCandles`)
  — để cả đường realtime lẫn CandleStore/SQLite chỉ giữ nến thật.
  Không lọc tick realtime (tick là dữ liệu thời gian thực; cảnh báo đã
  tạm dừng khi thị trường đóng cửa).
- `goldMarketStatus` được tách từ `market-data-hub.ts` sang module mới
  `packages/core/src/gold-market-hours.ts` (tránh import cycle);
  `market-data-hub.ts` re-export để code cũ import như trước.
- Kết quả đo được trên dữ liệu thật: chủ nhật 29/11 loại **823/823**;
  thứ Bảy 28/11 loại **765/1.440**; thứ Sáu 27/11 giữ **1.440/1.440**;
  fixture weekend của TC-11 (chuỗi dài nhất 2 nến) giữ **240/240**.
- **Giới hạn còn lại (nói thẳng):** thứ Bảy còn **675/1.440** nến filler
  chưa loại được — phần này open thay đổi (không đạt ngưỡng chuỗi) dù
  biên độ nhỏ. Không dùng quy tắc mạnh hơn (ví dụ loại hết nến trong
  cửa sổ đóng cửa, hay ngưỡng biên độ) vì quy tắc giờ đóng cửa hiện tại
  là đơn giản hóa, chưa theo DST/broker — quy tắc mạnh hơn có thể loại
  nhầm nến thật ở ranh giới giờ mở cửa. Hướng xử lý sau: giờ mở/đóng
  chính xác theo broker + DST, rồi mới siết quy tắc.
- Test: `weekend-filler.test.ts` (13 test, gồm dữ liệu thật 45 ngày +
  fixture TC-11) + 1 test Hub (preload history có filler → chỉ giữ nến
  thật) + 1 test Ingestion (`runCycle` → store không chứa nến thứ Bảy).
  TC-01, TC-10, TC-11 chạy lại vẫn xanh (xem §7).

### 7. (f) `serverTime()` Twelve Data lệch múi giờ ~11h — XONG

- Nguyên nhân: `history()` đã truyền `timezone=UTC` cho `/time_series`
  nên timestamp nến đúng UTC, nhưng `serverTime()` gọi `/quote` **không**
  truyền timezone — trường `datetime` trả về là giờ địa phương của sàn,
  code cũ parse như UTC nên lệch ~11h. Đã xác minh qua tài liệu Twelve
  Data: `/quote` trả cả `datetime` (giờ sàn) và `timestamp` (Unix epoch
  giây, không phụ thuộc múi giờ).
- Sửa (`packages/providers/src/twelvedata.ts`): ưu tiên trường
  `timestamp` (số, hoặc chuỗi số) → `timestamp * 1000`; đồng thời thêm
  `timezone=UTC` vào request `/quote` để trường `datetime` dự phòng
  cũng trả về theo UTC; giữ nhánh parse `datetime` cũ làm fallback khi
  API thiếu `timestamp`. Không tốn thêm credit (vẫn 1 call `/quote`).
- Test mới trong `twelvedata.test.ts`: `timestamp` thắng `datetime`
  khi hai trường lệch nhau; `timestamp` dạng chuỗi số được chấp nhận;
  test cũ (chỉ có `datetime`) vẫn xanh qua nhánh fallback.

## Kiểm chứng

Chạy 30/11/2026 trên cây làm việc (đã gồm code các nhóm A/B/C song
song — xem §8):

- Full suite (lần chạy cuối, 23:26): **684/685 test pass, 92 file**.
  1 fail duy nhất là `packages/indicators/src/tc03.test.ts` (TC-03,
  file từ GĐ2, nhóm D không sửa) — fail do tải CPU khi chạy toàn suite
  chung với các nhóm khác; chạy lại riêng file đó: **18/18 pass**.
  Cùng mẫu flaky nhạy thời gian đã ghi ở ADR-0021 §5, không phải hồi
  quy của nhóm D. (Lần chạy trước đó, 23:22: **651/651, 87 file**;
  số test tăng giữa 2 lần chạy là do các nhóm khác thêm test song song.)
  Riêng các file nhóm D: `weekend-filler` 13/13, `market-data-hub` 18/18,
  `ingestion` 14/14, `event-bus` 5/5, `multi-source` 12/12,
  `twelvedata` 15/15. (Lưu ý: lần chạy baseline đầu tiên của nhóm D
  fail 2 test `twelvedata` do chạy đồng thời với lúc đang sửa file —
  chạy lại sạch 15/15, không phải lỗi thật.)
- `tsc --noEmit` root + `apps/desktop`: **sạch, 0 lỗi**.
- `eslint .`: **sạch**. `prettier --check` trên toàn bộ file nhóm D:
  **sạch**.
- `vite build`: **xanh**, không còn cảnh báo chunk > 500 kB (xem §3).
- i18n: 3 key mới của nhóm D, mỗi key đúng 2 lần (vi + en).
- Không có key/secret/token thật nào trong diff của nhóm D (grep
  `apikey|botToken|secret|password|bearer` trên file nhóm D chỉ trúng
  từ khóa trong comment/code mẫu).

## File thay đổi bởi nhóm D

Mới:

- `docs/huong-dan-su-dung.md` — hướng dẫn tiếng Việt (15 mục).
- `docs/user-guide.md` — hướng dẫn tiếng Anh (15 mục).
- `docs/adr/0025-gd6-huong-dan-ton-dong.md` — file này.
- `packages/core/src/weekend-filler.ts` + `weekend-filler.test.ts` —
  bộ lọc nến filler + 13 test.
- `packages/core/src/gold-market-hours.ts` — `goldMarketStatus` tách
  từ `market-data-hub.ts`.

Sửa (chỉ phần của nhóm D; file chung có cả thay đổi của nhóm khác —
xem ghi chú từng file):

- `packages/core/src/event-bus.ts` (+15 dòng): 4 event `source:*`.
- `packages/core/src/event-bus.test.ts` (+43 dòng): 1 test 4 event.
- `packages/core/src/multi-source.ts`: chỉ sửa comment (event đã
  định kiểu trong `GoldPulseEvents`).
- `packages/core/src/market-data-hub.ts`: tách `goldMarketStatus`
  (giữ re-export) + lọc filler ở preload và `patchGaps`.
- `packages/core/src/ingestion.ts`: helper `storeCandles` lọc filler ở
  `fetchSymbol`/`patchGaps`/`backfill`.
- `packages/core/src/index.ts`: +1 dòng `export *` cho
  `weekend-filler.js`. (Cùng file này nhóm C thêm 2 dòng export
  sqlite — không phải của nhóm D.)
- `packages/core/src/market-data-hub.test.ts` (+51 dòng): 1 test Hub
  lọc filler. `packages/core/src/ingestion.test.ts` (+30 dòng): 1 test
  Ingestion lọc filler.
- `packages/providers/src/twelvedata.ts`: `serverTime()` ưu tiên
  `timestamp` + `timezone=UTC`.
- `packages/providers/src/twelvedata.test.ts` (+27 dòng): 2 test mới.
- `apps/desktop/src/drawings/DrawingsOverlay.tsx` (+35 dòng): phím
  Delete/Backspace xóa drawing + `title` i18n.
- `apps/desktop/src/components/ChartCell.tsx` (+35 dòng): giữ zoom khi
  đổi số pane (`savedRangeRef` + `restorePaneRanges`).
- `apps/desktop/src/components/SettingsModal.tsx` (+18 dòng của nhóm D):
  mục Trợ giúp link tới 2 file hướng dẫn. (Cùng file này nhóm B thêm
  `UpdateSettingsSection` — không phải của nhóm D.)
- `apps/desktop/src/i18n.ts`: 3 key mới của nhóm D
  (`settings.helpTitle`, `settings.helpText`, `drawings.deleteHint`).
  (Cùng file này nhóm B thêm 18 key `update.*` — không phải của nhóm D.)
- `apps/desktop/src/shortcuts.ts` (+2 dòng comment): ghi chú Delete
  xử lý trong `DrawingsOverlay`.
- `apps/desktop/vite.config.ts` (+25 dòng): `manualChunks` tách chunk.

Không commit, không push (theo yêu cầu nhiệm vụ — agent tích hợp lo).

## Việc còn lại / rủi ro

1. (d) giữ zoom khi đổi số pane: logic xong nhưng **chưa kiểm chứng bằng
   tay trên UI thật** — cần kiểm tra: zoom một pane, thêm/bớt chỉ báo
   pane, xác nhận vùng zoom giữ nguyên (cả khi pane bị hủy rồi tạo lại).
2. (e) thứ Bảy còn 675/1.440 nến filler chưa lọc (xem §6) — cần giờ
   mở/đóng chính xác theo broker + DST rồi mới siết quy tắc.
3. (c) Delete drawing chưa có test tự động (repo chưa có test infra cho
   component React).
4. 4 event `source:*` đã định kiểu nhưng chưa có UI nào hiển thị
   divergence/failover — scope giai đoạn sau.
5. Hướng dẫn sử dụng mô tả `.msi` chưa ký mã — khi nhóm A ký mã xong,
   mục SmartScreen trong hướng dẫn cần cập nhật lại.
