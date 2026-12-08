# User Guide — GoldPulse Desktop v0.1.0

> **Not investment advice.** GoldPulse Desktop v1.0 only analyses and alerts
> — it never places real orders. All numbers in the app are reference
> information, not buy/sell recommendations.
>
> Vietnamese version: [docs/huong-dan-su-dung.md](huong-dan-su-dung.md).

## Contents

1. [Install](#1-install)
2. [First launch](#2-first-launch)
3. [Entering API keys (Settings screen)](#3-entering-api-keys-settings-screen)
4. [Choosing Demo / Ready / Live data source](#4-choosing-demo--ready--live-data-source)
5. [Main screen](#5-main-screen)
6. [Viewing charts and indicators](#6-viewing-charts-and-indicators)
7. [Drawing on the chart](#7-drawing-on-the-chart)
8. [Creating rules and alerts](#8-creating-rules-and-alerts)
9. [Reading alert statistics](#9-reading-alert-statistics)
10. [SL/TP hints](#10-sltp-hints)
11. [Running a backtest and exporting CSV](#11-running-a-backtest-and-exporting-csv)
12. [Presets and templates](#12-presets-and-templates)
13. [System tray](#13-system-tray)
14. [Keyboard shortcuts](#14-keyboard-shortcuts)
15. [Troubleshooting](#15-troubleshooting)
16. [Decision Engine (v1.2 — internal trial)](#16-decision-engine-v12--internal-trial)

## 1. Install

1. Run the `.msi` file provided by the release team (CI artifact) and
   follow the Windows installer.
2. **Windows SmartScreen:** the current `.msi` is **not code-signed** (code
   signing is part of Phase 6), so Windows may show "Windows protected
   your PC". Click **More info** → **Run anyway** to continue. Only run an
   `.msi` obtained from the project's official release source.
3. System requirements: Windows 10/11 64-bit. The app runs entirely on
   your machine; candle data and keys are stored locally and are not sent
   to any server other than the data providers you configure.

## 2. First launch

On first launch a welcome screen appears:

- **Risk warning:** read it — leveraged gold/crypto trading carries a high
  risk of losing capital.
- **Choose a data source:**
  - **Ready** — the default on desktop: crypto live right away via Binance
    (no key needed), gold uses sample data until you enter the Twelve Data
    key. Gold switches to live prices as soon as you save the key, without
    interrupting crypto.
  - **Demo** — sample data (not real prices), for getting familiar with the
    app.
  - **Live** — real prices from providers (requires keys, see section 3).
- **Missing keys:** the screen lists which keys are still missing for live
  data. You can continue in Ready or Demo mode and enter keys later (the
  **"Enter live gold key"** button opens the Twelve Data group in
  Settings).
- **Apply sample preset:** on by default — adds the "Trend + Momentum"
  indicator set to the first chart cell.
- Click **"Understood — continue"** to enter the app. This screen shows
  only once; to change the data source later, use the source selector in
  the top bar.

## 3. Entering API keys (Settings screen)

Open **Settings** with the **Settings** button in the top bar. Settings is
organised in two sections: **"Live gold — required"** (one key: Twelve
Data) and **"Optional"** (the remaining keys). Each group has a
**"Get a free key ↗"** link to the provider's official registration page.

### Which key is for what

| Group                         | Used for                                                                  |
| ----------------------------- | ------------------------------------------------------------------------- |
| Twelve Data                   | Live gold prices (XAUUSD, XAGUSD) — required for live gold                |
| AllTick                       | Fallback (not used for charts) — currently only used by "Test connection" |
| MarketAux                     | Market news (the app does not call this source yet)                       |
| FRED                          | Macro-economic data (the app does not call this source yet)               |
| goldApi.dev                   | Gold cross-check price — only used by "Test connection"                   |
| CoinGecko Demo                | Crypto cross-check price                                                  |
| Telegram (bot token + chatId) | Sending alerts via Telegram                                               |

OANDA was removed from Settings (no longer used as a data source since 01/12/2026).

AllTick's Free plan only includes demo products — it cannot show live gold prices. For free live gold prices, get a Twelve Data key (Basic plan, 800 credits/day).

Twelve Data's Basic (free) plan **does not include silver (XAG/USD) data** — neither live prices nor history. The silver chart stays empty, the silver price is frozen and silver alerts are paused; the app shows a 'Silver isn't included in the Basic plan' note and makes no further calls. To see live silver, upgrade Twelve Data to Grow or higher, then **restart the app** to retry (or re-enter the key in Settings).

Only **Twelve Data** is needed for live gold; live crypto uses Binance
(no separate key needed for public prices). The rest are optional — the
app still runs without them, you only lose a cross-check source or the
Telegram channel.

### How to enter

1. Paste the key into the matching group's field and click **Save**.
2. A saved key is shown masked (last 4 characters only); identifiers such
   as the Telegram chatId are shown in full so you can verify them.
3. Click **Test connection** to try the provider. This button only makes a
   network call once you have entered that group's keys.
4. To remove a key, click **Delete** next to its field.

### Where keys are stored — and safety rules

- On Windows, keys are stored in **Windows Credential Manager** (via the
  Tauri keyring), never in config files or source code.
- **Never send a key via chat, email or any other channel.** Support never
  needs your real key — only whether it is saved ("Saved" / "Not set" in
  the Settings screen).
- After you save the Twelve Data key, the app re-checks it and opens the
  live gold source automatically.
- In the web demo build (not the desktop app), the input fields are
  disabled and no real key can be entered or saved.

## 4. Choosing Demo / Ready / Live data source

The source selector (**Ready / Demo / Live**) is in the top bar (and in
the first-launch screen). The source is decided per symbol:

- **Ready** (default on desktop): crypto live right away via Binance; gold
  is live if you have entered the Twelve Data key, otherwise gold uses
  sample data (the gold cell reads "DEMO — sample data from 27/11/2026,
  not live prices"). Saving or deleting the key only changes gold — crypto
  is not interrupted.
- **Demo:** every symbol uses sample data replayed from a file (Replay).
  All prices, signals and backtest results are samples — the status bar and
  the Backtest panel clearly say "Sample data (demo)". The **Replay**
  button (▶ in the left toolbar) is only enabled when the selected cell is
  on a demo source.
- **Live:** real prices. Gold comes from Twelve Data, crypto from Binance.
  If you pick Live for gold without a Twelve Data key, the chart shows "No
  data yet" — enter the key (section 3) and try again.

**Note:** alert evaluation is paused on symbols that are on a demo source
(the status bar reads "Alerts paused (demo data)") — this applies both to
demo symbols in Ready mode and to global Demo mode. Paper orders on demo
symbols are labelled **DEMO** in the journal and in the confirmation
dialog.

Switching sources does not delete your rules, presets or templates.

## 5. Main screen

| Area              | Contents                                                                                                                   |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Top bar           | Symbol, timeframe, candle type, layout, indicators, alerts, template, source (Ready/Demo/Live), language (vi/en), Settings |
| Left toolbar      | Drawing tools, bell (alert at price), screenshot, replay                                                                   |
| Centre            | Chart grid with 1 / 2 / 4 cells                                                                                            |
| Right panel       | 4 tabs: Watchlist · Signal stream · Alerts · Backtest                                                                      |
| Bottom status bar | Source light, latency, running alerts, server time (Vietnam time), market open/closed state, version                       |

**Source light** (left of the status bar):

- 🟢 **Green:** connected, latency ≤ 1 second.
- 🟡 **Yellow:** reconnecting, or latency > 1 second.
- 🟡 **Yellow (WS paused):** the gold socket dropped 5 times in a row — the app pauses on purpose for 60 seconds, then retries on its own (see section 15).
- 🔴 **Red:** provider down / no network (see section 15).
- When the **market is closed** (gold: Friday 22:00 UTC → Sunday 22:00
  UTC), the status bar also shows "Market closed" and alerts are paused.

## 6. Viewing charts and indicators

- **Symbols:** XAUUSD, BTCUSDT, ETHUSDT, XAGUSD — change them in the top
  bar or by clicking a chart cell first.
- **Timeframes:** M1, M3, M5, M9, M15, M20, M30, M45, H1, H4, D1, or a
  custom M + N minutes (1–1440) typed in the box next to them.
- **Candle types:** Candlesticks, Heikin Ashi, Line.
- **Layout:** 1, 2 or 4 chart cells; click a cell to make it active (the
  active cell has a bold border).
- **Countdown:** each cell header shows "Closes in MM:SS" (HH:MM:SS for
  frames ≥ H1). Times are UTC.
- **Adding indicators:** press `/` or the **Indicators** button to open
  the library, type to search, click **Add**. Maximum 10 indicators per
  cell.
  - Overlay indicators (MA, Bollinger, PSAR…) draw directly on the main
    candles.
  - Pane indicators (RSI, MACD, Stochastic…) draw in separate panes
    below, up to 3 panes; the first two pane indicators each get their own
    pane, later ones share the third pane. Drag the divider to resize a
    pane.
  - Changing the number of panes (adding/removing a pane indicator)
    **keeps your current zoom level**.
- **Indicator settings:** click **Settings** on an indicator's title to
  change parameters, colour, line width and thresholds; **Hide/Show** to
  hide it temporarily; **Delete** to remove it.
- **Chart screenshot:** the camera button in the left toolbar saves a PNG
  of the active cell.
- **Replay (Demo):** the ▶ button is only available in Demo mode — it
  replays the sample data from the start so you can watch signals form
  over time.

## 7. Drawing on the chart

Pick a tool in the left bar, then click/drag on the chart:

| Tool                                         | How to use                                          |
| -------------------------------------------- | --------------------------------------------------- |
| Cursor                                       | View prices/crosshair; click a drawing to select it |
| Horizontal / Vertical line                   | Click one point to place the line                   |
| Trend line / Rectangle / Fibonacci / Measure | Click the first point, then the second              |
| Text                                         | Click a point, type the text, press Enter           |
| Erase                                        | Click a drawing to delete it immediately            |

- A selected drawing is drawn bolder and shows handles at both ends —
  drag a handle to adjust it.
- **Delete the selected drawing:** click a drawing to select it (you can
  select while holding any drawing tool, not only Cursor), then press
  **Delete** (or **Backspace**), or click the **✕ Delete** button next to
  it. When the chart has drawings, a floating toolbar in the top-right
  corner always shows **✕ Delete selected drawing** / **🗑 Delete all
  drawings** (delete-all asks for confirmation in 2 steps). Right-click a
  drawing for a **Delete this drawing** menu.
- Mid-draw (first point placed): **Delete** cancels the first point instead
  of deleting the previously selected drawing.
- Drawings are saved automatically on your machine (per symbol +
  timeframe) and reappear when you reopen the app.

## 8. Creating rules and alerts

### Quick price alert

Click the **bell** button in the left toolbar (or press **Alt+A**): the
dialog opens with the price at your cursor position (if that cannot be
read, it uses the latest tick price — the dialog states the price source).
Enter a target price, pick a direction (Up/Down) and channels, then click
**Create alert**.

### Indicator rules

In the **Alerts** tab of the right panel, create a rule from the built-in
presets:

- **Trend + Momentum — Up / Down** (sample preset).
- **Price alert** (touch a price level).
- **Custom** (indicator conditions, e.g. RSI crossing a threshold, price
  crossing an MA…).

Each rule has: symbol, timeframe, direction, condition, **lead time
(seconds)** — how early to warn before the candle closes; for frames ≤ M2
the lead time is automatically halved — and a **cooldown (bars)** after
each alert.

### Channels

Pick at least one channel: in-app popup, sound, Windows notification
(toast), Telegram (needs bot token + chatId, see section 3). If toast is
unavailable, the app sends an in-app popup instead and says so.

### Alert lifecycle

`Idle → Armed → Pre-alert (PRE) → Confirmed / Cancelled → Cooldown`:

- **Pre-alert:** the condition is about to be met before the candle closes
  (within the lead time).
- **Confirmed:** the condition holds when the candle closes — this is the
  real signal.
- **Cancelled:** the condition no longer holds when the candle closes.
- Alerts are **paused** when the market is closed, the provider is down,
  or candles are missing data — no false alerts on unreliable data.
- The **Alerts** tab lists running rules, a log of fired alerts, and a
  button to delete a rule.

## 9. Reading alert statistics

**Alerts** tab → **Alert statistics**:

- **Total signals**, **cancel %** (= cancelled / pre-alerts),
  **confirm %** (= confirmed / pre-alerts). With no data yet, these show
  "—".
- Tables by rule / by channel / by symbol / by timeframe: attempted sends,
  successful sends, delivery rate. Only channels that were **actually
  delivered** count — an unconfigured channel does not affect the rate.
- Note: "direction accuracy after N bars" is **not** computed here (it
  needs candle data) — see Backtest in section 11.

## 10. SL/TP hints

When you create an alert, the dialog shows a hint of
**SL = 1.5×ATR(14), TP = 3×ATR(14)** computed from that symbol's actual
volatility.

- The hint is **reference only** — not an order recommendation.
- When there is not enough data for ATR(14), the dialog says so instead of
  inventing a number.
- GoldPulse places no orders — SL/TP are reference numbers for you to
  consider elsewhere.

## 11. Running a backtest and exporting CSV

The **Backtest** tab in the right panel has 2 modes. **Backtests only
run on sample (demo) data or live data saved on your machine** — results
are not real market performance.

### Mode 1 — Alert backtest (default)

1. Pick a **rule** and a **From → To** time range.
2. Click **Run backtest**.
3. Results: number of trades, win rate, profit factor, max drawdown, and
   pre-alert / confirmed / cancelled counts.
4. The table shows at most the first 100 trades; click **Download CSV** to
   download `goldpulse-backtest.csv` with **all** trades (entry/exit time,
   entry/exit price, P&L, reason).

How results are computed (so you read them correctly):

- Enter at the moment an alert is **confirmed** (candle close), exit at
  SL/TP or at the end of the range.
- Costs use the shared model: no spread data means **no spread is added**
  (stated in the report); slippage 0; fee 0 by default. P&L in this table
  is in price units (not converted to USD, because the old mode has no
  size/specs).
- Zero trades in a day does not mean an error — the rule may simply not
  have triggered that day.

### Mode 2 — Decision backtest (v1.2)

Replays the **Decision Engine** on historical data: same scores, same
check gates, same Trade Plan (SL/TP/R:R/size) as when running live.

1. Pick the **Decision backtest (v1.2)** tab, the entry timeframe
   (M1/M5/M15) and the data source: **Sample data (free)** or **Live /
   SQLite data (Pro Full)**.
2. Pick a **From → To** range (default: the last 45 days when using live
   data) and the 3-segment split ratios (default 60/20/20).
3. Tick **Run walk-forward** to check stability across several time
   windows (default train 60 days / test 15 days / step 15 days).
4. Click **Run decision backtest** — it runs in a separate Worker, so it
   does not block the UI.

Results show 7 metrics (K1): number of trades, win rate, profit factor,
max drawdown, net return, expectancy in USD/trade, expectancy in
R/trade — computed separately for the 3 segments **train / validation /
OOS** (the OOS segment is data never used to look at the strategy), plus
the OOS-vs-train difference. Walk-forward (if run) shows each fold plus
the mean net return / standard deviation and a stability note; a last
fold short on data is skipped and the number of skipped folds is stated.

Notes on reading the results:

- Sample data is only 1 day — **not enough warm-up** (needs ≥ 630 entry
  candles), so every candle is "INSUFFICIENT DATA". Use live data for a
  meaningful run. M15 needs ≥ 100 days of M1 data (H4 warm-up = 600
  candles); M5 only needs about 25 days.
- Entries fill at the **open of the next candle** after the confirming
  candle (not at the confirming candle's close). A signal on the last
  candle of the range that cannot fill is reported as "unfilled", not
  counted as a trade.
- A candle that touches both SL and TP in the same candle → exits at SL
  and is marked **"ambiguous"** (we cannot know which level price hit
  first inside the candle).
- The **assumption box** under the results states everything: the cost
  model, the fill model, the data + config fingerprints (so a run can be
  reproduced exactly), the 3-segment split ratios, and the line
  "Chưa mô hình hóa funding/overnight" (funding/overnight is not modelled). The CSV contains the same lines.
- Every run is saved to the **Backtest history** at the bottom of the
  tab — click a row to reopen a saved report summary (metrics,
  fingerprint, run period).

### Scanner — scan many symbols at once

The **Decision** tab also has a **Scanner**: up to 10 symbols per sweep
(Pro Full: 8 symbols; VIP: 10 symbols), reading only candles already
loaded, so **0 credits per sweep**, auto-scanning when an M15 candle
closes. The Scanner needs the Pro Full plan or above (Pro Execution
does not include it). The scan list is saved in Settings.

## 12. Presets and templates

**Strategy presets** (Alerts tab):

- **Built-in:** "Trend + Momentum" — click **Apply** to add all of its
  rules to your list (a rule whose id clashes gets a new id, nothing is
  overwritten).
- **Save a preset:** type a name and click **Save current alerts** to save
  all current rules as your own preset.
- **Export/Import:** export a preset to a `.json` file and import it back
  from a `.json` file (an invalid file is rejected with a clear message).

**Chart templates** (Template menu in the top bar):

- **Ctrl+S** saves the current layout + all cells as a template.
- The Template menu loads/deletes saved templates and exports/imports
  templates as `.json`.

## 13. System tray

- Closing the app window **hides the app to the system tray** instead of
  quitting — alerts keep running in the background.
- Right-click (or click) the GoldPulse icon in the tray to open the menu:
  **Show / Hide**, **Alerts running: N** (updated in real time),
  **Quit**.
- To quit completely, choose **Quit** in the tray menu.

## 14. Keyboard shortcuts

| Key                    | Action                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------- |
| `/`                    | Open the indicator library                                                            |
| `1`–`9`                | Change the active cell's timeframe (M1, M3, M5, M9, M15, M20, M30, M45, H1)           |
| `Ctrl+S`               | Save the current template                                                             |
| `Alt+A`                | Open the price-alert dialog at the cursor price                                       |
| `Delete` / `Backspace` | Delete the selected drawing (any tool, active cell); mid-draw cancels the first point |

Shortcuts do nothing while you are typing in an input field.

## 15. Troubleshooting

**Red source light (no connection)**

1. Check the machine's network.
2. Recheck your keys in Settings: a wrong or missing key makes the
   provider refuse the connection ("Not set" state, or a failed connection
   test).
3. If you use Live for gold without a Twelve Data key: switch to Demo
   temporarily, enter the key, then switch back to Live.
4. Losing the network at startup does not break the app — it keeps running
   with empty data and patches the gap when the network returns.

**Yellow light, live prices not arriving**

- Yellow means reconnecting, or latency > 1 second. Wait a few seconds;
  if it persists, check the network and run **Test connection** in
  Settings.
- **"WS paused for N seconds"** (yellow light + this note in the status
  bar and the Decision tab): the gold socket dropped 5 times in a row,
  so the app pauses on purpose for 60 seconds, then retries on its own
  — **do nothing**, do not click again, do not restart the app. If this
  state repeats many times in one day, tell R6 and include the "Last
  socket close" line from the Decision tab (the close code, e.g. 1006
  = abnormal closure, helps trace why the socket drops).
- If the light is green but prices are frozen, the market may be closed
  (gold closes Friday 22:00 UTC → Sunday 22:00 UTC) — see the "Market
  closed" note in the status bar. Twelve Data still returns candles on
  weekends, but those are filler candles (frozen prices); the app already
  filters most of them when loading history.

**Telegram alerts not arriving**

1. Check that both the **bot token and chatId** are entered in Settings.
2. Click **Test connection** for the Telegram group.
3. Check that the Telegram channel is selected for the rule (channels are
   chosen per rule).
4. Check **Alert statistics** (section 9): the "Attempted / Delivered"
   columns show whether Telegram was called. The app retries up to 3 times
   on network / Telegram server errors; a wrong token (401) is not
   retried — recheck the token.
5. Alerts are only sent once a candle has closed and the condition is
   confirmed; "Pre-alert" (PRE) signals are not sent to Telegram.

**SmartScreen blocks the .msi**

- Because the `.msi` is not code-signed yet: click **More info** →
  **Run anyway**. Only run files from the official release source.

**App says "No data yet"**

- Live mode + gold symbol + no Twelve Data key → enter the key
  (section 3).
- Live mode + crypto symbol: check the network to Binance.
- Demo mode still empty: press Replay (▶) to reload the sample data.

**Alerts not firing**

- Check the rule is in the "Armed" state (Alerts tab).
- Alerts pause while the market is closed or the provider is down — this
  is correct behaviour, not a bug.
- Check the rule's timeframe: an M15 rule is only evaluated when an M15
  candle closes.

**Server time looks wrong**

- The server time in the status bar comes from the provider and is shown
  in Vietnam time. If it looks far off, recheck the key and connection;
  the candle-close countdown is always computed from the candles' UTC
  time.

---

## 16. Decision Engine (v1.2 — internal trial)

> This feature is only available in the **internal trial build**
> (Founder + named testers). A wide release needs a lawyer opinion +
> Founder approval to enable signals. **Not investment advice.**

The **Decision** tab in the right panel shows the Decision Engine's
decision for the selected symbol, in this order: **decision → score
breakdown → Trade Plan → risk account → data**.

### What a decision means

- **BUY / SELL**: the conditions currently agree in that direction.
- **WAIT**: not enough conditions for a setup yet — the score is below
  threshold, more data is awaited, or a check gate blocked the setup.
- **Early setup (PRE)**: a candidate appears before the candle closes
  (up to 60 seconds) — **not an order**. At the close, the system
  recomputes from the closing price: still qualifying → **Confirmed**;
  otherwise → **Cancelled** with a reason (score drop, bad data, R:R
  failed, multi-timeframe conflict, …).
- Cancelling a setup **does not mean you lost a trade** — it means the
  setup no longer qualifies.

### The score

- The score is **how much the signal conditions agree, not a win
  probability**. Example: **81.2 is the fit score of the buy
  conditions — not an 81.2% win rate.** It is normalized over the
  groups that have data (in this example without the Volume group), not
  on a full 100-point scale.
- Thresholds: score ≥ 75 and a gap ≥ 15 to become a candidate. The
  system keeps a candidate while the score oscillates around the
  threshold (it is only cancelled below 70 or when the gap falls below
  10).
- Volume group: gold has no real volume, so this group is **not
  available — it is not counted in the score**. When the entry
  timeframe is rising, the SELL score is capped at 60 (the system does
  not trade against the trend by default).
- Per-group score details are only shown on the **Pro Full** plan; Free
  only sees the total score + the excluded groups.

### Trade Plan

When a setup exists, the panel shows **Entry / Stop loss (SL) / Take
profit (TP1, TP2) / R:R / Position size / Risk amount** and the expiry
time.

- SL = the setup's invalidation level ∓ 0.5×ATR; without such a level
  it uses entry ∓ 1.5×ATR (marked "ATR fallback"). TP1 = the nearest
  resistance / support; TP2 = entry ± 2×(TP1 − entry). R:R is checked
  at **confirmation** (threshold 1.5); the early alert still shows the
  true R:R even when it is below 1.5.
- **No confirmed contract specs** → position size and risk amount show
  "—" (no invented numbers). Click **Enter specs**, enter the values
  from your broker and tick "I checked these against my broker" to see
  the size. Sample specs are labelled **"Sample — check against your
  broker"** and are not confirmed until you tick.
- Costs: when there is no spread data, **no spread is added** (stated in
  the plan); the Paper trading fee defaults to 0 — change it in
  **Settings → Risk & Paper Orders → Paper fee per round-trip** (applied
  to Paper orders at close; the decision backtest uses a fee of 0).

#### Trade Plan Overlay — lines and touch marks on the chart

When a plan is **confirmed (CONFIRM)**, the chart draws the lines and
marks of the running plan (the overlay only draws the active plan, it
does not redraw history):

- **Dashed lines**: Entry (blue), SL (red), TP1/TP2/TP3 (purple —
  TP1 darkest, TP3 lightest). TP3 = entry ± 3×(TP1 − entry). Each line
  is labelled with its price, e.g. "Entry 3650.00", "TP1 3670.00".
- **BUY / SELL label** at the confirmation candle: BUY (green) below
  the bar, SELL (red) above the bar.
- **Touch marks** at the closed candle that touched a level: ★TP1 /
  ★TP2 / ★TP3 (purple), SL (red, no ★). **A wick counts as a touch**
  — it is enough for the candle's high / low to cross the level; the
  close does not need to cross it.
- **Expired**: after the plan's expiry time, while its levels are still
  being tracked, the Entry line fades (50%) and its label changes to
  "Entry (entry expired)". An expired plan is no longer enterable, but
  its levels are still tracked until SL/TP3 is touched, it is
  cancelled, or a new plan replaces it. The Decision panel still hides
  the plan after expiry (the panel is about enterability; the overlay
  is about tracking the outcome).
- The overlay ends (lines and marks disappear) when: SL is touched,
  TP3 is touched, the plan is cancelled, or a new plan is confirmed.
  Touching TP1/TP2 keeps the overlay drawn — taking partial profit is
  your decision; the system never closes anything by itself.

#### Hit-rate by level panel (bottom-right of the chart)

The **HIT-RATE BY LEVEL** panel summarises the 100 most recent
confirmed plans (within 90 days) for the symbol and timeframe shown:
TOTAL (resolved plans) + how many plans touched each of TP1/TP2/TP3/SL

- % of TOTAL, plus running / cancelled counts and the sample start date.

* **The touch rate is NOT a win rate.** Touching TP1 at 0.5R does not
  mean that trade was profitable — the panel only counts how many plans
  touched each level. It promises no profit and shows no money figure
  derived from the rate.
* A plan's result is locked at its **first touch** (TP1 or SL): TP1
  first counts as TP1 (a later TP2/TP3 touch counts additionally);
  SL first counts as SL. A candle touching both SL and TP counts as SL.
  A plan cancelled before touching anything is excluded from TOTAL and
  counted as "Cancelled".
* While TOTAL is below 10 resolved plans, % shows "—" with a
  "not enough data" note. Before any plan is confirmed, the panel shows
  a message waiting for the first CONFIRM decision.
* The numbers come from data stored on your machine and **do not change
  when you scroll or zoom the chart**. Plans from before TP3 existed
  (no TP3) still count towards TOTAL but can never touch TP3 — the
  panel notes how many such plans are in the sample.

### Placing a Paper order from the Trade Plan

When a setup is **Confirmed**, the panel shows a **"Place order from
plan (Paper)"** button.

- The order uses the plan's Entry/SL/TP1 exactly, goes through the
  RiskGate and the confirmation dialog like an alert order (no bypass)
  — you still have to confirm in the dialog. The order is in Paper
  (simulated) mode.
- The button only appears once the setup is confirmed (a plan in the
  Early state cannot be ordered — its entry is the live price, not a
  closing price). Once the plan expires (past the close of the next
  entry candle) the button is disabled.
- The order carries the decision id — open the **Journal** and the trade
  shows a **Decision** column and a **Followed plan** column (Yes/No —
  whether the trade matched the plan's entry/SL/TP/size).

### Risk account

- Choose the source in **Settings → Risk & Paper Orders → Risk
  account**: **Paper Trading (simulated)** (default, simulated capital
  10,000 USD), **Self-reported** (you enter capital + record real
  trades in the Journal), or **Not selected** (the daily loss limit is
  not applied). MT5 is only available in v2.0.
- **Paper fee per round-trip** (USD/round, ≥ 0, default 0) is entered in
  the Paper block of the same Settings screen — deducted from P&L when a
  Paper trade closes; the Journal always records net-of-fee P&L (the
  **Fee** column shows each trade's total spread + slippage + fee cost).
- Limits: risk per trade **0.5%** (Paper/beginner), daily loss **2%**,
  total open risk **2%**, maximum drawdown **10%** from the equity
  peak. Hitting a limit → no new setups until the reset at 00:00
  Vietnam time or until you change the configuration.
- **Self-reported** means GoldPulse only knows what you record
  yourself. If you forget to record a real trade, the daily loss limit
  and total open risk may be understated — record every trade before
  trusting these limits.
- Risk limits are only **enforced on the Pro Full** plan; on Free they
  are shown, not enforced. Changing the account source resets the
  day's counters and is logged.

### Journal

The **Journal** tab lists closed trades, separately for Paper and Live
(never mixed). Each row shows the fee (total spread + slippage + fee
cost), whether the trade followed its Trade Plan (**Theo plan** —
Có/Không, blank for manual/old trades), and the originating decision
(**Quyết định** — blank for manual/alert trades). The CSV export
contains the same columns (`fees`, `followed_plan`, `decision_id`).

### Data needed for Decision to run

- The entry timeframe needs **≥ 200 closed candles**; higher
  timeframes (H1/H4/D1) need **≥ 600 closed candles** each. Not enough
  → the panel shows "INSUFFICIENT DATA — not enough candles to score" with a reason (like WAIT).
  Gold weekend-filler candles (Friday 22:00 UTC → Sunday 22:00 UTC)
  are filtered out before computing.
- Computation runs every second on your machine; no data is sent
  anywhere.

### Full risk warning

GoldPulse does not place real-money orders by itself. The score measures signal agreement, not win probability. The trade plan (Entry/SL/TP, size, risk amount) is only a reference, calculated with estimated costs — spread, fees, slippage — and real spread data may not be available. Price data can be broken, delayed or missing; when it is, the system blocks signals instead of guessing. Figures you enter yourself (capital, real trades) are only accurate if you record them all. Sample contract specs must be verified against your broker before use for sizing. Trading gold and crypto carries high risk, and you can lose your entire investment.

> Internal trial scope (Founder + named testers) — not a wide release. The disclaimer has not been reviewed by a lawyer.

_GoldPulse Desktop v0.1.0 — Phase 6. Design document: see the project's
20-page design file. For any key/account questions, re-read section 3 —
never send a key to anyone._
