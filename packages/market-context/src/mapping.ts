/**
 * Mapping su kien kinh te <-> symbol va symbol <-> entity tin tuc.
 *
 * Quy tac mac dinh bao phu 4 symbol v1.0 (XAUUSD, XAGUSD, BTCUSDT, ETHUSDT).
 * Bang quy tac MO: truyen them / thay bang quy tac rieng qua tham so
 * `rules` — khong hard-code danh sach dong trong module.
 */
import {
  IMPACT_RANK,
  type CalendarQuery,
  type EconomicEvent,
  type NewsItem,
  type SymbolEventRule,
} from "./types.js";

/** Cac symbol v1.0 theo thiet ke (doc muc 3, FR-01). */
export const GOLD_SYMBOLS = ["XAUUSD", "XAGUSD"] as const;
export const CRYPTO_SYMBOLS = ["BTCUSDT", "ETHUSDT"] as const;
export const ALL_SYMBOLS = [...GOLD_SYMBOLS, ...CRYPTO_SYMBOLS] as const;

/**
 * Quy tac mac dinh (kiem chung theo y nghia kinh te, khong phai danh sach
 * dong cua provider):
 * - Fed / lai suat / FOMC, CPI / lam phat, NFP / viec lam My -> ca 4 symbol
 *   (vang nhay theo USD + lai suat thuc; coin nhay theo thanh khoan USD).
 * - Tu khoa vang (gold) -> chi vang/bac.
 * - Tu khoa crypto (crypto/bitcoin/ethereum) -> chi coin.
 */
export const DEFAULT_SYMBOL_EVENT_RULES: readonly SymbolEventRule[] = [
  {
    indicators: [
      "policy_rate",
      "federal_funds",
      "interest_rate",
      "fomc",
      "fomc_minutes",
      "fomc_statement",
    ],
    keywords: ["fomc", "federal funds", "interest rate decision", "fed "],
    symbols: [...ALL_SYMBOLS],
  },
  {
    indicators: ["inflation", "cpi", "cpi_yoy", "cpi_mom", "core_cpi", "ppi"],
    keywords: ["consumer price", "inflation"],
    symbols: [...ALL_SYMBOLS],
  },
  {
    indicators: [
      "non_farm_payrolls",
      "unemployment",
      "average_hourly_earnings",
      "initial_jobless_claims",
      "job_openings",
      "employment",
    ],
    keywords: ["nonfarm payroll", "non-farm payroll", "unemployment rate"],
    symbols: [...ALL_SYMBOLS],
  },
  {
    keywords: ["gold"],
    symbols: [...GOLD_SYMBOLS],
  },
  {
    keywords: ["crypto", "bitcoin", "ethereum"],
    symbols: [...CRYPTO_SYMBOLS],
  },
];

function slugMatches(indicators: readonly string[] | undefined, slug: string): boolean {
  if (!indicators || indicators.length === 0) return true;
  const s = slug.toLowerCase();
  return indicators.some((i) => s === i.toLowerCase() || s.includes(i.toLowerCase()));
}

function currencyMatches(currencies: readonly string[] | undefined, currency: string): boolean {
  if (!currencies || currencies.length === 0) return true;
  return currencies.some((c) => c.toUpperCase() === currency.toUpperCase());
}

function keywordMatches(keywords: readonly string[] | undefined, title: string): boolean {
  if (!keywords || keywords.length === 0) return true;
  const t = title.toLowerCase();
  return keywords.some((k) => t.includes(k.toLowerCase()));
}

/**
 * Mot su kien khop quy tac khi dinh danh khop VA tien te khop (neu co):
 * - Dinh danh = indicator slug HOAC tu khoa trong title (khi quy tac co ca
 *   hai, mot trong hai khop la du — vi du slug "initial_jobless_claims"
 *   khop du title khong chua tu khoa NFP).
 * - Currency (neu co) la dieu kien AND: phai khop moi tinh.
 * Quy tac khong co dieu kien nao la catch-all (khop moi su kien).
 */
export function ruleMatchesEvent(rule: SymbolEventRule, event: EconomicEvent): boolean {
  const hasIndicators = (rule.indicators?.length ?? 0) > 0;
  const hasKeywords = (rule.keywords?.length ?? 0) > 0;
  const idOk = slugMatches(rule.indicators, event.indicator);
  const kwOk = keywordMatches(rule.keywords, event.title);
  const identOk = hasIndicators && hasKeywords ? idOk || kwOk : idOk && kwOk;
  return identOk && currencyMatches(rule.currencies, event.currency);
}

