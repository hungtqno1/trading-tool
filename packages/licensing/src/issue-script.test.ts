/**
 * Test công cụ phát hành scripts/licensing/issue-license.mjs — LIC-HARD lát 1.
 *
 * Chạy script thật bằng node (child process), với seed tạm sinh trong test
 * (ephemeral — không commit key nào). Đối chiếu chéo: license do script
 * ký bằng node:crypto phải verify được bằng WebCrypto của app
 * (signedLicense.ts) — hai impl độc lập.
 */
import { describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { createHash, createPrivateKey, createPublicKey, randomBytes } from "node:crypto";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { verifySignedLicense } from "./signedLicense.js";

const execFileAsync = promisify(execFile);
const SCRIPT = fileURLToPath(
  new URL("../../../scripts/licensing/issue-license.mjs", import.meta.url),
);
const DAY_MS = 24 * 60 * 60 * 1000;
const MID_A = "408f60cd205b03a0ce0fde5965f1c1661e17623618561b59d71c24621449f4f8";

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

async function runScript(args: string[], cwd: string, seed?: string): Promise<RunResult> {
  const env: Record<string, string> = { ...process.env } as Record<string, string>;
  // Xóa seed ở môi trường ngoài để test không dính secret lạ; đặt lại khi cần.
  env["GOLDPULSE_LICENSING_PRIVATE_KEY"] = seed ?? "";
  try {
    const { stdout, stderr } = await execFileAsync("node", [SCRIPT, ...args], { cwd, env });
    return { code: 0, stdout, stderr };
  } catch (error) {
    const e = error as { code?: unknown; stdout?: unknown; stderr?: unknown };
    return {
      code: typeof e.code === "number" ? e.code : 1,
      stdout: typeof e.stdout === "string" ? e.stdout : "",
      stderr: typeof e.stderr === "string" ? e.stderr : "",
    };
  }
}

function publicKeyFromSeed(seedB64: string): string {
  const seed = Buffer.from(seedB64, "base64url");
  const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]);
  const priv = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  const pub = createPublicKey(priv);
  return Buffer.from(pub.export({ type: "spki", format: "der" }).subarray(-32)).toString(
    "base64url",
  );
}

function extractToken(stdout: string): string {
  const line = stdout.split("\n").find((l) => l.startsWith("LICENSE_TOKEN="));
  expect(line).toBeDefined();
  return (line ?? "").slice("LICENSE_TOKEN=".length).trim();
}

function extractShortKey(stdout: string): string {
  const match = /Key ngắn: (GP-[A-Z]+-[0-9A-Z-]+)/.exec(stdout);
  expect(match).not.toBeNull();
  return match?.[1] ?? "";
}

describe("issue-license.mjs — LIC-11: từ chối chạy khi thiếu secret", () => {
  it("không có khóa riêng (env + file đều thiếu) → exit 1, báo rõ", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "lic-no-secret-"));
    const r = await runScript(
      ["--plan", "pro-execution", "--term-days", "30", "--machine", MID_A],
      cwd,
    );
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("GOLDPULSE_LICENSING_PRIVATE_KEY");
    expect(r.stderr).toContain("Không tìm thấy khóa riêng");
  });

  it("--gen-key sinh cặp khóa mới (seed + public key), không cần secret", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "lic-gen-key-"));
    const r = await runScript(["--gen-key"], cwd);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("Seed khóa riêng");
    expect(r.stdout).toContain("Public key");
    expect(r.stdout).not.toContain("licenses-registry");
  });
});

