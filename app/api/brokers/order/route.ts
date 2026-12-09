import { NextResponse } from "next/server";
import { orderSymbolCandidates } from "@/lib/chart-scan";
import { orderMt5Bases } from "@/lib/mt5-brokers";
import { isMt5TokenError, mt5Get } from "@/lib/mt5-rest";
import { brokerSymbolCandidates } from "@/lib/mt5-symbols";

/** MT5 OrderSend operations: 0 Buy, 1 Sell */
const OPERATION_BY_DIRECTION = {
  buy: 0,
  sell: 1,
} as const;

type OrderBody = {
  token?: string;
  symbol?: string;
  direction?: string;
  volume?: number | string;
  comment?: string;
  slippage?: number | string;
  apiBase?: string;
  stoploss?: number | string;
  takeprofit?: number | string;
  /** Which TP leg this fill targets (1–3). Informational in response. */
  tpIndex?: number | string;
};

async function orderSend(
  base: string,
  params: {
    token: string;
    symbol: string;
    operation: number;
    volume: number;
    comment: string;
    slippage: number;
    stoploss?: number;
    takeprofit?: number;
  },
): Promise<{ ok: true; raw: unknown; source: string } | { ok: false; error: string }> {
  let url =
    `${base}/OrderSendSafe?id=${encodeURIComponent(params.token)}` +
    `&symbol=${encodeURIComponent(params.symbol)}` +
    `&operation=${encodeURIComponent(String(params.operation))}` +
    `&volume=${encodeURIComponent(String(params.volume))}` +
    `&slippage=${encodeURIComponent(String(params.slippage))}` +
    `&comment=${encodeURIComponent(params.comment)}`;

  if (typeof params.stoploss === "number" && Number.isFinite(params.stoploss) && params.stoploss > 0) {
    url += `&stoploss=${encodeURIComponent(String(params.stoploss))}`;
  }
  if (
    typeof params.takeprofit === "number" &&
    Number.isFinite(params.takeprofit) &&
    params.takeprofit > 0
  ) {
    url += `&takeprofit=${encodeURIComponent(String(params.takeprofit))}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json, text/plain, */*" },
      signal: controller.signal,
      cache: "no-store",
    });
    const text = (await response.text()).trim();
    let json: unknown = text;
    if (text.startsWith("{") || text.startsWith("[")) {
      try {
        json = JSON.parse(text);
      } catch {
        json = text;
      }
    }

    if (response.status === 200) {
      if (json && typeof json === "object") {
        const row = json as { code?: unknown; message?: unknown };
        if (typeof row.code === "string" && row.message) {
          return {
            ok: false,
            error: String(row.message),
          };
        }
      }
      return { ok: true, raw: json, source: base };
    }

    if (response.status === 201 && json && typeof json === "object") {
      const message =
        "message" in json && typeof (json as { message?: unknown }).message === "string"
          ? (json as { message: string }).message
          : `OrderSend failed (HTTP ${response.status})`;
      return { ok: false, error: message };
    }

    return {
      ok: false,
      error: text.slice(0, 240) || `OrderSend failed (HTTP ${response.status})`,
    };
  } catch (error) {
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "OrderSend timed out"
        : error instanceof Error
          ? error.message
          : "OrderSend failed";
    return { ok: false, error: message };
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(request: Request) {
  let body: OrderBody;
  try {
    body = (await request.json()) as OrderBody;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid order payload." },
      { status: 400 },
    );
  }

  const token = String(body.token ?? "").trim();
  const symbolRaw = String(body.symbol ?? "").trim();
  const directionRaw = String(body.direction ?? "").trim().toLowerCase();
  const volume = Number(body.volume);
  const comment = String(body.comment ?? "lumoedge~lumoedge").trim().slice(0, 31);
  const slippage = Number(body.slippage ?? 30);
  const apiBase = String(body.apiBase ?? "").trim() || null;
  const stoplossRaw = Number(body.stoploss);
  const takeprofitRaw = Number(body.takeprofit);
  const stoploss =
    Number.isFinite(stoplossRaw) && stoplossRaw > 0 ? stoplossRaw : undefined;
  const takeprofit =
    Number.isFinite(takeprofitRaw) && takeprofitRaw > 0 ? takeprofitRaw : undefined;
  const tpIndex = Math.max(1, Math.min(3, Math.floor(Number(body.tpIndex) || 3)));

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
  if (!symbolRaw.trim()) {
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
  if (!Number.isFinite(volume) || volume <= 0) {
    return NextResponse.json(
      { ok: false, error: "Lot size must be a positive number." },
      { status: 400 },
    );
  }

  // Soft session check on the pinned host first (ConnectEx token id).
  const summary = await mt5Get(
    `/AccountSummary?id=${encodeURIComponent(token)}`,
    apiBase,
    12_000,
  );
  if (!summary.ok && summary.code === "RECONNECT") {
    return NextResponse.json(
      {
        ok: false,
        error:
          "MT5 session expired or invalid. Reconnect the broker under metatrader, then Execute again.",
        code: "RECONNECT",
        detail: summary.error,
      },
      { status: 401 },
    );
  }

  const pinned = apiBase || (summary.ok ? summary.source : null);
  let symbols = orderSymbolCandidates(symbolRaw);
  const listed = await mt5Get(
    `/SymbolList?id=${encodeURIComponent(token)}`,
    pinned,
    20_000,
  );
  if (listed.ok && Array.isArray(listed.raw)) {
    const brokerSymbols = listed.raw.filter(
      (item): item is string => typeof item === "string",
    );
    const resolved = brokerSymbolCandidates(symbolRaw, brokerSymbols);
    if (resolved.length > 0) symbols = resolved;
  }
  if (symbols.length === 0) {
    return NextResponse.json(
      { ok: false, error: "Symbol is required." },
      { status: 400 },
    );
  }

  const operation = OPERATION_BY_DIRECTION[directionRaw];
  const bases = orderMt5Bases(pinned);
  const errors: string[] = [];
  let sawTokenError = false;
  let sawOtherError = false;

  for (const symbol of symbols) {
    for (const base of bases) {
      const result = await orderSend(base, {
        token,
        symbol,
        operation,
        volume,
        comment,
        slippage: Number.isFinite(slippage) ? slippage : 30,
        stoploss,
        takeprofit,
      });
      if (result.ok) {
        return NextResponse.json({
          ok: true,
          source: result.source,
          order: result.raw,
          symbol,
          requestedSymbol: symbolRaw,
          direction: directionRaw,
          volume,
          comment,
          stoploss: stoploss ?? null,
          takeprofit: takeprofit ?? null,
          tpIndex,
          operation,
        });
      }
      errors.push(`${symbol}: ${result.error}`);
      if (isMt5TokenError(result.error)) {
        sawTokenError = true;
      } else {
        sawOtherError = true;
      }
    }
  }

  if (sawTokenError && !sawOtherError) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "MT5 session expired or invalid. Reconnect the broker under metatrader, then Execute again.",
        code: "RECONNECT",
        detail: errors.slice(0, 6),
      },
      { status: 401 },
    );
  }

  return NextResponse.json(
    {
      ok: false,
      error: "OrderSend failed on the trading connection.",
      detail: errors.slice(0, 6),
      code: "ORDERSEND_FAILED",
    },
    { status: 502 },
  );
}
