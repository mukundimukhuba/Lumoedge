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
  /** Snapshot of the activated EA so console works without admin localStorage. */
  eaSnapshot: ManagedEa | null;
  activatedAt: string | null;
};

export function emptyAccessSession(): AccessSession {
  return {
    name: "",
    email: "",
    licenseKeyId: null,
    licenseCode: null,
    eaId: null,
    eaSnapshot: null,
    activatedAt: null,
  };
}

export function loadAccessSession(): AccessSession {
  if (typeof window === "undefined") return emptyAccessSession();
  try {
    const raw = window.localStorage.getItem(ACCESS_STORAGE_KEY);
    if (!raw) return emptyAccessSession();
    const parsed = JSON.parse(raw) as Partial<AccessSession>;
    return {
      ...emptyAccessSession(),
      ...parsed,
      eaSnapshot: parsed.eaSnapshot ?? null,
    };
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

/** @deprecated Prefer remoteKeysForEmail — localStorage fallback only. */
export function findActiveKeysForEmail(email: string): LicenseKey[] {
  const needle = normalizeEmail(email);
  if (!needle) return [];
  return loadAdminState().licenseKeys.filter(
    (key) =>
      key.status === "active" && normalizeEmail(key.holderEmail) === needle,
  );
}

/** @deprecated Prefer remoteKeyByCode — localStorage fallback only. */
export function findActiveKeyByCode(code: string): LicenseKey | null {
  const needle = code.trim().toUpperCase();
  if (!needle) return null;
  return (
    loadAdminState().licenseKeys.find(
      (key) => key.status === "active" && key.code.toUpperCase() === needle,
    ) ?? null
  );
}

/** @deprecated Prefer remoteFindEa — localStorage fallback only. */
export function findEaById(eaId: string): ManagedEa | null {
  return loadAdminState().eas.find((ea) => ea.id === eaId) ?? null;
}

/** Activated EA for the current access session, if any. */
export function loadActivatedEa(): ManagedEa | null {
  const session = loadAccessSession();
  if (!session.activatedAt || !session.eaId) return null;
  if (session.eaSnapshot && session.eaSnapshot.id === session.eaId) {
    return session.eaSnapshot;
  }
  return findEaById(session.eaId);
}

/** Subscribe to access session changes (same-tab event + cross-tab storage). */
export function subscribeAccessStore(onChange: () => void) {
  if (typeof window === "undefined") return () => {};
  function onStorage(event: StorageEvent) {
    if (event.key === ACCESS_STORAGE_KEY || event.key === null) {
      onChange();
    }
  }
  window.addEventListener("storage", onStorage);
  window.addEventListener("lumoedge-access-changed", onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("lumoedge-access-changed", onChange);
  };
}

/** Client snapshot for useSyncExternalStore — JSON EA or "" when none. */
export function getActivatedEaSnapshot(): string {
  const ea = loadActivatedEa();
  return ea ? JSON.stringify(ea) : "";
}

/** SSR/hydration pending sentinel — never treat as logged-in console. */
export function getActivatedEaServerSnapshot(): string {
  return "__pending__";
}
