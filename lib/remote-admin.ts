import { adminAuthHeaders } from "@/lib/admin-session";
import type { AdminActor } from "@/lib/admin-scope";
import type {
  AdminState,
  BrokerConnection,
  CalendarEvent,
  LicenseKey,
  ManagedEa,
  Mentor,
  Subscriber,
  TradePush,
} from "@/lib/admin-store";
import { toPublicErrorMessage } from "@/lib/public-error";
import { fetchWithTimeout } from "@/lib/with-timeout";

export type BackendMode = "supabase" | "local" | "unknown";

/** Portal auth must fail fast — never leave CREATING… / SIGNING IN… forever. */
const AUTH_FETCH_MS = 15_000;
/** Lightweight session probe (Auth-first, no AdminState). */
const ADMIN_SESSION_FETCH_MS = 8_000;
/** Admin state boot must never leave Loading admin… forever (mobile Safari). */
const ADMIN_STATE_FETCH_MS = 12_000;
/** One retry after a short pause when state load times out / flakes. */
const ADMIN_STATE_RETRY_MS = 400;

async function parseJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

function authAbortMessage(error: unknown): string {
  if (error instanceof Error && error.name === "AbortError") {
    return "Request timed out. Check your connection and try again.";
  }
  return toPublicErrorMessage(
    error instanceof Error ? error.message : "Network error",
    "Network error",
  );
}

function publicRemoteError(error: string | undefined, fallback: string) {
  return toPublicErrorMessage(error ?? fallback, fallback);
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Auth-first: verify signed session without loading AdminState. */
export async function remoteProbeAdminSession(): Promise<{
  ok: boolean;
  backend: BackendMode;
  session?: AdminActor;
  error?: string;
  unauthorized?: boolean;
}> {
  try {
    const response = await fetchWithTimeout(
      "/api/admin/session",
      {
        cache: "no-store",
        headers: adminAuthHeaders(),
      },
      ADMIN_SESSION_FETCH_MS,
    );
    const payload = await parseJson<{
      ok: boolean;
      backend?: BackendMode;
      session?: AdminActor;
      error?: string;
    }>(response);
    if (!response.ok || !payload.ok || !payload.session) {
      return {
        ok: false,
        backend: payload.backend ?? "unknown",
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
        unauthorized:
          response.status === 401 ||
          response.status === 403 ||
          response.status === 503,
      };
    }
    return {
      ok: true,
      backend: "supabase",
      session: payload.session,
    };
  } catch (error) {
    return {
      ok: false,
      backend: "unknown",
      error: authAbortMessage(error),
      unauthorized: error instanceof Error && error.name === "AbortError",
    };
  }
}

async function loadAdminStateOnce(): Promise<{
  ok: boolean;
  backend: BackendMode;
  state?: AdminState;
  session?: AdminActor;
  error?: string;
  unauthorized?: boolean;
}> {
  try {
    const response = await fetchWithTimeout(
      "/api/admin/state",
      {
        cache: "no-store",
        headers: adminAuthHeaders(),
      },
      ADMIN_STATE_FETCH_MS,
    );
    const payload = await parseJson<{
      ok: boolean;
      backend?: BackendMode;
      state?: AdminState;
      session?: AdminActor;
      error?: string;
    }>(response);
    if (!response.ok || !payload.ok || !payload.state) {
      return {
        ok: false,
        backend: payload.backend ?? "unknown",
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
        unauthorized:
          response.status === 401 ||
          response.status === 403 ||
          response.status === 503,
      };
    }
    return {
      ok: true,
      backend: "supabase",
      state: payload.state,
      session: payload.session,
    };
  } catch (error) {
    return {
      ok: false,
      backend: "unknown",
      error: authAbortMessage(error),
      // Treat abort/timeout as auth failure so UI falls back to Portal login.
      unauthorized: error instanceof Error && error.name === "AbortError",
    };
  }
}

function shouldRetryAdminStateLoad(result: {
  ok: boolean;
  error?: string;
  unauthorized?: boolean;
}) {
  if (result.ok) return false;
  const error = result.error ?? "";
  // Never retry definitive auth / config failures.
  if (
    /UNAUTHORIZED|FORBIDDEN|ADMIN_API_SECRET|SUPABASE_NOT_CONFIGURED|MENTOR_/i.test(
      error,
    )
  ) {
    return false;
  }
  // Retry timeout / abort / transient network once.
  return /timed out|abort|network|HTTP 5\d\d|failed/i.test(error) || !error;
}

export async function remoteLoadAdminState(): Promise<{
  ok: boolean;
  backend: BackendMode;
  state?: AdminState;
  session?: AdminActor;
  error?: string;
  unauthorized?: boolean;
}> {
  const first = await loadAdminStateOnce();
  if (first.ok || !shouldRetryAdminStateLoad(first)) return first;
  await sleep(ADMIN_STATE_RETRY_MS);
  return loadAdminStateOnce();
}

export async function remoteSaveAdminState(
  state: AdminState,
): Promise<{
  ok: boolean;
  state?: AdminState;
  session?: AdminActor;
  error?: string;
}> {
  try {
    const response = await fetch("/api/admin/state", {
      method: "PUT",
      headers: adminAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ state }),
    });
    const payload = await parseJson<{
      ok: boolean;
      state?: AdminState;
      session?: AdminActor;
      error?: string;
    }>(response);
    if (!response.ok || !payload.ok || !payload.state) {
      return {
        ok: false,
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
      };
    }
    return { ok: true, state: payload.state, session: payload.session };
  } catch (error) {
    return {
      ok: false,
      error: publicRemoteError(
        error instanceof Error ? error.message : "Network error",
        "Network error",
      ),
    };
  }
}

