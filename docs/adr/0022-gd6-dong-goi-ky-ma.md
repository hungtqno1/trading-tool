# ADR-0022 — GĐ6 đóng gói + ký mã (NFR-09): .msi duy nhất ≤ 30 MB, ký số qua GitHub Secrets

- **Ngày:** 2026-11-30
- **Người viết:** Nhóm A — Đóng gói + Ký mã, Giai đoạn 6
- **Trạng thái:** Chấp nhận
- **Liên quan:** Tài liệu thiết kế §5 (bảng công nghệ: build GitHub
  Actions + ký số bằng chứng thư code signing), §11 (tiêu chí GĐ6:
  "Bộ cài ký số, cài sạch trên Windows 10 và 11"), NFR-09 (".msi
  ≤ 30 MB, ký số để tránh cảnh báo SmartScreen"), TC-15 (cài trên
  Windows 10 và 11 sạch: cài, chạy, gỡ không lỗi; không cảnh báo
  SmartScreen nếu đã ký), ADR-0009 (SQLite dời sang GĐ6 — không
  liên quan nhóm A), ADR-0021 (trạng thái GĐ5: .msi 3.055.627 byte,
  CI xanh).

> **Không phải khuyến nghị đầu tư.** v1.0 chỉ phân tích + cảnh báo,
> không đặt lệnh thật.

## Bối cảnh

GĐ6 là giai đoạn cuối. Trước GĐ6, `.msi` đã build được qua CI
Windows (GĐ5: 3.055.627 byte, CI xanh) nhưng bước ký số trong
`.github/workflows/windows.yml` chỉ là placeholder `if: false` —
chưa có chứng chỉ, chưa có cơ chế secret, và không có guard nào
chặn `.msi` vượt 30 MB. NFR-09 yêu cầu cả hai: kích thước ≤ 30 MB
**và** ký số. Chứng chỉ code signing là tài sản của người dùng
(phải mua từ CA), không thể bịa, không thể tự tạo rồi tuyên bố đã
ký — nên cơ chế CI phải chạy được cả khi chưa có chứng chỉ (skip
an toàn, CI vẫn xanh) và phải ghi rõ trạng thái chưa ký ở mọi nơi
người đọc có thể thấy.

## Quyết định

### 1. `tauri.conf.json`: KHÔNG đổi — đã đúng, đã kiểm chứng

Rà soát `apps/desktop/src-tauri/tauri.conf.json` ngày 2026-11-30:

| Hạng mục                     | Giá trị hiện tại                                                            | Kết luận                                                                                                                           |
| ---------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `bundle.active`              | `true`                                                                      | Đúng                                                                                                                               |
| `bundle.targets`             | `["msi"]`                                                                   | Đúng — đúng một file `.msi`, không kèm NSIS/exe rời                                                                                |
| `bundle.category`            | `"Finance"`                                                                 | Đúng                                                                                                                               |
| `bundle.icon`                | 5 mục: `32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.png`, `icon.ico` | Đúng — cả 5 file đều tồn tại trên đĩa; `icon.ico` là file icon Windows thật (6 kích thước 16–256, đã kiểm bằng `file`)             |
| `productName` / `identifier` | `GoldPulse Desktop` / `com.goldpulse.desktop`                               | Đúng, nhất quán                                                                                                                    |
| `version`                    | `0.1.0`                                                                     | Nhất quán ở cả 4 nơi: `tauri.conf.json`, `Cargo.toml`, `package.json` gốc, `apps/desktop/package.json` (đã khóa bằng test, xem §4) |

Không thêm `bundle.windows.certificateThumbprint` hay
`timestampUrl`: thumbprint gắn với chứng chỉ cụ thể trong kho
chứng chỉ Windows của máy build — ghi một giá trị giả vào repo
trước khi có chứng chỉ thật là bịa cấu hình. Khi người dùng có
chứng chỉ, CI ký file `.msi` sau khi build (xem §2) nên không cần
khai thumbprint trong `tauri.conf.json`.

**Version giữ `0.1.0`.** Việc nâng lên `1.0.0` là quyết định phát
hành (đổi ở cả 4 file cùng lúc + tag) thuộc về người dùng / agent
tích hợp lúc chốt release, không phải việc kỹ thuật của nhóm A.

