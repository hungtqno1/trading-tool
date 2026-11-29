# Đặc tả UI Giai đoạn 3 — GoldPulse Desktop (FR-04–10, mục 9)

Tài liệu thiết kế: `Ta_i_lie__u_kie__n_tru_c___thie__t_ke_____App_Trading_Desktop_Windows__Va_ng_Crypto_realtim.pdf`
(mục 9 bố cục, mục 11 GD3, mục 12 TC-12/TC-14). Đây là hợp đồng chung cho 4 nhóm
làm song song — mọi file, interface và tên dưới đây là bắt buộc, không tự đổi
tên. Ai cần đổi hợp đồng thì báo điều phối viên trước, không tự sửa file của
nhóm khác.

Quy tắc chung: TypeScript strict, không `any`; ESLint + Prettier sạch; logic
trong `packages/*` có unit test chạy được trong Node (không import React hay
API Tauri trong `packages/*`); không đặt lệnh thật; không hard-code key, không
ghi key vào log; không commit, không push (điều phối viên tổng hợp sau).
pnpm không có trên PATH — dùng `./node_modules/.bin/<tool>` trực tiếp.

## 1. Store — `apps/desktop/src/store.ts` (nhóm A sở hữu)

```ts
import type { SourceLight, ProviderStatus } from "@goldpulse/core";
import { MAX_INDICATORS_PER_CHART } from "@goldpulse/indicators";

export type CandleType = "candles" | "heikin-ashi" | "line";
export type LayoutMode = 1 | 2 | 4;
export type SourceMode = "demo" | "live";
export type Language = "vi" | "en";
export type RightTab = "watchlist" | "signals" | "alerts";
export type DrawingTool =
  | "cursor" | "hline" | "vline" | "trend" | "rect" | "fib" | "text" | "measure" | "erase";

export interface ActiveIndicator {
  instanceId: string; // `ind-<so tang dan>` — duy nhat trong cell
  defId: string; // id trong INDICATOR_REGISTRY (17 chi bao)
  params: Record<string, number | string>;
  color: string; // mau duong chinh, lay tu bang mau (muc 7)
  lineWidth: 1 | 2 | 3; // mac dinh 2 — sua o tab Hien thi (muc 6)
  visible: boolean;
}

export interface ChartCellState {
  id: string; // "c1".."c4"
  symbol: string;
  timeframe: string; // "M1"|"M3"|"M5"|"M9"|"M15"|"M20"|"M30"|"M45"|"H1"|"H4"|"D1"|"M<n>"
  candleType: CandleType;
  indicators: ActiveIndicator[];
}

export interface SourceStateView {
  light: SourceLight;
  latencyMs: number | null;
  providerStatus: ProviderStatus;
  marketClosed: boolean;
  note: string; // vd. "Chua co key Twelve Data — dang hien thi du lieu demo"
}

interface AppState {
  language: Language;
  sourceMode: SourceMode;
  layout: LayoutMode;
  cells: ChartCellState[];
  activeCellId: string;
  drawingTool: DrawingTool;
  libraryOpen: boolean;
  settingsInstanceId: string | null; // instanceId dang sua, null = dong
  notice: string | null;
  rightOpen: boolean;
  rightTab: RightTab;
  firstRunAck: boolean;
  watchlist: Record<string, { price: number; ts: number }>;
  sourceStates: Record<string, SourceStateView>;
  serverNowMs: number;
  setLanguage(l: Language): void;
  setSourceMode(m: SourceMode): void;
  setLayout(l: LayoutMode): void;
  setActiveCell(id: string): void;
  setCellSymbol(cellId: string, symbol: string): void;
  setCellTimeframe(cellId: string, tf: string): void;
  setCellCandleType(cellId: string, t: CandleType): void;
  /** Nap template da luu (layout + toan bo cell) — dung khi tai template. */
  applyTemplate(layout: LayoutMode, cells: ChartCellState[]): void;
  /** Tra false + dat notice khi dat gioi han 10 (TC-12). */
  addIndicator(cellId: string, defId: string): boolean;
  removeIndicator(cellId: string, instanceId: string): void;
  updateIndicatorParams(cellId: string, instanceId: string, params: Record<string, number | string>): void;
  updateIndicatorColor(cellId: string, instanceId: string, color: string): void;
  updateIndicatorWidth(cellId: string, instanceId: string, width: 1 | 2 | 3): void;
  toggleIndicatorVisible(cellId: string, instanceId: string): void;
  setDrawingTool(t: DrawingTool): void;
  openLibrary(): void;
  closeLibrary(): void;
  openIndicatorSettings(instanceId: string): void;
  closeIndicatorSettings(): void;
  setNotice(msg: string | null): void;
  setRightOpen(open: boolean): void;
  setRightTab(t: RightTab): void;
  ackFirstRun(): void;
  setWatchTick(symbol: string, price: number, ts: number): void;
  setSourceState(symbol: string, s: SourceStateView): void;
  setServerNow(ms: number): void;
}
export declare const useAppStore: /* zustand store kieu AppState */;
```

