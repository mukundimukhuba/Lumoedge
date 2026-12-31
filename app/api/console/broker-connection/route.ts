import { NextResponse } from "next/server";
import {
  removeBrokerConnectionDb,
  upsertBrokerConnectionDb,
} from "@/lib/admin-db";
import type { BrokerConnection } from "@/lib/admin-store";
import { publicCaughtError } from "@/lib/public-error";
import { isAdminConfigured } from "@/lib/supabase/admin";


export async function POST(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  try {
    const body = (await request.json()) as { connection?: BrokerConnection };
    if (!body.connection?.login || !body.connection.server) {
      return NextResponse.json(
        { ok: false, error: "connection required" },
        { status: 400 },
      );
    }
    await upsertBrokerConnectionDb(body.connection);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "Broker save failed"),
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
  try {
    const body = (await request.json()) as { login?: string; server?: string };
    if (!body.login || !body.server) {
      return NextResponse.json(
        { ok: false, error: "login + server required" },
        { status: 400 },
      );
    }
    await removeBrokerConnectionDb({
      login: body.login,
      server: body.server,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "Broker remove failed"),
      },
      { status: 500 },
    );
  }
}
