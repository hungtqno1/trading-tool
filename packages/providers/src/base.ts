import type { ObservableLike, ProviderStatus } from "@goldpulse/core";

/** Subject toi thieu cho status$ — khong phu thuoc thu vien ngoai. */
export function createStatusSubject(initial: ProviderStatus = "down"): {
  status$: ObservableLike<ProviderStatus>;
  emit: (s: ProviderStatus) => void;
  current: () => ProviderStatus;
} {
  const observers = new Set<(v: ProviderStatus) => void>();
  let current = initial;
  return {
    status$: {
      subscribe(observer) {
        observers.add(observer);
        return () => {
          observers.delete(observer);
        };
      },
    },
    emit(s: ProviderStatus) {
      current = s;
      for (const o of [...observers]) o(s);
    },
    current: () => current,
  };
}

export const PHASE0_NOT_IMPLEMENTED =
  "not implemented in Phase 0 — adapter skeleton, chua goi mang that (Giai doan 1)";
