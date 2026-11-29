# Biên bản bàn giao — Giai đoạn 3 (GĐ3): Giao diện biểu đồ

Ngày: 2026-11-29 · Dự án: GoldPulse Desktop · Tài liệu thiết kế: §9, §11
(GĐ3: FR-04–10), §12 · Người nhận bàn giao: điều phối viên GĐ4 / người dùng

## 1. Link repo + commit

- Repo: https://github.com/hungtqno1/trading-tool.git — nhánh `main`
- Commit mã nguồn GĐ3: `d72ba6f`
- Commit biên bản này: head của push (xem báo cáo bàn giao gửi parent)
- Trạng thái CI: chạy "Windows build" **#46248582959 — success** (xem mục 3).

## 2. Hướng dẫn build / cài đặt

### Chạy trên máy phát triển (Windows / macOS / Linux)

```bash
git clone https://github.com/hungtqno1/trading-tool.git
cd trading-tool
# pnpm không có sẵn trên PATH của VM này — dùng pnpm qua npx (pnpm 10.34.9)
# hoặc pnpm đã cài sẵn trên máy. Cài đặt 1 lần:
pnpm install
# Chạy test + kiểm tra chất lượng:
./node_modules/.bin/vitest run
./node_modules/.bin/tsc --noEmit -p tsconfig.json
./node_modules/.bin/tsc --noEmit -p apps/desktop/tsconfig.json
./node_modules/.bin/eslint .
./node_modules/.bin/prettier --check .
# Build desktop (Vite; tsc đã chạy ở trên):
./node_modules/.bin/vite build --config apps/desktop/vite.config.ts
# Hoặc chạy app Tauri (cần Rust + Tauri CLI):
pnpm tauri:dev
```

### Cài đặt từ .msi (Windows 10/11 64-bit)

- Tải artifact `goldpulse-desktop-msi` từ lần chạy CI "Windows build" mới
  nhất trên GitHub (Actions → run → Artifacts) sau khi CI xanh.
- Chạy file `.msi`, mở app: mặc định chế độ **Demo** với dữ liệu mẫu
  (fixture XAUUSD M1 1 ngày, 1440 nến) — không cần key.
- Lần đầu mở app: màn hình chào mừng liệt kê key còn thiếu (xem mục 4.5),
  chọn nguồn Demo/Live, có thể áp preset mẫu (Xu hướng + Động lượng).
- **Chưa ký mã (code signing):** bước ký trong CI vẫn là placeholder
  (`if: false`, chưa có chứng chỉ) — Windows có thể hiện cảnh báo
  SmartScreen khi cài; bấm "More info" → "Run anyway". Chứng chỉ ký là
  việc của GĐ6.

### Web artifact (demo trên trình duyệt)

- Slug `goldpulse-desktop`: cùng code `apps/desktop/src`, chạy chế độ Demo
  (không dùng key thật). Xem mục 5 về trạng thái cập nhật artifact.

## 3. Báo cáo test tự động

Chạy ngày 2026-11-29 trên VM (Node 24, vitest):

| Hạng mục               | Kết quả                                                                                                                                            |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Test                   | **387/387 pass, 56 file, 0 fail** (tăng 34 test so với 353/353 cuối phần AI)                                                                       |
| Coverage (dòng)        | **97,07% tổng** — core 95,37% · indicators 98,66% · ai 97,41% · providers 95,88% (ngưỡng NFR-10: ≥ 80% — đạt)                                      |
| Coverage (nhánh / hàm) | 86,28% / 96,55% (ngưỡng 70% / 80% — đạt)                                                                                                           |
| TypeScript strict      | sạch (root + `apps/desktop`)                                                                                                                       |
| ESLint                 | sạch (0 lỗi, 0 cảnh báo)                                                                                                                           |
| Prettier               | sạch                                                                                                                                               |
| Vite build (desktop)   | thành công (`dist/` — JS ~522 kB, có cảnh báo chunk > 500 kB, xem mục 4.4)                                                                         |
| Test tích hợp engine   | stream hết fixture demo: M1 1440 nến, gộp M9 160 nến, chỉ báo tăng dần khớp tính lại toàn bộ; đèn nguồn xanh khi đang stream, vàng khi hết fixture |

Test mới trong GĐ3 (34 test): `drawings.test.ts` (11), `heikin-ashi.test.ts`
(3), `latency.test.ts` (1), `memory-replay.test.ts` (5),
`series.test.ts` (10, gồm 5 test engine tăng dần mới),
`demo-data.test.ts` (3), `engine.test.ts` (1, tích hợp stream demo).

Hiệu năng đo được (test `series.test.ts`, fixture 1440 nến):

