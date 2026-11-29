import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Khoa cau hinh dong goi (NFR-09, GĐ6 nhom A — ADR-0022).
 * Dam bao .msi duy nhat, icon day du, version nhat quan giua 4 noi,
 * de mot thay doi vo tinh khong pha vo bo cai truoc khi CI Windows chay.
 * Test chi doc file cau hinh, khong import React/Tauri, chay duoc tren VM.
 */

const here = dirname(fileURLToPath(import.meta.url));
const desktopDir = join(here, "..");
const tauriDir = join(desktopDir, "src-tauri");
const repoRoot = join(desktopDir, "..", "..");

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

function readCargoVersion(): string {
  const text = readFileSync(join(tauriDir, "Cargo.toml"), "utf-8");
  const match = /^version\s*=\s*"([^"]+)"/m.exec(text);
  if (match === null || match[1] === undefined) {
    throw new Error("Khong doc duoc version trong Cargo.toml");
  }
  return match[1];
}

describe("cau hinh dong goi (NFR-09)", () => {
  it("chi dong goi mot file .msi, bundle dang bat", () => {
    const conf = readJsonFile(join(tauriDir, "tauri.conf.json"));
    const bundle = conf["bundle"];
    if (!isRecord(bundle)) {
      throw new Error("Thieu muc bundle trong tauri.conf.json");
    }
    expect(bundle["active"]).toBe(true);
    const targets: unknown = bundle["targets"];
    expect(targets).toEqual(["msi"]);
    expect(requiredString(bundle, "category")).toBe("Finance");
    expect(requiredString(conf, "productName")).toBe("GoldPulse Desktop");
    expect(requiredString(conf, "identifier")).toBe("com.goldpulse.desktop");
  });

  it("moi icon khai bao trong bundle deu co file that (gom icon.ico cho Windows)", () => {
    const conf = readJsonFile(join(tauriDir, "tauri.conf.json"));
    const bundle = conf["bundle"];
    if (!isRecord(bundle)) {
      throw new Error("Thieu muc bundle trong tauri.conf.json");
    }
    const icons: unknown = bundle["icon"];
    if (!Array.isArray(icons)) {
      throw new Error("bundle.icon phai la mang");
    }
    expect(icons.length).toBeGreaterThan(0);
    expect(icons).toContain("icons/icon.ico");
    for (const icon of icons) {
      if (typeof icon !== "string") {
        throw new Error("Ten icon phai la chuoi");
      }
      expect(existsSync(join(tauriDir, icon))).toBe(true);
    }
  });

  it("version nhat quan o 4 noi: tauri.conf.json, Cargo.toml, package.json goc va desktop", () => {
    const conf = readJsonFile(join(tauriDir, "tauri.conf.json"));
    const tauriVersion = requiredString(conf, "version");
    const cargoVersion = readCargoVersion();
    const rootVersion = requiredString(readJsonFile(join(repoRoot, "package.json")), "version");
    const desktopVersion = requiredString(
      readJsonFile(join(desktopDir, "package.json")),
      "version",
    );
    expect(cargoVersion).toBe(tauriVersion);
    expect(rootVersion).toBe(tauriVersion);
    expect(desktopVersion).toBe(tauriVersion);
  });
});
