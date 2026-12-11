/**
 * SRC-MAP lat 2 (thiet ke R3 §3.3 + §3.4) — doi chieu spot:
 * goldApi.dev cho vang/bac (XAUUSD/XAGUSD) va CoinGecko cho
 * BTC/ETH, so voi gia nguon chinh (Twelve Data / Binance).
 * Muc dich: phat hien gia chinh dung/cu hoac lech nguon truoc khi
 * tin vao quyet dinh. Day la canh bao CHAT LUONG DU LIEU, khong
 * phai tin hieu giao dich — chu khong ham y mua/ban (D-AI-02).
 *
 * Ngan sach request (R3 §5):
 * - goldApi Free 100 request/gio: poll 60 giay, toi da 1 kim loai
 *   moi ky (vang + bac cung mo thi luan phien) = 60 request/gio.
 *   Chi poll khi symbol dang mo (wanted) + live + thi truong mo +
 *   co gia chinh de so + co key goldapi. Demo/dong/khong mo ->
 *   khong poll, an dong doi chieu.
 * - CoinGecko: poll 5 phut, 1 request /simple/price cho ca
 *   BTC+ETH = 12 request/gio. Key Demo tuy chon (keyless chay
 *   duoc, han muc thap hon — 12/gio van trong han muc keyless).
 *
 * Canh bao lech nguon: |lech| > SPOT_DIVERGENCE_THRESHOLD_PCT
 * duy tri qua SPOT_DIVERGENCE_POLLS lan poll lien tiep cua cung
 * symbol -> popup + Telegram (duong thong bao engine truyen vao,
 * mau lat 1). Edge-trigger: chi canh bao khi buoc vao trang thai
 * lech, lech het thi reset — khong spam.
 *
 * Suy giam D-SRC-03: loi / timeout / 429 / thieu key -> an dong
 * doi chieu cua symbol do, khong canh bao, dung poll toi ky sau
 * (429 khong vong qua gioi han nha cung cap; adapter retries: 0).
 * Khong bao gio throw len engine, khong chan Decision Engine /
 * canh bao / lenh. Gia chinh van la nguon duy nhat cho quyet dinh.
 */
import { STRINGS } from "../i18n.js";
import type { Language } from "../store.js";

/** Chu ky poll goldApi (R3 §3.3 — 60 request/gio < Free 100/gio). */
export const GOLDAPI_POLL_INTERVAL_MS = 60_000;
/** Chu ky poll CoinGecko (R3 §3.4 — 12 request/gio). */
export const COINGECKO_POLL_INTERVAL_MS = 5 * 60_000;
/**
 * Nguong lech canh bao (% gia chinh). De xuat thiet ke R3 §3.3 —
 * R4/R7 chot so cuoi tu du lieu that (O-SRC-5).
 */
export const SPOT_DIVERGENCE_THRESHOLD_PCT = 0.15;
/** So lan poll lien tiep vuot nguong moi canh bao (R3 §3.3). */
export const SPOT_DIVERGENCE_POLLS = 2;

export const SPOT_METAL_SYMBOLS = ["XAUUSD", "XAGUSD"] as const;
export const SPOT_CRYPTO_SYMBOLS = ["BTCUSDT", "ETHUSDT"] as const;

/** Mot lan doi chieu thanh cong — cap gia cung thoi diem poll. */
export interface SpotCheck {
  symbol: string;
  /** Nguon doi chieu: "goldApi.dev" | "CoinGecko". */
  spotSource: string;
  /** Nguon chinh: "Twelve Data" | "Binance". */
  mainSource: string;
  spotPrice: number;
  mainPrice: number;
  /** spotPrice - mainPrice (co dau). */
  diff: number;
  /** diff / mainPrice * 100 (co dau, don vi %). */
  diffPct: number;
  /** Thay doi 24 gio % (chi crypto, tu CoinGecko); null khi khong co. */
  change24hPct: number | null;
  /** Thoi diem poll thanh cong (ms). */
  polledAtMs: number;
}

