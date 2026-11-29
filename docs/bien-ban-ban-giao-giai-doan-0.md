# Biên bản bàn giao — Giai đoạn 0: GoldPulse Desktop (v0.1.0-phase0)

Ngày: 2026-11-29 · Dự án: GoldPulse Desktop — app desktop Windows xem biểu đồ nến
realtime vàng XAUUSD / crypto, 15 chỉ báo chuẩn, cảnh báo mua/bán 2 tầng.
v1.0 chỉ phân tích và cảnh báo, KHÔNG đặt lệnh thật.
Tài liệu thiết kế: `Ta_i_lie__u_kie__n_tru_c___thie__t_ke_____App_Trading_Desktop_Windows__Va_ng_Crypto_realtim.pdf`
(Claude, 28/11/2026, 20 trang). Phạm vi: CHỈ Giai đoạn 0 trong mục 11.

## 1. Mã nguồn và repo

- **Repo GitHub chính: https://github.com/hungtqno1/trading-tool.git**
  (do người dùng cung cấp ngày 2026-11-29; remote `origin` đã gắn vào repo
  local — kiểm chứng bằng `git remote -v`).
- **Mã nguồn local: `~/workspace/goldpulse/`** (monorepo pnpm, Git local).
- **Commit/tag Giai đoạn 0:** tag `v0.1.0-phase0` = `83b3c18` local
  ("Fix YAML quoting in windows.yml"). 3 commit scaffold + 1 commit cập nhật
  liên kết repo và biên bản này (xem `git log`).
- **ĐÃ ĐẨY CODE LÊN GITHUB (29/11/2026, ~10:51).** Đẩy qua Git Data API
  (SSH bị proxy của máy ảo chặn; token fine-grained PAT của người dùng,
  đã thêm quyền Workflows: Read and write vì push chạm
  `.github/workflows`). Remote `main` = `da94569` lúc đầu, sau 3 lần sửa
  CI (xem mục 4, các mục 11–13) hiện tại = `aa64672` (7 commit local).
  Lưu ý: helper đẩy rebuild lại toàn bộ chuỗi commit trên đầu nhánh hiện
  tại nên SHA remote khác SHA local, nhưng nội dung từng commit giống hệt;
  tag `v0.1.0-phase0` vẫn trỏ vào commit mang đúng nội dung Giai đoạn 0
  (remote `50bee07`, tổ tiên của main). Kiểm chứng: `git ls-remote` ẩn
  danh và API `refs` đều trả đúng SHA.
- **Bản web chạy được (Giai đoạn 0):** web artifact slug `goldpulse-desktop`
  (v1, live) — khung giao diện trống đúng layout mục 9, cùng mã React/TypeScript
  với `apps/desktop/src`. Mở được ngay trong Muse; không thay thế bộ cài `.msi`.

## 2. Hướng dẫn build / cài đặt

Yêu cầu: Node.js 22+, pnpm 10 (`npm install -g pnpm@10`), Rust stable
(chỉ cần để build Tauri ra `.msi`).

```bash
git clone https://github.com/hungtqno1/trading-tool.git   # sau khi code đã được đẩy lên
cd trading-tool            # thư mục repo (tên thư mục theo repo GitHub)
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

CI (`.github/workflows/windows.yml`, đã xác minh parse YAML hợp lệ, 11 bước):
windows-latest → setup Node 22 + pnpm 10 + Rust stable → `pnpm install
--frozen-lockfile` → test → typecheck → build Vite → `tauri build` →
upload `.msi` làm artifact (`goldpulse-desktop-msi`). Bước ký số code signing
đang tắt (`if: false`, placeholder — cần chứng thư + secrets, chưa có).

## 3. Báo cáo test (kiểm chứng độc lập bởi điều phối viên, 29/11/2026)

| Kiểm tra                                | Kết quả                                                                                                                                                                                                                                             |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test` (Vitest, chạy lại độc lập)  | **34/34 pass, 0 fail** — 9 file test                                                                                                                                                                                                                |
| `pnpm test:coverage` (chạy lại độc lập) | **96,58% lines · 94,96% branches · 89,87% functions** (vượt ngưỡng NFR-10 ≥ 80%)                                                                                                                                                                    |
| `pnpm typecheck`                        | Sạch (0 lỗi)                                                                                                                                                                                                                                        |
| `pnpm lint` (ESLint)                    | Sạch (0 lỗi, 0 warning)                                                                                                                                                                                                                             |
| Prettier `--check .`                    | Sạch                                                                                                                                                                                                                                                |
| `pnpm build:desktop` (tsc + Vite)       | Thành công: `dist/index.html` + JS 151,40 kB (gzip 48,96 kB)                                                                                                                                                                                        |
| `git log` / `git tag` / `git status`    | 3 commit scaffold, tag `v0.1.0-phase0` = `83b3c18`, working tree sạch                                                                                                                                                                               |
| Web artifact `goldpulse-desktop`        | Audit đạt (không lỗi console, không finding bảo mật/nội dung); probe lái thử thành công: qua FirstRunModal, đổi tab BTCUSDT + khung H1, khung tùy biến M7 với đếm ngược chạy, kiểu nến Heikin Ashi, layout 4 ô, thêm mã SOLUSDT, thu gọn panel phải |

