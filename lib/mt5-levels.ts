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
  /** Reward multiples for TP1 / TP2 / TP3 vs risk. */
  rewardRatio: "1 / 1.5 / 2";
  atr: number;
  digits: number;
  barTime: string | null;
  source: "PriceHistoryEx";
  method: "atr-structure";
};

/** M15 — preferred structure/ATR timeframe (realistic risk, not daily extremes). */
export const LEVELS_TIMEFRAME_M15 = 15;
/** Kept for callers that still reference the old helper name. */
export const D1_MINUTES = 1440;

export function mt5DailyTimeframe(): number {
  return D1_MINUTES;
}

export function mt5LevelsTimeframe(): number {
  return LEVELS_TIMEFRAME_M15;
}

function barHigh(bar: Mt5DailyBar): number | null {
  const value = Number(bar.highPrice ?? bar.high);
  return Number.isFinite(value) ? value : null;
}

function barLow(bar: Mt5DailyBar): number | null {
  const value = Number(bar.lowPrice ?? bar.low);
  return Number.isFinite(value) ? value : null;
}

function barClose(bar: Mt5DailyBar): number | null {
  const value = Number(bar.closePrice ?? bar.close);
  return Number.isFinite(value) ? value : null;
}

function roundPrice(value: number, digits: number): number {
  const factor = 10 ** Math.max(0, Math.min(8, digits));
  return Math.round(value * factor) / factor;
}

/**
 * Wilder-style ATR from OHLC bars (uses true range).
 * Falls back to average high-low range when history is short.
 */
export function averageTrueRange(
  bars: Mt5DailyBar[],
  period = 14,
): number | null {
  if (!Array.isArray(bars) || bars.length < 2) return null;
  const trs: number[] = [];
  for (let i = 1; i < bars.length; i += 1) {
    const high = barHigh(bars[i]!);
    const low = barLow(bars[i]!);
    const prevClose = barClose(bars[i - 1]!);
    if (high === null || low === null || prevClose === null) continue;
    const tr = Math.max(
      high - low,
      Math.abs(high - prevClose),
      Math.abs(low - prevClose),
    );
    if (Number.isFinite(tr) && tr > 0) trs.push(tr);
  }
  if (trs.length === 0) return null;
  const window = trs.slice(-Math.max(2, Math.min(period, trs.length)));
  const sum = window.reduce((acc, value) => acc + value, 0);
  const atr = sum / window.length;
  return Number.isFinite(atr) && atr > 0 ? atr : null;
}

/** Soft cap so a single stop cannot span a huge % of price (account blow-up guard). */
function maxRiskFraction(entry: number): number {
  // Gold needs room beyond scalp noise (~0.9%); FX stays wider % but still capped.
  if (entry >= 1000) return 0.009; // gold / indices-ish → 0.9%
  if (entry >= 100) return 0.01;
  if (entry >= 10) return 0.012;
  return 0.015; // FX majors → ~1.5%
}

/**
 * Realistic SL from recent M15 structure + ATR, then TP1/TP2/TP3 at 1R / 1.5R / 2R.
 * Prefer structure/ATR breathing room — not scalp-tight, not daily extremes.
 */
export function computeTradeLevels(input: {
  symbol: string;
  direction: ScanDirection;
  entry: number;
  bars: Mt5DailyBar[];
  digits?: number;
}): TradeLevels | null {
  const entry = Number(input.entry);
  if (!Number.isFinite(entry) || entry <= 0) return null;
  if (!Array.isArray(input.bars) || input.bars.length < 3) return null;

  const digits =
    typeof input.digits === "number" && Number.isFinite(input.digits)
      ? Math.max(0, Math.min(8, Math.floor(input.digits)))
      : guessDigits(entry);

  const point = 10 ** -digits;
  const atr = averageTrueRange(input.bars, 14);
  if (atr === null) return null;

  // Recent structure window (last ~12 M15 bars ≈ 3h) — swing beyond scalp noise.
  const structure = input.bars.slice(-Math.min(12, input.bars.length));
  const highs: number[] = [];
  const lows: number[] = [];
  for (const bar of structure) {
    const high = barHigh(bar);
    const low = barLow(bar);
    if (high !== null) highs.push(high);
    if (low !== null) lows.push(low);
  }
  if (highs.length === 0 || lows.length === 0) return null;

  const swingHigh = Math.max(...highs);
  const swingLow = Math.min(...lows);
  const buffer = Math.max(atr * 0.2, point * 5);

  // ATR band ~1.75 ATR beyond entry — room for M15 noise on gold.
  const atrStop =
    input.direction === "buy" ? entry - atr * 1.75 : entry + atr * 1.75;

  let stopLoss: number;
  if (input.direction === "buy") {
    const structureStop = swingLow - buffer;
    // Prefer the wider of structure vs ATR (farther from entry = breathing room).
    stopLoss = Math.min(structureStop, atrStop);
    if (stopLoss >= entry) stopLoss = entry - Math.max(atr * 1.25, point * 10);
  } else {
    const structureStop = swingHigh + buffer;
    stopLoss = Math.max(structureStop, atrStop);
    if (stopLoss <= entry) stopLoss = entry + Math.max(atr * 1.25, point * 10);
  }

  let risk = Math.abs(entry - stopLoss);
  if (!Number.isFinite(risk) || risk <= 0) return null;

  // Soft % cap first so the ATR floor cannot exceed the account-safe ceiling.
  const softCap = entry * maxRiskFraction(entry);
  // Floor: ≥1.25 ATR, gold absolute ≥15 pts — kills scalp-tight ~8pt stops.
  const goldFloor = entry >= 1000 ? 15 : 0;
  const minRisk = Math.min(
    Math.max(atr * 1.25, goldFloor, point * 10),
    softCap,
  );
  // Ceiling: soft % or ~2.5 ATR, never below the floor.
  const maxRisk = Math.max(minRisk, Math.min(atr * 2.5, softCap));
  if (risk < minRisk) {
    risk = minRisk;
    stopLoss =
      input.direction === "buy" ? entry - risk : entry + risk;
  } else if (risk > maxRisk) {
    risk = maxRisk;
    stopLoss =
      input.direction === "buy" ? entry - risk : entry + risk;
  }

  // Proportional targets — 1R / 1.5R / 2R scale with the widened risk.
  const tp1 =
    input.direction === "buy" ? entry + risk * 1 : entry - risk * 1;
  const tp2 =
    input.direction === "buy" ? entry + risk * 1.5 : entry - risk * 1.5;
  const tp3 =
    input.direction === "buy" ? entry + risk * 2 : entry - risk * 2;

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
    rewardRatio: "1 / 1.5 / 2",
    atr: roundPrice(atr, digits),
    digits,
    barTime: typeof last?.time === "string" ? last.time : null,
    source: "PriceHistoryEx",
    method: "atr-structure",
  };
}

/** @deprecated Use computeTradeLevels — kept so older imports keep typechecking. */
export function computeDailyTradeLevels(input: {
  symbol: string;
  direction: ScanDirection;
  entry: number;
  bars: Mt5DailyBar[];
  digits?: number;
}): TradeLevels | null {
  return computeTradeLevels(input);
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