### 2. Ký số trong CI: bước thật, gated bằng secret, skip an toàn

Placeholder `if: false` được thay bằng bước ký thật trong
`.github/workflows/windows.yml` (đặt giữa bước "Build Tauri (.msi)"
và bước "Upload .msi artifact" — artifact upload lên phải là file
đã ký, nếu có ký):

- **Điều kiện chạy:** `if: secrets.WINDOWS_CERTIFICATE != ''`.
  Chưa có secret → bước bị bỏ qua, CI vẫn xanh. Với pull request
  từ fork, GitHub không cấp secret nên bước cũng tự skip.
- **Công cụ:** `signtool` trong Windows SDK, có sẵn trên runner
  `windows-latest` (tìm bằng
  `C:\Program Files (x86)\Windows Kits\10\bin\*\x64\signtool.exe`;
  nếu không tìm thấy mà secret đã có thì fail rõ ràng, vì đó là
  lỗi cấu hình runner thật, không phải trường hợp skip).
- **Lệnh ký:** `signtool sign /fd sha256 /tr
http://timestamp.digicert.com /td sha256` (timestamp RFC 3161 —
  chữ ký còn giá trị kiểm chứng sau khi chứng chỉ hết hạn).
  Sau khi ký, chạy `signtool verify /pa` để xác nhận chữ ký; verify
  fail thì CI fail.
- **Bảo mật:** file PFX chỉ tồn tại trong `$RUNNER_TEMP` trong lúc
  chạy bước ký, ghi từ secret base64 bằng
  `[IO.File]::WriteAllBytes`, và luôn bị xóa trong khối `finally`
  kể cả khi ký lỗi. Mật khẩu chỉ đi qua biến môi trường của bước,
  không in ra log. Không có chứng chỉ, key hay mật khẩu nào được
  đưa vào repo, file, log hay biên bản.
- **Phạm vi ký:** chỉ ký file `.msi` ngoài. SmartScreen đánh giá
  chữ ký của chính file `.msi` người dùng tải về, nên như vậy là
  đủ cho TC-15 ("không cảnh báo SmartScreen nếu đã ký"). File
  `.exe` bên trong `.msi` vẫn chưa ký — muốn ký cả exe phải ký
  trước khi đóng gói (can thiệp vào bước bundle của Tauri), để
  dành cho cải tiến sau, không làm trong GĐ6.

### 3. Tên secret + cách người dùng cung cấp chứng chỉ

| Secret (repo → Settings → Secrets and variables → Actions) | Nội dung                                                                                                                    |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `WINDOWS_CERTIFICATE`                                      | File chứng chỉ code signing định dạng PFX (`.pfx`/`.p12`, gồm cả private key), mã hóa base64, **một dòng, không ngắt dòng** |
| `WINDOWS_CERTIFICATE_PASSWORD`                             | Mật khẩu của file PFX                                                                                                       |

Các bước cho người dùng:

1. Mua chứng chỉ code signing OV hoặc EV từ một CA (ví dụ
   DigiCert, Sectigo). EV được SmartScreen tin ngay; OV cần thời
   gian tích lũy uy tín (reputation) trước khi hết cảnh báo hoàn
   toàn — đây là hành vi của Microsoft, không phải lỗi của bộ cài.
2. Xuất chứng chỉ kèm private key ra file `.pfx` và đặt mật khẩu
   mạnh.
3. Mã hóa base64 (PowerShell):
   `[Convert]::ToBase64String([IO.File]::ReadAllBytes("cert.pfx"))`
   rồi dán toàn bộ chuỗi một dòng vào secret
   `WINDOWS_CERTIFICATE`; dán mật khẩu vào secret
   `WINDOWS_CERTIFICATE_PASSWORD`.
4. Push lại (hoặc chạy lại workflow): bước ký sẽ chạy, và log CI
   hiện kết quả `signtool verify`. Khi hết hạn chứng chỉ thì thay
   secret mới — không cần sửa code.
5. **Không** commit file `.pfx`, **không** gửi chứng chỉ/mật khẩu
   qua chat, email hay bất kỳ kênh nào khác ngoài trang Secrets
   của repo.

### 4. Trạng thái hiện tại: .msi CHƯA KÝ

