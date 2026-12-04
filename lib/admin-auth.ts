import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import type { AdminActor } from "@/lib/admin-scope";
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

export type AdminAuthResult =
  | { ok: true; actor: AdminActor }
  | { ok: false; response: NextResponse };

/**
 * Resolve the admin actor for gated routes.
 * Session tokens carry role (superadmin | mentor). Raw ADMIN_API_SECRET is
 * treated as superadmin for ops tooling only.
 */
export function resolveAdminActor(request: Request): AdminAuthResult {
  const expected = getAdminApiSecret();
  if (!expected || expected.length < 16) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          error: "ADMIN_API_SECRET_NOT_CONFIGURED",
          hint: "Set ADMIN_API_SECRET (≥16 chars) on the host. Portal login uses email/password; the secret only signs admin sessions.",
        },
        { status: 503 },
      ),
    };
  }

  const header = extractCredential(request);
  if (!header) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "UNAUTHORIZED" },
        { status: 401 },
      ),
    };
  }

  if (isAdminSessionToken(header)) {
    const payload = verifyAdminSessionToken(header);
    if (!payload) {
      return {
        ok: false,
        response: NextResponse.json(
          { ok: false, error: "UNAUTHORIZED" },
          { status: 401 },
        ),
      };
    }
    return {
      ok: true,
      actor: {
        role: payload.role,
        email: payload.email,
        name: payload.name,
        mentorId: payload.mentorId,
      },
    };
  }

  if (!secretsEqual(header, expected)) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "UNAUTHORIZED" },
        { status: 401 },
      ),
    };
  }

  return {
    ok: true,
    actor: {
      role: "superadmin",
      email: "ops@lumoedge.local",
      name: "Admin",
      mentorId: null,
    },
  };
}

/**
 * Require any valid admin unlock (superadmin or approved mentor).
 * Prefer resolveAdminActor when the caller needs the role.
 */
export function requireAdminSecret(request: Request): NextResponse | null {
  const result = resolveAdminActor(request);
  return result.ok ? null : result.response;
}

/** Mentors / Subscription / Settings — full portal only. */
export function requireSuperadmin(request: Request): AdminAuthResult {
  const result = resolveAdminActor(request);
  if (!result.ok) return result;
  if (result.actor.role !== "superadmin") {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "FORBIDDEN" },
        { status: 403 },
      ),
    };
  }
  return result;
}
