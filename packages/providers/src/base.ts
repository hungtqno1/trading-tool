import type { ObservableLike, ProviderStatus } from "@goldpulse/core";
import type { CreditQueue } from "@goldpulse/core";

/** Subject toi thieu cho status$ — khong phu thuoc thu vien ngoai. */
export function createStatusSubject(initial: ProviderStatus = "down"): {
  status$: ObservableLike<ProviderStatus>;
  emit: (s: ProviderStatus) => void;
  current: () => ProviderStatus;
} {
  const observers = new Set<(v: ProviderStatus) => void>();
  let current = initial;
  return {
    status$: {
      subscribe(observer) {
        observers.add(observer);
        return () => {
          observers.delete(observer);
        };
      },
    },
    emit(s: ProviderStatus) {
      current = s;
      for (const o of [...observers]) o(s);
    },
    current: () => current,
  };
}

export const PHASE0_NOT_IMPLEMENTED =
  "not implemented in Phase 0 — adapter skeleton, chua goi mang that (Giai doan 1)";

/**
 * Exponential backoff (NFR-05): 1s, 2s, 4s, 8s, 16s, toi da 30s.
 * attempt < 0 coi nhu 0.
 */
export function nextBackoffDelayMs(attempt: number): number {
  const a = Math.max(0, Math.floor(attempt));
  if (a >= 5) return 30_000;
  return 1000 * 2 ** a;
}

/** Loi HTTP — chi mang status + message chung chung, KHONG kem URL (URL co the chua apikey). */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/**
 * Abstraction lay API key tu noi luu tru an toan (Windows Credential Manager
 * o giai doan sau). Adapter KHONG bao gio tu doc key tu file/env.
 */
export interface ApiKeyStore {
  getKey(providerId: string): Promise<string | null>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Goi fetch + parse JSON. Non-2xx thi throw HttpError(status, message
 * loi that tu body neu co (P1b, D-55 — cat 300 ky tu), khong thi
 * message chung chung — KHONG kem URL vi URL co the chua apikey,
 * KHONG log URL).
 * Retry toi da opts.retries (mac dinh 2) khi gap 429 (ton trong header
 * Retry-After tinh bang giay, khong co thi dung nextBackoffDelayMs) hoac
 * loi 5xx / loi mang, moi lan retry doi theo backoff.
 *
 * V11-1b §6.2: opts.onResponse (tuy chon) duoc goi voi response THANTH
 * CONG truoc khi parse JSON — dung de doc header (vd. Twelve Data
 * `api-credits-used` cho M7) ma khong doi hanh vi khi khong truyen.
 * Khong log gia tri header vao log thuong (chi dung cho do).
 */
export async function fetchJson(
  fetchImpl: typeof fetch,
  url: string,
  init?: RequestInit,
  opts?: { retries?: number; onResponse?: (res: Response) => void },
): Promise<unknown> {
  const retries = opts?.retries ?? 2;
  const onResponse = opts?.onResponse;
  let attempt = 0;
  for (;;) {
    let res: Response;
    try {
      res = await fetchImpl(url, init);
    } catch (err) {
      if (attempt >= retries) throw err;
      await sleep(nextBackoffDelayMs(attempt));
      attempt += 1;
      continue;
    }
    if (res.ok) {
      onResponse?.(res);
      return (await res.json()) as unknown;
    }
    const status = res.status;
    const retryable = status === 429 || status >= 500;
    if (!retryable || attempt >= retries) {
      throw new HttpError(status, await readErrorMessage(res, status));
    }
    let delayMs = nextBackoffDelayMs(attempt);
    if (status === 429) {
      const retryAfter = res.headers?.get("Retry-After");
      const seconds = retryAfter === null ? Number.NaN : Number(retryAfter);
      if (Number.isFinite(seconds) && seconds >= 0) delayMs = seconds * 1000;
    }
    await sleep(delayMs);
    attempt += 1;
  }
}

/**
 * Doc message loi tu body (neu co) — khong kem URL/key. Chi goi o diem
 * throw cuoi (P1b, D-55): loi khong retry, hoac da het retry. Body
 * khong phai JSON / khong co message / message rong -> chuoi chung.
 */
async function readErrorMessage(res: Response, status: number): Promise<string> {
  try {
    const data = (await res.json()) as { message?: unknown };
    if (typeof data?.message === "string" && data.message.trim() !== "") {
      return data.message.trim().slice(0, 300);
    }
  } catch {
    // Body khong phai JSON / doc loi — roi ve chuoi chung.
  }
  return `Request failed with status ${status}`;
}

export type WebSocketFactory = (url: string) => WebSocket;

export const defaultWebSocketFactory: WebSocketFactory = (url) => new WebSocket(url);

/**
 * Boc fetchImpl bang hang doi credit (V11-1b §5.1, D-29): moi request
 * REST cho `creditsPerRequest` token truoc khi goi fetch that.
 * Chi dung cho provider bi gioi han (twelvedata) — engine tao 1
 * CreditQueue dung chung roi truyen fetch da boc vao constructor
 * TwelveDataProvider. 429 van la backstop (retry hien co cua
 * fetchJson), khong phai co che chinh.
 */
export function createThrottledFetch(
  fetchImpl: typeof fetch,
  queue: CreditQueue,
  creditsPerRequest: number = 1,
): typeof fetch {
  return async (url, init) => {
    await queue.acquire(creditsPerRequest);
    return fetchImpl(url, init);
  };
}