| Đo                                                   | Giá trị      | Ngưỡng                |
| ---------------------------------------------------- | ------------ | --------------------- |
| Tính lại toàn bộ 10 chỉ báo / 1440 nến               | ~72 ms       | — (quá chậm cho tick) |
| `advance()` 1 nến mới, 10 chỉ báo / 1440 nến         | **~2 ms**    | < 50 ms (test)        |
| Đường dữ liệu tick→bus (test `latency.test.ts`, GĐ1) | ≤ 500 ms p95 | NFR-01 ≤ 500 ms       |

NFR-01/NFR-03: đường dữ liệu + tính toán đã đo được trong Node (~2 ms/tick);
FPS render thực tế (canvas Lightweight Charts) chỉ đo được trên máy thật —
xem mục 4.4.

### CI

- Lần chạy "Windows build" **#46248582959** (head `876399f`): **success**
  (~6 phút, https://github.com/hungtqno1/trading-tool/actions/runs/46248582959).
  Artifact `goldpulse-desktop-msi` **2.715.175 byte**, tạo 09:46:01Z
  29/11/2026, chưa hết hạn (artifact id 15305585058) — tải được từ trang
  run. Lần chạy docs-only sau đó **#46250257112** (head `9197b92`, chỉ đổi
  biên bản) cũng **success**. Lần chạy cuối **#46252026355** (head `780518a`,
  biên bản cuối) cũng **success**.

## 4. Việc đã làm

### 4.1 Phạm vi FR-04–10 + §9 (đã xong)

- **FR-04 — Biểu đồ nến (Lightweight Charts v5):** nến Nhật / Heikin Ashi /
  đường thẳng; nến M1 từ Hub (nguồn Replay/Binance); nến tăng `#26A69A`,
  giảm `#EF5350`; nền tối `#131722`.
- **FR-05 — Khung thời gian:** M1–D1 + ô nhập khung N-phút tùy chỉnh
  (1–1440, sai thì báo lỗi); mọi khung gộp từ M1, nến mở căn UTC (bộ gộp
  GĐ1, đã có test TC-01).
- **FR-06 — Đếm ngược đóng nến:** cạnh nhãn giá, `MM:SS` (khung ≥ H1 thì
  `HH:MM:SS`); demo phát hết thì hiện "Đã đóng lúc HH:MM" (giờ UTC).
- **FR-07 — Công cụ vẽ:** thanh trái — trendline, đường ngang, đường dọc,
  Fibonacci, hình chữ nhật, chữ, thước đo, tẩy; vẽ / kéo đầu mút / xóa;
  lưu localStorage theo mã + khung (`goldpulse.drawings.v1`); box
  Order Block hiển thị trên chart.
- **FR-08 + FR-09 — Thư viện chỉ báo:** đủ 17 chỉ báo (15 chuẩn + 2 AI),
  tên tiếng Việt, tìm kiếm + lọc theo 6 nhóm; thêm/xóa/cấu hình (3 tab
  Tham số / Hiển thị / Ngưỡng); overlay lên chart chính, oscillator xuống
  pane (tối đa 3 pane, gom nhóm: pane 1–2 mỗi pane 1 chỉ báo, pane 3 chung);
  marker PSAR (tròn) + SuperTrend (mũi tên khi đổi chiều).
- **FR-10 — Giới hạn 10 chỉ báo/chart:** `addIndicator` chặn ở 10, báo
  "Đã đủ 10 chỉ báo — xóa bớt trước khi thêm" (TC-12).
- **Bố cục §9:** tối thiểu 1280×720, tối mặc định; thanh trên (tab mã,
  khung, kiểu nến, bố cục 1/2/4, Chỉ báo, Cảnh báo, Template, VI/EN,
  Demo/Live); thanh vẽ trái; chart giữa + đếm ngược; tối đa 3 pane;
  panel phải thu gọn được (Theo dõi · Luồng tín hiệu · Cảnh báo đang chạy);
  thanh trạng thái (nguồn + đèn, độ trễ ms, giờ server, số cảnh báo đang
  chạy = 0 ở GĐ3, phiên bản). Mọi thông báo mang dòng
  "Không phải khuyến nghị đầu tư."
- **Phím tắt:** `/` mở thư viện, `1`–`9` đổi khung, `Ctrl+S` lưu template,
  `Alt+A` báo rõ "Tạo cảnh báo tại giá con trỏ là GĐ4 — chưa khả dụng"
  (không làm giả). Nút chuông trên toolbar cũng báo GĐ4.
- **Template:** lưu/tải/xóa template (layout + toàn bộ cell) qua
  localStorage; preset mẫu "Xu hướng + Động lượng" áp được ở màn chào mừng.
