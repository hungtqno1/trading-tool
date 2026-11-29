# ADR-0027 — GĐ6: job release CI + `createUpdaterArtifacts` chỉ qua `--config`

Ngày: 2026-11-30 · Trạng thái: Chấp nhận · Phạm vi: Giai đoạn 6 (FR-21)
· Liên quan: ADR-0022 (ký số .msi), ADR-0023 (auto-update),
`docs/release-flow.md`, biên bản GĐ6 §2.3/§4.1 #6/§4.2 #1

## Bối cảnh

Agent kiểm chứng độc lập GĐ6 phát hiện: updater đã có code + fail-safe
(ADR-0023) nhưng **chưa thể chạy end-to-end ngay cả khi có khóa**, vì
thiếu 2 thứ: job release CI và `bundle.createUpdaterArtifacts`.
`docs/release-flow.md` §3 ghi 2 thứ này là "đề xuất cho agent tích
hợp" — chưa ai làm. Điều phối viên bổ sung sau khi kiểm chứng xong,
trước khi push GĐ6.

## Quyết định 1 — `createUpdaterArtifacts` KHÔNG đặt trong `tauri.conf.json`

**Không** thêm `"createUpdaterArtifacts": true` vào `tauri.conf.json`.
Lý do đã xác minh bằng tài liệu/nguồn ngoài (2 dự án Tauri v2 độc lập

- hướng dẫn triển khai): đặt `true` trong config khiến **mọi lần
  `tauri build` đều đòi `TAURI_SIGNING_PRIVATE_KEY` và fail khi chưa có
  khóa** — kể cả build CI thường ngày chưa ký updater. Cách đúng: chỉ
  truyền qua `--config` ở job phát hành:

```sh
pnpm --filter @goldpulse/desktop tauri build --config '{"bundle":{"createUpdaterArtifacts":true}}'
```

Build thường (job `build-windows`, máy dev) giữ nguyên không có flag —
không đòi khóa, không fail.

## Quyết định 2 — job `release` trong `.github/workflows/windows.yml`

Job mới `release`, chỉ chạy khi push tag `v*` (`on.push.tags: ["v*"]`
đã thêm vào trigger; job `build-windows` cũng chạy trên tag push và
`release` có `needs: build-windows` nên test phải xanh trước):

1. Checkout, setup Node/pnpm/Rust, `pnpm install --frozen-lockfile`
   (giống job build).
2. Bước guard: thiếu secret `TAURI_SIGNING_PRIVATE_KEY` thì **fail rõ
   ràng** thay vì skip lặng — để không ai tưởng release đã xong.
3. Build với `--config '{"bundle":{"createUpdaterArtifacts":true}}'` +
   env `TAURI_SIGNING_PRIVATE_KEY` (+ `_PASSWORD`) từ secret.
4. Ký `.msi` bằng signtool như job build (chỉ khi có
   `WINDOWS_CERTIFICATE`), kèm bước ghi chú `CHUA KY` khi chưa có.
5. Soạn `latest.json`: đọc `version` từ `tauri.conf.json`, **fail nếu
   tag không khớp version** (`v$version` ≠ tag); tìm artifact updater
   bằng glob `*.msi.zip` (không hard-code tên — xác nhận tên chính
   xác từ log build lần phát hành đầu tiên); đọc nội dung file `.sig`
   làm `signature`; `url` trỏ tới
   `releases/download/<tag>/<tên zip>`. Kiểm tra lại `latest.json`
   parse được + đủ `signature` trước khi đăng.
6. Tạo GitHub Release **không phải prerelease, không phải draft**
   bằng `gh release create` (token `GITHUB_TOKEN`, quyền job
   `contents: write`), đính kèm cùng lúc: `.msi`, `.msi.zip`, `.sig`,
   `latest.json`. Chạy lại sau lỗi giữa chừng: xóa release cũ rồi chạy
   lại job (ghi rõ trong thông báo lỗi của bước này).

## Chưa thể xác minh

Job release **chưa từng chạy** (chưa có tag `v*` nào được push, chưa
có khóa minisign/pubkey thật). Những gì chỉ xác nhận được ở lần phát
hành đầu tiên: tên file artifact updater thật (`.msi.zip` hay khác),
`latest.json` được updater trong app đọc đúng, và luồng check → tải →
xác minh chữ ký → cài → mở lại bản mới chạy end-to-end. Không làm giả
đã chạy end-to-end.

## Hệ quả

- Updater giờ đã đủ hạ tầng để chạy end-to-end khi người dùng: tạo
  khóa minisign → secret `TAURI_SIGNING_PRIVATE_KEY` (+ password) →
  thay pubkey thật vào `tauri.conf.json` (cập nhật test khóa pubkey)
  → nâng version (4 nơi) → `git tag -a vX.Y.Z` + push tag.
- Build CI thường không bị ảnh hưởng (job release chỉ chạy trên tag;
  `createUpdaterArtifacts` không có trong config).
- `docs/release-flow.md` §0/§3 và biên bản GĐ6 §2.3/§3/§4.1/§4.2 đã
  cập nhật theo quyết định này.