Test bao phủ: gộp nến M1→M9/M20/M45 (mốc UTC, OHLC đúng — TC-01),
EventBus, ServerClock (sync offset, timeUntilClose), registry đủ 15 chỉ báo +
defaults đúng mục 7 + giới hạn 10 (TC-12), state machine đủ 3 luồng
(happy path, CANCELLED, ARMED→IDLE) + TC-07 lead time M1→30s, providers
skeleton + ReplayProvider đọc CSV/subscribe, backtest stub.
Chi tiết provider: xem `docs/providers-verification.md`.

## 4. Việc chưa làm / làm khác tài liệu (kèm lý do)

1. **File `.msi` thật ĐÃ CÓ; CI ĐÃ XANH (29/11/2026, ~11:24).**
   Lần chạy CI thứ 4 "Windows build" #46224271150 (head `aa64672`) kết
   luận success; artifact `goldpulse-desktop-msi` 2.603.239 byte (~2,48 MB),
   tạo 04:24:09Z, chưa hết hạn — tải tại trang lần chạy (mục Artifacts).
   Trước đó 3 lần chạy thất bại, mỗi lần sửa một lỗi (xem các mục 11–13).
   Việc còn lại: mở file `.msi` trên máy Windows 10/11 thật để kiểm tra
   cài đặt và mở ra cửa sổ trống (TC-15) — thuộc về người dùng / Giai đoạn 6.
   Đã ghi `docs/adr/0001-web-artifact-truoc-tauri-msi.md`: Giai đoạn 0 giao bản web
   artifact trước; Tauri + CI chuẩn bị sẵn, build `.msi` trên GitHub Actions
   sau khi đẩy code lên repo trên.
2. **Code signing chỉ là bước placeholder** trong CI (`if: false`) — chưa có
   chứng thư + secrets, không bịa secret nào.
3. **Chưa gọi mạng thật, chưa xử lý API key.** 5 adapter là skeleton ném lỗi
   `not implemented in Phase 0`; chỉ `ReplayProvider` hoạt động (đọc CSV
   fixture). Không hard-code key, không ghi key vào log. Công thức toán 15
   chỉ báo chưa implement (Giai đoạn 2); engine cảnh báo đầy đủ chưa
   implement (Giai đoạn 4); backtest chỉ stub (Giai đoạn 5).
4. **Tài liệu thiết kế ghi sai / lỗi thời về provider** (đã kiểm chứng trên
   docs chính thức ngày 29/11/2026, chi tiết trong
   `docs/providers-verification.md`):
   - AllTick "gói free có tick realtime" là **sai** — gói free chỉ có latest
     price/K-line lịch sử (hiệu lực 7 ngày); tick XAUUSD cần gói trả phí;
     giá AllTick **chưa xác minh** trên trang chính thức.
   - Binance `@kline_1m` chỉ cập nhật mỗi 2 giây → không đạt NFR-01 ≤ 500 ms
     nếu dùng làm nguồn tick; phải dùng `@trade` cho tick realtime.
   - Twelve Data "170 ms" là đúng, nhưng full WebSocket chỉ từ gói Pro;
     gói free giới hạn 8 credit/phút, 800/ngày, WS trial 1 connection/8
     symbol; gói free **cấm dùng thương mại** — cần xác nhận giấy phép trước
     khi phát hành; giá các gói khoảng Grow $29–$79, Pro $99–$229/tháng
     (hai nguồn chính thức mâu thuẫn mức trần/sàn).
   - Khuyến nghị: coin dùng Binance ($0); vàng dev/test dùng Twelve Data
     free, production cần Pro.
