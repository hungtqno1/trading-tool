/**
 * V11-6: step machine + gate bat Decision Support (R5 muc 1).
 * Logic thuan — khong React, khong localStorage (state do app giu).
 *
 * Quy tac (R5):
 * - Khong co nut "Bo qua tat ca" — phai qua tung buoc, moi buoc 1 cau kiem tra
 *   hieu (sai thi giai thich lai ngay, khong phat).
 * - Nut "Bat Decision Support" chi hien khi: xong Buoc 1–4 + 1b, da dat gioi
 *   han rui ro, da hieu WAIT/NO TRADE, chien luoc qua §K1 (trong pham vi
 *   dung thu noi bo, D-10).
 * - Nguoi dung cu (firstRunAck da true truoc V11-6, khong co state onboarding
 *   luu) duoc grandfathered — Decision Support da bat, khong bat hoc lai
 *   (ADR-0054). Nguoi moi: FirstRunModal -> OnboardingModal.
 * - Fail-open khi localStorage khong co (moi truong Node/test): onboarding
 *   khong bao gio chan Decision Panel — tranh ket nguoi dung trong vong
 *   onboarding khong luu duoc state (ADR-0054).
 */

/** Cac buoc onboarding theo thu tu hien thi (R5 muc 1). */
export type OnboardingStepId = "0" | "1" | "1b" | "2" | "3" | "4" | "5";

export const ONBOARDING_STEPS: readonly OnboardingStepId[] = ["0", "1", "1b", "2", "3", "4", "5"];

/**
 * Buoc co cau kiem tra hieu (quiz). Buoc 0 chi la chao (khong quiz);
 * Buoc 5 la buoc bat tin hieu (checkbox xac nhan, khong quiz).
 */
export const ONBOARDING_QUIZ_STEPS: readonly OnboardingStepId[] = ["1", "1b", "2", "3", "4"];

export interface OnboardingState {
  /** Cac buoc da vuot quiz (hoac Buoc 0 da xem xong). */
  completedSteps: OnboardingStepId[];
  /** Buoc 3: da luu von / % rui ro / gioi han lo ngay. */
  riskLimitsSet: boolean;
  /** Buoc 5: checkbox bat buoc (KHONG tick san) "Toi hieu diem so khong
   *  phai xac suat thang...". */
  acknowledged: boolean;
  /**
   * Buoc 5: checkbox bat buoc (KHONG tick san) xac nhan chien luoc phien
   * ban hien tai da qua tieu chi Founder phe duyet (§K1). La hinh thuc
   * trong app cua dieu kien §K1 — viec phe duyet §K1 dien ra ngoai app
   * (quy trinh release, D-10); khong co nguon tu dong trong app de kiem
   * (BacktestRunRecord.metrics khong co segments) — ADR-0054.
   */
  k1Attested: boolean;
  decisionSupportEnabled: boolean;
  /** Nguoi dung cu truoc V11-6: da bat san, khong can hoc lai. */
  grandfathered: boolean;
  /** Tick thu cong cho checklist "Tuan dau voi Decision Support" (cac muc
   *  khong do tu dong duoc). */
  practiceManual: Record<string, boolean>;
}

export function initialOnboardingState(grandfathered: boolean): OnboardingState {
  return {
    completedSteps: [],
    riskLimitsSet: false,
    acknowledged: false,
    k1Attested: false,
    decisionSupportEnabled: grandfathered,
    grandfathered,
    practiceManual: {},
  };
}

export function isStepPassed(state: OnboardingState, step: OnboardingStepId): boolean {
  return state.completedSteps.includes(step);
}

/** Danh dau 1 buoc da vuot (idempotent). */
export function passStep(state: OnboardingState, step: OnboardingStepId): OnboardingState {
  if (state.completedSteps.includes(step)) return state;
  return { ...state, completedSteps: [...state.completedSteps, step] };
}

/** Buoc 2 vuot = da hieu WAIT/NO TRADE (R5: dieu kien hien nut bat). */
export function understandsWait(state: OnboardingState): boolean {
  return isStepPassed(state, "2");
}

/**
 * Dieu kien hien nut "Bat Decision Support" (R5 muc 1, Buoc 5):
 * xong Buoc 1–4 + 1b, da dat gioi han rui ro, da hieu WAIT/NO TRADE,
 * 2 checkbox bat buoc da tick. Thieu 1 dieu kien -> khong hien.
 */
export function canEnableDecisionSupport(state: OnboardingState): boolean {
  if (state.decisionSupportEnabled) return true;
  for (const step of ONBOARDING_QUIZ_STEPS) {
    if (!isStepPassed(state, step)) return false;
  }
  if (!state.riskLimitsSet) return false;
  if (!state.acknowledged) return false;
  if (!state.k1Attested) return false;
  return true;
}

/**
 * Panel co phai hien loi nhac onboarding thay cho quyet dinh khong.
 * `storageAvailable` = localStorage dung duoc (trong app luon true; trong
 * Node/test = false -> fail-open, khong chan panel).
 */
export function isOnboardingBlocking(state: OnboardingState, storageAvailable: boolean): boolean {
  if (!storageAvailable) return false;
  if (state.grandfathered) return false;
  return !state.decisionSupportEnabled;
}
