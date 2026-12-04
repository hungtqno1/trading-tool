# Luồng phát hành — GoldPulse Desktop (GĐ6, nhóm B)

Tài liệu này mô tả **toàn bộ luồng phát hành có tự cập nhật** (FR-21):
đặt tên tag/release ra sao, CI build cái gì, updater kiểm tra cái gì,
người dùng thấy gì khi có bản mới. Đây là **tài liệu về luồng** — nhóm B
không tạo tag/release thật nào (cần phê duyệt riêng).

> **Không phải khuyến nghị đầu tư.** v1.0 chỉ phân tích + cảnh báo,
> không đặt lệnh thật.

## 0. Trạng thái hiện tại (2026-11-30)

- Updater đã nối xong về mặt code (ADR-0023) nhưng **chưa chạy
  end-to-end**: `tauri.conf.json` đang giữ pubkey placeholder
  (`PLACEHOLDER-CHUA-CO-KHOA-KY`), chưa có secret ký updater trên GitHub,
  chưa có release nào chứa `latest.json`.
- Nhóm A (ADR-0022) đã thêm ký số `.msi` (secrets `WINDOWS_CERTIFICATE` /
  `WINDOWS_CERTIFICATE_PASSWORD`) + kiểm tra kích thước `.msi` (NFR-09)
  vào `.github/workflows/windows.yml`.
- **Job release CI đã có** (điều phối viên bổ sung sau kiểm chứng độc
  lập GĐ6, ADR-0027): job `release` chạy khi push tag `v*`, build kèm
  artifact updater + ký `.msi` + soạn `latest.json` + tạo GitHub
  Release. Job chưa từng chạy (chưa có tag/khóa nào) — lần phát hành
  đầu tiên sẽ xác nhận tên file artifact updater thật và luồng
  end-to-end.

## 1. Tạo khóa ký updater — MỘT LẦN DUY NHẤT (người dùng làm)

Updater Tauri dùng chữ ký minisign (Ed25519), **khác** chứng thư code
signing Authenticode của nhóm A. Tạo một lần, giữ cẩn thận — mất khóa
riêng tư thì các bản đã cài không bao giờ nhận được cập nhật nữa.

```sh
# Trên máy của người dùng (cần Tauri CLI — chạy trong apps/desktop):
pnpm --filter @goldpulse/desktop tauri signer generate -w ~/.tauri/goldpulse.key
```

Lệnh sinh ra 2 file:

- `~/.tauri/goldpulse.key` — **khóa riêng tư. KHÔNG commit, KHÔNG gửi
  qua chat, KHÔNG đưa vào repo/log/biên bản.** Chỉ lưu ở 2 nơi:
  1. GitHub Secret của repo `hungtqno1/trading-tool`:
     `TAURI_SIGNING_PRIVATE_KEY` = toàn bộ nội dung file `.key`
     (kể cả dòng `untrusted comment: ...`).
  2. Bản sao lưu ngoại tuyến của người dùng (vd. 1Password / USB).
