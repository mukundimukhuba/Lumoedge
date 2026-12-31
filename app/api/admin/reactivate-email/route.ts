import { NextResponse } from "next/server";
import { requireSuperadmin } from "@/lib/admin-auth";
import { clearDeviceBindingDb } from "@/lib/admin-db";
import { publicCaughtError } from "@/lib/public-error";
import { isAdminConfigured } from "@/lib/supabase/admin";

/**
 * Superadmin-only: paste an email → clear `le_device_bindings` (one-device lock)
 * so Activate EA can bind on a new device. Mentors receive 403.
 */
export async function POST(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  const auth = requireSuperadmin(request);
  if (!auth.ok) return auth.response;

  try {
    const body = (await request.json().catch(() => ({}))) as { email?: string };
    const email = (body.email ?? "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return NextResponse.json(
        { ok: false, error: "email required" },
        { status: 400 },
      );
    }

    const result = await clearDeviceBindingDb(email);
    return NextResponse.json({
      ok: true,
      email,
      cleared: result.cleared,
      previous: result.previous,
      message: result.cleared
        ? `Device lock cleared for ${email}. They can Activate EA on a new device.`
        : `No device binding found for ${email}. They can already Activate EA on a new device.`,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "Reactivate failed"),
      },
      { status: 500 },
    );
  }
}
