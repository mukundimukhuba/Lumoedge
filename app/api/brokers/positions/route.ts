import { NextResponse } from "next/server";
import {
  buildTradesSnapshot,
  johannesburgDayBounds,
} from "@/lib/mt5-trades";
import { mt5Get } from "@/lib/mt5-rest";

/**
 * Live MT5 positions + today’s history.
 * Bridge: OpenedOrders (required) + ClosedOrders / OrderHistory.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const token = (searchParams.get("id") || searchParams.get("token") || "").trim();
  const apiBase = (
    searchParams.get("apiBase") ||
    searchParams.get("source") ||
    ""
  ).trim();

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

  // OpenedOrders is the source of truth for Trades running.
  // AccountSummary is fetched in parallel for equity context (non-fatal).
  const [opened, account] = await Promise.all([
    mt5Get(
      `/OpenedOrders?id=${encodeURIComponent(token)}&sort=0&ascending=false`,
      apiBase || null,
      12_000,
    ),
    mt5Get(
      `/AccountSummary?id=${encodeURIComponent(token)}`,
      apiBase || null,
      10_000,
    ),
  ]);

  if (!opened.ok) {
    return NextResponse.json(
      {
        ok: false,
        error:
          opened.code === "RECONNECT"
            ? "MT5 session expired or invalid. Reconnect the broker under metatrader."
            : opened.error || "Could not load open trades.",
        code: opened.code,
        detail: opened.error,
      },
      { status: opened.code === "RECONNECT" ? 401 : 502 },
    );
  }

  const pinned = opened.source || (account.ok ? account.source : null) || apiBase || null;

  // Prefer fast ClosedOrders (session) — OrderHistory can stall on some hosts.
  let historyRaw: unknown = [];
  let historySource = "none";

  const closed = await mt5Get(
    `/ClosedOrders?id=${encodeURIComponent(token)}`,
    pinned,
    10_000,
  );

  if (closed.ok) {
    historyRaw = closed.raw;
    historySource = "ClosedOrders";
  } else {
    const { from, to } = johannesburgDayBounds();
    const history = await mt5Get(
      `/OrderHistory?id=${encodeURIComponent(token)}` +
        `&from=${encodeURIComponent(from)}` +
        `&to=${encodeURIComponent(to)}` +
        `&sort=1&ascending=false`,
      pinned,
      12_000,
    );
    if (history.ok) {
      historyRaw = history.raw;
      historySource = "OrderHistory";
    }
  }

  const snapshot = buildTradesSnapshot(opened.raw, historyRaw);
  const { from, to } = johannesburgDayBounds();

  return NextResponse.json({
    ok: true,
    source: opened.source,
    historySource,
    historyRange: { from, to },
    account: account.ok ? account.raw : null,
    openCount: snapshot.openCount,
    openProfit: snapshot.openProfit,
    positions: snapshot.positions,
    history: snapshot.history.slice(0, 40),
  });
}
