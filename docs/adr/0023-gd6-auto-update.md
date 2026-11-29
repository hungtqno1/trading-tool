# ADR-0023 — GĐ6 tự cập nhật qua GitHub Releases (FR-21, nhóm B)

- **Ngày:** 2026-11-30
- **Người viết:** Nhóm B GĐ6 (auto-update)
- **Trạng thái:** Chấp nhận — với điều kiện updater **chưa chạy end-to-end** (xem §5)
- **Liên quan:** Tài liệu thiết kế §3 (FR-21), §5 (Tauri 2 có sẵn updater),
  §11 (GĐ6); ADR-0015 §8 (GĐ4: updater thuộc GĐ6), ADR-0020 (GĐ5:
  auto-update vẫn thuộc GĐ6), ADR-0022 (nhóm A GĐ6: đóng gói/ký mã,
  `bundle.targets == ["msi"]`); docs/release-flow.md (luồng phát hành)

> **Không phải khuyến nghị đầu tư.** v1.0 chỉ phân tích + cảnh báo,
> không đặt lệnh thật.

## 1. Bối cảnh

FR-21 yêu cầu "tự động cập nhật phiên bản" (P1). GĐ4 chỉ làm tray và ghi
rõ auto-update thuộc GĐ6; GĐ5 cũng không làm. Repo trước GĐ6: 592/592
test pass, remote main `eaf7415`, CI xanh, `.msi` mới nhất 3.055.627 byte.
Repo dùng Tauri 2 + React/TypeScript, bundle duy nhất `.msi`
(test `bundle-config.test.ts` của nhóm A khóa `bundle.targets == ["msi"]`).

## 2. Quyết định

### 2.1. Nguồn cập nhật: GitHub Releases, manifest `latest.json`

- Endpoint duy nhất trong `tauri.conf.json` (`plugins.updater.endpoints`):
  `https://github.com/hungtqno1/trading-tool/releases/latest/download/latest.json`
  — URL redirect của GitHub luôn trỏ tới release không-phải-prerelease
  mới nhất, nên app không cần biết trước số phiên bản.
- `dialog: false` — plugin không tự hiện dialog của nó; UI do app tự làm
  (mục Cài đặt + banner StatusBar), nhãn tiếng Việt + i18n en.
- Frontend không tự fetch manifest (CSP của app là `default-src 'self'`
  nên fetch ra github.com bị chặn): việc kiểm tra/tải do plugin Rust làm.

### 2.2. Plugin: `tauri-plugin-updater` 2 + `@tauri-apps/plugin-updater` 2.14.1

- Rust: `tauri-plugin-updater = "2"` trong `Cargo.toml`, đăng ký
  `.plugin(tauri_plugin_updater::Builder::new().build())` trong `main.rs`.
- JS: `@tauri-apps/plugin-updater@^2.14.1` (peer `@tauri-apps/api ^2.12.0`;
  repo đang dùng api 2.13.0 — thỏa) trong `apps/desktop/package.json`.
- Quyền: `"updater:default"` thêm vào `capabilities/default.json`.

### 2.3. Khóa ký updater: placeholder fail-safe, KHÔNG tự tạo khóa

Updater Tauri **bắt buộc** xác minh chữ ký minisign (Ed25519) của gói cập
nhật bằng khóa công khai nhúng trong app — không có cách tắt. Nhóm B
**không tự tạo cặp khóa** rồi nhúng lặng lẽ, và không commit khóa riêng tư.

- `tauri.conf.json` hiện giữ `"pubkey": "PLACEHOLDER-CHUA-CO-KHOA-KY"`.
  Test `updater-config.test.ts` khóa đúng giá trị này, để không ai nhầm
  updater là "đã sẵn sàng".
- Khi chưa có pubkey thật, `check()` của plugin lỗi → adapter trả
  `unavailable/check-failed` → UI hiện "Không kiểm tra được cập nhật".
  **Không áp dụng bản cập nhật nào khi chưa cấu hình khóa** (fail-safe).
