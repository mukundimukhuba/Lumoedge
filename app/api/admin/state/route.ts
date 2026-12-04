import { NextResponse } from "next/server";
import { resolveAdminActor } from "@/lib/admin-auth";
import { fetchAdminState, persistAdminState } from "@/lib/admin-db";
import {
  mergeMentorScopedState,
  scopeAdminStateForMentor,
} from "@/lib/admin-scope";
import type { AdminState } from "@/lib/admin-store";
import { isAdminConfigured } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED", backend: "none" },
      { status: 503 },
    );
  }
  const auth = resolveAdminActor(request);
  if (!auth.ok) return auth.response;
  try {
    const full = await fetchAdminState();
    const state =
      auth.actor.role === "mentor" && auth.actor.mentorId
        ? scopeAdminStateForMentor(full, auth.actor.mentorId)
        : full;
    return NextResponse.json({
      ok: true,
      backend: "supabase",
      state,
      session: auth.actor,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Failed to load admin",
      },
      { status: 500 },
    );
  }
}

export async function PUT(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED", backend: "none" },
      { status: 503 },
    );
  }
  const auth = resolveAdminActor(request);
  if (!auth.ok) return auth.response;
  try {
    const body = (await request.json()) as { state?: AdminState };
    if (!body.state) {
      return NextResponse.json(
        { ok: false, error: "Missing state payload" },
        { status: 400 },
      );
    }

    if (auth.actor.role === "superadmin") {
      const state = await persistAdminState(body.state);
      return NextResponse.json({
        ok: true,
        backend: "supabase",
        state,
        session: auth.actor,
      });
    }

    if (!auth.actor.mentorId) {
      return NextResponse.json(
        { ok: false, error: "UNAUTHORIZED" },
        { status: 401 },
      );
    }

    const full = await fetchAdminState();
    let merged: AdminState;
    try {
      merged = mergeMentorScopedState({
        full,
        mentorId: auth.actor.mentorId,
        incoming: body.state,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "FORBIDDEN";
      if (message.startsWith("FORBIDDEN")) {
        return NextResponse.json(
          { ok: false, error: message },
          { status: 403 },
        );
      }
      throw error;
    }

    const saved = await persistAdminState(merged);
    const state = scopeAdminStateForMentor(saved, auth.actor.mentorId);
    return NextResponse.json({
      ok: true,
      backend: "supabase",
      state,
      session: auth.actor,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Failed to save admin",
      },
      { status: 500 },
    );
  }
}
