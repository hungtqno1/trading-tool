# ADR-0059 — ADM-HIDE: bỏ tài khoản Admin hẳn (không còn đường bypass license)

> Trạng thái: **đã code** (nhánh `adm-hide-remove-admin`, nền main `998d46e2`
> — đã gồm PR #50 AI-ADV Phase A + PR #51 LIC-HARD lát 1 + PR #52 public
> key thật).
> Thiết kế: `Thiet-ke-ADM-HIDE-An-nut-Admin-R3.md` (R3, 09/12/2026).
> Founder chốt phương án **B — bỏ Admin hẳn** (D-ADM-01..08) ngày 10/12 ~08:51
> (chat chính, bấm nút); R6 giao R4 code.

## Bối cảnh

- GD7 (ADR-0028 §7 L3) để lại tài khoản Admin là công tắc profile local
  trong Cài đặt: bấm "Bật tài khoản Admin" là dùng toàn bộ 12 tính năng
  (kể cả Pro/VIP) mà không cần license — không mật khẩu, không xác thực.
  LIC-HARD lát 1 giữ nguyên Admin (LIC-11) vì lúc đó ưu tiên là khóa
  license trả phí.
- Vấn đề là mô hình kinh doanh: LIC-HARD vừa làm cứng key trả phí
  (Ed25519, khóa máy) thì nút Admin vẫn là đường bypass một cú bấm,
  miễn phí, nằm ngay trong bản release công khai. Khách mua Pro
  $10–29/tháng trong khi nút "Bật tài khoản Admin" ở ngay trong Cài đặt
  thì LIC-HARD mất ý nghĩa.
- Ranh giới trung thực (D-LIC-10 kéo dài): repo công khai — không phương
  án client-side nào chặn được người quyết tâm vá binary / build lại từ
  source. Mục tiêu là **xóa đường bypass tầm thường, một cú bấm, ai mở
  Cài đặt cũng thấy** — không phải DRM không thể phá. Không ghi
  "không thể crack" ở UI/tài liệu.

## Quyết định đã chốt (Founder, 10/12 ~08:51 — D-ADM-01..08)

| Mã       | Nội dung                                                                                                                                                                                                                                                                                                                        |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-ADM-01 | Phương án chính: **B — Bỏ Admin hẳn** khỏi bản phát hành (xóa nút, xóa khái niệm phiên Admin, xóa đường bypass). Phương án A (ẩn nút ở release, giữ ở dev) chỉ là dự phòng; phương án C (mật khẩu/TOTP) **không chọn làm chính** (khách tự đặt mật khẩu trên máy mình — xem thiết kế §5.4).                                     |
| D-ADM-02 | Founder kiểm thử toàn bộ tính năng bằng **license VIP test tự phát hành** (30 ngày, máy của Founder, bằng CLI `scripts/licensing/issue-license.mjs` đã có). Không tạo đường bypass test riêng nào khác.                                                                                                                         |
| D-ADM-03 | Chuyển đổi: lần chạy đầu tiên của bản mới, **xóa key `goldpulse.session.v1`** khỏi localStorage (migration một lần, có test) + thông báo một lần (R5 chốt câu chữ). Máy Founder đang bật Admin → sau nâng cấp về User, kích hoạt lại bằng license VIP test.                                                                     |
| D-ADM-04 | Dữ liệu lịch sử giữ nguyên: cờ `isAdminTest` / cột `is_admin_test` và `unlockedBy` **giữ lại** (không migration xóa cột); bản ghi mới luôn `false` / `'user'`; badge "(admin test)" chỉ còn hiện trên dòng cũ.                                                                                                                  |
| D-ADM-05 | `canUse()` đổi chữ ký — **bỏ tham số session** (cổng duy nhất chỉ còn `canUse(feature, license, nowMs)`); mọi call-site + test cập nhật theo.                                                                                                                                                                                   |
| D-ADM-06 | Không thêm secret/mật khẩu/TOTP trong lát này; không lưu gì mới vào repo/chat/keyring cho ADM-HIDE. Phương án C được ghi là **phương án đã loại làm chính**, không phải lát sau tự động làm.                                                                                                                                    |
| D-ADM-07 | Từ ngữ: R5 rà mọi chuỗi mới/sửa (thông báo chuyển đổi, ghi chú thay `adminNote`, hướng dẫn kích hoạt license test); không ghi "không thể crack" (D-LIC-10 kéo dài); ghim bằng test.                                                                                                                                             |
| D-ADM-08 | Ranh giới: **không đụng** `signedLicense.ts` (verify chữ ký), RiskGate, 5 bước mở khóa live S3, Decision Engine, backtest/scanner logic, `plans.ts`, `machine.ts`, `scripts/licensing/*`. LIC-11 của LIC-HARD (Admin giữ nguyên) **bị thay thế bởi D-ADM-01** (ghi nhận ở đây, không sửa ngược file thiết kế LIC-HARD đã chốt). |

