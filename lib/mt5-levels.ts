import type { ScanDirection } from "@/lib/chart-scan";

export type Mt5DailyBar = {
  time?: string;
  openPrice?: number;
  highPrice?: number;
  lowPrice?: number;
  closePrice?: number;
  open?: number;
  high?: number;
  low?: number;
  close?: number;
};

export type TradeLevels = {
  symbol: string;
  direction: ScanDirection;
  entry: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  risk: number;
  rewardRatio: "1:3";
  digits: number;
  barTime: string | null;
  source: "PriceHistoryEx";
};

const D1_MINUTES = 1440;

export function mt5DailyTimeframe(): number {
  return D1_MINUTES;
}

function barHigh(bar: Mt5DailyBar): number | null {
  const value = Number(bar.highPrice ?? bar.high);
  return Number.isFinite(value) ? value : null;
}

function barLow(bar: Mt5DailyBar): number | null {
  const value = Number(bar.lowPrice ?? bar.low);
  return Number.isFinite(value) ? value : null;
}

function roundPrice(value: number, digits: number): number {
  const factor = 10 ** Math.max(0, Math.min(8, digits));
  return Math.round(value * factor) / factor;
}

/**
 * SL from recent daily structure → entry → TP1/TP2/TP3 at 1R / 2R / 3R (1:3).
 * Buy SL under recent daily lows; sell SL above recent daily highs.
 */
export function computeDailyTradeLevels(input: {
  symbol: string;
  direction: ScanDirection;
  entry: number;
  bars: Mt5DailyBar[];
  digits?: number;
}): TradeLevels | null {
  const entry = Number(input.entry);
  if (!Number.isFinite(entry) || entry <= 0) return null;
  if (!Array.isArray(input.bars) || input.bars.length === 0) return null;

  const digits =
    typeof input.digits === "number" && Number.isFinite(input.digits)
      ? Math.max(0, Math.min(8, Math.floor(input.digits)))
      : guessDigits(entry);

  const point = 10 ** -digits;
  const highs: number[] = [];
  const lows: number[] = [];
  for (const bar of input.bars) {
    const high = barHigh(bar);
    const low = barLow(bar);
    if (high !== null) highs.push(high);
    if (low !== null) lows.push(low);
  }
  if (highs.length === 0 || lows.length === 0) return null;

  const recentHigh = Math.max(...highs);
  const recentLow = Math.min(...lows);
  const range = Math.max(recentHigh - recentLow, point * 50);

  let stopLoss: number;
  if (input.direction === "buy") {
    stopLoss = recentLow - point * 10;
    // Keep risk meaningful vs daily range (at least ~25% of range).
    const minRisk = range * 0.25;
    if (entry - stopLoss < minRisk) stopLoss = entry - minRisk;
    if (stopLoss >= entry) stopLoss = entry - Math.max(range * 0.35, point * 50);
  } else {
    stopLoss = recentHigh + point * 10;
    const minRisk = range * 0.25;
    if (stopLoss - entry < minRisk) stopLoss = entry + minRisk;
    if (stopLoss <= entry) stopLoss = entry + Math.max(range * 0.35, point * 50);
  }

  const risk = Math.abs(entry - stopLoss);
  if (!Number.isFinite(risk) || risk <= 0) return null;

  const tp1 =
    input.direction === "buy" ? entry + risk * 1 : entry - risk * 1;
  const tp2 =
    input.direction === "buy" ? entry + risk * 2 : entry - risk * 2;
  const tp3 =
    input.direction === "buy" ? entry + risk * 3 : entry - risk * 3;

  const last = input.bars[input.bars.length - 1];
  return {
    symbol: input.symbol,
    direction: input.direction,
    entry: roundPrice(entry, digits),
    stopLoss: roundPrice(stopLoss, digits),
    tp1: roundPrice(tp1, digits),
    tp2: roundPrice(tp2, digits),
    tp3: roundPrice(tp3, digits),
    risk: roundPrice(risk, digits),
    rewardRatio: "1:3",
    digits,
    barTime: typeof last?.time === "string" ? last.time : null,
    source: "PriceHistoryEx",
  };
}

export function takeProfitForIndex(
  levels: TradeLevels,
  index: number,
): number {
  const slot = ((index % 3) + 3) % 3;
  if (slot === 0) return levels.tp1;
  if (slot === 1) return levels.tp2;
  return levels.tp3;
}

function guessDigits(price: number): number {
  if (price >= 100) return 2;
  if (price >= 10) return 3;
  return 5;
}
