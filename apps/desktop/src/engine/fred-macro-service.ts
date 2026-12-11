/**
 * SRC-MAP lat 1 (phan FRED, thiet ke R3 §3.2) — poll 4 series FRED
 * 1 lan/ngay/series (tong 4 request/ngay), cache snapshot cho the
 * "Boi canh vi mo" + dong giai thich S6 + canh bao so lieu moi.
 *
 * Suy giam D-SRC-03: chua co key -> khong fetch, khong loi; loi /
 * timeout / 429 -> an the (snapshot null), khong dong giai thich,
 * khong canh bao, dung poll toi ky sau (24h) — 429 khong vong qua
 * gioi han nha cung cap. Khong bao gio throw len engine, khong chan
 * Decision Engine / canh bao / lenh.
 *
 * Canh bao so lieu moi: chi khi ngay quan sat moi hon lan thay truoc
 * TRONG LUC app dang chay; lan fetch dau tien chi lap moc, khong
 * canh bao (tranh spam moi lan mo app). Duong thong bao do engine
 * truyen vao (popup notice + TelegramChannel.send truc tiep — canh
 * bao he thong, khong phai rule alert nen khong qua
 * NotificationDispatcher rule-based, khong ghi nhat ky canh bao).
 */
import {
  buildMacroSnapshot,
  newMacroObservations,
  FRED_SERIES,
  type IMacroContextSource,
  type MacroIndicatorKey,
  type MacroSnapshot,
} from "@goldpulse/market-context";
import { STRINGS } from "../i18n.js";
import type { Language } from "../store.js";

/** Chu ky poll: 1 lan/ngay/series (R3 §3.2 — ngan sach 4 req/ngay). */
export const FRED_POLL_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface FredMacroServiceDeps {
  source: IMacroContextSource;
  /** true khi CredentialStore co key FRED (kiem truoc khi fetch). */
  hasKey: () => Promise<boolean>;
  /** Ngon ngu app hien tai (cho chu canh bao). */
  language: () => Language;
  /** Gui canh bao so lieu moi (popup + Telegram o engine). */
  notify: (text: string) => void;
  /** Dong ho tiem vao de test ngan sach request; mac dinh Date.now. */
  now?: () => number;
}

