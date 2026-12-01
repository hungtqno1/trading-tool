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
