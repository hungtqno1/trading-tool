# ADR-0028 — GD7: License/entitlement + FeatureGate + Admin (nền tảng Pro)

Ngày: 2026-11-30 · Trạng thái: Chấp nhận (lát cắt GD7, xem §7) · Phạm vi: GD7
· Liên quan: R3 `Kien-truc-GoldPulse-v2.0-Pro-VIP-R3.md` (§5, §6, §10, §17),
biên bản GD7, ADR-0011 (AI không bán làm Pro), ADR-0024 (SQLite)

## 0. Tài liệu R3 là bản nháp — đọc trước

Tài liệu kiến trúc R3 ngày 30/11/2026 là **bản nháp chờ nhà sáng lập phê duyệt,
không phải thiết kế thi công cuối cùng**. GD7 làm theo hướng của R3; mọi điểm
lệch khỏi R3 đều ghi rõ ở §7 dưới đây (không sửa lặng). Các quyết định Q1–Q8
ở R3 §18 (thứ tự GD8–GD10, giá Pro/VIP, RiskPolicy mặc định, MoR
LemonSqueezy hay Paddle, mobile, code-signing, mục tiêu AI 80%) **chưa được
chốt** — GD7 không tự chốt bất cứ điểm nào trong số đó, và không hard-code
giá, không hard-code MoR vào `packages/licensing`.

## 1. Bối cảnh

v1.0 (GD0–GD6, nghiệm thu 91/100) không có khái niệm license: mọi tính năng
đều mở. Để bán Pro/VIP (nhóm A/B/C), mọi tính năng Pro phải đi qua một cổng
duy nhất trước khi code tính năng — nếu không, mỗi tính năng sau này phải vá
chặn riêng, dễ lọt, khó thu hồi (R3 D1). Đồng thời nhà sáng lập yêu cầu bắt
buộc: anh nguyễn có tài khoản Admin riêng để chơi/thử toàn bộ tính năng,
không bị chặn bởi license/thanh toán (R3 D2).

## 2. Quyết định

### 2.1 Một cổng license duy nhất: `FeatureGate.canUse()`

`packages/licensing/` mới, pure TS, test được trong Node, không import
React/Tauri:

- `Plan`: `free | pro | vip`. `FeatureId`: đúng 12 feature key R3 §10
  (`chart.realtime`, `alerts.two-tier`, `backtest.demo`, `backtest.live`,
  `backtest.optimizer`, `scanner.realtime`, `journal.full`,
  `execution.paper`, `execution.live`, `sync.cloud`, `mobile.read`,
  `support.1-1`).
- `PLAN_FEATURES` là hằng số duy nhất làm nguồn thật cho phân quyền;
  `requiredPlan()` / `planIncludes()` đọc từ đó. UI và engine sau này
  chỉ gọi `canUse(feature, license, session, nowMs)` — không `if (plan
=== 'Pro')` rải rác.
- `canUse()` trả `{ allowed, reason }` với reason tiếng Việt để UI hiển
  thị trực tiếp ("Cần Pro", "License Pro đã hết hạn ngày…").
- License hết hạn → rớt về Free ngay, **không có grace period ngầm**
  (xem §7: lệch R3 §5.3).

### 2.2 Admin là vai trò, không phải gói license (R3 D2 — ĐÃ SỬA)

> **Sửa quan trọng so với brief R4 ban đầu:** brief ban đầu viết "Admin
> bypass TOÀN BỘ gating". Câu đó **sai theo R3 D2** và đã được sửa trong
> GD7: Admin bypass cổng **license/thanh toán**, **KHÔNG bypass** cổng
> an toàn/rủi ro (RiskPolicy, xác nhận lệnh live, kill switch, paper
> mặc định). `canUse()` cho admin trả `allowed` + ghi audit, nhưng
> RiskGate là cổng **riêng** — admin vẫn phải qua. Trong GD7 chưa có
> RiskGate (là việc GD8); ADR này ghi rõ điều đó để không ai hiểu
> "admin allowed ở canUse()" nghĩa là admin được đặt lệnh live tự do.

- `Session.role: 'admin' | 'user'`. `isAdmin()` là hàm duy nhất kiểm tra.
- Admin ở GD7 là **profile local** do chủ máy bật trong Settings — không
  hard-code tên/mật khẩu, không tự nhận diện theo máy (xem §7: lệch R3
  §6.2 về password + TOTP + hash Argon2).
