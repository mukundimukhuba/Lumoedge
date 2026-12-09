/** Daily Chart Scanner / Auto Trade scan allowance. */

export const DAILY_SCAN_LIMIT = 5;

/** Exact user-facing copy when the daily allowance is exhausted. */
export const SCAN_LIMIT_MESSAGE =
  "you have reached limit wait for next day";

/** Calendar day for quota reset (Mukundi / SA users). */
export const SCAN_QUOTA_TIMEZONE = "Africa/Johannesburg";

export type ScanQuotaSnapshot = {
  used: number;
  remaining: number;
  limit: number;
  dayKey: string;
  timezone: string;
};

/** YYYY-MM-DD in Africa/Johannesburg — resets at local midnight. */
export function johannesburgDayKey(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SCAN_QUOTA_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function quotaFromUsed(used: number, dayKey = johannesburgDayKey()): ScanQuotaSnapshot {
  const safeUsed = Math.max(0, Math.floor(used));
  const remaining = Math.max(0, DAILY_SCAN_LIMIT - safeUsed);
  return {
    used: safeUsed,
    remaining,
    limit: DAILY_SCAN_LIMIT,
    dayKey,
    timezone: SCAN_QUOTA_TIMEZONE,
  };
}
