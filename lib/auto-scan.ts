import type { ScanDirection } from "@/lib/chart-scan";
import type { Mt5DailyBar, TradeLevels } from "@/lib/mt5-levels";

export type CandleBar = {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
};

export type AutoScanAction = "buy" | "sell" | "skip";

export type AutoCandlePlan =
  | {
      action: "buy" | "sell";
      direction: ScanDirection;
      accuracy: number;
      entry: number;
      summary: string;
    }
  | {
      action: "skip";
      accuracy: number;
      reason: string;
    };

/** M15 bars for right-edge candle rules. */
export const AUTO_SCAN_TIMEFRAME = 15;

export const AUTO_SCAN_GATE = 70;

export function normalizeCandleBars(raw: unknown): CandleBar[] {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((bar) => {
      if (!bar || typeof bar !== "object") return null;
      const row = bar as Mt5DailyBar & {
        Time?: string;
        Open?: number;
        High?: number;
        Low?: number;
        Close?: number;
      };
      const close = Number(row.closePrice ?? row.close ?? row.Close);
      const open = Number(row.openPrice ?? row.open ?? row.Open);
      const high = Number(row.highPrice ?? row.high ?? row.High);
      const low = Number(row.lowPrice ?? row.low ?? row.Low);
      if (
        !Number.isFinite(close) ||
        close <= 0 ||
        !Number.isFinite(open) ||
        !Number.isFinite(high) ||
        !Number.isFinite(low)
      ) {
        return null;
      }
      return {
        time: String(row.time ?? row.Time ?? ""),
        open,
        high,
        low,
        close,
      };
    })
    .filter((bar): bar is CandleBar => bar !== null);
}

function candleSide(bar: CandleBar): ScanDirection | null {
  if (bar.close > bar.open) return "buy";
  if (bar.close < bar.open) return "sell";
  return null;
}

/**
 * Candle rules: last candle + last 8 + last 20 must agree.
 * Returns Buy/Sell with accuracy %, or Skip.
 */
export function evaluateCandleRules(barsRaw: unknown): AutoCandlePlan {
  const rows = normalizeCandleBars(barsRaw);
  // Need a full recent window (8); swing uses up to 20 when available.
  if (rows.length < 8) {
    return {
      action: "skip",
      accuracy: 0,
      reason: "Not enough live candles.",
    };
  }

  // Prefer closed M15 bars for side/alignment; keep the live tip for entry.
  const closed =
    rows.length >= 9 ? rows.slice(0, -1) : rows;
  const recent = closed.slice(-8);
  const swing = closed.slice(-Math.min(20, closed.length));
  const lastClosed = recent[recent.length - 1]!;
  const live = rows[rows.length - 1]!;
  const direction = candleSide(lastClosed);
  if (!direction) {
    return {
      action: "skip",
      accuracy: 40,
      reason: "The live candle is flat.",
    };
  }

  const aligned = recent.filter((bar) => candleSide(bar) === direction).length;
  const recentMove = lastClosed.close - recent[0]!.open;
  const swingMove = lastClosed.close - swing[0]!.open;
  const recentAgrees = direction === "buy" ? recentMove > 0 : recentMove < 0;
  const swingAgrees = direction === "buy" ? swingMove > 0 : swingMove < 0;
  // ~0.03% of price — enough to reject noise, not so large it zero-rates FX.
  const minMove = Math.abs(lastClosed.close) * 0.0003;

  if (
    aligned < 5 ||
    !recentAgrees ||
    !swingAgrees ||
    Math.abs(recentMove) < minMove
  ) {
    const soft =
      aligned >= 5 ? 62 : aligned >= 4 ? 55 : aligned >= 3 ? 48 : 35;
    return {
      action: "skip",
      accuracy: soft,
      reason: "Live market is not aligned — Skip.",
    };
  }

  const accuracy =
    aligned >= 8 ? 89 : aligned >= 7 ? 86 : aligned >= 6 ? 81 : 76;

  return {
    action: direction,
    direction,
    accuracy,
    entry: live.close,
    summary:
      direction === "buy"
        ? "Live candles rising with the session."
        : "Live candles falling with the session.",
  };
}

export function passesAutoGate(plan: AutoCandlePlan): boolean {
  return (
    (plan.action === "buy" || plan.action === "sell") &&
    plan.accuracy >= AUTO_SCAN_GATE
  );
}

export function isTradeableAutoPlan(
  plan: AutoCandlePlan,
): plan is Extract<AutoCandlePlan, { action: "buy" | "sell" }> {
  return passesAutoGate(plan);
}

export type AutoScanPass = {
  action: "buy" | "sell";
  direction: ScanDirection;
  accuracy: number;
  symbol: string;
  requestedSymbol: string;
  summary: string;
  levels: TradeLevels;
  source: string;
  timeframe: number;
};

export type AutoScanSkip = {
  action: "skip";
  accuracy: number;
  symbol: string;
  requestedSymbol: string;
  reason: string;
  source?: string;
  code?: string;
};
