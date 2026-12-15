import { describe, expect, it, vi } from "vitest";
import { saveJsonFile } from "./json-file.js";

describe("saveJsonFile", () => {
  it("ngoai Tauri: Blob download, tra ten file", async () => {
    const downloadFn = vi.fn();
    const path = await saveJsonFile("a.json", "{}", { isTauri: false, downloadFn });
    expect(downloadFn).toHaveBeenCalledWith("a.json", "{}");
    expect(path).toBe("a.json");
  });

  it("trong Tauri: invoke save_export_file, tra duong dan day du", async () => {
    const invokeFn = vi.fn(async () => "C:\\Users\\x\\Downloads\\a.json");
    const path = await saveJsonFile("a.json", "{}", { isTauri: true, invokeFn });
    expect(invokeFn).toHaveBeenCalledWith("save_export_file", {
      filename: "a.json",
      content: "{}",
    });
    expect(path).toBe("C:\\Users\\x\\Downloads\\a.json");
  });

  it("invoke tra gia tri la: fallback ten file", async () => {
    const path = await saveJsonFile("a.json", "{}", {
      isTauri: true,
      invokeFn: async () => null,
    });
    expect(path).toBe("a.json");
  });
});
