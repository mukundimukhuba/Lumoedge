import { NextResponse } from "next/server";
import {
  consumeScanQuotaDb,
  getScanQuotaDb,
} from "@/lib/scan-quota-db";
import { SCAN_LIMIT_MESSAGE } from "@/lib/scan-quota";

type Body = {
  email?: string;
  deviceId?: string;
  consume?: boolean;
};

function identityFrom(request: Request, body?: Body) {
  const url = new URL(request.url);
  const email =
    String(body?.email ?? url.searchParams.get("email") ?? "").trim();
  const deviceId =
    String(body?.deviceId ?? url.searchParams.get("deviceId") ?? "").trim();
  return { email, deviceId };
}

function jsonFor(result: Awaited<ReturnType<typeof getScanQuotaDb>>) {
  if (result.ok) {
    return NextResponse.json({
      ok: true,
      ...result.quota,
      message: null,
    });
  }
  const status =
    result.code === "SCAN_LIMIT"
      ? 429
      : result.code === "DEVICE_MISMATCH" ||
          result.code === "INVALID_DEVICE" ||
          result.code === "UNLICENSED"
        ? 403
        : result.code === "MISSING_IDENTITY"
          ? 400
          : result.code === "SUPABASE_UNAVAILABLE"
            ? 503
            : 500;
  return NextResponse.json(
    {
      ok: false,
      error: result.code === "SCAN_LIMIT" ? SCAN_LIMIT_MESSAGE : result.error,
      code: result.code,
      ...(result.quota ?? {}),
      message: result.code === "SCAN_LIMIT" ? SCAN_LIMIT_MESSAGE : null,
    },
    { status },
  );
}

export async function GET(request: Request) {
  return jsonFor(await getScanQuotaDb(identityFrom(request)));
}

export async function POST(request: Request) {
  let body: Body = {};
  try {
    body = (await request.json()) as Body;
  } catch {
    body = {};
  }
  const identity = identityFrom(request, body);
  if (body.consume) {
    return jsonFor(await consumeScanQuotaDb(identity));
  }
  return jsonFor(await getScanQuotaDb(identity));
}