/**
 * Map mot su kien sang cac symbol chiu tac dong theo bang quy tac.
 * Tra ve [] neu khong quy tac nao khop (su kien khong lien quan cac
 * symbol dang theo doi) — khong doan mo.
 */
export function mapEventToSymbols(
  event: EconomicEvent,
  rules: readonly SymbolEventRule[] = DEFAULT_SYMBOL_EVENT_RULES,
): string[] {
  const out = new Set<string>();
  for (const rule of rules) {
    if (ruleMatchesEvent(rule, event)) {
      for (const s of rule.symbols) out.add(s.toUpperCase());
    }
  }
  return [...out];
}

/**
 * Map symbol cua app -> entity query cho nguon tin (MarketAux).
 * Mac dinh: vang thu entity GOLD/XAU, bac SILVER/XAG, coin BTC/ETH.
 * Mapping entity cho vang CHUA kiem chung thuc te (can token that de thu
 * qua /v1/entity/search) — truyen `entityMap` rieng de ghi de khi da ro.
 */
export const DEFAULT_NEWS_ENTITY_MAP: Readonly<Record<string, readonly string[]>> = {
  XAUUSD: ["GOLD", "XAU"],
  XAGUSD: ["SILVER", "XAG"],
  BTCUSDT: ["BTC"],
  ETHUSDT: ["ETH"],
};

export function mapSymbolToNewsEntities(
  symbol: string,
  entityMap: Readonly<Record<string, readonly string[]>> = DEFAULT_NEWS_ENTITY_MAP,
): string[] {
  const found = entityMap[symbol.toUpperCase()];
  return found ? [...found] : [symbol.toUpperCase()];
}

/** Dao nguoc entityMap: entity symbol -> cac symbol app tuong ung. */
export function invertNewsEntityMap(
  entityMap: Readonly<Record<string, readonly string[]>> = DEFAULT_NEWS_ENTITY_MAP,
): Map<string, string[]> {
  const inv = new Map<string, string[]>();
  for (const [symbol, entities] of Object.entries(entityMap)) {
    for (const e of entities) {
      const list = inv.get(e.toUpperCase()) ?? [];
      if (!list.includes(symbol)) list.push(symbol);
      inv.set(e.toUpperCase(), list);
    }
  }
  return inv;
}

/** Su kien co phai tac dong cao (co GĐ4 dung de canh bao quanh su kien). */
export function isHighImpact(event: EconomicEvent): boolean {
  return event.impact === "high";
}

/**
 * Loc su kien theo symbol + khoang thoi gian + muc tac dong toi thieu.
 * Loc o client (provider tra toan bo lich), sap xep theo thoi gian tang dan.
 */
export function filterEvents(
  events: readonly EconomicEvent[],
  query: CalendarQuery,
): EconomicEvent[] {
  const from = query.from ?? Number.NEGATIVE_INFINITY;
  const to = query.to ?? Number.POSITIVE_INFINITY;
  const minRank = query.minImpact ? IMPACT_RANK[query.minImpact] : 1;
  const wanted = query.symbols ? new Set(query.symbols.map((s) => s.toUpperCase())) : null;
  return events
    .filter((e) => {
      if (e.scheduledAt < from || e.scheduledAt > to) return false;
      if (IMPACT_RANK[e.impact] < minRank) return false;
      if (wanted && !e.symbols.some((s) => wanted.has(s.toUpperCase()))) return false;
      return true;
    })
    .sort((a, b) => a.scheduledAt - b.scheduledAt);
}

/** Loc tin theo symbol + khoang thoi gian, moi nhat truoc. */
export function filterNews(
  items: readonly NewsItem[],
  symbols?: readonly string[],
  from?: number,
  to?: number,
): NewsItem[] {
  const wanted = symbols ? new Set(symbols.map((s) => s.toUpperCase())) : null;
  return items
    .filter((n) => {
      if (from !== undefined && n.publishedAt < from) return false;
      if (to !== undefined && n.publishedAt > to) return false;
      if (wanted && !n.symbols.some((s) => wanted.has(s.toUpperCase()))) return false;
      return true;
    })
    .sort((a, b) => b.publishedAt - a.publishedAt);
}
