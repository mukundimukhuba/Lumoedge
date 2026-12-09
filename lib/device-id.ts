const DEVICE_STORAGE_KEY = "lumoedge.device.v1";

/** Tab-lifetime fallback when localStorage/sessionStorage are unavailable. */
let memoryDeviceId: string | null = null;

function randomId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return `dev_${crypto.randomUUID().replace(/-/g, "")}`;
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return `dev_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function readStoredId(storage: Storage): string | null {
  try {
    const existing = storage.getItem(DEVICE_STORAGE_KEY)?.trim();
    if (existing && existing.length >= 8) return existing;
  } catch {
    // private mode / blocked storage
  }
  return null;
}

function writeStoredId(storage: Storage, id: string): boolean {
  try {
    storage.setItem(DEVICE_STORAGE_KEY, id);
    return true;
  } catch {
    return false;
  }
}

/**
 * Stable per-browser device id (localStorage, then sessionStorage, then
 * in-memory for this tab). Used for one-email-one-device.
 *
 * Never return a fresh random id on every call when storage writes fail —
 * that falsely looks like a second device and triggers DEVICE_MISMATCH.
 */
export function getOrCreateDeviceId(): string {
  if (typeof window === "undefined") return "";

  const fromLocal = readStoredId(window.localStorage);
  if (fromLocal) {
    memoryDeviceId = fromLocal;
    return fromLocal;
  }

  const fromSession = readStoredId(window.sessionStorage);
  if (fromSession) {
    memoryDeviceId = fromSession;
    // Promote when localStorage becomes writable.
    writeStoredId(window.localStorage, fromSession);
    return fromSession;
  }

  if (memoryDeviceId && memoryDeviceId.length >= 8) {
    return memoryDeviceId;
  }

  const next = randomId();
  memoryDeviceId = next;
  if (!writeStoredId(window.localStorage, next)) {
    writeStoredId(window.sessionStorage, next);
  }
  return next;
}

/**
 * Drop the local device id after REMOVE/logout.
 * `le_device_bindings` stays until superadmin Reactivate email — the next
 * getOrCreateDeviceId() looks like a new device and gets DEVICE_MISMATCH.
 */
export function invalidateLocalDeviceId(): void {
  if (typeof window === "undefined") return;
  memoryDeviceId = null;
  try {
    window.localStorage.removeItem(DEVICE_STORAGE_KEY);
  } catch {
    // ignore quota / private-mode failures
  }
  try {
    window.sessionStorage.removeItem(DEVICE_STORAGE_KEY);
  } catch {
    // ignore
  }
}
