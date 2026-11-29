import { describe, expect, it } from "vitest";
import { parseLatestJson, parseLatestJsonText } from "./latestJson.js";

/** Manifest mau dung dinh dang that do tauri-action sinh ra. */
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

describe("parseLatestJson", () => {
  it("parse duoc manifest hop le, giu nguyen signature + url Windows", () => {
    const manifest = parseLatestJson(VALID_MANIFEST);
    expect(manifest).not.toBeNull();
    expect(manifest?.version).toBe("0.2.0");
    expect(manifest?.notes).toContain("Sua loi");
    expect(manifest?.pubDate).toBe("2026-12-01T00:00:00Z");
    expect(manifest?.windows.url).toContain(".nsis.zip");
    expect(manifest?.windows.signature).toContain("minisign");
    expect(manifest?.otherPlatforms).toEqual([]);
  });

  it("chap nhan manifest chi co truong bat buoc (khong notes/pub_date)", () => {
    const manifest = parseLatestJson({
      version: "0.1.1",
      platforms: {
        "windows-x86_64": {
          signature: "sig-hop-le",
          url: "https://github.com/hungtqno1/trading-tool/releases/download/v0.1.1/app.nsis.zip",
        },
      },
    });
    expect(manifest?.version).toBe("0.1.1");
    expect(manifest?.notes).toBeNull();
    expect(manifest?.pubDate).toBeNull();
  });

  it("tra null khi thieu version hoac version khong phai semver", () => {
    expect(parseLatestJson({ platforms: VALID_MANIFEST.platforms })).toBeNull();
    expect(parseLatestJson({ ...VALID_MANIFEST, version: "ban-moi" })).toBeNull();
    expect(parseLatestJson({ ...VALID_MANIFEST, version: "0.2" })).toBeNull();
  });

  it("tra null khi thieu muc windows-x86_64, signature hoac url", () => {
    expect(parseLatestJson({ version: "0.2.0", platforms: {} })).toBeNull();
    expect(
      parseLatestJson({
        version: "0.2.0",
        platforms: { "windows-x86_64": { url: "https://example.com/a.zip" } },
      }),
    ).toBeNull();
    expect(
      parseLatestJson({
        version: "0.2.0",
        platforms: { "windows-x86_64": { signature: "sig" } },
      }),
    ).toBeNull();
  });

  it("tra null khi url khong phai HTTPS — khong tai ban cap nhat qua HTTP", () => {
    expect(
      parseLatestJson({
        version: "0.2.0",
        platforms: {
          "windows-x86_64": {
            signature: "sig",
            url: "http://github.com/hungtqno1/trading-tool/releases/download/v0.2.0/app.nsis.zip",
          },
        },
      }),
    ).toBeNull();
  });

  it("tra null khi dau vao khong phai object", () => {
    expect(parseLatestJson(null)).toBeNull();
    expect(parseLatestJson("0.2.0")).toBeNull();
    expect(parseLatestJson([])).toBeNull();
  });
});

describe("parseLatestJsonText", () => {
  it("parse chuoi JSON tho", () => {
    expect(parseLatestJsonText(JSON.stringify(VALID_MANIFEST))?.version).toBe("0.2.0");
  });

  it("tra null khi chuoi khong phai JSON hop le", () => {
    expect(parseLatestJsonText("{khong-phai-json")).toBeNull();
    expect(parseLatestJsonText("")).toBeNull();
  });
});
