# GoldPulse Desktop

Ứng dụng desktop Windows phân tích và cảnh báo vàng XAUUSD / crypto realtime
(Tauri 2 + React/TypeScript).

> **v1.0 chỉ phân tích và cảnh báo — KHÔNG đặt lệnh giao dịch thật.**
> Giao dịch vàng/coin dùng đòn bẩy có rủi ro mất vốn cao. App không phải
> khuyến nghị đầu tư.

## Trạng thái — Giai đoạn 0 (v0.1.0-phase0)

Scaffold monorepo hoàn chỉnh, **chưa có nghiệp vụ đầy đủ**:

- ✅ Monorepo pnpm: `apps/desktop`, `packages/{core,providers,indicators,alerts,backtest}`, `fixtures`, `docs/adr`
- ✅ `packages/core`: Tick/Candle/`IMarketDataProvider`, EventBus, CandleAggregator (gộp M1 → N phút, mốc UTC), ServerClock
- ✅ `packages/providers`: skeleton Binance / Twelve Data / AllTick / OANDA / MT5-bridge (chưa gọi mạng thật) + `ReplayProvider` đọc CSV fixture
- ✅ `packages/indicators`: registry đủ 15 chỉ báo chuẩn (metadata + warmup) — công thức toán đầy đủ là Giai đoạn 2
- ✅ `packages/alerts`: types + máy trạng thái IDLE → ARMED → PRE_ALERT → CONFIRMED/CANCELLED → COOLDOWN — engine đầy đủ là Giai đoạn 4
- ✅ `packages/backtest`: stub interface — Giai đoạn 5
- ✅ `apps/desktop`: layout đúng mục 9 (top bar, toolbar trái, vùng biểu đồ trống, tối đa 3 pane trống, panel phải thu gọn được, thanh trạng thái, màn hình lần đầu hiện tuyên bố rủi ro), giao diện tối, nến tăng `#26A69A` / giảm `#EF5350`
- ✅ CI Windows (`.github/workflows/windows.yml`): test + build Tauri + upload `.msi`
- 🔶 Repo GitHub chính: https://github.com/hungtqno1/trading-tool.git (remote `origin` đã gắn vào repo local ngày 2026-11-29) — **chưa đẩy code lên**: đọc ẩn danh bị GitHub hỏi tài khoản (nhiều khả năng repo riêng tư), nội dung hiện có trong repo chưa xác minh (không biết trống hay đã có code); bước đẩy code cần quyền truy cập GitHub của người dùng
- ❌ Chưa có file `.msi` thật: Muse chạy trên máy ảo đám mây Linux, không xuất được `.msi` ký số — xem `docs/adr/0001-web-artifact-truoc-tauri-msi.md`
- ❌ Chưa có code signing (cần chứng thư + secrets, chưa có — bước placeholder trong CI)

## Yêu cầu

- Node.js 22+, pnpm 10 (`npm install -g pnpm`), Rust stable (chỉ cần để build Tauri)

## Cài đặt & chạy

```bash
pnpm install
pnpm test            # unit test (Vitest)
pnpm test:coverage   # test + coverage
pnpm typecheck       # TypeScript strict, không dùng any
pnpm lint            # ESLint
pnpm dev             # chạy bản web của apps/desktop (http://localhost:1420)
pnpm build:desktop   # build Vite
```

Build `.msi` (cần máy Windows hoặc GitHub Actions):

```bash
pnpm --filter @goldpulse/desktop tauri build
# file .msi nằm ở apps/desktop/src-tauri/target/release/bundle/msi/
```

## Cấu trúc

```
goldpulse/
├─ apps/desktop/        # Tauri app: src-tauri (Rust) + src (React UI)
├─ packages/core/       # Tick, Candle, EventBus, CandleAggregator, Clock
├─ packages/providers/  # binance, twelvedata, alltick, oanda, mt5-bridge, replay
├─ packages/indicators/ # registry 15 chỉ báo chuẩn
├─ packages/alerts/     # AlertRule/AlertEvent + state machine
├─ packages/backtest/   # BacktestRunner (stub)
├─ fixtures/            # CSV nến mẫu XAUUSD, BTCUSDT (dữ liệu mẫu tổng hợp)
└─ docs/adr/            # Architecture Decision Records
```

## Quy tắc (tài liệu mục 10)

- TypeScript strict, không dùng `any`; ESLint + Prettier chạy trong CI.
- `packages/*` không import React hay API Tauri — chạy được trong Node để test.
- Không hard-code API key, không ghi key vào log. Key lưu bằng Windows Credential Manager (NFR-08).
- Mọi quyết định kiến trúc ghi một file ADR ngắn trong `docs/adr/`.