## Cách làm

### Xóa khỏi `packages/licensing`

- `entitlement.ts`: xóa `Session` / `SessionRole` / `USER_SESSION` /
  `ADMIN_SESSION` / `isAdmin()`; `canUse(feature, license, nowMs)` bỏ
  tham số session + tham số `auditLog`; xóa nhánh bypass admin;
  `Entitlement` bỏ trường `audit`; `featureStatusList` bỏ tham số session.
- `store.ts`: xóa `SessionStore` / `readSession()` / `setAdminRole()` /
  `createMemorySessionStore()`; chỉ còn store license.
- `audit.ts` + `audit.test.ts`: xóa toàn bộ — không còn sự kiện bypass
  nào để audit (ADR-0028 L4 đóng theo cách "không còn gì để log", không
  phải bằng cách xây bảng bền).
- `index.ts`: bỏ export `audit.js`.

### Xóa khỏi desktop

- `licensing/licenseStore.ts`: xóa `SESSION_STORAGE_KEY`,
  `createLocalSessionStore()`, `loadSessionState()`, `saveSessionState()`;
  thêm `migrateLegacyAdminSession()` (D-ADM-03) — xóa key
  `goldpulse.session.v1` nếu còn, trả true khi đã xóa.
- `licensing/licenseUi.ts`: xóa `adminNote()`; thêm `licenseTestNote(lang)`
  — ghi chú thay thế ("Không có tài khoản Admin trong bản này…",
  key `lic.noAdminNote`, vi+en theo Phụ lục thiết kế, R5 chốt).
- `components/SettingsModal.tsx`: xóa state `session`,
  `handleToggleAdmin()`, nút toggle + badge "ADMIN — toàn quyền", dòng
  `adminNote`; danh sách tính năng gọi `featureStatusList` không session.
- `engine/engine.ts`: xóa dep `getSession` (ExecutionService) /
  `getSessionRole` (Mt5LiveService); cổng scanner gọi `canUse` không session.
- `engine/execution-service.ts`: xóa dep `getSession`; xóa adapter
  `RiskEventAuditLog` (không còn sự kiện admin-bypass để ghi vào
  `risk_events`); `actor()` luôn `'user'`; intent mới luôn
  `isAdminTest: false`.
- `engine/mt5-live.ts`: xóa dep `getSessionRole`; `actorRole()` luôn
  `'user'`; unlock mới luôn `unlockedBy: 'user'`.
- `components/BacktestPanel.tsx`, `ScannerPanel.tsx`: gọi `canUse`
  không session. ScannerPanel bỏ nhánh "admin bypass → tối đa 10 mã":
  số mã tối đa chỉ theo gói hiệu lực (`maxSymbolsForPlan`).
- `App.tsx`: lần mở app đầu tiên, `migrateLegacyAdminSession()` xóa
  key cũ + hiện thông báo chuyển đổi một lần (key
  `lic.adminRemovedNotice`, vi+en theo Phụ lục thiết kế, R5 chốt).
- `i18n.ts`: thêm 2 key vi+en — `lic.adminRemovedNotice`,
  `lic.noAdminNote` (không thêm key mới cho hướng dẫn kích hoạt license
  test — các key `lic.*` đã có từ LIC-HARD lát 1 đã đủ).

### Giữ lại (D-ADM-04)

