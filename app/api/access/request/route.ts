import { NextResponse } from "next/server";
import { upsertAccessRequestDb } from "@/lib/admin-db";
import { publicCaughtError } from "@/lib/public-error";
import { isAdminConfigured } from "@/lib/supabase/admin";


export async function POST(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  try {
    const body = (await request.json()) as { name?: string; email?: string };
    const name = (body.name ?? "").trim();
    const email = (body.email ?? "").trim().toLowerCase();
    if (!name || !email || !email.includes("@")) {
      return NextResponse.json(
        { ok: false, error: "Name and valid email are required." },
        { status: 400 },
      );
    }
    const subscriber = await upsertAccessRequestDb({ name, email });
    return NextResponse.json({ ok: true, subscriber });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "Request failed"),
      },
      { status: 500 },
    );
  }
}
