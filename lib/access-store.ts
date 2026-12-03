import {
  loadAdminState,
  type LicenseKey,
  type ManagedEa,
} from "@/lib/admin-store";

export const ACCESS_STORAGE_KEY = "lumoedge.access.v1";

export type AccessSession = {
  name: string;
  email: string;
  licenseKeyId: string | null;
  licenseCode: string | null;
  eaId: string | null;
  activatedAt: string | null;
};

export function emptyAccessSession(): AccessSession {
  return {
    name: "",
    email: "",
    licenseKeyId: null,
    licenseCode: null,
    eaId: null,
    activatedAt: null,
  };
}

export function loadAccessSession(): AccessSession {
  if (typeof window === "undefined") return emptyAccessSession();
  try {
    const raw = window.localStorage.getItem(ACCESS_STORAGE_KEY);
    if (!raw) return emptyAccessSession();
    return { ...emptyAccessSession(), ...(JSON.parse(raw) as AccessSession) };
  } catch {
    return emptyAccessSession();
  }
}

function notifyAccessChanged() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event("lumoedge-access-changed"));
}

export function saveAccessSession(session: AccessSession) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(ACCESS_STORAGE_KEY, JSON.stringify(session));
  notifyAccessChanged();
}

/** Clear hosted access / license session so cover flow starts over. */
export function clearAccessSession() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(ACCESS_STORAGE_KEY);
  notifyAccessChanged();
}

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function findActiveKeysForEmail(email: string): LicenseKey[] {
  const needle = normalizeEmail(email);
  if (!needle) return [];
  return loadAdminState().licenseKeys.filter(
    (key) =>
      key.status === "active" && normalizeEmail(key.holderEmail) === needle,
  );
}

export function findActiveKeyByCode(code: string): LicenseKey | null {
  const needle = code.trim().toUpperCase();
  if (!needle) return null;
  return (
    loadAdminState().licenseKeys.find(
      (key) => key.status === "active" && key.code.toUpperCase() === needle,
    ) ?? null
  );
}

export function findEaById(eaId: string): ManagedEa | null {
  return loadAdminState().eas.find((ea) => ea.id === eaId) ?? null;
}

/** Activated EA for the current access session, if any. */
export function loadActivatedEa(): ManagedEa | null {
  const session = loadAccessSession();
  if (!session.activatedAt || !session.eaId) return null;
  return findEaById(session.eaId);
}
