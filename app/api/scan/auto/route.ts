import { NextResponse } from "next/server";
import type { ScanDirection } from "@/lib/chart-scan";
import {
  AUTO_SCAN_GATE,
  AUTO_SCAN_TIMEFRAME,
  evaluateCandleRules,
  normalizeCandleBars,
  passesAutoGate,
} from "@/lib/auto-scan";
import {
  computeTradeLevels,
  type Mt5DailyBar,
} from "@/lib/mt5-levels";
import { mt5Get, type Mt5FetchOk } from "@/lib/mt5-rest";
import {
  brokerSymbolCandidates,
  resolveBrokerSymbol,
} from "@/lib/mt5-symbols";
import {
  consumeScanQuotaDb,
  getScanQuotaDb,
} from "@/lib/scan-quota-db";
import { SCAN_LIMIT_MESSAGE } from "@/lib/scan-quota";

type AutoBody = {
  symbol?: string;
  /** ConnectEx session id (token). */
  id?: string;
  token?: string;
  apiBase?: string;
  email?: string;
  deviceId?: string;
  /** When true, consume one daily scan slot (OrderSend path). */
  consumeQuota?: boolean;
  /** When true, refuse if remaining is already 0 (probe walks). */
  requireQuota?: boolean;
};

function asSymbolList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is string => typeof item === "string" && item.trim().length > 0,
  );
}

async function loadBrokerSymbols(
  token: string,
  apiBase: string | null,
): Promise<
  | { ok: true; symbols: string[]; source: string }
  | { ok: false; error: string; code?: string }
> {
  const list = await mt5Get(
    `/SymbolList?id=${encodeURIComponent(token)}`,
    apiBase,
    20_000,
  );
  if (!list.ok) {
    return { ok: false, error: list.error, code: list.code };
  }
  return { ok: true, symbols: asSymbolList(list.raw), source: list.source };
}

async function fetchIntradayBarsForSymbol(
  token: string,
  symbol: string,
  apiBase: string | null,
): Promise<Mt5FetchOk | { ok: false; error: string; code?: string; source: string }> {
  const from = new Date().toISOString().replace(/\.\d{3}Z$/, "");
  const history = await mt5Get(
    `/PriceHistoryEx?id=${encodeURIComponent(token)}` +
      `&symbol=${encodeURIComponent(symbol)}` +
      `&from=${encodeURIComponent(from)}` +
      `&numBars=40` +
      `&timeFrame=${encodeURIComponent(String(AUTO_SCAN_TIMEFRAME))}`,
    apiBase,
    30_000,
  );
  const minBars = 8;
  if (history.ok && normalizeCandleBars(history.raw).length >= minBars) {
    return history;
  }

  // Fallback: today's bars on the same timeframe.
  const today = await mt5Get(
    `/PriceHistoryToday?id=${encodeURIComponent(token)}` +
      `&symbol=${encodeURIComponent(symbol)}` +
      `&timeFrame=${encodeURIComponent(String(AUTO_SCAN_TIMEFRAME))}`,
    apiBase,
    20_000,
  );
  if (today.ok && normalizeCandleBars(today.raw).length >= minBars) {
    return today;
  }
  if (history.ok && normalizeCandleBars(history.raw).length > 0) {
    return history;
  }
  if (today.ok) return today;
  return history.ok
    ? history
    : {
        ok: false,
        error: history.error || today.error || "PriceHistoryEx failed.",
        code: history.code || today.code,
        source: history.source || today.source || apiBase || "",
      };
}

async function fetchIntradayBars(
  token: string,
  candidates: string[],
  apiBase: string | null,
): Promise<
  | { ok: true; symbol: string; bars: Mt5FetchOk }
  | { ok: false; symbol: string; error: string; code?: string }
> {
  const minBars = 8;
  let lastError = "PriceHistoryEx failed.";
  let lastCode: string | undefined;
  let lastSymbol = candidates[0] || "";
  let thin: { symbol: string; bars: Mt5FetchOk } | null = null;

  for (const symbol of candidates) {
    lastSymbol = symbol;
    const bars = await fetchIntradayBarsForSymbol(token, symbol, apiBase);
    if (bars.ok && normalizeCandleBars(bars.raw).length >= minBars) {
      return { ok: true, symbol, bars };
    }
    if (!bars.ok) {
      lastError = bars.error;
      lastCode = bars.code;
      continue;
    }
    if (!thin && normalizeCandleBars(bars.raw).length > 0) {
      thin = { symbol, bars };
    }
    lastError = "Not enough live candles.";
  }

  if (thin) return { ok: true, symbol: thin.symbol, bars: thin.bars };
  return { ok: false, symbol: lastSymbol, error: lastError, code: lastCode };
}