- Người dùng tạo khóa **một lần duy nhất** (xem docs/release-flow.md §1):
  `pnpm --filter @goldpulse/desktop tauri signer generate -w ~/.tauri/goldpulse.key`
  (hoặc `cargo tauri signer generate`). Khóa riêng tư vào GitHub Secret
  `TAURI_SIGNING_PRIVATE_KEY` (+ `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` nếu
  đặt mật khẩu); **toàn bộ nội dung file `.key.pub`** dán vào
  `plugins.updater.pubkey` (thay placeholder), rồi cập nhật test khóa
  pubkey. Mất khóa riêng tư = các bản đã cài không bao giờ nhận được cập
  nhật ký bởi khóa mới nữa — phải giữ như chứng thư code signing.
- Chữ ký updater (minisign) **khác** ký số Authenticode của nhóm A
  (SmartScreen): updater không thay thế code signing và ngược lại.

### 2.4. Luồng UI: kiểm tra lặng lúc mở app, cài đặt chỉ khi người dùng bấm

- `App.tsx`: kiểm tra một lần khi mở app, lặng — chỉ ghi vào
  `useUpdateStore` khi có bản mới; không tự tải/cài, không chặn khởi động.
- `StatusBar`: có bản mới thì hiện "Có bản cập nhật mới vX.Y.Z" (bấm để
  mở Cài đặt). `SettingsModal` → mục "Cập nhật phần mềm":
  phiên bản hiện tại, "Kiểm tra cập nhật", ghi chú phát hành, nút
  "Cập nhật ngay" / "Để sau", tiến độ tải theo % (khi biết tổng dung lượng).
- Trên Windows, `downloadAndInstall` xong thì app thoát để bộ cài đặt
  chạy rồi mở lại bản mới. Trên web artifact: kiểm tra trả
  `unavailable/not-tauri`, UI ghi rõ tính năng chỉ có ở bản desktop.

### 2.5. Logic thuần túy: package `@goldpulse/updater` (Node, có unit test)

- `packages/updater/src/`: `semver.ts` (parse/so sánh `MAJOR.MINOR.PATCH`
  - pre-release), `latestJson.ts` (parse/validate manifest `latest.json`,
    bắt buộc có `version` semver + `platforms["windows-x86_64"]` có
    `signature` + `url` HTTPS), `decide.ts` (chỉ "có bản mới" khi manifest
    hợp lệ VÀ version mới hơn; mọi trường hợp mờ đều an toàn).
- Adapter `apps/desktop/src/updater/updater.ts` dùng plugin để kiểm tra
  thật, rồi kiểm tra phòng thủ lại bằng `isNewerVersion` trước khi hiện
  "có bản mới" (chống manifest lạ). Handle `Update` được giữ trong bộ nhớ
  phiên để nút "Cập nhật ngay" dùng sau; bấm "Để sau" thì `close()`.
- `APP_VERSION = "0.1.0"` trong `updater.ts` chỉ để hiển thị trước khi có
  kết quả check; test khóa nó phải bằng version trong `tauri.conf.json`.

### 2.6. Vấn đề mở: artifact updater cho Windows (quyết ở tích hợp, nhóm A)

- Updater cần gói cập nhật có chữ ký: với target `msi` là `.msi.zip`,
  với target `nsis` là `.nsis.zip` (+ `.sig`), sinh ra khi bật
  `bundle.createUpdaterArtifacts` (xem docs/release-flow.md §3).
- Nhóm B **không đổi `bundle`** (nhóm A sở hữu; test của nhóm A đang khóa
  `targets == ["msi"]`): việc thêm target `nsis` và/hoặc bật
  `createUpdaterArtifacts` thuộc về nhóm A/agent tích hợp, cùng với job
  release trong `.github/workflows/windows.yml` (hiện nhóm A mới thêm ký
  số `.msi` + kiểm tra kích thước, chưa có job release/tag).
- Tên file artifact chính xác (`.msi.zip` hay `.nsis.zip`) **phải xác nhận
  từ log build CI của lần phát hành thật đầu tiên** — không đoán trước.

## 3. File đã đổi (nhóm B)

Mới:

- `packages/updater/package.json`, `tsconfig.json`,
  `src/{semver,latestJson,decide,index}.ts`,
  `src/{semver,latestJson,decide}.test.ts` — logic thuần + 26 test.
- `apps/desktop/src/updater/{updater,updateStore}.ts`,
  `updater.test.ts` (10 test mock, không cần Tauri/release thật),
  `UpdateSettingsSection.tsx` — adapter + UI mục Cài đặt.
