import { describe, expect, it } from "vitest";
import { directionLabel } from "./alert-direction.js";

/**
 * V11-4a (D-51): moi mat hien thi cua canh bao dieu kien dung tu huong
 * "Tang"/"Giam" (vi) / "Up"/"Down" (en) thay cho MUA/BAN/BUY/SELL.
 */
describe("directionLabel (D-51)", () => {
  it("BUY -> Tăng (vi) / Up (en)", () => {
    expect(directionLabel("BUY", "vi")).toBe("Tăng");
    expect(directionLabel("BUY", "en")).toBe("Up");
  });

  it("SELL -> Giảm (vi) / Down (en)", () => {
    expect(directionLabel("SELL", "vi")).toBe("Giảm");
    expect(directionLabel("SELL", "en")).toBe("Down");
  });

  it("khong bao gio tra MUA/BÁN/BUY/SELL", () => {
    for (const side of ["BUY", "SELL"] as const) {
      for (const lang of ["vi", "en"] as const) {
        expect(directionLabel(side, lang)).not.toMatch(/MUA|BÁN|BUY|SELL/);
      }
    }
  });
});
