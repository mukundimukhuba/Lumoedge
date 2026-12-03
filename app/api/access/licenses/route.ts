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

    // Do not return full license codes by email — that leaked usable keys
    // to anyone who knew (or guessed) a holder address.
    const keys = await findActiveKeysForEmailDb(email);
    const matched = await Promise.all(
      keys.map(async (key) => {
        const ea = await findEaByIdDb(key.eaId);
        const code = key.code.toUpperCase();
        const last = code.slice(-4);
        return {
          key: {
            ...key,
            code: `LE-••••-••••-${last}`,
          },
          eaName: ea?.name ?? "EA",
          ea: ea
            ? { ...ea, imageDataUrl: null }
            : null,
          activateReady: false,
        };
      }),
    );
    return NextResponse.json({
      ok: true,
      matched,
      count: keys.length,
      hint: "Paste the full license code to activate — email lookup never returns usable codes.",
    });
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
