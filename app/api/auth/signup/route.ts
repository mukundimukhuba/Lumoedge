import { NextResponse } from "next/server";
import { registerCoverAccountDb } from "@/lib/admin-db";
import { isAdminConfigured } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  try {
    const body = (await request.json()) as {
      name?: string;
      email?: string;
      contact?: string;
      password?: string;
    };
    const name = (body.name ?? "").trim();
    const email = (body.email ?? "").trim().toLowerCase();
    const contact = (body.contact ?? "").trim();
    const password = body.password ?? "";

    if (!name || !email || !email.includes("@") || !contact) {
      return NextResponse.json(
        { ok: false, error: "Name, email, and contact are required." },
        { status: 400 },
      );
    }
    if (password.length < 8) {
      return NextResponse.json(
        { ok: false, error: "Password must be at least 8 characters." },
        { status: 400 },
      );
    }

    const { mentor, subscriber } = await registerCoverAccountDb({
      name,
      email,
      contact,
      password,
    });

    return NextResponse.json({
      ok: true,
      mentor,
      subscriber,
      message:
        "Account created. Wait for Mentors approval before signing in to the admin portal.",
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not create account.";
    const status = /already exists/i.test(message) ? 409 : 500;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