**Bản `.msi` hiện tại (GĐ5, 3.055.627 byte) và mọi bản build từ CI
cho tới khi người dùng cung cấp chứng chỉ đều CHƯA KÝ.** Windows
sẽ hiện cảnh báo SmartScreen khi chạy file chưa ký; người dùng
cần chọn "More info → Run anyway" để cài. Đây là trạng thái đúng
và được ghi rõ ở ba nơi: comment trong workflow, bước CI "Ghi chú
ký số (khi chưa có chứng chỉ)" (luôn chạy khi chưa có secret, in
dòng `CHUA KY` vào log CI), và ADR này. Không có chứng chỉ giả,
không tự ký, không tuyên bố đã ký.

### 5. Guard kích thước NFR-09 trong CI

Thêm bước "Kiểm tra kích thước .msi (NFR-09 <= 30 MB)" chạy **sau**
bước ký (chữ ký số làm tăng kích thước vài KB) và **trước** bước
upload: đọc file `.msi`, in kích thước ra log, fail CI nếu vượt
30.000.000 byte (ngưỡng thập phân, đúng chữ NFR-09). Trước GĐ6
không có guard này — một lần bundle phình to sẽ lọt ra artifact
mà không ai biết.

Kích thước kỳ vọng sau GĐ6: **≈ 3,06 MB** — bằng `.msi` GĐ5
(3.055.627 byte) cộng thêm vài KB chữ ký khi đã ký; phần mềm
không đổi. Dư địa so với ngưỡng 30 MB là ~10 lần. Con số cuối
cùng chỉ đo được sau một lần CI Windows chạy xong (VM này không
có cargo nên không build được `.msi` thật — xem §6).

### 6. Test khóa cấu hình bundle (chạy được trên VM)

Thêm `apps/desktop/src/bundle-config.test.ts` (3 test) vào suite
hiện có, để một thay đổi vô tình ở cấu hình đóng gói bị bắt ngay
trên VM, không cần đợi CI Windows:

1. `bundle.active` là `true`, `targets` đúng `["msi"]`,
   `category` là `Finance`, `productName`/`identifier` đúng.
2. Mọi icon khai báo trong `bundle.icon` đều có file thật trên
   đĩa, gồm `icons/icon.ico`.
3. Version nhất quán ở 4 nơi: `tauri.conf.json`, `Cargo.toml`,
   `package.json` gốc, `apps/desktop/package.json`.

Test chỉ đọc file cấu hình bằng `node:fs`, không import
React/Tauri, đúng quy tắc "logic chạy được trong Node".

## Kiểm chứng (ngày 2026-11-30, trên VM)

- `apps/desktop/src/bundle-config.test.ts`: **3/3 pass** (mới).
- Toàn suite lúc nhóm A kiểm tra lần đầu: **595/595 pass** (592 cũ +
  3 mới), 81 file. Lần chạy lại cuối (sau khi các nhóm khác thêm
  test song song trên cùng cây): **618/618 pass**, 84 file — gồm
  3 test của nhóm A; số test tăng thêm là của các nhóm khác, không
  phải nhóm A.
- `tsc --noEmit` (root) lúc nhóm A kiểm tra lần đầu: sạch, 0 lỗi.
  Lần chạy lại cuối: **1 lỗi duy nhất, ở file của nhóm B**
  (`packages/updater/src/semver.test.ts(17,12): error TS2531:
Object is possibly 'null'`) — package `updater/` mới xuất hiện
  trong cây khi nhóm A đang làm việc; **không thuộc phạm vi nhóm
  A, nhóm A không sửa**. Ngoài file đó, toàn cây vẫn 0 lỗi tsc.
- `eslint .` (lần đầu, toàn cây): sạch. `eslint` riêng file nhóm
  A sau khi format lại: sạch.
- `prettier --check` 3 file nhóm A: sạch.
- `vite build` (`apps/desktop`): xanh; `dist/` 668.764 byte
  (JS chunk 652,38 kB — bằng GĐ5, cảnh báo chunk > 500 kB đã có
  từ trước, không thuộc phạm vi nhóm A).
