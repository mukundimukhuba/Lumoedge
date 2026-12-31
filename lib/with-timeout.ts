import {
  SERVICE_UNAVAILABLE_MESSAGE,
  isRestrictedBackendMessage,
  toPublicErrorMessage,
} from "@/lib/public-error";

/** Fail closed when upstream Auth/DB stalls instead of hanging the UI forever. */

export class TimeoutError extends Error {
  constructor(message = "Request timed out") {
    super(message);
    this.name = "TimeoutError";
  }
}

export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label = "Request",
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new TimeoutError(`${label} timed out after ${ms}ms`));
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  }) as Promise<T>;
}

/** Browser/server fetch helper that always aborts after `ms`. */
export function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  ms: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  const merged: RequestInit = {
    ...init,
    signal: init?.signal ?? controller.signal,
  };
  return fetch(input, merged).finally(() => clearTimeout(timer));
}

/**
 * Supabase/Cloudflare sometimes returns HTML 5xx pages as `error.message`.
 * Keep API JSON readable for the portal UI.
 */
export function sanitizeUpstreamError(message: string, fallback: string): string {
  const trimmed = message.trim();
  if (!trimmed) return fallback;
  if (isRestrictedBackendMessage(trimmed)) {
    return SERVICE_UNAVAILABLE_MESSAGE;
  }
  const publicMessage = toPublicErrorMessage(trimmed, fallback);
  if (publicMessage === SERVICE_UNAVAILABLE_MESSAGE) {
    return SERVICE_UNAVAILABLE_MESSAGE;
  }
  if (
    /<!DOCTYPE|<html|SSL handshake failed|Error code 5\d\d|Web server is down/i.test(
      trimmed,
    )
  ) {
    return fallback;
  }
  if (trimmed.length > 240) {
    return `${trimmed.slice(0, 240)}…`;
  }
  return trimmed;
}
