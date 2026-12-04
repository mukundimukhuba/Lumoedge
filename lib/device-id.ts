const DEVICE_STORAGE_KEY = "lumoedge.device.v1";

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

/** Stable per-browser device id (localStorage). Used for one-email-one-device. */
export function getOrCreateDeviceId(): string {
  if (typeof window === "undefined") return "";
  try {
    const existing = window.localStorage.getItem(DEVICE_STORAGE_KEY)?.trim();
    if (existing && existing.length >= 8) return existing;
    const next = randomId();
    window.localStorage.setItem(DEVICE_STORAGE_KEY, next);
    return next;
  } catch {
    return randomId();
  }
}
