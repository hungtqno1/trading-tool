import type { ContractSpec } from "./contract-specs.js";

/**
 * Kho thong so hop dong — V11-1b §7.3 (thiet ke R3).
 *
 * SQLite impl la method tren SqlJsCandleStore (saveContractSpec /
 * getContractSpec / listContractSpecs, DDL tu §1.3); ban bo nho
 * duoi day dung cho test/fallback. Hub KHONG cam DB: engine doc
 * spec tu store roi dua vao Hub qua setContractSpec (§7.3).
 */
export interface ContractSpecStore {
  /** Luu (ghi de theo symbol) 1 spec. */
  save(spec: ContractSpec): void;
  /** Spec cua symbol, hoac null khi chua co. */
  get(symbol: string): ContractSpec | null;
  /** Tat ca spec, sap xep theo symbol tang dan. */
  list(): ContractSpec[];
}

/** Ban implement chay trong Node (Map), dung cho test + fallback bo nho. */
export class InMemoryContractSpecStore implements ContractSpecStore {
  private readonly data = new Map<string, ContractSpec>();

  save(spec: ContractSpec): void {
    this.data.set(spec.symbol, { ...spec });
  }

  get(symbol: string): ContractSpec | null {
    const spec = this.data.get(symbol);
    return spec === undefined ? null : { ...spec };
  }

  list(): ContractSpec[] {
    return [...this.data.values()]
      .sort((a, b) => (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0))
      .map((s) => ({ ...s }));
  }
}
