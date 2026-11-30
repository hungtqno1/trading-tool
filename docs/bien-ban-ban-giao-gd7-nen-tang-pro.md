# Biên bản bàn giao — GD7: License/FeatureGate + Admin (nền tảng Pro)

Ngày: 2026-11-30 · Nhánh: `v2-p1-nen-tang-pro` · ADR: `docs/adr/0028-gd7-license-admin.md`
· Baseline: v1.0 GD0–GD6 (685/685 test, coverage 97,24% lines, nghiệm thu 91/100)
· Tài liệu kiến trúc R3: `workspace/goals/goldpulse-desktop/files/Kien-truc-GoldPulse-v2.0-Pro-VIP-R3.md`
— **BẢN NHÁP chờ nhà sáng lập phê duyệt, không phải thiết kế cuối.**
GD7 làm theo hướng R3; điểm nào lệch khỏi R3 ghi rõ ở ADR-0028 §7.

## 1. Phạm vi GD7 (đã làm — chỉ chừng này)

- Package mới `packages/licensing/` (pure TS, chạy trong Node, không
  import React/Tauri): Plan Free/Pro/VIP, 12 feature key đúng R3 §10,
  ma trận `PLAN_FEATURES` duy nhất, `FeatureGate.canUse()` là cổng
  gating duy nhất, license key offline, store license/phiên, audit log
  Admin.
- Tài khoản Admin (bắt buộc): profile local bật trong Settings, mở toàn
  bộ **tính năng** (bypass license/thanh toán), có ghi audit. **Không
  bypass cổng an toàn/rủi ro** (RiskGate là cổng riêng, GD8) — xem §5.
- Tích hợp UI tối thiểu: mục "Gói & License" trong SettingsModal (xem
  gói/hạn, nhập key, bật/tắt Admin + badge, danh sách 12 tính năng kèm
  trạng thái khóa/mở); BacktestPanel ghi rõ `backtest.live` là tính
  năng Pro thuộc GD10, chưa triển khai.
- Tài liệu: ADR-0028 + biên bản này + README (mục v2.0 GD7).

## 2. Không làm trong GD7 (ghi rõ để không ngộ nhận)

- **Không bắt đầu MT5.** Thứ tự đã chốt (follow-up 30/11/2026 09:59):
  GD8 Execution Paper + RiskGate + Journal → GD9 MT5 Live qua EA local
  - IPC — làm **sau** khi GD7 nghiệm thu xong **và** sau khi thiết kế R3
    cho lát cắt đó được phê duyệt. An toàn bắt buộc cho GD8/GD9 (paper
    mặc định, xác nhận trước mỗi lệnh thật, tách paper/live trong UI +
    dữ liệu, giới hạn rủi ro 1%/lệnh – 2%/ngày – tối đa 3 vị thế – kill
    switch theo R3 §7.4 **chờ chốt**, không tự động đặt lệnh tiền thật
    khi chưa xác nhận): xem ADR-0028 §3.
- Không tích hợp thanh toán (LemonSqueezy/Paddle/Stripe chưa chốt — R3
  Q5; R7 đề xuất Paddle 19/49 USD, R1 đề xuất giá khác — chưa có quyết
  định của nhà sáng lập). Không hard-code giá hay MoR.
- Không signed license Ed25519, không verify server, không grace 14
  ngày, không machine binding, không thu hồi (xem ADR-0028 §7 L1–L8).
- Không đưa chỉ báo AI vào Pro (ai-trend 40,7%, mục tiêu 80% chưa đạt).
- **Vòng cải thiện AI 2 chạy song song ở luồng chính, không chờ GD7,
  GD7 cũng không chờ nó.** GD7 không chạm `packages/indicators`, không
  chạm file trọng số AI (`weights-*.json`) hay `ai-*.ts`. Nếu vòng AI
  không đạt thì GD7 không có gì thay đổi.

## 3. File thay đổi

