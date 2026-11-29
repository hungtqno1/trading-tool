import { useAppStore } from "../store.js";

/** Màn hình lần đầu mở app — tuyên bố rủi ro (doc mục 1, mục 9). */
export function FirstRunModal() {
  const { firstRunAck, ackFirstRun } = useAppStore();
  if (firstRunAck) return null;
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Tuyên bố rủi ro">
      <div className="modal">
        <h2>Chào mừng đến GoldPulse Desktop</h2>
        <div className="risk">
          <strong>⚠ Cảnh báo rủi ro:</strong> Giao dịch vàng / coin dùng đòn bẩy có rủi ro mất vốn
          cao. GoldPulse Desktop chỉ phân tích và cảnh báo —
          <strong> không phải khuyến nghị đầu tư</strong>, không tự đặt lệnh giao dịch.
        </div>
        <p>
          Giai đoạn 0: app đang ở dạng khung giao diện, chưa có dữ liệu realtime. Chọn nguồn dữ liệu
          và preset mẫu sẽ có ở màn này từ Giai đoạn 5.
        </p>
        <button onClick={ackFirstRun}>Tôi đã hiểu — tiếp tục</button>
      </div>
    </div>
  );
}
