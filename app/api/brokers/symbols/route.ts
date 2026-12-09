import { NextResponse } from "next/server";
import { mt5Get } from "@/lib/mt5-rest";
import { resolveBrokerSymbol } from "@/lib/mt5-symbols";

function asSymbolList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

/** SymbolList — optional `q` resolves the best broker symbol for OrderSend. */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const token = (searchParams.get("id") || searchParams.get("token") || "").trim();
  const apiBase = (searchParams.get("apiBase") || searchParams.get("source") || "").trim();
  const query = (searchParams.get("q") || searchParams.get("symbol") || "").trim();

  if (!token) {
    return NextResponse.json(
      {
        ok: false,
        error: "No MT5 session token. Reconnect the broker under metatrader.",
        code: "RECONNECT",
      },
      { status: 401 },
    );
  }

  const result = await mt5Get(
    `/SymbolList?id=${encodeURIComponent(token)}`,
    apiBase || null,
    20_000,
  );

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        error:
          result.code === "RECONNECT"
            ? "MT5 session expired or invalid. Reconnect the broker under metatrader."
            : result.error,
        code: result.code,
        detail: result.error,
      },
      { status: result.code === "RECONNECT" ? 401 : 502 },
    );
  }

  const symbols = asSymbolList(result.raw);
  const resolved = query ? resolveBrokerSymbol(query, symbols) : null;

  return NextResponse.json({
    ok: true,
    source: result.source,
    count: symbols.length,
    symbols: query ? symbols.slice(0, 40) : symbols.slice(0, 200),
    resolved,
    query: query || null,
  });
}
