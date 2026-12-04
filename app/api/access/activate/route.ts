import { NextResponse } from "next/server";
import {
  claimDeviceBindingDb,
  findActiveKeyByCodeDb,
  findEaByIdDb,
  findSubscriberByEmailDb,
} from "@/lib/admin-db";
import { isAdminConfigured } from "@/lib/supabase/admin";

/**
 * Activate a license on this device. First device to bind the holder email
 * wins; any other device is denied and must not receive EA access.
 */
export async function POST(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  try {
    const body = (await request.json()) as {
      email?: string;
      code?: string;
      deviceId?: string;
    };
    const email = (body.email ?? "").trim().toLowerCase();
    const code = (body.code ?? "").trim().toUpperCase();
    const deviceId = (body.deviceId ?? "").trim();

    if (!email || !email.includes("@") || !code || !deviceId) {
      return NextResponse.json(
        { ok: false, error: "email, code, and deviceId required" },
        { status: 400 },
      );
    }

    const key = await findActiveKeyByCodeDb(code);
    if (!key) {
      return NextResponse.json(
        { ok: false, error: "NO_MATCHING_KEY" },
        { status: 404 },
      );
    }

    const holder = key.holderEmail.trim().toLowerCase();
    if (holder && holder !== email) {
      return NextResponse.json(
        { ok: false, error: "EMAIL_MISMATCH" },
        { status: 403 },
      );
    }

    const subscriber = await findSubscriberByEmailDb(email);
    if (!subscriber || subscriber.status !== "approved") {
      return NextResponse.json(
        { ok: false, error: "NOT_APPROVED" },
        { status: 403 },
      );
    }

    const claim = await claimDeviceBindingDb({
      email,
      deviceId,
      licenseKeyId: key.id,
    });
    if (!claim.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: claim.error,
          message:
            "This email is already bound to another device. Access denied.",
        },
        { status: 403 },
      );
    }

    const ea = await findEaByIdDb(key.eaId);
    if (!ea) {
      return NextResponse.json(
        { ok: false, error: "EA_MISSING" },
        { status: 404 },
      );
    }

    return NextResponse.json({
      ok: true,
      key,
      ea,
      binding: claim.binding,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Activation failed",
      },
      { status: 500 },
    );
  }
}
