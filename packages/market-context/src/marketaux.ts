/**
 * Tin tuc — MarketAux (https://api.marketaux.com/v1).
 *
 * - Can token mien phi, lay qua ApiKeyStore (providerId "marketaux").
 * - Free: 100 requests/ngay, 3 bai/request (mac dinh limit=3).
 * - Sentiment theo entity (-1..1), loc theo entity qua `symbols` +
 *   `filter_entities=true`.
 * - Dieu khoan thuong mai / attribution cua goi free CHUA doc duoc (xem
 *   ADR-0007) — khong khang dinh; mapping entity cho vang (GOLD/XAU)
 *   CHUA kiem chung thuc te, cau hinh duoc qua `entityMap`.
 */
import { fetchJson, type ApiKeyStore } from "@goldpulse/providers/src/base.js";
import { asArray, asIsoMs, asNumber, asRecord, asString } from "./guards.js";
import {
  DEFAULT_NEWS_ENTITY_MAP,
  invertNewsEntityMap,
  mapSymbolToNewsEntities,
} from "./mapping.js";
import type { INewsSource, NewsItem, NewsQuery } from "./types.js";

export const MARKETAUX_BASE_URL = "https://api.marketaux.com/v1";
export const MARKETAUX_PROVIDER_ID = "marketaux";

const MISSING_TOKEN_MESSAGE =
  "[marketaux] Chua cau hinh API token MarketAux (luu qua Windows Credential Manager / cau hinh app)";

export interface MarketAuxNewsSourceOptions {
  /** Lay token tu noi luu tru an toan. Khong truyen thi moi request bao loi thieu token. */
  apiKeyStore?: ApiKeyStore;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  /**
   * Map symbol app -> entity query. Mac dinh vang thu GOLD/XAU (CHUA kiem
   * chung — xem ADR-0007); truyen map rieng khi da xac minh qua
   * /v1/entity/search cua MarketAux.
   */
  entityMap?: Readonly<Record<string, readonly string[]>>;
}

interface MarketAuxEntity {
  symbol: string;
  sentiment: number | null;
  matchScore: number | null;
}

function parseEntity(raw: unknown): MarketAuxEntity | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const symbol = asString(obj["symbol"]);
  if (!symbol) return null;
  return {
    symbol: symbol.toUpperCase(),
    sentiment: asNumber(obj["sentiment_score"]),
    matchScore: asNumber(obj["match_score"]),
  };
}

function parseArticle(
  raw: unknown,
  queriedEntities: ReadonlySet<string>,
  entityToSymbols: ReadonlyMap<string, string[]>,
): NewsItem | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const title = asString(obj["title"]);
  const url = asString(obj["url"]);
  const publishedAt = asIsoMs(obj["published_at"]);
  if (!title || !url || publishedAt === null) return null;

  const entities: MarketAuxEntity[] = [];
  for (const e of asArray(obj["entities"])) {
    const parsed = parseEntity(e);
    if (parsed) entities.push(parsed);
  }

  // Sentiment: entity duoc hoi nao co match_score cao nhat thi lay sentiment cua no.
  let sentiment: number | undefined;
  let bestMatch = -1;
  for (const e of entities) {
    if (!queriedEntities.has(e.symbol)) continue;
    const score = e.matchScore ?? 0;
    if (e.sentiment !== null && score >= bestMatch) {
      sentiment = e.sentiment;
      bestMatch = score;
    }
  }

  const symbols = new Set<string>();
  for (const e of entities) {
    const mapped = entityToSymbols.get(e.symbol);
    if (mapped) for (const s of mapped) symbols.add(s);
  }

  const item: NewsItem = {
    id: asString(obj["uuid"]) ?? url,
    title,
    source: asString(obj["source"]) ?? "MarketAux",
    url,
    publishedAt,
    symbols: [...symbols],
    entities: entities.map((e) => e.symbol),
  };
  if (sentiment !== undefined) item.sentiment = sentiment;
  const snippet = asString(obj["snippet"]);
  if (snippet) item.snippet = snippet;
  return item;
}

/** Nguon tin MarketAux — implement INewsSource, dung chung fetchJson/providers. */
export class MarketAuxNewsSource implements INewsSource {
  readonly id = "marketaux";
  private readonly apiKeyStore?: ApiKeyStore;
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;
  private readonly entityMap: Readonly<Record<string, readonly string[]>>;

  constructor(opts: MarketAuxNewsSourceOptions = {}) {
    this.apiKeyStore = opts.apiKeyStore;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.baseUrl = (opts.baseUrl ?? MARKETAUX_BASE_URL).replace(/\/$/, "");
    this.entityMap = opts.entityMap ?? DEFAULT_NEWS_ENTITY_MAP;
  }

  async fetchNews(query: NewsQuery): Promise<NewsItem[]> {
    const token = await this.apiKeyStore?.getKey(MARKETAUX_PROVIDER_ID);
    if (!token) throw new Error(MISSING_TOKEN_MESSAGE);

    const entities: string[] = [];
    for (const s of query.symbols) {
      for (const e of mapSymbolToNewsEntities(s, this.entityMap)) {
        if (!entities.includes(e)) entities.push(e);
      }
    }
    if (entities.length === 0) return [];

    const params = new URLSearchParams();
    params.set("symbols", entities.join(","));
    params.set("filter_entities", "true");
    params.set("language", "en");
    params.set("limit", String(query.limit ?? 3));
    if (query.from !== undefined) {
      params.set("published_after", new Date(query.from).toISOString());
    }
    if (query.to !== undefined) {
      params.set("published_before", new Date(query.to).toISOString());
    }
    // KHONG log URL: chua api_token.
    params.set("api_token", token);

    const data = await fetchJson(this.fetchImpl, `${this.baseUrl}/news/all?${params.toString()}`);
    const root = asRecord(data);
    const rows = root ? asArray(root["data"]) : [];
    const queried = new Set(entities.map((e) => e.toUpperCase()));
    const entityToSymbols = invertNewsEntityMap(this.entityMap);
    const items: NewsItem[] = [];
    for (const row of rows) {
      const item = parseArticle(row, queried, entityToSymbols);
      if (item) items.push(item);
    }
    items.sort((a, b) => b.publishedAt - a.publishedAt);
    return items;
  }
}
