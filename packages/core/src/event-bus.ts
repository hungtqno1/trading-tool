import type {
  DivergencePayload,
  FailoverPayload,
  SourceUnavailablePayload,
} from "./multi-source.js";
import type {
  AlertBusPayload,
  Candle,
  DiagnosticEventPayload,
  HtfDivergencePayload,
  SourceLight,
  Tick,
} from "./types.js";

/**
 * Event Bus noi bo (doc muc 5): cac lop noi chuyen qua cac event
 * tick, candle:update, candle:close, indicator:update,
 * alert:pre, alert:confirm, alert:cancel, source:*.
 *
 * Nhom event source:* do MultiSourceAggregator phat (GĐ6, ADR-0025):
 * source:divergence / source:divergence-resolved / source:failover /
 * source:unavailable — payload dinh nghia trong multi-source.ts.
 */
export interface GoldPulseEvents {
  tick: Tick;
  "candle:update": Candle;
  "candle:close": Candle;
  "candle:patched": { symbol: string; timeframe: string; candles: Candle[] };
  "source:status": { symbol: string; light: SourceLight; latencyMs: number | null };
  "source:divergence": DivergencePayload;
  "source:divergence-resolved": DivergencePayload;
  "source:failover": FailoverPayload;
  "source:unavailable": SourceUnavailablePayload;
  /**
   * Canh bao credit (V11-1, L3): Hub phat khi so du uoc tinh cua
   * Twelve Data con <= nguong canh bao (1 lan/ngay) hoac khi vuot
   * han 800/ngay (1 lan/ngay). UI trang thai (V11-3) hien so du
   * uoc tinh; khi vuot han thi dung poll bac (xem Hub.creditUsage).
   */
  "credit:warning": { provider: string; used: number; remaining: number; cap: number };
  "credit:exceeded": { provider: string; used: number; cap: number };
  /**
   * Lech gia dong HTF (V11-1b §8): Hub phat khi gia dong HTF tu
   * provider lech hon 0,1 x ATR14 so voi gia dong gop tu M1.
   * Chi la tin hieu chan doan — khong chan tai, khong sua nen.
   */
  "htf:divergence": HtfDivergencePayload;
  /**
   * Su kien chan doan (hotfix WS, ADR-0050): Hub phat khi socket
   * rot (kind "ws-close"); engine ghi ben vao diagnostic_events.
   * ChartCell log "chart-refill"/"chart-cleared" truc tiep qua
   * engine (khong qua bus) — xem engine.logDiagnostic.
   */
  diagnostic: DiagnosticEventPayload;
  "indicator:update": { indicatorId: string; values: Record<string, number | null> };
  "alert:pre": AlertBusPayload;
  "alert:confirm": AlertBusPayload;
  "alert:cancel": AlertBusPayload;
}

export type EventHandler<K extends keyof GoldPulseEvents> = (payload: GoldPulseEvents[K]) => void;

export class EventBus {
  private readonly handlers = new Map<keyof GoldPulseEvents, Set<(p: never) => void>>();

  on<K extends keyof GoldPulseEvents>(event: K, handler: EventHandler<K>): () => void {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler as (p: never) => void);
    return () => this.off(event, handler);
  }

  once<K extends keyof GoldPulseEvents>(event: K, handler: EventHandler<K>): () => void {
    const wrapped: EventHandler<K> = (payload) => {
      this.off(event, wrapped);
      handler(payload);
    };
    return this.on(event, wrapped);
  }

  off<K extends keyof GoldPulseEvents>(event: K, handler: EventHandler<K>): void {
    this.handlers.get(event)?.delete(handler as (p: never) => void);
  }

  emit<K extends keyof GoldPulseEvents>(event: K, payload: GoldPulseEvents[K]): void {
    const set = this.handlers.get(event);
    if (!set) return;
    // Copy de handler co the unsubscribe trong luc emit ma khong loi.
    for (const handler of [...set]) {
      (handler as (p: GoldPulseEvents[K]) => void)(payload);
    }
  }

  listenerCount<K extends keyof GoldPulseEvents>(event: K): number {
    return this.handlers.get(event)?.size ?? 0;
  }
}
