import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { isAdminAuthConfigured } from "@/lib/admin-auth";
import { mintAdminSessionToken } from "@/lib/admin-session-token";
import { ensureSuperadminUser } from "@/lib/ensure-superadmin";
import { getSupabasePublicEnv } from "@/lib/supabase/env";
import {
  getSuperadminEmail,
  getSuperadminPassword,
  isSuperadminEmail,
  isSuperadminSeedConfigured,
} from "@/lib/superadmin";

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
    if (!isSuperadminEmail(email)) {
      return NextResponse.json(
        { ok: false, error: "UNAUTHORIZED" },
        { status: 401 },
      );
    }

    const envPassword = getSuperadminPassword();
    const matchesSeed =
      isSuperadminSeedConfigured() && password === envPassword;

    if (matchesSeed) {
      const seeded = await ensureSuperadminUser();
      if (!seeded.ok) {
        return NextResponse.json(
          { ok: false, error: seeded.error ?? "Could not prepare portal login" },
          { status: 500 },
        );
      }
    } else {
      const { url, anonKey, isConfigured } = getSupabasePublicEnv();
      if (!isConfigured) {
        return NextResponse.json(
          { ok: false, error: "SUPABASE_NOT_CONFIGURED" },
          { status: 503 },
        );
      }
      const supabase = createClient(url, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (error) {
        return NextResponse.json(
          { ok: false, error: "UNAUTHORIZED" },
          { status: 401 },
        );
      }
    }

    const token = mintAdminSessionToken({ email });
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
