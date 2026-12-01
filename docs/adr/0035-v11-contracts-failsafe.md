# ADR-0035 — V11-0: Contracts & Schema (DataQuality, ContractSpec, Decision/Regime/MTF, migration G1)

Ngày: 2026-12-01. Trạng thái: đã triển khai trên nhánh `v11-0-contracts` (từ `afcc13c` = main `0f0dd28`), chờ R7 QC + CI Windows. Thiết kế: `Thiet-ke-V11-0-Contracts-R3.md` (R3, Founder gật 01/12/2026 10:49). QC: checklist `R7_QC_V11-0_Checklist_2026-12-01.md`.

## 1. Bối cảnh

v1.1 Decision Support cần một lớp contract chung trước khi viết engine: kiểu dữ liệu chất lượng, thông số hợp đồng, kiểu quyết định/regime/MTF, cấu hình chiến lược có version, và 7 bảng SQLite §G1. V11-0 chỉ tạo contract — không logic nghiệp vụ, không UI, không sửa hành vi hiện có (thiết kế §2).

## 2. Luồng dữ liệu (đích đến v1.1)

```
Provider → Hub → Indicator → Regime / MTF → Scoring → Decision Gate → Trade Plan → UI / Alert
                              (V11-4)        (V11-4)    (V11-4)        (V11-4)
```

V11-0 chỉ đặt các đầu nối của luồng này: `DataQuality` (đầu vào Gate), `ContractSpec` (đầu vào Trade Plan / tính size), `DecisionSnapshot` (đầu ra Gate, lưu `decision_events`), `TimeframeAlignment` (đầu vào Scoring), `StrategyConfig` (trọng số + ngưỡng có version, đầu vào Scoring/Gate), 7 bảng G1 (lưu snapshot/quyết định/plan/paper/journal/backtest).

## 3. Fail-safe NFR-15 (không dữ liệu hợp lệ → WAIT / NO_TRADE)

Quy tắc bắt buộc cho mọi giai đoạn sau: Decision Gate chỉ chạy scoring khi `DataQuality` hợp lệ — `stale = false`, `hasUnpatchedGap = false`, `providerDown = false`, `spreadAbnormal = false`, `volumeUnusable = false`. Bất kỳ cờ nào xấu → quyết định là `WAIT` (thiếu dữ liệu tạm thời) hoặc `NO_TRADE` (dữ liệu không dùng được), không phát tín hiệu BUY/SELL, không tạo Trade Plan. Score không bao giờ được hiểu là xác suất thắng — mọi UI/report dùng `DecisionSnapshot` phải ghi rõ điểm 0–100 là độ phù hợp tín hiệu (xem ghi chú trong `packages/decision/src/types.ts`).

## 4. Phối hợp version migration với GD8 (R7 M-06 — bắt buộc)

**Kết quả kiểm tra (đọc trước khi viết migration):** GD8 (nhánh `v2-gd8-paper-execution`, commit `c050be7`, chưa merge) KHÔNG dùng hệ version nào. Các bảng GD8 (`execution_intents`, `positions`, `journal_trades`, `risk_policies`, `kill_switch_state`, `risk_events`, `order_events`) được tạo bằng `CREATE TABLE IF NOT EXISTS` trực tiếp trong `packages/execution/src/execution-log.ts`; không có chỗ nào trên nhánh GD8 đọc hay ghi `PRAGMA user_version` (đã kiểm bằng `git grep user_version` + `CREATE TABLE` trên nhánh GD8). Main hiện tại (`afcc13c`) cũng không có chỗ nào dùng `user_version` (chỉ có 2 `CREATE TABLE`: `candles_m1`, `alert_events`).

**Quyết định:** V11-0 giới thiệu cơ chế version duy nhất cho file DB (`PRAGMA user_version`, chạy trong `packages/core/src/sqlite-migrations.ts`) và lấy **user_version = 1** cho migration G1 (7 bảng §G1). Số này không thể trùng với GD8 vì GD8 không chiếm số version nào, và tên 7 bảng G1 không trùng tên bất kỳ bảng GD8 nào (`journal_notes` G1 khác `journal_trades` GD8). Giai đoạn sau muốn thêm migration phải tăng số (2, 3, …), không dùng lại số 1, và ghi vào ADR. Nếu GD8 rebase gặp xung đột version thì dừng và báo R3/R6 — không tự đổi số version của GD8.

## 5. Làm rõ so với tài liệu gốc (không phải sai khác yêu cầu)

