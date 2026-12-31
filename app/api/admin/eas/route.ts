import { NextResponse } from "next/server";
import { resolveAdminActor } from "@/lib/admin-auth";
import {
  deleteManagedEaDb,
  findEaByIdDb,
  upsertManagedEaDb,
} from "@/lib/admin-db";
import type { ManagedEa } from "@/lib/admin-store";
import { publicCaughtError } from "@/lib/public-error";
import { isAdminConfigured } from "@/lib/supabase/admin";

/** Full EA (including image) for Manage EAs edit — list state may clip images. */
export async function GET(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  const auth = resolveAdminActor(request);
  if (!auth.ok) return auth.response;

  const id = new URL(request.url).searchParams.get("id")?.trim() ?? "";
  if (!id) {
    return NextResponse.json(
      { ok: false, error: "id required" },
      { status: 400 },
    );
  }

  try {
    const ea = await findEaByIdDb(id);
    if (!ea) {
      return NextResponse.json({ ok: true, ea: null });
    }
    if (
      auth.actor.role === "mentor" &&
      ea.mentorId !== auth.actor.mentorId
    ) {
      return NextResponse.json(
        { ok: false, error: "FORBIDDEN_EA" },
        { status: 403 },
      );
    }
    return NextResponse.json({ ok: true, ea });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "EA lookup failed"),
      },
      { status: 500 },
    );
  }
}

export async function PUT(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  const auth = resolveAdminActor(request);
  if (!auth.ok) return auth.response;

  try {
    const body = (await request.json()) as { ea?: ManagedEa };
    if (!body.ea?.id || !body.ea.name?.trim()) {
      return NextResponse.json(
        { ok: false, error: "ea with id + name required" },
        { status: 400 },
      );
    }

    const existing = await findEaByIdDb(body.ea.id);
    if (auth.actor.role === "mentor") {
      if (!auth.actor.mentorId) {
        return NextResponse.json(
          { ok: false, error: "UNAUTHORIZED" },
          { status: 401 },
        );
      }
      if (existing && existing.mentorId !== auth.actor.mentorId) {
        return NextResponse.json(
          { ok: false, error: "FORBIDDEN_EA" },
          { status: 403 },
        );
      }
    }

    const ea: ManagedEa = {
      ...body.ea,
      name: body.ea.name.trim(),
      symbols: body.ea.symbols ?? [],
      updatedAt: new Date().toISOString(),
      mentorId:
        auth.actor.role === "mentor"
          ? auth.actor.mentorId
          : (body.ea.mentorId ?? existing?.mentorId ?? null),
    };

    const saved = await upsertManagedEaDb(ea);
    return NextResponse.json({ ok: true, ea: saved });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "EA save failed"),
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
  const auth = resolveAdminActor(request);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(request.url);
    const body = (await request.json().catch(() => ({}))) as { id?: string };
    const id = body.id?.trim() || url.searchParams.get("id")?.trim() || "";
    if (!id) {
      return NextResponse.json(
        { ok: false, error: "id required" },
        { status: 400 },
      );
    }

    const existing = await findEaByIdDb(id, { includeImage: false });
    if (!existing) {
      return NextResponse.json({ ok: true, removed: 0 });
    }
    if (
      auth.actor.role === "mentor" &&
      existing.mentorId !== auth.actor.mentorId
    ) {
      return NextResponse.json(
        { ok: false, error: "FORBIDDEN_EA" },
        { status: 403 },
      );
    }

    await deleteManagedEaDb(id);
    return NextResponse.json({ ok: true, removed: 1 });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "EA delete failed"),
      },
      { status: 500 },
    );
  }
}