/** Ngay "YYYY-MM-DD" (UTC) lui `days` ngay tu moc ms. */
function isoDateBefore(nowMs: number, days: number): string {
  return new Date(nowMs - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * Cua so fetch tung series (du diem cho ky truoc + tre cong bo):
 * CPI 16 thang (~490 ngay, can t-13 thang), FEDFUNDS/UNRATE 6 thang,
 * DGS10 daily 21 ngay (qua cuoi tuan/nghi le).
 */
function fetchWindows(
  nowMs: number,
): Record<MacroIndicatorKey, { seriesId: string; from: string }> {
  return {
    treasury10y: { seriesId: FRED_SERIES.TREASURY_10Y, from: isoDateBefore(nowMs, 21) },
    fedFunds: { seriesId: FRED_SERIES.FED_FUNDS, from: isoDateBefore(nowMs, 183) },
    cpi12m: { seriesId: FRED_SERIES.CPI, from: isoDateBefore(nowMs, 490) },
    unemployment: { seriesId: FRED_SERIES.UNEMPLOYMENT, from: isoDateBefore(nowMs, 183) },
  };
}

function fmtPctPoints(value: number, lang: Language): string {
  return value.toLocaleString(lang === "vi" ? "vi-VN" : "en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

const ALERT_LABEL_KEY: Record<MacroIndicatorKey, string> = {
  treasury10y: "decision.macroTreasury10y",
  fedFunds: "decision.macroFedFunds",
  cpi12m: "decision.macroCpi12m",
  unemployment: "decision.macroUnemployment",
};

/**
 * Chu canh bao so lieu moi (vi/en theo ngon ngu app): mot tin gop
 * cac chi so vua co ky moi, so thuan kem ky truoc — khong khuyen
 * nghi, khong ham y huong (D-AI-02 / D-SRC-01).
 */
export function formatMacroAlert(
  snapshot: MacroSnapshot,
  changed: readonly MacroIndicatorKey[],
  lang: Language,
): string {
  const dict = STRINGS[lang];
  const prefix = dict["decision.macroAlertPrefix"] ?? "Số liệu mới";
  const prevWord = dict["decision.macroPrevious"] ?? "kỳ trước";
  const parts = changed.map((key) => {
    const ind = snapshot[key];
    const label = dict[ALERT_LABEL_KEY[key]] ?? key;
    const prev = ind.previous !== null ? ` (${prevWord} ${fmtPctPoints(ind.previous, lang)}%)` : "";
    return `${label} ${fmtPctPoints(ind.value, lang)}%${prev}`;
  });
  return `${prefix}: ${parts.join("; ")}.`;
}

export class FredMacroService {
  private readonly deps: FredMacroServiceDeps;
  private readonly now: () => number;
  private snapshot: MacroSnapshot | null = null;
  /** Moc lan poll gan nhat co key (thanh cong hay loi deu tinh ngan sach). */
  private lastAttemptMs: number | null = null;
  private inFlight: Promise<void> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private disposed = false;

  constructor(deps: FredMacroServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
  }

  /** Snapshot hien tai cho view/explainer; null = an the. */
  current(): MacroSnapshot | null {
    return this.snapshot;
  }

  /** Bat dau: fetch ngay (khong chan khoi dong) + timer ngay. */
  start(): void {
    if (this.timer !== null || this.disposed) return;
    void this.refresh();
    this.timer = setInterval(() => {
      void this.refresh();
    }, FRED_POLL_INTERVAL_MS);
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Key FRED vua doi o Cai dat: mat key -> an the ngay; co key ma
   * chua poll lan nao trong ky -> fetch ngay (khong doi timer ngay).
   * Da poll trong 24h thi khong fetch lai (ngan sach 4 req/ngay).
   */
  async onCredentialChanged(): Promise<void> {
    let has = false;
    try {
      has = await this.deps.hasKey();
    } catch {
      has = false;
    }
    if (!has) {
      this.snapshot = null;
      return;
    }
    // Luu key o Cai dat la hanh dong chu dong cua nguoi dung: chua co
    // snapshot (chua poll / poll loi vi key cu) thi fetch ngay, khong
    // doi het ky 24h. Da co snapshot thi giu cache (ngan sach poll).
    await this.refresh(this.snapshot === null);
  }

  /**
   * Mot ky poll. Khong key -> khong fetch, khong tieu ngan sach.
   * Da poll trong 24h -> dung cache, khong fetch lai. Loi bat ky
   * (ke ca 429) -> snapshot null, cho ky sau. Khong throw.
   */
  refresh(force = false): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.inFlight !== null) return this.inFlight;
    const last = this.lastAttemptMs;
    if (!force && last !== null && this.now() - last < FRED_POLL_INTERVAL_MS) {
      return Promise.resolve();
    }
    this.inFlight = this.pollOnce().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private async pollOnce(): Promise<void> {
    let has = false;
    try {
      has = await this.deps.hasKey();
    } catch {
      has = false;
    }
    if (!has || this.disposed) {
      if (!has) this.snapshot = null;
      return;
    }
    // Danh dau ngan sach truoc khi fetch: loi/429 cung dung toi ky sau.
    this.lastAttemptMs = this.now();
    try {
      const windows = fetchWindows(this.now());
      const [treasury10y, fedFunds, cpi, unemployment] = await Promise.all([
        this.deps.source.fetchSeries(windows.treasury10y.seriesId, windows.treasury10y.from),
        this.deps.source.fetchSeries(windows.fedFunds.seriesId, windows.fedFunds.from),
        this.deps.source.fetchSeries(windows.cpi12m.seriesId, windows.cpi12m.from),
        this.deps.source.fetchSeries(windows.unemployment.seriesId, windows.unemployment.from),
      ]);
      if (this.disposed) return;
      const next = buildMacroSnapshot({ treasury10y, fedFunds, cpi, unemployment });
      // Chi canh bao series thang (CPI / Fed / that nghiep): DGS10 la
      // daily, canh bao moi ngay giao dich se thanh spam — the van
      // cap nhat im lang moi ky poll.
      const changed =
        next === null
          ? []
          : newMacroObservations(this.snapshot, next).filter((k) => k !== "treasury10y");
      this.snapshot = next;
      if (next !== null && changed.length > 0) {
        try {
          this.deps.notify(formatMacroAlert(next, changed, this.deps.language()));
        } catch {
          // Canh bao loi khong duoc lam hong poll/engine (D-SRC-03).
        }
      }
    } catch {
      // Loi mang / timeout / 429 / key sai: an the, khong canh bao,
      // dung poll toi ky sau (lastAttemptMs da ghi). Khong log URL/key.
      if (!this.disposed) this.snapshot = null;
    }
  }
}
