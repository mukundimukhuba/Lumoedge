import { NextResponse } from "next/server";
import { findMentorByEmailDb } from "@/lib/admin-db";
import { publicCaughtError } from "@/lib/public-error";
import { isAdminConfigured } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  const email = new URL(request.url).searchParams.get("email")?.trim() ?? "";
  if (!email) {
    return NextResponse.json(
      { ok: false, error: "email required" },
      { status: 400 },
    );
  }
  try {
    const mentor = await findMentorByEmailDb(email);
    return NextResponse.json({ ok: true, mentor });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "Status failed"),
      },
      { status: 500 },
    );
  }
}
