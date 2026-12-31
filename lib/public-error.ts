/** User-facing copy when the backend is restricted or otherwise unavailable. */
export const SERVICE_UNAVAILABLE_MESSAGE =
  "Service temporarily unavailable. Try again later.";

const RESTRICTED_RE =
  /exceed_(?:cached_)?egress_quota|project is restricted|spend caps?|remove spend cap|upgrade their plan|service for this project is restricted/i;

const INTERNAL_RE =
  /supabase\.co|service[_-]?role|postgres(?:ql)?:\/\/|JWT|PGRST/i;

export function isRestrictedBackendMessage(message: string): boolean {
  return RESTRICTED_RE.test(message);
}

/**
 * Map upstream / API errors to copy that is safe to show on the cover,
 * console, and admin portal. Never leak quota, billing, or project internals.
 */
export function toPublicErrorMessage(
  message: string | null | undefined,
  fallback: string,
): string {
  const trimmed = (message ?? "").trim();
  if (!trimmed) return fallback;
  if (isRestrictedBackendMessage(trimmed) || INTERNAL_RE.test(trimmed)) {
    return SERVICE_UNAVAILABLE_MESSAGE;
  }
  return trimmed;
}

export function publicCaughtError(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : fallback;
  return toPublicErrorMessage(raw, fallback);
}