- Mặc định: `language "vi"`, `sourceMode "demo"` (web artifact luôn demo;
  Tauri tự đổi sang "live" ở engine — xem mục 2), `layout 1`,
  `cells [c1: XAUUSD/M9/candles]`, `activeCellId "c1"`, `drawingTool "cursor"`.
- Khi đổi layout: 2 ô → thêm `c2: BTCUSDT/M15`; 4 ô → thêm `c3: ETHUSDT/H1`,
  `c4: XAUUSD/D1`. Thu nhỏ layout không xóa cell (giữ lại để mở lại còn).
- `addIndicator`: kiểm tra `cell.indicators.length >= MAX_INDICATORS_PER_CHART`
  (10, import từ `@goldpulse/indicators`) → `setNotice("Đã đủ 10 chỉ báo — xóa bớt trước khi thêm")`,
  trả `false`. Thành công: params = `defaults` của def (lấy từ
  `getIndicator(defId)` trong `@goldpulse/indicators`), color = màu tiếp theo
  trong bảng màu `["#2962FF","#FF6D00","#00B8D9","#FFAB00","#7C4DFF","#00C853","#FF5252","#00BFA5","#FFD740","#2979FF"]`
  theo thứ tự thêm, `visible true`, `instanceId` tăng dần.
- `firstRunAck` giữ nguyên cơ chế localStorage cũ (`goldpulse.firstrun.ack`).

## 2. Engine — `apps/desktop/src/engine/` (nhóm A sở hữu)

- `engine.ts` — `createEngine(): EngineHandle` (singleton, gọi 1 lần ở
  `main.tsx` — main.tsx thuộc nhóm A) + `getEngine(): EngineHandle`
  (trả singleton, throw nếu chưa `createEngine()` — nhóm D dùng để gọi
  `setSourceMode`/`replayDemo`). `EngineHandle`:
  ```ts
  interface EngineHandle {
    hub: MarketDataHub;
    bus: EventBus;
    clock: ServerClock;
    startSymbol(symbol: string): Promise<void>;
    stopSymbol(symbol: string): void;
    candles(symbol: string, timeframeMinutes: number): Candle[];
    /** Gio hien tai de tinh dem nguoc: live = clock.now(), demo = gio mo phong cua replay. */
    nowMs(): number;
    /** Demo da phat het fixture chua (chi demo). */
    demoFinished(): boolean;
    replayDemo(): void; // phat lai demo tu dau
    setSourceMode(mode: SourceMode): Promise<void>;
    onCandlesChanged(cb: () => void): () => void; // goi khi candle:update/close/patched
    dispose(): void;
  }
  ```
