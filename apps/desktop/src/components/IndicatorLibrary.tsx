import { useMemo, useState } from "react";
import { candleVolumeKind, timeframeToMs } from "@goldpulse/core";
import { INDICATOR_REGISTRY, MAX_INDICATORS_PER_CHART } from "@goldpulse/indicators";
import type { IndicatorGroup } from "@goldpulse/indicators";
import { useAppStore, type ChartCellState } from "../store.js";
import { getEngine } from "../engine/engine.js";
import "./chart.css";

/** Nhom B — Modal thu vien chi bao (GD3, dac ta muc 6). */

const GROUPS: readonly IndicatorGroup[] = [
  "Xu hướng",
  "Biến động",
  "Động lượng",
  "Sức mạnh xu hướng",
  "Khối lượng",
  "Cấu trúc",
  "AI",
];

/**
 * Ghi diagnostic khi them chi bao (phong thu man hinh den: de lai dau
 * vet neu app treo ngay sau khi them — defId/ma/khung/nguon/so nen/
 * volumeKind nen moi nhat). Khong ghi key/token. Loi ghi thi bo qua.
 */
function logIndicatorAdded(cell: ChartCellState, defId: string): void {
  try {
    const engine = getEngine();
    const candles = engine.candles(cell.symbol, timeframeToMs(cell.timeframe) / 60000);
    const last = candles[candles.length - 1];
    engine.logDiagnostic("indicator-added", {
      defId,
      symbol: cell.symbol,
      timeframe: cell.timeframe,
      sourceMode: useAppStore.getState().sourceMode,
      candleCount: candles.length,
      volumeKind: last === undefined ? null : candleVolumeKind(last),
    });
  } catch {
    // Engine chua khoi tao / diagnostic loi: khong chan viec them chi bao.
  }
}

export function IndicatorLibrary() {
  const libraryOpen = useAppStore((s) => s.libraryOpen);
  const closeLibrary = useAppStore((s) => s.closeLibrary);
  const activeCellId = useAppStore((s) => s.activeCellId);
  const cells = useAppStore((s) => s.cells);
  const addIndicator = useAppStore((s) => s.addIndicator);
  const notice = useAppStore((s) => s.notice);

  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<IndicatorGroup | "Tất cả">("Tất cả");

  const activeCell = cells.find((c) => c.id === activeCellId);
  const count = activeCell?.indicators.length ?? 0;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return INDICATOR_REGISTRY.filter((meta) => {
      if (group !== "Tất cả" && meta.group !== group) return false;
      if (q === "") return true;
      return (
        meta.name.toLowerCase().includes(q) ||
        meta.id.toLowerCase().includes(q) ||
        meta.signalNote.toLowerCase().includes(q)
      );
    });
  }, [query, group]);

  if (!libraryOpen) return null;

  return (
    <div className="modal-backdrop" onClick={closeLibrary}>
      <div
        className="modal"
        role="dialog"
        aria-label="Thư viện chỉ báo"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h2>Thư viện chỉ báo</h2>
          <span className="count">
            Đang có {count}/{MAX_INDICATORS_PER_CHART}
          </span>
          <button type="button" onClick={closeLibrary}>
            Đóng
          </button>
        </div>
        <div className="modal-body">
          <input
            className="lib-search"
            type="text"
            placeholder="Tìm chỉ báo… (tên, mã, tín hiệu)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="lib-groups">
            <button
              type="button"
              className={group === "Tất cả" ? "active" : ""}
              onClick={() => setGroup("Tất cả")}
            >
              Tất cả
            </button>
            {GROUPS.map((g) => (
              <button
                key={g}
                type="button"
                className={group === g ? "active" : ""}
                onClick={() => setGroup(g)}
              >
                {g}
              </button>
            ))}
          </div>
          {notice !== null && <div className="notice">{notice}</div>}
          <div className="lib-list">
            {filtered.map((meta) => (
              <div
                key={meta.id}
                className="lib-row"
                title={`${meta.signalNote} — Mặc định: ${Object.entries(meta.defaults)
                  .map(([k, v]) => `${k}=${v}`)
                  .join(", ")}`}
              >
                <div className="lib-info">
                  <span className="lib-name">{meta.name}</span>
                  <span className="lib-group">{meta.group}</span>
                  <div className="lib-signal">{meta.signalNote}</div>
                  {meta.unavailableReason !== undefined && (
                    <div className="lib-signal">{meta.unavailableReason}</div>
                  )}
                  <div className="lib-detail">
                    Mặc định:{" "}
                    {Object.entries(meta.defaults)
                      .map(([k, v]) => `${k}=${v}`)
                      .join(", ")}
                  </div>
                  <div className="lib-warmup">Cần {meta.warmup} nến để có giá trị.</div>
                </div>
                <button
                  type="button"
                  disabled={meta.unavailableReason !== undefined}
                  title={meta.unavailableReason !== undefined ? meta.unavailableReason : undefined}
                  onClick={() => {
                    if (activeCell !== undefined && addIndicator(activeCell.id, meta.id)) {
                      logIndicatorAdded(activeCell, meta.id);
                    }
                  }}
                >
                  Thêm
                </button>
              </div>
            ))}
            {filtered.length === 0 && <div className="lib-signal">Không tìm thấy chỉ báo nào.</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
