/**
 * Module tong hop boi canh thi truong: gop tin + lich tu nhieu nguon cam
 * duoc, loc theo symbol / khoang thoi gian / muc tac dong, va cung cap
 * API subscribe (polling) de GĐ3 noi vao UI/EventBus.
 *
 * Module nay KHONG tu sua EventBus, KHONG hien thi UI, KHONG tam dung
 * canh bao (do la GĐ4) — chi cung cap du lieu + co impact='high'.
 * Han muc goi free: MarketAux 100 req/ngay, FXMacroData (USD) 100 req/ngay
 * — interval mac dinh duoc chon de khong dot het han muc trong ngay.
 */
import { filterEvents, mapEventToSymbols } from "./mapping.js";
import type {
  CalendarQuery,
  EconomicEvent,
  ICalendarSource,
  IMacroContextSource,
  INewsSource,
  MacroContextPoint,
  NewsItem,
  NewsQuery,
  SymbolEventRule,
} from "./types.js";

export interface MarketContextOptions {
  newsSources?: INewsSource[];
  calendarSources?: ICalendarSource[];
  macroSources?: IMacroContextSource[];
  /** Bang quy tac map su kien -> symbol (mac dinh dung quy tac mac dinh). */
  rules?: readonly SymbolEventRule[];
}

export interface SubscribeOptions {
  /** Chu ky poll, ms. Mac dinh tin 60 phut, lich 6 gio (han muc free). */
  intervalMs?: number;
  /** Goi khi mot lan poll loi; mac dinh bo qua va poll tiep ky sau. */
  onError?: (err: unknown) => void;
}

export const DEFAULT_NEWS_POLL_MS = 60 * 60 * 1000;
export const DEFAULT_EVENTS_POLL_MS = 6 * 60 * 60 * 1000;

function dedupeBy<T>(items: readonly T[], key: (t: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const k = key(item);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }
  return out;
}

/**
 * Gop ket qua allSettled: lay cac gia tri fulfilled; neu TAT CA nguon deu
 * loi thi throw loi dau tien (de subscribe bao loi qua onError). Mot nguon
 * loi thi chi bo qua nguon do — dung cho da nguon.
 */
function collectSettled<T>(settled: readonly PromiseSettledResult<T>[]): T[] {
  const values: T[] = [];
  let firstError: unknown;
  let hasError = false;
  for (const r of settled) {
    if (r.status === "fulfilled") values.push(r.value);
    else if (!hasError) {
      firstError = r.reason;
      hasError = true;
    }
  }
  if (values.length === 0 && hasError) throw firstError;
  return values;
}

/** Tong hop tin tuc + lich kinh te + boi canh vi mo tu cac nguon cam duoc. */
export class MarketContext {
  private readonly newsSources: INewsSource[];
  private readonly calendarSources: ICalendarSource[];
  private readonly macroSources: IMacroContextSource[];
  private readonly rules?: readonly SymbolEventRule[];

  constructor(opts: MarketContextOptions = {}) {
    this.newsSources = opts.newsSources ?? [];
    this.calendarSources = opts.calendarSources ?? [];
    this.macroSources = opts.macroSources ?? [];
    this.rules = opts.rules;
  }

  /** Lay tin tu moi nguon, khu trung theo url, moi nhat truoc. */
  async getNews(query: NewsQuery): Promise<NewsItem[]> {
    const settled = await Promise.allSettled(this.newsSources.map((s) => s.fetchNews(query)));
    const all = collectSettled(settled).flat();
    return dedupeBy(all, (n) => n.url || n.id).sort((a, b) => b.publishedAt - a.publishedAt);
  }

  /**
   * Lay su kien tu moi nguon, khu trung theo id, dam bao moi su kien deu
   * co symbols (nguon nao chua map thi map o day), loc theo query.
   */
  async getEvents(query: CalendarQuery): Promise<EconomicEvent[]> {
    const settled = await Promise.allSettled(this.calendarSources.map((s) => s.fetchEvents(query)));
    const all = collectSettled(settled).flat();
    const deduped = dedupeBy(all, (e) => e.id);
    const mapped = deduped.map((e) =>
      e.symbols.length > 0 ? e : { ...e, symbols: mapEventToSymbols(e, this.rules) },
    );
    return filterEvents(mapped, query);
  }

  /** Chi lay su kien tac dong cao (impact='high'). */
  async getHighImpactEvents(query: CalendarQuery): Promise<EconomicEvent[]> {
    return this.getEvents({ ...query, minImpact: "high" });
  }

  /** Tien ich: su kien sap toi cua mot symbol trong khoang thoi gian. */
  async getUpcomingEvents(symbol: string, from: number, to: number): Promise<EconomicEvent[]> {
    return this.getEvents({ symbols: [symbol], from, to });
  }

  /** Lay diem vi mo lich su (FRED...), gop tu cac nguon, sap theo ngay. */
  async getMacroSeries(seriesId: string, from?: string, to?: string): Promise<MacroContextPoint[]> {
    const settled = await Promise.allSettled(
      this.macroSources.map((s) => s.fetchSeries(seriesId, from, to)),
    );
    const all = collectSettled(settled).flat();
    return dedupeBy(all, (p) => `${p.seriesId}|${p.date}`).sort((a, b) =>
      a.date < b.date ? -1 : a.date > b.date ? 1 : 0,
    );
  }

  /**
   * Subscribe tin moi: poll dinh ky, chi goi onItem voi bai CHUA thay.
   * Tra ve ham huy subscribe. Loi mot lan poll khong dung polling.
   */
  subscribeNews(
    query: NewsQuery,
    onItem: (item: NewsItem) => void,
    opts: SubscribeOptions = {},
  ): () => void {
    const seen = new Set<string>();
    const intervalMs = opts.intervalMs ?? DEFAULT_NEWS_POLL_MS;
    let stopped = false;
    const poll = async (): Promise<void> => {
      if (stopped) return;
      try {
        const items = await this.getNews(query);
        for (const item of items) {
          const key = item.url || item.id;
          if (seen.has(key)) continue;
          seen.add(key);
          onItem(item);
        }
      } catch (err) {
        opts.onError?.(err);
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), intervalMs);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }

  /** Subscribe su kien lich moi (giong subscribeNews, cho EconomicEvent). */
  subscribeEvents(
    query: CalendarQuery,
    onEvent: (event: EconomicEvent) => void,
    opts: SubscribeOptions = {},
  ): () => void {
    const seen = new Set<string>();
    const intervalMs = opts.intervalMs ?? DEFAULT_EVENTS_POLL_MS;
    let stopped = false;
    const poll = async (): Promise<void> => {
      if (stopped) return;
      try {
        const events = await this.getEvents(query);
        for (const event of events) {
          if (seen.has(event.id)) continue;
          seen.add(event.id);
          onEvent(event);
        }
      } catch (err) {
        opts.onError?.(err);
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), intervalMs);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }
}
