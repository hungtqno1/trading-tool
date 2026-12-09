/**
 * Test license đã ký Ed25519 — LIC-HARD lát 1 (§8: LIC-01, LIC-03..06, LIC-15).
 *
 * Vector kiểm thử CỐ ĐỊNH (deterministic, không commit secret):
 * - Cặp khóa sinh từ seed = SHA-256("goldpulse-lic-hard-test-vector-v1")
 *   (hằng chuỗi công khai — "khóa riêng" này suy ra được từ hằng số nên
 *   KHÔNG PHẢI secret; không bao giờ dùng cho license thật).
 * - Payload cố định: key GP-EX-AB12-CD34-01L8, plan pro-execution,
 *   exp 2027-06-01, mid = SHA-256("test-machine-a").
 * - Chuỗi canonical kỳ vọng được ghi literal để ghim định dạng.
 * - Chữ ký do node:crypto ký, app verify bằng WebCrypto — hai impl độc
 *   lập đối chiếu nhau (không tự ký tự verify bằng cùng một code).
 */
import { describe, expect, it } from "vitest";
import { createHash, createPrivateKey, createPublicKey, sign as nodeSign } from "node:crypto";
import {
  activateSignedLicense,
  base64UrlDecode,
  base64UrlEncode,
  canonicalLicensePayload,
  EMBEDDED_PUBLIC_KEYS,
  FOUNDER_KEY_ID,
  isPlaceholderPublicKey,
  parseSignedLicenseToken,
  PLACEHOLDER_PUBLIC_KEY_B64URL,
  verifySignedLicense,
  type EmbeddedPublicKeys,
  type SignedLicensePayload,
} from "./signedLicense.js";
import { effectivePlan, normalizeLicense, type LicenseState } from "./entitlement.js";

const NOW = Date.parse("2026-12-08T09:00:00+07:00");
const DAY = 24 * 60 * 60 * 1000;
const TEST_SEED_LABEL = "goldpulse-lic-hard-test-vector-v1";
const TEST_SEED_LABEL_V2 = "goldpulse-lic-hard-test-vector-v2";

const KEY_HASH = "2d495cc31fe0d2ff91431c9ad900982156a789fb289223f9fabe343341aee73a"; // SHA-256("GP-EX-AB12-CD34-01L8")
const MID_A = "408f60cd205b03a0ce0fde5965f1c1661e17623618561b59d71c24621449f4f8"; // SHA-256("test-machine-a")
const MID_B = createHash("sha256").update("test-machine-b", "utf8").digest("hex");
const EXP = Date.parse("2027-06-01T00:00:00Z");
const IAT = Date.parse("2026-12-08T00:00:00Z");

const EXPECTED_CANONICAL =
  `{"v":2,"kid":"lic-2026-01","keyHash":"${KEY_HASH}",` +
  `"plan":"pro-execution","exp":${EXP},"mid":"${MID_A}",` +
  `"iat":${IAT},"maxMachines":2}`;

interface TestKeypair {
  publicKeyB64Url: string;
  signCanonical: (canonical: string) => string;
}

function testKeypair(seedLabel: string): TestKeypair {
  const seed = createHash("sha256").update(seedLabel, "utf8").digest();
  const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]);
  const privateKey = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  const publicKey = createPublicKey(privateKey);
  const pubRaw = publicKey.export({ type: "spki", format: "der" }).subarray(-32);
  return {
    publicKeyB64Url: Buffer.from(pubRaw).toString("base64url"),
    signCanonical(canonical: string): string {
      return nodeSign(null, Buffer.from(canonical, "utf8"), privateKey).toString("base64url");
    },
  };
}

const KEYS_A = testKeypair(TEST_SEED_LABEL);
const KEYS_B = testKeypair(TEST_SEED_LABEL_V2);
const TEST_KEYS: EmbeddedPublicKeys = { [FOUNDER_KEY_ID]: KEYS_A.publicKeyB64Url };

function payload(overrides: Partial<SignedLicensePayload> = {}): SignedLicensePayload {
  return {
    v: 2,
    kid: FOUNDER_KEY_ID,
    keyHash: KEY_HASH,
    plan: "pro-execution",
    exp: EXP,
    mid: MID_A,
    iat: IAT,
    maxMachines: 2,
    ...overrides,
  };
}

function tokenFor(p: SignedLicensePayload, keys: TestKeypair = KEYS_A): string {
  const canonical = canonicalLicensePayload(p);
  return `${base64UrlEncode(new TextEncoder().encode(canonical))}.${keys.signCanonical(canonical)}`;
}

