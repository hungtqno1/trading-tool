#!/usr/bin/env node
/**
 * Công cụ phát hành license đã ký — LIC-HARD lát 1 (ADR-0058, D-LIC-07).
 *
 * CHỈ FOUNDER CHẠY, trên máy của Founder, bằng Node (không ship trong app).
 *
 * Luồng: Founder xác nhận đã thu tiền → khách gửi mã máy (Cài đặt →
 * "Mã máy của bạn", nút Sao chép) → chạy script này → gửi chuỗi license
 * đã ký cho khách (email/chat) → khách dán vào Cài đặt → Pro/VIP mở.
 *
 * BẢO MẬT — ĐỌC KỸ:
 * - Script KHÔNG chứa secret. Khóa riêng đọc từ biến môi trường
 *   GOLDPULSE_LICENSING_PRIVATE_KEY (base64url của 32-byte seed) hoặc
 *   file ngoài repo qua --key-file (nội dung là seed base64url, hoặc
 *   JSON JWK {"kty":"OKP","crv":"Ed25519","d":"<seed>","x":"<pub>"}).
 *   Không thấy khóa riêng → script TỪ CHỐI chạy (không dùng secret
 *   mặc định, không sinh khóa lặng lẽ).
 * - Khóa riêng là file trên máy Founder + backup mã hóa — KHÔNG vào
 *   repo, KHÔNG vào chat. Sổ đăng ký (licenses-registry.json) cũng
 *   nằm ngoài repo (mặc định ở thư mục hiện tại khi chạy).
 * - Kỳ hạn lát 1 TỐI ĐA 90 NGÀY (§3.1): dù khách mua năm thì phát
 *   license 90 ngày và gia hạn bằng license mới (trần thu hồi mềm).
 *   Script từ chối kỳ hạn > 90 ngày. Không có lifetime.
 * - Lát 1 KHÔNG có thu hồi thật — chỉ hết hạn + không gia hạn.
 *   Đừng hứa với khách là thu hồi được ngay.
 * - Key ngắn (GP-EX-/GP-PF-/GP-VIP-) chỉ là mã định danh + chống gõ
 *   sai (checksum giữ nguyên thuật toán GD7); quyền nằm trong license
 *   đã ký. Sổ đăng ký chỉ lưu keyHash (SHA-256 của key ngắn), KHÔNG
 *   lưu key thô.
 *
 * Cách dùng:
 *   node scripts/licensing/issue-license.mjs --gen-key
 *     Sinh cặp khóa mới (in seed riêng + public key để nhúng vào app).
 *   node scripts/licensing/issue-license.mjs \
 *     --plan pro-execution --term-days 90 \
 *     --machine <64 ký tự hex> [--key GP-EX-...] [--customer "Tên"] \
 *     [--kid lic-2026-01] [--registry ./licenses-registry.json]
 *     [--key-file ~/goldpulse-license-seed.txt]
 *
 * Script export các hàm thuần để test có thể import mà không chạy CLI
 * (chỉ chạy main() khi được gọi trực tiếp bằng node).
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Kỳ hạn tối đa ở lát 1: 90 ngày (thiết kế §3.1). */
export const MAX_TERM_DAYS_SLICE_1 = 90;
/** kid mặc định của khóa Founder thế hệ đầu. */
export const DEFAULT_KID = "lic-2026-01";
/** Tên biến môi trường chứa seed khóa riêng (base64url, 32 byte). */
export const PRIVATE_KEY_ENV = "GOLDPULSE_LICENSING_PRIVATE_KEY";

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const CHECKSUM_MOD = 36 ** 4; // 1.679.616 — vừa đủ 4 ký tự base36

/** Checksum key ngắn — GIỮ NGUYÊN thuật toán GD7 (packages/licensing/src/key.ts). */
export function checksumOf(payload8) {
  let value = 0;
  for (let i = 0; i < payload8.length; i += 1) {
    const code = payload8.charCodeAt(i);
    value = (value + (i + 1) * code) % CHECKSUM_MOD;
  }
  let out = "";
  let rest = value;
  for (let i = 0; i < 4; i += 1) {
    out = ALPHABET[rest % 36] + out;
    rest = Math.floor(rest / 36);
  }
  return out;
}

const PLAN_TAGS = {
  "pro-execution": "EX",
  "pro-full": "PF",
  vip: "VIP",
};

