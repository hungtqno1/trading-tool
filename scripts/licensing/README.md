# Công cụ phát hành license — LIC-HARD lát 1

Công cụ CLI của Founder để phát hành license đã ký Ed25519 (D-LIC-07).
**Chỉ chạy trên máy Founder, bằng Node. Không ship trong app, không chứa secret.**

## 1. Chuẩn bị một lần (trước khi bán Pro lần đầu)

```bash
node scripts/licensing/issue-license.mjs --gen-key
```

Lệnh in ra (chỉ hiện 1 lần):

- **Seed khóa riêng** (base64url, 32 byte) — lưu vào file **ngoài repo**,
  ví dụ `~/goldpulse-license-seed.txt`, + backup mã hóa (ghi chú mã hóa
  trong trình quản lý mật khẩu). **Mất seed = không phát hành key mới
  được** (license cũ vẫn chạy tới hạn). **Không gửi seed qua chat,
  không commit vào repo.**
- **Public key** (base64url) — thay `PLACEHOLDER_PUBLIC_KEY_B64URL`
  trong `packages/licensing/src/signedLicense.ts` (`EMBEDDED_PUBLIC_KEYS`,
  kid `lic-2026-01`) bằng public key này, rồi build bản app mới.
  **Khi còn placeholder, không license nào kích hoạt được** (app từ chối
  với lý do rõ) — đó là fail-closed có chủ ý.

Khóa riêng dùng khi phát hành: đặt biến môi trường (mỗi lần chạy) hoặc
file seed:

```bash
export GOLDPULSE_LICENSING_PRIVATE_KEY=<seed>
# hoặc: --key-file ~/goldpulse-license-seed.txt
```

## 2. Phát hành license cho một khách

1. Khách chuyển khoản → Founder xác nhận đã nhận tiền (ngoài app).
2. Khách gửi **mã máy đầy đủ** (Cài đặt → "Mã máy của bạn" → nút
   **Sao chép mã máy** — nút này sao chép hash đầy đủ 64 ký tự hex,
   màn hình chỉ hiện 8 ký tự đầu để đối soát).
3. Chạy (nên chạy từ thư mục **ngoài repo** để sổ đăng ký không nằm
   trong repo):

```bash
node /đường/dẫn/tới/repo/scripts/licensing/issue-license.mjs \
  --plan pro-execution --term-days 90 \
  --machine <64 ký tự hex> \
  [--key GP-EX-XXXX-XXXX-XXXX] [--customer "Tên/email khách"]
```

- `--plan`: `pro-execution` ($10) | `pro-full` ($18) | `vip` ($29).
- `--term-days`: số ngày, **1–90**. Lát 1 tối đa 90 ngày (thiết kế §3.1):
  khách mua năm thì phát license 90 ngày rồi gia hạn bằng license mới.
  Không có lifetime.
- `--key`: key ngắn có sẵn (phải khớp tầng + đúng checksum). Bỏ qua thì
  script tự sinh key ngắn ngẫu nhiên.
- `--kid`: mặc định `lic-2026-01` (khóa Founder thế hệ đầu).
- `--registry`: đường dẫn sổ đăng ký (mặc định
  `./licenses-registry.json` ở thư mục hiện tại).

4. Script in ra: key ngắn, gói + ngày hết hạn, mã máy, và chuỗi
   `LICENSE_TOKEN=...` — gửi **chuỗi license** cho khách (email/chat);
   khách dán vào Cài đặt → Gói & License. Gửi kèm key ngắn để đối soát.
5. Sổ đăng ký (`licenses-registry.json`) ghi thêm 1 dòng: `keyHash`
   (SHA-256 của key ngắn — **không lưu key thô**), tầng, hạn, mã máy,
   kid, khách, ngày phát hành. File này là nguồn thật để lát 2 import
   lên máy chủ — **backup cùng khóa riêng, không commit vào repo**
   (đã có trong `.gitignore`).

## 3. Gia hạn / đổi máy (lát 1)

- **Gia hạn:** chạy lại lệnh phát hành với cùng key ngắn (`--key ...`)
  và mã máy cũ, kỳ hạn mới → gửi license mới cho khách. License cũ hết
  hạn thì tự rớt về Free.
- **Đổi máy:** khách bấm "Hủy kích hoạt máy này" trong Cài đặt (xóa
  license trên máy cũ) rồi gửi mã máy mới → Founder phát hành license
  mới gắn máy mới. Nhớ xóa dòng máy cũ trong sổ đăng ký (ghi chú tay)
  để số máy không bị tính trùng khi lên lát 2.
- **Khách bị thu hồi (hoàn tiền / gian lận):** lát 1 **không có thu hồi
  thật** — chỉ có không-gia-hạn + ghi chú trong sổ đăng ký; khách mất
  quyền chậm nhất khi license hết hạn (tối đa 90 ngày). **Đừng hứa với
  khách là thu hồi được ngay.** Thu hồi thật (≤24h) là việc của lát 2.

## 4. Ranh giới mối đe dọa (nói thẳng — D-LIC-10)

LIC-HARD chặn làm giả thông thường, chia sẻ key, né thu hồi kiểu thông
thường. **Không** chặn kẻ cố tình vá binary desktop (xác minh chạy trên
máy của kẻ tấn công, public key nhúng trong app). Không ghi "không thể
crack" / "an toàn tuyệt đối" ở đâu — kể cả ở đây.
