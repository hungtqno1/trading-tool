/**
 * @goldpulse/updater — logic thuan tuy cho tu cap nhat (FR-21, GĐ6).
 * Chay duoc trong Node, khong import React/Tauri.
 */
export { parseSemver, compareSemver, isNewerVersion, type Semver } from "./semver.js";
export {
  parseLatestJson,
  parseLatestJsonText,
  type LatestJsonManifest,
  type LatestJsonPlatform,
} from "./latestJson.js";
export { decideUpdate, type UpdateDecision } from "./decide.js";
