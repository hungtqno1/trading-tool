# ADR-0058 — LIC-HARD lát 1: key đã ký Ed25519 + khóa máy (không máy chủ)

> Trạng thái: **lát 1 đã code** (nhánh `lic-hard-slice-1`, nền main `539ed4d6`
> — sau khi rebase lên main đã gồm PR #50 AI-ADV; code gốc trên `33fb35f4`).
> Thiết kế: `Thiet-ke-LIC-HARD-Lam-cung-key-tra-phi-R3.md` (R3).
> Founder chốt D-LIC-01..10 + O-LIC-1 + O-LIC-5 ngày 08/12 ~15:36
> ("Duyệt hết, giao R4 code lát 1"); R6 giao R4 code lát 1 (§7 mục 1.1–1.10).
> Lát 2 (máy chủ Supabase + thu hồi) chỉ làm khi tới mốc D-LIC-01.

## Bối cảnh

- GD7 (PR #1, merge 30/11) cho app cơ chế license key offline
  (`GP-PRO/VIP-XXXX-XXXX-CCCC`, checksum-only): ai đọc được thuật toán
  trong ADR/code đều tự sinh được key — **làm giả được theo thiết kế**,
  không chống giả, không thu hồi, không khóa máy, không grace.
- Founder chốt 2 điểm qua chat R4 (08/12 15:01–15:02): **(1) kênh bán =
  tự phát key, bỏ Paddle; (2) làm cứng key: CÓ** (chống giả, thu hồi,
  khóa máy, grace theo thiết kế).
- Lát 1 diệt làm giả + chia sẻ key ngay với chi phí vận hành 0 đồng:
  quyền nằm trong **license đã ký Ed25519** (Founder ký bằng khóa riêng
  trên máy mình, khách dán license vào Cài đặt); key ngắn chỉ còn là mã
  định danh + chống gõ sai. Đánh đổi nói thẳng: **lát 1 không có thu hồi
  thật** — chỉ hết hạn + không gia hạn (tối đa 90 ngày).

## Quyết định đã chốt (Founder, 08/12 ~15:36 — D-LIC-01..10, O-LIC-1, O-LIC-5)

| Mã       | Nội dung                                                                                                                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-LIC-01 | Hai lát: lát 1 (key đã ký, không máy chủ) đi cùng đơn Pro đầu tiên; lát 2 (máy chủ Supabase + thu hồi) làm sau — mốc: >10 key trả phí **hoặc** vụ thu hồi/hoàn tiền/gian lận đầu tiên.                        |
| D-LIC-02 | Key v2: key ngắn chỉ là định danh + chống gõ sai; quyền nằm trong license đã ký Ed25519. **Key v1 (checksum-only) ngừng hoạt động ở lát 1** — app vẫn nhận diện định dạng để báo đúng lý do, không cấp quyền. |
| D-LIC-03 | Ed25519 (RFC 8032), chữ ký thô 64 byte, base64url; khóa riêng chỉ Founder giữ; public key nhúng trong app; payload mang `kid` để xoay khóa.                                                                   |
| D-LIC-04 | Khóa máy: Pro Execution / Pro Full: 2 máy; VIP: 3 máy. Mã máy = SHA-256 của định danh máy ổn định, tính trong Rust; cài lại app không tốn suất; đổi máy = tự hủy kích hoạt hoặc Founder mở (có audit).        |
| D-LIC-05 | Grace 14 ngày offline (khôi phục v2.0 §5.3) — **xem § "LIC-05 ở lát 1"**: lát 1 chưa áp dụng đầy đủ (cần kiểm tra máy chủ, lát 2).                                                                            |
| D-LIC-06 | Thu hồi: chỉ Founder. Lát 1 = không-gia-hạn (không có thu hồi thật); lát 2 = cờ trên máy chủ, hiệu lực ở lần kiểm tra tiếp theo (≤24h).                                                                       |
| D-LIC-07 | Phát hành: CLI local của Founder (`scripts/licensing/`); key gắn đúng tầng; kỳ hạn tháng 30 ngày / năm 365 ngày, không lifetime; **lát 1 tối đa 90 ngày**; thu tiền bằng kênh riêng — không xây checkout.     |
| D-LIC-08 | Tách tầng D-64 trong LIC-HARD: `pro` → `pro-execution` + `pro-full`; 12 feature key không đổi; chữ ký `canUse()` không đổi.                                                                                   |
| D-LIC-09 | Chống chỉnh đồng hồ: lát 1 dùng mốc local đơn điệu `lastSeenMs`; lát 2 dùng giờ máy chủ `lastVerifiedAtMs`.                                                                                                   |
| D-LIC-10 | Ranh giới mối đe dọa: chặn làm giả thông thường, chia sẻ key, né thu hồi kiểu thông thường; KHÔNG chặn kẻ cố tình vá binary. Không ghi "không thể crack" ở UI/tài liệu.                                       |
| O-LIC-1  | Mốc lát 2 + giới hạn máy (2 Pro / 3 VIP) — Founder chốt.                                                                                                                                                      |
| O-LIC-5  | `journal.full` → Pro Execution — Founder chốt.                                                                                                                                                                |

## Cách làm (lát 1)

### Key v2 + license đã ký (§2)

- Payload canonical, thứ tự field cố định (§2.2 — KHÔNG tự đổi field):
  `{v:2, kid, keyHash, plan, exp, mid, iat, maxMachines}`.
  Hàm `canonicalLicensePayload()` + test vector cố định
  (`signedLicense.test.ts`); token = `base64url(payload).base64url(signature)`.
- `keyHash` = SHA-256 hex của key ngắn. App lát 1 không lưu key thô nên
  không đối chiếu keyHash với key đã kích hoạt — chỉ kiểm tra định dạng
  (đối chiếu là việc của máy chủ, lát 2).
- `mid = null` chỉ dành cho license chưa gắn máy — LIC-HARD không phát
  hành license như vậy (mọi license đều gắn máy).
- Key ngắn mới: prefix theo tầng `GP-EX-` / `GP-PF-` / `GP-VIP-`, serial
  8 ký tự base36 ngẫu nhiên, checksum giữ nguyên thuật toán `checksumOf`
  của GD7 (chỉ chống gõ sai).

### Cơ chế verify Ed25519 — QUYẾT ĐỊNH KỸ THUẬT (thiết kế để ngỏ)

- **Chọn: WebCrypto của webview (`crypto.subtle`, Ed25519) — KHÔNG thêm
  dependency mới.**
- Lý do: WebView2 (Tauri trên Windows) là Chromium evergreen ≥137 —
  Ed25519 có trong SubtleCrypto từ Chrome 137 (05/2025); Node ≥22 cũng
  hỗ trợ (test Node 24 đã xác minh: verify đúng, sửa 1 ký tự → false).
  Verify phải chạy giống hệt nhau trong webview desktop và trong test
  Node — WebCrypto cho cùng một semantics ở cả hai nơi, không cần dò
  capability runtime, không cần thêm dependency (tránh cả vấn đề
  `pnpm add` lỗi chown lockfile trên VM này).
- Giới hạn: runtime nào không có Ed25519 trong SubtleCrypto thì verify
  **fail-closed** với lý do rõ ("không hỗ trợ xác minh chữ ký —
  cập nhật WebView2"), không bao giờ fail-open thành Pro.
- Script phát hành (Node `.mjs`) ký bằng `node:crypto` có sẵn — không
  cần dependency. Test đối chiếu chéo: script ký bằng node:crypto, app
  verify bằng WebCrypto (`issue-script.test.ts`).
- Đã loại: thư viện pure-JS (tweetnacl/@noble — thêm dependency mà
  WebCrypto đã đủ); lệnh Rust verify (thừa — verify là logic thuần,
  cần chạy cả trong test Node và bản web; Rust chỉ làm mã máy).

### Khóa ký — key thật của Founder (thay placeholder 09/12/2026)

- `EMBEDDED_PUBLIC_KEYS` trong `packages/licensing/src/signedLicense.ts`
  hiện chỉ có **placeholder 32 byte 0** cho kid `lic-2026-01`, đặt tên
  rõ + comment + README đều ghi: **Founder phải sinh cặp khóa thật bằng
  `scripts/licensing/issue-license.mjs --gen-key` và thay placeholder
  TRƯỚC khi bán Pro lần đầu.** Khi còn placeholder, mọi license đều bị
  từ chối với lý do rõ (fail-closed).
- **Cập nhật 09/12/2026: placeholder ĐÃ THAY bằng public key thật của
  Founder** (kid `lic-2026-01`, hằng `FOUNDER_PUBLIC_KEY_B64URL` trong
  `signedLicense.ts`; hằng `PLACEHOLDER_PUBLIC_KEY_B64URL` chỉ còn để
  nhận diện trạng thái placeholder). Seed/khóa riêng chỉ Founder giữ,
  không commit. Test đổi kỳ vọng theo đúng ngữ nghĩa mới (key nhúng
  không còn placeholder; nhận diện placeholder vẫn test bằng map key
  chứa placeholder).
- Xoay khóa (LIC-15): app nhúng tối đa 2 public key (hiện tại + trước
  đó); license `kid` cũ vẫn verify được khi public key cũ còn nhúng.
- Khóa riêng của Founder và khóa riêng của máy chủ (lát 2) là hai khóa
  khác nhau, `kid` phân biệt (§3.3).

### Tách tầng (D-LIC-08, §2.4)

- `Plan = "free" | "pro-execution" | "pro-full" | "vip"`; tầng `pro` cũ
  **xóa** (không giữ alias).
- Pro Execution = Free + `execution.paper`, `execution.live`, `journal.full`.
- Pro Full = Pro Execution + `backtest.live`, `backtest.optimizer`,
  `scanner.realtime`, `sync.cloud`.
- VIP = Pro Full + `mobile.read`, `support.1-1`.
- `canUse()` giữ nguyên chữ ký hàm; 12 feature key không đổi.
- Hệ quả bắt buộc (không phải đổi logic Scanner): `maxSymbolsForPlan`
  đổi chữ ký sang `Plan` — Pro Execution = 0 mã (D-64: scanner là tính
  năng Pro Full), Pro Full = 8, VIP = 10.

### Khóa máy (D-LIC-04) — O-LIC-4: CHỌN MachineGuid

- **Chọn: MachineGuid trong registry Windows**
  (`HKLM\SOFTWARE\Microsoft\Cryptography\MachineGuid`), đọc bằng crate
  `winreg`, SHA-256 bằng crate `sha2`, lệnh Rust mới `machine_fingerprint()`.
- Lý do (theo tiêu chí §4.2): ổn định qua cài lại app (không gắn ID cài
  đặt); ổn định qua cập nhật Windows (chỉ đổi khi cài lại HĐH/sysprep
  hoặc đổi phần cứng); đọc được bằng user thường, không cần WMI/COM.
- Đã loại: UUID phần cứng SMBIOS — cần truy vấn WMI + khởi tạo COM,
  có thể đổi khi cập nhật BIOS/firmware.
- Định danh thô KHÔNG BAO GIỜ rời khỏi Rust — TypeScript chỉ nhận hash
  hex 64 ký tự. Đọc thất bại → lệnh trả lỗi (fail-closed), frontend báo
  lỗi thay vì dùng fingerprint ảo.
- Hiển thị trong Cài đặt: 8 ký tự đầu, nhóm 4 ("XXXX-XXXX") + nút
  **Sao chép** — xem § "Nút Sao chép sao chép cái gì" dưới đây.
- **KHÔNG tự động đá máy cũ nhất** — máy thứ 3 bị từ chối với lý do rõ;
  đổi máy = bấm "Hủy kích hoạt máy này" (xóa license trên máy cũ, lát 1
  báo người bán xóa trong sổ đăng ký) hoặc Founder mở (có audit).

### Chống chỉnh đồng hồ (D-LIC-09, LIC-06)

- Lát 1: `lastSeenMs` là mốc local đơn điệu (giờ lớn nhất từng thấy),
  do `normalizeLicense()` đẩy lên mỗi lần chuẩn hóa; desktop lưu lại
  state đã chuẩn hóa ở `refreshStoredLicense()` (mở app + mở Cài đặt).
- Đồng hồ lùi dưới mốc → status **`"suspended"`** (mới — xem § Lệch):
  dừng Pro tới khi đồng hồ đúng lại; tự hồi phục, không cần kích hoạt lại.
- Lát 2: mốc sẽ là giờ máy chủ `lastVerifiedAtMs` ở lần kiểm tra thành
  công gần nhất; khi đó đồng hồ lùi sẽ bắt buộc kiểm tra online.

### LIC-05 ở lát 1 — grace 14 ngày CHƯA áp dụng đầy đủ (ghi rõ)

- Grace 14 ngày gắn với **kiểm tra máy chủ** (lát 2): `lastVerifiedAtMs`
  quá 14 ngày mà chưa kiểm tra thành công → về Free. Lát 1 **không có**
  "kiểm tra" để đo grace, nên **không tự bịa cơ chế grace offline**
  (vd. rớt Pro sau 14 ngày không mở app) — đó sẽ là cơ chế mới mà thiết
  kế không hứa.
- Lát 1 implement đúng phần thuộc lát 1: field `lastVerifiedAtMs` (null
  cho tới lát 2) + luật chống chỉnh đồng hồ `lastSeenMs` (LIC-06).
  License còn hạn + đồng hồ đúng → vẫn Pro ở lát 1 dù `lastVerifiedAtMs`
  đã 15 ngày trước (test LIC-05 ghim đúng semantics này).
- Grace 14 ngày đầy đủ theo `lastVerifiedAtMs` máy chủ là việc của lát 2.

### Lưu trữ (licenseStore v2)

- Khóa localStorage mới: `goldpulse.license.v2`. Dữ liệu v1 (GD7,
  plan+hạn rời) **không được đọc nữa** — key v1 đã khai tử (LIC-02);
  dữ liệu v1 còn sót chỉ là rác vô hại.
- Lưu license đã ký (token) thay cho plan+hạn rời; key thô không lưu
  (như cũ). Sửa token đã lưu → verify trượt → Free (LIC-12).
- `refreshStoredLicense()` (async, cần mã máy): verify lại token đã lưu
  khi mở app (`main.tsx`, fire-and-forget — không chặn render) + khi mở
  Cài đặt; token trượt → xóa license, về Free.
- Giới hạn đã biết: verify ở lúc mở app là best-effort async — token bị
  sửa có thể cho Pro trong vài mili-giây giữa lúc app khởi động và lúc
  refresh xong. Chấp nhận ở lát 1 (mô hình đe dọa: làm giả thông thường,
  không phải race khởi động); lần mở Cài đặt nào cũng verify lại.

### Công cụ Founder (scripts/licensing/)

- `issue-license.mjs` (Node, không dependency): nhập tầng + kỳ hạn +
  mã máy → ký license Ed25519 → in chuỗi license + ghi sổ đăng ký local.
  Đọc khóa riêng từ biến môi trường `GOLDPULSE_LICENSING_PRIVATE_KEY`
  (seed base64url 32 byte) hoặc `--key-file` (file ngoài repo: seed thô
  hoặc JSON JWK). **Không thấy secret → từ chối chạy** (không dùng
  secret mặc định, không sinh khóa lặng lẽ).
- Kỳ hạn lát 1 tối đa **90 ngày** — script từ chối > 90 ngày. Không lifetime.
- Sổ đăng ký `licenses-registry.json` (mặc định ở thư mục hiện tại khi
  chạy — nên chạy từ ngoài repo): chỉ lưu `keyHash` (SHA-256 của key
  ngắn), **không lưu key thô**; đã thêm vào `.gitignore`.
- `--gen-key` sinh cặp khóa mới (in seed + public key 1 lần, kèm hướng
  dẫn lưu seed ngoài repo + thay placeholder trong app).

## Lệch khỏi thiết kế (ghi rõ + lý do)

1. **Verify bằng WebCrypto, không thêm dependency** — thiết kế để ngỏ
   3 phương án (WebCrypto / thư viện pure-JS / lệnh Rust); chọn WebCrypto
   vì WebView2 + Node đều hỗ trợ Ed25519, fail-closed khi thiếu (xem § trên).
2. **O-LIC-4: MachineGuid qua crate `winreg`** (thay vì UUID phần cứng
   SMBIOS/WMI) — lý do ở § trên. Thêm 2 crate vào Cargo.toml: `sha2 0.10`,
   `winreg 0.52`. Rust KHÔNG biên dịch được trên VM này (không có cargo)
   — CI Windows là cổng kiểm Rust bắt buộc (đã có test Rust mới
   `fingerprint_is_stable_64_hex`, chạy trên Windows CI).
3. **Nút "Sao chép mã máy" sao chép HASH ĐẦY ĐỦ (64 hex), màn hình chỉ
   hiện 8 ký tự đầu** — thiết kế nói "hiện mã máy + nút Sao chép" mà
   không ghi nút sao chép cái gì; chỉ hash đầy đủ mới đủ để Founder phát
   hành license (payload `mid` là hash đầy đủ). Script phát hành từ chối
   mã máy không đúng 64 hex để bắt lỗi này sớm.
4. **LIC-05 lát 1: grace 14 ngày chưa áp dụng đầy đủ** — xem § trên.
   Không bịa cơ chế grace offline.
5. **Trạng thái mới `"suspended"` cho chống chỉnh đồng hồ** — thiết kế
   §7 1.4 chỉ liệt kê field mới, không đặt tên trạng thái. Dùng
   `"suspended"` để phân biệt "đồng hồ lùi" với "hết hạn" (lý do UI khác
   nhau, tự hồi phục khi đồng hồ đúng lại).
6. **`LicenseState` thêm field `token`** — không có trong danh sách field
   §7 1.4 nhưng bắt buộc theo §7 1.7 ("lưu license đã ký (token)").
7. **Va chạm định dạng key v1 VIP**: `GP-VIP-` là prefix chung của cả hai
   thế hệ nên key v1 VIP parse như key v2 VIP (không phân biệt được bằng
   định dạng). Cả hai đều không cấp quyền nên không có lỗ hổng; chỉ key
   `GP-PRO-` mới nhận diện riêng là "key cũ" (`retired=true`).
8. **`maxSymbolsForPlan` đổi chữ ký sang `Plan`** (Pro Execution = 0 mã)
   — hệ quả bắt buộc của việc xóa tầng `pro`; không đổi logic Scanner.
9. **`formatLicenseSummary` thêm 2 nhánh** (key cũ / đồng hồ lùi) để câu
   chữ ở màn Gói & License khớp với `canUse()`.
10. **Test key v1 đổi kỳ vọng theo LIC-02** — xem § Kiểm chứng (không
    lặng lẽ sửa test).

## Ranh giới (nhắc lại — D-LIC-10, §1.2)

- Lát 1 **không có thu hồi thật** — chỉ hết hạn + không gia hạn. Nói
  thẳng trong README/script/ADR, không giả vờ thu hồi được.
- Không xây checkout/thanh toán; không đổi `canUse()` (chữ ký hàm) và
  12 feature key; không động S3, Decision Engine, backtest, Scanner logic;
  không đồng bộ cloud GD11; không đổi Admin; không đổi giá.
- Không ghi "không thể crack" / "an toàn tuyệt đối" ở UI/tài liệu.
- Câu chữ UI theo Phụ lục thiết kế (R5 chốt trước merge — O-LIC-8):
  chuỗi mới do R4 soạn theo Phụ lục (`lic.oldKeyRetired`,
  `lic.machineMismatch`, …) + 3 chuỗi chưa có trong Phụ lục (đồng hồ lùi,
  placeholder, sao chép mã máy) — R5 rà trước merge.

## Điểm mở (theo thiết kế §10)

- O-LIC-2 (project Supabase lát 2), O-LIC-3 (kênh thu tiền), O-LIC-6
  (giữ + backup khóa riêng Founder), O-LIC-7 (khách lát 1 lên lát 2) —
  chưa tới lúc, không làm ở lát 1.
- O-LIC-4 — ĐÃ CHỐT ở lát 1: MachineGuid (xem § trên).
- O-LIC-8 — R5 rà câu chữ trước merge (xem § Ranh giới).

## Kiểm chứng

- Test LIC-01..07, LIC-11..12, LIC-15 (lát 1, §8) — xem
  `packages/licensing/src/*.test.ts` + `apps/desktop/src/licensing/*.test.ts`:
  - LIC-01: sửa plan trong payload (giữ chữ ký cũ) → `bad-signature` →
    Free; sửa 1 ký tự chữ ký → `bad-signature`; payload không canonical
    (đổi thứ tự field, ký lại) → parse từ chối; token rác → `bad-format`.
  - LIC-02: key v1 PRO checksum đúng → `retired=true`, lý do "key cũ…";
    `activateLicenseKey` từ chối mọi key ngắn (v2 → "key ngắn chỉ là mã
    định danh…").
  - LIC-03: license máy A sang máy B → `machine-mismatch` + "máy khác";
    không đọc được mã máy → `machine-unreadable` (tách khỏi
    machine-mismatch, delta R5 §4A — 1 mã = 1 lý do).
  - LIC-04: license hết hạn → `expired` + ngày hết hạn.
  - LIC-05: lát 1 — `lastVerifiedAtMs` 15 ngày trước, còn hạn → VẪN Pro
    (grace là việc lát 2; xem § LIC-05).
  - LIC-06: đồng hồ lùi dưới `lastSeenMs` → `suspended` → Free; đúng
    lại → active; `lastSeenMs` đẩy lên đơn điệu.
  - LIC-07: Pro Execution mở execution.paper/live + journal.full, khóa
    scanner/backtest/sync; Pro Full mở đủ 4 key đó.
  - LIC-11: Admin bypass như GD7 (có audit); script từ chối chạy khi
    thiếu secret (exit 1, báo rõ).
  - LIC-12: key thô không có trong localStorage (grep test); sửa token
    đã lưu → verify trượt → Free + xóa khỏi store.
  - LIC-15: license `kid` cũ + `kid` mới đều verify được với map 2 key;
    `kid` lạ → `unknown-kid`; ký sai key → `bad-signature`.
  - Đối chiếu chéo: license do script ký (node:crypto) verify được bằng
    WebCrypto của app.
- **Test GD7 đổi kỳ vọng (ghi rõ, không lặng lẽ sửa):**
  - `key.test.ts`: `issueOfflineLicenseKey` đã xóa (phát hành sang
    scripts/); `activateLicenseKey` không còn cấp quyền (LIC-02);
    `DEFAULT_LICENSE_VALIDITY_MS` đã xóa (hạn nằm trong payload đã ký).
  - `plans.test.ts`: tầng `pro` → `pro-execution`/`pro-full` (LIC-07).
  - `entitlement.test.ts` + `store.test.ts` + `licenseUi.test.ts` +
    `licenseStore.test.ts`: fixture mang đủ field mới của `LicenseState`;
    thêm test retired/suspended (LIC-02/06).
  - `scanner.test.ts`: `maxSymbolsForPlan("pro")` → `"pro-execution"` = 0,
    `"pro-full"` = 8 (D-64).
  - `execution-service.test.ts`: fixture `PRO_LICENSE` đổi từ license
    "local" sang license "signed" hợp lệ (token giả lập — normalize
    không verify chữ ký): license local có plan != free nay chuẩn hóa
    thành "expired" (LIC-02) nên fixture cũ làm 35/60 test rớt về
    Free. Đây là hệ quả trực tiếp của LIC-02, không phải đổi logic S3.
  - `eslint.config.js`: thêm block `scripts/**/*.mjs` cho phép global
    Node (console/process/Buffer) — repo trước đây chưa có script Node.
  - Test V11-4b/V11-5/TPO/AI-ADV-A không đổi.
- Full suite **215 files / 2084 tests, 0 fail** (nền main 539ed4d6:
  211/2019 → **+4 files, +65 test** — lát 1 gốc +52 test, 2 delta i18n
  +12 test, thay placeholder bằng public key thật +1 test); typecheck root + desktop exit 0;
  ESLint exit 0; Prettier pass trên file đổi; Vite build exit 0.
  Rust: **chưa biên dịch local** (VM không có cargo) — CI Windows là
  cổng bắt buộc; test Rust mới `fingerprint_is_stable_64_hex` chạy trên
  Windows CI. `Cargo.lock` không có trong repo nên CI tự resolve
  `sha2`/`winreg`.
- Delta i18n R5 §4A (trước merge, R6 quyết sửa — 2 commit sau lát 1):
  8 key `lic.*` (Phụ lục) + 29 key mới (verify/short-key/SettingsModal/
  summary, tổng 37 key `lic.*`) vi+en + wiring toàn màn Gói & License
  (§4A; §4B từ GD7 là follow-up riêng); ngày hết hạn theo ngôn ngữ
  (vi dd/mm/yyyy, en "30 Dec 2026" — tiền lệ TPO formatSampleDate);
  `formatLicenseSummary`/`formatVerifyMessage`/`formatShortKeyMessage`
  map mã lỗi → key theo ngôn ngữ (package chỉ giữ `reason` tiếng Việt
  làm fallback); QC-6: `refreshStoredLicense()` khi không đọc được mã
  máy vẫn verify chữ ký (chỉ bỏ qua so sánh mid — `skipMachineCheck`)
  nên token bị sửa vẫn bị phát hiện và xóa.
- Founder kiểm tay trên máy thật (theo §9): phát hành 1 key test bằng
  công cụ + kích hoạt trên máy thật + thử key giả (sửa 1 ký tự) bị từ chối.
  **Trước khi bán Pro lần đầu: thay placeholder bằng public key thật**
  (xem § Khóa ký).
