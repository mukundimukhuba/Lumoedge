import { NextResponse } from "next/server";
import { getMt5ApiBases } from "@/lib/mt5-brokers";

function parseAccess(access: string): { host: string; port: string } | null {
  const trimmed = access.trim();
  if (!trimmed) return null;
  const [hostPart, portPart] = trimmed.split(":");
  if (!hostPart) return null;
  return { host: hostPart, port: portPart || "443" };
}

type PingOutcome = "live" | "dead" | "unavailable";

async function pingAccess(
  base: string,
  host: string,
  port: string,
): Promise<PingOutcome> {
  const url = `${base}/PingHost?host=${encodeURIComponent(host)}&port=${encodeURIComponent(port)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json, text/plain, */*" },
      signal: controller.signal,
      cache: "no-store",
    });
    const text = (await response.text()).trim().toLowerCase();
    if (response.status === 401 || response.status === 403) {
      return "unavailable";
    }
    if (!response.ok) {
      if (text.includes("admin") || text.includes("unauthorized")) {
        return "unavailable";
      }
      return "dead";
    }
    if (
      text.includes("error") ||
      text.includes("fail") ||
      text.includes("timeout")
    ) {
      return "dead";
    }
    return "live";
  } catch {
    return "unavailable";
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const access = (searchParams.get("access") || "").trim();
  const parsed = parseAccess(access);
  if (!parsed) {
    return NextResponse.json(
      { ok: false, live: false, error: "Missing access target" },
      { status: 400 },
    );
  }

  const bases = getMt5ApiBases();
  let sawUnavailable = false;
  for (const base of bases) {
    const outcome = await pingAccess(base, parsed.host, parsed.port);
    if (outcome === "live") {
      return NextResponse.json({ ok: true, live: true, source: base });
    }
    if (outcome === "unavailable") sawUnavailable = true;
  }

  // When PingHost needs an admin key, infer Live from MetaQuotes catalog access.
  if (sawUnavailable) {
    return NextResponse.json({ ok: true, live: true, inferred: true });
  }

  return NextResponse.json({ ok: true, live: false });
}