export async function remoteUpsertEa(
  ea: ManagedEa,
): Promise<{ ok: boolean; ea?: ManagedEa; error?: string }> {
  try {
    const response = await fetch("/api/admin/eas", {
      method: "PUT",
      headers: adminAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ ea }),
    });
    const payload = await parseJson<{
      ok: boolean;
      ea?: ManagedEa;
      error?: string;
    }>(response);
    if (!response.ok || !payload.ok || !payload.ea) {
      return {
        ok: false,
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
      };
    }
    return { ok: true, ea: payload.ea };
  } catch (error) {
    return {
      ok: false,
      error: publicRemoteError(
        error instanceof Error ? error.message : "Network error",
        "Network error",
      ),
    };
  }
}

/** Full EA including image_data_url (admin list may clip oversized images). */
export async function remoteAdminFindEa(
  eaId: string,
): Promise<{ ok: boolean; ea?: ManagedEa | null; error?: string }> {
  try {
    const response = await fetch(
      `/api/admin/eas?id=${encodeURIComponent(eaId)}`,
      {
        cache: "no-store",
        headers: adminAuthHeaders(),
      },
    );
    const payload = await parseJson<{
      ok: boolean;
      ea?: ManagedEa | null;
      error?: string;
    }>(response);
    if (!response.ok || !payload.ok) {
      return {
        ok: false,
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
      };
    }
    return { ok: true, ea: payload.ea ?? null };
  } catch (error) {
    return {
      ok: false,
      error: publicRemoteError(
        error instanceof Error ? error.message : "Network error",
        "Network error",
      ),
    };
  }
}

export async function remoteClaimDevice(input: {
  email: string;
  deviceId: string;
  licenseKeyId?: string | null;
  mode?: "claim" | "check";
}): Promise<{ ok: boolean; error?: string; message?: string }> {
  try {
    const response = await fetch("/api/access/device", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const payload = await parseJson<{
      ok: boolean;
      error?: string;
      message?: string;
    }>(response);
    if (!response.ok || !payload.ok) {
      return {
        ok: false,
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
        message: payload.message,
      };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: publicRemoteError(
        error instanceof Error ? error.message : "Network error",
        "Network error",
      ),
    };
  }
}

export async function remoteActivateLicense(input: {
  email: string;
  deviceId: string;
  /** Full license code (paste path). */
  code?: string;
  /** Listed matched-key id — server resolves full code for that email. */
  keyId?: string;
}): Promise<{
  ok: boolean;
  key?: LicenseKey;
  ea?: ManagedEa | null;
  error?: string;
  message?: string;
}> {
  try {
    const payloadBody: {
      email: string;
      deviceId: string;
      code?: string;
      keyId?: string;
    } = {
      email: input.email,
      deviceId: input.deviceId,
    };
    // Listed activate must send keyId only — never a redacted/empty code.
    if (input.keyId?.trim()) {
      payloadBody.keyId = input.keyId.trim();
    } else if (input.code?.trim()) {
      payloadBody.code = input.code.trim();
    }
    const response = await fetch("/api/access/activate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payloadBody),
    });
    const payload = await parseJson<{
      ok: boolean;
      key?: LicenseKey;
      ea?: ManagedEa | null;
      error?: string;
      message?: string;
    }>(response);
    if (!response.ok || !payload.ok || !payload.key) {
      return {
        ok: false,
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
        message: payload.message,
      };
    }
    return { ok: true, key: payload.key, ea: payload.ea ?? null };
  } catch (error) {
    return {
      ok: false,
      error: publicRemoteError(
        error instanceof Error ? error.message : "Network error",
        "Network error",
      ),
    };
  }
}

