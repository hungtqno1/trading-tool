import type {
  Candle,
  HistoryTimeframe,
  IMarketDataProvider,
  ObservableLike,
  ProviderStatus,
  Tick,
} from "@goldpulse/core";
import { createStatusSubject, PHASE0_NOT_IMPLEMENTED } from "./base.js";

/**
 * MetaTrader 5 — cau noi cuc bo doc gia tu terminal MT5 (doc muc 6). Gia trung broker; la nen cho vao lenh v2.0 (ngoai pham vi v1.0).
 * Giai doan 0: SKELETON — chua goi mang that, chua xu ly API key.
 * API key (neu can) se luu bang Windows Credential Manager (NFR-08),
 * KHONG hard-code, KHONG ghi vao log.
 */
export class Mt5BridgeProvider implements IMarketDataProvider {
  readonly id = "mt5";
  private readonly subject = createStatusSubject();

  get status$(): ObservableLike<ProviderStatus> {
    return this.subject.status$;
  }

  async symbols(): Promise<string[]> {
    return [];
  }

  async connect(): Promise<void> {
    throw new Error(`[${this.id}] ${PHASE0_NOT_IMPLEMENTED}`);
  }

  subscribe(_symbols: string[], _onTick: (t: Tick) => void): () => void {
    throw new Error(`[${this.id}] ${PHASE0_NOT_IMPLEMENTED}`);
  }

  async history(
    _symbol: string,
    _tf: HistoryTimeframe,
    _from: number,
    _to: number,
  ): Promise<Candle[]> {
    throw new Error(`[${this.id}] ${PHASE0_NOT_IMPLEMENTED}`);
  }

  async serverTime(): Promise<number> {
    throw new Error(`[${this.id}] ${PHASE0_NOT_IMPLEMENTED}`);
  }
}
