import type { AlertState } from "@goldpulse/alerts";
import type { ContractSpec, VolumeKind, WsCloseInfo } from "@goldpulse/core";

/**
 * View-model Decision Panel (V11-3 §4.2, R3) — engine xay tu Hub +
 * store, component DecisionPanel.tsx chi doc store, khong cham Hub.
 *
 * Quy tac vang (§4.3): moi muc chua co du lieu that hien trang thai
 * trong trung thuc (null / "chua co" / "o V11-4b"), khong mock, khong
 * so gia. V11-3 chi co WAIT — chua co Decision Engine (V11-4b) nen
 * khong co diem so, khong co MUA/BAN, khong co Trade Plan.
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
  /** V11-3: luon WAIT. */
  decision: "WAIT";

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
  }[];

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
    maxOpenPositions: number;
    newsPauseMin: number;
    killSwitchOn: boolean;
  } | null;

  /** Thong so hop dong (V11-1b); present = usableContractSpec != null. */
  contractSpec: {
    present: boolean;
    source: ContractSpec["source"] | null;
    verifiedByUser: boolean;
  };

  /** Canh bao dieu kien (v1.0) cua ma — khong dung chu MUA/BAN (R5 §1.2, S-4). */
  conditionAlerts: {
    ruleId: string;
    ruleName: string;
    state: AlertState;
    enabled: boolean;
  }[];
}