export async function remoteSignUp(input: {
  name: string;
  email: string;
  contact: string;
  password: string;
}): Promise<{ ok: boolean; mentor?: Mentor; error?: string }> {
  try {
    const response = await fetchWithTimeout(
      "/api/auth/signup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
      AUTH_FETCH_MS,
    );
    const payload = await parseJson<{
      ok: boolean;
      mentor?: Mentor;
      error?: string;
    }>(response);
    if (!response.ok || !payload.ok || !payload.mentor) {
      return {
        ok: false,
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
      };
    }
    return { ok: true, mentor: payload.mentor };
  } catch (error) {
    return {
      ok: false,
      error: authAbortMessage(error),
    };
  }
}

export async function remoteForgotPassword(email: string): Promise<{
  ok: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const response = await fetchWithTimeout(
      "/api/auth/forgot-password",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      },
      AUTH_FETCH_MS,
    );
    const payload = await parseJson<{
      ok: boolean;
      message?: string;
      error?: string;
    }>(response);
    if (!response.ok || !payload.ok) {
      return {
        ok: false,
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
      };
    }
    return { ok: true, message: payload.message };
  } catch (error) {
    return {
      ok: false,
      error: authAbortMessage(error),
    };
  }
}

export async function remoteFindMentor(
  email: string,
): Promise<{ ok: boolean; mentor: Mentor | null; error?: string }> {
  try {
    const response = await fetch(
      `/api/access/mentor-status?email=${encodeURIComponent(email)}`,
      { cache: "no-store" },
    );
    const payload = await parseJson<{
      ok: boolean;
      mentor?: Mentor | null;
      error?: string;
    }>(response);
    if (!response.ok || !payload.ok) {
      return {
        ok: false,
        mentor: null,
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
      };
    }
    return { ok: true, mentor: payload.mentor ?? null };
  } catch (error) {
    return {
      ok: false,
      mentor: null,
      error: publicRemoteError(
        error instanceof Error ? error.message : "Network error",
        "Network error",
      ),
    };
  }
}

export async function remoteUpdateMentorStatus(input: {
  id: string;
  status: Mentor["status"];
}): Promise<{
  ok: boolean;
  mentor?: Mentor;
  subscriber?: Subscriber | null;
  error?: string;
}> {
  try {
    const response = await fetch("/api/admin/mentors", {
      method: "PATCH",
      headers: adminAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(input),
    });
    const payload = await parseJson<{
      ok: boolean;
      mentor?: Mentor;
      subscriber?: Subscriber | null;
      error?: string;
    }>(response);
    if (!response.ok || !payload.ok || !payload.mentor) {
      return {
        ok: false,
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
      };
    }
    return {
      ok: true,
      mentor: payload.mentor,
      subscriber: payload.subscriber ?? null,
    };
  } catch (error) {
    return {
      ok: false,
      error: publicRemoteError(
        error instanceof Error ? error.message : "Network error",
        "Network error",
      ),
    };
  }
}

export async function remoteApproveAllPendingMentors(): Promise<{
  ok: boolean;
  approved?: number;
  mentors?: Mentor[];
  subscribers?: Subscriber[];
  error?: string;
}> {
  try {
    const response = await fetch("/api/admin/mentors", {
      method: "PATCH",
      headers: adminAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ approveAll: true }),
    });
    const payload = await parseJson<{
      ok: boolean;
      approved?: number;
      mentors?: Mentor[];
      subscribers?: Subscriber[];
      error?: string;
    }>(response);
    if (!response.ok || !payload.ok) {
      return {
        ok: false,
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
      };
    }
    return {
      ok: true,
      approved: payload.approved ?? 0,
      mentors: payload.mentors ?? [],
      subscribers: payload.subscribers ?? [],
    };
  } catch (error) {
    return {
      ok: false,
      error: publicRemoteError(
        error instanceof Error ? error.message : "Network error",
        "Network error",
      ),
    };
  }
}