/** Sinh key ngắn từ tầng + serial 8 ký tự (validate định dạng). */
export function makeShortKey(plan, serial8) {
  const tag = PLAN_TAGS[plan];
  if (tag === undefined)
    throw new Error(`Tầng không hợp lệ: ${plan} (cần pro-execution, pro-full hoặc vip).`);
  const clean = String(serial8).trim().toUpperCase();
  if (!/^[0-9A-Z]{8}$/.test(clean)) {
    throw new Error("Serial phải đúng 8 ký tự chữ/số (0-9A-Z).");
  }
  return `GP-${tag}-${clean.slice(0, 4)}-${clean.slice(4)}-${checksumOf(clean)}`;
}

/** Serial ngẫu nhiên 8 ký tự base36 (không gian 36^8 ≈ 2,8 nghìn tỷ). */
export function randomSerial8() {
  let out = "";
  for (let i = 0; i < 8; i += 1) out += ALPHABET[crypto.randomInt(0, 36)];
  return out;
}

/** SHA-256 hex của text (dùng cho keyHash + mã máy kiểm tra). */
export function sha256Hex(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * Payload canonical — thứ tự field CỐ ĐỊNH, PHẢI KHỚP BẢN TYPESCRIPT
 * (packages/licensing/src/signedLicense.ts — canonicalLicensePayload)
 * byte-for-byte, nếu không chữ ký sẽ không verify được trong app.
 */
export function canonicalLicensePayload(p) {
  return (
    `{"v":${p.v},"kid":${JSON.stringify(p.kid)},` +
    `"keyHash":${JSON.stringify(p.keyHash)},` +
    `"plan":${JSON.stringify(p.plan)},"exp":${p.exp},` +
    `"mid":${p.mid === null ? "null" : JSON.stringify(p.mid)},` +
    `"iat":${p.iat},"maxMachines":${p.maxMachines}}`
  );
}

// PKCS#8 DER template cho Ed25519 (RFC 8410): 16 byte prefix cố định + 32 byte seed.
const PKCS8_PREFIX_HEX = "302e020100300506032b657004220420";

/** Khóa riêng Node từ seed base64url (32 byte). */
export function privateKeyFromSeed(seedB64Url) {
  const seed = Buffer.from(String(seedB64Url).trim(), "base64url");
  if (seed.length !== 32) {
    throw new Error("Khóa riêng phải là 32 byte (base64url, 44 ký tự).");
  }
  const der = Buffer.concat([Buffer.from(PKCS8_PREFIX_HEX, "hex"), seed]);
  return crypto.createPrivateKey({ key: der, format: "der", type: "pkcs8" });
}

/** Public key thô base64url (32 byte) từ khóa riêng. */
export function publicKeyB64UrlFromPrivate(privateKey) {
  const pub = crypto.createPublicKey(privateKey);
  const raw = pub.export({ type: "spki", format: "der" }).subarray(-32);
  return Buffer.from(raw).toString("base64url");
}

/** Sinh seed ngẫu nhiên mới (base64url, 32 byte). */
export function generateSeed() {
  return crypto.randomBytes(32).toString("base64url");
}

/** Ký payload → { token, canonical }. */
export function signLicense(payload, privateKey) {
  const canonical = canonicalLicensePayload(payload);
  const sig = crypto.sign(null, Buffer.from(canonical, "utf8"), privateKey);
  const token =
    Buffer.from(canonical, "utf8").toString("base64url") + "." + sig.toString("base64url");
  return { token, canonical };
}

/** Đọc seed khóa riêng: biến môi trường trước, rồi --key-file. */
export function loadPrivateSeed(argv) {
  const fromEnv = process.env[PRIVATE_KEY_ENV];
  if (fromEnv !== undefined && fromEnv.trim() !== "") return fromEnv.trim();
  const keyFile = argv["key-file"];
  if (typeof keyFile === "string" && keyFile !== "") {
    const raw = fs.readFileSync(keyFile, "utf8").trim();
    if (raw === "") throw new Error(`File khóa riêng trống: ${keyFile}`);
    try {
      const jwk = JSON.parse(raw);
      if (typeof jwk === "object" && jwk !== null && typeof jwk.d === "string") {
        return jwk.d.trim();
      }
    } catch {
      // Không phải JSON — coi như seed base64url thô.
    }
    return raw;
  }
  throw new Error(
    `Không tìm thấy khóa riêng. Đặt biến môi trường ${PRIVATE_KEY_ENV} ` +
      `hoặc truyền --key-file <đường dẫn file seed ngoài repo>. ` +
      `Chưa có khóa thì chạy --gen-key để sinh cặp khóa mới.`,
  );
}

function parseArgs(args) {
  const out = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--gen-key" || arg === "--help" || arg === "-h") {
      out[arg.slice(2)] = true;
      continue;
    }
    if (arg.startsWith("--")) {
      const name = arg.slice(2);
      const value = args[i + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new Error(`Thiếu giá trị cho ${arg}.`);
      }
      out[name] = value;
      i += 1;
      continue;
    }
    throw new Error(`Tham số không hiểu: ${arg} (xem --help).`);
  }
  return out;
}

