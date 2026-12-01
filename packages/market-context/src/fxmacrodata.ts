/**
 * Lich kinh te — FXMacroData (https://api.fxmacrodata.com/v1).
 *
 * DA XAC MINH TRUC TIEP ngay 29/11/2026 (doc + response that):
 * - Base: https://api.fxmacrodata.com/v1
 * - `GET /v1/calendar/{currency}`: lich phat hanh TUONG LAI (khong chi
 *   announcements da xay ra). USD khong can key, 100 requests/ngay.
 *   Row: { calendar_event_id, name, release (slug), country_code,
 *   announcement_datetime (epoch GIAY), announcement_datetime_utc (ISO),
 *   event_importance: "high"|"medium"|"low", market_tier: 1|2|3,
 *   source, unit, frequency }.
 * - `GET /v1/announcements/{currency}/latest`: gia tri moi nhat moi chi
 *   bao, luon free. Row: { indicator, name, unit,
 *   latest: { val, announcement_datetime }, previous: { val,
 *   announcement_datetime } }. Dung de dien actual/previous cho su kien
 *   da cong bo (khop chinh xac theo announcement_datetime).
 * - Forecast (consensus) CAN Individual API key ke ca voi USD (theo doc)
 *   nen o tier free `forecast` luon undefined — khong bia so lieu.
 * - Dieu khoan thuong mai cua tier free KHONG tim thay tren trang doc —
 *   xem ADR-0007; can xac nhan truoc khi dung thuong mai.
 */
import { fetchJson } from "@goldpulse/providers/src/base.js";
import { asArray, asEpochMs, asIsoMs, asNumeric, asRecord, asString } from "./guards.js";
import { DEFAULT_SYMBOL_EVENT_RULES, filterEvents, mapEventToSymbols } from "./mapping.js";
import type {
  CalendarQuery,
  EconomicEvent,
  ICalendarSource,
  ImpactLevel,
  SymbolEventRule,
} from "./types.js";

export const FXMACRODATA_BASE_URL = "https://api.fxmacrodata.com/v1";

export interface FxMacroDataCalendarSourceOptions {
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  /** Tien te lich lay ve; chi USD la free khong key (mac dinh "USD"). */
  currency?: string;
  /** Bang quy tac map su kien -> symbol (mac dinh DEFAULT_SYMBOL_EVENT_RULES). */
  rules?: readonly SymbolEventRule[];
}

function parseImportance(row: Record<string, unknown>): ImpactLevel {
  const raw = asString(row["event_importance"]);
  if (raw === "high" || raw === "medium" || raw === "low") return raw;
  const tier = asNumeric(row["market_tier"]);
  if (tier === 1) return "high";
  if (tier === 2) return "medium";
  return "low";
}

function parseCalendarRow(
  raw: unknown,
  currency: string,
  rules: readonly SymbolEventRule[],
): EconomicEvent | null {
  const row = asRecord(raw);
  if (!row) return null;
  const id = asString(row["calendar_event_id"]);
  const title = asString(row["name"]);
  const indicator = asString(row["release"]);
  const scheduledAt =
    asEpochMs(row["announcement_datetime"]) ?? asIsoMs(row["announcement_datetime_utc"]);
  if (!id || !title || !indicator || scheduledAt === null) return null;

  const event: EconomicEvent = {
    id,
    title,
    country: asString(row["country_code"]) ?? "",
    currency,
    indicator,
    scheduledAt,
    impact: parseImportance(row),
    symbols: [],
  };
  const source = asString(row["source"]);
  if (source) event.source = source;
  // Calendar chi co lich tuong lai: chua co actual/forecast/previous.
  event.symbols = mapEventToSymbols(event, rules);
  return event;
}

interface LatestValues {
  actual: number;
  previous: number | null;
  announcedAt: number;
}

function parseLatestRow(raw: unknown): { indicator: string; values: LatestValues } | null {
  const row = asRecord(raw);
  if (!row) return null;
  const indicator = asString(row["indicator"]);
  const latest = asRecord(row["latest"]);
  if (!indicator || !latest) return null;
  const actual = asNumeric(latest["val"]);
  const announcedAt = asEpochMs(latest["announcement_datetime"]);
  if (actual === null || announcedAt === null) return null;
  const previous = asRecord(row["previous"]);
  return {
    indicator,
    values: {
      actual,
      previous: previous ? asNumeric(previous["val"]) : null,
      announcedAt,
    },
  };
}

/**
 * Nguon lich FXMacroData — implement ICalendarSource.
 * Khong can key cho USD; chi dung HTTPS; khong log URL/key.
 */
export class FxMacroDataCalendarSource implements ICalendarSource {
  readonly id = "fxmacrodata";
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;
  private readonly currency: string;
  private readonly rules: readonly SymbolEventRule[];

  constructor(opts: FxMacroDataCalendarSourceOptions = {}) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.baseUrl = (opts.baseUrl ?? FXMACRODATA_BASE_URL).replace(/\/$/, "");
    this.currency = (opts.currency ?? "USD").toUpperCase();
    this.rules = opts.rules ?? DEFAULT_SYMBOL_EVENT_RULES;
  }

  async fetchEvents(query: CalendarQuery): Promise<EconomicEvent[]> {
    const data = await fetchJson(
      this.fetchImpl,
      `${this.baseUrl}/calendar/${this.currency.toLowerCase()}`,
    );
    const root = asRecord(data);
    const rows = root ? asArray(root["data"]) : [];
    const events: EconomicEvent[] = [];
    for (const row of rows) {
      const event = parseCalendarRow(row, this.currency, this.rules);
      if (event) events.push(event);
    }
    return filterEvents(events, query);
  }

  /**
   * Dien actual/previous cho cac su kien DA cong bo, bang endpoint
   * /v1/announcements/{currency}/latest (free). Chi dien khi
   * scheduledAt khop chinh xac announcement_datetime cua gia tri moi
   * nhat (cung mot ky cong bo). Su kien tuong lai giu nguyen undefined.
   * Forecast khong co o tier free nen khong bao gio duoc dien.
   */
  async enrichWithActuals(events: readonly EconomicEvent[]): Promise<EconomicEvent[]> {
    if (events.length === 0) return [];
    const data = await fetchJson(
      this.fetchImpl,
      `${this.baseUrl}/announcements/${this.currency.toLowerCase()}/latest`,
    );
    const root = asRecord(data);
    const rows = root ? asArray(root["data"]) : [];
    const latestByIndicator = new Map<string, LatestValues>();
    for (const row of rows) {
      const parsed = parseLatestRow(row);
      if (parsed) latestByIndicator.set(parsed.indicator, parsed.values);
    }
    return events.map((event) => {
      const values = latestByIndicator.get(event.indicator);
      if (!values || event.scheduledAt !== values.announcedAt) return event;
      const enriched: EconomicEvent = { ...event, actual: values.actual };
      if (values.previous !== null) enriched.previous = values.previous;
      return enriched;
    });
  }
}
