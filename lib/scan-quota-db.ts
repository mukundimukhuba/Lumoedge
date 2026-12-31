import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import {
  SERVICE_UNAVAILABLE_MESSAGE,
  isRestrictedBackendMessage,
  publicCaughtError,
} from "@/lib/public-error";
import {
  assertDeviceBindingDb,
  findActiveKeysForEmailDb,
} from "@/lib/admin-db";
import {
  DAILY_SCAN_LIMIT,
  SCAN_LIMIT_MESSAGE,
  johannesburgDayKey,
  quotaFromUsed,
  type ScanQuotaSnapshot,
} from "@/lib/scan-quota";

export type ScanQuotaIdentity = {
  email: string;
  deviceId: string;
};

export type ScanQuotaResult =
  | { ok: true; quota: ScanQuotaSnapshot }
  | {
      ok: false;
      error: string;
      code:
        | "MISSING_IDENTITY"
        | "INVALID_DEVICE"
        | "DEVICE_MISMATCH"
        | "UNLICENSED"
        | "SCAN_LIMIT"
        | "SUPABASE_UNAVAILABLE"
        | "QUOTA_FAILED";
      quota?: ScanQuotaSnapshot;
    };

function normalizeIdentity(
  input: ScanQuotaIdentity,
): ScanQuotaIdentity | null {
  const email = input.email.trim().toLowerCase();
  const deviceId = input.deviceId.trim();
  if (!email || !email.includes("@") || deviceId.length < 8) return null;
  return { email, deviceId };
}

function throwIfQuotaError(message: string, context: string): never {
  if (isRestrictedBackendMessage(message)) {
    throw new Error(SERVICE_UNAVAILABLE_MESSAGE);
  }
  throw new Error(`${context}: ${message}`);
}

async function readUsed(
  email: string,
  dayKey: string,
): Promise<number> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("le_daily_scan_usage")
    .select("used_count")
    .eq("email", email)
    .eq("day_key", dayKey)
    .maybeSingle();
  if (error) {
    throwIfQuotaError(error.message, "read scan quota");
  }
  const used = Number((data as { used_count?: unknown } | null)?.used_count);
  return Number.isFinite(used) ? Math.max(0, Math.floor(used)) : 0;
}

/**
 * Ensure caller is a licensed email on an allowed device.
 * Requires at least one active license key for the email, and rejects
 * DEVICE_MISMATCH when a bind already exists for another device.
 */
async function assertIdentity(
  identity: ScanQuotaIdentity,
): Promise<ScanQuotaResult | null> {
  const normalized = normalizeIdentity(identity);
  if (!normalized) {
    return {
      ok: false,
      error: "Licensed email and device id are required for scans.",
      code: "MISSING_IDENTITY",
    };
  }
  if (!isAdminConfigured()) {
    return {
      ok: false,
      error: "Scan quota backend unavailable.",
      code: "SUPABASE_UNAVAILABLE",
    };
  }
  const keys = await findActiveKeysForEmailDb(normalized.email);
  if (keys.length === 0) {
    return {
      ok: false,
      error: "No active license for this email.",
      code: "UNLICENSED",
    };
  }
  const binding = await assertDeviceBindingDb(normalized);
  if (!binding.ok) {
    return {
      ok: false,
      error:
        binding.error === "DEVICE_MISMATCH"
          ? "This device is not licensed for that email."
          : "Invalid device for scan quota.",
      code: binding.error,
    };
  }
  return null;
}

export async function getScanQuotaDb(
  identity: ScanQuotaIdentity,
): Promise<ScanQuotaResult> {
  const denied = await assertIdentity(identity);
  if (denied) return denied;
  const { email } = normalizeIdentity(identity)!;
  const dayKey = johannesburgDayKey();
  try {
    const used = await readUsed(email, dayKey);
    return { ok: true, quota: quotaFromUsed(used, dayKey) };
  } catch (error) {
    return {
      ok: false,
      error: publicCaughtError(error, "Quota read failed"),
      code: "QUOTA_FAILED",
    };
  }
}

/**
 * Atomically consume one daily scan for the licensed email.
 * Prefer RPC `le_consume_daily_scan`; fall back to optimistic update.
 */
export async function consumeScanQuotaDb(
  identity: ScanQuotaIdentity,
): Promise<ScanQuotaResult> {
  const denied = await assertIdentity(identity);
  if (denied) return denied;
  const { email, deviceId } = normalizeIdentity(identity)!;
  const dayKey = johannesburgDayKey();
  const supabase = createAdminClient();

  try {
    const { data: rpcData, error: rpcError } = await supabase.rpc(
      "le_consume_daily_scan",
      {
        p_email: email,
        p_device_id: deviceId,
        p_day_key: dayKey,
        p_limit: DAILY_SCAN_LIMIT,
      },
    );

    if (!rpcError && rpcData && typeof rpcData === "object") {
      const row = rpcData as {
        ok?: boolean;
        used?: number;
        remaining?: number;
        limit?: number;
        error?: string;
      };
      const quota = quotaFromUsed(Number(row.used) || 0, dayKey);
      if (row.ok) return { ok: true, quota };
      return {
        ok: false,
        error: SCAN_LIMIT_MESSAGE,
        code: "SCAN_LIMIT",
        quota,
      };
    }

    // Fallback when RPC is not applied yet.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const used = await readUsed(email, dayKey);
      if (used >= DAILY_SCAN_LIMIT) {
        const quota = quotaFromUsed(used, dayKey);
        return {
          ok: false,
          error: SCAN_LIMIT_MESSAGE,
          code: "SCAN_LIMIT",
          quota,
        };
      }

      if (used === 0) {
        const { error: insertError } = await supabase
          .from("le_daily_scan_usage")
          .insert({
            email,
            day_key: dayKey,
            device_id: deviceId,
            used_count: 1,
            updated_at: new Date().toISOString(),
          });
        if (!insertError) {
          return { ok: true, quota: quotaFromUsed(1, dayKey) };
        }
        if (!/duplicate|unique/i.test(insertError.message)) {
          throwIfQuotaError(insertError.message, "insert scan quota");
        }
        continue;
      }

      const { data: updated, error: updateError } = await supabase
        .from("le_daily_scan_usage")
        .update({
          used_count: used + 1,
          device_id: deviceId,
          updated_at: new Date().toISOString(),
        })
        .eq("email", email)
        .eq("day_key", dayKey)
        .eq("used_count", used)
        .select("used_count")
        .maybeSingle();

      if (updateError) {
        throwIfQuotaError(updateError.message, "update scan quota");
      }
      if (updated) {
        return {
          ok: true,
          quota: quotaFromUsed(Number(updated.used_count) || used + 1, dayKey),
        };
      }
    }

    const used = await readUsed(email, dayKey);
    const quota = quotaFromUsed(used, dayKey);
    if (used >= DAILY_SCAN_LIMIT) {
      return {
        ok: false,
        error: SCAN_LIMIT_MESSAGE,
        code: "SCAN_LIMIT",
        quota,
      };
    }
    return {
      ok: false,
      error: "Could not reserve a scan slot. Try again.",
      code: "QUOTA_FAILED",
      quota,
    };
  } catch (error) {
    return {
      ok: false,
      error: publicCaughtError(error, "Quota consume failed"),
      code: "QUOTA_FAILED",
    };
  }
}