- Mọi lần Admin bypass đều sinh mục audit (`AdminAuditEntry`: thời gian,
  tính năng, lý do) — `canUse()` trả `audit` trong kết quả và ghi vào
  `AdminAuditLog` nếu được truyền vào. Audit log ở GD7 là trong bộ nhớ
  (per-phiên); bảng `admin_audit` bền trong SQLite là bước hoàn thiện
  GD7 sau (xem §7).
- UI: màn Gói & License hiện badge "ADMIN — toàn quyền tính năng" và ghi
  chú "không bypass cổng an toàn/rủi ro (RiskGate, GD8)".

### 2.3 License key offline là chỗ cắm, không phải hệ thống bán hàng

- Định dạng `GP-PRO-XXXX-XXXX-XXXX` / `GP-VIP-…`, chỉ kiểm tra định dạng
  - checksum. **Không xác thực server, không chống làm giả** (ai đọc
    được thuật toán đều tự sinh được key). GD7 dùng nó làm chỗ cắm cho UI
    kích hoạt, lưu plan/hạn, gating — để bước thanh toán + xác thực server
    (theo R1/R3, sau khi chốt MoR ở Q5) thay thế phần validate này mà
    không sửa call-site.
- Key thô **không lưu bền**: app chỉ lưu `LicenseState` (plan +
  expiresAtMs) vào localStorage; key nhập xong là quên.
- Hạn mặc định khi kích hoạt: 365 ngày (truyền tường minh được khi người
  bán phát hành kỳ khác).

### 2.4 Tính năng v1.0 không bị khóa thêm

Free gồm đúng 3 key R3 §10 (`chart.realtime`, `alerts.two-tier`,
`backtest.demo`) — bao phủ toàn bộ v1.0 (biểu đồ + 17 chỉ báo + đa nguồn

- cảnh báo + backtest mẫu + preset + cài đặt). GD7 không đổi hành vi
  v1.0. Chỉ báo AI không nằm trong ma trận Pro (40,7% < mục tiêu 80%).

## 3. Thứ tự sau GD7 (đã chốt theo follow-up 30/11/2026 09:59)

**Không bắt đầu MT5 trong GD7.** Lát cắt tiếp theo:

1. **GD8 — Execution Paper + RiskGate + Journal** (làm sau khi GD7
   nghiệm thu xong **và** sau khi thiết kế R3 cho lát cắt đó được phê
   duyệt).
2. **GD9 — MT5 Live qua EA local + IPC** (sau GD8; live tiền thật chỉ
   sau khi demo pass + nhà sáng lập phê duyệt bằng văn bản — R3 §17 GD9).
3. GD10 (Backtest thật + Optimizer + Scanner) và GD11 (Cloud sync +
   Mobile) theo thứ tự R1 chốt (R3 §17: GD8 ↔ GD10 hoán đổi được; GD7
   phải trước tất cả; GD9 phải sau GD8).

**An toàn bắt buộc cho GD8/GD9 (ghi trước để R4 không làm sai):**

- Paper mặc định; live phải "mở khóa" có chủ đích từng tài khoản.
- Xác nhận trước mỗi lệnh thật (mặc định bật, hộp 30 s, hết hạn tự hủy).
- Tách paper/live trong UI **và** dữ liệu (`is_paper=1`,
  `is_admin_test=1` trong journal — không trộn thống kê live).
- Giới hạn rủi ro mặc định theo R3 §7.4 — **chờ chốt (R3 Q3)**:
  1% equity/lệnh, lỗ ngày 2%, tối đa 3 vị thế, kill switch.
- Không tự động đặt lệnh tiền thật khi chưa có xác nhận (không có chế
  độ live "không cần xác nhận" cho user mới).
- Mỗi lệnh có `clientOrderId` duy nhất, ghi SQLite trước khi gửi
  (idempotency); mất điện/crash giữa chừng không tự gửi lại.

## 4. Phương án đã loại (ở GD7)

- **Gating rải rác `if (plan === ...)` trong UI/engine** — loại: dễ lọt,
  khó thu hồi (R3 §2 nguyên tắc 1).
- **Admin = license key Pro/VIP** — loại: admin không phải license; admin
  cần bypass cả khi license hết hạn và không giới hạn máy (R3 §6.1).
- **Admin bypass cả RiskGate** — loại: biến tài khoản test thành tài
  khoản gây cháy tài khoản thật (R3 D2).
- **Lưu key thô / flag boolean "đã mua" trong localStorage làm bằng
  chứng mua** — loại: không chống giả mạo; key thô không lưu bền, flag
  boolean không phải license (R3 §5.3; signed license là bước sau, §7).