function printHelp() {
  console.log(`Công cụ phát hành license đã ký — LIC-HARD lát 1 (xem scripts/licensing/README.md).

Cách dùng:
  node scripts/licensing/issue-license.mjs --gen-key
  node scripts/licensing/issue-license.mjs --plan <pro-execution|pro-full|vip> \\
      --term-days <1..90> --machine <64 ký tự hex> [--key GP-...] \\
      [--customer "Tên/email"] [--kid lic-2026-01] \\
      [--registry ./licenses-registry.json] [--key-file <file seed>]

Khóa riêng: biến môi trường ${PRIVATE_KEY_ENV} hoặc --key-file (file ngoài repo).
Kỳ hạn lát 1 tối đa ${MAX_TERM_DAYS_SLICE_1} ngày (mua năm thì phát 90 ngày rồi gia hạn bằng license mới).`);
}

function fail(message) {
  console.error(`Lỗi: ${message}`);
  process.exit(1);
}

function shortMachineCode(machineHash) {
  const head = machineHash.slice(0, 8).toUpperCase();
  return `${head.slice(0, 4)}-${head.slice(4)}`;
}

function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
    return;
  }
  if (args.help === true) {
    printHelp();
    return;
  }

  if (args["gen-key"] === true) {
    const seed = generateSeed();
    const privateKey = privateKeyFromSeed(seed);
    const pub = publicKeyB64UrlFromPrivate(privateKey);
    console.log("Cặp khóa Ed25519 mới (CHỈ HIỆN 1 LẦN — lưu ngay, không gửi qua chat):");
    console.log(`  Seed khóa riêng (base64url, 32 byte): ${seed}`);
    console.log(`  Public key (base64url, nhúng vào app): ${pub}`);
    console.log(
      "  1. Lưu seed vào file ngoài repo (vd. ~/goldpulse-license-seed.txt) + backup mã hóa.",
    );
    console.log(
      "  2. Thay PLACEHOLDER trong packages/licensing/src/signedLicense.ts " +
        "(EMBEDDED_PUBLIC_KEYS, kid lic-2026-01) bằng public key trên, TRƯỚC khi bán Pro lần đầu.",
    );
    console.log("  3. Khi phát hành: đặt biến môi trường GOLDPULSE_LICENSING_PRIVATE_KEY=<seed>.");
    return;
  }

  const plan = args.plan;
  if (plan !== "pro-execution" && plan !== "pro-full" && plan !== "vip") {
    fail("--plan phải là pro-execution, pro-full hoặc vip.");
    return;
  }
  const termDays = Number(args["term-days"]);
  if (!Number.isInteger(termDays) || termDays < 1) {
    fail("--term-days phải là số ngày nguyên, từ 1 trở lên (tháng = 30, lát 1 tối đa 90).");
    return;
  }
  if (termDays > MAX_TERM_DAYS_SLICE_1) {
    fail(
      `Kỳ hạn lát 1 tối đa ${MAX_TERM_DAYS_SLICE_1} ngày — khách mua năm thì phát license ` +
        `${MAX_TERM_DAYS_SLICE_1} ngày rồi gia hạn bằng license mới (trần thu hồi mềm, thiết kế §3.1).`,
    );
    return;
  }
  const machineRaw = args.machine;
  if (typeof machineRaw !== "string" || !/^[0-9a-fA-F]{64}$/.test(machineRaw)) {
    fail(
      "--machine phải là mã máy đầy đủ (64 ký tự hex) — khách sao chép bằng nút 'Sao chép mã máy' trong Cài đặt.",
    );
    return;
  }
  const machineHash = machineRaw.toLowerCase();
  const kid = typeof args.kid === "string" && args.kid !== "" ? args.kid : DEFAULT_KID;
  const customer = typeof args.customer === "string" ? args.customer : "";
  const registryPath =
    typeof args.registry === "string" && args.registry !== ""
      ? args.registry
      : path.resolve(process.cwd(), "licenses-registry.json");

  let shortKey;
  try {
    if (typeof args.key === "string" && args.key !== "") {
      const given = args.key.trim().toUpperCase();
      const match = /^GP-(EX|PF|VIP)-([0-9A-Z]{4})-([0-9A-Z]{4})-([0-9A-Z]{4})$/.exec(given);
      if (match === null) fail("--key không đúng định dạng GP-EX-/GP-PF-/GP-VIP-XXXX-XXXX-CCCC.");
      const tag = PLAN_TAGS[plan];
      if (match[1] !== tag) {
        fail(`--key thuộc tầng ${match[1]} nhưng --plan là ${plan} — key và tầng phải khớp.`);
      }
      const payload8 = `${match[2] ?? ""}${match[3] ?? ""}`;
      if (checksumOf(payload8) !== (match[4] ?? "")) {
        fail("--key sai checksum — kiểm tra lại từng ký tự.");
      }
      shortKey = given;
    } else {
      shortKey = makeShortKey(plan, randomSerial8());
    }
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
    return;
  }

  let seed;
  try {
    seed = loadPrivateSeed(args);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
    return;
  }
  let privateKey;
  try {
    privateKey = privateKeyFromSeed(seed);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
    return;
  }

  const nowMs = Date.now();
  const payload = {
    v: 2,
    kid,
    keyHash: sha256Hex(shortKey),
    plan,
    exp: nowMs + termDays * 24 * 60 * 60 * 1000,
    mid: machineHash,
    iat: nowMs,
    maxMachines: plan === "vip" ? 3 : 2,
  };
  const { token } = signLicense(payload, privateKey);

  // Sổ đăng ký local (nguồn thật trước khi có máy chủ, lát 2 import lên).
  // Chỉ lưu keyHash — KHÔNG lưu key thô.
  let registry = [];
  if (fs.existsSync(registryPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(registryPath, "utf8"));
      if (!Array.isArray(parsed)) throw new Error("không phải mảng JSON");
      registry = parsed;
    } catch {
      fail(`Sổ đăng ký hỏng (không đọc được JSON): ${registryPath}`);
      return;
    }
  }
  if (
    registry.some(
      (entry) => entry !== null && typeof entry === "object" && entry.keyHash === payload.keyHash,
    )
  ) {
    fail("Key này đã phát hành rồi (keyHash đã có trong sổ đăng ký) — phát hành key mới.");
    return;
  }
  registry.push({
    keyHash: payload.keyHash,
    plan,
    exp: payload.exp,
    mid: machineHash,
    kid,
    customer,
    issuedAtMs: nowMs,
  });
  try {
    fs.writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`, "utf8");
  } catch (error) {
    fail(
      `Không ghi được sổ đăng ký ${registryPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return;
  }
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(scriptDir, "..", "..");
  if (path.resolve(registryPath).startsWith(repoRoot + path.sep)) {
    console.error(
      "CẢNH BÁO: sổ đăng ký đang nằm TRONG repo — chuyển ra ngoài repo " +
        "(vd. --registry ~/licenses-registry.json) để không commit nhầm.",
    );
  }

  console.log(`Đã phát hành license (kid ${kid}):`);
  console.log(`  Key ngắn: ${shortKey}`);
  console.log(
    `  Gói: ${plan} — hết hạn ${new Date(payload.exp).toISOString().slice(0, 10)} (${termDays} ngày)`,
  );
  console.log(`  Mã máy: ${shortMachineCode(machineHash)} (giới hạn ${payload.maxMachines} máy)`);
  if (customer !== "") console.log(`  Khách: ${customer}`);
  console.log(`  Sổ đăng ký: ${registryPath}`);
  console.log("  Gửi chuỗi license dưới đây cho khách (dán vào Cài đặt → Gói & License):");
  console.log(`LICENSE_TOKEN=${token}`);
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main(process.argv.slice(2));
}
