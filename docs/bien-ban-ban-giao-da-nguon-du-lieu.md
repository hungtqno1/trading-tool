# Biên bản bàn giao — Phần mở rộng đa nguồn dữ liệu GoldPulse Desktop

Ngày: 2026-11-29 · Dự án: GoldPulse Desktop — app desktop Windows xem biểu đồ nến
realtime vàng XAUUSD / crypto, 15 chỉ báo chuẩn, cảnh báo mua/bán 2 tầng.
v1.0 chỉ phân tích và cảnh báo, KHÔNG đặt lệnh thật.
Tài liệu thiết kế: `Ta_i_lie__u_kie__n_tru_c___thie__t_ke_____App_Trading_Desktop_Windows__Va_ng_Crypto_realtim.pdf`
(Claude, 28/11/2026, 20 trang). Phạm vi: phần mở rộng đa nguồn dữ liệu,
nằm giữa GĐ2 và GĐ3, KHÔNG phải một giai đoạn đánh số trong tài liệu.
GĐ0, GĐ1, GĐ2 đã xong trước phần này (201/201 test pass, CI xanh).

## 1. Mã nguồn và repo

- **Repo GitHub chính: https://github.com/hungtqno1/trading-tool.git**
  (nhánh main).
- **Mã nguồn local: `~/workspace/goldpulse/`** (monorepo pnpm, Git local).
- **Commit phần mở rộng:** local `9a728a4`
  ("Multi-source data extension: new providers + aggregation + ingestion
  - market-context", 43 file, 6.644 insertions). Remote `main` =
    `a4db0e4ce28f4ffc1ec7382b173900d98a34ad49` (helper đẩy rebuild lại chuỗi
    commit trên đầu nhánh hiện tại nên SHA remote khác SHA local, nội dung
    giống hệt — như các giai đoạn trước). Tag `v0.1.0-phase0` giữ nguyên ở
    commit GĐ0, không tạo tag mới.
- **Biên bản này:** commit riêng sau (docs-only), xem `git log`.

## 2. Hướng dẫn build / cài đặt

Yêu cầu: Node.js 22+, pnpm 10 (`npm install -g pnpm@10`), Rust stable
(chỉ cần để build Tauri ra `.msi`).

```bash
git clone https://github.com/hungtqno1/trading-tool.git
cd trading-tool
pnpm install
pnpm test                  # unit test (Vitest)
pnpm test:coverage         # test + coverage
pnpm typecheck             # TypeScript strict, không dùng any
pnpm lint                  # ESLint
pnpm dev                   # chạy bản web của apps/desktop (http://localhost:1420)
pnpm build:desktop         # build Vite -> dist/index.html
```

Build `.msi` (cần máy Windows hoặc GitHub Actions sau khi push):

```bash
pnpm --filter @goldpulse/desktop tauri build
# file .msi: apps/desktop/src-tauri/target/release/bundle/msi/
```

CI (`.github/workflows/windows.yml`, không đổi ở phần này):
windows-latest → setup Node 22 + pnpm 10 + Rust stable → `pnpm install
--frozen-lockfile` → test → typecheck → build Vite → `tauri build` →
upload `.msi` làm artifact (`goldpulse-desktop-msi`). Bước ký số code signing
đang tắt (`if: false`, placeholder — cần chứng thư + secrets, chưa có).

Lưu ý môi trường máy ảo: `pnpm install` từng lỗi `EPERM chown` khi ghi
`pnpm-lock.yaml` — nguyên nhân là pnpm chown file tạm theo owner cũ
(`root:nogroup`) mà namespace của máy ảo cấm chown sang `nogroup`.
Cách sửa: `chown root:root pnpm-lock.yaml` (và
`node_modules/.pnpm/lock.yaml` nếu cần) rồi chạy lại install. Lockfile
hiện tại đã đồng bộ (có importer `packages/market-context`).

## 3. Báo cáo test (kiểm chứng độc lập bởi agent riêng + chạy lại bởi điều phối viên)

| Kiểm tra                                         | Kết quả                                                                                                                                                                        |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm test` (Vitest, toàn repo)                  | **326/326 pass, 0 fail** — 45 file (tăng 125 test so với GĐ2: providers 49 mới + core 35 mới + market-context 40 + 1 test cập nhật)                                            |
| `pnpm test:coverage`                             | **97,05% lines · 86,66% branches · 96,00% functions** toàn repo; core 95,06% lines, providers 96,06% lines, market-context 98,95% lines (vượt ngưỡng ≥ 80% lines cho code mới) |
| `pnpm typecheck`                                 | Sạch (0 lỗi)                                                                                                                                                                   |
| `pnpm lint` (ESLint)                             | Sạch (0 lỗi, 0 warning)                                                                                                                                                        |
| Prettier `--check .`                             | Sạch (sau khi sửa 1 lỗi định dạng ở ADR-0006)                                                                                                                                  |
| `pnpm install --frozen-lockfile --offline`       | Pass ("Already up to date")                                                                                                                                                    |
| CI "Windows build" #46234963701 (head `a4db0e4`) | **success** (~6 phút); artifact `goldpulse-desktop-msi` 2.603.251 byte (~2,48 MB), tạo 06:52:18Z, chưa hết hạn — tải tại trang lần chạy (mục Artifacts)                        |

Test bao phủ: adapter AllTick (12), OANDA (11), CoinGecko (9), goldApi (8),
Frankfurter (9) bằng mock fetch/WS; tổng hợp đa nguồn (12: lệch giá,
failover, quay về nguồn chính, tất cả down); ingestion (13: đồng hồ giả,
vá gap, prune 180 ngày); CandleStore (10); market-context (40: mapping,
MarketAux, FXMacroData, FRED, context). 91 test GĐ0/GĐ1 + 110 test GĐ2
giữ nguyên, đều pass.

## 4. Việc đã làm, chưa làm / làm khác tài liệu (kèm lý do)

### 4.1. Nguồn dữ liệu — trạng thái kiểm chứng từng nguồn

| Nguồn                             | Vai trò                       | Trạng thái kiểm chứng                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Binance (GĐ1)                     | Coin realtime chính           | Thật, đã kiểm chứng endpoint bằng curl 29/11; không cần key                                                                                                                                                                                                                                                                                                                               |
| Twelve Data (GĐ1)                 | Vàng realtime chính           | Thật, test bằng mock; **chưa test live (cần key của người dùng)**                                                                                                                                                                                                                                                                                                                         |
| Replay (GĐ1)                      | Phát lại CSV để test          | Thật, đã dùng cho TC-01                                                                                                                                                                                                                                                                                                                                                                   |
| **AllTick (mới)**                 | Vàng/crypto thay thế          | Adapter thật, test bằng mock; **chưa test live (cần key)**. Free: latest price + K-line 1 năm, **KHÔNG có real-time tick** (tick từ Basic), free chỉ hiệu lực 7 ngày. Mã vàng `XAUUSD` vs `GOLD` **chưa xác minh dứt khoát** (mặc định `XAUUSD`, cấu hình được); đơn vị `kline_timestamp_end` chưa xác minh (giả định ms). Giá gói chưa xác minh chính thức. ToS cấm redistribute dữ liệu |
| **OANDA v20 (mới)**               | Vàng/forex                    | Adapter thật, test bằng mock; **chưa test live (cần tài khoản + token + accountID)**. Stream là HTTP chunked (không phải WebSocket), tối đa 4 giá/giây/mã. Instrument vàng `XAU_USD` chưa xác minh trong docs API; crypto qua v20 chưa chắc chắn — OANDA chỉ làm nguồn vàng/forex                                                                                                         |
| **CoinGecko Demo (mới)**          | Crypto cross-check + backfill | Adapter thật, test bằng mock; **chưa test live (không có key)**. Keyless gọi được, nên dùng Demo key (miễn phí); 10.000 calls/tháng, 100/phút. Demo **KHÔNG có quyền thương mại**; hiển thị công khai phải ghi attribution "Data provided by CoinGecko". `history()` bucket giá thành nến M1; `v` = volume 24h tại điểm cuối bucket (không phải volume M1 — đã sửa lỗi cộng dồn)          |
| **goldApi.dev Free (mới)**        | Vàng cross-check              | Adapter thật, test bằng mock; **chưa test live (cần key)**. Key miễn phí, 100 req/giờ; không có OHLC free nên `history()` báo lỗi rõ ràng, không bịa nến. 2 symbol poll 60s = 120 req/giờ **vượt** free — dùng 2 symbol phải tăng chu kỳ ≥ 120s. Dùng thương mại được với điều kiện hiển thị link tới goldapi.dev                                                                         |
| **Frankfurter v2 (mới)**          | FX daily reference            | Adapter thật, test bằng mock. Không cần key, không quota, dùng thương mại được. XAU chỉ là reference rate NGÀY (không phải giá live); `history()` trả nến ngày                                                                                                                                                                                                                            |
| **MT5 bridge**                    | Giá trùng broker              | **Giữ skeleton** — không có cách gọn (terminal không tự xuất giá ra file/pipe nếu không có EA/script; cần terminal + IPC + EA là một tích hợp riêng, ngoài v1.0; tài liệu để MT5 cho v2). Lý do ghi ở ADR-0005 §6                                                                                                                                                                         |
| **MarketAux Free (mới)**          | Tin tức + sentiment           | Adapter thật, test bằng mock + fixture; **chưa test live (cần token)**. 100 req/ngày, 3 bài/req. Mapping entity vàng (`GOLD`/`XAU`) chưa kiểm chứng thực tế. Điều khoản thương mại gói free chưa đọc được                                                                                                                                                                                 |
| **FXMacroData Always Free (mới)** | Lịch kinh tế USD              | Adapter thật, test bằng mock + fixture lấy từ response thật 29/11. Tier free **CÓ lịch tương lai** (`GET /v1/calendar/usd`, không key, 100 req/ngày); forecast luôn `undefined` ở free (cần key Individual) — không bịa số. Điều khoản thương mại tier free chưa đọc được                                                                                                                 |
| **FRED (mới)**                    | Bối cảnh vĩ mô lịch sử        | Adapter thật, test bằng mock; **chưa test live (cần key miễn phí)**. Chỉ là dữ liệu đã công bố (CPI, UNRATE, FEDFUNDS, DGS10), KHÔNG phải lịch sự kiện tương lai. Bắt buộc attribution "Federal Reserve Bank of St. Louis" khi hiển thị                                                                                                                                                   |

Các nguồn đã LOẠI sau kiểm chứng (ghi trong ADR-0005/0007 để khỏi làm
lại): Forex Factory (không có API chính thức, cấm sao chép), Yahoo
Finance (không API chính thức, rủi ro điều khoản), NewsAPI free (delay
24h, cấm production), Finnhub / Trading Economics (lịch kinh tế chỉ ở
gói trả phí cao — upgrade path khi có ngân sách), exchangerate.host và
metals-api.com (gói free không dùng được), MetalAPI (chỉ dự phòng,
30 req/tháng, snapshot ngày).

### 4.2. Tổng hợp đa nguồn (ADR-0006)

- Mỗi symbol có nguồn chính cấu hình được (mặc định ADR-0002: Binance
  cho coin, Twelve Data cho vàng); nguồn phụ đối chiếu chéo.
- **KHÔNG gộp bừa giá vàng thành trung bình:** giá chuẩn để dựng nến /
  làm chỉ báo luôn là giá nguồn chính; nguồn phụ chỉ đối chiếu, báo lệch
  và fallback. `activePrice` chỉ lấy giá của provider đang active
  (đã có test explicit: lệch 6 pip > ngưỡng 5 pip vẫn giữ giá nguồn chính).
- Phát hiện lệch giá: pip cho vàng/forex (mặc định 5 pip, XAUUSD pip =
  0,1), % cho coin (mặc định 0,1%); event theo chuyển trạng thái
  (`source:divergence`, `source:divergence-resolved`, `source:failover`,
  `source:unavailable`) để tránh spam.
- Fallback theo thứ tự ưu tiên khi nguồn chính down; **không có
  hysteresis** — nguồn chính hồi phục thì quay về ngay (ghi rõ lý do +
  nguy cơ flap; bổ sung hysteresis sau chỉ khi có bằng chứng thực tế).
- Chưa kiểm tra độ cũ của giá (staleness): nguồn phụ ngừng đẩy tick
  nhưng vẫn `connected` thì giá cũ vẫn được so sánh — ghi trong ADR-0006,
  bổ sung khi nối provider thật.
- 4 event mới chưa thêm vào `GoldPulseEvents` (`event-bus.ts`) — hẹn
  Giai đoạn 6 / khi nối dây UI.

### 4.3. Lấy dữ liệu chủ động + lưu trữ (ADR-0006)

- `IngestionService` chạy nền theo lịch (chu kỳ cấu hình được, riêng theo
  symbol), gọi `history()` của nguồn chính, chỉ lưu nến M1 đã đóng,
  watermark chỉ tiến khi thành công; timer/`now()` inject được (test
  bằng đồng hồ giả); `start()` 2 lần không tạo thêm timer.
- Interface `CandleStore` (lưu/đọc nến M1, truy vấn gap, prune) +
  `InMemoryCandleStore` chạy trong Node. Chỉ lưu M1 gốc; nến gộp tính
  lại từ M1 khi đọc. Prune 180 ngày (`M1_RETENTION_DAYS = 180`).
- **Chưa có lưu trữ bền:** chỉ có in-memory — dữ liệu ingestion mất khi
  app tắt. SQLite qua tauri-plugin-sql để GĐ3/GĐ6 nối sau (interface đã
  thiết kế sẵn; `main.rs` hiện chỉ là main tối thiểu, chưa có plugin SQL).
- Chưa nối dây thực tế với Hub/UI hay provider thật; ingestion lấy
  provider nguồn chính qua hàm `getProvider` do bên gọi cấp.

### 4.4. Market-context (ADR-0007)

- Package mới `@goldpulse/market-context`: `INewsSource` /
  `ICalendarSource` cắm được; mapping sự kiện↔symbol bằng bảng quy tắc mở
  (Fed/CPI/NFP → cả 4 symbol; từ khóa gold → chỉ vàng/bạc; crypto → chỉ
  coin; không khớp → `symbols: []`, không đoán mò); khớp quy tắc = định
  danh (slug HOẶC keyword) AND currency; cờ tác động cao
  (`impact === "high"`).
- KHÔNG làm logic tạm dừng cảnh báo quanh sự kiện (đó là GĐ4); không nối
  EventBus/UI (để GĐ3).
- Attribution bắt buộc khi hiển thị (GĐ3 phải nhớ gắn): CoinGecko
  ("Data provided by CoinGecko"), FRED ("Federal Reserve Bank of
  St. Louis"), goldApi.dev (link gần chỗ hiển thị giá).

### 4.5. Khác

- **Không có chỉ báo AI nào trong phần này** (AI làm riêng sau phần này,
  dùng dữ liệu đa nguồn đã làm giàu — interface lấy dữ liệu đã giữ sạch).
- Không làm UI (GĐ3), không làm cảnh báo (GĐ4), không đặt lệnh.
- Không hard-code API key, không ghi key vào log, không log URL chứa key
  (đã rà soát độc lập); không import React hay API Tauri trong
  `packages/*`.
- Branch coverage < 80% ở 4 file mới (oanda 71,66%, coingecko 75,71%,
  fxmacrodata 73,68%, fred 76,47%) — lines đều ≥ 80% (ngưỡng phần này
  tính theo lines như các giai đoạn trước); bổ sung test nhánh sau nếu cần.
- Sửa trong quá trình kiểm chứng (bởi điều phối viên, trước commit):
  lỗi định dạng Prettier ở ADR-0006; CoinGecko `history()` cộng dồn
  volume tích lũy 24h (đã sửa thành giá trị điểm cuối bucket + cập nhật
  test); comment sai ở `frankfurter.ts` về số call; ghi chú lockfile lỗi
  thời ở ADR-0007 (đã cập nhật sau khi lockfile xong).

## Kết luận

Tiêu chí xong của phần mở rộng **đạt đầy đủ ở phía code + test + CI**:
adapter AllTick + OANDA xong (mock), 3 nguồn uy tín khác được thêm sau
kiểm chứng (CoinGecko, goldApi.dev, Frankfurter), quy tắc tổng hợp đa
nguồn được test, ingestion chủ động được test bằng đồng hồ giả, module
tin tức/lịch lấy được từ nguồn đã kiểm chứng và gắn sự kiện đúng mã,
coverage lines ≥ 80%, CI xanh, `.msi` tải được. Phần còn lại cần key /
tài khoản thật của người dùng để kiểm chứng live: key AllTick (mã vàng,
đơn vị timestamp K-line), tài khoản + token + accountID OANDA, key
MarketAux / FRED / goldApi.dev / CoinGecko Demo (tất cả miễn phí).
Đề xuất tiếp theo: 2 chỉ báo AI (đã chốt cả hai loại, dùng dữ liệu đa
nguồn đã làm giàu) khi người dùng đồng ý.