- **Tích hợp thanh toán (LemonSqueezy/Paddle/Stripe) trong GD7** — loại:
  MoR chưa chốt (R3 Q5), R7/R1 đề xuất Paddle 19/49 USD nhưng chưa có
  quyết định của nhà sáng lập; GD7 không hard-code giá hay MoR.

## 5. Hệ quả

- Mọi tính năng GD8–GD11 gọi `canUse()` — thêm tính năng chỉ cần thêm
  key + dòng ma trận + test, không sửa gating.
- `execution.live` được mở ở cổng license cho Pro/VIP không có nghĩa là
  đặt được lệnh live: lệnh live còn phải qua mở khóa live + RiskGate +
  xác nhận (GD8/GD9). UI BacktestPanel đã ghi rõ trạng thái này cho
  `backtest.live` (tính năng Pro, thuộc GD10, chưa triển khai).
- Admin test mặc định ở chế độ Paper (R3 §6.2); dữ liệu admin-test gắn
  cờ riêng khi Journal có ở GD8.

## 6. Chưa thể xác minh (GD7)

- Chưa kiểm chứng trên Windows thật (toast/tray/keyring — giới hạn đã
  biết từ v1.0, vẫn còn); mục Gói & License mới chỉ test bằng unit test
  Node (logic + store localStorage stub), chưa có kiểm chứng tay trên
  app Windows thật.
- Audit log bền (`admin_audit` SQLite) chưa có — chỉ log bộ nhớ.
- Signed license Ed25519 + verify server + grace 14 ngày + machine
  binding + revocation: chưa có (xem §7).

## 7. Độ lệch so với R3 (bản nháp) — ghi rõ, không sửa lặng

| #   | R3 yêu cầu                                                                                            | GD7 lát cắt này làm                                            | Còn thiếu / khi nào làm                                                              |
| --- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| L1  | Signed license Ed25519 + LicenseVerifier + License Server (Supabase Edge Fn + webhook MoR) (§5.2–5.4) | Key offline checksum, validate local, không server             | Cần chốt MoR (Q5) + server; làm ở bước hoàn thiện GD7 sau, trước khi bán             |
| L2  | Grace period 14 ngày khi mất mạng (§5.3)                                                              | Hết hạn → Free ngay, không grace                               | Cùng bước với L1 (cần verify server mới có grace có nghĩa)                           |
| L3  | Admin: password + TOTP, hash Argon2/bcrypt qua keyring, first-run seed, recovery file (§6.2)          | Công tắc profile local trong Settings, không mật khẩu          | Cần thiết kế auth admin riêng; không trình bày công tắc local như bảo mật cấp server |
| L4  | Audit log bền bảng `admin_audit` trong SQLite, không xóa được từ UI (§6.2)                            | Audit trong bộ nhớ (per-phiên) + `audit` trả về từ `canUse()`  | Lưu bền khi nối `licenses`/`admin_audit` vào SQLite (cùng bước L1)                   |
| L5  | LicenseStore lưu SQLite bảng `licenses` (§5.2)                                                        | localStorage (chỉ plan + hạn)                                  | Cùng bước L1                                                                         |
| L6  | Machine fingerprint + giới hạn số máy (§5.2–5.3)                                                      | Chưa có                                                        | Cùng bước L1                                                                         |
| L7  | Giá Pro $15–29 (R3 §5.1) / R7 đề xuất 19 USD, VIP 49 USD (ghi chú đối chiếu đầu R3)                   | Không hard-code giá ở đâu trong code                           | Chờ nhà sáng lập chốt giá (Q2) — giá nằm ở server MoR, app chỉ đọc entitlements      |
| L8  | Nộp hồ sơ MoR sớm ở GD7 (R3 §17 GD7)                                                                  | R4 không tự nộp bằng thông tin công ty khi chưa được phê duyệt | R1/R7 hỗ trợ hồ sơ; chờ phê duyệt                                                    |

## 8. Kiểm chứng

- Unit test `packages/licensing`: ma trận 12 key R3 §10 (Free 3 mở /
  9 khóa; Pro mở nhóm Pro, khóa mobile/support; VIP mở 12/12), hết hạn
  → Free (kể cả hết hạn đúng tại `nowMs`), admin bypass có audit +
  lý do nêu rõ không bypass RiskGate, key đúng/sai format/sai checksum,
  store hỏng → Free/user (không throw).
- Unit test app: localStorage license/session (không lưu key thô), chuỗi
  hiển thị plan/hạn/admin.
- Tổng test sau GD7: xem biên bản GD7 (phải tăng so với 685, không test
  cũ nào fail).
