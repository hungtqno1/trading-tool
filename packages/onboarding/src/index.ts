export {
  canEnableDecisionSupport,
  initialOnboardingState,
  isOnboardingBlocking,
  isStepPassed,
  ONBOARDING_QUIZ_STEPS,
  ONBOARDING_STEPS,
  passStep,
  understandsWait,
} from "./onboarding";
export type { OnboardingState, OnboardingStepId } from "./onboarding";
export {
  CORRELATION_MIN_POSITIONS,
  selectContextualWarnings,
  SPREAD_ATR_RATIO_THRESHOLD,
} from "./contextual-warnings";
export type {
  ContextualWarning,
  ContextualWarningInput,
  ContextualWarningKind,
} from "./contextual-warnings";
export { latestLosingPaperTrade, paperLossStreak, selectWaitCopy } from "./empty-state";
export type { ClosedPaperTradeLike, WaitCopyInput, WaitCopyKind } from "./empty-state";
export {
  computePracticeWeek,
  PAPER_TRADES_REQUIRED,
  PRACTICE_ITEMS,
  practiceWeekDoneCount,
} from "./practice-week";
export type { PracticeItem, PracticeItemId, PracticeWeekInput } from "./practice-week";
export { dayKeyInVietnam, nextVietnamMidnightMs, shouldShowDailyTip } from "./first-setup-tip";
