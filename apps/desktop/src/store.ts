import { create } from "zustand";

export type LayoutMode = 1 | 2 | 4;
export type RightTab = "watchlist" | "signals" | "alerts";

interface AppState {
  symbol: string;
  timeframe: string;
  customTimeframe: string;
  candleType: "candles" | "heikin-ashi" | "line";
  layout: LayoutMode;
  rightOpen: boolean;
  rightTab: RightTab;
  firstRunAck: boolean;
  setSymbol: (s: string) => void;
  setTimeframe: (t: string) => void;
  setCustomTimeframe: (t: string) => void;
  setCandleType: (t: AppState["candleType"]) => void;
  setLayout: (l: LayoutMode) => void;
  setRightOpen: (open: boolean) => void;
  setRightTab: (t: RightTab) => void;
  ackFirstRun: () => void;
}

const ACK_KEY = "goldpulse.firstrun.ack";

export const useAppStore = create<AppState>()((set) => ({
  symbol: "XAUUSD",
  timeframe: "M9",
  customTimeframe: "",
  candleType: "candles",
  layout: 1,
  rightOpen: true,
  rightTab: "watchlist",
  firstRunAck: typeof localStorage !== "undefined" && localStorage.getItem(ACK_KEY) === "1",
  setSymbol: (symbol) => set({ symbol }),
  setTimeframe: (timeframe) => set({ timeframe }),
  setCustomTimeframe: (customTimeframe) => set({ customTimeframe }),
  setCandleType: (candleType) => set({ candleType }),
  setLayout: (layout) => set({ layout }),
  setRightOpen: (rightOpen) => set({ rightOpen }),
  setRightTab: (rightTab) => set({ rightTab }),
  ackFirstRun: () => {
    try {
      localStorage.setItem(ACK_KEY, "1");
    } catch {
      /* bo qua */
    }
    set({ firstRunAck: true });
  },
}));
