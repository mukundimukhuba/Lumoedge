import { NextResponse } from "next/server";
import { orderSymbolCandidates, type ScanDirection } from "@/lib/chart-scan";
import {
  computeTradeLevels,
  mt5LevelsTimeframe,
  type Mt5DailyBar,
} from "@/lib/mt5-levels";
import { mt5Get } from "@/lib/mt5-rest";

type PlanBody = {
  token?: string;
  symbol?: string;
  direction?: string;
  apiBase?: string;
};

async function resolveSymbol(
  token: string,
  symbolRaw: string,
  apiBase: string | null,
): Promise<{ symbol: string; source: string } | { error: string; code?: string }> {
  const list = await mt5Get(
    `/SymbolList?id=${encodeURIComponent(token)}`,
    apiBase,
    20_000,
  );
  if (!list.ok) {
    return { error: list.error, code: list.code };
  }
  const symbols = Array.isArray(list.raw)
    ? list.raw.filter((item): item is string => typeof item === "string")
    : [];
  const upperMap = new Map(symbols.map((symbol) => [symbol.toUpperCase(), symbol]));
  for (const candidate of orderSymbolCandidates(symbolRaw)) {
    const hit = upperMap.get(candidate.toUpperCase());
    if (hit) return { symbol: hit, source: list.source };
  }
  // Fall through — broker may still accept the raw symbol on OrderSend.
  return { symbol: orderSymbolCandidates(symbolRaw)[0] || symbolRaw, source: list.source };
}

export async function POST(request: Request) {
  let body: PlanBody;
  try {
    body = (await request.json()) as PlanBody;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid plan payload." },
      { status: 400 },
    );
  }

  const token = String(body.token ?? "").trim();
  const symbolRaw = String(body.symbol ?? "").trim();
  const directionRaw = String(body.direction ?? "").trim().toLowerCase();
  const apiBase = String(body.apiBase ?? "").trim() || null;

  if (!token) {
    return NextResponse.json(
      {
        ok: false,
        error: "No MT5 session token. Reconnect broker under metatrader.",
        code: "RECONNECT",
      },
      { status: 401 },
    );
  }
  if (!symbolRaw) {
    return NextResponse.json(
      { ok: false, error: "Symbol is required." },
      { status: 400 },
    );
  }
  if (directionRaw !== "buy" && directionRaw !== "sell") {
    return NextResponse.json(
      { ok: false, error: "Direction must be buy or sell." },
      { status: 400 },
    );
  }
  const direction = directionRaw as ScanDirection;

  const account = await mt5Get(
    `/AccountSummary?id=${encodeURIComponent(token)}`,
    apiBase,
    12_000,
  );
  if (!account.ok) {
    return NextResponse.json(
      {
        ok: false,
        error:
          account.code === "RECONNECT"
            ? "MT5 session expired or invalid. Reconnect the broker under metatrader, then Execute again."
            : account.error,
        code: account.code === "RECONNECT" ? "RECONNECT" : "ACCOUNT_FAILED",
        detail: account.error,
      },
      { status: account.code === "RECONNECT" ? 401 : 502 },
    );
  }

  const resolved = await resolveSymbol(token, symbolRaw, apiBase || account.source);
  if ("error" in resolved) {
    return NextResponse.json(
      {
        ok: false,
        error:
          resolved.code === "RECONNECT"
            ? "MT5 session expired or invalid. Reconnect the broker under metatrader, then Execute again."
            : resolved.error,
        code: resolved.code === "RECONNECT" ? "RECONNECT" : "SYMBOLLIST_FAILED",
      },
      { status: resolved.code === "RECONNECT" ? 401 : 502 },
    );
  }

  const symbol = resolved.symbol;
  const pinned = apiBase || account.source;

  const quote = await mt5Get(
    `/GetQuote?id=${encodeURIComponent(token)}&symbol=${encodeURIComponent(symbol)}`,
    pinned,
    12_000,
  );
  if (!quote.ok || !quote.raw || typeof quote.raw !== "object") {
    return NextResponse.json(
      {
        ok: false,
        error: quote.ok ? "Quote missing bid/ask." : quote.error,
        code: quote.ok ? "QUOTE_FAILED" : quote.code,
      },
      { status: 502 },
    );
  }

  const quoteRow = quote.raw as { bid?: unknown; ask?: unknown };
  const bid = Number(quoteRow.bid);
  const ask = Number(quoteRow.ask);
  const entry =
    direction === "buy"
      ? Number.isFinite(ask) && ask > 0
        ? ask
        : bid
      : Number.isFinite(bid) && bid > 0
        ? bid
        : ask;
  if (!Number.isFinite(entry) || entry <= 0) {
    return NextResponse.json(
      { ok: false, error: "Could not read entry price from GetQuote.", code: "QUOTE_FAILED" },
      { status: 502 },
    );
  }

  const from = new Date().toISOString().replace(/\.\d{3}Z$/, "");
  const timeframe = mt5LevelsTimeframe();
  let history = await mt5Get(
    `/PriceHistoryEx?id=${encodeURIComponent(token)}` +
      `&symbol=${encodeURIComponent(symbol)}` +
      `&from=${encodeURIComponent(from)}` +
      `&numBars=40` +
      `&timeFrame=${encodeURIComponent(String(timeframe))}`,
    pinned,
    30_000,
  );
  if (!history.ok || !Array.isArray(history.raw) || history.raw.length < 8) {
    const today = await mt5Get(
      `/PriceHistoryToday?id=${encodeURIComponent(token)}` +
        `&symbol=${encodeURIComponent(symbol)}` +
        `&timeFrame=${encodeURIComponent(String(timeframe))}`,
      pinned,
      20_000,
    );
    if (today.ok && Array.isArray(today.raw) && today.raw.length >= 8) {
      history = today;
    }
  }
  if (!history.ok || !Array.isArray(history.raw) || history.raw.length < 3) {
    return NextResponse.json(
      {
        ok: false,
        error: history.ok
          ? "PriceHistoryEx returned too few M15 bars for ATR/structure levels."
          : history.error,
        code: history.ok ? "HISTORY_EMPTY" : history.code,
      },
      { status: 502 },
    );
  }

  let digits = 5;
  const params = await mt5Get(
    `/SymbolParams?id=${encodeURIComponent(token)}&symbol=${encodeURIComponent(symbol)}`,
    pinned,
    12_000,
  );
  if (params.ok && params.raw && typeof params.raw === "object") {
    const info = (params.raw as { symbolInfo?: { digits?: unknown } }).symbolInfo;
    const parsed = Number(info?.digits);
    if (Number.isFinite(parsed)) digits = parsed;
  }

  const levels = computeTradeLevels({
    symbol,
    direction,
    entry,
    bars: history.raw as Mt5DailyBar[],
    digits,
  });
  if (!levels) {
    return NextResponse.json(
      {
        ok: false,
        error: "Could not compute ATR/structure SL/TP levels from M15 bars.",
      },
      { status: 502 },
    );
  }

  return NextResponse.json({
    ok: true,
    source: pinned,
    method: "atr-structure",
    timeframe,
    account: account.raw,
    quote: quote.raw,
    requestedSymbol: symbolRaw,
    symbol,
    levels,
  });
}
