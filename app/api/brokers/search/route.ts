import { NextResponse } from "next/server";
import { getMt5ApiBases, normalizeSearchPayload } from "@/lib/mt5-brokers";

async function searchCompany(base: string, company: string) {
  const url = `${base}/Search?company=${encodeURIComponent(company)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
      cache: "no-store",
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`Upstream ${response.status}: ${text.slice(0, 180)}`);
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error("Upstream returned non-JSON Search payload");
    }
    return normalizeSearchPayload(json);
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const company = (searchParams.get("company") || searchParams.get("q") || "").trim();

  if (company.length < 2) {
    return NextResponse.json(
      { ok: false, error: "Type at least 2 characters to search MetaQuotes companies." },
      { status: 400 },
    );
  }

  const bases = getMt5ApiBases();
  const errors: string[] = [];

  for (const base of bases) {
    try {
      const companies = await searchCompany(base, company);
      return NextResponse.json({
        ok: true,
        source: base,
        company,
        companies,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Search failed";
      // Never echo bridge hosts/IPs into client-facing detail.
      errors.push(message.replace(/https?:\/\/[^\s:]+/gi, "upstream"));
    }
  }

  return NextResponse.json(
    {
      ok: false,
      error: "Broker search unreachable",
      detail: errors.slice(0, 3),
      hint: "Broker search is temporarily unavailable. Try again shortly.",
    },
    { status: 502 },
  );
}