1. **`market_snapshots` thêm cột `id TEXT PRIMARY KEY`:** thiết kế R3 §1.2 yêu cầu `DecisionSnapshot.dataSnapshotId` trỏ tới `market_snapshots.id`, trong khi bảng §G1 trong docx không liệt kê cột `id`. Thêm `id` để tham chiếu này có thật.
2. **Index `backtest_runs` dùng `(strategy_version, created_at)`:** docx §G1 không có cột `ts` cho bảng này; `created_at` là mốc thời gian của lần chạy, nên index theo thiết kế §1.4 được hiện thực bằng `created_at`.
3. **Tên ngưỡng `minDiff` + thêm `sellMin`:** ví dụ trong thiết kế R3 §1.3 viết thresholds `{ buyMin: 75, spreadMin: 15, rrMin: 1.5 }`, nhưng doc gốc §C định nghĩa số 15 là chênh BUY–SELL tối thiểu ("chênh BUY-SELL ≥ 15"), không phải ngưỡng spread — nên V11-0 dùng tên `minDiff`, và thêm `sellMin: 75` vì doc §C yêu cầu SELL Score ≥ 75 như BUY. Ví dụ trong thiết kế được ghi "vd." nên đây là làm rõ, không đổi yêu cầu.
4. **Runner migration đặt ở `packages/core/src/sqlite-migrations.ts`** (theo đúng thiết kế R3 §1.4) thay vì sửa `packages/core/src/sqlite-db.ts` như đề xuất D-b trong báo cáo kiểm kê R4 — `sqlite-db.ts` không động vào. Runner chỉ dùng kiểu `SqlJsDb` từ đó.
5. **Migration v1 chỉ có DDL, không seed dòng strategy_config:** trọng số khởi tạo 25/20/15/15/10/10/5 sẽ chỉ tồn tại trong dòng `strategy_configs` khi V11-4 (hoặc bước setup đầu tiên) tạo bản config đầu tiên — không có hằng số trọng số nào trong code TypeScript (R7 C-05). Validate tổng = 100 đã có trong `parseScoreWeights` + `validateStrategyConfig`.

## 6. Contract đã tạo (V11-0)

- `packages/core/src/data-quality.ts`: `VolumeKind` (`"tick" | "exchange" | "unknown"`), `DataQuality` (đủ 8 trường), `isVolumeKind`, `isValidDataQuality`, `parseDataQuality`, `candleVolumeKind` (dữ liệu cũ không có `volumeKind` → `"unknown"`, không suy đoán).
- `packages/core/src/contract-specs.ts`: `ContractSpec` (đủ 10 trường; `brokerSymbol` là cấu hình, không đoán), `isValidContractSpec`, `parseContractSpec`.
- `packages/core/src/types.ts`: thêm `volumeKind?: VolumeKind` vào `Candle` (optional để không phá code cũ; dữ liệu cũ → `"unknown"` qua helper).
- `packages/core/src/sqlite-migrations.ts`: `G1_MIGRATION` (version 1), `migrateToLatest` / `migrateToVersion` / `getSchemaVersion` (idempotent, up/down, fail-safe khi DB ở version cao hơn code biết).
- `packages/regime/src/types.ts`: `Regime` (định nghĩa duy nhất 1 lần — R7 C-07), `REGIMES`, `isRegime`.
- `packages/mtf/src/types.ts`: `TimeframeAlignment`, `isValidTimeframeAlignment`.
- `packages/decision/src/types.ts`: `Decision`, `ScoreBreakdown`, `DecisionSnapshot` (+ `DECISIONS`, `isDecision`, `isValidScoreBreakdown`, `isValidDecisionSnapshot`).
- `packages/decision/src/strategy-config.ts`: `ScoreWeights`, `StrategyThresholds`, `StrategyConfig`, `parseScoreWeights` (tổng = 100), `parseStrategyThresholds`, `validateStrategyConfig`.
- Đăng ký package mới (`decision`/`regime`/`mtf`): `package.json` + `tsconfig.json` theo mẫu `licensing` (GD7); `pnpm-workspace.yaml`, root `tsconfig.json`, `vitest.config.ts` đã dùng glob `packages/*` nên không cần sửa. `pnpm-lock.yaml` cập nhật bằng `pnpm install` (3 importer mới).

## 7. Contract chưa làm (V11-4 trở đi — không có trong V11-0)

Scoring (`scores.ts`), Decision Gate (`gate.ts`), giải thích (`explanation.ts`), phân loại regime (`regime.ts`), đồng bộ MTF (`alignment.ts`/`sync.ts`), Trade Plan, Scanner/Paper/Journal logic, backtest nâng cao, ngưỡng stale, sửa A2 (ADR D-9, V11-4). Không UI ở V11-0. Không đổi tên/gỡ `ai-trend`/`ai-score`.

## 8. Rủi ro / giới hạn đã biết

- B17 (first release, auto-update) vẫn lỗi — Founder quyết 10:49 lưu lại làm sau, không nằm trong V11-0. Lưu ý: Founder đã tự tạo keypair minisign ngày 01/12 (~11:00, public key đã gửi qua base64 — public theo thiết kế); private key vào Secret `TAURI_SIGNING_PRIVATE_KEY` chưa xác nhận xong — Founder tự làm trên GitHub UI khi nối lại B17, không qua chat, không động vào V11-0.
- L2 (B28) chưa xác minh: XAUUSD/XAGUSD có stream được trên Twelve Data Basic trial WS không — cổng của V11-1, không chặn V11-0.
- D-2 (preset risk 0,5% vs 1%), D-3 (fill model TC-21), D-4 (bảng phân bổ gói) chưa chốt — cần Founder chốt trước V11-4/V11-5 (V11-0 không chứa các quyết định này).
- Migration v1 là DDL thuần: chưa có dữ liệu thật trong 7 bảng (chưa có engine ghi vào); test migration chạy trên sql.js trong Node — hành vi trên file DB thật của desktop (qua `db_read`/`db_write`) sẽ được kiểm lại khi V11-1/V11-4 nối store.
