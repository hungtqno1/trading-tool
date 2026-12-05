/**
 * V11-6 (R5 muc 1): modal onboarding nguoi moi — chay sau FirstRunModal,
 * truoc khi bat Decision Support.
 *
 * - 7 buoc (0, 1, 1b, 2, 3, 4, 5). Moi buoc 1 y + 1 cau kiem tra hieu
 *   (sai thi giai thich lai ngay, khong phat). KHONG co nut "Bo qua tat ca".
 * - Buoc 3 luu von / % rui ro / gioi han lo ngay (Paper) ngay trong buoc,
 *   qua savePolicy/setPaperAccount — giong PolicyBlock o Cai dat.
 * - Nut "Bat Decision Support" chi hien khi du dieu kien
 *   (canEnableDecisionSupport): xong Buoc 1–4 + 1b, da dat gioi han rui ro,
 *   2 checkbox bat buoc (khong tick san) da tick.
 * - Sau khi bat: hien checklist "Tuan dau voi Decision Support".
 * - Nguoi dung cu (grandfathered) chi thay checklist khi mo lai tu chan
 *   Decision Panel; nguoi moi tu dong thay modal sau khi ack FirstRunModal.
 * - Modal dong duoc bat cu luc nao (an X / "Dong") — Decision Panel se
 *   hien loi nhac mo lai huong dan cho toi khi bat xong.
 */
import { useMemo, useState } from "react";
import { useAppStore } from "../store.js";
import { useExecutionStore } from "../engine/executionStore.js";
import { useT } from "../i18n.js";
import { CURRENT_STRATEGY_VERSION } from "@goldpulse/decision";
import type { RiskPolicy } from "@goldpulse/risk";
import {
  canEnableDecisionSupport,
  computePracticeWeek,
  isStepPassed,
  ONBOARDING_STEPS,
} from "@goldpulse/onboarding";
import type { OnboardingStepId, PracticeItemId } from "@goldpulse/onboarding";

function fill(template: string, vars: Record<string, string>): string {
  let out = template;
  for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, v);
  return out;
}

type QuizStepId = "1" | "1b" | "2" | "3" | "4";

const QUIZ: Record<QuizStepId, { correct: string; wrong: [string, string] }> = {
  "1": {
    correct: "onboarding.step1.quizCorrect",
    wrong: ["onboarding.step1.quizWrong1", "onboarding.step1.quizWrong2"],
  },
  "1b": {
    correct: "onboarding.step1b.quizCorrect",
    wrong: ["onboarding.step1b.quizWrong1", "onboarding.step1b.quizWrong2"],
  },
  "2": {
    correct: "onboarding.step2.quizCorrect",
    wrong: ["onboarding.step2.quizWrong1", "onboarding.step2.quizWrong2"],
  },
  "3": {
    correct: "onboarding.step3.quizCorrect",
    wrong: ["onboarding.step3.quizWrong1", "onboarding.step3.quizWrong2"],
  },
  "4": {
    correct: "onboarding.step4.quizCorrect",
    wrong: ["onboarding.step4.quizWrong1", "onboarding.step4.quizWrong2"],
  },
};

/**
 * 1 cau kiem tra hieu. Thu tu dap an xoay theo buoc (xac dinh, khong
 * random) de dap an dung khong phai luc nao cung o vi tri dau.
 * key={step} o noi dung reset state khi doi buoc.
 */
