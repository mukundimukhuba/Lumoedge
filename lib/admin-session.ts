import type { AdminActor } from "@/lib/admin-scope";

/** Browser-only unlock token for admin API calls (sessionStorage). */
export const ADMIN_SECRET_STORAGE_KEY = "lumoedge.admin.secret.v1";
export const ADMIN_PROFILE_STORAGE_KEY = "lumoedge.admin.profile.v1";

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
  window.sessionStorage.removeItem(ADMIN_PROFILE_STORAGE_KEY);
}

export function saveAdminProfile(profile: AdminActor) {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(
    ADMIN_PROFILE_STORAGE_KEY,
    JSON.stringify(profile),
  );
}

export function loadAdminProfile(): AdminActor | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(ADMIN_PROFILE_STORAGE_KEY);
    if (!raw) return peekAdminProfileFromToken(loadAdminSecret());
    const parsed = JSON.parse(raw) as Partial<AdminActor>;
    if (parsed.role !== "superadmin" && parsed.role !== "mentor") return null;
    if (!parsed.email) return null;
    if (parsed.role === "mentor" && !parsed.mentorId) return null;
    return {
      role: parsed.role,
      email: String(parsed.email).trim().toLowerCase(),
      name:
        typeof parsed.name === "string" && parsed.name.trim()
          ? parsed.name.trim()
          : parsed.role === "superadmin"
            ? "Admin"
            : "Mentor",
      mentorId:
        parsed.role === "mentor"
          ? String(parsed.mentorId).trim()
          : null,
    };
  } catch {
    return peekAdminProfileFromToken(loadAdminSecret());
  }
}

/** Browser-safe peek at leadmin.v1 payload (no signature check). */
export function peekAdminProfileFromToken(token: string): AdminActor | null {
  if (!token.startsWith("leadmin.v1.")) return null;
  try {
    const body = token.slice("leadmin.v1.".length);
    const dot = body.lastIndexOf(".");
    if (dot <= 0) return null;
    const payloadB64 = body.slice(0, dot);
    const json = atob(payloadB64.replace(/-/g, "+").replace(/_/g, "/"));
    const payload = JSON.parse(json) as Partial<AdminActor>;
    if (payload.role !== "superadmin" && payload.role !== "mentor") return null;
    if (!payload.email) return null;
    if (payload.role === "mentor" && !payload.mentorId) return null;
    return {
      role: payload.role,
      email: String(payload.email).trim().toLowerCase(),
      name:
        parsedName(payload.name) ||
        (payload.role === "superadmin" ? "Admin" : "Mentor"),
      mentorId:
        payload.role === "mentor"
          ? String(payload.mentorId).trim()
          : null,
    };
  } catch {
    return null;
  }
}

function parsedName(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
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
