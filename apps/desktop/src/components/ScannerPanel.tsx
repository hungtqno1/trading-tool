import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { canUse } from "@goldpulse/licensing";
import { loadLicenseState, loadSessionState } from "../licensing/licenseStore.js";
import { useAppStore } from "../store.js";
import { useT } from "../i18n.js";
import { getEngine } from "../engine/engine.js";
import {
  DEFAULT_SCAN_LIST,
  SCANNER_ENTRY_TF_MINUTES,
  SCANNER_MAX_SYMBOLS_PER_SWEEP,
  hubScannerDataSource,
  loadScanList,
  maxSymbolsForPlan,
  parseScanList,
  saveScanList,
  ScannerService,
  type ScannerRow,
  type ScannerSkippedSymbol,
} from "../engine/scanner.js";
import type { Regime } from "@goldpulse/backtest";

function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

function formatScore(value: number, lang: string): string {
  return value.toLocaleString(lang === "vi" ? "vi-VN" : "en-US", {
    maximumFractionDigits: 1,
  });
}

function decisionWord(decision: ScannerRow["decision"], t: (key: string) => string): string {
  switch (decision) {
    case "BUY":
      return tx(t, "scanner.decisionBuy", "MUA");
    case "SELL":
      return tx(t, "scanner.decisionSell", "BÁN");
    case "WAIT":
      return tx(t, "scanner.decisionWait", "Chờ");
    case "NO_TRADE":
      return tx(t, "scanner.decisionNoTrade", "Không giao dịch");
    case "INSUFFICIENT_DATA":
    default:
      return tx(t, "scanner.decisionInsufficient", "Chưa đủ dữ liệu");
  }
}

function regimeLabel(regime: Regime | null, t: (key: string) => string): string {
  switch (regime) {
    case "UPTREND":
      return tx(t, "decision.regimeUptrend", "Tăng");
    case "DOWNTREND":
      return tx(t, "decision.regimeDowntrend", "Giảm");
    case "RANGE":
      return tx(t, "decision.regimeRange", "Đi ngang");
    case "HIGH_VOLATILITY":
      return tx(t, "decision.regimeHighVolatility", "Biến động mạnh");
    case "UNCERTAIN":
      return tx(t, "decision.regimeUncertain", "Không rõ");
    default:
      return "—";
  }
}

/**
 * Scanner Panel — V11-5 §9/§10.2 (bước 7, PR4).
 *
 * Đặt dưới Decision Panel trong tab "Quyết định" (không thêm tab thứ 7 —
 * bài học B38). Quét tối đa 10 mã/lượt (Pro 8 / VIP 10 — O-V11-5-4),
 * 0 credit/lượt (chỉ đọc nến đã có trong Hub). Chạy tay bằng nút
 * "Quét ngay" + tự động khi 1 nến M15 đóng (bus candle:close, chặn
 * 1 lần / bucket M15). Free thấy trạng thái khóa.
 *
 * D-64: cổng scanner.realtime = Pro Full ($18) — Pro Execution ($10)
 * không gồm Scanner (FR-29). Dòng khóa ghi rõ "Pro Full" (không ghi
 * "Pro Execution"); R5 rà lại toàn bộ từ ngữ V11-5 ở bước 9.
 *
 * Từ ngữ dùng tx() fallback tiếng Việt (tiền lệ PR1–PR3); R5 rà ở
 * bước 9. Điểm số không phải xác suất thắng — không dùng từ cấm.
 */
