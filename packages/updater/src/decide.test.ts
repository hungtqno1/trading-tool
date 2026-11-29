import { describe, expect, it } from "vitest";
import { decideUpdate } from "./decide.js";

const VALID_MANIFEST = {
  version: "0.2.0",
  notes: "Sua loi hien thi bieu do; cai thien do on dinh.",
  pub_date: "2026-12-01T00:00:00Z",
  platforms: {
    "windows-x86_64": {
      signature:
        "untrusted comment: signature from minisign secret key\nRUQAAAABBBBCCCCDDDDEEEEFFFFGGGGHHHHIIIIJJJJKKKKLLLLMMMMNNNNOOOOPPPPQQQQ==",
      url: "https://github.com/hungtqno1/trading-tool/releases/download/v0.2.0/GoldPulse-Desktop_0.2.0_x64_en-US.nsis.zip",
    },
  },
};

describe("decideUpdate", () => {
  it("available khi manifest hop le va version moi hon", () => {
    const d = decideUpdate(VALID_MANIFEST, "0.1.0");
    expect(d.status).toBe("available");
    if (d.status === "available") expect(d.manifest.version).toBe("0.2.0");
  });

  it("up-to-date khi dang chay ban bang hoac moi hon", () => {
    expect(decideUpdate(VALID_MANIFEST, "0.2.0").status).toBe("up-to-date");
    expect(decideUpdate(VALID_MANIFEST, "0.3.0").status).toBe("up-to-date");
    // Pre-release tren server khong phai ban moi so voi ban on dinh.
    expect(decideUpdate({ ...VALID_MANIFEST, version: "0.2.0-rc.1" }, "0.2.0").status).toBe(
      "up-to-date",
    );
  });

  it("invalid-manifest khi manifest sai dinh dang — khong bao gio coi la co ban moi", () => {
    expect(decideUpdate(null, "0.1.0").status).toBe("invalid-manifest");
    expect(decideUpdate({ version: "0.2.0" }, "0.1.0").status).toBe("invalid-manifest");
    expect(decideUpdate({ ...VALID_MANIFEST, version: "x" }, "0.1.0").status).toBe(
      "invalid-manifest",
    );
  });

  it("unknown-version khi ban hien tai khong phai semver", () => {
    expect(decideUpdate(VALID_MANIFEST, "ban-hien-tai").status).toBe("unknown-version");
  });
});
