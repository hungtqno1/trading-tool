import { describe, expect, it } from "vitest";
import {
  formatLicenseDate,
  formatLicenseSummary,
  formatShortKeyMessage,
  formatVerifyMessage,
  licenseTestNote,
} from "./licenseUi.js";
import { STRINGS } from "../i18n.js";
import {
  NO_LICENSE,
  type ActivationResult,
  type LicenseState,
  type SignedActivationResult,
} from "@goldpulse/licensing";

const NOW = Date.parse("2026-11-30T09:00:00+07:00");
const DAY = 24 * 60 * 60 * 1000;

describe("formatLicenseSummary", () => {
  it("chưa có license → gói Free", () => {
    expect(formatLicenseSummary(NO_LICENSE, NOW)).toContain("gói Free");
  });

  it("Pro Execution còn hạn → nêu gói + ngày hết hạn", () => {
    const license: LicenseState = {
      plan: "pro-execution",
      expiresAtMs: NOW + 30 * DAY,
      status: "active",
      source: "signed",
      keyId: "lic-2026-01",
      machineHash: null,
      token: "test-token",
      lastVerifiedAtMs: null,
      lastSeenMs: NOW,
    };
    const text = formatLicenseSummary(license, NOW);
    expect(text).toContain("Pro Execution");
    expect(text).toContain("30/12/2026");
  });

  it("Pro hết hạn → nêu đã hết hạn + đang dùng Free", () => {
    const license: LicenseState = {
      plan: "pro-execution",
      expiresAtMs: NOW - DAY,
      status: "active",
      source: "signed",
      keyId: "lic-2026-01",
      machineHash: null,
      token: "test-token",
      lastVerifiedAtMs: null,
      lastSeenMs: NOW - DAY,
    };
    const text = formatLicenseSummary(license, NOW);
    expect(text).toContain("hết hạn");
    expect(text).toContain("29/11/2026");
    expect(text).toContain("Free");
  });

  it("LIC-02: key v1 (local) → báo 'key cũ', không báo hết hạn", () => {
    const license: LicenseState = {
      plan: "pro-execution",
      expiresAtMs: NOW + 30 * DAY,
      status: "active",
      source: "local",
      keyId: null,
      machineHash: null,
      token: null,
      lastVerifiedAtMs: null,
      lastSeenMs: null,
    };
    const text = formatLicenseSummary(license, NOW);
    expect(text).toContain("Key cũ không còn dùng được");
    expect(text).not.toContain("hết hạn");
  });

  it("LIC-02 + i18n: key v1 ở chế độ EN → câu lic.oldKeyRetired tiếng Anh", () => {
    const license: LicenseState = {
      plan: "pro-execution",
      expiresAtMs: NOW + 30 * DAY,
      status: "active",
      source: "local",
      keyId: null,
      machineHash: null,
      token: null,
      lastVerifiedAtMs: null,
      lastSeenMs: null,
    };
    const text = formatLicenseSummary(license, NOW, "en");
    expect(text).toBe("This old key no longer works — contact the seller for a replacement key.");
  });

  it("LIC-06: đồng hồ lùi (suspended) → báo chỉnh đúng giờ", () => {
    const license: LicenseState = {
      plan: "pro-execution",
      expiresAtMs: NOW + 30 * DAY,
      status: "active",
      source: "signed",
      keyId: "lic-2026-01",
      machineHash: null,
      token: "test-token",
      lastVerifiedAtMs: null,
      lastSeenMs: NOW + DAY,
    };
    const text = formatLicenseSummary(license, NOW);
    expect(text).toContain("Đồng hồ");
  });

  it("i18n R5 §4A: các nhánh còn lại ở chế độ EN → câu tiếng Anh, ngày en-GB", () => {
    const active: LicenseState = {
      plan: "pro-execution",
      expiresAtMs: NOW + 30 * DAY,
      status: "active",
      source: "signed",
      keyId: "lic-2026-01",
      machineHash: null,
      token: "test-token",
      lastVerifiedAtMs: null,
      lastSeenMs: NOW,
    };
    expect(formatLicenseSummary(active, NOW, "en")).toBe(
      "Pro Execution plan — expires 30 Dec 2026.",
    );
    const expired: LicenseState = { ...active, expiresAtMs: NOW - DAY };
    expect(formatLicenseSummary(expired, NOW, "en")).toBe(
      "The Pro Execution license expired on 29 Nov 2026 — you are on the Free plan.",
    );
    expect(formatLicenseSummary(NO_LICENSE, NOW, "en")).toBe(
      "No license — you are on the Free plan.",
    );
    const suspended: LicenseState = { ...active, lastSeenMs: NOW + DAY };
    expect(formatLicenseSummary(suspended, NOW, "en")).toBe(
      "The machine clock was set back — fix the time and reopen the app.",
    );
    const noExpiry: LicenseState = { ...active, expiresAtMs: null };
    expect(formatLicenseSummary(noExpiry, NOW, "en")).toBe("Pro Execution plan.");
  });

  it("i18n R5 §4A: các nhánh còn lại ở chế độ VI giữ nguyên chuỗi cũ", () => {
    const active: LicenseState = {
      plan: "pro-execution",
      expiresAtMs: NOW + 30 * DAY,
      status: "active",
      source: "signed",
      keyId: "lic-2026-01",
      machineHash: null,
      token: "test-token",
      lastVerifiedAtMs: null,
      lastSeenMs: NOW,
    };
    expect(formatLicenseSummary(active, NOW)).toBe("Gói Pro Execution — hết hạn 30/12/2026.");
    const expired: LicenseState = { ...active, expiresAtMs: NOW - DAY };
    expect(formatLicenseSummary(expired, NOW)).toBe(
      "License Pro Execution đã hết hạn ngày 29/11/2026 — đang dùng gói Free.",
    );
  });
});

