import { NextResponse } from "next/server";
import {
  findActiveKeyByCodeDb,
  findActiveKeysForEmailDb,
  findEaByIdDb,
} from "@/lib/admin-db";
import { isAdminConfigured } from "@/lib/supabase/admin";


export async function GET(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  const url = new URL(request.url);
  const email = url.searchParams.get("email")?.trim() ?? "";
  const code = url.searchParams.get("code")?.trim() ?? "";

  try {
    if (code) {
      const key = await findActiveKeyByCodeDb(code);
      if (!key) {
        return NextResponse.json({ ok: true, key: null, ea: null });
      }
      const ea = await findEaByIdDb(key.eaId);
      return NextResponse.json({ ok: true, key, ea });
    }

    if (!email) {
      return NextResponse.json(
        { ok: false, error: "email or code required" },
        { status: 400 },
      );
    }

    const keys = await findActiveKeysForEmailDb(email);
    const matched = await Promise.all(
      keys.map(async (key) => {
        const ea = await findEaByIdDb(key.eaId);
        return { key, eaName: ea?.name ?? "EA", ea };
      }),
    );
    return NextResponse.json({ ok: true, matched });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "License lookup failed",
      },
      { status: 500 },
    );
  }
}