function QuizBlock({ step, onPass }: { step: QuizStepId; onPass: () => void }) {
  const t = useT();
  const [wrongPick, setWrongPick] = useState<string | null>(null);
  const [passed, setPassed] = useState(false);
  const quiz = QUIZ[step];
  const options = useMemo(() => {
    const all = [quiz.correct, ...quiz.wrong];
    const rot = ONBOARDING_STEPS.indexOf(step) % all.length;
    return [...all.slice(rot), ...all.slice(0, rot)];
  }, [quiz, step]);

  function choose(key: string): void {
    if (passed) return;
    if (key === quiz.correct) {
      setWrongPick(null);
      setPassed(true);
      onPass();
    } else {
      setWrongPick(key);
    }
  }

  return (
    <div className="gp-modal-section">
      <strong>{t(`onboarding.step${step}.quiz`)}</strong>
      {passed ? (
        <p className="gp-settings-result--ok">{t("onboarding.correctAnswer")}</p>
      ) : (
        <>
          <div className="gp-alert-channels" role="group">
            {options.map((key) => (
              <label key={key}>
                <input
                  type="radio"
                  name={`onboarding-quiz-${step}`}
                  checked={wrongPick === key}
                  onChange={() => choose(key)}
                />
                {t(key)}
              </label>
            ))}
          </div>
          {wrongPick !== null && <p className="gp-alert-error">{t("onboarding.wrongAnswer")}</p>}
        </>
      )}
    </div>
  );
}

/** Form Buoc 3: von + % rui ro + gioi han lo ngay (Paper), luu ngay trong buoc. */
function Step3Form() {
  const t = useT();
  const policies = useExecutionStore((s) => s.policies);
  const paperAccount = useExecutionStore((s) => s.paperAccount);
  const savePolicy = useExecutionStore((s) => s.savePolicy);
  const setPaperAccount = useExecutionStore((s) => s.setPaperAccount);
  const setOnboardingRiskLimitsSet = useAppStore((s) => s.setOnboardingRiskLimitsSet);
  const riskLimitsSet = useAppStore((s) => s.onboarding.riskLimitsSet);
  const [capitalInput, setCapitalInput] = useState(() => String(paperAccount.equity));
  const [riskPctInput, setRiskPctInput] = useState(() =>
    policies === null ? "0.5" : String(policies.PAPER.riskPct * 100),
  );
  const [dailyLossInput, setDailyLossInput] = useState(() =>
    policies === null ? "2" : String(policies.PAPER.dailyLossLimitPct * 100),
  );
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  if (policies === null) {
    return <p className="gp-modal-note">{t("onboarding.step3.loading")}</p>;
  }

  function handleSave(): void {
    if (policies === null) return;
    const equity = Number(capitalInput);
    if (!Number.isFinite(equity) || equity <= 0) {
      setError(t("onboarding.step3.saveFailed"));
      setSaved(false);
      return;
    }
    const next: RiskPolicy = {
      ...policies.PAPER,
      riskPct: Number(riskPctInput) / 100,
      dailyLossLimitPct: Number(dailyLossInput) / 100,
    };
    const result = savePolicy(next, "user");
    if (!result.ok) {
      setError(result.errors.join(" ") || t("onboarding.step3.saveFailed"));
      setSaved(false);
      return;
    }
    const acc = setPaperAccount(equity);
    if (!acc.ok) {
      setError(acc.reason ?? t("onboarding.step3.saveFailed"));
      setSaved(false);
      return;
    }
    setError(null);
    setSaved(true);
    setOnboardingRiskLimitsSet();
  }

  return (
    <div className="gp-modal-section">
      <p className="gp-modal-note">{t("onboarding.step3.note")}</p>
      <label className="gp-alert-field">
        {t("onboarding.step3.capital")}
        <input
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          value={capitalInput}
          onChange={(e) => {
            setCapitalInput(e.target.value);
            setSaved(false);
          }}
        />
      </label>
      <label className="gp-alert-field">
        {t("onboarding.step3.riskPct")}
        <input
          type="number"
          inputMode="decimal"
          min={0.1}
          max={5}
          step="0.1"
          value={riskPctInput}
          onChange={(e) => {
            setRiskPctInput(e.target.value);
            setSaved(false);
          }}
        />
      </label>
      <label className="gp-alert-field">
        {t("onboarding.step3.dailyLoss")}
        <input
          type="number"
          inputMode="decimal"
          min={0.1}
          max={10}
          step="0.1"
          value={dailyLossInput}
          onChange={(e) => {
            setDailyLossInput(e.target.value);
            setSaved(false);
          }}
        />
      </label>
      <div className="gp-settings-row">
        <button type="button" onClick={handleSave}>
          {t("onboarding.step3.save")}
        </button>
        {(saved || riskLimitsSet) && (
          <span className="gp-settings-result--ok">{t("onboarding.step3.saved")}</span>
        )}
      </div>
      {error !== null && <p className="gp-alert-error">{error}</p>}
    </div>
  );
}

