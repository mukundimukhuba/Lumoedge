import { NextResponse } from "next/server";
import { getMt5ApiBases } from "@/lib/mt5-brokers";

type ExceptionResult = {
  message?: string;
  code?: string;
};

type ConnectFailure = { ok: false; error: string; code?: string };
type ConnectSuccess = { ok: true; token: string; source: string };

function parseAccess(access: string): { host: string; port: number } | null {
  const trimmed = access.trim();
  if (!trimmed) return null;
  const [hostPart, portPart] = trimmed.split(":");
  if (!hostPart) return null;
  const port = Number(portPart || "443");
  if (!Number.isFinite(port) || port <= 0) return null;
  return { host: hostPart, port };
}

function isAuthRejection(result: ConnectFailure) {
  if (result.code === "INVALID_ACCOUNT") return true;
  return /invalid_account|invalid password|login refused|wrong password|login not sent/i.test(
    result.error,
  );
}

async function fetchConnect(
  base: string,
  pathAndQuery: string,
): Promise<ConnectSuccess | ConnectFailure> {
  const url = `${base}${pathAndQuery}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json, text/plain, */*" },
      signal: controller.signal,
      cache: "no-store",
    });
    const text = (await response.text()).trim();

    // mt5rest: 200 + plain token = success; 201 + ExceptionResult = failure
    if (response.status === 200 && text && !text.startsWith("{")) {
      const token = text.replace(/^"|"$/g, "").trim();
      if (token.length >= 8) {
        return { ok: true, token, source: base };
      }
    }

    let exception: ExceptionResult | null = null;
    if (text.startsWith("{")) {
      try {
        exception = JSON.parse(text) as ExceptionResult;
      } catch {
        exception = null;
      }
    }

    const code = exception?.code?.trim();
    const message =
      exception?.message?.trim() ||
      (text && !text.startsWith("{") ? text.slice(0, 220) : null) ||
      `Broker login failed (HTTP ${response.status})`;

    return {
      ok: false,
      error: message,
      ...(code ? { code } : {}),
    };
  } catch (error) {
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "Broker login timed out"
        : error instanceof Error
          ? error.message
          : "Broker login failed";
    return { ok: false, error: message };
  } finally {
    clearTimeout(timer);
  }
}

/** Race bases; first success or auth rejection wins (don't wait on dead primary). */
async function raceConnectEx(
  bases: string[],
  user: string,
  password: string,
  server: string,
): Promise<ConnectSuccess | ConnectFailure> {
  const query =
    `/ConnectEx?user=${encodeURIComponent(user)}` +
    `&password=${encodeURIComponent(password)}` +
    `&server=${encodeURIComponent(server)}`;

  return await new Promise((resolve) => {
    let pending = bases.length;
    let settled = false;
    const softErrors: ConnectFailure[] = [];

    if (bases.length === 0) {
      resolve({
        ok: false,
        error: "Trading connection is not available right now.",
      });
      return;
    }

    for (const base of bases) {
      void fetchConnect(base, query).then((result) => {
        pending -= 1;
        if (settled) return;
        if (result.ok) {
          settled = true;
          resolve(result);
          return;
        }
        if (isAuthRejection(result)) {
          settled = true;
          resolve(result);
          return;
        }
        softErrors.push(result);
        if (pending === 0) {
          settled = true;
          resolve(
            softErrors[0] ?? {
              ok: false,
              error: "Could not authenticate with the trading connection.",
            },
          );
        }
      });
    }
  });
}

export async function POST(request: Request) {
  let body: {
    user?: string | number;
    password?: string;
    server?: string;
    access?: string[];
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid connect payload." },
      { status: 400 },
    );
  }

  const userRaw = String(body.user ?? "").trim();
  const password = String(body.password ?? "");
  const server = String(body.server ?? "").trim();
  const accessList = Array.isArray(body.access)
    ? body.access.filter((item): item is string => typeof item === "string")
    : [];

  if (!/^\d+$/.test(userRaw)) {
    return NextResponse.json(
      { ok: false, error: "Trading login must be a number." },
      { status: 400 },
    );
  }
  if (!password.trim()) {
    return NextResponse.json(
      { ok: false, error: "Enter your trading account password." },
      { status: 400 },
    );
  }
  if (!server && accessList.length === 0) {
    return NextResponse.json(
      { ok: false, error: "Select a broker server before connecting." },
      { status: 400 },
    );
  }

  const bases = getMt5ApiBases();
  const errors: string[] = [];

  if (server) {
    const result = await raceConnectEx(bases, userRaw, password, server);
    if (result.ok) {
      return NextResponse.json({
        ok: true,
        token: result.token,
        source: result.source,
        method: "ConnectEx",
        server,
      });
    }
    errors.push(`ConnectEx: ${result.error}`);
    if (isAuthRejection(result)) {
      return NextResponse.json(
        {
          ok: false,
          error: result.error,
          code: result.code ?? "INVALID_ACCOUNT",
        },
        { status: 401 },
      );
    }
  }

  // Fallback: Connect with host:port from Search access list (sequential, short list).
  const endpoints = accessList
    .map(parseAccess)
    .filter((item): item is { host: string; port: number } => item !== null)
    .slice(0, 3);

  for (const base of bases) {
    for (const endpoint of endpoints) {
      const path =
        `/Connect?user=${encodeURIComponent(userRaw)}` +
        `&password=${encodeURIComponent(password)}` +
        `&host=${encodeURIComponent(endpoint.host)}` +
        `&port=${encodeURIComponent(String(endpoint.port))}`;
      const result = await fetchConnect(base, path);
      if (result.ok) {
        return NextResponse.json({
          ok: true,
          token: result.token,
          source: result.source,
          method: "Connect",
          host: endpoint.host,
          port: endpoint.port,
        });
      }
      errors.push(
        `Connect ${endpoint.host}:${endpoint.port}: ${result.error}`,
      );
      if (isAuthRejection(result)) {
        return NextResponse.json(
          {
            ok: false,
            error: result.error,
            code: result.code ?? "INVALID_ACCOUNT",
          },
          { status: 401 },
        );
      }
    }
  }

  return NextResponse.json(
    {
      ok: false,
      error: "Could not authenticate with the trading connection.",
      detail: errors.slice(0, 6),
      hint: "Check login, password, and server, then try Connect again.",
    },
    { status: 502 },
  );
}
