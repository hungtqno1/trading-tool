/**
 * Mt5SymbolMap — S3 §3 (PR C, buoc 5).
 *
 * Map symbol GoldPulse -> symbol broker, THEO account (login HELLO
 * khac thi map cu khong dung). App KHONG doan ten symbol broker (khong
 * co danh sach hau to hard-code): nguoi dung chon tu GET_SYMBOLS
 * (Market Watch) khi GET_SYMBOL_SPEC tra found:false.
 *
 * Map xay ra o SERVICE (khong phai transport): confirmIntent (live)
 * goi resolve() truoc router.send(); chua map -> REJECTED.
 *
 * Spec broker duoc ghi 2 noi:
 * - `mt5_symbol_map` (hang map day du: digits/point/stopsLevel...) —
 *   nguon chinh cho RiskGate (getSpec) + kiem stopsLevel.
 * - `contract_specs` (ContractSpecStore, source "broker",
 *   verifiedByUser false — S3 khong tu xac nhan ho; viec xac nhan
 *   theo broker van la cua nguoi dung o form V11-4b).
 *
 * Spec het han 7 ngay (DEFAULT_CONTRACT_SPEC_MAX_AGE_MS): getSpec tra
 * null khi het han (fail-closed); refresh nen qua refreshStaleSpecs()
 * (goi khi EA noi / mo app) — khong chan lenh neu spec con han.
 */

import {
  DEFAULT_CONTRACT_SPEC_MAX_AGE_MS,
  isValidContractSpec,
  type ContractSpec,
  type ContractSpecStore,
} from "@goldpulse/core";
import type { SymbolSpec } from "@goldpulse/risk";
import {
  LocalTransport,
  Mt5SymbolNotFoundError,
  type BrokerSymbolSpec,
} from "@goldpulse/providers/src/mt5/local-transport.js";
import { type Mt5Store, type Mt5SymbolMapRow } from "./mt5-store.js";

/** Symbol GoldPulse ho tro map (khong map symbol ngoai danh sach nay). */
export const MT5_MAPPABLE_SYMBOLS = ["XAUUSD", "XAGUSD", "BTCUSDT", "ETHUSDT"] as const;

export interface Mt5SymbolMapDeps {
  store: Mt5Store;
  specStore: ContractSpecStore;
  transport: LocalTransport;
  nowMs?: () => number;
}

/**
 * Lam tron gia ve buoc tick cua broker (digits de tranh float dust).
 * Gia khong hop le -> tra lai gia goc (EA OrderCheck kiem lai).
 */
export function roundPriceToTick(price: number, tickSize: number, digits: number): number {
  if (!Number.isFinite(price) || !Number.isFinite(tickSize) || tickSize <= 0) return price;
  const rounded = Math.round(price / tickSize) * tickSize;
  return Number(rounded.toFixed(Math.max(0, Math.min(8, digits))));
}

/**
 * Lam tron volume XUONG theo volumeStep cua broker; kep trong
 * [volumeMin, volumeMax]; nho hon volumeMin sau khi lam tron -> null
 * (khong gui lenh volume khong hop le).
 */
export function roundVolumeDown(
  volume: number,
  volumeStep: number,
  volumeMin: number,
  volumeMax: number,
): number | null {
  if (!Number.isFinite(volume) || !Number.isFinite(volumeStep) || volumeStep <= 0) return null;
  const steps = Math.floor(volume / volumeStep + 1e-9);
  const rounded = Number((steps * volumeStep).toFixed(8));
  if (rounded < volumeMin) return null;
  return Math.min(rounded, volumeMax);
}

export class Mt5SymbolMap {
  private readonly store: Mt5Store;
  private readonly specStore: ContractSpecStore;
  private readonly transport: LocalTransport;
  private readonly nowMs: () => number;

  constructor(deps: Mt5SymbolMapDeps) {
    this.store = deps.store;
    this.specStore = deps.specStore;
    this.transport = deps.transport;
    this.nowMs = deps.nowMs ?? Date.now;
  }