/** Checklist "Tuan dau voi Decision Support" (R5 muc 1). */
function PracticeWeek() {
  const t = useT();
  const onboarding = useAppStore((s) => s.onboarding);
  const setPracticeManual = useAppStore((s) => s.setPracticeManual);
  const journalTrades = useExecutionStore((s) => s.journalTrades);
  const closedPaper = journalTrades.filter((tr) => tr.isPaper && tr.exitTs !== null);
  const items = computePracticeWeek({
    closedPaperTrades: closedPaper.length,
    offPlanPaperTrades: closedPaper.filter((tr) => tr.followedPlan === false).length,
    manual: onboarding.practiceManual,
  });
  const done = items.filter((i) => i.done).length;
  const labels: Record<PracticeItemId, string> = {
    wait5: t("onboarding.practice.wait5"),
    paper3: t("onboarding.practice.paper3"),
    offPlanReview: t("onboarding.practice.offPlan"),
    dailyLossCheck: t("onboarding.practice.dailyLoss"),
    rereadStep1: t("onboarding.practice.reread"),
  };
  return (
    <div className="gp-modal-section">
      <strong>{t("onboarding.practice.title")}</strong>
      <p className="gp-modal-note">{fill(t("onboarding.practice.done"), { done: String(done) })}</p>
      {items.map((item) => (
        <label key={item.id} className="gp-check-row">
          <input
            type="checkbox"
            checked={item.done}
            disabled={!item.enabled || item.auto}
            onChange={(e) => setPracticeManual(item.id, e.target.checked)}
          />
          {labels[item.id]}
        </label>
      ))}
    </div>
  );
}

