import { NextResponse } from "next/server";
import { mt5Get } from "@/lib/mt5-rest";

/** AccountSummary — validates ConnectEx token on the pinned MT5 host. */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const token = (searchParams.get("id") || searchParams.get("token") || "").trim();
  const apiBase = (searchParams.get("apiBase") || searchParams.get("source") || "").trim();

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
    `/AccountSummary?id=${encodeURIComponent(token)}`,
    apiBase || null,
    12_000,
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

  return NextResponse.json({
    ok: true,
    source: result.source,
    account: result.raw,
  });
}
