import { NextResponse } from "next/server";
import {
  dismissTradePushDb,
  fetchPendingTradePushDb,
} from "@/lib/admin-db";
import { publicCaughtError } from "@/lib/public-error";
import { isAdminConfigured } from "@/lib/supabase/admin";


export async function GET() {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  try {
    const pending = await fetchPendingTradePushDb();
    return NextResponse.json({ ok: true, pending });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "Trade push failed"),
      },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  try {
    const body = (await request.json()) as { id?: string; dismissed?: boolean };
    if (!body.id || !body.dismissed) {
      return NextResponse.json(
        { ok: false, error: "id + dismissed required" },
        { status: 400 },
      );
    }
    await dismissTradePushDb(body.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "Dismiss failed"),
      },
      { status: 500 },
    );
  }
}
