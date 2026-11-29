/**
 * Guard chay (runtime) de parse JSON tu provider mot cach phong thu:
 * chi doc field nao dung kieu da biet, bo qua dong loi thay vi crash.
 * Khong dung `any` (ESLint cam).
 */

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function asRecord(v: unknown): Record<string, unknown> | null {
  return isRecord(v) ? v : null;
}

export function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

export function asString(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

export function asNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** So co the o dang chuoi so ("3.1") hoac so; tra null neu khong parse duoc. */
export function asNumeric(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && v.trim() !== ".") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Epoch giay -> epoch ms; epoch ms giu nguyen; tra null neu khong hop le. */
export function asEpochMs(v: unknown): number | null {
  const n = asNumber(v);
  if (n === null) return null;
  // Epoch giay (~1.7e9) doi sang ms; epoch ms (~1.7e12) giu nguyen.
  if (n > 0 && n < 1e11) return Math.round(n * 1000);
  if (n >= 1e11 && n < 1e14) return Math.round(n);
  return null;
}

/** Chuoi ISO-8601 -> epoch ms, tra null neu khong parse duoc. */
export function asIsoMs(v: unknown): number | null {
  if (typeof v !== "string" || v.length === 0) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}
