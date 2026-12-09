export type ScanDirection = "buy" | "sell";

export type ChartScanResult = {
  symbol: string;
  direction: ScanDirection;
  timeframe?: string | null;
  confidence: number;
  reason: string;
  source: "openai-vision" | "tesseract" | "manual" | "heuristic";
};

const SYMBOL_RE =
  /\b([A-Z]{3,6}(?:USD|JPY|GBP|EUR|AUD|NZD|CHF|CAD)?(?:\.(?:cent|pro|raw|ecn|m|i|c|mini))?)\b/i;

export function normalizeScanSymbol(raw: string): string | null {
  const text = raw.replace(/\s+/g, " ").trim();
  const match = text.match(SYMBOL_RE);
  if (!match?.[1]) return null;
  const [baseRaw, suffixRaw] = match[1].split(".");
  if (!baseRaw) return null;
  const base = baseRaw.toUpperCase();
  const suffix = suffixRaw?.toLowerCase();
  return suffix ? `${base}.${suffix}` : base;
}

export function normalizeScanDirection(raw: string): ScanDirection | null {
  const upper = raw.toUpperCase();
  if (/\b(BUY|LONG|BULL|BULLISH)\b/.test(upper)) return "buy";
  if (/\b(SELL|SHORT|BEAR|BEARISH)\b/.test(upper)) return "sell";
  return null;
}

/** Symbols to try on OrderSend — exact first, then base without broker suffix. */
export function orderSymbolCandidates(symbol: string): string[] {
  const exact = symbol.trim();
  if (!exact) return [];
  const base = exact.replace(/\.(cent|pro|raw|ecn|m|i|c|mini)$/i, "");
  return [...new Set([exact, base].filter(Boolean))];
}

export function tradeCommentForEa(eaName: string | null | undefined) {
  const name = (eaName || "lumoedge").trim() || "lumoedge";
  return `${name}~lumoedge`.slice(0, 31);
}

export async function fileToDataUrl(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  const base64 =
    typeof btoa === "function"
      ? btoa(binary)
      : Buffer.from(bytes).toString("base64");
  return `data:${file.type || "image/jpeg"};base64,${base64}`;
}

async function cropTopLeftDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const width = Math.max(1, Math.floor(bitmap.width * 0.72));
  const height = Math.max(1, Math.floor(bitmap.height * 0.16));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return fileToDataUrl(file);
  }
  ctx.drawImage(bitmap, 0, 0, width, height, 0, 0, width, height);
  bitmap.close();
  return canvas.toDataURL("image/png");
}

async function directionFromCandles(file: File): Promise<ScanDirection> {
  try {
    const bitmap = await createImageBitmap(file);
    const size = 64;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      bitmap.close();
      return "buy";
    }
    ctx.drawImage(bitmap, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);
    let greenBlue = 0;
    let red = 0;
    for (let y = 0; y < size; y += 2) {
      for (let x = Math.floor(size / 2); x < size; x += 2) {
        const i = (y * size + x) * 4;
        const r = data[i] ?? 0;
        const g = data[i + 1] ?? 0;
        const b = data[i + 2] ?? 0;
        // MT5 often uses blue or green for bullish candles
        if ((b > r + 15 && b > g) || (g > r + 15 && g > b)) greenBlue += 1;
        if (r > g + 15 && r > b) red += 1;
      }
    }
    bitmap.close();
    return greenBlue >= red ? "buy" : "sell";
  } catch {
    return "buy";
  }
}

/** Browser OCR fallback (tesseract.js) focused on MT5 title chrome. */
export async function scanChartWithTesseract(
  file: File,
): Promise<ChartScanResult | null> {
  try {
    const cropUrl = await cropTopLeftDataUrl(file);
    const tesseract = await import("tesseract.js");
    const result = await tesseract.recognize(cropUrl, "eng", {
      logger: () => undefined,
    });
    const text = result.data.text || "";
    const symbol = normalizeScanSymbol(text);
    const directionFromText = normalizeScanDirection(text);
    const direction = directionFromText ?? (await directionFromCandles(file));
    if (!symbol) return null;
    return {
      symbol,
      direction,
      confidence: directionFromText ? 0.75 : 0.62,
      reason: `tesseract title OCR · ${text.replace(/\s+/g, " ").trim().slice(0, 80)}`,
      source: "tesseract",
    };
  } catch {
    return null;
  }
}

