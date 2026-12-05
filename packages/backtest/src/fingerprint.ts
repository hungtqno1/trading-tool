import type { Candle } from "@goldpulse/core";

/**
 * Determinism + fingerprint — V11-5 §6 (TC-23).
 *
 * SHA-256 viet tay (thuan TS, dong bo, khong phu thuoc): `node:crypto`
 * khong bundle duoc cho browser (Vite) ma fingerprint phai chay ca
 * trong browser (panel hien thi fingerprint o buoc 9) — nen khong dung
 * Node crypto o day. Ham duoc kiem chung truc tiep voi Node crypto
 * tren vector chuan trong fingerprint.test.ts (ghi ADR-0053).
 *
 * Quy tac bat bien (§0.4): khong Date.now, khong Math.random, khong
 * doc Hub/store — day la ham thuan cua du lieu dau vao.
 */

/**
 * Version mo hinh khop lenh (fill model §2, TC-21/TC-22) — thiet ke §6:
 * "v1.0" cho bao cao cu (truoc V11-5), "v11.5.0" cho bao cao moi.
 * Ghi vao moi bao cao (costModelVersion + fillModelVersion) + vao
 * configFingerprint de phan biet bao cao chay bang fill model nao.
 */
export const FILL_MODEL_VERSION = "v11.5.0";

/** 64 hang so vong SHA-256 (FIPS 180-4 §4.2.2). */
const K: readonly number[] = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

/** SHA-256, tra hex 64 ky tu (chu thuong). Chuoi duoc ma hoa UTF-8. */
export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  // Padding: 0x80, roi 0 cho toi khi do dai ≡ 56 (mod 64), roi 8 byte
  // big-endian chua do dai bit.
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  // Do dai bit co the vuot 2^32 (chuoi > 512 MB) — khong xay ra o day
  // (fingerprint toi da vai MB); van ghi dung 2 nua 32-bit.
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Array<number>(64).fill(0);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(off + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) | 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + K[i]! + w[i]!) | 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }
    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
    h5 = (h5 + f) | 0;
    h6 = (h6 + g) | 0;
    h7 = (h7 + h) | 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => (v >>> 0).toString(16).padStart(8, "0"))
    .join("");
}

/**
 * Dinh dang so chuan cho fingerprint: -0 ve "0" (tranh -0 vs 0 cho
 * 2 fingerprint khac nhau); so khong huu han thi throw — du lieu hong
 * khong duoc fingerprint lang le.
 */
export function canonicalNumber(value: number): string {
  if (!Number.isFinite(value)) {
    throw new RangeError(`[fingerprint] so phai huu han (nhan duoc ${value})`);
  }
  if (Object.is(value, -0)) return "0";
  return String(value);
}

/**
 * JSON chuan: key sap xep de quy, mang giu thu tu. Dung cho
 * configFingerprint + metrics_json (TC-23: cung noi dung -> cung
 * chuoi, khong phu thuoc thu tu key luc tao object).
 * Nem khi gap: undefined / function / symbol / bigint / so khong
 * huu han / tham chieu vong tron.
 */
export function sortedStringify(value: unknown): string {
  const seen = new Set<object>();
  const encode = (v: unknown): string => {
    if (v === null) return "null";
    if (typeof v === "string") return JSON.stringify(v);
    if (typeof v === "boolean") return v ? "true" : "false";
    if (typeof v === "number") return canonicalNumber(v);
    if (Array.isArray(v)) {
      return `[${v.map((item) => encode(item)).join(",")}]`;
    }
    if (typeof v === "object") {
      if (seen.has(v)) throw new RangeError("[fingerprint] gia tri co vong tron");
      seen.add(v);
      const keys = Object.keys(v).sort();
      const parts = keys.map(
        (k) => `${JSON.stringify(k)}:${encode((v as Record<string, unknown>)[k])}`,
      );
      seen.delete(v);
      return `{${parts.join(",")}}`;
    }
    throw new RangeError(`[fingerprint] gia tri khong the dua vao JSON: ${typeof v}`);
  };
  return encode(value);
}

/** Lam tron so ve 6 chu so thap phan (§6: metrics_json luu so da lam tron 6dp). */
export function round6(value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`[fingerprint] so phai huu han de lam tron (nhan duoc ${value})`);
  }
  const r = Math.round(value * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
}

function reqFiniteCandle(c: Candle): void {
  for (const [name, v] of [
    ["ts", c.ts],
    ["o", c.o],
    ["h", c.h],
    ["l", c.l],
    ["c", c.c],
    ["v", c.v],
  ] as const) {
    if (!Number.isFinite(v)) {
      throw new RangeError(`[fingerprint] nen ${name} phai huu han (nhan duoc ${v})`);
    }
  }
}

/**
 * Fingerprint du lieu (§6, TC-23):
 * `sha256(symbol|timeframe|count|firstTs|lastTs|sha256(ts,o,h,l,c,v tung nen))`.
 * - Nen duoc sap theo ts truoc khi bam: cung tap nen -> cung
 *   fingerprint, khong phu thuoc thu tu dau vao.
 * - Chi bam ts/o/h/l/c/v (theo thiet ke): co `closed` / `missing` /
 *   `gapFilled` khong doi fingerprint — danh tinh du lieu gia theo
 *   thiet ke.
 */
export function dataFingerprint(
  candles: readonly Candle[],
  opts: { symbol: string; timeframe: string },
): string {
  if (candles.length === 0) {
    throw new RangeError("[fingerprint] khong co nen de tinh fingerprint");
  }
  const sorted = [...candles].sort((a, b) => a.ts - b.ts);
  const lines: string[] = [];
  for (const c of sorted) {
    reqFiniteCandle(c);
    lines.push(
      `${canonicalNumber(c.ts)}|${canonicalNumber(c.o)}|${canonicalNumber(c.h)}|${canonicalNumber(c.l)}|${canonicalNumber(c.c)}|${canonicalNumber(c.v)}`,
    );
  }
  const inner = sha256Hex(lines.join("\n"));
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  return sha256Hex(
    `${opts.symbol}|${opts.timeframe}|${sorted.length}|${canonicalNumber(first.ts)}|${canonicalNumber(last.ts)}|${inner}`,
  );
}

/**
 * Fingerprint config (§6, TC-23): SHA-256 tren JSON da sap xep key
 * cua {strategyConfig, costModel, fillModelVersion, specVersion}.
 * Ham nhan `unknown` de khong phu thuoc kieu StrategyConfig cua
 * packages/decision — caller truyen dung shape tren.
 */
export function configFingerprint(input: unknown): string {
  return sha256Hex(sortedStringify(input));
}