5. **Fixture CSV ban đầu sai mốc thời gian** (base epoch ra 06/11/2026 thay vì
   28/11/2026) — đã sửa thành `1795824000000` = 2026-11-28 00:00:00 UTC.
6. **pnpm chưa có sẵn trên máy ảo** — đã cài pnpm 10.34.9 qua npm global;
   dùng đúng pnpm workspaces như mục 10 (không rơi về npm workspaces).
7. **Quirk filesystem VM:** `pnpm add` lỗi `EPERM chown` trên lockfile —
   xử lý bằng cách thêm tay 2 dep vào `package.json`, xóa lockfile và
   `pnpm install` lại.
8. **YAML workflow từng lỗi parse** (dấu `:` trong plain scalar) — đã sửa
   bằng cách quote toàn bộ giá trị `run:`, đã xác minh `yaml.safe_load` OK
   (11 bước).
9. **Coverage lần đầu chỉ 73,42%** (dưới ngưỡng 80% tự đặt, do các file
   skeleton chưa được import) — đã bổ sung test cho toàn bộ 5 adapter
   skeleton, `createStatusSubject`, `timeframeToMs`, subscribe/unsubscribe
   của Replay → lên 96%+.
10. **CI lần 1 thất bại ở "Setup pnpm"** (run #46222215257, 16 giây):
    workflow truyền `version: "10"` cho `pnpm/action-setup@v4` trong khi
    `package.json` gốc đã pin `packageManager: pnpm@10.34.9` — action báo
    lỗi "Multiple versions of pnpm specified". Đã sửa: bỏ `version:` khỏi
    workflow, packageManager là nguồn duy nhất (commit `2c066e3`).
11. **CI lần 2 thất bại ở "Build Tauri (.msi)"** (run #46222643233):
    `tauri-build` báo `icons/icon.ico not found` — thư mục
    `src-tauri/icons/` không tồn tại. Đã sửa: tạo bộ icon bằng
    `tauri icon` từ ảnh nguồn 1024×1024 tự vẽ (nền xanh đậm + nến vàng +
    đường pulse — icon tạm, thay bằng logo thật sau nếu muốn), giữ lại bộ
    chuẩn desktop 7 file (`icon.png`, `32x32.png`, `64x64.png`,
    `128x128.png`, `128x128@2x.png`, `icon.ico`, `icon.icns`), bỏ các
    file iOS/Android/AppX thừa (commit `7c8485c`).
12. **CI lần 3 thất bại ở bước đóng gói MSI** (run #46223392461): app đã
    biên dịch xong thành `.exe` nhưng WiX báo "Couldn't find a .ico icon"
    — `tauri.conf.json` mục `bundle` không có khóa `icon` (danh sách mặc
    định của Tauri 2 chỉ gồm PNG, WiX bắt buộc cần `.ico`). Đã sửa: thêm
    khóa `icon` gồm 5 file vào mục `bundle` (commit `ee29ce4`). Lần chạy
    CI thứ 4 sau đó xanh (xem mục 1).

## Kết luận Giai đoạn 0

Tiêu chí xong theo mục 11 ("CI xanh; tải về được file .msi mở ra cửa sổ
trống") đạt **đầy đủ ở phía build**: scaffold + test + giao diện trống đã
xong và kiểm chứng được; CI xanh, file `.msi` đã tải được (run #46224271150,
artifact `goldpulse-desktop-msi` 2.603.239 byte). Phần còn lại là kiểm tra
trên máy Windows thật: cài `.msi` và mở ra cửa sổ trống (TC-15) — thuộc về
người dùng / Giai đoạn 6; code signing vẫn là placeholder (chưa có chứng
thư). Đề xuất: người dùng tải `.msi` từ trang lần chạy CI về cài thử trên
Windows; nếu mở ra cửa sổ trống đúng layout thì Giai đoạn 0 coi như hoàn
tất, chuyển sang Giai đoạn 1 (core + provider Binance/Replay/Twelve Data,
gộp nến N phút, đồng hồ server) khi người dùng đồng ý.
