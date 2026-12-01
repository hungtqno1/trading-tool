import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Khoa cau hinh tu cap nhat (FR-21, GĐ6 nhom B — ADR-0023).
 * Dam bao endpoint GitHub Releases, plugin Rust + quyen, dependency JS
 * va phien ban hien thi nhat quan — de mot thay doi vo tinh khong pha
 * vo luong cap nhat truoc khi CI Windows chay. Test chi doc file cau
 * hinh, khong import React/Tauri, chay duoc tren VM.
 *
 * Pubkey that hien tai (cap khoa THU HAI, 01/12/2026): khoa cong khai
 * minisign key ID A6313D0EB70F5595. Cap khoa dau (key ID
 * 7D8CE626DA906747) bi mat khoa rieng goc nen bo — ban da cai tu
 * .msi cu mang pubkey cu khong bao gio nhan duoc cap nhat ky boi
 * khoa moi nua, phai cai .msi moi bang tay. Pubkey trong config la
 * dang base64 cua toan bo noi dung file .pub (bat dau
 * "dW50cnVzdGVk...") — Tauri base64-decode pubkey truoc khi dung,
 * nen van ban tho 2 dong se loi "failed to decode pubkey: Invalid
 * symbol 32, offset 9" (release job #46619241943, 01/12/2026).
 * Giu khoa rieng nhu chung thu code signing (xem
 * docs/release-flow.md muc 1).
 */

const here = dirname(fileURLToPath(import.meta.url));
const desktopDir = join(here, "..");
const tauriDir = join(desktopDir, "src-tauri");

const EXPECTED_ENDPOINT =
  "https://github.com/hungtqno1/trading-tool/releases/latest/download/latest.json";
const PUBKEY_PLACEHOLDER = "PLACEHOLDER-CHUA-CO-KHOA-KY";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readJsonFile(path: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(path, "utf-8"));
  if (!isRecord(parsed)) {
    throw new Error(`File JSON khong phai object: ${path}`);
  }
  return parsed;
}

function requiredString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Thieu chuoi khong rong: ${key}`);
  }
  return value;
}

function updaterConfig(): Record<string, unknown> {
  const conf = readJsonFile(join(tauriDir, "tauri.conf.json"));
  const plugins = conf["plugins"];
  if (!isRecord(plugins)) throw new Error("Thieu muc plugins trong tauri.conf.json");
  const updater = plugins["updater"];
  if (!isRecord(updater)) throw new Error("Thieu muc plugins.updater trong tauri.conf.json");
  return updater;
}

describe("cau hinh updater (FR-21)", () => {
  it("endpoint duy nhat la latest.json cua GitHub Releases, dialog tat (UI tu lam)", () => {
    const updater = updaterConfig();
    expect(updater["endpoints"]).toEqual([EXPECTED_ENDPOINT]);
    expect(updater["dialog"]).toBe(false);
  });

  it("pubkey la khoa minisign that o dang base64 — updater san sang end-to-end (ADR-0023)", () => {
    const updater = updaterConfig();
    const pubkey = String(updater["pubkey"] ?? "");
    // Khong con placeholder: ai doi lai placeholder thi test nay do.
    expect(pubkey).not.toBe(PUBKEY_PLACEHOLDER);
    // Tauri base64-decode pubkey truoc khi dung (release job #46619241943
    // loi "Invalid symbol 32, offset 9" vi pubkey cu la van ban tho 2 dong
    // co dau cach o offset 9). Pubkey phai la mot chuoi base64 duy nhat,
    // khong khoang trang/xuong dong, giai ma ra dung khoi minisign 2 dong.
    expect(pubkey).not.toMatch(/\s/);
    expect(pubkey.startsWith("dW50cnVzdGVk")).toBe(true);
    const decoded = Buffer.from(pubkey, "base64").toString("utf-8");
    // Ghim key ID (follow-up Low tu QC PR #6): khoa sai nhung dung dinh
    // dang se khong qua duoc test nay.
    expect(decoded).toContain("untrusted comment: minisign public key: A6313D0EB70F5595");
    expect(decoded).toContain("RWSVVQ+3Dj0xpnBgrmNZyAUmu3Q6q2eWIknhUHtmJxwL1kG3L6hMmRLC");
  });

  it("endpoint trong updater.ts khop tauri.conf.json (mot nguon su that)", () => {
    const updater = updaterConfig();
    const endpoints = updater["endpoints"];
    if (!Array.isArray(endpoints) || typeof endpoints[0] !== "string") {
      throw new Error("plugins.updater.endpoints phai la mang chuoi");
    }
    const src = readFileSync(join(desktopDir, "src", "updater", "updater.ts"), "utf-8");
    expect(src).toContain(`"${endpoints[0]}"`);
  });

  it("APP_VERSION trong updater.ts khop version trong tauri.conf.json", () => {
    const conf = readJsonFile(join(tauriDir, "tauri.conf.json"));
    const version = requiredString(conf, "version");
    const src = readFileSync(join(desktopDir, "src", "updater", "updater.ts"), "utf-8");
    const match = /export const APP_VERSION = "([^"]+)"/.exec(src);
    if (match === null || match[1] === undefined) {
      throw new Error("Khong doc duoc APP_VERSION trong updater.ts");
    }
    expect(match[1]).toBe(version);
  });

  it("Cargo.toml co dependency tauri-plugin-updater", () => {
    const cargo = readFileSync(join(tauriDir, "Cargo.toml"), "utf-8");
    expect(cargo).toContain('tauri-plugin-updater = "2"');
  });

  it("main.rs dang ky plugin updater", () => {
    const main = readFileSync(join(tauriDir, "src", "main.rs"), "utf-8");
    expect(main).toContain("tauri_plugin_updater::Builder::new().build()");
  });

  it("capabilities cho phep frontend goi updater", () => {
    const caps = readJsonFile(join(tauriDir, "capabilities", "default.json"));
    const permissions = caps["permissions"];
    if (!Array.isArray(permissions)) {
      throw new Error("capabilities/default.json thieu permissions");
    }
    expect(permissions).toContain("updater:default");
  });

  it("apps/desktop/package.json co @tauri-apps/plugin-updater + @goldpulse/updater", () => {
    const pkg = readJsonFile(join(desktopDir, "package.json"));
    const deps = pkg["dependencies"];
    if (!isRecord(deps)) throw new Error("Thieu dependencies trong apps/desktop/package.json");
    expect(deps["@tauri-apps/plugin-updater"]).toBe("^2.14.1");
    expect(deps["@goldpulse/updater"]).toBe("workspace:*");
  });
});
