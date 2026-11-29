import type {
  Candle,
  IMarketDataProvider,
  ObservableLike,
  ProviderStatus,
  Tick,
} from "@goldpulse/core";
import { createStatusSubject, PHASE0_NOT_IMPLEMENTED } from "./base.js";

/**
 * AllTick — phuong an thay the cho vang XAUUSD tick, forex, coin (doc muc 6). REST + WebSocket, co goi mien phi thu nghiem.
 * Giai doan 0: SKELETON — chua goi mang that, chua xu ly API key.
 * API key (neu can) se luu bang Windows Credential Manager (NFR-08),
 * KHONG hard-code, KHONG ghi vao log.
 */
export class AllTickProvider implements IMarketDataProvider {
  readonly id = "alltick";
  private readonly subject = createStatusSubject();

  get status$(): ObservableLike<ProviderStatus> {
    return this.subject.status$;
  }

  async symbols(): Promise<string[]> {
    return ["XAUUSD", "XAGUSD", "BTCUSDT", "ETHUSDT"];
  }

  async connect(): Promise<void> {
    throw new Error(`[${this.id}] ${PHASE0_NOT_IMPLEMENTED}`);
  }

  subscribe(_symbols: string[], _onTick: (t: Tick) => void): () => void {
    throw new Error(`[${this.id}] ${PHASE0_NOT_IMPLEMENTED}`);
  }

  async history(_symbol: string, _tf: "1m", _from: number, _to: number): Promise<Candle[]> {
    throw new Error(`[${this.id}] ${PHASE0_NOT_IMPLEMENTED}`);
  }

  async serverTime(): Promise<number> {
    throw new Error(`[${this.id}] ${PHASE0_NOT_IMPLEMENTED}`);
  }
}