describe("formatLicenseDate", () => {
  it("vi → dd/mm/yyyy; en → Intl en-GB '30 Dec 2026'", () => {
    const ms = NOW + 30 * DAY;
    expect(formatLicenseDate(ms, "vi")).toBe("30/12/2026");
    expect(formatLicenseDate(ms, "en")).toBe("30 Dec 2026");
  });
});

describe("key lic.* du vi+en (R5 §4A, tien le PR #50: key ai.* du vi+en)", () => {
  const KEYS = [
    "lic.oldKeyRetired",
    "lic.machineMismatch",
    "lic.machineLimit",
    "lic.revoked",
    "lic.graceExpired",
    "lic.needOnlineActivation",
    "lic.machineCode",
    "lic.pasteSignedLicense",
    "lic.verifyBadFormat",
    "lic.verifyUnknownKid",
    "lic.verifyPlaceholderKey",
    "lic.verifyBadSignature",
    "lic.verifyExpired",
    "lic.verifyCryptoUnavailable",
    "lic.machineUnreadable",
    "lic.machineUnreadableShort",
    "lic.keyEmpty",
    "lic.keyBadChecksum",
    "lic.keyBadFormat",
    "lic.shortKeyNoGrant",
    "lic.noLicenseEntered",
    "lic.machineCopyOk",
    "lic.machineCopyFail",
    "lic.machineDeactivated",
    "lic.readingMachineCode",
    "lic.sendMachineCode",
    "lic.copyMachineCode",
    "lic.activateLicense",
    "lic.deactivateMachine",
    "lic.activatedPlan",
    "lic.slice1Note",
    "lic.noLicense",
    "lic.clockTampered",
    "lic.licenseExpired",
    "lic.planExpires",
    "lic.planActive",
    "lic.sectionTitle",
    // ADM-HIDE (ADR-0059): 2 key moi — thong bao chuyen doi + ghi chu
    // thay adminNote (vi theo Phu luc thiet ke, en theo ban nhap R5).
    "lic.adminRemovedNotice",
    "lic.noAdminNote",
  ];
  it("du 39 key vi+en, khong key nao rong", () => {
    expect(KEYS).toHaveLength(39);
    for (const key of KEYS) {
      expect(STRINGS.vi[key], `thieu vi: ${key}`).toBeTruthy();
      expect(STRINGS.en[key], `thieu en: ${key}`).toBeTruthy();
    }
  });

  it("chuoi moi khop nguyen van R5 §5 (vi + en)", () => {
    const cases: Array<[string, string, string]> = [
      [
        "lic.verifyBadFormat",
        "License không đúng định dạng — dán lại license đã ký.",
        "The license format is invalid — paste the signed license again.",
      ],
      [
        "lic.verifyUnknownKid",
        "License dùng mã khóa chưa có trong bản app này — cập nhật app lên bản mới rồi thử lại.",
        "This license uses a key ID not in this app version — update the app to the latest version and try again.",
      ],
      [
        "lic.verifyPlaceholderKey",
        "Chưa cấu hình public key thật — người bán cần thay placeholder bằng public key thật trước khi bán Pro lần đầu.",
        "The real public key is not configured yet — the seller needs to replace the placeholder with the real public key before the first Pro sale.",
      ],
      [
        "lic.verifyBadSignature",
        "License không xác minh được chữ ký — kiểm tra lại license đã dán.",
        "The license signature could not be verified — check the pasted license.",
      ],
      [
        "lic.verifyExpired",
        "License đã hết hạn ngày {date} — hiện dùng gói Free.",
        "This license expired on {date} — you are now on the Free plan.",
      ],
      [
        "lic.verifyCryptoUnavailable",
        "Trình duyệt/webview trên máy này không hỗ trợ xác minh chữ ký (WebCrypto) — cập nhật WebView2 rồi thử lại.",
        "This machine's browser/webview does not support signature verification (WebCrypto) — update WebView2 and try again.",
      ],
      [
        "lic.machineUnreadable",
        "Không đọc được mã máy trên máy này — kích hoạt cần bản desktop.",
        "Could not read this machine's code — activation requires the desktop app.",
      ],
      [
        "lic.machineUnreadableShort",
        "Không đọc được mã máy trên máy này.",
        "Could not read the machine code on this machine.",
      ],
      ["lic.keyEmpty", "Chưa nhập license key.", "No license key entered."],
      [
        "lic.keyBadChecksum",
        "Key sai checksum — kiểm tra lại từng ký tự đã nhập.",
        "The key checksum is wrong — check each character you entered.",
      ],
      [
        "lic.keyBadFormat",
        "Key không đúng định dạng. Định dạng đúng: GP-EX-XXXX-XXXX-XXXX, GP-PF-XXXX-XXXX-XXXX hoặc GP-VIP-XXXX-XXXX-XXXX (X = chữ/số).",
        "The key format is invalid. Correct format: GP-EX-XXXX-XXXX-XXXX, GP-PF-XXXX-XXXX-XXXX or GP-VIP-XXXX-XXXX-XXXX (X = letter/digit).",
      ],
      [
        "lic.shortKeyNoGrant",
        "Key ngắn chỉ là mã định danh — kích hoạt bằng license đã ký mà người bán đã gửi (dán vào Cài đặt → Gói & License).",
        "A short key is only an identifier — activate with the signed license the seller sent (paste it in Settings → Plan & License).",
      ],
      [
        "lic.noLicenseEntered",
        "Chưa nhập license — dán license đã ký mà người bán đã gửi.",
        "No license entered — paste the signed license the seller sent.",
      ],
      [
        "lic.machineCopyOk",
        "Đã sao chép mã máy đầy đủ — gửi cho người bán để nhận license.",
        "Machine code copied — send it to the seller to receive your license.",
      ],
      [
        "lic.machineCopyFail",
        "Không sao chép được — bôi đen mã máy rồi sao chép tay.",
        "Could not copy — select the machine code and copy it manually.",
      ],
      [
        "lic.machineDeactivated",
        "Đã hủy kích hoạt máy này — báo người bán để giải phóng suất máy trong sổ đăng ký.",
        "This machine is deactivated — tell the seller to free the machine slot in the registry.",
      ],
      ["lic.readingMachineCode", "Đang đọc mã máy…", "Reading machine code…"],
      [
        "lic.sendMachineCode",
        "Gửi mã máy (nút Sao chép lấy mã đầy đủ) cho người bán để nhận license.",
        "Send the machine code (the Copy button copies the full code) to the seller to receive your license.",
      ],
      ["lic.copyMachineCode", "Sao chép mã máy", "Copy machine code"],
      ["lic.activateLicense", "Kích hoạt license", "Activate license"],
      ["lic.deactivateMachine", "Hủy kích hoạt máy này", "Deactivate this machine"],
      ["lic.activatedPlan", "Đã kích hoạt gói {plan} — ", "Activated the {plan} plan — "],
      [
        "lic.slice1Note",
        "License đã ký Ed25519 (lát 1): key cũ (chỉ checksum) không còn dùng được; kỳ hạn tối đa 90 ngày; chưa có thu hồi thật — chỉ hết hạn + không gia hạn (ADR-0058).",
        "Signed Ed25519 license (slice 1): old keys (checksum-only) no longer work; max term 90 days; no real revocation yet — expiry + non-renewal only (ADR-0058).",
      ],
      [
        "lic.noLicense",
        "Chưa có license — đang dùng gói Free.",
        "No license — you are on the Free plan.",
      ],
      [
        "lic.clockTampered",
        "Đồng hồ máy bị lùi lại — chỉnh đúng giờ rồi mở lại app.",
        "The machine clock was set back — fix the time and reopen the app.",
      ],
      [
        "lic.licenseExpired",
        "License {plan} đã hết hạn ngày {date} — đang dùng gói Free.",
        "The {plan} license expired on {date} — you are on the Free plan.",
      ],
      ["lic.planExpires", "Gói {plan} — hết hạn {date}.", "{plan} plan — expires {date}."],
      ["lic.planActive", "Gói {plan}.", "{plan} plan."],
      ["lic.sectionTitle", "Gói & License (Pro/VIP)", "Plan & License (Pro/VIP)"],
    ];
    for (const [key, vi, en] of cases) {
      expect(STRINGS.vi[key], `vi sai: ${key}`).toBe(vi);
      expect(STRINGS.en[key], `en sai: ${key}`).toBe(en);
    }
  });
});

