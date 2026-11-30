import { describe, expect, it } from "vitest";
import {
  DEFAULT_LICENSE_VALIDITY_MS,
  activateLicenseKey,
  issueOfflineLicenseKey,
  parseLicenseKey,
  planLabelOfKey,
} from "./key.js";

const NOW = Date.parse("2026-11-30T09:00:00+07:00");
const DAY = 24 * 60 * 60 * 1000;

// Key hợp lệ sinh bằng chính hàm phát hành (phía người bán / test).
const PRO_KEY = issueOfflineLicenseKey("pro", "AB12CD34");
const VIP_KEY = issueOfflineLicenseKey("vip", "ZZ99YY88");

describe("parseLicenseKey — định dạng + checksum", () => {
  it("key Pro/VIP hợp lệ parse đúng plan", () => {
    expect(PRO_KEY).toMatch(/^GP-PRO-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    const parsed = parseLicenseKey(PRO_KEY);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.plan).toBe("pro");
      expect(planLabelOfKey(parsed)).toBe("Pro");
    }
    const vip = parseLicenseKey(VIP_KEY);
    expect(vip.ok).toBe(true);
    if (vip.ok) expect(vip.plan).toBe("vip");
  });

  it("chấp nhận chữ thường + khoảng trắng thừa (normalize trước khi check)", () => {
    expect(parseLicenseKey(`  ${PRO_KEY.toLowerCase()}  `).ok).toBe(true);
  });

  it("sai định dạng: thiếu nhóm, sai prefix, sai plan", () => {
    for (const bad of [
      "",
      "GP-PRO-AB12-CD34",
      "GP-STD-AB12-CD34-XXXX",
      "XX-PRO-AB12-CD34-XXXX",
      `GP-PRO-AB12-CD34-XXXX`,
      "GP-PRO-ab12-cd34-xxxx",
    ]) {
      const r = parseLicenseKey(bad);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason.length).toBeGreaterThan(0);
    }
  });

  it("đúng định dạng nhưng sai checksum thì bị từ chối", () => {
    // Đổi 1 ký tự checksum cuối.
    const last = PRO_KEY[PRO_KEY.length - 1] ?? "";
    const wrong = PRO_KEY.slice(0, -1) + (last === "0" ? "1" : "0");
    const r = parseLicenseKey(wrong);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("checksum");
  });

  it("đổi 1 ký tự payload thì checksum cũ không còn khớp", () => {
    const tampered = `GP-PRO-${PRO_KEY.slice(7, 11)}-XXXX-${PRO_KEY.slice(17)}`;
    expect(parseLicenseKey(tampered).ok).toBe(false);
  });
});

describe("activateLicenseKey — kích hoạt thành LicenseState", () => {
  it("key Pro kích hoạt được license Pro, hạn mặc định 365 ngày", () => {
    const r = activateLicenseKey(PRO_KEY, NOW);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.license.plan).toBe("pro");
      expect(r.license.status).toBe("active");
      expect(r.license.source).toBe("local");
      expect(r.license.expiresAtMs).toBe(NOW + DEFAULT_LICENSE_VALIDITY_MS);
    }
  });

  it("key VIP kích hoạt với thời hạn tùy chọn (30 ngày)", () => {
    const r = activateLicenseKey(VIP_KEY, NOW, 30 * DAY);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.license.plan).toBe("vip");
      expect(r.license.expiresAtMs).toBe(NOW + 30 * DAY);
    }
  });

  it("key sai thì không kích hoạt, kèm lý do", () => {
    const r = activateLicenseKey("GP-PRO-AB12-CD34-XXXX", NOW);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason.length).toBeGreaterThan(0);
  });

  it("thời hạn <= 0 thì từ chối", () => {
    expect(activateLicenseKey(PRO_KEY, NOW, 0).ok).toBe(false);
    expect(activateLicenseKey(PRO_KEY, NOW, -DAY).ok).toBe(false);
  });
});

describe("issueOfflineLicenseKey — chỉ phía phát hành / test", () => {
  it("payload không đúng 8 ký tự chữ/số thì throw", () => {
    expect(() => issueOfflineLicenseKey("pro", "ABC")).toThrow();
    expect(() => issueOfflineLicenseKey("pro", "AB12-CD34")).toThrow();
  });

  it("cùng payload cho key giống nhau (deterministic, để người bán tái tạo)", () => {
    expect(issueOfflineLicenseKey("pro", "AB12CD34")).toBe(PRO_KEY);
  });
});
