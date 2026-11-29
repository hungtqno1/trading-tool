/**
 * Quyet dinh cap nhat tu manifest — GĐ6, nhom B (FR-21).
 *
 * Mot cap quyet dinh duy nhat, dung chung cho adapter Tauri va cho
 * buoc kiem tra phat hanh: chi "co ban moi" khi manifest hop le VA
 * version moi hon ban dang chay. Moi truong hop mo (manifest loi,
 * version khong so sanh duoc) deu tra ve trang thai an toan — khong
 * bao gio kich hoat tai/cai dat.
 */

import { parseLatestJson, type LatestJsonManifest } from "./latestJson.js";
import { isNewerVersion } from "./semver.js";

export type UpdateDecision =
  | { status: "available"; manifest: LatestJsonManifest }
  | { status: "up-to-date"; manifest: LatestJsonManifest }
  | { status: "invalid-manifest" }
  | { status: "unknown-version" };

/** Quyet dinh tu mot manifest da parse (hoac gia tri tho chua parse). */
export function decideUpdate(manifestValue: unknown, currentVersion: string): UpdateDecision {
  const manifest = parseLatestJson(manifestValue);
  if (manifest === null) return { status: "invalid-manifest" };
  const newer = isNewerVersion(manifest.version, currentVersion);
  if (newer === null) return { status: "unknown-version" };
  return newer ? { status: "available", manifest } : { status: "up-to-date", manifest };
}