describe("formatVerifyMessage", () => {
  it("moi ma verify → dung key theo ngon ngu; expired chen ngay theo ngon ngu", () => {
    const cases: Array<{
      result: Extract<SignedActivationResult, { ok: false }>;
      vi: string;
      en: string;
    }> = [
      {
        result: { ok: false, code: "bad-format", reason: "vi fallback" },
        vi: "License không đúng định dạng — dán lại license đã ký.",
        en: "The license format is invalid — paste the signed license again.",
      },
      {
        result: { ok: false, code: "unknown-kid", reason: "vi fallback" },
        vi: "License dùng mã khóa chưa có trong bản app này — cập nhật app lên bản mới rồi thử lại.",
        en: "This license uses a key ID not in this app version — update the app to the latest version and try again.",
      },
      {
        result: { ok: false, code: "placeholder-key", reason: "vi fallback" },
        vi: "Chưa cấu hình public key thật — người bán cần thay placeholder bằng public key thật trước khi bán Pro lần đầu.",
        en: "The real public key is not configured yet — the seller needs to replace the placeholder with the real public key before the first Pro sale.",
      },
      {
        result: { ok: false, code: "bad-signature", reason: "vi fallback" },
        vi: "License không xác minh được chữ ký — kiểm tra lại license đã dán.",
        en: "The license signature could not be verified — check the pasted license.",
      },
      {
        result: {
          ok: false,
          code: "expired",
          reason: "vi fallback",
          expiresAtMs: NOW - DAY,
        },
        vi: "License đã hết hạn ngày 29/11/2026 — hiện dùng gói Free.",
        en: "This license expired on 29 Nov 2026 — you are now on the Free plan.",
      },
      {
        result: { ok: false, code: "crypto-unavailable", reason: "vi fallback" },
        vi: "Trình duyệt/webview trên máy này không hỗ trợ xác minh chữ ký (WebCrypto) — cập nhật WebView2 rồi thử lại.",
        en: "This machine's browser/webview does not support signature verification (WebCrypto) — update WebView2 and try again.",
      },
      {
        result: { ok: false, code: "machine-mismatch", reason: "vi fallback" },
        vi: "License này gắn với máy khác — dùng đúng máy đã kích hoạt hoặc hủy kích hoạt máy cũ.",
        en: "This license is bound to another machine — use the activated machine or deactivate the old one.",
      },
      {
        result: { ok: false, code: "machine-unreadable", reason: "vi fallback" },
        vi: "Không đọc được mã máy trên máy này — kích hoạt cần bản desktop.",
        en: "Could not read this machine's code — activation requires the desktop app.",
      },
    ];
    for (const { result, vi, en } of cases) {
      expect(formatVerifyMessage(result, "vi")).toBe(vi);
      expect(formatVerifyMessage(result, "en")).toBe(en);
    }
  });

  it("expired thieu expiresAtMs → fallback ve reason goc", () => {
    const result: Extract<SignedActivationResult, { ok: false }> = {
      ok: false,
      code: "expired",
      reason: "License đã hết hạn ngày 29/11/2026 — hiện dùng gói Free.",
    };
    expect(formatVerifyMessage(result, "en")).toBe(
      "License đã hết hạn ngày 29/11/2026 — hiện dùng gói Free.",
    );
  });
});

