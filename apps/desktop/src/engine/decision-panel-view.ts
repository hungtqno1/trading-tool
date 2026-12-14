import type { AlertState } from "@goldpulse/alerts";
import type { ContractSpec, VolumeKind, WsCloseInfo } from "@goldpulse/core";
import type { Decision, RiskAccountSource, ScoreBreakdown, TradePlan } from "@goldpulse/decision";
import type { Regime } from "@goldpulse/regime";
import type { MacroSnapshot } from "@goldpulse/market-context";
import type { SpotCheck } from "./spot-check-service.js";
import type { FundingRow } from "./binance-funding-service.js";

/**
 * View-model Decision Panel (V11-3 §4.2, R3) — engine xay tu Hub +
 * store, component DecisionPanel.tsx chi doc store, khong cham Hub.
 *
 * Quy tac vang (§4.3): moi muc chua co du lieu that hien trang thai
 * trung thuc (null / "chua co" / "o V11-4b"), khong mock, khong
 * so gia. V11-4b (ADR-0049): Decision Engine chay that — co diem so,
 * MUA/BAN, Trade Plan, regime, tai khoan rui ro.
 */
export interface DecisionPanelView {
  symbol: string;
  /** Khung vao lenh cua o dang chon ("M1", "M9", "M30", ...). */
  entryTimeframe: string;
  /** false khi ma chua chay (vd. vang chua co key) — cac muc phu thuoc du lieu ve null. */
  running: boolean;
  /** Gia live moi nhat (tick hoac dong nen M1); null khi chua co. */
  price: number | null;
  light: "green" | "yellow" | "red";
  /** Nhan nguon hien thi: "Twelve Data" | "Binance" | "Demo" | id provider. */
  sourceLabel: string;
  /** Hotfix WS (ADR-0050): socket dong gan nhat (null khi chua dong lan nao). */
  lastWsClose: WsCloseInfo | null;
  /**
   * Hotfix WS (ADR-0050): circuit breaker dang mo + so giay con lai
   * truoc khi thu lai (null khi breaker dong). Chi co gia tri khi
   * providerStatus === "circuit-open".
   */
  circuitBreaker: { remainingSec: number } | null;
  marketClosed: boolean;
  /** Quyet dinh hien tai (D-56: them "INSUFFICIENT_DATA", hien nhu WAIT kem ly do). */
  decision: Decision;
  /** Diem MUA/BAN da chuan hoa (0-100); null khi chua tinh duoc (INSUFFICIENT_DATA). */
  buyScore: number | null;
  sellScore: number | null;
  /** Chi tiet diem theo nhom (6 nhom, khong co dataQuality); null khi chua tinh duoc. */
  breakdownBuy: ScoreBreakdown | null;
  breakdownSell: ScoreBreakdown | null;
  /**
   * true khi goi Pro Full — panel moi hien chi tiet tung nhom diem;
   * Free chi thay diem tong + nhom bi loai (D-4, §10.4).
   */
  breakdownAllowed: boolean;
  /**
   * Nhom co du lieu va duoc tinh vao diem (vd. ["trend","momentum",
   * "structure","volatility","mtf"] khi thieu Volume); [] khi chua tinh.
   */
  applicableGroups: string[];
  /** Regime 3 khung (entry/setup/trend); null tung khung khi chua tinh duoc. */
  regime: {
    entry: Regime | null;
    setup: Regime | null;
    trend: Regime | null;
  };
  /** Ma ly do cua quyet dinh (vd. "MTF_CONFLICT", "RISK_DAILY_LOSS"); [] khi khong co. */
  reasons: string[];
  /** Muc gia lam kich ban mat hieu luc; null khi khong co. */
  invalidation: number | null;
  /** Ke hoach giao dich khi co thiet lap (PRE/CONFIRM); null khi khong co. */
  tradePlan: TradePlan | null;
  /** Giai thich F4 (§10.2) — mot cau, hien duoi diem so; null khi khong co. */
  explanation: string | null;
  /**
   * AI-ADV giai doan A (§2.2): cac dong AI giai thich quyet dinh +
   * skill tai chinh S1–S4 — engine xay tu DecisionSnapshot + Trade
   * Plan + field da tinh san (decisionLastRun + RiskPolicy + tai
   * khoan rui ro); null khi chua co lan chay Decision. Chi dien dat,
   * khong khuyen (D-AI-02); nhan bat buoc + dong so do do chinh xac
   * do component hien kem (§1.3).
   */
  aiExplanation: string[] | null;
  /**
   * Dong giai thich duoi canh bao (R5 2026-12-06, Founder duyet huong (a):
   * giu Tang/Giam) — mot cau bang tieng thuong, hien NGAY DUOI tieu de
   * thiet lap, tren cac dong diem so; null khi khong co thiet lap.
   */
  setupExplain: string | null;
  /**
   * Trang thai may trang thai cua thiet lap hien tai (PRE = ung vien
   * da bao truoc; CONFIRMED = da xac nhan; NONE = chua co thiet lap).
   */
  setupState: "NONE" | "PRE" | "CONFIRMED";
  /** true khi candidate dang duoc giu nho hysteresis 70/10 (TC-33). */
  hysteresisApplied: boolean;
  /**
   * Chi tiet xung dot da khung khi reasons co "MTF_CONFLICT":
   * khung doi chieu (nhan vd. "H1"), huong cua khung do (down = giam
   * khi xet MUA; up = tang khi xet BAN) va phia dang xet. Null khi
   * khong co xung dot.
   */
  mtfConflict: {
    tfLabel: string;
    dir: "up" | "down";
    side: "BUY" | "SELL";
  } | null;
  /**
   * Tai khoan rui ro (§6): label da dich theo i18n (vi/en) o tang
   * engine; warning = dong canh bao R5 (vd. source none / manual chua
   * ghi SL) hoac null; enforced = false khi goi Free (chi hien thi,
   * khong chan thiet lap — R7 O-V11-4b-6).
   */
  riskAccount: {
    source: RiskAccountSource;
    label: string;
    warning: string | null;
    enforced: boolean;
  };

