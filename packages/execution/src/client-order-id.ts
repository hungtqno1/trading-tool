/**
 * clientOrderId — GD8 S2 (R3 §2.5 idempotency).
 *
 * Dinh dang: `gp-<uuid v4>-<seq>`. Sinh 1 LAN cho moi Intent; retry dung
 * lai id cu — gui lai cung id thi transport tra ket qua cu, khong gui
 * broker lan 2. Khong hard-code gia/key/secret.
 */

/**
 * UUID v4. Uu tien `crypto.randomUUID()` (co san o Node 22+ va browser);
 * fallback chi dung khi moi truong khong co crypto (Math.random +
 * Date.now) — khong bao mat bang, nhung du duy nhat cho id tam.
 */
export function randomUuid(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj !== undefined && typeof cryptoObj.randomUUID === "function") {
    return cryptoObj.randomUUID();
  }
  const hex = (n: number): string => {
    let out = "";
    for (let i = 0; i < n; i += 1) {
      out += Math.floor(Math.random() * 16).toString(16);
    }
    return out;
  };
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${["8", "9", "a", "b"][Math.floor(Math.random() * 4)]}${hex(3)}-${hex(12)}`;
}

/**
 * Tao clientOrderId moi. `seq` mac dinh 1 — Intent dau tien cua 1 alert.
 * KHONG goi lai ham nay khi retry: giu nguyen id cua Intent.
 */
export function createClientOrderId(seq = 1): string {
  return `gp-${randomUuid()}-${seq}`;
}
