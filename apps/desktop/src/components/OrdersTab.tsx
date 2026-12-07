/**
 * Tab Lệnh (Orders) — GD8 S2: Intents + Vi the dang mo (PAPER ONLY o GD8,
 * bo loc co ca Live de san cho S3). Khong props: doc useExecutionStore().
 */
import { useMemo, useState } from "react";
import type { ExecutionIntent } from "@goldpulse/execution";
import { useExecutionStore } from "../engine/executionStore.js";
import { useAppStore } from "../store.js";
import { useT } from "../i18n.js";
import {
  formatDateTime,
  formatPrice,
  formatUsd,
  shortOrderId,
  sideLabel,
  stateLabel,
} from "./execution-format.js";

type ModeFilter = "PAPER" | "LIVE" | "ALL";

function intentMode(intent: ExecutionIntent): "PAPER" | "LIVE" {
  return intent.isPaper ? "PAPER" : "LIVE";
}

/**
 * Nhan qua useT(); key chua co trong dictionary cua nhom A thi dung
 * tieng Viet truc tiep (fallback) — danh sach key xem bao cao nhom D.
 */
function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

export function OrdersTab() {
  const t = useT();
  const language = useAppStore((s) => s.language);
  const intents = useExecutionStore((s) => s.intents);
  const positions = useExecutionStore((s) => s.positions);
  const [filter, setFilter] = useState<ModeFilter>("PAPER");

  const shownIntents = useMemo(
    () =>
      intents
        .filter((intent) => filter === "ALL" || intentMode(intent) === filter)
        .slice()
        .sort((a, b) => b.createdAt - a.createdAt),
    [intents, filter],
  );
  const shownPositions = useMemo(
    () =>
      positions
        .filter((pos) => filter === "ALL" || (pos.isPaper ? "PAPER" : "LIVE") === filter)
        .slice()
        .sort((a, b) => b.openedAt - a.openedAt),
    [positions, filter],
  );

  return (
    <div className="gp-alerts">
      <div className="gp-alert-head">
        <strong>Lệnh</strong>
        <label className="gp-alert-sound">
          Chế độ
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as ModeFilter)}
            aria-label="Lọc theo chế độ"
          >
            <option value="PAPER">Paper</option>
            <option value="LIVE">Live</option>
            <option value="ALL">Tất cả</option>
          </select>
        </label>
      </div>

      <div className="gp-alert-section">Lệnh đã tạo (Intents)</div>
      {shownIntents.length === 0 ? (
        <p>Chưa có lệnh nào.</p>
      ) : (
        <table className="gp-stats-table">
          <thead>
            <tr>
              <th>Thời gian</th>
              <th>Mã</th>
              <th>Hướng</th>
              <th>Quy tắc</th>
              <th>Giá vào</th>
              <th>SL / TP</th>
              <th>Lot</th>
              <th>Trạng thái</th>
              <th>Giá khớp</th>
              <th>Lý do từ chối</th>
            </tr>
          </thead>
          <tbody>
            {shownIntents.map((intent) => (
              <tr key={intent.id}>
                <td>{formatDateTime(intent.createdAt)}</td>
                <td>
                  {intent.symbol} {intent.isPaper && <span className="gp-alert-state">PAPER</span>}
                  {intent.isAdminTest && <span className="gp-alert-state"> (admin test)</span>}
                </td>
                <td>{sideLabel(intent.side, language)}</td>
                <td title={intent.id}>{intent.ruleId}</td>
                <td>{formatPrice(intent.entryPrice)}</td>
                <td>
                  {formatPrice(intent.stopLoss)} / {formatPrice(intent.takeProfit)}
                </td>
                <td>{intent.lot !== null ? intent.lot : "—"}</td>
                <td>{stateLabel(intent.state, language)}</td>
                <td>{formatPrice(intent.fillPrice)}</td>
                <td>{intent.rejectReason ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="gp-alert-note">
        Mã lệnh rút gọn: vd. {shownIntents[0] ? shortOrderId(shownIntents[0].id) : "—"} — xem đủ mã
        lệnh trong hộp xác nhận.
      </p>

      <div className="gp-alert-section">Vị thế đang mở</div>
      {shownPositions.length === 0 ? (
        <p>Không có vị thế đang mở.</p>
      ) : (
        <table className="gp-stats-table">
          <thead>
            <tr>
              <th>Ticket</th>
              <th>Mã</th>
              <th>Hướng</th>
              <th>Khối lượng</th>
              <th>Giá mở</th>
              <th>Giá hiện tại</th>
              <th>SL / TP</th>
              <th>PnL</th>
            </tr>
          </thead>
          <tbody>
            {shownPositions.map((pos) => (
              <tr key={pos.ticket}>
                <td>
                  {pos.ticket}
                  {pos.isExternal && <span className="gp-alert-state"> (ngoài)</span>}
                </td>
                <td>
                  {pos.symbol} {pos.isPaper && <span className="gp-alert-state">PAPER</span>}
                </td>
                <td>{sideLabel(pos.side, language)}</td>
                <td>{pos.volume}</td>
                <td>{formatPrice(pos.priceOpen)}</td>
                <td>{formatPrice(pos.priceCurrent)}</td>
                <td>
                  {formatPrice(pos.stopLoss)} / {formatPrice(pos.takeProfit)}
                </td>
                <td style={{ color: pos.profit >= 0 ? "var(--up)" : "var(--down)" }}>
                  {formatUsd(pos.profit)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="gp-disclaimer">{tx(t, "disclaimer", "Không phải khuyến nghị đầu tư.")}</p>
    </div>
  );
}
