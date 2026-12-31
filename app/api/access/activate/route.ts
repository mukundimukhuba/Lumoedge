import { NextResponse } from "next/server";
import {
  claimDeviceBindingDb,
  findActiveKeyByCodeDb,
  findActiveKeyByIdDb,
  findEaByIdDb,
  findSubscriberByEmailDb,
} from "@/lib/admin-db";
import { hasSubscriptionAccess } from "@/lib/admin-store";
import { publicCaughtError } from "@/lib/public-error";
import { isAdminConfigured } from "@/lib/supabase/admin";

/**
 * Activate a license on this device. First device to bind the holder email
 * wins; any other device is denied and must not receive EA access.
 *
 * Accepts either a full `code` (paste path) or a listed `keyId` that already
 * belongs to the requesting email (matched-key ACTIVATE EA — no re-paste).
 * Full codes are never returned by email listing; only a successful activate
 * for the matching holder returns the usable code into that device session.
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
      keyId?: string;
      deviceId?: string;
    };
    const email = (body.email ?? "").trim().toLowerCase();
    const code = (body.code ?? "").trim().toUpperCase();
    const keyId = (body.keyId ?? "").trim();
    const deviceId = (body.deviceId ?? "").trim();

    if (!email || !email.includes("@") || !deviceId) {
      return NextResponse.json(
        { ok: false, error: "email and deviceId required" },
        { status: 400 },
      );
    }
    if (!code && !keyId) {
      return NextResponse.json(
        { ok: false, error: "code or keyId required" },
        { status: 400 },
      );
    }
    // Reject redacted / placeholder paste attempts (any mask glyph).
    if (code && /[•●·*]/.test(code)) {
      return NextResponse.json(
        {
          ok: false,
          error: "INVALID_CODE",
          message: "Enter the full license key (not the masked preview).",
        },
        { status: 400 },
      );
    }

    // Prefer keyId when both are sent — listed ACTIVATE EA path.
    const key = keyId
      ? await findActiveKeyByIdDb(keyId)
      : await findActiveKeyByCodeDb(code);
    if (!key) {
      return NextResponse.json(
        { ok: false, error: "NO_MATCHING_KEY" },
        { status: 404 },
      );
    }

    const holder = key.holderEmail.trim().toLowerCase();
    if (!holder || holder !== email) {
      return NextResponse.json(
        { ok: false, error: "EMAIL_MISMATCH" },
        { status: 403 },
      );
    }

    // keyId path: id must already be one of this email's active keys
    // (listing is redacted; activate resolves the full code server-side).
    if (keyId && key.id !== keyId) {
      return NextResponse.json(
        { ok: false, error: "NO_MATCHING_KEY" },
        { status: 404 },
      );
    }

    const subscriber = await findSubscriberByEmailDb(email);
    if (!hasSubscriptionAccess(subscriber)) {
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
            "This email is locked to a device. Ask a superadmin to Reactivate email before you can access Lumoedge again.",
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
        error: publicCaughtError(error, "Activation failed"),
      },
      { status: 500 },
    );
  }
}
