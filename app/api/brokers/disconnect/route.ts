import { NextResponse } from "next/server";
import { orderMt5Bases } from "@/lib/mt5-brokers";

/** Best-effort bridge Disconnect — client already cleared local broker link. */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = (searchParams.get("id") || "").trim();
  const apiBase = (searchParams.get("apiBase") || searchParams.get("source") || "").trim();
  if (!id) {
    return NextResponse.json(
      { ok: false, error: "Missing connection token" },
      { status: 400 },
    );
  }

  const bases = orderMt5Bases(apiBase || null);
  for (const base of bases) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(
        `${base}/Disconnect?id=${encodeURIComponent(id)}`,
        {
          method: "GET",
          headers: { Accept: "application/json, text/plain, */*" },
          signal: controller.signal,
          cache: "no-store",
        },
      );
      if (response.ok || response.status === 201) {
        return NextResponse.json({ ok: true, source: base });
      }
    } catch {
      // try next base
    } finally {
      clearTimeout(timer);
    }
  }

  return NextResponse.json(
    { ok: false, error: "Bridge disconnect unreachable" },
    { status: 502 },
  );
}