- Cờ `isAdminTest` / cột `is_admin_test` (`packages/execution/*`,
  `executionStore.ts`) và badge "(admin test)" (`JournalTab.tsx`,
  `OrdersTab.tsx`) — chỉ để đọc dữ liệu cũ; không migration xóa cột.
- `mt5-store.ts` giữ cột `unlocked_by` (bản ghi cũ `'admin'` vẫn đọc đúng).

### Không đụng (D-ADM-08)

`signedLicense.ts`, RiskGate, 5 bước mở khóa live S3, Decision Engine,
backtest/scanner logic, `plans.ts`, `machine.ts`, `scripts/licensing/*`.

### Không mất gì thực sự (thiết kế §4.2)

- Không có feature flag nào trong code nên không mất khả năng dùng tính
  năng chưa phát hành; Admin vốn không bypass 5 bước mở khóa live S3.
- Chỉ mất cờ tách dữ liệu test khỏi thống kê với bản ghi mới — chấp nhận
  được: Founder là người dùng duy nhất của máy đó, journal không có dữ
  liệu khách hàng nào để trộn vào.

## Kiểm chứng

- Full suite **214 files / 2083 tests, 0 fail** (nền main 998d46e2:
  215/2084). Chênh −1 file / −1 test so với nền, giải trình đầy đủ,
  KHÔNG phải hồi quy: xóa `audit.test.ts` theo thiết kế (§8 — 1 file,
  4 test) −4; trong các file còn lại thêm 20 test mới (migration xóa
  key 5, `licenseTestNote` vi+en + ghim từ cấm 5, "không còn bypass" 4
  - `featureStatusList` Free 1, O-d mới 1, execution-service mới 3,
    đổi tên test ghim key lic.* 37→39: 1)
    và xóa 18 test cũ đã thay kỳ vọng (session store 3, session
    licenseStore 3, adminNote 2, admin bypass 5, O-d cũ 1,
    execution-service cũ 3, test ghim key lic.* cũ 37 key: 1) → ròng +2. Tổng: 2084 − 4 + 2 = 2082; delta 1 (dòng policy mục Risk) thêm 1 test ghim key `risk.policyAuditNote` → 2083;
    files: 215 − 1 = 214. ✓
    typecheck root + desktop exit 0; ESLint exit 0; Prettier pass trên
    file đã đổi; Vite build exit 0 (built 7.33s).
- Grep sau code: không còn tham chiếu nào tới `Session` / `isAdmin` /
  `ADMIN_SESSION` / `setAdminRole` / `readSession` / `adminNote` /
  `getSession` / `getSessionRole` ngoài tên key legacy
  `goldpulse.session.v1` (chỉ còn trong `migrateLegacyAdminSession()` +
  test của nó — để xóa một lần khi nâng cấp) và dữ liệu cũ được giữ
  (`isAdminTest` / `is_admin_test` / `unlocked_by` / badge
  "(admin test)" trên dòng cũ, D-ADM-04); các hit còn lại chỉ là
  comment ghi rõ lý do đổi kỳ vọng.
- Không đụng `signedLicense.ts`, RiskGate, S3 live-unlock, Decision
  Engine, `plans.ts`, `machine.ts`, `scripts/licensing/*` (git status
  xác nhận).
- Rust không biên dịch trên VM (không có cargo) — CI là cổng Rust.

## Điểm mở

- O-ADM-2 (cổng §9, trước merge): kiểm tra lại một lần với gói **VIP**
  30 ngày trên máy Founder — kích hoạt VIP ĐẠT + đủ 12/12 tính năng mở
  - hết hạn đúng 30 ngày. Founder tự phát license VIP test bằng CLI đã
    có; R7 phối hợp kiểm tra.
- O-ADM-3 (R5): câu chữ cuối vi+en — R5 rà trên head PR (ảnh chụp màn
  hình thật sau khi có bản build).
- 2 ca phủ định LIC-HARD §9.2 không bị ảnh hưởng (ADM-HIDE không đụng
  đường verify chữ ký) — nếu chưa báo xong thì test lại sau, không chặn
  merge ADM-HIDE.
