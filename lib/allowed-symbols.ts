/** Quotes → Allowed Symbols (lot + trade count) for Auto Trade Engine. */

export type AllowedSymbol = {
  symbol: string;
  name: string;
  lotsize: string;
  trades: string;
};

export const ALLOWED_SYMBOLS_KEY = "lumoedge.quotes.allowed.v1";

export const LOT_MIN = 0.01;
export const LOT_MAX = 1;
export const TRADES_MIN = 1;
export const TRADES_MAX = 15;

export function clampLotsize(raw: string | number): number | null {
  const value = Number(raw);
  if (!Number.isFinite(value)) return null;
  if (value < LOT_MIN || value > LOT_MAX) return null;
  // Keep two-decimal broker lots.
  return Math.round(value * 100) / 100;
}

export function clampTrades(raw: string | number): number | null {
  const value = Math.floor(Number(raw));
  if (!Number.isFinite(value)) return null;
  if (value < TRADES_MIN || value > TRADES_MAX) return null;
  return value;
}

export function loadAllowedSymbols(): AllowedSymbol[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(ALLOWED_SYMBOLS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((row) => {
        if (!row || typeof row !== "object") return null;
        const item = row as Partial<AllowedSymbol>;
        const symbol = String(item.symbol ?? "")
          .trim()
          .toUpperCase();
        if (!symbol) return null;
        const lot = clampLotsize(item.lotsize ?? "0.01");
        const trades = clampTrades(item.trades ?? "1");
        if (lot === null || trades === null) return null;
        return {
          symbol,
          name: String(item.name ?? symbol).trim() || symbol,
          lotsize: String(lot),
          trades: String(trades),
        };
      })
      .filter((item): item is AllowedSymbol => item !== null);
  } catch {
    return [];
  }
}

export function saveAllowedSymbols(rows: AllowedSymbol[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      ALLOWED_SYMBOLS_KEY,
      JSON.stringify(rows.slice(0, 40)),
    );
  } catch {
    // ignore quota
  }
}