- **Chụp ảnh chart:** nút camera lưu PNG (`takeScreenshot()`).
- **Phát lại demo:** nút ▶ phát lại fixture từ đầu (chỉ chế độ Demo).
- **SQLite:** giữ `InMemoryCandleStore`, hoãn SQLite bền tới GĐ6 theo
  ADR-0009 (5.000 nến M1 ≈ 0,5 MB — bộ nhớ đủ cho GĐ3).
- **i18n:** đủ key vi/en cho mọi nhãn (21 key còn thiếu đã bổ sung).

### 4.2 Quyết định tích hợp (ADR-0010)

- `engine.ts` import trực tiếp `BinanceProvider`/`MemoryReplayProvider` từ
  file module (không qua barrel `@goldpulse/providers`) — barrel chứa
  `replay.ts` import `node:fs`, làm vỡ build browser.
- Engine chỉ báo tăng dần `createIndicatorEngine()` — tick chỉ ~2 ms thay
  vì tính lại toàn bộ ~72 ms (xem bảng mục 3). Marker/OB cập nhật tăng dần.
- Demo: độ trễ = null (hiện "—"), đèn xanh khi replay đang chạy / vàng khi
  hết fixture (trước đây luôn vàng vì `Date.now() - tick.ts` đo tới quá khứ).
- Vitest include mở rộng sang `apps/desktop/src/**/*.test.ts` (test
  demo-data + engine tích hợp chạy cùng bộ test chung).

### 4.3 Tài liệu

- Đặc tả thực hiện: `docs/gd3-ui-spec.md`
- ADR mới: `docs/adr/0009-gd3-sqlite-de-gd6.md` (SQLite hoãn tới GĐ6),
  `docs/adr/0010-gd3-tich-hop-engine-tang-dan.md` (3 quyết định tích hợp)

## 5. Trạng thái web artifact `goldpulse-desktop`

- Code `apps/desktop/src` đã cập nhật xong; `vite build` thành công.
- Artifact đã được cập nhật lên giao diện biểu đồ GĐ3 (**v2, live**) bằng
  `artifact.edit` (port nguyên cấu trúc + mã nguồn `apps/desktop/src`,
  dữ liệu Replay demo, không key thật, không gọi API live). **Kiểm chứng
  bởi builder: audit đạt (không lỗi console, không request ngoài —
  egress 0); lái thử trực tiếp: màn chào mừng → preset Xu hướng + Động
  lượng được áp; thư viện đủ 6 nhóm, bộ đếm 0/10; thêm SMA → legend hiện
  giá trị 3680.8425 kèm nút Ẩn/Cài đặt/Chuông/Xóa; layout 2 ô
  (BTCUSDT·M15) chạy song song; chuyển EN → Watchlist/Signal
  stream/Alerts/"Sample data (demo)"/"Not investment advice."; bấm Live →
  toast "Bản web chỉ chạy dữ liệu demo Replay — Live cần bản desktop và
  key nhà cung cấp (GĐ5)" và giữ nguyên Demo. Chưa lái thử bằng probe:
  phím tắt (/, 1–9, Ctrl+S, Alt+A), giới hạn 10 chỉ báo, lưu bản vẽ
  localStorage (code port nguyên văn, đã qua 387 test monorepo). Lưu ý:
  hàng điều khiển cuộn ngang ở bề rộng điện thoại (thanh khung thời gian
  TopBar, đúng thiết kế terminal của monorepo; không tràn ngang ở cấp
  document); panel phải trên điện thoại mặc định thu gọn.

## 6. Việc chưa làm / làm khác + lý do

### 6.1 Chưa làm (chuyển GĐ sau hoặc cần máy thật / người dùng)

