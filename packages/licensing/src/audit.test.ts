import { describe, expect, it } from "vitest";
import { adminBypassEntry, createAdminAuditLog } from "./audit.js";

const NOW = Date.parse("2026-11-30T09:00:00+07:00");

describe("createAdminAuditLog — log audit Admin trong bộ nhớ", () => {
  it("trống lúc đầu; record/list giữ đúng thứ tự", () => {
    const log = createAdminAuditLog();
    expect(log.list()).toEqual([]);
    log.record(adminBypassEntry("execution.live", NOW));
    log.record(adminBypassEntry("sync.cloud", NOW + 1000));
    const entries = log.list();
    expect(entries).toHaveLength(2);
    expect(entries[0]?.feature).toBe("execution.live");
    expect(entries[1]?.feature).toBe("sync.cloud");
    expect(entries[0]?.action).toBe("admin-bypass-license");
  });

  it("list() trả bản sao — sửa ngoài không làm hỏng log", () => {
    const log = createAdminAuditLog();
    log.record(adminBypassEntry("journal.full", NOW));
    const copy = log.list();
    copy.length = 0;
    expect(log.list()).toHaveLength(1);
  });

  it("clear() xóa toàn bộ", () => {
    const log = createAdminAuditLog();
    log.record(adminBypassEntry("journal.full", NOW));
    log.clear();
    expect(log.list()).toEqual([]);
  });

  it("mục audit ghi rõ bypass license, không bypass risk", () => {
    const entry = adminBypassEntry("execution.paper", NOW);
    expect(entry.atMs).toBe(NOW);
    expect(entry.detail).toContain("license");
    expect(entry.detail).toContain("không bypass");
  });
});
