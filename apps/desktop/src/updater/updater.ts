/**
 * Adapter tu cap nhat (FR-21) — Giai doan 6, nhom B.
 *
 * Noi frontend React voi plugin updater Tauri (`@tauri-apps/plugin-updater`
 * + `tauri-plugin-updater` o Rust, cau hinh endpoint GitHub Releases trong
 * tauri.conf.json). Luong:
 *   checkForUpdate() -> co ban moi -> installPendingUpdate() -> Windows
 *   thoat app de chay bo cai dat, roi mo lai ban moi.
 *
 * Quy tac an toan:
 * - Chi chay trong runtime Tauri that; tren web artifact (khong co
 *   `__TAURI_INTERNALS__`) thi tra `unavailable/not-tauri`, khong gia
 *   lap ket qua, khong goi mang truc tiep (CSP cua app chan fetch
 *   ra github.com — viec kiem tra do plugin Rust lam).
 * - Ket qua cua plugin duoc kiem tra lai bang `isNewerVersion` cua
 *   @goldpulse/updater: chi hien "co ban moi" khi version that su moi
 *   hon ban dang chay. Manifest loi hoac version khong so sanh duoc
 *   thi coi nhu khong co ban moi (khong kich hoat tai/cai).
 * - Khong tu dong tai/cai: chi kiem tra o luc mo app (lang, App.tsx)
 *   va khi nguoi dung bam nut o Cài đặt; cai dat chi chay khi nguoi
 *   dung bam "Cap nhat ngay".
 * - Plugin chi cai ban da xac minh chu ky minisign bang pubkey trong
 *   tauri.conf.json. Khi chua co pubkey that (xem ADR-0023), check se
 *   loi va tra `unavailable/check-failed` — khong ap dung ban nao.
 * - v1.0 chi phan tich + canh bao, khong dat lenh that.
 *   Khong phai khuyen nghi dau tu.
 *
 * Mau thiet ke giong tray.ts: import plugin bang dynamic import (de
 * vitest chay trong Node khong can runtime Tauri) va cho phep tiem
 * ham mock qua deps de test.
 */

import { isNewerVersion } from "@goldpulse/updater";
import type { DownloadEvent } from "@tauri-apps/plugin-updater";

/**
 * Phien ban app hien tai — phai khop version trong tauri.conf.json,
 * Cargo.toml, package.json goc va apps/desktop/package.json (test
 * updater-config.test.ts khoa dieu nay). Chi dung lam gia tri hien
 * thi truoc khi co ket qua check; sau khi check, `currentVersion`
 * do plugin tra ve moi la chuan.
 */
export const APP_VERSION = "0.2.0";

/** Timeout cho mot lan kiem tra cap nhat (ms). */
export const UPDATE_CHECK_TIMEOUT_MS = 30_000;

/** Endpoint lay manifest latest.json (cung URL voi tauri.conf.json). */
export const UPDATE_ENDPOINT =
  "https://github.com/hungtqno1/trading-tool/releases/latest/download/latest.json";

export interface UpdateInfo {
  version: string;
  currentVersion: string;
  notes: string | null;
  date: string | null;
}

/** Tap con toi thieu cua lop Update cua plugin — du de cai dat va giai phong. */
export interface UpdateHandle {
  version: string;
  currentVersion: string;
  notes?: string;
  date?: string;
  downloadAndInstall(onEvent?: (event: DownloadEvent) => void): Promise<void>;
  close(): Promise<void>;
}

export type UpdateCheckResult =
  | { status: "available"; update: UpdateInfo }
  | { status: "up-to-date"; currentVersion: string }
  | { status: "unavailable"; reason: "not-tauri" | "check-failed" };

export type InstallProgress =
  | { phase: "started"; totalBytes: number | null }
  | {
      phase: "progress";
      downloadedBytes: number;
      totalBytes: number | null;
      /** 0-100 khi biet tong dung luong, null khi khong biet. */
      percent: number | null;
    }
  | { phase: "finished" };

export type InstallResult =
  { ok: true } | { ok: false; reason: "not-tauri" | "no-pending-update" | "install-failed" };

export interface CheckDeps {
  checkFn?: () => Promise<UpdateHandle | null>;
  /** Tiem cho test; mac dinh doc __TAURI_INTERNALS__ that. */
  isTauri?: boolean;
}

function isTauriRuntime(): boolean {
  try {
    return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  } catch {
    return false;
  }
}