export function OnboardingModal() {
  const t = useT();
  const firstRunAck = useAppStore((s) => s.firstRunAck);
  const onboarding = useAppStore((s) => s.onboarding);
  const onboardingOpen = useAppStore((s) => s.onboardingOpen);
  const closeOnboarding = useAppStore((s) => s.closeOnboarding);
  const passOnboardingStep = useAppStore((s) => s.passOnboardingStep);
  const setOnboardingAcknowledged = useAppStore((s) => s.setOnboardingAcknowledged);
  const setOnboardingK1Attested = useAppStore((s) => s.setOnboardingK1Attested);
  const enableDecisionSupport = useAppStore((s) => s.enableDecisionSupport);
  const disableDecisionSupport = useAppStore((s) => s.disableDecisionSupport);
  const riskAccountSource = useAppStore((s) => s.riskAccountSource);
  const openSettings = useAppStore((s) => s.openSettings);
  const setRightTab = useAppStore((s) => s.setRightTab);
  const setRightOpen = useAppStore((s) => s.setRightOpen);
  const storageAvailable = typeof localStorage !== "undefined";

  // Buoc dau tien chua xong; xong het thi o Buoc 5; da bat thi checklist.
  const firstUnpassed = ONBOARDING_STEPS.find((s) => !isStepPassed(onboarding, s)) ?? "5";
  const [step, setStep] = useState<OnboardingStepId>(firstUnpassed);
  const [showPractice, setShowPractice] = useState(false);

  const autoShow = firstRunAck && !onboarding.grandfathered && !onboarding.decisionSupportEnabled;
  if (!onboardingOpen && !(autoShow && storageAvailable)) return null;

  const stepIndex = ONBOARDING_STEPS.indexOf(step);
  const stepPassed = isStepPassed(onboarding, step);
  const canEnable = canEnableDecisionSupport(onboarding);
  const showPracticeView = showPractice || onboarding.decisionSupportEnabled;

  function goNext(): void {
    const next = ONBOARDING_STEPS[stepIndex + 1];
    if (next !== undefined) setStep(next);
  }
  function goBack(): void {
    const prev = ONBOARDING_STEPS[stepIndex - 1];
    if (prev !== undefined) setStep(prev);
  }

  function handleStep0Next(): void {
    passOnboardingStep("0");
    goNext();
  }

  function handleEnable(): void {
    enableDecisionSupport();
    setShowPractice(true);
  }

  function handleViewReport(): void {
    setRightTab("backtest");
    setRightOpen(true);
    closeOnboarding();
  }

  function handleOpenRiskSettings(): void {
    openSettings();
    closeOnboarding();
  }

  const riskAccountLabel =
    riskAccountSource === "paper"
      ? t("risk.settings.sourcePaper")
      : riskAccountSource === "manual"
        ? t("risk.settings.sourceManual")
        : riskAccountSource === "mt5"
          ? "MT5"
          : t("risk.settings.sourceNone");

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t("onboarding.title")}
    >
      <div className="modal">
        <h2>{t("onboarding.title")}</h2>
        {showPracticeView ? (
          <>
            <PracticeWeek />
            <div className="gp-settings-row">
              <button type="button" onClick={closeOnboarding}>
                {t("onboarding.close")}
              </button>
              <button type="button" onClick={disableDecisionSupport}>
                {t("onboarding.step5.turnOff")}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="gp-modal-note">
              {fill(t("onboarding.stepProgress"), { n: String(stepIndex + 1) })}
            </p>
            {step === "0" && (
              <>
                <p>
                  <strong>{t("onboarding.step0.title")}</strong>
                </p>
                <p>{t("onboarding.step0.body1")}</p>
                <p>{t("onboarding.step0.body2")}</p>
                <p>{t("onboarding.step0.body3")}</p>
                <p>{t("onboarding.step0.body4")}</p>
              </>
            )}
            {step === "1" && (
              <>
                <p>
                  <strong>{t("onboarding.step1.title")}</strong>
                </p>
                <p>{t("onboarding.step1.body1")}</p>
                <p>{t("onboarding.step1.body2")}</p>
                <p>{t("onboarding.step1.example")}</p>
                {stepPassed ? (
                  <p className="gp-settings-result--ok">{t("onboarding.correctAnswer")}</p>
                ) : (
                  <QuizBlock key="1" step="1" onPass={() => passOnboardingStep("1")} />
                )}
              </>
            )}
            {step === "1b" && (
              <>
                <p>
                  <strong>{t("onboarding.step1b.title")}</strong>
                </p>
                <p>{t("onboarding.step1b.body")}</p>
                <p>
                  <strong>{t("onboarding.step1b.cardCondition")}</strong>
                  {" — "}
                  {t("onboarding.step1b.cardSetup")}
                </p>
                {stepPassed ? (
                  <p className="gp-settings-result--ok">{t("onboarding.correctAnswer")}</p>
                ) : (
                  <QuizBlock key="1b" step="1b" onPass={() => passOnboardingStep("1b")} />
                )}
              </>
            )}
            {step === "2" && (
              <>
                <p>
                  <strong>{t("onboarding.step2.title")}</strong>
                </p>
                <p>{t("onboarding.step2.body1")}</p>
                <p>{t("onboarding.step2.m1note")}</p>
                <p>{t("onboarding.step2.body2")}</p>
                {stepPassed ? (
                  <p className="gp-settings-result--ok">{t("onboarding.correctAnswer")}</p>
                ) : (
                  <QuizBlock key="2" step="2" onPass={() => passOnboardingStep("2")} />
                )}
              </>
            )}
            {step === "3" && (
              <>
                <p>
                  <strong>{t("onboarding.step3.title")}</strong>
                </p>
                <p>{t("onboarding.step3.body1")}</p>
                <p>{t("onboarding.step3.body2")}</p>
                <Step3Form />
                {stepPassed ? (
                  <p className="gp-settings-result--ok">{t("onboarding.correctAnswer")}</p>
                ) : (
                  <QuizBlock key="3" step="3" onPass={() => passOnboardingStep("3")} />
                )}
              </>
            )}
            {step === "4" && (
              <>
                <p>
                  <strong>{t("onboarding.step4.title")}</strong>
                </p>
                <p>{t("onboarding.step4.body1")}</p>
                <p>{t("onboarding.step4.body2")}</p>
                {stepPassed ? (
                  <p className="gp-settings-result--ok">{t("onboarding.correctAnswer")}</p>
                ) : (
                  <QuizBlock key="4" step="4" onPass={() => passOnboardingStep("4")} />
                )}
              </>
            )}
            {step === "5" && (
              <>
                <p>
                  <strong>{t("onboarding.step5.title")}</strong>
                </p>
                <p>{fill(t("onboarding.step5.body1"), { version: CURRENT_STRATEGY_VERSION })}</p>
                <div className="gp-settings-row">
                  <button type="button" onClick={handleViewReport}>
                    {t("onboarding.step5.viewReport")}
                  </button>
                </div>
                <p>{fill(t("onboarding.step5.riskAccount"), { account: riskAccountLabel })}</p>
                {riskAccountSource === "none" && (
                  <>
                    <p className="gp-alert-error">{t("onboarding.step5.noRiskAccount")}</p>
                    <div className="gp-settings-row">
                      <button type="button" onClick={handleOpenRiskSettings}>
                        {t("onboarding.step5.openSettings")}
                      </button>
                    </div>
                  </>
                )}
                <p>{t("onboarding.step5.canTurnOff")}</p>
                <p className="gp-disclaimer">{t("disclaimer.short")}</p>
                <p className="gp-modal-note">{t("disclaimer.internalTrial")}</p>
                <label className="gp-check-row">
                  <input
                    type="checkbox"
                    checked={onboarding.acknowledged}
                    onChange={(e) => setOnboardingAcknowledged(e.target.checked)}
                  />
                  {t("onboarding.step5.ack")}
                </label>
                <label className="gp-check-row">
                  <input
                    type="checkbox"
                    checked={onboarding.k1Attested}
                    onChange={(e) => setOnboardingK1Attested(e.target.checked)}
                  />
                  {fill(t("onboarding.step5.k1ack"), { version: CURRENT_STRATEGY_VERSION })}
                </label>
                {canEnable && (
                  <div className="gp-settings-row">
                    <button type="button" onClick={handleEnable}>
                      {t("onboarding.step5.enable")}
                    </button>
                  </div>
                )}
              </>
            )}
            <div className="gp-settings-row">
              {stepIndex > 0 && (
                <button type="button" onClick={goBack}>
                  {t("onboarding.back")}
                </button>
              )}
              {step === "0" ? (
                <button type="button" onClick={handleStep0Next}>
                  {t("onboarding.step0.next")}
                </button>
              ) : step !== "5" ? (
                <button
                  type="button"
                  onClick={goNext}
                  // Buoc 3: phai luu gioi han rui ro xong moi duoc di tiep
                  // (nut Bat chi hien khi da dat gioi han — R5 muc 1).
                  disabled={!stepPassed || (step === "3" && !onboarding.riskLimitsSet)}
                >
                  {t("onboarding.next")}
                </button>
              ) : null}
              <button type="button" onClick={closeOnboarding}>
                {t("onboarding.close")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
