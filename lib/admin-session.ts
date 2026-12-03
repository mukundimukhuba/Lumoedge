/** Browser-only unlock token for admin API calls (sessionStorage). */
export const ADMIN_SECRET_STORAGE_KEY = "lumoedge.admin.secret.v1";

export function loadAdminSecret(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.sessionStorage.getItem(ADMIN_SECRET_STORAGE_KEY)?.trim() || "";
  } catch {
    return "";
  }
}

export function saveAdminSecret(secret: string) {
  if (typeof window === "undefined") return;
  const trimmed = secret.trim();
  if (!trimmed) {
    window.sessionStorage.removeItem(ADMIN_SECRET_STORAGE_KEY);
    return;
  }
  window.sessionStorage.setItem(ADMIN_SECRET_STORAGE_KEY, trimmed);
}

export function clearAdminSecret() {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(ADMIN_SECRET_STORAGE_KEY);
}

export function adminAuthHeaders(
  extra?: HeadersInit,
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (extra) {
    const init = new Headers(extra);
    init.forEach((value, key) => {
      headers[key] = value;
    });
  }
  const secret = loadAdminSecret();
  if (secret) headers["x-admin-secret"] = secret;
  return headers;
}
