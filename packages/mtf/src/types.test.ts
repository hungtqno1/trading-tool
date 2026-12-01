import { describe, expect, it } from "vitest";
import { isValidTimeframeAlignment, type TimeframeAlignment } from "./index.js";

function validAlignment(overrides: Partial<TimeframeAlignment> = {}): TimeframeAlignment {
  return {
    trendTimeframe: "D1",
    setupTimeframe: "H1",
    timingTimeframe: "M15",
    aligned: true,
    conflict: null,
    missingTimeframes: [],
    ...overrides,
  };
}

describe("isValidTimeframeAlignment", () => {
  it("alignment dong thuan hop le; xung dot va khung thieu duoc ghi ro", () => {
    expect(isValidTimeframeAlignment(validAlignment())).toBe(true);
    expect(
      isValidTimeframeAlignment(
        validAlignment({
          aligned: false,
          conflict: "D1 tang, H1 giam manh",
          missingTimeframes: ["M15"],
        }),
      ),
    ).toBe(true);
  });

  it("thieu khung hoac khung rong thi khong hop le", () => {
    expect(isValidTimeframeAlignment(validAlignment({ trendTimeframe: "" }))).toBe(false);
    expect(isValidTimeframeAlignment(validAlignment({ setupTimeframe: "" }))).toBe(false);
    expect(isValidTimeframeAlignment(validAlignment({ timingTimeframe: "" }))).toBe(false);
    const { timingTimeframe, ...missing } = validAlignment();
    void timingTimeframe;
    expect(isValidTimeframeAlignment(missing)).toBe(false);
  });

  it("sai kieu thi khong hop le", () => {
    expect(
      isValidTimeframeAlignment(validAlignment({ aligned: "yes" as unknown as boolean })),
    ).toBe(false);
    expect(isValidTimeframeAlignment(validAlignment({ conflict: 123 as unknown as string }))).toBe(
      false,
    );
    expect(
      isValidTimeframeAlignment(
        validAlignment({ missingTimeframes: ["M15", 5] as unknown as string[] }),
      ),
    ).toBe(false);
    expect(
      isValidTimeframeAlignment(
        validAlignment({ missingTimeframes: "M15" as unknown as string[] }),
      ),
    ).toBe(false);
    expect(isValidTimeframeAlignment(null)).toBe(false);
    expect(isValidTimeframeAlignment("D1/H1/M15")).toBe(false);
  });
});