  /** Chat luong du lieu (K-U7); null khi ma chua chay. */
  dataQuality: {
    provider: string;
    /** Tuoi du lieu (giay); null khi chua co tick nao. */
    dataAgeSec: number | null;
    stale: boolean;
    hasUnpatchedGap: boolean;
    providerDown: boolean;
    /** null → "không có dữ liệu spread" (D-21/D-23, khong bia spread). */
    spread: number | null;
    spreadAbnormal: boolean;
    /**
     * V11-6 §2.3: spread / ATR khung vao lenh — dung de canh bao spread cao
     * (spread/ATR > 1). null khi thieu spread hoac thieu ATR.
     */
    spreadAtrRatio: number | null;
    volumeKind: VolumeKind;
    volumeUnusable: boolean;
  } | null;

  /** Fingerprint snapshot (L-03 — caller dau tien); null khi chua co nen. */
  fingerprint: {
    dataSource: string;
    fromTs: number;
    toTs: number;
    candleCount: number;
  } | null;

  /** Warm-up HTF H1/H4/D1 (so nen da dong / 600 + san sang?). */
  warmup: {
    tf: "H1" | "H4" | "D1";
    closedCount: number;
    required: number;
    ready: boolean;
    /** true khi lan tai gan nhat cua khung nay loi (htfFailed, V11-1b). */
    failed: boolean;
    /**
     * D-WARM-03: true khi khung da tai xong ma thieu (< required),
     * khong loi — "short", khong phai failed.
     */
    short: boolean;
    /** D-WARM-03: true khi dang cho 1 lan tu thu lai short sau 5 phut. */
    shortRetryPending: boolean;
    /** Slice H1/D1 §10 (b): ly do loi tai gan nhat (null khi khong loi). */
    lastError: string | null;
  }[];
  /** Slice H1/D1 §10 (c): true khi co khung HTF cua ma nay dang retry (de disable nut "Tai lai"). */
  warmupRetrying: boolean;
  /**
   * D-WARM-04: true khi lich su M1 preload loi (HOTFIX #2) — Decision
   * tab hien note + nut "Tai lai lich su M1".
   */
  historyFailed: boolean;
  /** D-WARM-04: true khi M1 cua ma nay dang retry (de disable nut "Tai lai lich su M1"). */
  m1Retrying: boolean;
  /**
   * D-WARM-04 (R5 §4): true khi con luot tu thu lai M1 dang cho
   * (timer) HOAC dang chay — panel chon note "dang thu tai lai";
   * false (da het luot) -> note ngan khong con ve "dang thu tai lai".
   */
  m1AutoRetryPending: boolean;

