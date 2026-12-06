import { NextResponse } from "next/server";
import { registerCoverAccountDb } from "@/lib/admin-db";
import { isAdminConfigured } from "@/lib/supabase/admin";
import {
  sanitizeUpstreamError,
  TimeoutError,
  withTimeout,
} from "@/lib/with-timeout";

export const maxDuration = 20;

const SIGNUP_MS = 15_000;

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

    const { mentor, subscriber } = await withTimeout(
      registerCoverAccountDb({
        name,
        email,
        contact,
        password,
      }),
      SIGNUP_MS,
      "Create account",
    );

    return NextResponse.json({
      ok: true,
      mentor,
      subscriber,
      message:
        "Account created. Wait for Mentors approval before signing in to the admin portal.",
    });
  } catch (error) {
    const raw =
      error instanceof Error ? error.message : "Could not create account.";
    const message = sanitizeUpstreamError(
      raw,
      error instanceof TimeoutError
        ? "Create account timed out. Try again."
        : "Could not create account. Try again.",
    );
    const status =
      error instanceof TimeoutError
        ? 504
        : /already exists/i.test(message)
          ? 409
          : 500;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
