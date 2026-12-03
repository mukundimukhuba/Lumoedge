import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";

export const ADMIN_SECRET_HEADER = "x-admin-secret";

/** Server-only admin gate secret (never NEXT_PUBLIC_*). */
export function getAdminApiSecret() {
  return process.env.ADMIN_API_SECRET?.trim() || "";
}

export function isAdminAuthConfigured() {
  return getAdminApiSecret().length >= 16;
}

function secretsEqual(provided: string, expected: string) {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Require ADMIN_API_SECRET on mutating/admin service-role routes.
 * Fail closed when the secret is missing or the header does not match.
 */
export function requireAdminSecret(request: Request): NextResponse | null {
  const expected = getAdminApiSecret();
  if (!expected || expected.length < 16) {
    return NextResponse.json(
      {
        ok: false,
        error: "ADMIN_API_SECRET_NOT_CONFIGURED",
        hint: "Set ADMIN_API_SECRET (≥16 chars) on the host, then unlock Admin with that value.",
      },
      { status: 503 },
    );
  }

  const header =
    request.headers.get(ADMIN_SECRET_HEADER)?.trim() ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ||
    "";

  if (!header || !secretsEqual(header, expected)) {
    return NextResponse.json(
      { ok: false, error: "UNAUTHORIZED" },
      { status: 401 },
    );
  }

  return null;
}
