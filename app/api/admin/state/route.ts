import { NextResponse } from "next/server";
import { requireAdminSecret } from "@/lib/admin-auth";
import { fetchAdminState, persistAdminState } from "@/lib/admin-db";
import type { AdminState } from "@/lib/admin-store";
import { isAdminConfigured } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED", backend: "none" },
      { status: 503 },
    );
  }
  const denied = requireAdminSecret(request);
  if (denied) return denied;
  try {
    const state = await fetchAdminState();
    return NextResponse.json({ ok: true, backend: "supabase", state });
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
  const denied = requireAdminSecret(request);
  if (denied) return denied;
  try {
    const body = (await request.json()) as { state?: AdminState };
    if (!body.state) {
      return NextResponse.json(
        { ok: false, error: "Missing state payload" },
        { status: 400 },
      );
    }
    const state = await persistAdminState(body.state);
    return NextResponse.json({ ok: true, backend: "supabase", state });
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
