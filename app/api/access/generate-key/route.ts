import { NextResponse } from "next/server";
import { ensureSelfServeUnlimitedBullKeyDb } from "@/lib/admin-db";
import { publicCaughtError } from "@/lib/public-error";
import { isAdminConfigured } from "@/lib/supabase/admin";

/**
 * Self-serve Unlimited Bull license for approved + source=subscription users.
 * Mints server-side only; reuses an existing active Unlimited Bull key for the
 * email instead of creating duplicates. Does not bind a device.
 */
export async function POST(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }

  try {
    const body = (await request.json()) as { email?: string };
    const email = (body.email ?? "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return NextResponse.json(
        { ok: false, error: "VALID_EMAIL_REQUIRED" },
        { status: 400 },
      );
    }

    const result = await ensureSelfServeUnlimitedBullKeyDb(email);
    const code = result.key.code.toUpperCase();
    const last = code.slice(-4);

    // Same redaction as GET /api/access/licenses — Activate EA uses keyId.
    return NextResponse.json({
      ok: true,
      reused: result.reused,
      key: {
        ...result.key,
        code: `LE-••••-••••-${last}`,
      },
      eaName: result.ea.name,
      ea: { ...result.ea, imageDataUrl: null },
      activateReady: true,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not generate license key";
    if (message === "NOT_APPROVED") {
      return NextResponse.json(
        {
          ok: false,
          error: "NOT_APPROVED",
          message:
            "Subscription must be approved before a license key can be generated.",
        },
        { status: 403 },
      );
    }
    if (message === "UNLIMITED_BULL_EA_MISSING") {
      return NextResponse.json(
        {
          ok: false,
          error: "UNLIMITED_BULL_EA_MISSING",
          message: "Unlimited Bull EA is missing from Manage EAs.",
        },
        { status: 404 },
      );
    }
    if (message === "VALID_EMAIL_REQUIRED") {
      return NextResponse.json(
        { ok: false, error: "VALID_EMAIL_REQUIRED" },
        { status: 400 },
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "Could not generate license key"),
      },
      { status: 500 },
    );
  }
}
