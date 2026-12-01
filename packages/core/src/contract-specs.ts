/**
 * Thong so hop dong — thiet ke R3 V11-0 §1.1 (doc v1.1 §B2, D2).
 *
 * Quy tac D2: KHONG gia dinh moi broker giong nhau. `brokerSymbol`
 * la MA THAT tren broker (vd. "GOLD" / "XAUUSD.r") va phai duoc
 * CAU HINH (tu broker / provider / nhap tay) — khong co code nao
 * tu doan ma broker tu symbol chung. `source` ghi ro spec lay tu
 * dau; `fetchedAt` de biet spec da cu (spec cu thi khong dung
 * de tinh size).
 */
export interface ContractSpec {
  /** Ma chung, vd. "XAUUSD". */
  symbol: string;
  /** Ma that tren broker, vd. "GOLD" / "XAUUSD.r" — cau hinh, khong doan. */
  brokerSymbol: string;
  /** Buoc gia nho nhat (vd. 0.01 cho XAUUSD). */
  tickSize: number;
  /** Gia tri 1 tick, theo account currency. */
  tickValue: number;
  /** Kich co 1 hop dong (vd. 100 oz cho XAUUSD). */
  contractSize: number;
  /** Khoi luong toi thieu cho 1 lenh. */
  volumeMin: number;
  /** Khoi luong toi da cho 1 lenh. */
  volumeMax: number;
  /** Buoc tang khoi luong. */
  volumeStep: number;
  /** Tien te tai khoan. */
  currency: string;
  /** Spec lay tu dau: broker / provider / nhap tay. */
  source: "broker" | "provider" | "manual";
  /** Thoi diem lay spec (epoch ms) — spec cu thi khong dung de tinh size. */
  fetchedAt: number;
}

/** Kiem tra cau truc ContractSpec (dung khi doc spec tu broker/provider/file cau hinh). */
export function isValidContractSpec(value: unknown): value is ContractSpec {
  if (typeof value !== "object" || value === null) return false;
  const s = value as Record<string, unknown>;
  const num = (key: string): number | null => {
    const v = s[key];
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  };
  const tickSize = num("tickSize");
  const tickValue = num("tickValue");
  const contractSize = num("contractSize");
  const volumeMin = num("volumeMin");
  const volumeMax = num("volumeMax");
  const volumeStep = num("volumeStep");
  const fetchedAt = num("fetchedAt");
  if (
    typeof s["symbol"] !== "string" ||
    s["symbol"] === "" ||
    typeof s["brokerSymbol"] !== "string" ||
    s["brokerSymbol"] === "" ||
    typeof s["currency"] !== "string" ||
    s["currency"] === "" ||
    (s["source"] !== "broker" && s["source"] !== "provider" && s["source"] !== "manual") ||
    tickSize === null ||
    tickValue === null ||
    contractSize === null ||
    volumeMin === null ||
    volumeMax === null ||
    volumeStep === null ||
    fetchedAt === null
  ) {
    return false;
  }
  return (
    tickSize > 0 &&
    tickValue >= 0 &&
    contractSize > 0 &&
    volumeMin >= 0 &&
    volumeMax > volumeMin &&
    volumeStep > 0 &&
    fetchedAt >= 0
  );
}

/** Parse ContractSpec tu JSON; nem loi khi sai cau truc hoac gia tri khong hop le. */
export function parseContractSpec(json: string): ContractSpec {
  const parsed: unknown = JSON.parse(json);
  if (!isValidContractSpec(parsed)) {
    throw new Error("ContractSpec JSON khong hop le: thieu truong, sai kieu hoac gia tri vo ly");
  }
  return parsed;
}

/**
 * Thoi han mac dinh cua 1 spec (V11-1, gia tri khoi tao): 7 ngay.
 * Spec cu hon thi khong dung de tinh size (doc v1.1 §D, thiet ke
 * R3 §1.5) — phai lay lai tu provider/manual config hoac broker (GD9).
 */
export const DEFAULT_CONTRACT_SPEC_MAX_AGE_MS = 7 * 24 * 3_600_000;

/**
 * true khi spec con han tai thoi diem nowMs: lay chua qua maxAgeMs
 * va fetchedAt khong nam o tuong lai (lech dong ho). Spec het han
 * hoac fetchedAt tuong lai deu coi nhu khong dung duoc.
 */
export function isContractSpecFresh(
  spec: ContractSpec,
  maxAgeMs: number,
  nowMs: number = Date.now(),
): boolean {
  if (!Number.isFinite(maxAgeMs) || maxAgeMs < 0) return false;
  return spec.fetchedAt <= nowMs && nowMs - spec.fetchedAt <= maxAgeMs;
}

/**
 * Tra ve spec neu con han, null neu het han / khong co spec.
 * Diem dung duy nhat truoc khi dung spec de tinh size (V11-1 §1.5):
 * KHONG bao gio tinh size tu spec cu.
 */
export function usableContractSpec(
  spec: ContractSpec | null | undefined,
  maxAgeMs: number = DEFAULT_CONTRACT_SPEC_MAX_AGE_MS,
  nowMs: number = Date.now(),
): ContractSpec | null {
  if (spec === undefined || spec === null) return null;
  return isContractSpecFresh(spec, maxAgeMs, nowMs) ? spec : null;
}
