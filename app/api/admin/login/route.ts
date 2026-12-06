import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { isAdminAuthConfigured } from "@/lib/admin-auth";
import { findMentorByEmailDb } from "@/lib/admin-db";
import { mintAdminSessionToken } from "@/lib/admin-session-token";
import { ensureSuperadminUser } from "@/lib/ensure-superadmin";
import { getSupabasePublicEnv } from "@/lib/supabase/env";
import {
  getSuperadminEmail,
  getSuperadminPassword,
  isSuperadminEmail,
  isSuperadminSeedConfigured,
} from "@/lib/superadmin";
import {
  sanitizeUpstreamError,
  TimeoutError,
  withTimeout,
} from "@/lib/with-timeout";

export const maxDuration = 20;

const AUTH_MS = 12_000;
const DB_MS = 12_000;

async function verifyPassword(email: string, password: string) {
  const { url, anonKey, isConfigured } = getSupabasePublicEnv();
  if (!isConfigured) {
    return { ok: false as const, error: "SUPABASE_NOT_CONFIGURED" as const };
  }
  const supabase = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await withTimeout(
    supabase.auth.signInWithPassword({
      email,
      password,
    }),
    AUTH_MS,
    "Portal sign-in",
  );
  if (error) {
    return { ok: false as const, error: "UNAUTHORIZED" as const };
  }
  return { ok: true as const };
}

function jsonError(error: string, status: number, hint?: string) {
  return NextResponse.json(
    hint ? { ok: false, error, hint } : { ok: false, error },
    { status },
  );
}

export async function POST(request: Request) {
  if (!isAdminAuthConfigured()) {
    return jsonError(
      "ADMIN_API_SECRET_NOT_CONFIGURED",
      503,
      "Set ADMIN_API_SECRET (≥16 chars) so admin sessions can be signed.",
    );
  }
  if (!getSuperadminEmail()) {
    return jsonError(
      "SUPERADMIN_EMAIL_NOT_CONFIGURED",
      503,
      "Set SUPERADMIN_EMAIL on the host.",
    );
  }

  try {
    const body = (await request.json()) as {
      email?: string;
      password?: string;
    };
    const email = (body.email ?? "").trim().toLowerCase();
    const password = body.password ?? "";
    if (!email || !password) {
      return jsonError("Email and password are required.", 400);
    }

    // Full admin only for the configured SUPERADMIN_EMAIL (Mukundi).
    if (isSuperadminEmail(email)) {
      // Prefer fast Auth sign-in. Only seed/repair when Auth rejects the
      // password but it still matches SUPERADMIN_PASSWORD (first boot / drift).
      let verified = await verifyPassword(email, password);
      if (!verified.ok && verified.error === "SUPABASE_NOT_CONFIGURED") {
        return jsonError(verified.error, 503);
      }

      const envPassword = getSuperadminPassword();
      const matchesSeed =
        isSuperadminSeedConfigured() && password === envPassword;

      if (!verified.ok && matchesSeed) {
        const seeded = await ensureSuperadminUser();
        if (!seeded.ok) {
          return jsonError(
            seeded.error ?? "Could not prepare portal login",
            500,
          );
        }
        verified = { ok: true };
      }

      if (!verified.ok) {
        return jsonError("UNAUTHORIZED", 401);
      }

      const token = mintAdminSessionToken({
        email,
        role: "superadmin",
        name: "Admin",
        mentorId: null,
      });
      if (!token) {
        return jsonError("ADMIN_API_SECRET_NOT_CONFIGURED", 503);
      }

      return NextResponse.json({
        ok: true,
        token,
        email,
        role: "superadmin",
        name: "Admin",
        mentorId: null,
      });
    }

    // Approved mentors only — pending/declined stay locked out of admin.
    const verified = await verifyPassword(email, password);
    if (!verified.ok) {
      return jsonError(
        verified.error,
        verified.error === "SUPABASE_NOT_CONFIGURED" ? 503 : 401,
      );
    }

    const mentor = await withTimeout(
      findMentorByEmailDb(email),
      DB_MS,
      "Mentor lookup",
    );
    if (!mentor || mentor.status !== "approved") {
      return jsonError(
        mentor?.status === "pending"
          ? "MENTOR_PENDING"
          : mentor?.status === "declined"
            ? "MENTOR_DECLINED"
            : "UNAUTHORIZED",
        401,
      );
    }

    const token = mintAdminSessionToken({
      email: mentor.email,
      role: "mentor",
      name: mentor.name,
      mentorId: mentor.id,
    });
    if (!token) {
      return jsonError("ADMIN_API_SECRET_NOT_CONFIGURED", 503);
    }

    return NextResponse.json({
      ok: true,
      token,
      email: mentor.email,
      role: "mentor",
      name: mentor.name,
      mentorId: mentor.id,
    });
  } catch (error) {
    const status = error instanceof TimeoutError ? 504 : 500;
    return jsonError(
      error instanceof Error
        ? sanitizeUpstreamError(error.message, "Login failed. Try again.")
        : "Login failed",
      status,
    );
  }
}