export async function POST(request: Request) {
  let body: AutoBody;
  try {
    body = (await request.json()) as AutoBody;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid auto-scan payload.", action: "skip" },
      { status: 400 },
    );
  }

  const token = String(body.id ?? body.token ?? "").trim();
  const symbolRaw = String(body.symbol ?? "").trim();
  const apiBase = String(body.apiBase ?? "").trim() || null;
  const email = String(body.email ?? "").trim();
  const deviceId = String(body.deviceId ?? "").trim();
  const consumeQuota = body.consumeQuota === true;
  const requireQuota = body.requireQuota === true || consumeQuota;

  if (!token) {
    return NextResponse.json(
      {
        ok: false,
        action: "skip",
        error: "No ConnectEx token. Connect broker under metatrader.",
        code: "RECONNECT",
        accuracy: 0,
      },
      { status: 401 },
    );
  }
  if (!symbolRaw) {
    return NextResponse.json(
      { ok: false, action: "skip", error: "Symbol is required.", accuracy: 0 },
      { status: 400 },
    );
  }

  let quota:
    | {
        used: number;
        remaining: number;
        limit: number;
        dayKey: string;
        timezone: string;
      }
    | undefined;

  if (requireQuota) {
    if (consumeQuota) {
      const consumed = await consumeScanQuotaDb({ email, deviceId });
      if (!consumed.ok) {
        const status =
          consumed.code === "SCAN_LIMIT"
            ? 429
            : consumed.code === "DEVICE_MISMATCH" ||
                consumed.code === "INVALID_DEVICE" ||
                consumed.code === "UNLICENSED"
              ? 403
              : consumed.code === "MISSING_IDENTITY"
                ? 400
                : 503;
        return NextResponse.json(
          {
            ok: false,
            action: "skip",
            error:
              consumed.code === "SCAN_LIMIT"
                ? SCAN_LIMIT_MESSAGE
                : consumed.error,
            code: consumed.code,
            message:
              consumed.code === "SCAN_LIMIT" ? SCAN_LIMIT_MESSAGE : null,
            accuracy: 0,
            ...(consumed.quota ?? {}),
          },
          { status },
        );
      }
      quota = consumed.quota;
    } else {
      const current = await getScanQuotaDb({ email, deviceId });
      if (!current.ok) {
        const status =
          current.code === "DEVICE_MISMATCH" ||
          current.code === "INVALID_DEVICE" ||
          current.code === "UNLICENSED"
            ? 403
            : current.code === "MISSING_IDENTITY"
              ? 400
              : 503;
        return NextResponse.json(
          {
            ok: false,
            action: "skip",
            error: current.error,
            code: current.code,
            accuracy: 0,
            ...(current.quota ?? {}),
          },
          { status },
        );
      }
      quota = current.quota;
      if (current.quota.remaining <= 0) {
        return NextResponse.json(
          {
            ok: false,
            action: "skip",
            error: SCAN_LIMIT_MESSAGE,
            code: "SCAN_LIMIT",
            message: SCAN_LIMIT_MESSAGE,
            accuracy: 0,
            ...current.quota,
          },
          { status: 429 },
        );
      }
    }
  }

  const account = await mt5Get(
    `/AccountSummary?id=${encodeURIComponent(token)}`,
    apiBase,
    12_000,
  );
  if (!account.ok) {
    return NextResponse.json(
      {
        ok: false,
        action: "skip",
        error:
          account.code === "RECONNECT"
            ? "MT5 session expired or invalid. Reconnect under metatrader."
            : account.error,
        code: account.code || "MT5_FAILED",
        accuracy: 0,
      },
      { status: account.code === "RECONNECT" ? 401 : 502 },
    );
  }

  const pinned = apiBase || account.source;
  const listed = await loadBrokerSymbols(token, pinned);
  if (!listed.ok) {
    return NextResponse.json(
      {
        ok: false,
        action: "skip",
        error: listed.error,
        code: listed.code,
        accuracy: 0,
        requestedSymbol: symbolRaw,
      },
      { status: listed.code === "RECONNECT" ? 401 : 502 },
    );
  }

  const candidates = brokerSymbolCandidates(symbolRaw, listed.symbols);
  const primary =
    resolveBrokerSymbol(symbolRaw, listed.symbols) || candidates[0] || symbolRaw;
  if (candidates.length === 0) {
    return NextResponse.json(
      {
        ok: true,
        action: "skip",
        symbol: primary,
        requestedSymbol: symbolRaw,
        accuracy: 0,
        reason: `No broker symbol match for ${symbolRaw}.`,
        code: "INVALID_SYMBOL",
        source: pinned,
        gate: AUTO_SCAN_GATE,
      },
      { status: 200 },
    );
  }

  const history = await fetchIntradayBars(token, candidates, pinned);
  if (!history.ok) {
    return NextResponse.json(
      {
        ok: true,
        action: "skip",
        symbol: history.symbol || primary,
        requestedSymbol: symbolRaw,
        accuracy: 0,
        reason: history.error || "PriceHistoryEx failed.",
        code: history.code,
        source: pinned,
        gate: AUTO_SCAN_GATE,
      },
      { status: 200 },
    );
  }

  const symbol = history.symbol;
  const bars = history.bars;
  const candle = evaluateCandleRules(bars.raw);
  if (!passesAutoGate(candle) || candle.action === "skip") {
    const reason =
      candle.action === "skip"
        ? candle.reason
        : `Accuracy ${candle.accuracy}% below ${AUTO_SCAN_GATE}% gate.`;
    return NextResponse.json(
      {
        ok: true,
        action: "skip",
        symbol,
        requestedSymbol: symbolRaw,
        accuracy: candle.accuracy,
        reason,
        source: pinned,
        timeframe: AUTO_SCAN_TIMEFRAME,
        gate: AUTO_SCAN_GATE,
      },
      { status: 200 },
    );
  }

  const direction = candle.direction;

  const quote = await mt5Get(
    `/GetQuote?id=${encodeURIComponent(token)}&symbol=${encodeURIComponent(symbol)}`,
    pinned,
    12_000,
  );
  let entry = candle.entry;
  if (quote.ok && quote.raw && typeof quote.raw === "object") {
    const quoteRow = quote.raw as { bid?: unknown; ask?: unknown };
    const bid = Number(quoteRow.bid);
    const ask = Number(quoteRow.ask);
    const live =
      direction === "buy"
        ? Number.isFinite(ask) && ask > 0
          ? ask
          : bid
        : Number.isFinite(bid) && bid > 0
          ? bid
          : ask;
    if (Number.isFinite(live) && live > 0) entry = live;
  }

  // Reuse the same M15 bars that produced the ≥70% candle signal for ATR/structure SL/TP.
  if (!Array.isArray(bars.raw) || bars.raw.length < 3) {
    return NextResponse.json(
      {
        ok: true,
        action: "skip",
        symbol,
        requestedSymbol: symbolRaw,
        accuracy: candle.accuracy,
        reason: "Not enough M15 bars for ATR/structure entry+SL.",
        source: pinned,
        gate: AUTO_SCAN_GATE,
      },
      { status: 200 },
    );
  }

  let digits = 5;
  const params = await mt5Get(
    `/SymbolParams?id=${encodeURIComponent(token)}&symbol=${encodeURIComponent(symbol)}`,
    pinned,
    12_000,
  );
  if (params.ok && params.raw && typeof params.raw === "object") {
    const info = (params.raw as { symbolInfo?: { digits?: unknown } })
      .symbolInfo;
    const parsed = Number(info?.digits);
    if (Number.isFinite(parsed)) digits = parsed;
  }

  const levels = computeTradeLevels({
    symbol,
    direction,
    entry,
    bars: bars.raw as Mt5DailyBar[],
    digits,
  });
  if (!levels) {
    return NextResponse.json(
      {
        ok: true,
        action: "skip",
        symbol,
        requestedSymbol: symbolRaw,
        accuracy: candle.accuracy,
        reason: "Could not compute ATR/structure entry+SL.",
        source: pinned,
        gate: AUTO_SCAN_GATE,
      },
      { status: 200 },
    );
  }

  return NextResponse.json({
    ok: true,
    action: direction,
    direction,
    accuracy: candle.accuracy,
    symbol,
    requestedSymbol: symbolRaw,
    summary: candle.summary,
    entry: levels.entry,
    stopLoss: levels.stopLoss,
    levels,
    source: pinned,
    timeframe: AUTO_SCAN_TIMEFRAME,
    gate: AUTO_SCAN_GATE,
    method: "atr-structure",
    ...(quota ?? {}),
  });
}