- `apps/desktop/src/updater-config.test.ts` (8 test khóa cấu hình).
- `docs/adr/0023-gd6-auto-update.md` (file này), `docs/release-flow.md`.

Sửa (xem chi tiết từng dòng trong báo cáo bàn giao nhóm B):

- `apps/desktop/package.json` — thêm `@goldpulse/updater: workspace:*`,
  `@tauri-apps/plugin-updater: ^2.14.1`; `pnpm-lock.yaml` — 2 mục tương ứng.
- `apps/desktop/src-tauri/tauri.conf.json` — **chỉ thêm** `plugins.updater`
  (endpoints, `dialog: false`, pubkey placeholder). Không chạm `bundle`.
- `apps/desktop/src-tauri/Cargo.toml` — thêm `tauri-plugin-updater = "2"`.
- `apps/desktop/src-tauri/src/main.rs` — đăng ký plugin + cập nhật comment
  đầu file.
- `apps/desktop/src-tauri/capabilities/default.json` — thêm `"updater:default"`.
- `apps/desktop/src/i18n.ts` — 17 key `update.*` (vi + en).
- `apps/desktop/src/components/SettingsModal.tsx` — render
  `<UpdateSettingsSection />` sau mục API key.
- `apps/desktop/src/App.tsx` — auto-check một lần khi mở app.
- `apps/desktop/src/components/StatusBar.tsx` — banner bản mới (bấm mở Cài đặt).

Không sửa: `.github/workflows/windows.yml` (nhóm A đang sửa),
`bundle-config.test.ts` (nhóm A), mọi file của nhóm C/D.

## 4. Kiểm chứng (chạy trên VM, không có cargo, không có release thật)

- Test mới: 38/38 pass (20 package updater + 10 adapter mock + 8 khóa
  cấu hình). Toàn bộ suite: xem báo cáo bàn giao nhóm B.
- `tsc --noEmit` (root + desktop + package updater), `eslint`, `prettier`,
  `vite build` — xem báo cáo bàn giao.
- Kiểm chứng bằng mock: check trả available/up-to-date/lỗi/not-tauri;
  cài đặt qua handle mock với tiến độ 40% → 100% → finished; manifest
  sai định dạng / URL HTTP / thiếu signature đều bị từ chối.
- Cấu hình hợp lệ: JSON/TOML parse được; endpoint, plugin, quyền,
  dependency đều có test khóa.

## 5. Chưa thể xác minh — cần release thật đã ký (không làm giả)

1. **Biên dịch Rust** (`cargo`/`tauri build`): VM không có cargo — CI
   Windows sẽ biên dịch plugin updater + kiểm tra `Builder::new()`,
   quyền `updater:default`, pubkey placeholder có làm build lỗi không.
2. **End-to-end updater**: cần (a) pubkey thật thay placeholder,
   (b) secret `TAURI_SIGNING_PRIVATE_KEY` trên GitHub,
   (c) một release thật có `latest.json` + gói đã ký — lúc đó mới kiểm
   chứng được check → tải → xác minh chữ ký → cài → mở lại bản mới.
3. **Tên artifact updater** (`.msi.zip` hay `.nsis.zip`) và nội dung
   `latest.json` thật — xác nhận ở lần phát hành đầu tiên (xem §2.6).
4. **UI trên Windows thật** — section Cài đặt + banner StatusBar mới chỉ
   kiểm chứng bằng build Vite, chưa chạy trên app Tauri thật.

## 6. Rủi ro

- Mất `TAURI_SIGNING_PRIVATE_KEY` → mọi bản đã cài không nhận được cập
  nhật nữa (khóa mới không được bản cũ tin). Giữ khóa như chứng thư.
- Đổi pubkey đòi hỏi phát hành một bản cập nhật ký bằng khóa **cũ**
  (mang pubkey mới); nếu khóa cũ đã mất thì không đổi được.
- Updater không có rollback: bản lỗi chỉ sửa bằng cách phát hành bản mới.
- `latest.json` qua `/releases/latest/download/` chỉ thấy release
  không-phải-prerelease mới nhất — đừng gắn `latest.json` vào prerelease.