  /** Volume (V11-2); null khi ma chua chay. */
  volume: {
    kind: VolumeKind;
    /** Volume nen M1 moi nhat; null khi chua co nen. */
    lastVolume: number | null;
    /** Ti le nen volume=0 trong 100 nen dong gan nhat; null khi chua du nen. */
    zeroVolumeShare: number | null;
    /** volumeUnusable hoac zeroVolumeShare >= 0.2 (R5 §2.3). */
    unusable: boolean;
    /** Gia tri OBV moi nhat; null → "Không khả dụng". */
    obv: number | null;
    /** Gia tri MFI moi nhat; null → "Không khả dụng". */
    mfi: number | null;
    /** Luon null o V11-3 — CMF chi hien thi (D-24). */
    cmf: null;
  } | null;

  credit: {
    /** false → "Chưa có key Twelve Data — không tính credit" (khong hien so 0). */
    hasKey: boolean;
    used: number;
    remaining: number;
    cap: number;
    nearCap: boolean;
    exceeded: boolean;
    silverPoll: {
      lastPollAtMs: number | null;
      /** Lan poll ke tiep (lastPollAt + 180s, hoac sau cooldown); null khi chua poll bao gio. */
      nextPollAtMs: number | null;
      stoppedReason: "none" | "key-error" | "plan-error" | "exceeded" | "cooldown";
    };
  };

  /** RiskPolicy GD8 (che do Paper); null khi execution chua mo (chua co policy). */
  risk: {
    riskPct: number;
    dailyLossLimitPct: number;
    /** Gioi han sut giam (V11-6 §2.3); mac dinh 0.1 khi policy khong dat. */
    drawdownLimitPct: number;
    maxOpenPositions: number;
    newsPauseMin: number;
    killSwitchOn: boolean;
  } | null;

  /**
   * V11-6 §2.3: so vi the dang mo cung huong voi quyet dinh hien tai
   * (BUY/SELL); 0 khi quyet dinh la WAIT/NO_TRADE hoac khong co vi the.
   */
  openPositionsSameDirection: number;

  /** Thong so hop dong (V11-1b); present = usableContractSpec != null. */
  contractSpec: {
    present: boolean;
    source: ContractSpec["source"] | null;
    verifiedByUser: boolean;
  };

  /**
   * SRC-MAP lat 1 (FRED, R3 §3.2): snapshot boi canh vi mo dung chung
   * moi ma (DGS10 / FEDFUNDS / CPI 12 thang / UNRATE). null khi chua
   * co key FRED / loi fetch / 429 -> the an han (D-SRC-03, khong bia so).
   */
  macro: MacroSnapshot | null;

  /**
   * SRC-MAP lat 2 (R3 §3.3/§3.4): doi chieu spot cua ma dang xem
   * (goldApi.dev cho vang/bac, CoinGecko cho BTC/ETH) so voi gia
   * nguon chinh tai thoi diem poll. null khi demo / thi truong dong
   * / chua co key goldapi / loi fetch / chua co gia chinh -> an
   * dong doi chieu (D-SRC-03, khong bia so).
   */
  spotCheck: SpotCheck | null;

  /**
   * SRC-MAP lat 5 (R3 §3.7): funding rate + open interest Binance
   * futures (BTC/ETH/XAUUSDT), mo ta thuan. Rong khi demo / loi /
   * 429 backoff / du lieu cu -> an muc (D-SRC-03). Khong vao diem
   * so hay cong nao.
   */
  fundingOi: FundingRow[];

  /** Canh bao dieu kien (v1.0) cua ma — khong dung chu MUA/BAN (R5 §1.2, S-4). */
  conditionAlerts: {
    ruleId: string;
    ruleName: string;
    state: AlertState;
    enabled: boolean;
  }[];
}
