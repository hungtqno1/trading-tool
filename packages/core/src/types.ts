/**
 * Core types — doc muc 6 (IMarketDataProvider, Tick, Candle)
 * va muc 7 (IndicatorDef, IndicatorState). TypeScript strict, khong dung any.
 */

import type { VolumeKind } from "./data-quality.js";

export interface Tick {
  symbol: string;
  ts: number; // epoch ms
  bid?: number;
  ask?: number;
  last: number;
  volume?: number;
}

export interface Candle {
  ts: number; // epoch ms — moc mo nen (UTC)
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  closed: boolean;
  /** Nen placeholder tao khi mat du lieu (TC-10): chua co du lieu that. */
  missing?: boolean;
  /** Nen placeholder da duoc va bang du lieu that tu history (TC-10). */
  gapFilled?: boolean;
  /**
   * Loai volume (A3, v1.1): "tick" | "exchange" | "unknown" | "none" (D-18, V11-1b).
   * Du lieu cu (truoc v1.1) khong co truong nay -> coi nhu
   * "unknown" (xem candleVolumeKind) — KHONG suy doan.
   */
  volumeKind?: VolumeKind;
}

export type ProviderStatus = "connected" | "reconnecting" | "down" | "circuit-open";

/**
 * Hotfix WS (ADR-0050): thong tin dong socket gan nhat ma provider
 * bat duoc tu CloseEvent (code/reason) hoac "error" (onerror khong
 * mang code). code null = khong biet ma dong (vd. onclose gia trong
 * test hoac error event). atMs = luc dong (wall clock); attempt =
 * so lan reconnect da thu tai thoi diem dong.
 */
export interface WsCloseInfo {
  code: number | null;
  reason: string;
  atMs: number;
  attempt: number;
  /**
   * Hotfix watchdog im lang WS: true khi lan dong nay do watchdog
   * ep dong (socket mo nhung qua 30s khong co price luc thi truong
   * mo). Hub dung de phat diagnostic kind "ws-silence" thay vi
   * "ws-close". Khong co = dong thuong.
   */
  silence?: boolean;
}

/**
 * Hotfix WS (ADR-0050): trang thai circuit breaker cua provider.
 * open = breaker dang mo (tam dung reconnect); openedAtMs = luc mo
 * breaker (null khi breaker dong); cooldownMs = thoi gian nghi
 * truoc khi mo 1 socket tham do (60.000 ms).
 */
/**
 * Ket qua subscribe WS gan nhat provider bat duoc (Twelve Data event
 * "subscribe-status"): success = danh sach symbol dang ky thanh cong,
 * fails = symbol bi tu choi, message = thong diep server (da khu
 * key/token + cat ngan truoc khi ghi diagnostic). atMs = luc nhan.
 */
export interface WsSubscribeStatus {
  status: string;
  success: string[];
  fails: string[];
  message: string | null;
  atMs: number;
}

export interface CircuitState {
  open: boolean;
  openedAtMs: number | null;
  cooldownMs: number;
}

