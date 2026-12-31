import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { getSiteUrl } from "@/lib/site-url";
import { publicCaughtError } from "@/lib/public-error";
import { getSupabasePublicEnv } from "@/lib/supabase/env";

export async function POST(request: Request) {
  const { url, anonKey, isConfigured } = getSupabasePublicEnv();
  if (!isConfigured) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  try {
    const body = (await request.json()) as { email?: string };
    const email = (body.email ?? "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return NextResponse.json(
        { ok: false, error: "Enter a valid email." },
        { status: 400 },
      );
    }

    const supabase = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const redirectTo = `${getSiteUrl()}/auth/callback?next=/auth/reset`;
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo,
    });
    if (error) {
      // Do not reveal whether the email exists.
      console.error("forgot-password", error.message);
    }

    return NextResponse.json({
      ok: true,
      message:
        "If that email has an account, a reset link is on its way. Check your inbox.",
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "Reset failed"),
      },
      { status: 500 },
    );
  }
}
