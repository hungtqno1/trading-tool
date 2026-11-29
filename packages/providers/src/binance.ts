import type {
  Candle,
  IMarketDataProvider,
  ObservableLike,
  ProviderStatus,
  Tick,
} from "@goldpulse/core";
import { createStatusSubject, PHASE0_NOT_IMPLEMENTED } from "./base.js";

/**
 * Binance Spot WebSocket — coin BTCUSDT, ETHUSDT... (doc muc 6). Mien phi, khong can key cho du lieu cong khai. WSS @trade / @kline_1m; REST /api/v3/klines cho lich su.
 * Giai doan 0: SKELETON — chua goi mang that, chua xu ly API key.
 * API key (neu can) se luu bang Windows Credential Manager (NFR-08),
 * KHONG hard-code, KHONG ghi vao log.
 */
export class BinanceProvider implements IMarketDataProvider {
  readonly id = "binance";
  private readonly subject = createStatusSubject();

  get status$(): ObservableLike<ProviderStatus> {
    return this.subject.status$;
  }

  async symbols(): Promise<string[]> {
    return ["BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT"];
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
