import { NextResponse } from "next/server";
import { consumeScanQuotaDb } from "@/lib/scan-quota-db";
import { SCAN_LIMIT_MESSAGE } from "@/lib/scan-quota";

type VisionResult = {
  symbol: string;
  direction: "buy" | "sell";
  timeframe: string | null;
  confidence: number;
  reason: string;
  source: "openai-vision";
};

function normalizeDirection(value: unknown): "buy" | "sell" | null {
  const raw = String(value ?? "")
    .trim()
    .toLowerCase();
  if (["buy", "long", "bull", "bullish"].includes(raw)) return "buy";
  if (["sell", "short", "bear", "bearish"].includes(raw)) return "sell";
  return null;
}

function normalizeSymbol(value: unknown): string | null {
  const raw = String(value ?? "")
    .trim()
    .replace(/\s+/g, "");
  if (!raw) return null;
  const match = raw.match(
    /^([A-Za-z0-9]{3,12})(?:\.(cent|pro|raw|ecn|m|i|c|mini))?$/i,
  );
  if (match?.[1]) {
    const base = match[1].toUpperCase();
    const suffix = match[2]?.toLowerCase();
    return suffix ? `${base}.${suffix}` : base;
  }
  // Title like XAUUSD.cent,H1
  const loose = raw.match(
    /([A-Za-z]{3,6}(?:USD|JPY|GBP|EUR|AUD|NZD|CHF|CAD)?)(?:\.(cent|pro|raw|ecn|m|i|c|mini))?/i,
  );
  if (!loose?.[1]) return null;
  const base = loose[1].toUpperCase();
  const suffix = loose[2]?.toLowerCase();
  return suffix ? `${base}.${suffix}` : base;
}

async function visionScan(
  imageDataUrl: string,
): Promise<VisionResult | { error: string; code?: string }> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    return {
      error:
        "OPENAI_API_KEY is not configured on this deployment. Add it to Vercel preview env to enable Vision chart reading.",
      code: "MISSING_OPENAI_API_KEY",
    };
  }

  const model =
    process.env.OPENAI_VISION_MODEL?.trim() ||
    process.env.OPENAI_MODEL?.trim() ||
    "gpt-4o-mini";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 400,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You read MetaTrader 5 mobile/desktop chart screenshots. Extract the trading instrument exactly as shown in the chart title/chrome (top-left), including broker suffixes like .cent or .pro. Infer direction from candle colours/trend (blue/green/up = buy, red/down = sell) or explicit BUY/SELL UI. Respond only with JSON.",
          },
          {
            role: "user",
            content: [
              {
                type: "text",
                text: 'Return JSON: {"symbol":"XAUUSD.cent","direction":"buy"|"sell","timeframe":"H1"|null,"confidence":0-1,"reason":"short"}. Prefer exact title text such as "XAUUSD.cent, H1".',
              },
              {
                type: "image_url",
                image_url: { url: imageDataUrl, detail: "high" },
              },
            ],
          },
        ],
      }),
    });

    const text = await response.text();
    if (!response.ok) {
      let detail = text.slice(0, 240);
      try {
        const parsed = JSON.parse(text) as {
          error?: { message?: string; code?: string };
        };
        detail = parsed.error?.message || detail;
        if (
          response.status === 429 ||
          /insufficient_quota|credit_balance|billing/i.test(detail)
        ) {
          return {
            error:
              detail ||
              "Cloud chart reading unavailable. On-device OCR fallback will be used.",
            code: "OPENAI_RATE_LIMIT",
          };
        }
      } catch {
        // keep detail
      }
      return {
        error: detail || `Vision failed (HTTP ${response.status})`,
        code: "OPENAI_ERROR",
      };
    }

    const payload = JSON.parse(text) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = payload.choices?.[0]?.message?.content || "{}";
    const parsed = JSON.parse(content) as Record<string, unknown>;
    const symbol = normalizeSymbol(parsed.symbol);
    const direction = normalizeDirection(parsed.direction);
    if (!symbol || !direction) {
      return {
        error: "Vision could not read a clear symbol/direction from the chart.",
        code: "VISION_UNCLEAR",
      };
    }
    return {
      symbol,
      direction,
      timeframe:
        typeof parsed.timeframe === "string" ? parsed.timeframe : null,
      confidence: Number(parsed.confidence) || 0.7,
      reason: String(parsed.reason || "openai-vision"),
      source: "openai-vision",
    };
  } catch (error) {
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "Vision scan timed out"
        : error instanceof Error
          ? error.message
          : "Vision scan failed";
    return { error: message, code: "VISION_FAILED" };
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(request: Request) {
  let body: {
    imageDataUrl?: string;
    email?: string;
    deviceId?: string;
    /** When true, quota was already reserved via /api/scan/quota. */
    quotaReserved?: boolean;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid scan payload." },
      { status: 400 },
    );
  }

  const imageDataUrl = String(body.imageDataUrl || "").trim();
  if (!imageDataUrl.startsWith("data:image/")) {
    return NextResponse.json(
      { ok: false, error: "imageDataUrl (data:image/…) is required." },
      { status: 400 },
    );
  }
  // Guard runaway payloads (~4MB data URL)
  if (imageDataUrl.length > 5_500_000) {
    return NextResponse.json(
      { ok: false, error: "Chart image is too large. Use a smaller screenshot." },
      { status: 413 },
    );
  }

  const email = String(body.email || "").trim();
  const deviceId = String(body.deviceId || "").trim();
  let quota = null as
    | {
        used: number;
        remaining: number;
        limit: number;
        dayKey: string;
        timezone: string;
      }
    | null;

  if (!body.quotaReserved) {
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
              : consumed.code === "SUPABASE_UNAVAILABLE"
                ? 503
                : 500;
      return NextResponse.json(
        {
          ok: false,
          error:
            consumed.code === "SCAN_LIMIT"
              ? SCAN_LIMIT_MESSAGE
              : consumed.error,
          code: consumed.code,
          message:
            consumed.code === "SCAN_LIMIT" ? SCAN_LIMIT_MESSAGE : null,
          ...(consumed.quota ?? {}),
        },
        { status },
      );
    }
    quota = consumed.quota;
  }

  const result = await visionScan(imageDataUrl);
  if ("error" in result) {
    const status =
      result.code === "MISSING_OPENAI_API_KEY"
        ? 503
        : result.code === "OPENAI_RATE_LIMIT"
          ? 429
          : 422;
    return NextResponse.json(
      {
        ok: false,
        error: result.error,
        code: result.code,
        openaiConfigured: Boolean(process.env.OPENAI_API_KEY?.trim()),
        ...(quota ?? {}),
      },
      { status },
    );
  }

  return NextResponse.json({
    ok: true,
    ...result,
    openaiConfigured: true,
    ...(quota ?? {}),
  });
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    openaiConfigured: Boolean(process.env.OPENAI_API_KEY?.trim()),
    model:
      process.env.OPENAI_VISION_MODEL ||
      process.env.OPENAI_MODEL ||
      "gpt-4o-mini",
  });
}
