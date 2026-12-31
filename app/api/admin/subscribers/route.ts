import { NextResponse } from "next/server";
import { requireSuperadmin } from "@/lib/admin-auth";
import {
  clearAllSubscribersDb,
  deleteSubscriberDb,
  updateSubscriberStatusDb,
} from "@/lib/admin-db";
import type { SubscriberStatus } from "@/lib/admin-store";
import { publicCaughtError } from "@/lib/public-error";
import { isAdminConfigured } from "@/lib/supabase/admin";

const STATUSES: SubscriberStatus[] = ["pending", "approved", "declined"];

export async function PATCH(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  const auth = requireSuperadmin(request);
  if (!auth.ok) return auth.response;
  try {
    const body = (await request.json()) as {
      id?: string;
      status?: SubscriberStatus;
    };
    if (!body.id || !body.status || !STATUSES.includes(body.status)) {
      return NextResponse.json(
        { ok: false, error: "id + status required" },
        { status: 400 },
      );
    }
    const subscriber = await updateSubscriberStatusDb({
      id: body.id,
      status: body.status,
    });
    return NextResponse.json({ ok: true, subscriber });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "Update failed"),
      },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  const auth = requireSuperadmin(request);
  if (!auth.ok) return auth.response;
  try {
    const url = new URL(request.url);
    const clearAll = url.searchParams.get("all") === "1";
    if (clearAll) {
      const removed = await clearAllSubscribersDb();
      return NextResponse.json({ ok: true, removed });
    }
    const body = (await request.json().catch(() => ({}))) as { id?: string };
    const id = body.id?.trim() || url.searchParams.get("id")?.trim() || "";
    if (!id) {
      return NextResponse.json(
        { ok: false, error: "id required (or all=1)" },
        { status: 400 },
      );
    }
    await deleteSubscriberDb(id);
    return NextResponse.json({ ok: true, removed: 1 });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "Delete failed"),
      },
      { status: 500 },
    );
  }
}