export async function remoteUpsertAccessRequest(input: {
  name: string;
  email: string;
}): Promise<{ ok: boolean; subscriber?: Subscriber; error?: string }> {
  try {
    const response = await fetch("/api/access/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const payload = await parseJson<{
      ok: boolean;
      subscriber?: Subscriber;
      error?: string;
    }>(response);
    if (!response.ok || !payload.ok || !payload.subscriber) {
      return {
        ok: false,
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
      };
    }
    return { ok: true, subscriber: payload.subscriber };
  } catch (error) {
    return {
      ok: false,
      error: publicRemoteError(
        error instanceof Error ? error.message : "Network error",
        "Network error",
      ),
    };
  }
}

export async function remoteFindSubscriber(
  email: string,
): Promise<{
  ok: boolean;
  subscriber: Subscriber | null;
  error?: string;
}> {
  try {
    const response = await fetch(
      `/api/access/status?email=${encodeURIComponent(email)}`,
      { cache: "no-store" },
    );
    const payload = await parseJson<{
      ok: boolean;
      subscriber?: Subscriber | null;
      error?: string;
    }>(response);
    if (!response.ok || !payload.ok) {
      return {
        ok: false,
        subscriber: null,
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
      };
    }
    return { ok: true, subscriber: payload.subscriber ?? null };
  } catch (error) {
    return {
      ok: false,
      subscriber: null,
      error: publicRemoteError(
        error instanceof Error ? error.message : "Network error",
        "Network error",
      ),
    };
  }
}

export async function remoteUpdateSubscriberStatus(input: {
  id: string;
  status: Subscriber["status"];
}): Promise<{ ok: boolean; subscriber?: Subscriber; error?: string }> {
  try {
    const response = await fetch("/api/admin/subscribers", {
      method: "PATCH",
      headers: adminAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(input),
    });
    const payload = await parseJson<{
      ok: boolean;
      subscriber?: Subscriber;
      error?: string;
    }>(response);
    if (!response.ok || !payload.ok || !payload.subscriber) {
      return {
        ok: false,
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
      };
    }
    return { ok: true, subscriber: payload.subscriber };
  } catch (error) {
    return {
      ok: false,
      error: publicRemoteError(
        error instanceof Error ? error.message : "Network error",
        "Network error",
      ),
    };
  }
}

export async function remoteDeleteSubscriber(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const response = await fetch("/api/admin/subscribers", {
      method: "DELETE",
      headers: adminAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ id }),
    });
    const payload = await parseJson<{ ok: boolean; error?: string }>(response);
    if (!response.ok || !payload.ok) {
      return {
        ok: false,
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
      };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: publicRemoteError(
        error instanceof Error ? error.message : "Network error",
        "Network error",
      ),
    };
  }
}

export async function remoteClearSubscribers(): Promise<{
  ok: boolean;
  removed?: number;
  error?: string;
}> {
  try {
    const response = await fetch("/api/admin/subscribers?all=1", {
      method: "DELETE",
      headers: adminAuthHeaders(),
    });
    const payload = await parseJson<{
      ok: boolean;
      removed?: number;
      error?: string;
    }>(response);
    if (!response.ok || !payload.ok) {
      return {
        ok: false,
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
      };
    }
    return { ok: true, removed: payload.removed ?? 0 };
  } catch (error) {
    return {
      ok: false,
      error: publicRemoteError(
        error instanceof Error ? error.message : "Network error",
        "Network error",
      ),
    };
  }
}

/** Superadmin-only: clear one-device bind so email can Activate EA elsewhere. */
export async function remoteReactivateEmail(email: string): Promise<{
  ok: boolean;
  cleared?: boolean;
  message?: string;
  previous?: {
    email: string;
    deviceId: string;
    boundAt: string;
    licenseKeyId: string | null;
  } | null;
  error?: string;
  forbidden?: boolean;
}> {
  try {
    const response = await fetch("/api/admin/reactivate-email", {
      method: "POST",
      headers: adminAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ email }),
    });
    const payload = await parseJson<{
      ok: boolean;
      cleared?: boolean;
      message?: string;
      previous?: {
        email: string;
        deviceId: string;
        boundAt: string;
        licenseKeyId: string | null;
      } | null;
      error?: string;
    }>(response);
    if (!response.ok || !payload.ok) {
      return {
        ok: false,
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
        forbidden: response.status === 403,
      };
    }
    return {
      ok: true,
      cleared: payload.cleared ?? false,
      message: payload.message,
      previous: payload.previous ?? null,
    };
  } catch (error) {
    return {
      ok: false,
      error: publicRemoteError(
        error instanceof Error ? error.message : "Network error",
        "Network error",
      ),
    };
  }
}

