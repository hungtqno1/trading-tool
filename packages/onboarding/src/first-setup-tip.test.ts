import { describe, expect, it } from "vitest";
import { dayKeyInVietnam, nextVietnamMidnightMs, shouldShowDailyTip } from "./first-setup-tip";

describe("first-setup tip (1 lan / ngay, gio VN)", () => {
  it("dayKeyInVietnam: 00:30 gio VN van la ngay hom truoc theo UTC", () => {
    // 2026-12-06 00:30 +07 = 2026-12-05 17:30 UTC.
    expect(dayKeyInVietnam(Date.UTC(2026, 11, 5, 17, 30, 0))).toBe("2026-12-06");
    expect(dayKeyInVietnam(Date.UTC(2026, 11, 5, 16, 59, 0))).toBe("2026-12-05");
  });

  it("chi hien khi chua hien trong ngay", () => {
    expect(shouldShowDailyTip(null, "2026-12-06")).toBe(true);
    expect(shouldShowDailyTip("2026-12-05", "2026-12-06")).toBe(true);
    expect(shouldShowDailyTip("2026-12-06", "2026-12-06")).toBe(false);
  });

  it("nextVietnamMidnightMs: ky VN 00:00 tiep theo", () => {
    // 2026-12-05 10:00 UTC = 17:00 VN -> ky tiep theo la 2026-12-06 00:00 VN = 2026-12-05 17:00 UTC.
    expect(nextVietnamMidnightMs(Date.UTC(2026, 11, 5, 10, 0, 0))).toBe(
      Date.UTC(2026, 11, 5, 17, 0, 0),
    );
    // Dung 00:00 VN -> ky tiep theo la 24h sau.
    expect(nextVietnamMidnightMs(Date.UTC(2026, 11, 5, 17, 0, 0))).toBe(
      Date.UTC(2026, 11, 6, 17, 0, 0),
    );
  });
});
