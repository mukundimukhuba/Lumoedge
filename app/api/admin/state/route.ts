import { NextResponse } from "next/server";
import { resolveAdminActor } from "@/lib/admin-auth";
import { fetchAdminState, persistAdminState } from "@/lib/admin-db";
import {
  mergeMentorScopedState,
  scopeAdminStateForMentor,
} from "@/lib/admin-scope";
import type { AdminState } from "@/lib/admin-store";
import { isAdminConfigured } from "@/lib/supabase/admin";
import {
  sanitizeUpstreamError,
  withTimeout,
} from "@/lib/with-timeout";

export const maxDuration = 20;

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
    // Fail closed: mentors without mentorId must never receive the full catalog.
    if (auth.actor.role === "mentor" && !auth.actor.mentorId) {
      return NextResponse.json(
        { ok: false, error: "UNAUTHORIZED" },
        { status: 401 },
      );
    }
    // Slim EA select (no image_data_url) — keep tight so /admin never hangs.
    const full = await withTimeout(fetchAdminState(), 12_000, "Admin state");
    const state =
      auth.actor.role === "mentor"
        ? scopeAdminStateForMentor(full, auth.actor.mentorId as string)
        : full;
    return NextResponse.json({
      ok: true,
      backend: "supabase",
      state,
      session: auth.actor,
    });
  } catch (error) {
    const raw =
      error instanceof Error ? error.message : "Failed to load admin";
    return NextResponse.json(
      {
        ok: false,
        error: sanitizeUpstreamError(raw, "Admin state timed out or failed"),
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
      const state = await withTimeout(
        persistAdminState(body.state),
        15_000,
        "Admin save",
      );
      return NextResponse.json({
        ok: true,
        backend: "supabase",
        state,
        session: auth.actor,
      });
    }

    if (auth.actor.role !== "mentor" || !auth.actor.mentorId) {
      return NextResponse.json(
        { ok: false, error: "UNAUTHORIZED" },
        { status: 401 },
      );
    }

    const mentorId = auth.actor.mentorId;
    // Slim EA select (no image_data_url) — keep tight so /admin never hangs.
    const full = await withTimeout(fetchAdminState(), 12_000, "Admin state");
    let merged: AdminState;
    try {
      merged = mergeMentorScopedState({
        full,
        mentorId,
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

    const saved = await withTimeout(
      persistAdminState(merged),
      15_000,
      "Admin save",
    );
    const state = scopeAdminStateForMentor(saved, mentorId);
    return NextResponse.json({
      ok: true,
      backend: "supabase",
      state,
      session: auth.actor,
    });
  } catch (error) {
    const raw =
      error instanceof Error ? error.message : "Failed to save admin";
    return NextResponse.json(
      {
        ok: false,
        error: sanitizeUpstreamError(raw, "Admin save timed out or failed"),
      },
      { status: 500 },
    );
  }
}
