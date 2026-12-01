# Biên bản bàn giao — V11-0: Contracts & Schema (V11-R4-02)

Ngày: 2026-12-01. Nhánh: `v11-0-contracts` (từ `afcc13c` = main `0f0dd28`). ADR: `docs/adr/0035-v11-contracts-failsafe.md`. Thiết kế: `Thiet-ke-V11-0-Contracts-R3.md` (R3, Founder gật 01/12/2026 10:49). QC: R7 theo `R7_QC_V11-0_Checklist_2026-12-01.md` (≥80/100, 0 Critical). 1 commit duy nhất, chưa merge, chưa tạo PR (parent mở draft PR bằng browser sau).

## 1. Phạm vi đã làm (chỉ contract — không logic nghiệp vụ, không UI)

- `packages/core/src/data-quality.ts`: `VolumeKind` (`"tick" | "exchange" | "unknown"`), `DataQuality` (đủ 8 trường), `isVolumeKind`, `isValidDataQuality`, `parseDataQuality`, `candleVolumeKind` (dữ liệu cũ → `"unknown"`, không suy đoán — A3).
- `packages/core/src/contract-specs.ts`: `ContractSpec` (đủ 10 trường; `brokerSymbol` là cấu hình, không đoán), `isValidContractSpec`, `parseContractSpec`.
- `packages/core/src/types.ts`: thêm `volumeKind?: VolumeKind` vào `Candle` (optional để không phá code cũ).
- `packages/core/src/sqlite-migrations.ts`: migration theo version (`PRAGMA user_version`), `G1_MIGRATION` version 1 — 7 bảng §G1 + index; `migrateToLatest` / `migrateToVersion` / `getSchemaVersion` (idempotent, up/down, fail-safe khi DB ở version cao hơn code biết).
- `packages/regime/src/types.ts` (+ `index.ts`): `Regime` — định nghĩa duy nhất 1 lần (R7 C-07), `REGIMES`, `isRegime`.
- `packages/mtf/src/types.ts` (+ `index.ts`): `TimeframeAlignment`, `isValidTimeframeAlignment`.
- `packages/decision/src/types.ts` (+ `index.ts`): `Decision`, `ScoreBreakdown`, `DecisionSnapshot` (+ `DECISIONS`, `isDecision`, `isValidScoreBreakdown`, `isValidDecisionSnapshot`); ghi rõ score KHÔNG phải xác suất thắng.
- `packages/decision/src/strategy-config.ts`: `ScoreWeights`, `StrategyThresholds`, `StrategyConfig`, `parseScoreWeights` (tổng = 100, sai → reject), `parseStrategyThresholds`, `validateStrategyConfig`. Không có hằng số trọng số nào trong code (R7 C-05).
- Đăng ký package mới (`decision`/`regime`/`mtf`): `package.json` + `tsconfig.json` theo mẫu `licensing` (GD7); `pnpm-lock.yaml` cập nhật bằng `pnpm install` (3 importer mới, +13 dòng). `pnpm-workspace.yaml`, root `tsconfig.json`, `vitest.config.ts` đã dùng glob `packages/*` nên không cần sửa.
- `packages/core/src/index.ts`: export thêm `data-quality`, `contract-specs`, `sqlite-migrations`.

## 2. File đổi (28 file, +1803 dòng, toàn thêm mới — 0 dòng xóa)

27 file đã stage + biên bản này. Danh sách đầy đủ: ADR-0035; core: `data-quality.ts` (+85), `data-quality.test.ts` (+89), `contract-specs.ts` (+87), `contract-specs.test.ts` (+74), `sqlite-migrations.ts` (+250), `sqlite-migrations.test.ts` (+278), `types.ts` (+8), `index.ts` (+3); decision: `types.ts` (+131), `types.test.ts` (+134), `strategy-config.ts` (+176), `strategy-config.test.ts` (+144), `index.ts` (+8), `package.json`, `tsconfig.json`; regime: `types.ts` (+30), `types.test.ts` (+19), `index.ts` (+5), `package.json`, `tsconfig.json`; mtf: `types.ts` (+40), `types.test.ts` (+59), `index.ts` (+5), `package.json`, `tsconfig.json`; `pnpm-lock.yaml` (+13).

Không động: `packages/alerts/` (A2 để V11-4), `packages/execution/` (GD8), nhánh hotfix/PR #3, `tauri.conf.json`/pubkey (B17 làm sau), UI, registry `ai-trend`/`ai-score`.

## 3. Phối hợp version migration với GD8 (R7 M-06 — đã làm trước khi viết migration)

Đã đọc `sqlite-store.ts` trên nhánh GD8 (`git show v2-gd8-paper-execution:...`, chỉ đọc, không checkout/sửa): GD8 KHÔNG dùng hệ version nào — các bảng GD8 (`execution_intents`, `positions`, `journal_trades`, `risk_policies`, `kill_switch_state`, `risk_events`, `order_events`) tạo bằng `CREATE TABLE IF NOT EXISTS` trong `packages/execution/src/execution-log.ts`, không đọc/ghi `PRAGMA user_version` (kiểm bằng `git grep user_version` trên nhánh GD8: 0 kết quả). Main (`afcc13c`) cũng không chỗ nào dùng `user_version`. Vì vậy V11-0 lấy **user_version = 1** cho migration G1 — không thể trùng với GD8. Tên 7 bảng G1 cũng không trùng tên bảng GD8 nào (`journal_notes` ≠ `journal_trades`). Ghi đầy đủ trong ADR-0035 §4.

