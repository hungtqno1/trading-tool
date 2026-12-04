/**
 * Scanner Worker — V11-5 §9.4 (bước 7, PR4).
 *
 * Worker mỏng: mọi logic quét nằm trong `handleScannerWorkerMessage`
 * (apps/desktop/src/engine/scanner.ts — test được trực tiếp trong Node).
 * Worker chỉ nối onmessage → logic → postMessage, không đọc Hub trực
 * tiếp (nến do luồng chính đọc từ Hub rồi gửi sang — §9.4).
 *
 * Tính toán bằng package thuần (decision/regime/mtf/indicators/backtest
 * — không DOM, không Tauri). Lỗi tính toán → {type:"error"} để UI hiện
 * lỗi, không crash app; service tạo lại worker 1 lần khi worker chết.
 */
import {
  handleScannerWorkerMessage,
  type ScannerWorkerRequest,
  type ScannerWorkerResponse,
} from "../engine/scanner.js";

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<ScannerWorkerRequest>) => void) | null;
  postMessage: (message: ScannerWorkerResponse) => void;
};

scope.onmessage = (event) => {
  try {
    const result = handleScannerWorkerMessage(event.data);
    scope.postMessage({ type: "result", result });
  } catch (err) {
    scope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