  /** Broker symbol da map cho symbol GoldPulse + account (null = chua map). */
  resolve(goldpulseSymbol: string, accountId: string): string | null {
    return this.store.getSymbolMap(goldpulseSymbol, accountId)?.brokerSymbol ?? null;
  }

  getMapRow(goldpulseSymbol: string, accountId: string): Mt5SymbolMapRow | null {
    return this.store.getSymbolMap(goldpulseSymbol, accountId);
  }

  /** Tat ca map cua 1 account (UI checklist + Settings). */
  listMaps(accountId: string): Mt5SymbolMapRow[] {
    return this.store.listSymbolMaps(accountId);
  }

  /**
   * Spec broker dang dung duoc cho RiskGate (doc tu map row): null khi
   * chua map / spec het han 7 ngay / spec khong hop le. Spec het han
   * KHONG dung de tinh size (usableContractSpec).
   */
  getSpec(goldpulseSymbol: string, accountId: string, nowMs?: number): SymbolSpec | null {
    const row = this.store.getSymbolMap(goldpulseSymbol, accountId);
    if (row === null) return null;
    const now = nowMs ?? this.nowMs();
    if (row.updatedAt > now || now - row.updatedAt > DEFAULT_CONTRACT_SPEC_MAX_AGE_MS) {
      return null;
    }
    return {
      symbol: row.goldpulseSymbol,
      tickSize: row.tickSize,
      tickValue: row.tickValue,
      volumeMin: row.volumeMin,
      volumeMax: row.volumeMax,
      volumeStep: row.volumeStep,
      digits: row.digits,
      stopsLevel: row.stopsLevel,
      contractSize: row.contractSize,
    };
  }

  /** Spec da ghi vao contract_specs (de UI/form V11-4b doc). */
  getContractSpec(goldpulseSymbol: string): ContractSpec | null {
    return this.specStore.get(goldpulseSymbol);
  }

  /**
   * Lay spec tu EA cho 1 broker symbol roi luu map + contract_specs.
   * Broker khong co symbol -> Mt5SymbolNotFoundError (UI mo danh sach
   * GET_SYMBOLS). Spec thieu truong bat buoc -> Error mo ta ro.
   */
  async fetchAndSet(
    goldpulseSymbol: string,
    brokerSymbol: string,
    accountId: string,
    accountCurrency: string,
  ): Promise<Mt5SymbolMapRow> {
    const spec = await this.transport.getSymbolSpec(brokerSymbol);
    const row = toMapRow(goldpulseSymbol, brokerSymbol, accountId, spec, this.nowMs());
    const contractSpec: ContractSpec = {
      symbol: goldpulseSymbol,
      brokerSymbol,
      tickSize: row.tickSize,
      tickValue: row.tickValue,
      contractSize: row.contractSize,
      volumeMin: row.volumeMin,
      volumeMax: row.volumeMax,
      volumeStep: row.volumeStep,
      quoteCurrency: spec.currencyProfit ?? spec.currencyBase ?? accountCurrency,
      accountCurrency,
      source: "broker",
      verifiedByUser: false,
      fetchedAt: row.updatedAt,
    };
    if (!isValidContractSpec(contractSpec)) {
      throw new Error(
        `Spec broker cho ${brokerSymbol} khong hop le (thieu truong bat buoc) — khong luu map`,
      );
    }
    // Chi luu khi ca 2 dang deu hop le (khong luu nua chung).
    this.store.setSymbolMap(row);
    this.specStore.save(contractSpec);
    return row;
  }

  /** Danh sach symbol trong Market Watch cua broker (de nguoi dung chon). */
  async listBrokerSymbols(): Promise<string[]> {
    return this.transport.getSymbols();
  }