## 4. Kiểm chứng (chạy thật, 2 lần toàn bộ đều xanh)

- **Test toàn bộ: 809/809 pass, 110/110 file** (baseline main `afcc13c`: 768 test — tăng đúng +41 test mới: data-quality 7, contract-specs 6, migrations 9, regime 2, mtf 3, decision types 6, strategy-config 8; +7 file test mới). Chạy 2 lần toàn bộ, không có test flaky.
- **Coverage (lần 2): Lines 97,48% | Branches 88,77% | Functions 97,3% | Statements 97,48%.** Package mới ≥90% lines: core/src 97,3%, decision/src 98,78%, regime/src 100%, mtf/src 100% (data-quality.ts 100%).
- **Typecheck: root + desktop + decision + regime + mtf — exit 0.** (1 lỗi gặp giữa chừng: test import `DataQuality` từ `./index.js` của decision thay vì `@goldpulse/core` — đã sửa, chạy lại xanh.)
- **ESLint (16 file mới/sửa): exit 0. Prettier (26 file mới/sửa + lockfile): sạch.**
- **Vite build desktop: pass (~6,8s).**
- **Test migration chạy trên SQLite thật (sql.js, không mock DB):** đủ 7 bảng + đúng cột §G1 + đủ index; lên/xuống/lên lại pass; chạy lại lần 2 no-op (idempotent, không trùng dòng); seed nến M1 + alert_events + bảng legacy → migrate → dữ liệu còn nguyên; version đích sai (-1 / 2 / 1.5) → throw; DB ở version 99 → từ chối migration; không cột nào chứa key/secret/token/password.
- **Lưu ý môi trường:** `pnpm install` lần đầu lỗi EPERM chown file lockfile tạm (file `pnpm-lock.yaml` cũ thuộc group `nogroup` 65534, pnpm chown theo owner cũ thì bị chặn trong namespace này) — đã xử lý bằng `chown 0:0 pnpm-lock.yaml` rồi chạy lại, lockfile cập nhật đúng (+13 dòng, 3 importer). Nhóm file này không ảnh hưởng git.

## 5. Làm rõ so với tài liệu gốc (ghi trong ADR-0035 §5)

1. `market_snapshots` thêm cột `id TEXT PRIMARY KEY` (thiết kế §1.2 cần `dataSnapshotId` → `market_snapshots.id`).
2. Index `backtest_runs` dùng `(strategy_version, created_at)` (docx không có cột `ts`; `created_at` là mốc lần chạy).
3. Ngưỡng dùng `minDiff` + thêm `sellMin: 75` (thiết kế §1.3 viết `spreadMin: 15` nhưng doc gốc §C định nghĩa 15 là chênh BUY–SELL tối thiểu).
4. Runner migration ở `sqlite-migrations.ts` (đúng thiết kế R3 §1.4), không sửa `sqlite-db.ts`.
5. Migration v1 chỉ có DDL, không seed dòng `strategy_configs`: trọng số khởi tạo chỉ tồn tại trong dòng DB khi V11-4/setup tạo bản config đầu tiên; không có hằng số trọng số trong code.

## 6. Kiểm tay (Founder / R7 đối chiếu — không cần máy thật cho V11-0)

1. Đọc ADR-0035 §4: số version migration = 1 + lý do không trùng GD8.
2. Đọc `sqlite-migrations.ts`: đủ 7 bảng + index; `migrateToLatest` idempotent.
3. Chạy `pnpm install --frozen-lockfile` trên máy sạch: phải pass (lockfile đã cập nhật).
4. CI của nhánh mới xanh (số run sẽ báo sau khi push).

## 7. Known issues / giới hạn (nói thẳng)

- **B17 vẫn lỗi** (auto-update: 0 release + pubkey placeholder) — Founder quyết 10:49 lưu lại làm sau, không nằm trong V11-0. Lưu ý: Founder đã tự tạo keypair minisign ngày 01/12 (~11:00, public key đã gửi qua base64); private key vào Secret `TAURI_SIGNING_PRIVATE_KEY` chưa xác nhận xong — Founder tự làm trên GitHub UI khi nối lại B17, không qua chat, không động vào V11-0.
- **L2 (B28) chưa xác minh:** XAUUSD/XAGUSD có stream được trên Twelve Data Basic trial WS không — cổng của V11-1, không chặn V11-0.
- **D-2/D-3/D-4 chưa chốt:** preset risk 0,5% vs 1%; fill model TC-21; bảng phân bổ gói — cần Founder chốt trước V11-4/V11-5.
- **Chưa có dữ liệu thật trong 7 bảng G1** (chưa có engine ghi vào — V11-4 mới ghi `decision_events`/`trade_plans`); test migration chạy trên sql.js trong Node — hành vi trên file DB thật của desktop (qua `db_read`/`db_write`) sẽ kiểm lại khi V11-1/V11-4 nối store.
- **GD7 không có bảng SQLite nào** (audit GD7 không persist — đã kiểm bằng grep `CREATE TABLE` trên main): test M-05 seed 2 bảng thật hiện có (`candles_m1`, `alert_events`) + 1 bảng legacy, thay vì "bảng GD7" như checklist R7 viết.
- PR #3 (hotfix, CI #46571016893) đã XANH lúc 10:52, Founder đang kiểm tay FRED + Telegram trên .msi mới — track song song, không liên quan code V11-0.