- Hành vi: `sourceMode "demo"` → `MemoryReplayProvider` (mục 5) với nến demo
  (mục 2a), Hub `preloadHistory: false`, tốc độ 50 ms/nến. `sourceMode "live"`
  → crypto (BTCUSDT, ETHUSDT) dùng Binance; vàng/bạc (XAUUSD, XAGUSD) dùng
  Twelve Data **chỉ khi có key — GĐ3 chưa có cơ chế nhập/lưu key** (key thuộc
  Windows Credential Manager, NFR-08, màn Cài đặt là GĐ5) nên vàng live luôn
  báo trạng thái thiếu key: `sourceStates[symbol].note =
"Chưa có key Twelve Data — vàng chưa lấy được dữ liệu live"` và đèn đỏ,
  KHÔNG tự chuyển sang dữ liệu khác mà không ghi rõ. Lỗi kết nối live cũng
  báo qua `note` + đèn đỏ/vàng theo `Hub.getSourceState`.
- Engine tự: subscribe bus `tick` → `store.setWatchTick`; subscribe bus
  `source:status` → `store.setSourceState` (kèm `note` theo chế độ);
  interval 1s → `store.setServerNow(clock.now())` + refresh source state
  (latency/marketClosed) cho các symbol đang chạy.
- Phát hiện Tauri để chọn mode mặc định: `live` khi
  `"__TAURI_INTERNALS__" in window`, còn lại `demo`. Web artifact luôn demo.
- `demo-data.ts` — `parseCsvCandles(text: string): Candle[]` (cột
  ts,open,high,low,close,volume; bỏ header; lỗi dòng nào thì throw kèm số
  dòng) + `loadDemoCandles(): Candle[]` dùng
  `import demoCsv from "../demo/xauusd_m1_1day.csv?raw"`. File CSV copy từ
  `fixtures/xauusd_m1_1day.csv` vào `apps/desktop/src/demo/` (nhóm A làm).
  Dữ liệu này là random walk mẫu, KHÔNG phải giá thật — UI phải ghi rõ
  "Dữ liệu mẫu (demo)" (nhóm D).
- `vite-env.d.ts` — `/// <reference types="vite/client" />` (cho `?raw`).

## 3. i18n — `apps/desktop/src/i18n.ts` (nhóm A sở hữu)

- `export const STRINGS: Record<Language, Record<string, string>>` — key cho
  mọi nhãn nhóm D render (xem mục 8): tiêu đề app, tab mã, khung thời gian,
  kiểu nến, layout, nút Chỉ báo/Cảnh báo/Template, tên công cụ vẽ, tab panel
  phải, nhãn thanh trạng thái, modal thư viện/cài đặt, thông báo, disclaimer.
- `export function useT(): (key: string) => string` — đọc `language` từ store,
  thiếu key thì trả key. Mặc định `vi`. Nút chuyển VI/EN ở TopBar (nhóm D).

## 4. Chuỗi chỉ báo — `packages/indicators/src/series.ts` (nhóm A sở hữu)

```ts
export interface IndicatorSeriesPoint {
  time: number;
  values: Record<string, number | null>;
}
export function computeIndicatorSeries(
  def: IndicatorDef<Record<string, number | string>>,
  params: Record<string, number | string>,
  candles: readonly Candle[],
): IndicatorSeriesPoint[];
```

- Chạy `def.create(params)`, `commit()` qua từng nến đã đóng, `update()` cho
  nến cuối chưa đóng (nếu có). Trả 1 điểm / nến (kể cả giá trị null — chart
  tự bỏ qua null). Unit test: khớp trực tiếp với def (sma 30 nến), nến cuối
  chưa đóng dùng update (khác với chỉ commit), nến missing không làm lệch,
  cả 17 def chạy được trên fixture 1 ngày không throw.

## 5. Heikin Ashi + Memory replay (nhóm A sở hữu)

- `packages/core/src/heikin-ashi.ts` — `toHeikinAshi(candles: readonly Candle[]): Candle[]`:
  HA close = (o+h+l+c)/4; HA open = (HA open trước + HA close trước)/2 (nến
  đầu: (o+c)/2); HA high = max(h, haOpen, haClose); HA low = min(l, haOpen,
  haClose). Giữ nguyên `ts, v, closed, missing, gapFilled`. Unit test: giá
  trị tính tay trên 3–5 nến + tính chất HA close.
