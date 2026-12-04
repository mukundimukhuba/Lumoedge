import { NextResponse } from "next/server";
import { requireSuperadmin } from "@/lib/admin-auth";
import { updateMentorStatusDb } from "@/lib/admin-db";
import type { MentorStatus } from "@/lib/admin-store";
import { isAdminConfigured } from "@/lib/supabase/admin";

const STATUSES: MentorStatus[] = ["pending", "approved", "declined"];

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
      status?: MentorStatus;
    };
    if (!body.id || !body.status || !STATUSES.includes(body.status)) {
      return NextResponse.json(
        { ok: false, error: "id + status required" },
        { status: 400 },
      );
    }
    const result = await updateMentorStatusDb({
      id: body.id,
      status: body.status,
    });
    return NextResponse.json({
      ok: true,
      mentor: result.mentor,
      subscriber: result.subscriber,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Update failed",
      },
      { status: 500 },
    );
  }
}
