/**
 * Helper file .json cho desktop (browser/Tauri webview, GĐ5 nhóm C):
 * tải file xuống + chọn file để nhập. Không dùng trong packages/*.
 */

/** Tải chuỗi JSON xuống thành file (qua Blob + thẻ <a> tạm). */
export function downloadJsonFile(filename: string, json: string): void {
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Mở hộp chọn file .json, đọc nội dung thành chuỗi.
 * Trả null khi người dùng hủy chọn (không phải lỗi). Throw Error
 * tiếng Việt khi không đọc được file.
 */
export function pickJsonFile(): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      file
        .text()
        .then((text) => resolve(text))
        .catch(() => reject(new Error("Không đọc được file đã chọn")));
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}
