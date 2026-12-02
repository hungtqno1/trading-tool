# Biên bản bàn giao — V11-2: Indicators Volume/OBV/MFI + helper + CMF chỉ hiển thị

- **Ngày:** 2026-12-02
- **Nhánh:** `v11-2-indicators` (từ main `dcc0ddd`, rebase lên main `d4236ca`
  sau khi PR #13 merge — xem §6)
- **Lệnh:** R6 (Ke-hoach-trien-khai-v1.2-R6.md §3). **ADR-0040.**
- **Phạm vi theo lệnh:** OBV + MFI (P1), CMF chỉ hiển thị "Không khả dụng",
  helper RVOL + phân vị (ATR14/Bollinger bandwidth) + MA9(RSI). **ROC
  không làm** (D-24).

## 1. Lát volume cho bản v0.2.0 (04/12) — XONG TRƯỚC

- **Volume** (pane): cột volume (`value`, histogram) + SMA (`sma`, line),
  mặc định period 20. Render bằng cơ chế histogram + pane đã có sẵn
  (MACD/RSI) — không sửa logic vẽ trong ChartCell, chỉ thêm nhãn.
- **OBV** (pane): cộng dồn theo chiều giá đóng; nến đầu = 0.
- **MFI14** (pane): typical price, dòng tiền dương/âm, MFI 0–100.
- **Nhãn volume** theo `volumeKind` của nến mới nhất, hiện ở tiêu đề pane
  Volume: "Tick volume" (vàng, AllTick), "Khối lượng khớp lệnh"
  (crypto, Binance), "Không rõ loại volume" (chưa xác minh).
- Quy tắc nghiêm ngặt (ADR-0040 §2a): volume không dùng được → trả
  null, không bịa số. Vàng chỉ có tick volume — không ghi là khối lượng
  khớp lệnh thật.

## 2. Phần còn lại của V11-2 — XONG

- **Helper** (`packages/indicators/src/helpers.ts`, không đăng ký
  registry): `rvol` (mặc định SMA20), `percentileRank` (mặc định
  lookback 100), `ma9Rsi`, `bollingerBandwidth`, `movingAverage`.
- **CMF chỉ hiển thị:** def luôn trả null; registry đánh dấu
  `unavailableReason`; thư viện chỉ báo tắt nút "Thêm" + hiện lý do;
  `addIndicator` trong store từ chối thêm.
- Nhóm registry mới **"Khối lượng"** + trường `unavailableReason`
  trong `IndicatorMeta`. Registry 17 → 21 id; defs đồng bộ 1–1.

## 3. File đổi (23 file, +990/−12 so với base sau rebase)

- Mới: `packages/indicators/src/{volume,obv,mfi,cmf,helpers}.ts` +
  5 file test tương ứng, `docs/adr/0040-v11-2-volume-indicators.md`,
  file bàn giao này.
- Sửa: `packages/indicators/src/{registry,defs,index}.ts`,
  `packages/indicators/src/{registry,reference,series}.test.ts`,
  `packages/core/src/{data-quality,data-quality.test}.ts`,
  `apps/desktop/src/components/{ChartCell,IndicatorLibrary}.tsx`,
  `apps/desktop/src/store.ts`.

## 4. Kiểm chứng (chạy thật)

- Vitest toàn bộ: **139 file, 1134/1134 pass sau rebase lên main
  d4236ca** (baseline mới: 1107/1107 — 1106 + 1 test pin V12-04;
  V11-2 thêm **27 test mới**: 23 định nghĩa `it(` trong diff + 4
  case `it.each` của tc03.test.ts — file này không đổi trong diff,
  `it.each(INDICATOR_DEFS…)` sinh 1 case/định danh nên registry
  17 → 21 id làm tc03 tăng 18 → 22 case; xem ADR-0040 §3 mục
  đối chiếu M-01). Trước rebase: 1133/1133 trên b8fc106.
  Coverage sau rebase: Lines **97,89%** | Branches **89,64%** |
  Functions **97,72%** (baseline 97,83/89,37/97,65 — tăng, không tụt).
- Typecheck root + desktop, ESLint, Prettier (file đổi), Vite build: đạt.
  (Vite build 14,78s.)
- 1 lần chạy toàn bộ có 4 fail (ai-reference, ai-backtest, tc03, series
  perf) — chạy lại toàn bộ xanh 1133/1133; 3 file nghi ngờ pass 34/34
  khi chạy riêng; đây là flaky khi chạy song song dưới tải (đã biết từ
  hotfix #3, R6 quyết điều tra riêng sau 04/12), không phải do V11-2.
- **Đối chiếu độc lập 5000 nến** (fixture `xauusd_m1_5000.csv`, cài đặt
  Python viết riêng, so với output 3 def TS): volume.value maxDiff 0,
  volume.sma 1,4e-14, obv 0, mfi 2,8e-14 (sai số làm tròn), **0
  nullMismatch** — PASS. Script Python + test tạm đã xóa sau đối chiếu.
- Test hiệu năng `advance 1 nen moi nhanh` từng fail 1 lần 72 ms khi
  chạy song song, pass 3/3 khi chạy riêng — flaky có sẵn (chỉ dùng 10
  def cũ), không liên quan V11-2; không sửa ngưỡng trong PR này.

## 5. Giới hạn thật (không giấu)

- File tham chiếu TC-02 (`expected_5000.json`) chưa có 4 chỉ báo mới
  (chỉ đối chiếu độc lập một lần ở §4, không ghi vào file tham chiếu
  chung — mở rộng file tham chiếu để R3/R7 quyết sau).
- Render volume trên React thật chưa kiểm bằng mắt (cần Founder kiểm
  tay trên bản v0.2.0: cột volume + nhãn "Tick volume").
- Dữ liệu demo/replay có volumeKind "unknown" → Volume/OBV/MFI trả
  null (đúng thiết kế).
- OBV bắt đầu từ 0 (quy ước chuẩn), không phải volume nến đầu.
- CMF không tính trong v1.2; chỉ tính lại khi có nguồn exchange volume
  cho vàng (GD9/MarketAPI).

## 6. Rebase + bước tiếp theo (cho R4 cha)

- **Rebase ĐÃ XONG 2026-12-02 ~09:3x:** nhánh `v11-2-indicators` rebase
  sạch (0 conflict) lên main `d4236ca` — commit local cuối **`4308d8d`**
  (cây `42f257b7…`, cha là commit local `0354ae3` có cây `0c1ba89` =
  đúng cây của main `d4236ca`; diff so với base rebase vẫn đúng 23
  file +990/−12). Kiểm chứng lại toàn bộ sau rebase: **139 file,
  1134/1134 pass**, coverage 97,89/89,64/97,72.
- **Rebase lần 2 ĐÃ XONG 2026-12-02 ~09:4x (sau khi PR #14 merge):**
  rebase sạch (0 conflict) lên main `4f2e8dd` — commit local cuối là
  head hiện tại của nhánh `v11-2-indicators` (cha là commit local
  `3fdac7c` có cây `b1ec440` = đúng cây của main `4f2e8dd`; diff so
  với base mới vẫn đúng 23 file +1012/−12 sau khi ghi thêm giải
  thích M-01). Cùng lần này ghi thêm giải thích đối chiếu số
  test M-01 vào ADR-0040 §3 + bàn giao §4 (1134 giữ nguyên, không
  sửa số — xem §4). Kiểm chứng lại toàn bộ sau rebase lần 2 trước
  khi push (R4 cha).
- Sau đó: **mở PR draft → CI xanh → R7 QC → R6 quyết merge** (R4 cha
  quyết; R4 con KHÔNG push, KHÔNG mở PR).
- Không code V11-1b/V11-3/V11-4a cho tới khi R6 giao lệnh tiếp.
