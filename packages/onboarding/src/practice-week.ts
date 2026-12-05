/**
 * V11-6 muc 1: checklist "Tuan dau voi Decision Support" (5 muc, R5).
 * - Muc 2 (3 lenh Paper co Journal day du) do tu dong tu Journal.
 * - Muc 3 (xem lai 1 lenh Paper sai ke hoach) la tick thu cong, chi bat
 *   khi co lenh Paper sai ke hoach that — khong cho tick khi khong co lenh
 *   nao de xem (tranh tick ao).
 * - Cac muc 1, 4, 5 la tick thu cong (khong theo doi "da xem" gia — khong
 *   co nguon du lieu xem that trong app).
 */

export type PracticeItemId =
  "wait5" | "paper3" | "offPlanReview" | "dailyLossCheck" | "rereadStep1";

export const PRACTICE_ITEMS: readonly PracticeItemId[] = [
  "wait5",
  "paper3",
  "offPlanReview",
  "dailyLossCheck",
  "rereadStep1",
];

/** So lenh Paper can de muc 2 tu dong xong. */
export const PAPER_TRADES_REQUIRED = 3;

export interface PracticeWeekInput {
  /** So lenh Paper da dong (co Journal day du: da dong + co ket qua). */
  closedPaperTrades: number;
  /** So lenh Paper da dong va sai ke hoach (followedPlan === false). */
  offPlanPaperTrades: number;
  /** Tick thu cong nguoi dung da danh (luu trong OnboardingState). */
  manual: Record<string, boolean>;
}

export interface PracticeItem {
  id: PracticeItemId;
  done: boolean;
  /** true = tu dong tinh tu du lieu; false = tick thu cong. */
  auto: boolean;
  /** false = chua the lam (vd chua co lenh sai ke hoach de xem lai). */
  enabled: boolean;
}

export function computePracticeWeek(input: PracticeWeekInput): PracticeItem[] {
  return [
    { id: "wait5", done: input.manual["wait5"] === true, auto: false, enabled: true },
    {
      id: "paper3",
      done: input.closedPaperTrades >= PAPER_TRADES_REQUIRED,
      auto: true,
      enabled: true,
    },
    {
      id: "offPlanReview",
      done: input.manual["offPlanReview"] === true,
      auto: false,
      enabled: input.offPlanPaperTrades > 0,
    },
    {
      id: "dailyLossCheck",
      done: input.manual["dailyLossCheck"] === true,
      auto: false,
      enabled: true,
    },
    {
      id: "rereadStep1",
      done: input.manual["rereadStep1"] === true,
      auto: false,
      enabled: true,
    },
  ];
}

export function practiceWeekDoneCount(items: readonly PracticeItem[]): number {
  return items.filter((i) => i.done).length;
}
