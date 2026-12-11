/**
 * Boi canh vi mo — FRED API (https://api.stlouisfed.org/fred).
 *
 * - Can key mien phi, lay qua ApiKeyStore (providerId "fred").
 * - `GET /fred/series/observations?series_id=...&api_key=...&file_type=json`
 *   tra { observations: [{ date: "YYYY-MM-DD", value: "123.4" | "." }] };
 *   value "." nghia la thieu so lieu -> bo qua.
 * - QUAN TRONG: FRED la du lieu DA cong bo (lich su), KHONG phai lich su
 *   kien sap toi — chi dung lam boi canh vi mo, khong gia lam lich tuong lai.
 * - Dieu khoan: dung thuong mai + phi thuong mai deu duoc, CAN attribution
 *   "Federal Reserve Bank of St. Louis" — hang `FRED_ATTRIBUTION` de UI
 *   (GĐ3) hien thi kem du lieu.
 */
import { fetchJson, type ApiKeyStore } from "@goldpulse/providers/src/base.js";
import { asArray, asNumeric, asRecord, asString } from "./guards.js";
import type { IMacroContextSource, MacroContextPoint } from "./types.js";

export const FRED_BASE_URL = "https://api.stlouisfed.org/fred";
export const FRED_PROVIDER_ID = "fred";
/** Attribution bat buoc khi hien thi du lieu FRED (dieu khoan FRED). */
export const FRED_ATTRIBUTION = "Source: Federal Reserve Bank of St. Louis (FRED)";

/** Cac series huu ich cho boi canh vang/coin (CPI, that nghiep, lai suat, T10Y). */
export const FRED_SERIES = {
  CPI: "CPIAUCSL",
  UNEMPLOYMENT: "UNRATE",
  FED_FUNDS: "FEDFUNDS",
  TREASURY_10Y: "DGS10",
} as const;

const MISSING_KEY_MESSAGE =
  "[fred] Chua cau hinh API key FRED (luu qua Windows Credential Manager / cau hinh app)";

export interface FredMacroContextSourceOptions {
  /** Lay key tu noi luu tru an toan. Khong truyen thi moi request bao loi thieu key. */
  apiKeyStore?: ApiKeyStore;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}

/** Nguon boi canh vi mo FRED — implement IMacroContextSource. */
export class FredMacroContextSource implements IMacroContextSource {
  readonly id = "fred";
  private readonly apiKeyStore?: ApiKeyStore;
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;

  constructor(opts: FredMacroContextSourceOptions = {}) {
    this.apiKeyStore = opts.apiKeyStore;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.baseUrl = (opts.baseUrl ?? FRED_BASE_URL).replace(/\/$/, "");
  }

  async fetchSeries(seriesId: string, from?: string, to?: string): Promise<MacroContextPoint[]> {
    const key = await this.apiKeyStore?.getKey(FRED_PROVIDER_ID);
    if (!key) throw new Error(MISSING_KEY_MESSAGE);

    const params = new URLSearchParams();
    params.set("series_id", seriesId);
    params.set("file_type", "json");
    if (from) params.set("observation_start", from);
    if (to) params.set("observation_end", to);
    // KHONG log URL: chua api_key.
    params.set("api_key", key);

    // retries: 0 — poll vi mo chi 1 lan/ngay/series (SRC-MAP lat 1,
    // R3 §3.2); loi/429 thi driver an the va cho ky sau, khong thu lai
    // ngay de khong vuot ngan sach request / gioi han nha cung cap.
    const data = await fetchJson(
      this.fetchImpl,
      `${this.baseUrl}/series/observations?${params.toString()}`,
      undefined,
      { retries: 0 },
    );
    const root = asRecord(data);
    const rows = root ? asArray(root["observations"]) : [];
    const points: MacroContextPoint[] = [];
    for (const row of rows) {
      const obj = asRecord(row);
      if (!obj) continue;
      const date = asString(obj["date"]);
      const value = asNumeric(obj["value"]);
      if (!date || value === null) continue;
      const point: MacroContextPoint = { seriesId, date, value };
      const unit = asString(obj["units"]);
      if (unit) point.unit = unit;
      points.push(point);
    }
    return points;
  }
}
