import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import {
  isAdminSessionToken,
  verifyAdminSessionToken,
} from "@/lib/admin-session-token";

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

function extractCredential(request: Request) {
  return (
    request.headers.get(ADMIN_SECRET_HEADER)?.trim() ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ||
    ""
  );
}

/**
 * Require admin unlock on mutating/admin service-role routes.
 * Accepts either ADMIN_API_SECRET or a short-lived superadmin session token
 * minted by /api/admin/login. Fail closed when the signing secret is missing.
 */
export function requireAdminSecret(request: Request): NextResponse | null {
  const expected = getAdminApiSecret();
  if (!expected || expected.length < 16) {
    return NextResponse.json(
      {
        ok: false,
        error: "ADMIN_API_SECRET_NOT_CONFIGURED",
        hint: "Set ADMIN_API_SECRET (≥16 chars) on the host. Superadmin signs in with email/password; the secret only signs admin sessions.",
      },
      { status: 503 },
    );
  }

  const header = extractCredential(request);
  if (!header) {
    return NextResponse.json(
      { ok: false, error: "UNAUTHORIZED" },
      { status: 401 },
    );
  }

  if (isAdminSessionToken(header)) {
    const payload = verifyAdminSessionToken(header);
    if (!payload) {
      return NextResponse.json(
        { ok: false, error: "UNAUTHORIZED" },
        { status: 401 },
      );
    }
    return null;
  }

  if (!secretsEqual(header, expected)) {
    return NextResponse.json(
      { ok: false, error: "UNAUTHORIZED" },
      { status: 401 },
    );
  }

  return null;
}