/** Loai su kien chan doan luu ben (hotfix WS, ADR-0050, migration v4). S3 (ADR-0052): them "mt5-late-response" — response EA ve sau khi request da timeout (LocalTransport bo qua + ghi log, khong doi trang thai intent). Hotfix watchdog im lang WS: them "ws-silence" — socket bi watchdog ep dong (qua 30s khong co price luc thi truong mo). Slice H1/D1 §10 (b): them "htf-load-failed" — tai lich su HTF loi (ghi ly do de dieu tra, khong im lang). S3 buoc 6 (ADR-0052 §5): them "mt5-ea-disconnect" — EA ngat ket noi (ghi code/reason de dieu tra). Delta is_demo tren PR C (R3 07/12, ADR-0052 §5.1): them "mt5-trade-mode-changed" — tradeMode cua cung account doi giua cac lan poll (thu hoi mo khoa). Slice telegram-tauri-fetch: them "telegram-send-failed" — gui canh bao qua Telegram loi (chi ghi channel + retryable, khong ghi token/chatId/noi dung tin). D-WARM-03: them "htf-load-short" — tai lich su HTF xong ma thieu (< 600 nen), khong loi (ghi tf + so nen + nguong de dieu tra, khong im lang). PR phong thu man hinh den: them "render-error" (ErrorBoundary bat loi render — ghi boundary + message + componentStack rut gon, khong key/token), "indicator-create-failed" (createIndicatorEngine nem loi theo params — ghi defId + params + message, bo qua chi bao do), "indicator-added" (them chi bao — ghi defId/symbol/khung/nguon/so nen/volumeKind de chan doan treo khi them chi bao). */
export type DiagnosticEventKind =
  | "ws-close"
  | "ws-silence"
  | "ws-subscribe-status"
  | "chart-refill"
  | "chart-cleared"
  | "mt5-late-response"
  | "htf-load-failed"
  | "htf-load-short"
  | "mt5-ea-disconnect"
  | "mt5-trade-mode-changed"
  | "telegram-send-failed"
  | "render-error"
  | "indicator-create-failed"
  | "indicator-added";

/** 1 dong trong bang diagnostic_events (detail la JSON). */
export interface DiagnosticEvent {
  id?: number;
  ts: number;
  kind: DiagnosticEventKind;
  detail: string;
}

/** Payload event bus "diagnostic" (hotfix WS, ADR-0050). */
export interface DiagnosticEventPayload {
  kind: DiagnosticEventKind;
  symbol: string;
  detail: Record<string, unknown>;
}

/** Den trang thai nguon du lieu (TC-10): green = tot, yellow = cham/moi noi lai, red = mat ket noi. */
export type SourceLight = "green" | "yellow" | "red";

/** Observable toi thieu (khong phu thuoc rxjs) cho status$ cua provider. */
export interface ObservableLike<T> {
  subscribe(observer: (value: T) => void): () => void;
}

export interface IMarketDataProvider {
  id: string; // 'binance' | 'twelvedata' | 'alltick' | 'oanda' | 'mt5' | 'replay'
  /**
   * Loai volume ma provider nay cung cap (A3, V11-1): "exchange" cho
   * khoi luong that tu san (Binance), "tick" cho so luot tick
   * (AllTick/OANDA), "unknown" khi khong ro (Twelve Data — volume
   * XAU/USD khong phai khoi luong giao dich that). Tuy chon: provider
   * khong khai thi Hub mac dinh "unknown" (KHONG suy doan). Hub dung
   * de gan nhan volumeKind cho nen live + nen lich su.
   */
  volumeKind?: VolumeKind;
  symbols(): Promise<string[]>;
  connect(): Promise<void>;
  subscribe(symbols: string[], onTick: (t: Tick) => void): () => void;
  /**
   * Hotfix watchdog im lang WS (§10): ep dong socket (app chu dong
   * dong thuong, ma 1000). TUY CHON: chi provider nao can moi cai
   * dat (hien chi Twelve Data). Hub goi khi phat hien im lang > 30s
   * luc thi truong mo + status connected; provider luu `reason`
   * cho xu ly de handleSocketDown dung lam reason + danh dau
   * silence trong lastClose. Provider khong cai dat thi Hub bo qua
   * (khong ep dong duoc).
   */
  forceClose?(reason: string): void;
  history(symbol: string, tf: HistoryTimeframe, from: number, to: number): Promise<Candle[]>;
  /** Gio server — dung de dong bo dong ho dem nguoc (NFR-07, lech <= 1s). */
  serverTime(): Promise<number>;
  /**
   * V11-3 (D-33): gia spot moi nhat cua 1 ma qua REST (Twelve Data
   * /quote — 1 credit/call). TUY CHON: chi provider nao can poll
   * moi cai dat (o V11-3 chi Twelve Data, cho poller bac XAGUSD).
   * Tra Tick co last = gia dong, bid/ask neu co, ts = gio server
   * luc quote (epoch ms). Throw khi khong co key / loi mang /
   * response khong hop le (khong tra gia doan).
   */
  latestQuote?(symbol: string): Promise<Tick>;
  /**
   * Hotfix WS (ADR-0050): thong tin dong socket gan nhat (chi
   * provider nao theo doi moi cai dat; undefined/null = chua co
   * hoac khong theo doi). Hub doc de dua vao source state + log
   * chan doan — khong them event bus moi.
   */
  lastClose?: WsCloseInfo | null;
  /** Ket qua subscribe WS gan nhat (chi provider nao theo doi moi cai dat). */
  lastSubscribeStatus?: WsSubscribeStatus | null;
  /** Hotfix WS (ADR-0050): trang thai circuit breaker (neu provider co). */
  circuitState?: () => CircuitState;
  status$: ObservableLike<ProviderStatus>;
}