  /**
   * Refresh nen cac spec het han cua 1 account (goi khi EA noi / mo
   * app): spec nao lay lai duoc thi cap nhat; that bai thi giu spec cu
   * (het han -> getSpec van null, lenh live bi chan ro ly do). Khong
   * bao gio throw (refresh nen khong duoc lam hong flow chinh).
   */
  async refreshStaleSpecs(accountId: string): Promise<{ refreshed: number; failed: number }> {
    const now = this.nowMs();
    let refreshed = 0;
    let failed = 0;
    for (const row of this.store.listSymbolMaps(accountId)) {
      if (now - row.updatedAt <= DEFAULT_CONTRACT_SPEC_MAX_AGE_MS) continue;
      try {
        const spec = await this.transport.getSymbolSpec(row.brokerSymbol);
        const next = toMapRow(row.goldpulseSymbol, row.brokerSymbol, accountId, spec, now);
        this.store.setSymbolMap(next);
        refreshed++;
      } catch {
        failed++;
      }
    }
    return { refreshed, failed };
  }

  /**
   * Kiem stopsLevel truoc khi gui lenh live (§3.3, R-05): SL/TP phai
   * cach gia vao it nhat stopsLevel * point; vi pham -> tra ly do
   * (service chuyen thanh REJECTED). SL/TP null = khong kiem.
   */
  checkStopsLevel(
    row: Mt5SymbolMapRow,
    entryPrice: number,
    stopLoss: number | null,
    takeProfit: number | null,
  ): string | null {
    const minDistance = row.stopsLevel * row.point;
    if (minDistance <= 0) return null;
    if (stopLoss !== null && Math.abs(entryPrice - stopLoss) < minDistance) {
      return (
        `Stop Loss cách giá vào chưa đủ ${row.stopsLevel} point ` +
        `(tối thiểu ${minDistance} theo broker — stopsLevel ${row.stopsLevel})`
      );
    }
    if (takeProfit !== null && Math.abs(takeProfit - entryPrice) < minDistance) {
      return (
        `Take Profit cách giá vào chưa đủ ${row.stopsLevel} point ` +
        `(tối thiểu ${minDistance} theo broker — stopsLevel ${row.stopsLevel})`
      );
    }
    return null;
  }
}

/** Build map row tu spec EA; nem loi khi thieu truong bat buoc. */
function toMapRow(
  goldpulseSymbol: string,
  brokerSymbol: string,
  accountId: string,
  spec: BrokerSymbolSpec,
  nowMs: number,
): Mt5SymbolMapRow {
  const num = (v: number | null): number | null =>
    typeof v === "number" && Number.isFinite(v) ? v : null;
  const tickSize = num(spec.tickSize);
  const tickValue = num(spec.tickValue);
  const contractSize = num(spec.contractSize);
  const volumeMin = num(spec.volumeMin);
  const volumeMax = num(spec.volumeMax);
  const volumeStep = num(spec.volumeStep);
  const digits = num(spec.digits);
  const point = num(spec.point);
  const stopsLevel = num(spec.stopsLevel);
  const invalid =
    tickSize === null ||
    tickSize <= 0 ||
    tickValue === null ||
    tickValue < 0 ||
    contractSize === null ||
    contractSize <= 0 ||
    volumeMin === null ||
    volumeMin < 0 ||
    volumeMax === null ||
    volumeMax <= (volumeMin ?? 0) ||
    volumeStep === null ||
    volumeStep <= 0 ||
    digits === null ||
    digits < 0 ||
    point === null ||
    point <= 0 ||
    stopsLevel === null ||
    stopsLevel < 0;
  if (invalid) {
    throw new Error(
      `Spec broker cho ${brokerSymbol} thieu truong bat buoc (digits/point/tick/volume/stopsLevel)`,
    );
  }
  return {
    goldpulseSymbol,
    brokerSymbol,
    accountId,
    tickSize: tickSize as number,
    tickValue: tickValue as number,
    contractSize: contractSize as number,
    volumeMin: volumeMin as number,
    volumeMax: volumeMax as number,
    volumeStep: volumeStep as number,
    digits: digits as number,
    point: point as number,
    stopsLevel: stopsLevel as number,
    updatedAt: nowMs,
  };
}

export { Mt5SymbolNotFoundError };
