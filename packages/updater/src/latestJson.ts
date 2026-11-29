/**
 * Doc va kiem tra manifest `latest.json` cua Tauri updater — GĐ6, nhom B (FR-21).
 *
 * Dinh dang do `tauri build` / `tauri-action` sinh ra khi phat hanh
 * (xem docs/release-flow.md):
 * ```json
 * {
 *   "version": "0.2.0",
 *   "notes": "Ghi chu phat hanh...",
 *   "pub_date": "2026-12-01T00:00:00Z",
 *   "platforms": {
 *     "windows-x86_64": { "signature": "untrusted comment: ...", "url": "https://.../GoldPulse...nsis.zip" }
 *   }
 * }
 * ```
 * Chi truong `version` va `platforms["windows-x86_64"]` la bat buoc;
 * `signature` bat buoc phai co (updater Tauri khong bao gio cai ban
 * khong co chu ky hop le). Ham nay khong tai xuong hay xac minh chu ky
 * — viec xac minh minisign do plugin updater Rust lam bang pubkey
 * trong tauri.conf.json. Muc dich o day: chan manifest sai dinh dang
 * truoc khi hien thi, va dung lam bo kiem tra o buoc phat hanh.
 */

import { parseSemver } from "./semver.js";

export interface LatestJsonPlatform {
  signature: string;
  url: string;
}

export interface LatestJsonManifest {
  version: string;
  notes: string | null;
  pubDate: string | null;
  /** Chi lay muc Windows — app v1.0 chi ho tro Windows x86_64. */
  windows: LatestJsonPlatform;
  /** Cac nen tang khac neu co trong manifest (khong dung o v1.0). */
  otherPlatforms: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Parse + validate mot manifest latest.json da `JSON.parse`.
 * Tra null khi thieu/sai bat ky truong bat buoc nao: version khong
 * phai semver, thieu muc windows-x86_64, thieu signature/url, hoac
 * url khong phai HTTPS.
 */
export function parseLatestJson(value: unknown): LatestJsonManifest | null {
  if (!isRecord(value)) return null;
  const version = value["version"];
  if (!nonEmptyString(version) || parseSemver(version) === null) return null;
  const platforms = value["platforms"];
  if (!isRecord(platforms)) return null;
  const windows = platforms["windows-x86_64"];
  if (!isRecord(windows)) return null;
  const signature = windows["signature"];
  const url = windows["url"];
  if (!nonEmptyString(signature) || !nonEmptyString(url)) return null;
  if (!url.startsWith("https://")) return null;
  const notes = value["notes"];
  const pubDate = value["pub_date"];
  const otherPlatforms = Object.keys(platforms).filter((k) => k !== "windows-x86_64");
  return {
    version: version.trim(),
    notes: nonEmptyString(notes) ? notes : null,
    pubDate: nonEmptyString(pubDate) ? pubDate : null,
    windows: { signature: signature.trim(), url: url.trim() },
    otherPlatforms,
  };
}

/** Tien ich cho buoc phat hanh: parse chuoi JSON tho thanh manifest, null khi loi. */
export function parseLatestJsonText(text: string): LatestJsonManifest | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return null;
  }
  return parseLatestJson(parsed);
}
