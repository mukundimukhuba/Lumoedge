import { orderSymbolCandidates } from "@/lib/chart-scan";

/**
 * Common Quotes display names → broker SymbolList aliases.
 * Used only after exact / suffix match on the requested name fails.
 */
const SYMBOL_ALIASES: Record<string, string[]> = {
  NAS100: [
    "USTEC",
    "USTECH100",
    "US100",
    "ND100",
    "NASDAQ100",
    "NAS100m",
    "USTECH100M",
    "UT100",
  ],
  USTEC: ["NAS100", "USTECH100", "US100", "ND100", "USTECH100M"],
  US30: ["DJ30", "DJI", "WS30", "WallStreet30", "US30Cash", "US30M"],
  DJ30: ["US30", "DJI", "WS30"],
  XAUUSD: ["GOLD", "XAUUSDm"],
  GOLD: ["XAUUSD", "XAUUSDm"],
  GER40: ["DE40", "DAX", "DEU40"],
  DE40: ["GER40", "DAX"],
  UK100: ["FTSE", "UK100Cash"],
  US500: ["SPX500", "SP500", "SPX"],
};

function stripBrokerDecorations(symbol: string): string {
  return symbol.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function baseSymbol(symbolRaw: string): string {
  const candidates = orderSymbolCandidates(symbolRaw);
  return candidates[1] || candidates[0] || symbolRaw.trim();
}

function fuzzyMatch(needleRaw: string, brokerSymbols: string[]): string | null {
  const needle = stripBrokerDecorations(needleRaw);
  if (needle.length < 4) return null;
  const fuzzy = brokerSymbols
    .filter((symbol) => {
      const compact = stripBrokerDecorations(symbol);
      return compact === needle || compact.startsWith(needle);
    })
    .sort((a, b) => a.length - b.length || a.localeCompare(b));
  return fuzzy[0] || null;
}

/**
 * Resolve a Quotes / scanner display symbol to a name that exists on the
 * connected MT5 SymbolList (exact → suffix/fuzzy → aliases).
 */
export function resolveBrokerSymbol(
  symbolRaw: string,
  brokerSymbols: string[],
): string | null {
  const symbols = brokerSymbols.filter(
    (symbol) => typeof symbol === "string" && symbol.trim().length > 0,
  );
  if (symbols.length === 0) return null;

  const upperMap = new Map(
    symbols.map((symbol) => [symbol.toUpperCase(), symbol] as const),
  );
  const compactMap = new Map(
    symbols.map(
      (symbol) => [stripBrokerDecorations(symbol), symbol] as const,
    ),
  );

  const primaryCandidates = orderSymbolCandidates(symbolRaw);
  for (const candidate of primaryCandidates) {
    const hit = upperMap.get(candidate.toUpperCase());
    if (hit) return hit;
  }
  for (const candidate of primaryCandidates) {
    const compact = stripBrokerDecorations(candidate);
    const hit = compactMap.get(compact);
    if (hit) return hit;
  }
  for (const candidate of primaryCandidates) {
    const hit = fuzzyMatch(candidate, symbols);
    if (hit) return hit;
  }

  const aliases = SYMBOL_ALIASES[baseSymbol(symbolRaw).toUpperCase()] ?? [];
  for (const alias of aliases) {
    const hit = upperMap.get(alias.toUpperCase());
    if (hit) return hit;
  }
  for (const alias of aliases) {
    const compact = compactMap.get(stripBrokerDecorations(alias));
    if (compact) return compact;
  }
  for (const alias of aliases) {
    const hit = fuzzyMatch(alias, symbols);
    if (hit) return hit;
  }

  return null;
}

/** Ordered broker symbols to try for history / OrderSend for one Quotes name. */
export function brokerSymbolCandidates(
  symbolRaw: string,
  brokerSymbols: string[],
): string[] {
  const primary = resolveBrokerSymbol(symbolRaw, brokerSymbols);
  const aliasTries = (SYMBOL_ALIASES[baseSymbol(symbolRaw).toUpperCase()] ?? [])
    .map((alias) => resolveBrokerSymbol(alias, brokerSymbols))
    .filter((symbol): symbol is string => Boolean(symbol));
  const fallback = orderSymbolCandidates(symbolRaw);
  return [
    ...new Set([primary, ...aliasTries, ...fallback].filter(Boolean)),
  ] as string[];
}