export type ScanQuotaClient = {
  used: number;
  remaining: number;
  limit: number;
  dayKey: string;
  timezone: string;
};

export async function fetchScanQuota(identity: {
  email: string;
  deviceId: string;
}): Promise<
  | { ok: true; quota: ScanQuotaClient }
  | { ok: false; error: string; code?: string; quota?: ScanQuotaClient }
> {
  const params = new URLSearchParams({
    email: identity.email,
    deviceId: identity.deviceId,
  });
  const response = await fetch(`/api/scan/quota?${params}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  const payload = (await response.json()) as Partial<ScanQuotaClient> & {
    ok?: boolean;
    error?: string;
    code?: string;
  };
  const quota =
    typeof payload.limit === "number"
      ? {
          used: Number(payload.used) || 0,
          remaining: Number(payload.remaining) || 0,
          limit: payload.limit,
          dayKey: String(payload.dayKey || ""),
          timezone: String(payload.timezone || ""),
        }
      : undefined;
  if (!response.ok || !payload.ok || !quota) {
    return {
      ok: false,
      error: payload.error || "Could not load scan quota",
      code: payload.code,
      quota,
    };
  }
  return { ok: true, quota };
}

/** Reserve one daily scan slot (server-side). */
export async function consumeScanQuota(identity: {
  email: string;
  deviceId: string;
}): Promise<
  | { ok: true; quota: ScanQuotaClient }
  | { ok: false; error: string; code?: string; quota?: ScanQuotaClient }
> {
  const response = await fetch("/api/scan/quota", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    cache: "no-store",
    body: JSON.stringify({
      email: identity.email,
      deviceId: identity.deviceId,
      consume: true,
    }),
  });
  const payload = (await response.json()) as Partial<ScanQuotaClient> & {
    ok?: boolean;
    error?: string;
    code?: string;
    message?: string | null;
  };
  const quota =
    typeof payload.limit === "number"
      ? {
          used: Number(payload.used) || 0,
          remaining: Number(payload.remaining) || 0,
          limit: payload.limit,
          dayKey: String(payload.dayKey || ""),
          timezone: String(payload.timezone || ""),
        }
      : undefined;
  if (!response.ok || !payload.ok || !quota) {
    return {
      ok: false,
      error: payload.message || payload.error || "Scan quota denied",
      code: payload.code,
      quota,
    };
  }
  return { ok: true, quota };
}

export async function scanChartViaApi(
  file: File,
  identity?: { email: string; deviceId: string; quotaReserved?: boolean },
): Promise<
  | { ok: true; result: ChartScanResult; quota?: ScanQuotaClient }
  | {
      ok: false;
      error: string;
      code?: string;
      openaiConfigured?: boolean;
      quota?: ScanQuotaClient;
    }
> {
  const imageDataUrl = await fileToDataUrl(file);
  const response = await fetch("/api/scan/chart", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    cache: "no-store",
    body: JSON.stringify({
      imageDataUrl,
      email: identity?.email,
      deviceId: identity?.deviceId,
      quotaReserved: identity?.quotaReserved === true,
    }),
  });
  const payload = (await response.json()) as {
    ok?: boolean;
    symbol?: string;
    direction?: ScanDirection;
    timeframe?: string | null;
    confidence?: number;
    reason?: string;
    error?: string;
    code?: string;
    openaiConfigured?: boolean;
    used?: number;
    remaining?: number;
    limit?: number;
    dayKey?: string;
    timezone?: string;
    message?: string | null;
  };
  const quota =
    typeof payload.limit === "number"
      ? {
          used: Number(payload.used) || 0,
          remaining: Number(payload.remaining) || 0,
          limit: payload.limit,
          dayKey: String(payload.dayKey || ""),
          timezone: String(payload.timezone || ""),
        }
      : undefined;
  if (!response.ok || !payload.ok || !payload.symbol || !payload.direction) {
    return {
      ok: false,
      error: payload.message || payload.error || "Vision scan failed",
      code: payload.code,
      openaiConfigured: payload.openaiConfigured,
      quota,
    };
  }
  return {
    ok: true,
    result: {
      symbol: payload.symbol,
      direction: payload.direction,
      timeframe: payload.timeframe ?? null,
      confidence: payload.confidence ?? 0.8,
      reason: payload.reason || "openai-vision",
      source: "openai-vision",
    },
    quota,
  };
}