- `~/.tauri/goldpulse.key.pub` — **khóa công khai.** Mã hóa base64 TOÀN
  BỘ nội dung file này (2 dòng, kể cả dòng
  `untrusted comment: minisign public key: ...`) rồi dán CHUỖI base64
  duy nhất đó vào `tauri.conf.json` → `plugins.updater.pubkey`, **thay
  chuỗi placeholder** `PLACEHOLDER-CHUA-CO-KHOA-KY`. Tauri base64-decode
  pubkey trước khi dùng — dán văn bản thô 2 dòng sẽ lỗi
  `failed to decode pubkey: Invalid symbol 32, offset 9` ở bước build
  (release job #46619241943, 01/12/2026). Ví dụ:
  `base64 -w0 ~/.tauri/goldpulse.key.pub`.

Nếu đặt mật khẩu cho khóa lúc tạo (`--password` / nhập khi generate),
thêm GitHub Secret `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` = mật khẩu đó.

Sau khi thay pubkey thật, **cập nhật test khóa pubkey**
(`apps/desktop/src/updater-config.test.ts` — hiện đang khóa đúng
placeholder) để nó kiểm tra pubkey là chuỗi base64 giải mã ra đúng khối
minisign có key ID đó thay vì bằng placeholder.

## 2. Đặt tên phiên bản và tag

- Phiên bản tuân thủ semver `MAJOR.MINOR.PATCH` (vd. `0.2.0`). Sửa cùng
  lúc ở **4 nơi** (test `bundle-config.test.ts` khóa điều này):
  `tauri.conf.json` (`version`), `apps/desktop/src-tauri/Cargo.toml`
  (`version`), `package.json` (gốc), `apps/desktop/package.json` —
  và `APP_VERSION` trong `apps/desktop/src/updater/updater.ts`
  (test `updater-config.test.ts` khóa nó bằng version trong
  `tauri.conf.json`).
- Tag GitHub: `vX.Y.Z` (vd. `v0.2.0`), annotated tag:
  ```sh
  git tag -a v0.2.0 -m "GoldPulse Desktop v0.2.0 — <tom tat thay doi>"
  git push origin v0.2.0
  ```
- `latest.json` chỉ được phục vụ từ release **không phải prerelease**
  mới nhất — đừng gắn file updater vào prerelease.

## 3. CI build khi phát hành (job `release` đã có — ADR-0027)

Job `release` trong `.github/workflows/windows.yml` chạy khi push tag
`v*` (`needs: build-windows` nên test phải xanh trước), gồm:

1. Checkout, setup Node/pnpm/Rust như job `build-windows` hiện tại.
2. Bước guard: thiếu secret `TAURI_SIGNING_PRIVATE_KEY` thì job **fail
   rõ ràng** thay vì skip lặng.
3. Đặt biến môi trường ký updater **trước** `tauri build` (file `.env`
   không được đọc):
   ```yaml
   env:
     TAURI_SIGNING_PRIVATE_KEY: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}
     TAURI_SIGNING_PRIVATE_KEY_PASSWORD: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY_PASSWORD }}
   ```
4. Bật sinh artifact updater **chỉ ở job này**, qua
   `--config '{"bundle":{"createUpdaterArtifacts":true}}'` — KHÔNG đặt
   trong `tauri.conf.json`, vì đặt `true` ở đó sẽ khiến mọi lần
   `tauri build` (kể cả build CI thường) đòi khóa ký và fail khi chưa
   có khóa. Artifact Windows là chính file `.msi` (target `msi` hiện tại),
   kèm chữ ký `.msi.sig` — Tauri v2 với `createUpdaterArtifacts: true`
   dùng lại installer làm gói cập nhật, KHÔNG tạo `.msi.zip` (file `.zip`
   chỉ có khi dùng `"v1Compatible"`). Đã xác nhận từ log build của lần
   phát hành đầu tiên (release run #46625629354, 01/12/2026).
5. Chạy `tauri build` (ký `.msi` Authenticode như nhóm A đã làm, rồi
   ký artifact updater bằng khóa minisign — Tauri tự ký file `.msi` khi
   có biến môi trường ở bước 3, sinh kèm file `.msi.sig`).
   5b. Đổi tên `.msi` + `.msi.sig` (dấu cách → dấu chấm, R-01, ADR-0039):
   Tauri đặt tên file từ `productName` nguyên dạng ("GoldPulse
   Desktop") nên file gốc có dấu cách; URL trong `latest.json` lấy từ
   tên file này sẽ 404. Đổi tên ngay sau build, trước ký Authenticode
   và kiểm `.sig`, để mọi bước sau làm việc với tên file cuối cùng
   sẽ phát hành. Đổi tên không đổi byte nên chữ ký `.sig` vẫn hợp lệ.
   Bước này có ở cả hai job (build-windows để artifact khớp tên asset;
   release để URL khớp tên asset).
6. Soạn `latest.json` (đọc `version` từ `tauri.conf.json`, fail nếu
   tag không khớp version; tìm `.msi` bằng glob; đọc nội dung
   `.msi.sig` làm `signature`; `url` trỏ tới
   `releases/download/<tag>/<tên file .msi>`), kiểm tra lại parse được +
   đủ `signature`, kiểm URL không chứa dấu cách và tên file trong URL
   khớp tên asset sẽ upload (chốt chặn trước khi tạo release — fail
   thì job dừng TRƯỚC khi release được tạo, chỉ cần chạy lại job),
   rồi tạo GitHub Release **không phải prerelease,
   không phải draft** bằng `gh release create`, đính kèm cùng lúc:
   file `.msi`, file `.msi.sig` tương ứng, và `latest.json`.
7. Tự kiểm trong job (ADR-0039, thêm sau lỗi R-01 của v0.1.0): trước
   khi phát hành, bước "Kiem tra chu ky updater" xác minh `.msi.sig`
   bằng pubkey trong `tauri.conf.json` (minisign `-V`, cài qua
   Chocolatey) trên đúng file `.msi` cuối cùng — file `.sig` phải
   giải mã base64 ra text trước khi đưa cho minisign `-V` (C-01);
   sai cặp khóa hay `.sig` không khớp thì job fail; trước `gh release
create`, job kiểm URL trong `latest.json` không chứa dấu cách và
   tên file trong URL khớp tên asset sẽ upload (chốt chặn trước khi
   tạo release — lớp chặn đầu); sau khi `gh release create`, job tải
   lại `latest.json` vừa phát hành và
   kiểm tra URL trong đó trả về HTTP 200 + trường `signature` khớp
   nội dung file `.sig` local (lớp chặn cuối).
   Nếu bước sau phát hành fail thì Release đã tồn tại nhưng updater
   sẽ hỏng — sửa `latest.json` (upload lại qua trang Release, API
   upload không dùng được) hoặc xóa release rồi chạy lại job.
8. Không commit khóa riêng tư, không in khóa ra log CI.

## 4. Updater kiểm tra cái gì

Khi app chạy, plugin updater (cấu hình `plugins.updater` trong
`tauri.conf.json`):

1. GET `https://github.com/hungtqno1/trading-tool/releases/latest/download/latest.json`
   (endpoint duy nhất; thử theo thứ tự nếu có nhiều endpoint).
2. Đọc `version`, so với version của app đang chạy (baked từ
   `Cargo.toml`): chỉ khi version trên server mới hơn mới có bản mới.
3. Đọc `platforms["windows-x86_64"]` lấy `url` + `signature`.
4. Người dùng bấm "Cập nhật ngay" → tải gói từ `url`, **xác minh chữ ký
   minisign bằng pubkey trong app trước khi ghi bất kỳ byte nào xuống
   đĩa** — sai chữ ký thì từ chối cài. Xong thì chạy bộ cài đặt;
   trên Windows app thoát để cài đặt hoàn tất rồi mở lại bản mới.

Định dạng `latest.json` (ví dụ):

```json
{
  "version": "0.2.0",
  "notes": "Ghi chu phat hanh...",
  "pub_date": "2026-12-01T00:00:00Z",
  "platforms": {
    "windows-x86_64": {
      "signature": "untrusted comment: signature from minisign secret key\nRUQAAAAB...",
      "url": "https://github.com/hungtqno1/trading-tool/releases/download/v0.2.0/GoldPulse-Desktop_0.2.0_x64_en-US.nsis.zip"
    }
  }
}
```

**Kiểm tra trước khi công bố release** (không cần release thật để chạy):

- `latest.json` phải parse được bằng logic của app — chạy test
  `packages/updater` (`vitest run packages/updater`) và đối chiếu bằng
  tay: `version` là semver, có mục `windows-x86_64`, `signature` không
  rỗng, `url` là HTTPS và tải được.
- Mở URL endpoint ở §4 bước 1 trên trình duyệt: phải trả về 200 +
  JSON (sau khi release đăng xong).

## 5. Người dùng thấy gì khi có bản mới

1. Mở app → app tự kiểm tra lặng một lần (không chặn khởi động).
2. Có bản mới: StatusBar hiện "Có bản cập nhật mới vX.Y.Z" (bấm để mở
   Cài đặt); mục "Cập nhật phần mềm" trong Cài đặt hiện số phiên bản +
   ghi chú phát hành.
3. Người dùng bấm "Cập nhật ngay" → hiện tiến độ tải theo % → tải xong,
   app thoát để cài đặt → mở lại ở bản mới.
4. Không có bản mới: "Đã dùng bản mới nhất." Kiểm tra lỗi (mất mạng,
   chưa cấu hình khóa): "Không kiểm tra được cập nhật — kiểm tra mạng
   rồi thử lại." — app vẫn chạy bình thường, không tự cài gì.
5. Người dùng cũng có thể tải `.msi` mới từ trang Releases của GitHub
   và cài đè thủ công — updater chỉ là đường tự động.

## 6. Khôi phục khi bản mới lỗi

Updater **không có rollback / hạ cấp**. Bản phát hành lỗi chỉ sửa bằng
cách phát hành bản mới (`vX.Y.Z+1`) theo đúng luồng §2–§4 — các app sẽ
tự cập nhật lên bản sửa. Vì vậy mỗi release phải chạy đủ test + kiểm tra
`latest.json` ở §4 trước khi công bố.