/** Goi check() that cua plugin, goi notes/date ve dang UpdateHandle. */
async function defaultCheck(): Promise<UpdateHandle | null> {
  const { check } = await import("@tauri-apps/plugin-updater");
  const found = await check({ timeout: UPDATE_CHECK_TIMEOUT_MS });
  if (found === null) return null;
  return {
    version: found.version,
    currentVersion: found.currentVersion,
    notes: found.body,
    date: found.date,
    downloadAndInstall: (onEvent) => found.downloadAndInstall(onEvent),
    close: () => found.close(),
  };
}

async function closeQuietly(handle: UpdateHandle | null): Promise<void> {
  if (handle === null) return;
  try {
    await handle.close();
  } catch {
    /* giai phong that bai thi bo qua — khong anh huong luong chinh */
  }
}

/**
 * Handle cua ban moi da tim thay, giu de nut "Cap nhat ngay" dung sau.
 * Chi luu tru trong bo nho phien lam viec, khong ghi dia.
 */
let pendingHandle: UpdateHandle | null = null;

/** Giai phong handle dang cho (vd. nguoi dung bam "De sau"). */
export async function discardPendingUpdate(): Promise<void> {
  await closeQuietly(pendingHandle);
  pendingHandle = null;
}

/**
 * Kiem tra co ban moi khong. Khong nem loi: moi loi deu tra ve
 * `unavailable/check-failed` de UI hien thong bao thu lai sau.
 */
export async function checkForUpdate(deps: CheckDeps = {}): Promise<UpdateCheckResult> {
  const isTauri = deps.isTauri ?? isTauriRuntime();
  if (!isTauri) return { status: "unavailable", reason: "not-tauri" };
  const checkFn = deps.checkFn ?? defaultCheck;
  let found: UpdateHandle | null;
  try {
    found = await checkFn();
  } catch {
    return { status: "unavailable", reason: "check-failed" };
  }
  if (found === null) return { status: "up-to-date", currentVersion: APP_VERSION };
  // Kiem tra phong thu: plugin le ra chi tra ban moi hon; neu version
  // tra ve khong moi hon (manifest la, loi so sanh) thi khong hien
  // "co ban moi" va giai phong handle ngay.
  const newer = isNewerVersion(found.version, found.currentVersion);
  if (newer !== true) {
    await closeQuietly(found);
    return { status: "up-to-date", currentVersion: found.currentVersion };
  }
  await closeQuietly(pendingHandle);
  pendingHandle = found;
  return {
    status: "available",
    update: {
      version: found.version,
      currentVersion: found.currentVersion,
      notes: found.notes ?? null,
      date: found.date ?? null,
    },
  };
}

/**
 * Tai + cai ban moi dang cho. Neu chua co handle (vd. app vua mo lai)
 * thi check lai truoc roi moi cai. Tren Windows, khi cai dat chay
 * thanh cong app se thoat de bo cai dat hoan tat — ham chi resolve
 * sau khi download xong va trinh cai dat duoc khoi chay.
 */
export async function installPendingUpdate(
  onProgress?: (progress: InstallProgress) => void,
  deps: CheckDeps = {},
): Promise<InstallResult> {
  const isTauri = deps.isTauri ?? isTauriRuntime();
  if (!isTauri) return { ok: false, reason: "not-tauri" };
  let handle = pendingHandle;
  if (handle === null) {
    const checked = await checkForUpdate(deps);
    if (checked.status !== "available") return { ok: false, reason: "no-pending-update" };
    handle = pendingHandle;
    if (handle === null) return { ok: false, reason: "no-pending-update" };
  }
  let downloaded = 0;
  let total: number | null = null;
  try {
    await handle.downloadAndInstall((event) => {
      if (onProgress === undefined) return;
      if (event.event === "Started") {
        total = event.data.contentLength ?? null;
        onProgress({ phase: "started", totalBytes: total });
      } else if (event.event === "Progress") {
        downloaded += event.data.chunkLength;
        onProgress({
          phase: "progress",
          downloadedBytes: downloaded,
          totalBytes: total,
          percent:
            total !== null && total > 0
              ? Math.min(100, Math.round((downloaded / total) * 100))
              : null,
        });
      } else {
        onProgress({ phase: "finished" });
      }
    });
    pendingHandle = null;
    return { ok: true };
  } catch {
    return { ok: false, reason: "install-failed" };
  }
}