- `packages/providers/src/memory-replay.ts` — `MemoryReplayProvider implements
IMarketDataProvider` (KHÔNG import `node:fs` — chạy được trong browser):
  constructor `(candles: Candle[], symbol: string, speedMsPerBar = 0, opts?: { ohlcTicks?: boolean })`;
  `connect()` → status connected; `history()` lọc theo [from, to];
  `serverTime()` → ts nến cuối; `subscribe()` phát tick theo scheduler 1
  timer như `ReplayProvider` (speed 0 = phát ngay liên tiếp); `pause()`,
  `resume()`, `simulateDisconnect()`, `simulateReconnect()`,
  `getSimulatedTime()`, `getEmittedCount()`, `setSpeed()`. Export ở
  `packages/providers/src/index.ts`. Unit test: history lọc đúng, subscribe
  phát đủ tick (speed 0), pause/resume không phát trùng, disconnect/reconnect
  đổi status.

## 6. Biểu đồ — `apps/desktop/src/components/` (nhóm B sở hữu)

- `ChartCell.tsx` — props `{ cell: ChartCellState }`. Một instance
  Lightweight Charts v5 cho biểu đồ chính + tối đa 3 instance riêng cho pane
  (v5 không có pane trong 1 chart; đồng bộ timeScale giữa các instance).
  Render: nhãn giá hiện tại + đếm ngược (mục 6a), overlay titles, pane titles
  (mỗi title có 4 nút: Ẩn/Hiện — Cài đặt — Chuông (disabled, title "GĐ4") —
  Xóa), `<DrawingsOverlay cellId={cell.id} boxes={obBoxes} />`
  (nhóm C, props xem mục 7 — overlay tự lấy tọa độ từ chart-registry),
  pane resize bằng kéo (đổi chiều cao pane).
- `chart-registry.ts` — `registerChart(cellId, api) / getChart(cellId) /
unregisterChart(cellId)`; `ChartApi = { chart, mainSeries, timeToX(time): number | null,
priceToY(price): number | null, xToTime(x): number | null, yToPrice(y): number | null }`
  (dùng cho crosshair sync + overlay vẽ). Nhóm C chỉ đọc registry, không sửa.
- `ChartArea.tsx` — lưới cell theo layout (1 ô / 2 ô ngang / 2×2); click cell
  → `setActiveCell`; đồng bộ crosshair giữa các cell (`subscribeCrosshairMove`
  → `setCrosshairPosition` lên các chart khác + pane); chuyển khung/mã →
  nạp lại nến từ engine + tính lại chỉ báo.
- `IndicatorLibrary.tsx` — modal: ô tìm, lọc theo nhóm (Xu hướng / Biến
  động / Động lượng / Sức mạnh xu hướng / Cấu trúc / AI), nút Thêm từng dòng,
  bộ đếm "Đang có x/10", mô tả + công thức khi rê chuột (`signalNote` +
  defaults). Thêm quá 10 → notice (store đã chặn, modal hiện notice).
- `IndicatorSettings.tsx` — modal cho `settingsInstanceId`: 3 tab Tham số
  (input số/chữ theo `defaults` của def, validate số) / Hiển thị (màu,
  độ dày — độ dày lưu ở `params`? KHÔNG: độ dày + màu lưu riêng — thêm
  `lineWidth: number` vào `ActiveIndicator` ở mục 1: `lineWidth: 1 | 2 | 3`,
  mặc định 2; nhóm A bổ sung field này vào store + `updateIndicatorColor`
  đổi tên giữ nguyên chữ ký, thêm `updateIndicatorWidth`) / Ngưỡng (chỉ
  hiển thị các ngưỡng trong params như overbought/oversold — không thêm
  logic mới).
