import { orderMt5Bases } from "@/lib/mt5-brokers";

export type Mt5FetchOk = { ok: true; raw: unknown; text: string; source: string; status: number };
export type Mt5FetchErr = { ok: false; error: string; code?: string; source: string; status?: number };

function parseJsonish(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed;
    }
  }
  return trimmed.replace(/^"|"$/g, "");
}

export function isMt5TokenError(message: string): boolean {
  return /token|not connected|unauthorized|invalid id|session|client with id|INVALID_TOKEN/i.test(
    message,
  );
}

export async function mt5Get(
  pathAndQuery: string,
  preferredBase?: string | null,
  timeoutMs = 20_000,
): Promise<Mt5FetchOk | Mt5FetchErr> {
  const bases = orderMt5Bases(preferredBase);
  const softErrors: string[] = [];
  let tokenDeadEverywhere = true;

  for (const base of bases) {
    const url = `${base}${pathAndQuery.startsWith("/") ? pathAndQuery : `/${pathAndQuery}`}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        method: "GET",
        headers: { Accept: "application/json, text/plain, */*" },
        signal: controller.signal,
        cache: "no-store",
      });
      const text = (await response.text()).trim();
      const raw = parseJsonish(text);

      if (response.status === 200) {
        if (raw && typeof raw === "object") {
          const row = raw as { code?: unknown; message?: unknown };
          if (typeof row.code === "string" && row.message) {
            const message = String(row.message);
            softErrors.push(`${base}: ${message}`);
            if (!isMt5TokenError(message)) tokenDeadEverywhere = false;
            continue;
          }
        }
        return { ok: true, raw, text, source: base, status: 200 };
      }

      const message =
        raw && typeof raw === "object" && "message" in raw
          ? String((raw as { message?: unknown }).message ?? text.slice(0, 240))
          : text.slice(0, 240) || `MT5 HTTP ${response.status}`;
      softErrors.push(`${base}: ${message}`);
      if (!isMt5TokenError(message)) tokenDeadEverywhere = false;
      if (response.status === 201) {
        const code =
          raw && typeof raw === "object" && "code" in raw
            ? String((raw as { code?: unknown }).code ?? "")
            : undefined;
        // Keep trying other bases for host-mismatched tokens.
        if (code === "INVALID_TOKEN" || isMt5TokenError(message)) {
          continue;
        }
      }
    } catch (error) {
      tokenDeadEverywhere = false;
      const message =
        error instanceof Error && error.name === "AbortError"
          ? "MT5 request timed out"
          : error instanceof Error
            ? error.message
            : "MT5 request failed";
      softErrors.push(`${base}: ${message}`);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    error: softErrors[0] || "MT5 bridge unreachable",
    code: tokenDeadEverywhere ? "RECONNECT" : "MT5_FAILED",
    source: preferredBase || bases[0] || "",
  };
}
