/**
 * Gio dong/mo cua thi truong vang (XAUUSD/XAGUSD) theo gio UTC.
 * Quy tac don gian hoa cho Giai doan 1: dong cua tu thu Sau 22:00 UTC
 * den Chu nhat 22:00 UTC. Gio mo/dong chinh xac theo broker va DST
 * se tinh chinh sau.
 *
 * Tach tu market-data-hub.ts (GĐ6, ADR-0025) de weekend-filler.ts
 * dung duoc ma khong tao import cycle voi MarketDataHub.
 */
export function goldMarketStatus(symbol: string, nowMs: number): "open" | "closed" {
  if (symbol !== "XAUUSD" && symbol !== "XAGUSD") return "open";
  const d = new Date(nowMs);
  const day = d.getUTCDay(); // 0 = Chu nhat, 5 = thu Sau, 6 = thu Bay
  const hour = d.getUTCHours();
  if (day === 5 && hour >= 22) return "closed";
  if (day === 6) return "closed";
  if (day === 0 && hour < 22) return "closed";
  return "open";
}