export function ScannerPanel(): ReactNode {
  const t = useT();
  const language = useAppStore((s) => s.language);
  const [scanList, setScanList] = useState<string[]>(() => loadScanList());
  const [newSymbol, setNewSymbol] = useState("");
  const [rows, setRows] = useState<ScannerRow[] | null>(null);
  const [skipped, setSkipped] = useState<ScannerSkippedSymbol[]>([]);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSweep, setLastSweep] = useState<{
    tookMs: number;
    scannedAt: number;
    viaWorker: boolean;
  } | null>(null);

  const serviceRef = useRef<ScannerService | null>(null);
  const scanningRef = useRef(false);
  const lastAutoBucketRef = useRef(-1);

  // Gating (mẫu BacktestPanel): canUse sẵn có, không viết lại.
  const entitlement = useMemo(
    () => canUse("scanner.realtime", loadLicenseState(), loadSessionState(), Date.now()),
    [],
  );
  // Admin bypass (audit != null) → quét tối đa 10 mã/lượt (giới hạn hiệu năng TC-35).
  const maxSymbols = !entitlement.allowed
    ? 0
    : entitlement.audit !== null
      ? SCANNER_MAX_SYMBOLS_PER_SWEEP
      : maxSymbolsForPlan(entitlement.effectivePlan);

  const getService = (): ScannerService | null => {
    if (serviceRef.current !== null) return serviceRef.current;
    try {
      const engine = getEngine();
      const source = hubScannerDataSource(
        engine.hub,
        (s) => useAppStore.getState().sourceStates[s]?.source === "demo",
      );
      serviceRef.current = new ScannerService({ dataSource: source });
      return serviceRef.current;
    } catch {
      return null;
    }
  };

  const runScan = async (): Promise<void> => {
    if (!entitlement.allowed || scanningRef.current) return;
    const service = getService();
    if (service === null) return;
    scanningRef.current = true;
    setScanning(true);
    setError(null);
    try {
      const result = await service.scanNow(scanList, maxSymbols);
      setRows(result.rows);
      setSkipped(result.skippedSymbols);
      setLastSweep({
        tookMs: result.tookMs,
        scannedAt: result.scannedAt,
        viaWorker: result.viaWorker,
      });
      if (result.error !== null) setError(result.error);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      scanningRef.current = false;
      setScanning(false);
    }
  };
  const runScanRef = useRef(runScan);
  runScanRef.current = runScan;

  // Tự quét khi 1 nến M15 đóng (§9.1) — bus candle:close phát mỗi nến
  // M1 đóng; chặn 1 lần / bucket M15. Không có engine (test/SSR) thì
  // chỉ quét tay.
  useEffect(() => {
    let off: (() => void) | null = null;
    try {
      const engine = getEngine();
      off = engine.bus.on("candle:close", (c) => {
        const closeTs = c.ts + 60_000;
        const bucket = Math.floor(closeTs / (SCANNER_ENTRY_TF_MINUTES * 60_000));
        if (bucket === lastAutoBucketRef.current) return;
        lastAutoBucketRef.current = bucket;
        void runScanRef.current();
      });
    } catch {
      off = null;
    }
    return () => {
      off?.();
    };
  }, []);

  useEffect(() => {
    return () => {
      serviceRef.current?.dispose();
      serviceRef.current = null;
    };
  }, []);

  const updateList = (next: string[]): void => {
    setScanList(next);
    saveScanList(next);
  };

  const addSymbol = (): void => {
    const parsed = parseScanList([newSymbol]);
    const symbol = parsed[0];
    if (symbol === undefined) return;
    if (scanList.includes(symbol)) return;
    if (scanList.length >= Math.min(maxSymbols, SCANNER_MAX_SYMBOLS_PER_SWEEP)) return;
    setNewSymbol("");
    updateList([...scanList, symbol]);
  };

  const removeSymbol = (symbol: string): void => {
    updateList(scanList.filter((s) => s !== symbol));
  };

  const viewSymbol = (symbol: string): void => {
    const store = useAppStore.getState();
    const cell = store.cells.find((c) => c.symbol === symbol);
    if (cell !== undefined) {
      store.setActiveCell(cell.id);
      return;
    }
    if (store.activeCellId !== "") {
      store.setCellSymbol(store.activeCellId, symbol);
      store.setActiveCell(store.activeCellId);
    }
  };

  const canAdd =
    entitlement.allowed && scanList.length < Math.min(maxSymbols, SCANNER_MAX_SYMBOLS_PER_SWEEP);

  return (
    <section className="gp-scanner" aria-label={tx(t, "scanner.title", "Scanner")}>
      <h3>{tx(t, "scanner.title", "Scanner")}</h3>
      <p className="gp-scanner-note">
        {tx(t, "scanner.zeroCredit", "0 credit/lượt quét — chỉ đọc dữ liệu đã tải")}
      </p>

      {!entitlement.allowed && (
        <p className="gp-scanner-locked">
          {tx(
            t,
            "scanner.locked",
            "Scanner là tính năng Pro Full ($18/tháng) — nâng cấp để quét realtime.",
          )}
        </p>
      )}

      <div className="gp-scanner-list">
        {scanList.map((symbol) => (
          <span key={symbol} className="gp-scanner-chip">
            {symbol}
            {entitlement.allowed && (
              <button
                type="button"
                aria-label={tx(t, "scanner.remove", "Xóa mã") + ` ${symbol}`}
                onClick={() => removeSymbol(symbol)}
              >
                ×
              </button>
            )}
          </span>
        ))}
        {scanList.length === 0 && (
          <span className="gp-scanner-empty">
            {tx(t, "scanner.emptyList", "Chưa có mã nào trong danh sách quét.")}
          </span>
        )}
      </div>

      {entitlement.allowed && (
        <div className="gp-scanner-add">
          <input
            value={newSymbol}
            onChange={(e) => setNewSymbol(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") addSymbol();
            }}
            placeholder={tx(t, "scanner.addPlaceholder", "Thêm mã (vd. XAUUSD)")}
            aria-label={tx(t, "scanner.addPlaceholder", "Thêm mã (vd. XAUUSD)")}
          />
          <button type="button" onClick={addSymbol} disabled={!canAdd}>
            {tx(t, "scanner.add", "Thêm")}
          </button>
          <span className="gp-scanner-limit">
            {tx(t, "scanner.limit", "Tối đa {max} mã/lượt").replace("{max}", String(maxSymbols))}
          </span>
        </div>
      )}

      <div className="gp-scanner-actions">
        <button
          type="button"
          onClick={() => void runScan()}
          disabled={!entitlement.allowed || scanning}
        >
          {scanning
            ? tx(t, "scanner.scanning", "Đang quét…")
            : tx(t, "scanner.scanNow", "Quét ngay")}
        </button>
      </div>

      {error !== null && <p className="gp-scanner-error">{error}</p>}

      {rows !== null && rows.length > 0 && (
        <table className="gp-scanner-table">
          <thead>
            <tr>
              <th>{tx(t, "scanner.colSymbol", "Mã")}</th>
              <th>{tx(t, "scanner.colDecision", "Quyết định")}</th>
              <th>{tx(t, "scanner.colBuyScore", "Điểm MUA")}</th>
              <th>{tx(t, "scanner.colSellScore", "Điểm BÁN")}</th>
              <th>{tx(t, "scanner.colRegime", "Xu hướng")}</th>
              <th>{tx(t, "scanner.colReason", "Lý do chính")}</th>
              <th>{tx(t, "scanner.colView", "Xem")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.symbol}>
                <td>
                  {row.symbol}
                  {row.note !== null && <div className="gp-scanner-row-note">{row.note}</div>}
                </td>
                <td>{decisionWord(row.decision, t)}</td>
                <td>{row.buyScore === null ? "—" : formatScore(row.buyScore, language)}</td>
                <td>{row.sellScore === null ? "—" : formatScore(row.sellScore, language)}</td>
                <td>{regimeLabel(row.regime, t)}</td>
                <td>{row.topReasons.length > 0 ? row.topReasons.join(" · ") : "—"}</td>
                <td>
                  <button type="button" onClick={() => viewSymbol(row.symbol)}>
                    {tx(t, "scanner.view", "Xem")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {rows !== null && rows.length === 0 && (
        <p className="gp-scanner-empty">{tx(t, "scanner.noRows", "Chưa có kết quả quét.")}</p>
      )}

      {skipped.length > 0 && (
        <p className="gp-scanner-skipped">
          {skipped.map((s) => `${s.symbol}: ${s.reason}`).join(" · ")}
        </p>
      )}

      {lastSweep !== null && (
        <p className="gp-scanner-meta">
          {tx(t, "scanner.lastSweep", "Lần quét cuối: {time} · {ms} ms · 0 credit")
            .replace("{time}", new Date(lastSweep.scannedAt).toLocaleTimeString("vi-VN"))
            .replace("{ms}", String(lastSweep.tookMs))}
          {!lastSweep.viaWorker && ` ${tx(t, "scanner.mainThread", "(chạy trên luồng chính)")}`}
        </p>
      )}

      <p className="gp-scanner-disclaimer">
        {tx(t, "scanner.disclaimer", "Không phải khuyến nghị đầu tư.")}
      </p>
    </section>
  );
}

// Re-export mặc định để dùng lại ở test render (không bắt buộc).
export const SCANNER_DEFAULT_LIST = DEFAULT_SCAN_LIST;