/** Boi canh 1 symbol tu engine: co du dieu kien poll/so khong. */
export interface SpotSymbolContext {
  /** true khi symbol chay nguon live (khong phai demo). */
  live: boolean;
  /** true khi thi truong mo (crypto luon mo). */
  marketOpen: boolean;
  /** Gia nguon chinh moi nhat; null khi chua co / nguon chinh chet. */
  mainPrice: number | null;
}

export interface SpotCheckServiceDeps {
  /** Lay spot 1 kim loai (goldApi.dev). Throw khi loi/thieu key. */
  fetchMetalSpot: (symbol: string) => Promise<{ price: number; ts: number }>;
  /** Lay spot crypto 1 request cho nhieu symbol (CoinGecko). */
  fetchCryptoSpot: (
    symbols: string[],
  ) => Promise<Record<string, { price: number; ts: number; change24hPct: number | null }>>;
  /** true khi CredentialStore co key goldapi (kiem truoc khi poll). */
  hasGoldApiKey: () => Promise<boolean>;
  /** Symbol dang mo (o hien thi) — ngoai danh sach thi khong poll. */
  wantedSymbols: () => string[];
  /** Boi canh live/dong/gia chinh cua 1 symbol. */
  context: (symbol: string) => SpotSymbolContext;
  /** Ngon ngu app hien tai (cho chu canh bao). */
  language: () => Language;
  /** Gui canh bao lech nguon (popup + Telegram o engine). */
  notify: (text: string) => void;
  /** Dong ho tiem vao de test ngan sach request; mac dinh Date.now. */
  now?: () => number;
}

interface SymbolState {
  check: SpotCheck | null;
  /** So lan poll lien tiep vuot nguong lech. */
  consecutiveOver: number;
  /** Da canh bao cho dot lech hien tai chua (edge-trigger). */
  alerted: boolean;
}

function freshState(): SymbolState {
  return { check: null, consecutiveOver: 0, alerted: false };
}

/** So thap phan hien thi theo do lon gia: >=100 -> 1, <100 -> 3 (bac). */
function priceDecimals(value: number): number {
  return Math.abs(value) >= 100 ? 1 : 3;
}

