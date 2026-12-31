import { NextResponse } from "next/server";
import { findEaByIdDb } from "@/lib/admin-db";
import { publicCaughtError } from "@/lib/public-error";
import { isAdminConfigured } from "@/lib/supabase/admin";


export async function GET(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  const id = new URL(request.url).searchParams.get("id")?.trim() ?? "";
  if (!id) {
    return NextResponse.json(
      { ok: false, error: "id required" },
      { status: 400 },
    );
  }
  try {
    const ea = await findEaByIdDb(id);
    return NextResponse.json({ ok: true, ea });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "EA lookup failed"),
      },
      { status: 500 },
    );
  }
}
