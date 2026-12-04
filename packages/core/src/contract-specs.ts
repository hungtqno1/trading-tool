/**
 * Thong so hop dong — thiet ke R3 V11-0 §1.1 (doc v1.1 §B2, D2)
 * + V11-1b §7.1 (doc v1.2 §4, breaking change co chu y).
 *
 * Quy tac D2: KHONG gia dinh moi broker giong nhau. `brokerSymbol`
 * la MA THAT tren broker (vd. "GOLD" / "XAUUSD.r") va phai duoc
 * CAU HINH (tu broker / provider / nhap tay) — khong co code nao
 * tu doan ma broker tu symbol chung. `source` ghi ro spec lay tu
 * dau; `fetchedAt` de biet spec da cu (spec cu thi khong dung
 * de tinh size).
 *
 * V11-1b §7.1 (breaking change co chu y, an toan vi chua co bang
 * contract_specs nao ton tai, spec truoc day chi giu trong bo nho
 * Hub, chua co UI/form nao dung truong cu):
 * - BO truong `currency` cu (thay bang 2 truong tach bach
 *   `quoteCurrency` / `accountCurrency` theo v1.2 §4). Spec dang
 *   cu (co `currency`, thieu 2 truong moi) bi reject.
 * - Them `verifiedByUser`: preset mau = false toi khi user xac nhan.
 * - `source` them `"preset"` (mau). Anh xa xuong DB (§1.3):
 *   TS 'manual' -> DB 'user', TS 'broker' -> DB 'provider'
 *   (xem sqlite-candle-store.ts); TS 'provider'/'preset' giu nguyen.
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
  /** Tien te dinh gia cua symbol (vd. "USD" cho XAUUSD, "USDT" cho BTCUSDT). */
  quoteCurrency: string;
  /** Tien te cua tai khoan giao dich (vd. "USD"). */
  accountCurrency: string;
  /** Spec lay tu dau: broker / provider / nhap tay / preset mau. */
  source: "broker" | "provider" | "manual" | "preset";
  /** true khi user da xac nhan spec (preset mau = false toi khi xac nhan). */
  verifiedByUser: boolean;
  /** Thoi diem lay spec (epoch ms) — spec cu thi khong dung de tinh size. */
  fetchedAt: number;
}

/** Kiem tra cau truc ContractSpec (dung khi doc spec tu broker/provider/file cau hinh). */
export function isValidContractSpec(value: unknown): value is ContractSpec {
  if (typeof value !== "object" || value === null) return false;
  const s = value as Record<string, unknown>;
  // V11-1b §7.1: truong `currency` cu da bo — spec nao con mang
  // truong nay la dang cu, reject de khong lan lon 2 kieu tien te.
  if ("currency" in s && s["currency"] !== undefined) return false;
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
    typeof s["quoteCurrency"] !== "string" ||
    s["quoteCurrency"] === "" ||
    typeof s["accountCurrency"] !== "string" ||
    s["accountCurrency"] === "" ||
    (s["source"] !== "broker" &&
      s["source"] !== "provider" &&
      s["source"] !== "manual" &&
      s["source"] !== "preset") ||
    typeof s["verifiedByUser"] !== "boolean" ||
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

/**
 * true khi spec dung duoc de tinh size cho Trade Plan (D-20): con
 * han (<= 7 ngay) VA da duoc nguoi dung xac nhan theo broker.
 * Spec preset chua xac nhan / spec het han / khong co spec -> false
 * (Trade Plan an size + riskAmount, ly do SPEC_MISSING).
 * Ham nay KHONG thay usableContractSpec (V11-1 chi kiem han su dung,
 * dung cho chi bao "present" o panel) — day la dieu kien chat hon
 * rieng cho viec tinh size.
 */
export function isSpecConfirmedForSizing(
  spec: ContractSpec | null | undefined,
  maxAgeMs: number = DEFAULT_CONTRACT_SPEC_MAX_AGE_MS,
  nowMs: number = Date.now(),
): boolean {
  const usable = usableContractSpec(spec, maxAgeMs, nowMs);
  return usable !== null && usable.verifiedByUser === true;
}

/**
 * Nhan hien thi cho spec preset chua xac nhan (R5 §2.6, nguyen van).
 * Form "Thong so hop dong" hien nhan nay khi source = "preset" va
 * verifiedByUser = false; sau khi user tick xac nhan thi hien
 * "Đã xác nhận theo broker [ten broker] — cập nhật [ngay/gio]".
 */
export const PRESET_CONTRACT_SPEC_LABEL = "Mẫu — phải đối chiếu với broker";

/**
 * Thong so hop dong MAU (D-60, R6 da chot so lieu mau 2026-12-03).
 * Chi co XAUUSD + XAGUSD; crypto nhap tay qua form (O-V11-4b-1).
 * So lieu mau lay tu docx §4 + TC-31 — gia tri mau thong dung,
 * KHONG PHAI spec that cua bat ky broker nao; user phai doi chieu
 * voi broker roi tick xac nhan (verifiedByUser = true) moi dung
 * de tinh size (xem isSpecConfirmedForSizing).
 */
export const PRESET_CONTRACT_SPECS: Readonly<Record<string, Omit<ContractSpec, "fetchedAt">>> = {
  XAUUSD: {
    symbol: "XAUUSD",
    brokerSymbol: "XAUUSD",
    tickSize: 0.01,
    tickValue: 1,
    contractSize: 100,
    volumeMin: 0.01,
    volumeMax: 10,
    volumeStep: 0.01,
    quoteCurrency: "USD",
    accountCurrency: "USD",
    source: "preset",
    verifiedByUser: false,
  },
  XAGUSD: {
    symbol: "XAGUSD",
    brokerSymbol: "XAGUSD",
    tickSize: 0.01,
    tickValue: 5,
    contractSize: 5000,
    volumeMin: 0.01,
    volumeMax: 10,
    volumeStep: 0.01,
    quoteCurrency: "USD",
    accountCurrency: "USD",
    source: "preset",
    verifiedByUser: false,
  },
};

/** Lay ban sao spec mau cho 1 symbol (fetchedAt = nowMs); null khi khong co mau. */
export function presetContractSpec(
  symbol: string,
  nowMs: number = Date.now(),
): ContractSpec | null {
  const preset = PRESET_CONTRACT_SPECS[symbol];
  if (preset === undefined) return null;
  return { ...preset, fetchedAt: nowMs };
}