| File                                               | Nội dung                                                                                    |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `packages/licensing/package.json`, `tsconfig.json` | Package mới `@goldpulse/licensing`                                                          |
| `packages/licensing/src/plans.ts`                  | 12 feature key R3 §10, `PLAN_FEATURES`, `requiredPlan`, `planIncludes`                      |
| `packages/licensing/src/entitlement.ts`            | `LicenseState`, `Session`, `canUse()` + audit, `featureStatusList`                          |
| `packages/licensing/src/key.ts`                    | Key offline `GP-PRO/VIP-XXXX-XXXX-CCCC` (định dạng + checksum), kích hoạt 365 ngày mặc định |
| `packages/licensing/src/store.ts`                  | Interface `LicenseStore`/`SessionStore` + store bộ nhớ                                      |
| `packages/licensing/src/audit.ts`                  | `AdminAuditLog` trong bộ nhớ, mục audit bypass                                              |
| `packages/licensing/src/*.test.ts` (5 file)        | 57 test mới cho package licensing (xem §4)                                                  |
| `apps/desktop/src/licensing/licenseStore.ts`       | Nối localStorage (chỉ plan + hạn, **không lưu key thô**)                                    |
| `apps/desktop/src/licensing/licenseUi.ts`          | Chuỗi hiển thị plan/hạn/Admin                                                               |
| `apps/desktop/src/licensing/*.test.ts` (2 file)    | Test store localStorage + chuỗi hiển thị                                                    |
| `apps/desktop/src/components/SettingsModal.tsx`    | Mục "Gói & License"                                                                         |
| `apps/desktop/src/components/BacktestPanel.tsx`    | Ghi chú khóa `backtest.live` (GD10)                                                         |
| `apps/desktop/package.json`, `pnpm-lock.yaml`      | Thêm dep `@goldpulse/licensing` (workspace)                                                 |
| `docs/adr/0028-gd7-license-admin.md`               | ADR-0028 (kèm bảng độ lệch R3 §7)                                                           |
| `README.md`                                        | Mục v2.0 GD7                                                                                |

## 4. Kết quả kiểm tra (số liệu thật, đo ngày 30/11/2026)

| Kiểm tra                           | Kết quả                                                              |
| ---------------------------------- | -------------------------------------------------------------------- |
| `pnpm test` (đầy đủ)               | **742/742 pass (99 file)** — 685 cũ + 57 mới, không test cũ nào fail |
| `pnpm typecheck`                   | Sạch (0 lỗi)                                                         |
| `pnpm lint`                        | Sạch (0 lỗi)                                                         |
| Prettier (`--check` trên file GD7) | Sạch                                                                 |
| `pnpm test:coverage`               | Xem ghi chú dưới                                                     |

**Coverage:** chạy đo có loại 1 file để đo được (xem ghi chú): 734/734 pass;
All files **lines 93,78% / branches 88,43% / functions 97,19% /
statements 93,78%** — vượt ngưỡng repo (80/70/80/80).
Package licensing riêng: **lines 98,82% / branches 95,69% / functions
96,66%** (entitlement/plans/audit 100% cả 4 chỉ số; key 100% lines,
88% branches; store 93,54% lines).

**Ghi chú về 2 điểm cần giải thích rõ (không giấu):**

1. **Coverage toàn repo 93,78% lines, thấp hơn GD6 (97,24%).**
   Nguyên nhân duy nhất đo được: lần đo coverage đã loại file
   `packages/indicators/src/ai/ai-backtest.test.ts` (8 test) để đo được
   (xem điểm 2). File đó là test duy nhất bao phủ `eval.ts` nên
   `indicators/src/ai` rớt còn 52,94% lines (`eval.ts` 0%, dòng 2–529).
   Đây là hệ quả của cách đo, không phải code GD7 làm giảm coverage:
   package licensing đạt 98,82% lines, các package khác giữ nguyên mức
   cũ (alerts 97,13%, indicators 98,66%, providers 96,35%).
