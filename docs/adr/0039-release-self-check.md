# ADR-0039 — Tự kiểm trong job release: xác minh chữ ký updater + URL trong latest.json

Ngày: 2026-12-02. Trạng thái: đã triển khai trên nhánh `hotfix/release-self-check`
(rebase lên main `d4236ca` sau khi PR #13 merge 09:04); PR #14 đã mở
(draft); R7 QC lần 1 KHÔNG ĐẠT 75/100, 1 Critical (C-01: thiếu bước giải
mã base64 file `.sig` trước khi đưa cho minisign -V) — đã sửa theo đúng
mẫu R7 đưa, chờ QC lại.
Đề xuất: R7 (báo cáo QC release v0.1.0, sau lỗi R-01). Giao: R4.

## 1. Vấn đề

Bản phát hành v0.1.0 lọt lỗi R-01 (Critical): URL trong `latest.json` dùng
tên file có dấu cách (`GoldPulse Desktop_...`) thay vì tên asset thật
(`GoldPulse.Desktop_...`) → HTTP 404 → updater không tải được bản mới.
Lỗi này chỉ bị phát hiện khi R7 kiểm tay sau phát hành. Cùng họ lỗi: sai
cặp khóa ký updater (B36) — job build chỉ cảnh báo ở log bước 8 mà
không fail. **Job release phải tự bắt được hai họ lỗi này, không chờ
kiểm tay.**

## 2. Quyết định

Thêm 2 bước tự kiểm vào job `release` trong `.github/workflows/windows.yml`:

### 2a. Trước phát hành — "Kiem tra chu ky updater (.msi.sig)"

- Cài minisign qua Chocolatey (`choco install minisign -y`; README chính
  thức của minisign ghi `choco install minisign` cho Windows). Sau khi
  cài, bước kiểm tra `Get-Command minisign` để lỗi rõ ràng nếu không
  gọi được (L-06).
- Giải mã base64 pubkey từ `tauri.conf.json` (`plugins.updater.pubkey`)
  ra file `.pub` tạm, chạy `minisign -V -p <pub> -m <.msi> -x <.sig>`.
  minisign tự xử lý định dạng `"ED"` (prehash Blake2b-512) của Tauri.
- **File `.sig` của Tauri phải được giải mã base64 ra text trước khi
  đưa cho minisign -V (C-01, QC PR #14):** nội dung file `.msi.sig`
  (448 byte) KHÔNG phải text chữ ký minisign 4 dòng — nó là base64
  của text đó (bắt đầu bằng `dW50cnVzdGVkIGNvbW1lbnQ6...`, giải mã ra
  336 byte bắt đầu bằng `untrusted comment: signature from tauri
secret key`). Đưa thẳng file base64 cho `-V` thì minisign fail
  `Untrusted signature comment too long` (exit 2) dù chữ ký đúng.
  Bước giải mã (dùng đúng mẫu giải mã pubkey đã có trong bước):
  `$sigDecoded = Join-Path $env:RUNNER_TEMP "goldpulse-updater.sig.txt"`;
  `[IO.File]::WriteAllBytes($sigDecoded, [Convert]::FromBase64String((Get-Content $sigFile -Raw).Trim()))`;
  rồi `-x $sigDecoded`. Bằng chứng chạy thật minisign 0.12 trên file
  v0.1.0 thật (R7, QC PR #14): **TEST A** (đưa file base64 thẳng vào
  `-V`) → FAIL exit 2; **TEST B** (giải mã ra text trước rồi `-V`) →
  **VALID exit 0** (`Signature and comment signature verified`);
  **TEST C** (sửa 1 byte vào `.msi` rồi `-V`) → FAIL exit 1
  (`Signature verification failed`) — bước kiểm có ý nghĩa, bắt được
  file bị sửa.
- **Đặt SAU bước ký Authenticode** để kiểm đúng file `.msi` CUỐI CÙNG
  sẽ phát hành. Hệ quả có chủ ý: nếu ký Authenticode sửa `.msi` sau
  khi Tauri ký updater thì bước này fail đúng — lúc đó phải đổi thứ tự
  ký (Authenticode trước, Tauri ký sau), không được bỏ qua bước kiểm.
  Hiện chưa có chứng thư Authenticode nên `.msi` không bị sửa sau khi
  Tauri ký; bước kiểm xác minh trực tiếp chữ ký Tauri.
- Fail thì job dừng TRƯỚC khi tạo Release.

### 2b. Sau phát hành — trong bước "Soan latest.json + tao GitHub Release"

Sau `gh release create` thành công:

1. Tải lại `latest.json` vừa phát hành từ
   `releases/download/<tag>/latest.json` (thử tối đa 3 lần, cách 10s —
   chống trễ CDN; `curl.exe`, bắt buộc `-L` vì URL trả 302; lưu ý
   `curl` trong PowerShell là alias của Invoke-WebRequest nên phải gọi
   `curl.exe`).
2. Kiểm tra URL trong trường `platforms.windows-x86_64.url` trả về
   **HTTP 200** (`curl.exe -w "%{http_code}" -L`).
3. Kiểm tra trường `signature` trong file vừa tải **khớp đúng nội dung
   file `.sig` local** (job đã đọc nội dung này làm `signature` lúc
   soạn latest.json — so sánh chuỗi trực tiếp).
4. Bất kỳ kiểm tra nào fail → job fail to, kèm thông điệp: Release ĐÃ
   TỒN TẠI nhưng updater sẽ hỏng — sửa `latest.json` (upload lại qua
   trang Release, API upload không dùng được) hoặc xóa release rồi chạy
   lại job.

### 2c. Sửa comment cũ (theo dõi từ QC PR #9)

Header comment của job `release` ghi ".msi.zip + .sig" — sai từ PR #9
(Tauri v2 không tạo `.msi.zip`). Sửa thành ".msi + .msi.sig".

## 3. Kiểm chứng trước khi nộp PR (chạy thật, 2026-12-02)

- **Chữ ký v0.1.0 thật xác minh được bằng đúng logic bước 2a:**
  tải `.msi` + `.msi.sig` + `latest.json` từ Release v0.1.0, giải mã
  pubkey từ `tauri.conf.json` (key ID A6313D0EB70F5595), kiểm Ed25519
  trên Blake2b-512(.msi) với sigalg `"ED"` (prehash) bằng pynacl —
  kết quả **SIGNATURE VALID**, key ID trong chữ ký khớp pubkey.
  (Khớp độc lập với kết luận QC của R7.)
- **latest.json thật:** trường `signature` khớp đúng nội dung file
  `.sig` (448 ký tự, byte-identical); URL trong đó là tên asset thật
  (dấu chấm); `.msi` tải về sha256 `e86cf3a3...` khớp bản gốc.
- YAML của workflow parse được; bước mới nằm đúng vị trí trong job
  `release` (sau ký Authenticode, trước soạn latest.json).
- **Kiểm lệnh minisign thật (sau QC PR #14, 2026-12-02):** tải
  minisign 0.12 chính thức (jedisct1/minisign, bản Linux) và chạy
  đúng lệnh trong workflow trên file v0.1.0 thật: TEST A (đưa file
  `.sig` base64 thẳng vào `-V`, như bản PR đầu) → FAIL exit 2
  `Untrusted signature comment too long` (đúng lỗi C-01 R7 tìm ra);
  TEST B (giải mã `.sig` ra text trước rồi `-V`, như bản đã sửa) →
  **VALID exit 0** (`Signature and comment signature verified`);
  TEST C (sửa 1 byte vào `.msi` rồi `-V`) → FAIL exit 1
  (`Signature verification failed`).
- Vitest toàn bộ + coverage, typecheck root + desktop, ESLint,
  Prettier, Vite build (chạy thật trên nhánh sau khi rebase lên main
  `d4236ca`, 2026-12-02): **134 file, 1107/1107 pass** (= baseline
  main mới sau khi PR #13 merge, đúng vì PR này không sửa code app);
  coverage Lines **97.83%** | Branches **89.34%** | Functions
  **97.65%** (≈ baseline 97.83/89.37/97.65; lệch nhánh 0,03 điểm là
  dao động giữa các lần chạy — xem L-03 QC PR #14); typecheck,
  ESLint, Prettier (trên file đổi), Vite build (15.33s) đều đạt.
  (Một lần chạy có 1 fail ở `series.test.ts` — test này đã biết là
  flaky từ hotfix #3: chạy lại toàn bộ thì xanh 1107/1107.)

## 4. Giới hạn đã biết (ghi rõ, không giấu)

- **Job `release` chỉ chạy khi push tag `v*` nên PR CI không chạy được
  hai bước mới** (giống PR #7 trước đây). Lần kiểm thật đầu tiên là
  bản phát hành có tag tiếp theo (v0.2.0, 04/12). PR này chỉ kiểm được
  YAML + code app không đổi + build job xanh.
- Bước 2a phụ thuộc Chocolatey có gói `minisign` và mạng trên runner;
  cài thất bại thì job fail rõ ràng (không lặng lẽ bỏ qua).
- Bước 2b fail SAU khi Release đã tạo — đúng thiết kế (fail to còn
  hơn lặng lẽ phát hành bản hỏng), nhưng cần người sửa tay theo thông
  điệp lỗi (xem §2b.4).