describe("formatShortKeyMessage", () => {
  it("moi ma key ngan → dung key theo ngon ngu", () => {
    const cases: Array<{
      result: Extract<ActivationResult, { ok: false }>;
      vi: string;
      en: string;
    }> = [
      {
        result: { ok: false, code: "empty", reason: "vi fallback" },
        vi: "Chưa nhập license key.",
        en: "No license key entered.",
      },
      {
        result: { ok: false, code: "bad-checksum", reason: "vi fallback" },
        vi: "Key sai checksum — kiểm tra lại từng ký tự đã nhập.",
        en: "The key checksum is wrong — check each character you entered.",
      },
      {
        result: { ok: false, code: "bad-format", reason: "vi fallback" },
        vi: "Key không đúng định dạng. Định dạng đúng: GP-EX-XXXX-XXXX-XXXX, GP-PF-XXXX-XXXX-XXXX hoặc GP-VIP-XXXX-XXXX-XXXX (X = chữ/số).",
        en: "The key format is invalid. Correct format: GP-EX-XXXX-XXXX-XXXX, GP-PF-XXXX-XXXX-XXXX or GP-VIP-XXXX-XXXX-XXXX (X = letter/digit).",
      },
      {
        result: { ok: false, code: "old-key-retired", reason: "vi fallback" },
        vi: "Key cũ không còn dùng được — liên hệ người bán để đổi key mới.",
        en: "This old key no longer works — contact the seller for a replacement key.",
      },
      {
        result: { ok: false, code: "short-key-no-grant", reason: "vi fallback" },
        vi: "Key ngắn chỉ là mã định danh — kích hoạt bằng license đã ký mà người bán đã gửi (dán vào Cài đặt → Gói & License).",
        en: "A short key is only an identifier — activate with the signed license the seller sent (paste it in Settings → Plan & License).",
      },
    ];
    for (const { result, vi, en } of cases) {
      expect(formatShortKeyMessage(result, "vi")).toBe(vi);
      expect(formatShortKeyMessage(result, "en")).toBe(en);
    }
  });
});