export async function remoteKeysForEmail(email: string): Promise<
  { key: LicenseKey; eaName: string; ea: ManagedEa | null }[]
> {
  const response = await fetch(
    `/api/access/licenses?email=${encodeURIComponent(email)}`,
    { cache: "no-store" },
  );
  const payload = await parseJson<{
    ok: boolean;
    matched?: { key: LicenseKey; eaName: string; ea: ManagedEa | null }[];
  }>(response);
  if (!response.ok || !payload.ok) return [];
  return payload.matched ?? [];
}

/** Self-serve Unlimited Bull key (approved + subscription only). */
export async function remoteGenerateUnlimitedBullKey(email: string): Promise<{
  ok: boolean;
  reused?: boolean;
  key?: LicenseKey;
  eaName?: string;
  ea?: ManagedEa | null;
  error?: string;
  message?: string;
}> {
  try {
    const response = await fetch("/api/access/generate-key", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const payload = await parseJson<{
      ok: boolean;
      reused?: boolean;
      key?: LicenseKey;
      eaName?: string;
      ea?: ManagedEa | null;
      error?: string;
      message?: string;
    }>(response);
    if (!response.ok || !payload.ok || !payload.key) {
      return {
        ok: false,
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
        message: payload.message,
      };
    }
    return {
      ok: true,
      reused: payload.reused,
      key: payload.key,
      eaName: payload.eaName,
      ea: payload.ea ?? null,
    };
  } catch (error) {
    return {
      ok: false,
      error: publicRemoteError(
        error instanceof Error ? error.message : "Network error",
        "Network error",
      ),
    };
  }
}

export async function remoteKeyByCode(code: string): Promise<{
  ok: boolean;
  key: LicenseKey | null;
  ea: ManagedEa | null;
  error?: string;
}> {
  try {
    const response = await fetch(
      `/api/access/licenses?code=${encodeURIComponent(code)}`,
      { cache: "no-store" },
    );
    const payload = await parseJson<{
      ok: boolean;
      key?: LicenseKey | null;
      ea?: ManagedEa | null;
      error?: string;
    }>(response);
    if (!response.ok || !payload.ok) {
      return {
        ok: false,
        key: null,
        ea: null,
        error: publicRemoteError(payload.error, `HTTP ${response.status}`),
      };
    }
    return { ok: true, key: payload.key ?? null, ea: payload.ea ?? null };
  } catch (error) {
    return {
      ok: false,
      key: null,
      ea: null,
      error: publicRemoteError(
        error instanceof Error ? error.message : "Network error",
        "Network error",
      ),
    };
  }
}

export async function remoteFindEa(eaId: string): Promise<ManagedEa | null> {
  const response = await fetch(
    `/api/access/ea?id=${encodeURIComponent(eaId)}`,
    { cache: "no-store" },
  );
  const payload = await parseJson<{ ok: boolean; ea?: ManagedEa | null }>(
    response,
  );
  if (!response.ok || !payload.ok) return null;
  return payload.ea ?? null;
}

export async function remoteFetchCalendar(): Promise<CalendarEvent[]> {
  const response = await fetch("/api/console/calendar", { cache: "no-store" });
  const payload = await parseJson<{
    ok: boolean;
    events?: CalendarEvent[];
  }>(response);
  if (!response.ok || !payload.ok) return [];
  return payload.events ?? [];
}

export async function remoteMarkCalendarFlashed(ids: string[]) {
  await fetch("/api/console/calendar", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  }).catch(() => undefined);
}

export async function remotePendingTrade(): Promise<{
  trade: TradePush;
  eaName: string;
} | null> {
  const response = await fetch("/api/console/trade-push", {
    cache: "no-store",
  });
  const payload = await parseJson<{
    ok: boolean;
    pending?: { trade: TradePush; eaName: string } | null;
  }>(response);
  if (!response.ok || !payload.ok) return null;
  return payload.pending ?? null;
}

export async function remoteDismissTrade(id: string) {
  await fetch("/api/console/trade-push", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, dismissed: true }),
  }).catch(() => undefined);
}

export async function remoteRecordBroker(connection: BrokerConnection) {
  await fetch("/api/console/broker-connection", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ connection }),
  }).catch(() => undefined);
}

export async function remoteRemoveBroker(input: {
  login: string;
  server: string;
}) {
  await fetch("/api/console/broker-connection", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  }).catch(() => undefined);
}
