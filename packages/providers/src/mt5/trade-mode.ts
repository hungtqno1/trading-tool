/**
 * Trade mode tai khoan MT5 — S3 delta is_demo (R3 quyet 07/12, ADR-0052 §5.1).
 *
 * Nguon is_demo DUY NHAT la terminal MT5: EA tra so nguyen tho
 * `tradeMode` = AccountInfoInteger(ACCOUNT_TRADE_MODE) o HELLO +
 * GET_ACCOUNT. TS map o 1 ham dung chung nay (transport + service
 * cung dung) — EA chi tra so tho, giu nguyen tac "EA la ong ngay".
 *
 * 0 DEMO / 1 CONTEST -> demo (duoc mo khoa); 2 REAL -> tien that
 * (chan cung); bat cu gia tri nao khac / thieu / khong phai so
 * nguyen -> NULL (chua biet) = CHAN mo khoa (fail-closed).
 * Contest = demo: chot chan buoc 5 nham chan tien that gap rui ro;
 * contest giao dich tien ao, khong the dat lenh tien that.
 */

/** So nguyen tho ACCOUNT_TRADE_MODE (0 DEMO / 1 CONTEST / 2 REAL). */
export type Mt5TradeMode = 0 | 1 | 2;

/** Chuan hoa gia tri tradeMode tho tu EA: chi 0/1/2 hop le, con lai -> null. */
export function parseMt5TradeMode(value: unknown): Mt5TradeMode | null {
  if (value === 0 || value === 1 || value === 2) return value;
  return null;
}

/**
 * Map tradeMode tho -> isDemo (fail-closed).
 * true = demo/contest (duoc mo khoa); false = tien that (chan);
 * null = chua biet (chan mo khoa — chi is_demo = 1 moi mo khoa).
 */
export function tradeModeToIsDemo(tradeMode: number | null | undefined): boolean | null {
  const mode = parseMt5TradeMode(tradeMode);
  if (mode === null) return null;
  return mode === 0 || mode === 1;
}

/** Khoa i18n cho loai tai khoan (UI hien dung loai — §5.1). */
export function mt5AccountTypeKey(
  tradeMode: number | null | undefined,
): "demo" | "contest" | "real" | "unknown" {
  const mode = parseMt5TradeMode(tradeMode);
  if (mode === 0) return "demo";
  if (mode === 1) return "contest";
  if (mode === 2) return "real";
  return "unknown";
}
