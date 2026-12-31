import { NextResponse } from "next/server";
import {
  assertDeviceBindingDb,
  claimDeviceBindingDb,
  clearDeviceBindingDb,
} from "@/lib/admin-db";
import { requireSuperadmin } from "@/lib/admin-auth";
import { publicCaughtError } from "@/lib/public-error";
import { isAdminConfigured } from "@/lib/supabase/admin";

/**
 * mode=check (default) — assert only (no insert). Unbound emails return ok.
 * mode=claim — first device wins; requires licenseKeyId. Activate EA claims
 * via `/api/access/activate` (not this route) so omitting mode must never
 * create a premature bind.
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
      deviceId?: string;
      licenseKeyId?: string | null;
      mode?: "claim" | "check";
    };
    const email = (body.email ?? "").trim().toLowerCase();
    const deviceId = (body.deviceId ?? "").trim();
    if (!email || !email.includes("@") || !deviceId) {
      return NextResponse.json(
        { ok: false, error: "email and deviceId required" },
        { status: 400 },
      );
    }

    const mode = body.mode === "claim" ? "claim" : "check";
    if (mode === "claim") {
      const licenseKeyId = (body.licenseKeyId ?? "").trim();
      if (!licenseKeyId) {
        return NextResponse.json(
          {
            ok: false,
            error: "LICENSE_REQUIRED",
            message:
              "Device claim requires a license key. Activate EA to bind this device.",
          },
          { status: 400 },
        );
      }
    }

    const result =
      mode === "check"
        ? await assertDeviceBindingDb({ email, deviceId })
        : await claimDeviceBindingDb({
            email,
            deviceId,
            licenseKeyId: body.licenseKeyId ?? null,
          });

    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: result.error,
          message:
            result.error === "DEVICE_MISMATCH"
              ? "This email is locked to a device. Ask a superadmin to Reactivate email before you can access Lumoedge again."
              : "Invalid device id.",
        },
        { status: 403 },
      );
    }

    return NextResponse.json({ ok: true, binding: result.binding });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "Device bind failed"),
      },
      { status: 500 },
    );
  }
}

/** Superadmin can clear a bind so the email may attach to a new device. */
export async function DELETE(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  const auth = requireSuperadmin(request);
  if (!auth.ok) return auth.response;
  try {
    const url = new URL(request.url);
    const body = (await request.json().catch(() => ({}))) as { email?: string };
    const email =
      body.email?.trim().toLowerCase() ||
      url.searchParams.get("email")?.trim().toLowerCase() ||
      "";
    if (!email) {
      return NextResponse.json(
        { ok: false, error: "email required" },
        { status: 400 },
      );
    }
    const result = await clearDeviceBindingDb(email);
    return NextResponse.json({
      ok: true,
      cleared: result.cleared,
      previous: result.previous,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "Clear failed"),
      },
      { status: 500 },
    );
  }
}
