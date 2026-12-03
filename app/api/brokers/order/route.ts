import { NextResponse } from "next/server";
import { getMt5ApiBases } from "@/lib/mt5-brokers";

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
  },
): Promise<{ ok: true; raw: unknown; source: string } | { ok: false; error: string }> {
  const url =
    `${base}/OrderSendSafe?id=${encodeURIComponent(params.token)}` +
    `&symbol=${encodeURIComponent(params.symbol)}` +
    `&operation=${encodeURIComponent(String(params.operation))}` +
    `&volume=${encodeURIComponent(String(params.volume))}` +
    `&slippage=${encodeURIComponent(String(params.slippage))}` +
    `&comment=${encodeURIComponent(params.comment)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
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
      // ExceptionResult sometimes still returns under 200/201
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
  const symbol = String(body.symbol ?? "").trim().toUpperCase();
  const directionRaw = String(body.direction ?? "").trim().toLowerCase();
  const volume = Number(body.volume);
  const comment = String(body.comment ?? "lumoedge~lumoedge").trim().slice(0, 31);
  const slippage = Number(body.slippage ?? 30);

  if (!token) {
    return NextResponse.json(
      { ok: false, error: "Connect a broker before sending orders." },
      { status: 401 },
    );
  }
  if (!symbol) {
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

  const operation = OPERATION_BY_DIRECTION[directionRaw];
  const bases = getMt5ApiBases();
  const errors: string[] = [];

  for (const base of bases) {
    const result = await orderSend(base, {
      token,
      symbol,
      operation,
      volume,
      comment,
      slippage: Number.isFinite(slippage) ? slippage : 30,
    });
    if (result.ok) {
      return NextResponse.json({
        ok: true,
        source: result.source,
        order: result.raw,
        symbol,
        direction: directionRaw,
        volume,
        comment,
      });
    }
    errors.push(`${base}: ${result.error}`);
    // Auth / session problems — don't keep hammering
    if (/token|not connected|unauthorized|invalid id|session/i.test(result.error)) {
      return NextResponse.json(
        { ok: false, error: result.error, code: "SESSION" },
        { status: 401 },
      );
    }
  }

  return NextResponse.json(
    {
      ok: false,
      error: "OrderSend failed on MT5 bridge.",
      detail: errors.slice(0, 4),
    },
    { status: 502 },
  );
}
