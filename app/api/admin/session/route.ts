import { NextResponse } from "next/server";
import { resolveAdminActor } from "@/lib/admin-auth";
import { isAdminConfigured } from "@/lib/supabase/admin";

export const maxDuration = 10;

/**
 * Auth-first portal probe: verify leadmin.v1 (or ops secret) without loading
 * AdminState. Used by /admin session restore so Checking… never waits on
 * PostgREST / EA blobs.
 */
export async function GET(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED", backend: "none" },
      { status: 503 },
    );
  }
  const auth = resolveAdminActor(request);
  if (!auth.ok) return auth.response;

  // Fail closed: mentors without mentorId must never unlock admin.
  if (auth.actor.role === "mentor" && !auth.actor.mentorId) {
    return NextResponse.json(
      { ok: false, error: "UNAUTHORIZED" },
      { status: 401 },
    );
  }

  return NextResponse.json({
    ok: true,
    backend: "supabase",
    session: auth.actor,
  });
}