- Workflow YAML đã kiểm tra parse được bằng `yaml.safe_load`.
- Rà soát bằng tay: 5 file icon tồn tại, `icon.ico` là icon
  Windows hợp lệ; version `0.1.0` nhất quán 4 nơi; workflow
  sửa đúng vị trí (ký → ghi chú chưa ký → kiểm tra kích
  thước → upload); không có secret/key thật nào trong các file
  nhóm A (chỉ tên secret `WINDOWS_CERTIFICATE` /
  `WINDOWS_CERTIFICATE_PASSWORD` dạng tham chiếu `${{ secrets... }}`).

## Chưa kiểm chứng được trên VM — cần Windows thật / CI Windows

1. Build `.msi` thật bằng cargo/Tauri (VM không có cargo):
   kích thước `.msi` cuối, nội dung bundle, `signtool` có sẵn
   trên runner, bước ký chạy đúng khi có secret, bước skip đúng
   khi chưa có secret — tất cả chỉ xác nhận được sau một lần CI
   Windows chạy.
2. TC-15 đầy đủ: cài, chạy, gỡ trên Windows 10 và 11 sạch; hộp
   thoại SmartScreen có/không hiện tùy trạng thái ký.
3. Bước ký chưa từng chạy với chứng chỉ thật (chưa có secret):
   lệnh `signtool sign/verify` và timestamp DigiCert là theo
   tài liệu/cách dùng chuẩn, chưa được chạy thật.

## Ranh giới với các nhóm GĐ6 khác

- **Nhóm A (file này) sở hữu:** `bundle` trong
  `tauri.conf.json` (không đổi), bước ký + bước ghi chú chưa ký +
  bước kiểm tra kích thước trong `.github/workflows/windows.yml`,
  test `bundle-config.test.ts`, ADR-0022.
- **Nhóm B (auto-update) sở hữu:** `plugins.updater` trong
  `tauri.conf.json` và plugin updater trong `Cargo.toml`. Nhóm A
  **không chạm** hai phần đó; nếu agent tích hợp gộp file, phần
  bundle của nhóm A và phần updater của nhóm B là hai vùng rời
  nhau, không xung đột nội dung.
- **Không đổi:** `Cargo.toml` (không cần thêm dependency cho ký
  số — `signtool` là công cụ ngoài, có sẵn trên runner),
  `package.json` các cấp (không thêm script/deps).
- **File chung duy nhất nhóm A chạm:** `.github/workflows/windows.yml`
  — thay đúng khối placeholder ký số (7 dòng comment + 3 dòng step)
  bằng 3 bước mới (ký gated, ghi chú chưa ký, kiểm tra kích thước);
  các bước còn lại của workflow giữ nguyên từng dòng.

## Sửa sau kiểm chứng (điều phối viên, 2026-11-30) — `secrets` không dùng được trong `if:` của step

Lần CI đầu tiên sau push GĐ6 (run #46326884893) fail ngay lúc khởi
động, 0 job — GitHub từ chối file workflow. Nguyên nhân: cả 4 bước
ký/ghi chú (2 ở job `build-windows`, 2 ở job `release` của ADR-0027)
đều dùng `if: secrets.WINDOWS_CERTIFICATE ...`. Context `secrets`
**không được phép trong `if:` của step** (chỉ được phép ở `if:` cấp
job và trong `env:`/`run:`) — actionlint báo đúng 4 lỗi này, và
GitHub fail toàn bộ run ngay từ đầu.

Cách sửa (áp dụng cho cả 4 bước, giữ nguyên ngữ nghĩa gated/skip):
đưa secret vào `env:` của step (cho phép) rồi gate bằng context
`env:` (cho phép trong `if:` của step):

```yaml
- name: Code signing (.msi)
  if: env.WINDOWS_CERTIFICATE != ''
  env:
    WINDOWS_CERTIFICATE: ${{ secrets.WINDOWS_CERTIFICATE }}
    WINDOWS_CERTIFICATE_PASSWORD: ${{ secrets.WINDOWS_CERTIFICATE_PASSWORD }}
```

Bước ghi chú chưa ký cũng thêm `env: WINDOWS_CERTIFICATE` tương tự
và gate bằng `if: env.WINDOWS_CERTIFICATE == ''`. Sau sửa:
actionlint 0 lỗi; `secrets.` không còn xuất hiện trong bất kỳ `if:`
nào của workflow. Bài học: mọi `if:` dùng secret trong workflow sau
này phải qua `env:` — và workflow mới/sửa phải chạy actionlint trước
khi push.