describe("canonicalLicensePayload — thứ tự field cố định (§2.2)", () => {
  it("payload cố định cho đúng chuỗi canonical literal", () => {
    expect(canonicalLicensePayload(payload())).toBe(EXPECTED_CANONICAL);
  });

  it("thứ tự key của object truyền vào không làm đổi canonical", () => {
    const shuffled = {
      maxMachines: 2,
      iat: IAT,
      mid: MID_A,
      exp: EXP,
      plan: "pro-execution",
      keyHash: KEY_HASH,
      kid: FOUNDER_KEY_ID,
      v: 2,
    } as SignedLicensePayload;
    expect(canonicalLicensePayload(shuffled)).toBe(EXPECTED_CANONICAL);
  });

  it("base64url encode/decode round-trip", () => {
    const bytes = new TextEncoder().encode(EXPECTED_CANONICAL);
    const encoded = base64UrlEncode(bytes);
    expect(encoded).not.toContain("+");
    expect(encoded).not.toContain("/");
    expect(encoded).not.toContain("=");
    expect(base64UrlDecode(encoded)).toEqual(bytes);
    expect(base64UrlDecode("!!!")).toBeNull();
  });
});

describe("verifySignedLicense — license hợp lệ", () => {
  it("token do node:crypto ký → WebCrypto verify được (hai impl đối chiếu)", async () => {
    const r = await verifySignedLicense(tokenFor(payload()), MID_A, NOW, TEST_KEYS);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.license.payload.plan).toBe("pro-execution");
      expect(r.license.payload.exp).toBe(EXP);
      expect(r.license.canonical).toBe(EXPECTED_CANONICAL);
    }
  });

  it("license mid=null vẫn verify được khi không đọc được mã máy", async () => {
    const r = await verifySignedLicense(tokenFor(payload({ mid: null })), null, NOW, TEST_KEYS);
    expect(r.ok).toBe(true);
  });

  it("public key nhúng mặc định là key thật của Founder, không còn placeholder", async () => {
    expect(EMBEDDED_PUBLIC_KEYS[FOUNDER_KEY_ID]).toBeDefined();
    expect(isPlaceholderPublicKey(EMBEDDED_PUBLIC_KEYS[FOUNDER_KEY_ID] ?? "")).toBe(false);
    // Token ký bằng khóa test (không phải khóa Founder) → chữ ký không
    // khớp key thật nên trượt bad-signature, KHÔNG còn placeholder-key.
    const r = await verifySignedLicense(tokenFor(payload()), MID_A, NOW);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("bad-signature");
    }
  });

  it("nhận diện placeholder vẫn hoạt động khi map key chứa placeholder", async () => {
    expect(isPlaceholderPublicKey(PLACEHOLDER_PUBLIC_KEY_B64URL)).toBe(true);
    const placeholderKeys: EmbeddedPublicKeys = {
      [FOUNDER_KEY_ID]: PLACEHOLDER_PUBLIC_KEY_B64URL,
    };
    const r = await verifySignedLicense(tokenFor(payload()), MID_A, NOW, placeholderKeys);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("placeholder-key");
      expect(r.reason).toContain("placeholder");
    }
  });
});

describe("LIC-01 — sửa 1 ký tự payload → verify trượt → Free, không crash", () => {
  it("đổi plan pro-execution → vip trong payload (giữ nguyên chữ ký cũ) → bad-signature", async () => {
    const token = tokenFor(payload());
    const [payloadPart, sigPart] = token.split(".");
    const decoded = new TextDecoder().decode(
      base64UrlDecode(payloadPart ?? "") ?? new Uint8Array(),
    );
    const tamperedPayload = decoded.replace("pro-execution", "vip");
    const tampered = `${base64UrlEncode(new TextEncoder().encode(tamperedPayload))}.${sigPart ?? ""}`;
    const r = await verifySignedLicense(tampered, MID_A, NOW, TEST_KEYS);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("bad-signature");
    const activated = await activateSignedLicense(tampered, MID_A, NOW, TEST_KEYS);
    expect(activated.ok).toBe(false);
  });

  it("đổi 1 ký tự trong chữ ký → bad-signature", async () => {
    const token = tokenFor(payload());
    const [payloadPart, sigPart] = token.split(".");
    const first = (sigPart ?? "A")[0] ?? "A";
    const tamperedSig = `${first === "A" ? "B" : "A"}${(sigPart ?? "").slice(1)}`;
    const r = await verifySignedLicense(
      `${payloadPart ?? ""}.${tamperedSig}`,
      MID_A,
      NOW,
      TEST_KEYS,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("bad-signature");
  });

  it("payload không đúng canonical (đổi thứ tự field, ký lại) → parse từ chối", async () => {
    const p = payload();
    const nonCanonical = `{"plan":"pro-execution","v":2,"kid":"${p.kid}","keyHash":"${p.keyHash}","exp":${p.exp},"mid":"${p.mid}","iat":${p.iat},"maxMachines":2}`;
    const token = `${base64UrlEncode(new TextEncoder().encode(nonCanonical))}.${KEYS_A.signCanonical(nonCanonical)}`;
    const parsed = parseSignedLicenseToken(token);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.reason).toContain("canonical");
  });

  it("token rác / thiếu phần / sai JSON → bad-format, không throw", async () => {
    for (const bad of ["", "abc", "a.b.c", "!!!.AAA", "AAAA.AAAA"]) {
      const r = await verifySignedLicense(bad, MID_A, NOW, TEST_KEYS);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.code).toBe("bad-format");
    }
  });
});

