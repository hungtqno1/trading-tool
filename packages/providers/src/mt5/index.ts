/**
 * Barrel @goldpulse/providers/src/mt5 — LocalTransport live qua EA (S3).
 *
 * FakePort chi dung trong test (khong export ra index chinh cua
 * @goldpulse/providers). Desktop import sau: `@goldpulse/providers/
 * src/mt5/index.js` (deep import — cung mau nhu credentials.js).
 */
export * from "./protocol.js";
export * from "./retcodes.js";
export * from "./trade-mode.js";
export * from "./local-transport.js";
