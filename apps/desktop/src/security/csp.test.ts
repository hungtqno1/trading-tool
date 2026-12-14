/**
 * Test CSP allowlist — HOTFIX CSP/Settings (ADR-0029).
 *
 * Loi goc: tauri.conf.json khong co connect-src nen WebView2 chan moi
 * fetch/WebSocket ra origin ngoai; unit test Node khong ap CSP nen CI
 * khong bat duoc. Test nay doc thang tauri.conf.json that va assert:
 *  (1) connect-src ton tai, du origin, khong thua origin;
 *  (2) default-src / style-src khong doi;
 *  (3) moi host ma code that (providers / market-context / app) fetch
 *      deu nam trong connect-src — them provider moi ma quen them CSP
 *      se fail test nay truoc khi len may nguoi dung.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const TAURI_CONF = join(REPO_ROOT, "apps", "desktop", "src-tauri", "tauri.conf.json");

/** Toan bo origin duoc phep — doi chieu voi code that, xem ADR-0029 §1. */
const EXPECTED_ORIGINS: readonly string[] = [
  "https://api.twelvedata.com",
  "wss://ws.twelvedata.com",
  "https://quote.alltick.co",
  "wss://quote.alltick.co",
  "https://api-fxpractice.oanda.com",
  "https://stream-fxpractice.oanda.com",
  "https://api-fxtrade.oanda.com",
  "https://stream-fxtrade.oanda.com",
  "https://api.marketaux.com",
  "https://api.stlouisfed.org",
  "https://goldapi.dev",
  "https://api.coingecko.com",
  "https://api.telegram.org",
  "https://data-api.binance.vision",
  "wss://data-stream.binance.vision",
  "https://fapi.binance.com",
  "https://api.frankfurter.dev",
  "https://api.fxmacrodata.com",
];

/** Host khong di qua webview fetch (khong can co trong connect-src). */
const EXCLUDED_HOSTS: readonly string[] = [
  "example.com", // placeholder trong test/mock
  "example.test", // placeholder trong test/mock
  "localhost", // devUrl
  "github.com", // updater: plugin Rust doc, khong phai fetch cua webview
  // V11-3b: link dang ky key mo o trinh duyet ngoai (target="_blank") —
  // dieu huong top-level, khong phai fetch/WebSocket cua webview nen
  // connect-src khong ap dung. Khong them vao CSP de khoi mo rong allowlist.
  "twelvedata.com",
  "alltick.co",
  "marketaux.com",
  "fred.stlouisfed.org",
  "www.coingecko.com",
  "t.me",
];

function readCsp(): string {
  const raw = JSON.parse(readFileSync(TAURI_CONF, "utf-8")) as {
    app?: { security?: { csp?: string } };
  };
  const csp = raw.app?.security?.csp;
  expect(typeof csp).toBe("string");
  return csp as string;
}

function connectSrcOrigins(csp: string): string[] {
  const match = /(?:^|;)\s*connect-src\s+([^;]*)/.exec(csp);
  expect(match, "thieu connect-src trong CSP").not.toBeNull();
  const group = (match as RegExpExecArray)[1];
  if (group === undefined) throw new Error("connect-src rong");
  return group
    .trim()
    .split(/\s+/)
    .filter((t) => t !== "" && t !== "'self'");
}

function listTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules") listTsFiles(full, out);
    } else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".test.ts")) {
      out.push(full);
    }
  }
  return out;
}

describe("CSP allowlist (hotfix CSP/Settings)", () => {
  it("co connect-src, du origin, khong thua origin", () => {
    const csp = readCsp();
    const origins = connectSrcOrigins(csp);
    expect([...origins].sort()).toEqual([...EXPECTED_ORIGINS].sort());
  });

  it("default-src va style-src giu nguyen nhu cu", () => {
    const csp = readCsp();
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
  });

  it("khong co wildcard, khong co origin test hay stream.binance.com", () => {
    const csp = readCsp();
    expect(csp).not.toContain("*");
    expect(csp).not.toContain("stream.binance.com");
    expect(csp).not.toContain("example.com");
    expect(csp).not.toContain("example.test");
  });

  it("moi host code that fetch deu nam trong connect-src", () => {
    const csp = readCsp();
    const allowedHosts = new Set(
      connectSrcOrigins(csp).map((o) => o.replace(/^(https|wss):\/\//, "")),
    );
    const codeDirs = [
      join(REPO_ROOT, "packages", "providers", "src"),
      join(REPO_ROOT, "packages", "market-context", "src"),
      join(REPO_ROOT, "apps", "desktop", "src"),
    ];
    const hosts = new Set<string>();
    for (const dir of codeDirs) {
      for (const file of listTsFiles(dir)) {
        const text = readFileSync(file, "utf-8");
        for (const m of text.matchAll(/(?:https|wss):\/\/([A-Za-z0-9.-]+)/g)) {
          const host = m[1];
          if (host !== undefined) hosts.add(host);
        }
      }
    }
    expect(hosts.size).toBeGreaterThan(0);
    for (const host of [...hosts].sort()) {
      if (EXCLUDED_HOSTS.includes(host)) continue;
      expect(
        allowedHosts.has(host),
        `code fetch toi ${host} nhung host nay khong co trong connect-src`,
      ).toBe(true);
    }
  });
});