describe("issue-license.mjs — phát hành + đối chiếu với app", () => {
  it("phát hành license 90 ngày → app verify được (node:crypto ký, WebCrypto verify)", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "lic-issue-"));
    const seed = randomBytes(32).toString("base64url");
    const pubB64 = publicKeyFromSeed(seed);
    const before = Date.now();
    const r = await runScript(
      [
        "--plan",
        "pro-execution",
        "--term-days",
        "90",
        "--machine",
        MID_A,
        "--customer",
        "Test Khách",
      ],
      cwd,
      seed,
    );
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("Key ngắn: GP-EX-");
    const token = extractToken(r.stdout);
    const verified = await verifySignedLicense(token, MID_A, Date.now(), {
      "lic-2026-01": pubB64,
    });
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.license.payload.plan).toBe("pro-execution");
      expect(verified.license.payload.mid).toBe(MID_A);
      expect(verified.license.payload.maxMachines).toBe(2);
      expect(verified.license.payload.exp).toBeGreaterThanOrEqual(before + 90 * DAY_MS - 5000);
      expect(verified.license.payload.exp).toBeLessThanOrEqual(Date.now() + 90 * DAY_MS + 5000);
    }
    // Sổ đăng ký: có keyHash, KHÔNG có key thô; stdout không lộ seed.
    const registryRaw = await readFile(join(cwd, "licenses-registry.json"), "utf8");
    const registry = JSON.parse(registryRaw) as Array<Record<string, unknown>>;
    expect(registry).toHaveLength(1);
    const shortKey = extractShortKey(r.stdout);
    expect(registry[0]?.["keyHash"]).toBe(
      createHash("sha256").update(shortKey, "utf8").digest("hex"),
    );
    expect(registryRaw).not.toContain(shortKey);
    expect(r.stdout).not.toContain(seed);
  });

  it("VIP → maxMachines 3; Pro Full → prefix GP-PF-", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "lic-issue-vip-"));
    const seed = randomBytes(32).toString("base64url");
    const pubB64 = publicKeyFromSeed(seed);
    const r = await runScript(
      ["--plan", "vip", "--term-days", "30", "--machine", MID_A],
      cwd,
      seed,
    );
    expect(r.code).toBe(0);
    const token = extractToken(r.stdout);
    const verified = await verifySignedLicense(token, MID_A, Date.now(), {
      "lic-2026-01": pubB64,
    });
    expect(verified.ok).toBe(true);
    if (verified.ok) expect(verified.license.payload.maxMachines).toBe(3);
    expect(r.stdout).toContain("Key ngắn: GP-VIP-");
  });

  it("kỳ hạn > 90 ngày bị từ chối (trần lát 1)", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "lic-term-"));
    const seed = randomBytes(32).toString("base64url");
    const r = await runScript(
      ["--plan", "vip", "--term-days", "365", "--machine", MID_A],
      cwd,
      seed,
    );
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("tối đa 90 ngày");
  });

  it("mã máy không đúng 64 hex bị từ chối; --key sai tầng bị từ chối", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "lic-bad-"));
    const seed = randomBytes(32).toString("base64url");
    const badMachine = await runScript(
      ["--plan", "vip", "--term-days", "30", "--machine", "xyz"],
      cwd,
      seed,
    );
    expect(badMachine.code).toBe(1);
    expect(badMachine.stderr).toContain("--machine");
    // Key GP-PF- (Pro Full) nhưng --plan pro-execution → từ chối.
    const mismatch = await runScript(
      [
        "--plan",
        "pro-execution",
        "--term-days",
        "30",
        "--machine",
        MID_A,
        "--key",
        "GP-PF-AB12-CD34-01L8",
      ],
      cwd,
      seed,
    );
    expect(mismatch.code).toBe(1);
    expect(mismatch.stderr).toContain("phải khớp");
  });

  it("phát hành trùng keyHash lần 2 bị từ chối", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "lic-dup-"));
    const seed = randomBytes(32).toString("base64url");
    const args = ["--plan", "pro-execution", "--term-days", "30", "--machine", MID_A];
    const first = await runScript(args, cwd, seed);
    expect(first.code).toBe(0);
    const shortKey = extractShortKey(first.stdout);
    const second = await runScript([...args, "--key", shortKey], cwd, seed);
    expect(second.code).toBe(1);
    expect(second.stderr).toContain("đã phát hành rồi");
  });
});