- `chart.css` — CSS cho chart, pane, title, modal (import từ ChartCell).
- Mapping chỉ báo → series (v5): line → `LineSeries` (mỗi output key 1 màu
  trong bảng màu, riêng biệt); band → 3 `LineSeries`; histogram →
  `HistogramSeries`; marker: psar value → markers tròn trên main series
  (`shape "circle"`, `position "inBar"`); supertrend `dir` → marker mũi tên
  ▲/▼; liquidity swingHigh/Low → `LineSeries` chỉ với điểm non-null
  (dùng `WhitespaceData` cho null); pivot → 7 `LineSeries` nét đứt, màu mờ;
  ai-trend → 3 line (up/sideways/down) + confidence, thang 0–1; ai-score →
  score (0–100) + confidence. Order-block → boxes qua prop `boxes` của
  DrawingsOverlay (nhóm C render): B tính từ series (`buyTop/buyBottom/
sellTop/sellBottom` theo thời gian: mỗi box = {top, bottom, fromTime,
  toTime, side} — toTime = thời điểm box mất hiệu lực hoặc nến cuối).
- Kiểu nến: `candles` → `CandlestickSeries` (tăng #26A69A, giảm #EF5350);
  `heikin-ashi` → `CandlestickSeries` với nến từ `toHeikinAshi`;
  `line` → `LineSeries` của close. Đổi kiểu nến không tính lại chỉ báo
  (chỉ báo luôn tính trên nến gốc).
- Đếm ngược (6a): `clock.secondsUntilClose(lastCandle.ts, timeframe)` với
  `now` = `engine.nowMs()`; định dạng MM:SS (khung ≥ H1: HH:MM:SS); tick
  500 ms. Demo đã phát hết → hiện "Đã đóng lúc HH:MM" (giờ nến cuối, UTC).
  Không bịa đếm ngược khi không có nến.
- NFR-01: đo độ trễ tick → cập nhật chart trong test (nhóm A, mục 2b):
  `packages/core` không đo được render; đo đường dữ liệu (tick → bus →
  handler cập nhật series) bằng performance.now() trong test Node của engine
  — p95 ≤ 500 ms. NFR-03 (≥ 50 FPS) chỉ kiểm chứng được trên máy thật của
  người dùng — ghi vào biên bản, không tự nhận đạt.

## 7. Vẽ — logic thuần ở `packages/core`, overlay ở desktop (nhóm C sở hữu)

- `packages/core/src/drawings.ts` (logic thuần, có unit test — vì vitest chỉ
  chạy test trong `packages/*`): `Drawing`, `DrawingPoint`, `DrawingType`,
  `FIB_LEVELS`, `fibPrices(p0, p1)`, `measureInfo(p0, p1, timeframeMs)`,
  `loadDrawings(storage)`, `saveDrawings(storage, list)`,
  `drawingsFor(list, symbol, timeframe)` (storage được inject qua tham số
  kiểu `{ getItem(k): string | null; setItem(k, v): void }` để test được
  trong Node; key `goldpulse.drawings.v1`). Export ở
  `packages/core/src/index.ts` (nhóm C sửa 1 dòng này).
- `apps/desktop/src/drawings/DrawingsOverlay.tsx` — props `{ cellId: string; boxes?: ObBox[] }`
  (`ObBox = { top: number; bottom: number; fromTime: number; toTime: number; side: "buy" | "sell" }`).
  `chart-registry` (nhóm B). Tương tác: hline/vline: 1 click; trend/rect/fib/
  measure: 2 click (click 1 đặt điểm đầu, click 2 chốt); text: click → ô
  nhập inline, Enter chốt; erase: click 1 drawing để xóa; kéo đầu mút để
  dời (trend/fib/rect); click chọn → hiện nút xóa. Vẽ lại khi chart pan/zoom
  (subscribe `timeScale().subscribeVisibleLogicalRangeChange` + price scale).
- `drawings.css` — CSS overlay (import từ DrawingsOverlay).

## 8. Chrome — TopBar/LeftToolbar/RightPanel/StatusBar/App/FirstRunModal (nhóm D sở hữu)

- `TopBar.tsx`: tab mã (XAUUSD, BTCUSDT, ETHUSDT, XAGUSD + nút "+" — thêm mã
  qua cấu hình: mở notice "Thêm mã qua cấu hình — GĐ5", không làm giả);
  khung M1–D1 + ô nhập N phút (số 1–1440, Enter mới áp dụng thành `M<n>`,
  sai thì notice); kiểu nến; layout 1/2/4; nút Chỉ báo (mở library); nút
  Cảnh báo (notice "Tạo cảnh báo là GĐ4"); nút Template + Ctrl+S (lưu
  layout + chỉ báo cell đang active vào localStorage `goldpulse.templates.v1`,
  menu nhỏ để tải/xóa template đã lưu); toggle VI/EN; toggle nguồn
  Demo/Live (chuyển → engine.setSourceMode).
- `LeftToolbar.tsx`: công cụ theo `DrawingTool` (con trỏ, ngang, dọc,
  trendline, chữ nhật, Fibonacci, chữ, thước đo, xóa) + chuông (notice GĐ4)
  - chụp ảnh (dùng `chart.takeScreenshot()` của cell đang active, tải PNG;
    lỗi thì notice) + Replay (nút "Phát lại" — gọi `engine.replayDemo()`,
    chỉ demo). Tool đang chọn có trạng thái active.
- `RightPanel.tsx`: 3 tab — Watchlist (giá từ `store.watchlist` + đèn nguồn
  từng mã), Luồng tín hiệu (bảng giá trị hiện tại của chỉ báo trên cell đang
  active — lấy từ engine/series, cập nhật theo nến; AI hiện kèm disclaimer),
  Cảnh báo (0 + "Tạo cảnh báo là GĐ4"). Thu gọn được (giữ cơ chế cũ).
- `StatusBar.tsx`: nguồn + đèn (từ `store.sourceStates[symbol]` của cell
  đang active), độ trễ ms, giờ server (`store.serverNowMs`, giờ VN),
  số cảnh báo đang chạy: 0, phiên bản app, nhãn "Thị trường đóng cửa" khi
  `marketClosed` (vàng cuối tuần), dòng "Không phải khuyến nghị đầu tư."
- `shortcuts.ts` — `useShortcuts()`: "/" mở library; "1"–"9" đổi khung
  (1=M1, 2=M3, 3=M5, 4=M9, 5=M15, 6=M20, 7=M30, 8=M45, 9=H1); Ctrl+S lưu
  template; Alt+A → notice "Tạo cảnh báo tại giá con trỏ là GĐ4 — chưa khả
  dụng". Bỏ qua khi đang gõ trong input/select/textarea. Gắn ở `App.tsx`.
- `FirstRunModal.tsx`: giữ tuyên bố rủi ro; thêm chọn nguồn Demo/Live;
  thêm mục "Key còn thiếu để lấy dữ liệu live" — liệt kê: Twelve Data
  (vàng live + huấn luyện AI cho vàng), AllTick, OANDA (tài khoản + token +
  accountID), MarketAux / FRED / goldApi.dev / CoinGecko Demo — kèm dòng
  "Cài key ở màn Cài đặt (GĐ5) — không nhập key ở đây"; checkbox "Áp dụng
  preset mẫu (Xu hướng + Động lượng)" mặc định bật → khi bấm đồng ý, thêm
  preset vào cell 1 (qua `addIndicator`, tôn trọng giới hạn 10).
- `App.tsx`: giữ bố cục cũ + gắn `useShortcuts()`; `chrome.css` cho chrome
  (import từ TopBar).

## 9. SQLite — quyết định (ghi ADR-0009, nhóm A)

- Biểu đồ tải ≤ 5.000 nến M1 qua `preloadHistory` của Hub vào bộ nhớ — đủ
  cho GĐ3. Giữ `InMemoryCandleStore`; nối SQLite bền để GĐ6. Nhóm A ghi
  quyết định này vào `docs/adr/0009-gd3-sqlite-de-gd6.md` (kèm ước tính bộ
  nhớ: 5.000 nến × ~100 byte ≈ 0,5 MB — không đáng kể). Chỉ nối SQLite trong
  GĐ3 nếu có bằng chứng biểu đồ thực sự cần — nếu không, không làm.