2. **Test `ai-backtest.test.ts` timeout 1 lần trong 2 lần chạy coverage.**
   Lỗi: "Test timed out in 5000ms" ở test "không nhìn trước tương lai"
   — test AI nặng, chạy chậm hơn khi bật coverage (tải CPU cao).
   File này **không thuộc GD7** (luồng AI 2 đang chạy song song) và
   **pass 8/8 khi chạy riêng** (22 s). GD5 đã ghi nhận test nhạy thời
   gian flake 1 lần dưới tải CPU. GD7 không sửa, không chạm file này.
   Full run `pnpm test` không coverage: 742/742 xanh.

## 5. Sửa quan trọng trong GD7 (theo R3, ghi để R7 kiểm tra)

Brief R4 ban đầu viết "Admin bypass TOÀN BỘ gating" — **sai theo R3 D2
(§6)**. Đã sửa trong code/test/tài liệu: Admin bypass cổng
license/thanh toán (có audit), **không bypass** cổng an toàn/rủi ro.
`canUse()` cho admin trả `allowed` + `audit` + reason nêu rõ
"Không bypass cổng an toàn/rủi ro (RiskGate, GD8)". RiskGate chưa có
trong GD7 (là việc GD8) — ADR-0028 ghi rõ, không được hiểu "admin
allowed ở canUse()" nghĩa là được đặt lệnh live tự do.

## 6. Rủi ro & việc chưa làm

1. **Key offline không chống giả mạo.** Ai đọc được thuật toán checksum
   trong code đều tự sinh được key. Đây là chỗ cắm có chủ đích — không
   được bán bằng key offline. Cần signed license + server verify trước
   khi bán (ADR-0028 §7 L1).
2. **Admin GD7 là công tắc local, chưa phải auth server.** Không mật
   khẩu, không TOTP, không hash. Không trình bày như bảo mật cấp server.
   Thiết kế auth admin riêng (R3 §6.2) là bước hoàn thiện GD7 sau.
3. **Audit log chưa bền.** Chỉ log trong bộ nhớ (per-phiên); bảng
   `admin_audit` SQLite chưa có.
4. **Chưa kiểm chứng tay trên Windows thật.** Mục Gói & License mới chỉ
   kiểm chứng bằng unit test Node; cần kiểm chứng tay trên app Windows
   (mở Settings → nhập key sai/đúng, bật/tắt Admin) trước khi phát hành.
5. **Chưa có grace 14 ngày, machine binding, thu hồi** (ADR-0028 §7).
6. **CI trên nhánh chưa xanh tại thời điểm viết biên bản** — CI chỉ chạy
   trên push main/PR (`.github/workflows/windows.yml`); nhánh
   `v2-p1-nen-tang-pro` chưa push lên remote tại thời điểm viết biên bản,
   cần push nhánh + mở PR để có kết quả CI.
   Không khẳng định CI xanh khi chưa có kết quả.
7. **Xung đột merge có thể có với luồng AI 2** (luồng chính đang thêm
   `scripts/ai2_*.py`, `fixtures/ethusdt_m1_2y.csv`, `train_ai_trend_v3_*.py`
   vào working tree — các file đó **không** thuộc commit GD7 này).
   Nếu merge nhánh GD7 xung đột với main do luồng AI tích hợp trọng số,
   báo parent, **không tự resolve bằng cách ghi đè file AI**.

## 7. Bước tiếp theo (cần phê duyệt, không tự làm)

1. Nhà sáng lập/R7 nghiệm thu GD7 (điểm ≥ 80/100, không Critical) →
   merge nhánh `v2-p1-nen-tang-pro` vào main → CI xanh → .msi mới.
2. Chốt Q1–Q8 ở R3 §18 (đặc biệt: thứ tự GD8↔GD10, giá, RiskPolicy
   mặc định Q3, MoR Q5) + phê duyệt thiết kế R3 cho lát cắt GD8.
3. GD8: Execution Paper + RiskGate + Journal (theo ADR-0028 §3).
4. Hoàn thiện GD7 trước khi bán: signed license + server verify +
   grace + `admin_audit` SQLite + auth admin (password/TOTP) — xem
   ADR-0028 §7 L1–L6.