export function formatSpotPrice(value: number, lang: Language): string {
  const decimals = priceDecimals(value);
  return value.toLocaleString(lang === "vi" ? "vi-VN" : "en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatSpotDiff(diff: number, mainPrice: number, lang: Language): string {
  const decimals = priceDecimals(mainPrice);
  const body = Math.abs(diff).toLocaleString(lang === "vi" ? "vi-VN" : "en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${diff > 0 ? "+" : diff < 0 ? "-" : ""}${body}`;
}

export function formatSpotPct(pct: number, lang: Language, decimals = 2): string {
  const body = Math.abs(pct).toLocaleString(lang === "vi" ? "vi-VN" : "en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${pct > 0 ? "+" : pct < 0 ? "-" : ""}${body}%`;
}

/**
 * Chu canh bao lech nguon (vi/en): chat luong du lieu thuan, so
 * hai nguon kem moc — khong khuyen nghi mua/ban (D-AI-02).
 * Mau R3 §3.3, them symbol o dau de biet ma nao lech.
 */
export function formatSpotDivergenceAlert(check: SpotCheck, lang: Language): string {
  const dict = STRINGS[lang];
  const template =
    dict["decision.spotDivergenceAlert"] ??
    "{symbol}: Giá hai nguồn lệch nhau ({mainSource} {mainPrice} / {spotSource} {spotPrice}) — kiểm tra kết nối trước khi vào lệnh.";
  return template
    .replaceAll("{symbol}", check.symbol)
    .replaceAll("{mainSource}", check.mainSource)
    .replaceAll("{mainPrice}", formatSpotPrice(check.mainPrice, lang))
    .replaceAll("{spotSource}", check.spotSource)
    .replaceAll("{spotPrice}", formatSpotPrice(check.spotPrice, lang));
}

export class SpotCheckService {
  private readonly deps: SpotCheckServiceDeps;
  private readonly now: () => number;
  private readonly states = new Map<string, SymbolState>();
  /** Moc ky poll kim loai gan nhat (thanh cong hay loi deu tinh ngan sach). */
  private lastMetalAttemptMs: number | null = null;
  private lastCryptoAttemptMs: number | null = null;
  /** Kim loai poll ky truoc — luan phien khi vang + bac cung mo. */
  private lastMetalSymbol: string | null = null;
  private metalInFlight = false;
  private cryptoInFlight = false;
  private disposed = false;

  constructor(deps: SpotCheckServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
  }

  /** Ket qua doi chieu hien tai cua symbol; null = an dong. */
  current(symbol: string): SpotCheck | null {
    return this.states.get(symbol)?.check ?? null;
  }

  dispose(): void {
    this.disposed = true;
  }

  /**
   * Key goldapi/CoinGecko vua doi o Cai dat: mat key goldapi thi an
   * dong kim loai ngay; co key ma chua co ket qua thi cho poll ngay
   * o tick sau (khong doi het ky 60s). Khong throw (D-SRC-03).
   */
  async onCredentialChanged(): Promise<void> {
    let has = false;
    try {
      has = await this.deps.hasGoldApiKey();
    } catch {
      has = false;
    }
    if (!has) {
      for (const symbol of SPOT_METAL_SYMBOLS) this.clearSymbol(symbol);
      return;
    }
    const anyMetalCheck = SPOT_METAL_SYMBOLS.some((s) => this.current(s) !== null);
    if (!anyMetalCheck) this.lastMetalAttemptMs = null;
  }

  /**
   * Goi moi giay tu timer engine (mau pollSilver): tu gate theo
   * chu ky tung nguon + dieu kien symbol. Khong throw.
   */
  async tick(): Promise<void> {
    if (this.disposed) return;
    this.pruneIneligible();
    const now = this.now();
    const jobs: Promise<void>[] = [];
    if (
      !this.metalInFlight &&
      (this.lastMetalAttemptMs === null ||
        now - this.lastMetalAttemptMs >= GOLDAPI_POLL_INTERVAL_MS)
    ) {
      jobs.push(this.pollMetal());
    }
    if (
      !this.cryptoInFlight &&
      (this.lastCryptoAttemptMs === null ||
        now - this.lastCryptoAttemptMs >= COINGECKO_POLL_INTERVAL_MS)
    ) {
      jobs.push(this.pollCrypto());
    }
    await Promise.all(jobs);
  }

  /** Symbol khong con mo / demo / dong cua / mat gia chinh -> an dong. */
  private pruneIneligible(): void {
    const wanted = new Set(this.deps.wantedSymbols());
    for (const symbol of [...this.states.keys()]) {
      if (!wanted.has(symbol) || !this.eligible(symbol)) this.clearSymbol(symbol);
    }
  }

  private eligible(symbol: string): boolean {
    const ctx = this.deps.context(symbol);
    return (
      ctx.live &&
      ctx.marketOpen &&
      ctx.mainPrice !== null &&
      Number.isFinite(ctx.mainPrice) &&
      ctx.mainPrice > 0
    );
  }

  private clearSymbol(symbol: string): void {
    this.states.delete(symbol);
  }

  private stateOf(symbol: string): SymbolState {
    let state = this.states.get(symbol);
    if (state === undefined) {
      state = freshState();
      this.states.set(symbol, state);
    }
    return state;
  }

  private async pollMetal(): Promise<void> {
    const wanted = new Set(this.deps.wantedSymbols());
    const eligible = SPOT_METAL_SYMBOLS.filter((s) => wanted.has(s) && this.eligible(s));
    if (eligible.length === 0) return; // khong tieu ngan sach, poll ngay khi mo
    this.metalInFlight = true;
    // Danh dau ngan sach truoc khi fetch: loi/429 cung dung toi ky sau.
    this.lastMetalAttemptMs = this.now();
    try {
      let hasKey = false;
      try {
        hasKey = await this.deps.hasGoldApiKey();
      } catch {
        hasKey = false;
      }
      if (!hasKey || this.disposed) {
        if (!hasKey) for (const symbol of SPOT_METAL_SYMBOLS) this.clearSymbol(symbol);
        return;
      }
      // Luan phien vang/bac: toi da 1 request moi ky 60s du ca hai
      // cung mo (60/gio < Free 100/gio — poll ca hai la 120/gio).
      const symbol = eligible.find((s) => s !== this.lastMetalSymbol) ?? eligible[0] ?? "XAUUSD";
      this.lastMetalSymbol = symbol;
      const spot = await this.deps.fetchMetalSpot(symbol);
      if (this.disposed) return;
      this.record(symbol, "goldApi.dev", "Twelve Data", spot.price, null);
    } catch {
      // Loi mang / timeout / 429 / key sai: an dong kim loai vua
      // poll, khong canh bao, cho ky sau. Khong log URL/key.
      if (!this.disposed && this.lastMetalSymbol !== null) {
        this.clearSymbol(this.lastMetalSymbol);
      }
    } finally {
      this.metalInFlight = false;
    }
  }

  private async pollCrypto(): Promise<void> {
    const wanted = new Set(this.deps.wantedSymbols());
    const eligible = SPOT_CRYPTO_SYMBOLS.filter((s) => wanted.has(s) && this.eligible(s));
    if (eligible.length === 0) return;
    this.cryptoInFlight = true;
    this.lastCryptoAttemptMs = this.now();
    try {
      const spots = await this.deps.fetchCryptoSpot([...eligible]);
      if (this.disposed) return;
      for (const symbol of eligible) {
        const spot = spots[symbol];
        if (spot === undefined || !Number.isFinite(spot.price) || spot.price <= 0) {
          this.clearSymbol(symbol);
          continue;
        }
        this.record(symbol, "CoinGecko", "Binance", spot.price, spot.change24hPct);
      }
    } catch {
      if (!this.disposed) for (const symbol of eligible) this.clearSymbol(symbol);
    } finally {
      this.cryptoInFlight = false;
    }
  }

  /**
   * Ghi ket qua 1 lan poll: so voi gia chinh TAI THOI DIEM poll
   * (doc lai context sau fetch cho tuoi). Mat dieu kien giua chung
   * (dong symbol / mat gia chinh) thi bo ket qua, an dong.
   */
  private record(
    symbol: string,
    spotSource: string,
    mainSource: string,
    spotPrice: number,
    change24hPct: number | null,
  ): void {
    if (!Number.isFinite(spotPrice) || spotPrice <= 0 || !this.eligible(symbol)) {
      this.clearSymbol(symbol);
      return;
    }
    const mainPrice = this.deps.context(symbol).mainPrice;
    if (mainPrice === null) {
      this.clearSymbol(symbol);
      return;
    }
    const diff = spotPrice - mainPrice;
    const check: SpotCheck = {
      symbol,
      spotSource,
      mainSource,
      spotPrice,
      mainPrice,
      diff,
      diffPct: (diff / mainPrice) * 100,
      change24hPct: change24hPct !== null && Number.isFinite(change24hPct) ? change24hPct : null,
      polledAtMs: this.now(),
    };
    const state = this.stateOf(symbol);
    state.check = check;
    const over = Math.abs(check.diffPct) > SPOT_DIVERGENCE_THRESHOLD_PCT;
    state.consecutiveOver = over ? state.consecutiveOver + 1 : 0;
    if (!over) state.alerted = false;
    if (over && state.consecutiveOver >= SPOT_DIVERGENCE_POLLS && !state.alerted) {
      state.alerted = true;
      try {
        this.deps.notify(formatSpotDivergenceAlert(check, this.deps.language()));
      } catch {
        // Canh bao loi khong duoc lam hong poll/engine (D-SRC-03).
      }
    }
  }
}