describe("LIC-03 — license gắn máy A đem sang máy B → Free + lý do máy khác", () => {
  it("mid trượt → machine-mismatch, activate thất bại", async () => {
    const r = await verifySignedLicense(tokenFor(payload()), MID_B, NOW, TEST_KEYS);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("machine-mismatch");
      expect(r.reason).toContain("máy khác");
    }
    const activated = await activateSignedLicense(tokenFor(payload()), MID_B, NOW, TEST_KEYS);
    expect(activated.ok).toBe(false);
    // i18n (O-LIC-8): activate giữ nguyên code để UI map sang lic.machineMismatch.
    if (!activated.ok) expect(activated.code).toBe("machine-mismatch");
  });

  it("R5 §4A: mid gắn máy nhưng không đọc được mã máy → machine-unreadable (khác machine-mismatch)", async () => {
    const r = await verifySignedLicense(tokenFor(payload()), null, NOW, TEST_KEYS);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("machine-unreadable");
      expect(r.reason).toContain("Không đọc được mã máy");
    }
    const activated = await activateSignedLicense(tokenFor(payload()), null, NOW, TEST_KEYS);
    expect(activated.ok).toBe(false);
    if (!activated.ok) expect(activated.code).toBe("machine-unreadable");
  });

  it("QC-6: skipMachineCheck → verify chữ ký ngay cả khi không đọc được mã máy (chỉ bỏ qua so sánh mid)", async () => {
    const r = await verifySignedLicense(tokenFor(payload()), null, NOW, TEST_KEYS, {
      skipMachineCheck: true,
    });
    expect(r.ok).toBe(true);
    const activated = await activateSignedLicense(tokenFor(payload()), null, NOW, TEST_KEYS, {
      skipMachineCheck: true,
    });
    expect(activated.ok).toBe(true);
    // Không bỏ qua bước nào khác: token bị sửa vẫn trượt chữ ký.
    const [payloadPart, sigPart] = tokenFor(payload()).split(".");
    const tampered = `${payloadPart ?? ""}.${(sigPart ?? "A")[0] === "A" ? "B" : "A"}${(sigPart ?? "").slice(1)}`;
    const bad = await verifySignedLicense(tampered, null, NOW, TEST_KEYS, {
      skipMachineCheck: true,
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.code).toBe("bad-signature");
  });
});

describe("LIC-04 — license hết hạn → Free + ngày hết hạn", () => {
  it("exp đã qua → expired, reason nêu ngày hết hạn (NOW - 1 ngày = 07/12/2026)", async () => {
    const expiredToken = tokenFor(payload({ exp: NOW - DAY }));
    const r = await verifySignedLicense(expiredToken, MID_A, NOW, TEST_KEYS);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("expired");
      expect(r.reason).toContain("07/12/2026");
      // R5 §4A: UI cần ngày hết hạn để định dạng theo ngôn ngữ (key lic.verifyExpired).
      expect(r.expiresAtMs).toBe(NOW - DAY);
    }
  });
});