describe("licenseTestNote — ghi chú thay adminNote (ADM-HIDE, D-ADM-01/07)", () => {
  it("vi: nguyên văn Phụ lục thiết kế — không còn Admin, dùng license VIP test", () => {
    expect(licenseTestNote("vi")).toBe(
      "Không có tài khoản Admin trong bản này. Chủ máy dùng license VIP test để kiểm tra toàn bộ tính năng.",
    );
  });

  it("en: nguyên văn bản nháp R5 (O-ADM-3)", () => {
    expect(licenseTestNote("en")).toBe(
      "There is no Admin account in this version. The machine owner uses a VIP test license to check all features.",
    );
  });

  it("không quảng cáo nút Admin (bản user của adminNote cũ đã biến mất)", () => {
    expect(licenseTestNote("vi")).not.toContain("Bật tài khoản Admin");
    expect(licenseTestNote("en")).not.toContain("Enable the Admin account");
  });

  it("thông báo chuyển đổi vi+en khớp nguyên văn (key lic.adminRemovedNotice)", () => {
    expect(STRINGS["vi"]["lic.adminRemovedNotice"]).toBe(
      "Tài khoản Admin đã được gỡ ở bản này. Để dùng đủ tính năng, kích hoạt license VIP test do chính bạn phát hành (mục Gói & License).",
    );
    expect(STRINGS["en"]["lic.adminRemovedNotice"]).toBe(
      "The Admin account has been removed in this version. To use all features, activate a VIP test license issued by yourself (in the Plan & License section).",
    );
  });

  it("từ cấm D-LIC-10: không chuỗi i18n nào ghi 'không thể crack / bẻ khóa / uncrackable'", () => {
    for (const lang of ["vi", "en"] as const) {
      for (const [key, value] of Object.entries(STRINGS[lang])) {
        expect(value, `key ${key} (${lang})`).not.toMatch(
          /không thể crack|không thể bẻ khóa|uncrackable/i,
        );
      }
    }
  });
});
