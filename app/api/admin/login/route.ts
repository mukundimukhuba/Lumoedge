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

async function verifyPassword(email: string, password: string) {
  const { url, anonKey, isConfigured } = getSupabasePublicEnv();
  if (!isConfigured) {
    return { ok: false as const, error: "SUPABASE_NOT_CONFIGURED" as const };
  }
  const supabase = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  if (error) {
    return { ok: false as const, error: "UNAUTHORIZED" as const };
  }
  return { ok: true as const };
}

export async function POST(request: Request) {
  if (!isAdminAuthConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: "ADMIN_API_SECRET_NOT_CONFIGURED",
        hint: "Set ADMIN_API_SECRET (≥16 chars) so admin sessions can be signed.",
      },
      { status: 503 },
    );
  }
  if (!getSuperadminEmail()) {
    return NextResponse.json(
      {
        ok: false,
        error: "SUPERADMIN_EMAIL_NOT_CONFIGURED",
        hint: "Set SUPERADMIN_EMAIL on the host.",
      },
      { status: 503 },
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
      return NextResponse.json(
        { ok: false, error: "Email and password are required." },
        { status: 400 },
      );
    }

    // Full admin only for the configured SUPERADMIN_EMAIL (Mukundi).
    if (isSuperadminEmail(email)) {
      const envPassword = getSuperadminPassword();
      const matchesSeed =
        isSuperadminSeedConfigured() && password === envPassword;

      if (matchesSeed) {
        const seeded = await ensureSuperadminUser();
        if (!seeded.ok) {
          return NextResponse.json(
            {
              ok: false,
              error: seeded.error ?? "Could not prepare portal login",
            },
            { status: 500 },
          );
        }
      } else {
        const verified = await verifyPassword(email, password);
        if (!verified.ok) {
          return NextResponse.json(
            { ok: false, error: verified.error },
            { status: verified.error === "SUPABASE_NOT_CONFIGURED" ? 503 : 401 },
          );
        }
      }

      const token = mintAdminSessionToken({
        email,
        role: "superadmin",
        name: "Admin",
        mentorId: null,
      });
      if (!token) {
        return NextResponse.json(
          { ok: false, error: "ADMIN_API_SECRET_NOT_CONFIGURED" },
          { status: 503 },
        );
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
      return NextResponse.json(
        { ok: false, error: verified.error },
        { status: verified.error === "SUPABASE_NOT_CONFIGURED" ? 503 : 401 },
      );
    }

    const mentor = await findMentorByEmailDb(email);
    if (!mentor || mentor.status !== "approved") {
      return NextResponse.json(
        {
          ok: false,
          error:
            mentor?.status === "pending"
              ? "MENTOR_PENDING"
              : mentor?.status === "declined"
                ? "MENTOR_DECLINED"
                : "UNAUTHORIZED",
        },
        { status: 401 },
      );
    }

    const token = mintAdminSessionToken({
      email: mentor.email,
      role: "mentor",
      name: mentor.name,
      mentorId: mentor.id,
    });
    if (!token) {
      return NextResponse.json(
        { ok: false, error: "ADMIN_API_SECRET_NOT_CONFIGURED" },
        { status: 503 },
      );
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
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Login failed",
      },
      { status: 500 },
    );
  }
}
