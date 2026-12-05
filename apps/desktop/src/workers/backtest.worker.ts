/**
 * Backtest Worker — V11-5 §10 (buoc 9, PR5).
 *
 * Worker mong: moi logic chay nam trong `handleBacktestWorkerMessage`
 * (apps/desktop/src/engine/backtest-worker-handler.ts — test duoc truc
 * tiep trong Node). Worker chi noi onmessage → logic → postMessage,
 * khong doc Hub truc tiep (nen do luong chinh doc tu Hub/demo roi gui
 * sang — §10). Loi tinh toan → {type:"error"} de UI hien loi.
 */
import {
  handleBacktestWorkerMessage,
  type BacktestWorkerRequest,
  type BacktestWorkerResponse,
} from "../engine/backtest-worker-handler.js";

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<BacktestWorkerRequest>) => void) | null;
  postMessage: (message: BacktestWorkerResponse) => void;
};

scope.onmessage = (event) => {
  const result = handleBacktestWorkerMessage(event.data);
  scope.postMessage(result);
};