1. **Kiểm chứng render của bản desktop (.msi) trên máy thật:** artifact
   web v2 đã được builder lái thử trực tiếp và đạt (xem mục 5), nhưng
   **bản desktop Tauri/.msi chưa mở trên Windows thật** — Chromium của VM
   từ chối khởi động từ exec ("Hatch WebGL domain policy is required for
   browser startup") nên bản `vite build` của repo cũng chưa được xem
   bằng mắt: đồng bộ crosshair giữa các cell, kéo đổi chiều cao pane,
   marker, box Order Block, đếm ngược demo trong code repo (khác với bản
   port artifact). Cần kiểm tra khi mở app/.msi lần đầu trên Windows.
2. **NFR-03 (≥ 50 FPS khi kéo/zoom) và NFR-01 đầu-cuối:** chỉ đo được
   phần tính toán trong Node (~2 ms/tick); FPS render canvas phải đo trên
   máy thật (Core i5 8 GB). Chưa có bằng chứng FPS.
3. **Live gold chưa test:** adapter Twelve Data sẵn (GĐ1) nhưng chưa có
   key nên chưa test live vàng đầu-cuối (xem 6.5).
4. **Phím Delete chưa xóa drawing đã chọn:** chỉ có nút "✕ Xóa" khi chọn
   drawing bằng tool con trỏ; phím Delete chưa được nối (ghi chú của nhóm C).
5. **Đổi pane chart khi thêm/xóa chỉ báo:** mỗi lần đổi số pane hiển thị,
   chart pane bị hủy + tạo lại (mất vùng zoom hiện tại). Hành vi có sẵn của
   nhóm B, không chặn chức năng; có thể cải thiện ở GĐ sau.
6. **Chunk JS ~522 kB:** Vite cảnh báo chunk vượt 500 kB (chưa code-split).
   Không chặn build/chạy; có thể tách chunk ở GĐ6.
7. **Test TC-10/TC-14/TC-15 trên Windows thật:** thuộc phần người dùng
   (cài .msi, mở cửa sổ) — như mọi giai đoạn trước.

### 6.2 Làm khác tài liệu (đã ghi ADR)

- (1)–(4) ở mục 4.2 + ADR-0010 (deep import provider, engine tăng dần,
  đèn/độ trễ demo, vitest include). Không đổi hành vi người dùng thấy,
  chỉ đổi cách triển khai để build được và đạt hiệu năng.
- `v5.3 không có clearCrosshair()` (ghi chú nhóm B): khi chuột rời chart
  thì chỉ dừng đồng bộ crosshair; crosshair chart khác tự mất khi chuột rời
  nó. Khác biệt nhỏ so với đặc tả, đã ghi chú trong code.
- Không dùng pane tích hợp của Lightweight Charts v5.3 (`paneIndex`) mà
  dùng instance chart riêng cho mỗi pane — theo đúng đặc tả GD3.
- Nhóm B thêm 3 helper phụ vào `chart-registry.ts`
  (`registerCellPanes`/`getCellPanes`/`getAllCharts`) để đồng bộ crosshair
  tới pane — không đổi chữ ký đặc tả.

### 6.3 Cảnh báo / rủi ro còn lại

- **Demo hết fixture → đèn vàng + đếm ngược "Đã đóng":** đúng thiết kế
  (dữ liệu cũ), bấm ▶ Phát lại để xem tiếp.
- **Vàng live không có dữ liệu cho tới khi có key** (xem 6.5) — app không
  bịa giá vàng, chỉ hiện trạng thái nguồn + ghi chú thiếu key.
- **ai-trend / ai-score vẫn là baseline yếu** (độ chính xác 40,7% trên
  M1 5-phút, xem biên bản AI): hiển thị kèm disclaimer, không phải khuyến
  nghị đầu tư. Vòng cải thiện độ chính xác đã hẹn sau GĐ3.

### 6.4 Nhắc người dùng (theo dặn 2026-11-29 15:55)

Khi hoàn thiện GĐ3, nhắc người dùng **cài key để lấy dữ liệu live**
(xem 6.5). Màn chào mừng lần đầu mở app cũng đã liệt kê các key này.

### 6.5 Key còn thiếu để lấy dữ liệu live (chưa có key nào)

| Key / tài khoản    | Dùng cho                                           | Ghi chú                                                                |
| ------------------ | -------------------------------------------------- | ---------------------------------------------------------------------- |
| **Twelve Data**    | Vàng live (XAUUSD/XAGUSD) + huấn luyện AI cho vàng | Free: 8 credit/phút, 800/ngày, chỉ dev/test; full WebSocket từ gói Pro |
| **AllTick**        | Nguồn giá phụ (đa nguồn)                           | Free không có tick realtime (chỉ giá mới nhất + K-line 7 ngày)         |
| **OANDA**          | Nguồn giá phụ (đa nguồn)                           | Cần tài khoản + token + accountID                                      |
| **MarketAux**      | Tin tức (market-context)                           | Free tier                                                              |
| **FRED**           | Dữ liệu vĩ mô (market-context)                     | Free tier                                                              |
| **goldApi.dev**    | Giá vàng tham chiếu (đa nguồn)                     | Free tier                                                              |
| **CoinGecko Demo** | Giá coin tham chiếu (đa nguồn)                     | Free tier (Demo API key)                                               |

- **Không bịa key, không hard-code key.** Key sẽ nhập ở màn Cài đặt
  (GĐ5, theo NFR-08: lưu Windows Credential Manager/DPAPI) — GĐ3 chưa có
  màn nhập key, và không nhập key ở màn chào mừng.
- Cho tới khi có key: vàng live hiện trạng thái nguồn đỏ + ghi chú
  "Chưa có key Twelve Data — vàng chưa lấy được dữ liệu live"; coin live
  chạy được qua Binance (không cần key, public).