/**
 * Khung history provider phuc vu truc tiep (v1.2 §3, V11-1b §2.1).
 * M1 giu nguyen; H1/H4/D1 moi. Implementation nao chua ho tro khung
 * moi phai throw loi ro rang — khong im lang tra M1 gop roi gan
 * nhan H1 (do la bia du lieu).
 */
export type HistoryTimeframe = "1m" | "1h" | "4h" | "1day";

/**
 * Payload event "htf:divergence" (V11-1b §8): gia dong HTF tu
 * provider lech hon 0,1 x ATR14 so voi gia dong gop tu M1.
 * Chi la tin hieu chan doan — khong throw, khong chan tai,
 * khong sua nen.
 */
export interface HtfDivergencePayload {
  symbol: string;
  /** Khung HTF dang xet. */
  tf: "H1" | "H4" | "D1";
  /** Moc mo bucket HTF (epoch ms, UTC). */
  ts: number;
  /** Gia dong cua nen HTF tu provider. */
  providerClose: number;
  /** Gia dong cua nen gop tu M1 (chi khi M1 du trong bucket). */
  aggregatedClose: number;
  /** ATR14 tren chuoi HTF tai bucket do. */
  atr14: number;
}

/** Khung thoi gian ho tro: M1..D1 + khung tuy bien N phut (FR-05). */
export type Timeframe =
  "M1" | "M3" | "M5" | "M9" | "M15" | "M20" | "M30" | "M45" | "H1" | "H4" | "D1";

/** Do dai 1 nen theo khung, tinh bang ms. Khung tuy bien: `M${n}`. */
export function timeframeToMs(tf: string): number {
  const m = /^M(\d+)$/.exec(tf);
  if (m) return Number(m[1]) * 60_000;
  const h = /^H(\d+)$/.exec(tf);
  if (h) return Number(h[1]) * 3_600_000;
  if (tf === "D1") return 86_400_000;
  throw new Error(`Khung thoi gian khong ho tro: ${tf}`);
}

// ---- Chi bao (muc 7) ----
export type IndicatorPlacement = "overlay" | "pane";
export type IndicatorOutputType = "line" | "histogram" | "band" | "marker" | "box";

export interface IndicatorDef<P> {
  id: string; // 'rsi', 'ema', 'supertrend', ...
  name: string; // ten hien thi tieng Viet
  placement: IndicatorPlacement;
  defaults: P; // tham so mac dinh
  outputs: { key: string; type: IndicatorOutputType }[];
  /** So nen can truoc khi gia tri hop le. */
  warmup(p: P): number;
  /** Trang thai tinh tang dan (incremental). */
  create(p: P): IndicatorState;
}

export interface IndicatorState {
  /** Nen dang chay: tinh tam, KHONG ghi de trang thai. */
  update(c: Candle): Record<string, number | null>;
  /** Nen da dong: chot trang thai. */
  commit(c: Candle): Record<string, number | null>;
}

// ---- Canh bao: payload tren EventBus (muc 5, 8) ----
export type AlertStage = "PRE" | "CONFIRM" | "CANCEL";

export interface AlertBusPayload {
  ruleId: string;
  symbol: string;
  side: "BUY" | "SELL";
  stage: AlertStage;
  price: number;
  barTs: number;
  note?: string;
}
