import { NextResponse } from "next/server";
import {
  fetchCalendarEventsDb,
  markCalendarFlashedDb,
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
    const events = await fetchCalendarEventsDb();
    return NextResponse.json({ ok: true, events });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "Calendar failed"),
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
    const body = (await request.json()) as { ids?: string[] };
    await markCalendarFlashedDb(body.ids ?? []);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "Flash update failed"),
      },
      { status: 500 },
    );
  }
}