describe("LIC-05 — grace 14 ngày: semantics LÁT 1 (xem ADR-0058)", () => {
  it("lát 1: lastVerifiedAtMs 15 ngày trước, license còn hạn → VẪN Pro (grace là việc lát 2)", () => {
    // D-LIC-05 gắn grace với kiểm tra máy chủ (lát 2). Lát 1 không có
    // "kiểm tra" để đo grace nên KHÔNG tự bịa cơ chế rớt Pro sau 14 ngày
    // offline — field chỉ được lưu, chưa dùng để gating.
    const license: LicenseState = {
      plan: "pro-execution",
      expiresAtMs: EXP,
      status: "active",
      source: "signed",
      keyId: FOUNDER_KEY_ID,
      machineHash: MID_A,
      token: tokenFor(payload()),
      lastVerifiedAtMs: NOW - 15 * DAY,
      lastSeenMs: NOW,
    };
    expect(normalizeLicense(license, NOW).status).toBe("active");
    expect(effectivePlan(license, NOW)).toBe("pro-execution");
  });
});

describe("LIC-06 — đồng hồ local lùi lại (D-LIC-09 lát 1)", () => {
  function signedLicense(lastSeenMs: number | null): LicenseState {
    return {
      plan: "pro-execution",
      expiresAtMs: EXP,
      status: "active",
      source: "signed",
      keyId: FOUNDER_KEY_ID,
      machineHash: MID_A,
      token: tokenFor(payload()),
      lastVerifiedAtMs: null,
      lastSeenMs,
    };
  }

  it("nowMs lùi dưới lastSeenMs → suspended, gói hiệu lực Free", () => {
    const license = signedLicense(NOW);
    const normalized = normalizeLicense(license, NOW - DAY);
    expect(normalized.status).toBe("suspended");
    expect(effectivePlan(license, NOW - DAY)).toBe("free");
  });

  it("đồng hồ đúng lại → tự hồi phục thành active, không cần kích hoạt lại", () => {
    const license = signedLicense(NOW);
    expect(normalizeLicense(license, NOW - DAY).status).toBe("suspended");
    expect(normalizeLicense(license, NOW + DAY).status).toBe("active");
    expect(effectivePlan(license, NOW + DAY)).toBe("pro-execution");
  });

  it("lastSeenMs đẩy lên đơn điệu theo thời gian (mốc neo)", () => {
    const license = signedLicense(NOW);
    expect(normalizeLicense(license, NOW + 2 * DAY).lastSeenMs).toBe(NOW + 2 * DAY);
    // Không bao giờ lùi mốc xuống dù nowMs nhỏ hơn (trừ khi suspended — giữ nguyên).
    expect(normalizeLicense(license, NOW - DAY).lastSeenMs).toBe(NOW);
  });
});

describe("LIC-15 — xoay khóa: kid cũ vẫn verify được khi public key cũ còn nhúng", () => {
  it("license kid cũ + license kid mới đều verify được với map 2 key", async () => {
    const keys: EmbeddedPublicKeys = {
      "lic-2026-01": KEYS_A.publicKeyB64Url,
      "lic-2026-02": KEYS_B.publicKeyB64Url,
    };
    const oldToken = tokenFor(payload({ kid: "lic-2026-01" }), KEYS_A);
    const newToken = tokenFor(payload({ kid: "lic-2026-02" }), KEYS_B);
    expect((await verifySignedLicense(oldToken, MID_A, NOW, keys)).ok).toBe(true);
    expect((await verifySignedLicense(newToken, MID_A, NOW, keys)).ok).toBe(true);
  });

  it("kid không có trong map → unknown-kid", async () => {
    const r = await verifySignedLicense(
      tokenFor(payload({ kid: "lic-2099-99" })),
      MID_A,
      NOW,
      TEST_KEYS,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("unknown-kid");
  });

  it("license kid cũ ký bằng key mới (sai key) → bad-signature", async () => {
    const wrongKeyToken = tokenFor(payload({ kid: "lic-2026-01" }), KEYS_B);
    const r = await verifySignedLicense(wrongKeyToken, MID_A, NOW, TEST_KEYS);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("bad-signature");
  });
});

describe("activateSignedLicense — kích hoạt thành LicenseState", () => {
  it("token hợp lệ → LicenseState signed đầy đủ field", async () => {
    const r = await activateSignedLicense(tokenFor(payload()), MID_A, NOW, TEST_KEYS);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.license.plan).toBe("pro-execution");
      expect(r.license.expiresAtMs).toBe(EXP);
      expect(r.license.status).toBe("active");
      expect(r.license.source).toBe("signed");
      expect(r.license.keyId).toBe(FOUNDER_KEY_ID);
      expect(r.license.machineHash).toBe(MID_A);
      expect(r.license.token).toBe(tokenFor(payload()));
      expect(r.license.lastVerifiedAtMs).toBeNull();
      expect(r.license.lastSeenMs).toBe(NOW);
    }
  });
});
