"use client";

import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { normalizeEmail } from "@/lib/access-store";
import {
  clearAdminSecret,
  loadAdminProfile,
  loadAdminSecret,
  saveAdminProfile,
  saveAdminSecret,
} from "@/lib/admin-session";
import {
  easForActor,
  licenseKeysForActor,
  mentorIdForNewLicenseKey,
  type AdminActor,
  type EaVisibilityMode,
} from "@/lib/admin-scope";
import {
  EA_SYMBOL_OPTIONS,
  hasSubscriptionAccess,
  latestApprovedSubscriber,
  newCalendarEvent,
  newEa,
  newLicenseKey,
  newTradePush,
  saveAdminState,
  type AdminState,
  type LicenseKey,
  type ManagedEa,
  type MentorStatus,
  type SubscriberStatus,
} from "@/lib/admin-store";
import { compressEaImageFile } from "@/lib/ea-image";
import { toPublicErrorMessage } from "@/lib/public-error";
import {
  remoteAdminFindEa,
  remoteApproveAllPendingMentors,
  remoteClearSubscribers,
  remoteDeleteSubscriber,
  remoteFindSubscriber,
  remoteForgotPassword,
  remoteLoadAdminState,
  remoteProbeAdminSession,
  remoteReactivateEmail,
  remoteSaveAdminState,
  remoteSignUp,
  remoteUpdateMentorStatus,
  remoteUpdateSubscriberStatus,
  remoteUpsertEa,
  type BackendMode,
} from "@/lib/remote-admin";
import { fetchWithTimeout } from "@/lib/with-timeout";

type NavId =
  | "dashboard"
  | "mentors"
  | "subscription"
  | "reactivate-email"
  | "top-mentors"
  | "manage-eas"
  | "license-keys"
  | "settings"
  | "self-hosting"
  | "add-signal";

type NavItem = {
  id: NavId;
  label: string;
  roles: Array<AdminActor["role"]>;
  comingSoonFor?: Array<AdminActor["role"]>;
};

const NAV: NavItem[] = [
  { id: "dashboard", label: "Dashboard", roles: ["superadmin", "mentor"] },
  { id: "mentors", label: "Mentors", roles: ["superadmin"] },
  { id: "subscription", label: "Subscription", roles: ["superadmin"] },
  {
    id: "reactivate-email",
    label: "Reactivate email",
    roles: ["superadmin"],
  },
  { id: "top-mentors", label: "Top mentors", roles: ["superadmin"] },
  { id: "manage-eas", label: "Manage EAs", roles: ["superadmin", "mentor"] },
  {
    id: "license-keys",
    label: "License keys",
    roles: ["superadmin", "mentor"],
  },
  { id: "settings", label: "Settings", roles: ["superadmin"] },
  {
    id: "self-hosting",
    label: "Self hosting",
    roles: ["superadmin", "mentor"],
    comingSoonFor: ["mentor"],
  },
  {
    id: "add-signal",
    label: "Add signal direction",
    roles: ["superadmin", "mentor"],
    comingSoonFor: ["mentor"],
  },
];

function authErrorMessage(error: string | undefined) {
  if (error === "ADMIN_API_SECRET_NOT_CONFIGURED") {
    return "Admin access is not configured on this host yet. Ask the operator to finish setup.";
  }
  if (error === "MENTOR_PENDING") {
    return "Your Mentors registration is still pending approval.";
  }
  if (error === "MENTOR_DECLINED") {
    return "Your Mentors registration was declined.";
  }
  if (error === "UNAUTHORIZED" || error === "FORBIDDEN") {
    return "Admin session rejected. Sign in again.";
  }
  if (
    error &&
    (/timed out/i.test(error) || /abort/i.test(error) || error === "AbortError")
  ) {
    return "Admin load timed out. Sign in again.";
  }
  return toPublicErrorMessage(
    error,
    "Could not load admin state. Local fallback is disabled.",
  );
}

/** Hard ceiling so Loading admin… / Checking portal session… never sticks forever.
 *  Auth probe is ≤8s; state load ≤12s (+ one short retry). Keep headroom below
 *  mobile Safari silent-kill / user patience without unbounded spinner. */
const ADMIN_BOOT_FAILSAFE_MS = 16_000;

function useAdminState(unlocked: boolean) {
  const [state, setState] = useState<AdminState | null>(null);
  const [session, setSession] = useState<AdminActor | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [backend, setBackend] = useState<BackendMode>("unknown");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const backendRef = useRef<BackendMode>("unknown");

  useEffect(() => {
    if (!unlocked) {
      setHydrated(false);
      setState(null);
      setSession(null);
      setAuthError(null);
      backendRef.current = "unknown";
      setBackend("unknown");
      return;
    }
    let cancelled = false;
    setHydrated(false);
    const timer = window.setTimeout(() => {
      void (async () => {
        const remote = await remoteLoadAdminState();
        if (cancelled) return;
        if (remote.ok && remote.state) {
          backendRef.current = "supabase";
          setBackend("supabase");
          setState(remote.state);
          if (remote.session) {
            setSession(remote.session);
            saveAdminProfile(remote.session);
          } else {
            setSession(loadAdminProfile());
          }
          setAuthError(null);
          // Mirror for same-tab local listeners during migration.
          saveAdminState(remote.state);
        } else if (remote.unauthorized) {
          backendRef.current = "unknown";
          setBackend("unknown");
          setState(null);
          setSession(null);
          setAuthError(authErrorMessage(remote.error));
        } else {
          // Do not fall open to localStorage admin — that was a free-access path.
          backendRef.current = "unknown";
          setBackend("unknown");
          setState(null);
          setSession(null);
          setAuthError(authErrorMessage(remote.error));
        }
        setHydrated(true);
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [unlocked]);

  function update(mutator: (current: AdminState) => AdminState) {
    setState((current) => {
      if (!current) return current;
      const previous = current;
      const next = mutator(current);
      saveAdminState(next);
      if (backendRef.current === "supabase") {
        void remoteSaveAdminState(next).then((result) => {
          if (!result.ok) {
            setSaveError(result.error ?? "Save failed");
            // Roll back optimistic license/state mutations on server reject
            // (e.g. LICENSE_HOLDER_NOT_APPROVED).
            setState(previous);
            saveAdminState(previous);
            return;
          }
          setSaveError(null);
          if (result.state) {
            setState(result.state);
            saveAdminState(result.state);
          }
        });
      }
      return next;
    });
  }

  function patchLocalSubscribers(
    mutator: (subscribers: AdminState["subscribers"]) => AdminState["subscribers"],
  ) {
    setState((current) => {
      if (!current) return current;
      const next = { ...current, subscribers: mutator(current.subscribers) };
      saveAdminState(next);
      return next;
    });
  }

  function patchLocalAdmin(
    mutator: (current: AdminState) => AdminState,
  ) {
    setState((current) => {
      if (!current) return current;
      const next = mutator(current);
      saveAdminState(next);
      return next;
    });
  }

  return {
    state,
    session,
    setSession,
    hydrated,
    update,
    backend,
    saveError,
    setSaveError,
    patchLocalSubscribers,
    patchLocalAdmin,
    authError,
  };
}

function StatCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: number | string;
  hint?: string;
}) {
  return (
    <div className="border border-line bg-ink-elevated px-4 py-5">
      <p className="text-[0.65rem] font-semibold tracking-[0.16em] text-fog uppercase">
        {label}
      </p>
      <p className="mt-3 font-display text-3xl font-semibold text-ivory">
        {value}
      </p>
      {hint ? <p className="mt-2 text-xs text-fog">{hint}</p> : null}
    </div>
  );
}

function MentorStatusBadge({ status }: { status: MentorStatus }) {
  const styles =
    status === "approved"
      ? "bg-edge/15 text-edge"
      : status === "declined"
        ? "bg-signal/15 text-signal"
        : "bg-white/5 text-mist";
  return (
    <span
      className={`rounded-full px-2.5 py-0.5 text-[0.62rem] font-semibold tracking-[0.12em] uppercase ${styles}`}
    >
      {status}
    </span>
  );
}

function DashboardPanel({
  state,
  backend,
  role,
}: {
  state: AdminState;
  backend: BackendMode;
  role: AdminActor["role"];
}) {
  const activeKeys = state.licenseKeys.filter((key) => key.status === "active")
    .length;
  const isMentor = role === "mentor";
  return (
    <div>
      <h1 className="font-display text-2xl font-semibold tracking-tight text-ivory sm:text-3xl">
        Dashboard
      </h1>
      <p className="mt-2 text-sm text-fog">
        {isMentor ? "Your license keys and EAs" : "Admin overview"}
      </p>
      <div
        className={`mt-6 grid gap-3 ${isMentor ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}
      >
        <StatCard
          label="License keys generated"
          value={activeKeys}
          hint="Active keys only"
        />
        <StatCard
          label="EAs available"
          value={state.eas.length}
          hint="Managed robots"
        />
        {isMentor ? null : (
          <StatCard
            label="Subscribers"
            value={
              state.subscribers.filter((subscriber) =>
                hasSubscriptionAccess(subscriber),
              ).length
            }
            hint="Approved app access"
          />
        )}
      </div>
    </div>
  );
}

function ComingSoonPanel({ title }: { title: string }) {
  return (
    <div>
      <h1 className="font-display text-2xl font-semibold tracking-tight text-ivory">
        {title}
      </h1>
      <p className="mt-6 border border-line bg-ink-elevated px-4 py-8 text-center text-sm text-fog">
        Coming soon
      </p>
    </div>
  );
}

function matchesQuery(query: string, ...parts: Array<string | null | undefined>) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return parts.some((part) => (part ?? "").toLowerCase().includes(needle));
}

function MentorsPanel({
  state,
  onStatus,
  onApproveAll,
  busy,
}: {
  state: AdminState;
  onStatus: (id: string, status: MentorStatus) => void;
  onApproveAll: () => void;
  busy: boolean;
}) {
  const [filter, setFilter] = useState<MentorStatus | "all">("all");
  const [query, setQuery] = useState("");
  const pendingCount = state.mentors.filter(
    (mentor) => mentor.status === "pending",
  ).length;
  const rows = state.mentors.filter((mentor) => {
    if (filter !== "all" && mentor.status !== filter) return false;
    return matchesQuery(query, mentor.name, mentor.email, mentor.contact);
  });

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold tracking-tight text-ivory">
        Mentors
      </h1>
      <p className="mt-2 text-sm text-fog">
        Portal mentor accounts wait here — approve to let them sign into admin
        (Manage EAs / License keys). This does not approve Capepulse /
        Subscription app access; use Subscription for that.
      </p>
      <label className="mt-5 block">
        <span className="sr-only">Search mentors</span>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search name, email, or contact"
          className="w-full rounded-xl border border-line bg-ink-elevated px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
        />
      </label>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <p className="text-sm font-semibold text-edge">
          {pendingCount} pending · {state.mentors.length} total
        </p>
        <button
          type="button"
          disabled={busy || pendingCount === 0}
          onClick={() => {
            if (
              !window.confirm(
                `Approve all ${pendingCount} pending mentor portal account${pendingCount === 1 ? "" : "s"}? This does not approve Subscription / app access.`,
              )
            ) {
              return;
            }
            onApproveAll();
          }}
          className="rounded-full border border-edge/50 px-3 py-1.5 text-[0.65rem] font-semibold tracking-[0.1em] text-edge uppercase disabled:opacity-35"
        >
          Approve all
        </button>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {(["all", "pending", "approved", "declined"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`rounded-full px-3 py-1.5 text-[0.68rem] font-semibold tracking-[0.1em] uppercase ${
              filter === tab
                ? "bg-[linear-gradient(90deg,var(--cta-from),var(--cta-to))] text-ivory"
                : "border border-line text-fog hover:text-mist"
            }`}
          >
            {tab}
          </button>
        ))}
      </div>
      <ul className="mt-5 divide-y divide-line border-y border-line">
        {rows.length === 0 ? (
          <li className="py-6 text-sm text-fog">No mentors in this filter.</li>
        ) : (
          rows.map((mentor) => (
            <li
              key={mentor.id}
              className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-ivory">{mentor.name}</p>
                  <MentorStatusBadge status={mentor.status} />
                </div>
                <p className="mt-1 text-sm text-fog">{mentor.email}</p>
                {mentor.contact ? (
                  <p className="mt-1 text-sm text-mist">{mentor.contact}</p>
                ) : null}
                <p className="mt-1 text-xs text-fog">
                  Registered{" "}
                  {new Date(mentor.registeredAt).toLocaleDateString("en-ZA")}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ["pending", "Pending"],
                    ["approved", "Approve"],
                    ["declined", "Decline"],
                  ] as const
                ).map(([status, label]) => (
                  <button
                    key={status}
                    type="button"
                    disabled={busy}
                    onClick={() => onStatus(mentor.id, status)}
                    className={`rounded-full border px-3 py-1.5 text-[0.65rem] font-semibold tracking-[0.1em] uppercase disabled:opacity-35 ${
                      mentor.status === status
                        ? "border-signal text-signal"
                        : "border-line text-mist hover:border-mist/50"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}

function SubscriptionPanel({
  state,
  onStatus,
  onRemove,
  onClearAll,
  busy,
}: {
  state: AdminState;
  onStatus: (id: string, status: SubscriberStatus) => void;
  onRemove: (id: string) => void;
  onClearAll: () => void;
  busy: boolean;
}) {
  const [filter, setFilter] = useState<SubscriberStatus | "all">("all");
  const [query, setQuery] = useState("");
  // Capepulse / app access only — never count paid_csv or null-source leftovers.
  const approvedCount = state.subscribers.filter((subscriber) =>
    hasSubscriptionAccess(subscriber),
  ).length;
  const rows = state.subscribers.filter((subscriber) => {
    if (filter !== "all" && subscriber.status !== filter) return false;
    const mentor = state.mentors.find((item) => item.id === subscriber.mentorId);
    return matchesQuery(
      query,
      subscriber.name,
      subscriber.email,
      mentor?.name,
    );
  });

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold tracking-tight text-ivory">
        Subscription
      </h1>
      <p className="mt-2 text-sm text-fog">
        People requesting or holding app access — approve, decline, remove, or
        reactivate.
      </p>
      <label className="mt-5 block">
        <span className="sr-only">Search subscriptions</span>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search name, email, or mentor"
          className="w-full rounded-xl border border-line bg-ink-elevated px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
        />
      </label>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <p className="text-sm font-semibold text-edge">
          {approvedCount} Subscription-approved · {state.subscribers.length}{" "}
          total
        </p>
        <button
          type="button"
          disabled={busy || state.subscribers.length === 0}
          onClick={() => {
            if (
              window.confirm(
                `Remove all ${state.subscribers.length} subscription rows?`,
              )
            ) {
              onClearAll();
            }
          }}
          className="rounded-full border border-signal/50 px-3 py-1.5 text-[0.65rem] font-semibold tracking-[0.1em] text-signal uppercase disabled:opacity-35"
        >
          Clear all
        </button>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {(["all", "pending", "approved", "declined"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`rounded-full px-3 py-1.5 text-[0.68rem] font-semibold tracking-[0.1em] uppercase ${
              filter === tab
                ? "bg-[linear-gradient(90deg,var(--cta-from),var(--cta-to))] text-ivory"
                : "border border-line text-fog hover:text-mist"
            }`}
          >
            {tab}
          </button>
        ))}
      </div>
      <ul className="mt-5 divide-y divide-line border-y border-line">
        {rows.length === 0 ? (
          <li className="py-6 text-sm text-fog">
            No subscriptions in this filter.
          </li>
        ) : (
          rows.map((subscriber) => {
            const mentor = state.mentors.find(
              (item) => item.id === subscriber.mentorId,
            );
            return (
              <li
                key={subscriber.id}
                className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-ivory">{subscriber.name}</p>
                    <MentorStatusBadge status={subscriber.status} />
                  </div>
                  <p className="mt-1 text-sm text-fog">{subscriber.email}</p>
                  <p className="mt-1 text-xs text-fog">
                    {subscriber.status === "approved"
                      ? "Approved"
                      : subscriber.status === "pending"
                        ? "Pending since"
                        : "Declined"}{" "}
                    {new Date(subscriber.approvedAt).toLocaleDateString("en-ZA")}
                    {mentor ? ` · mentor ${mentor.name}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onStatus(subscriber.id, "pending")}
                    className={`rounded-full border px-3 py-1.5 text-[0.65rem] font-semibold tracking-[0.1em] uppercase disabled:opacity-35 ${
                      subscriber.status === "pending"
                        ? "border-signal text-signal"
                        : "border-line text-mist hover:border-mist/50"
                    }`}
                  >
                    Pending
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onStatus(subscriber.id, "approved")}
                    className={`rounded-full border px-3 py-1.5 text-[0.65rem] font-semibold tracking-[0.1em] uppercase disabled:opacity-35 ${
                      subscriber.status === "approved"
                        ? "border-signal text-signal"
                        : "border-line text-mist hover:border-mist/50"
                    }`}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={busy || subscriber.status !== "declined"}
                    onClick={() => onStatus(subscriber.id, "approved")}
                    className={`rounded-full border px-3 py-1.5 text-[0.65rem] font-semibold tracking-[0.1em] uppercase disabled:opacity-35 ${
                      subscriber.status === "declined"
                        ? "border-edge text-edge"
                        : "border-line text-mist"
                    }`}
                  >
                    Reactivate
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onStatus(subscriber.id, "declined")}
                    className={`rounded-full border px-3 py-1.5 text-[0.65rem] font-semibold tracking-[0.1em] uppercase disabled:opacity-35 ${
                      subscriber.status === "declined"
                        ? "border-signal text-signal"
                        : "border-line text-mist hover:border-mist/50"
                    }`}
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRemove(subscriber.id)}
                    className="rounded-full border border-signal/40 px-3 py-1.5 text-[0.65rem] font-semibold tracking-[0.1em] text-signal uppercase disabled:opacity-35"
                  >
                    Remove
                  </button>
                </div>
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}

function ReactivateEmailPanel({
  busy,
  onReactivate,
}: {
  busy: boolean;
  onReactivate: (email: string) => Promise<{
    ok: boolean;
    cleared?: boolean;
    message?: string;
    error?: string;
  }>;
}) {
  const [email, setEmail] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [noteKind, setNoteKind] = useState<"ok" | "err">("ok");

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold tracking-tight text-ivory">
        Reactivate email
      </h1>
      <p className="mt-2 text-sm text-fog">
        Paste a user email to clear the one-device lock so they can Activate EA
        on a new device. Does not change subscription or license keys.
      </p>
      <form
        className="mt-6 max-w-lg space-y-4 border border-line bg-ink-elevated px-4 py-5"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = email.trim().toLowerCase();
          if (!trimmed || !trimmed.includes("@")) {
            setNoteKind("err");
            setNote("Enter a valid email.");
            return;
          }
          if (
            !window.confirm(
              `Clear device lock for ${trimmed}? They will be able to Activate EA on a new device.`,
            )
          ) {
            return;
          }
          setNote(null);
          void onReactivate(trimmed).then((result) => {
            if (!result.ok) {
              setNoteKind("err");
              setNote(result.error ?? "Could not clear device lock");
              return;
            }
            setNoteKind("ok");
            setNote(result.message ?? "Done.");
            setEmail("");
          });
        }}
      >
        <label className="block">
          <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
            Email
          </span>
          <input
            type="email"
            autoComplete="off"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="user@example.com"
            className="mt-2 w-full rounded-xl border border-line bg-ink px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
          />
        </label>
        <button
          type="submit"
          disabled={busy || !email.trim()}
          className="rounded-full bg-[linear-gradient(90deg,var(--cta-from),var(--cta-to))] px-5 py-2.5 text-[0.7rem] font-semibold tracking-[0.12em] text-ivory uppercase disabled:opacity-35"
        >
          {busy ? "Clearing…" : "Reactivate email"}
        </button>
      </form>
      {note ? (
        <p
          className={`mt-4 text-sm ${
            noteKind === "ok" ? "text-edge" : "text-signal"
          }`}
        >
          {note}
        </p>
      ) : null}
    </div>
  );
}

function TopMentorsPanel({ state }: { state: AdminState }) {
  const ranked = state.mentors
    .map((mentor) => ({
      mentor,
      keys: state.licenseKeys.filter(
        (key) => key.mentorId === mentor.id && key.status === "active",
      ).length,
    }))
    .sort((a, b) => b.keys - a.keys || a.mentor.name.localeCompare(b.mentor.name));

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold tracking-tight text-ivory">
        Top mentors
      </h1>
      <p className="mt-2 text-sm text-fog">
        Ranked by most license keys generated under them.
      </p>
      <ol className="mt-5 divide-y divide-line border-y border-line">
        {ranked.map((row, index) => (
          <li
            key={row.mentor.id}
            className="flex items-center justify-between gap-3 py-4"
          >
            <div className="min-w-0">
              <p className="font-semibold text-ivory">
                <span className="mr-2 text-fog">#{index + 1}</span>
                {row.mentor.name}
              </p>
              <p className="mt-1 text-xs text-fog">{row.mentor.email}</p>
            </div>
            <p className="shrink-0 text-sm font-semibold text-edge">
              {row.keys} keys
            </p>
          </li>
        ))}
      </ol>
    </div>
  );
}

function ManageEasPanel({
  state,
  actor,
  onSave,
  busy,
}: {
  state: AdminState;
  actor: AdminActor;
  onSave: (ea: ManagedEa, mode: "create" | "update") => Promise<boolean>;
  busy?: boolean;
}) {
  const mentorId = actor.role === "mentor" ? actor.mentorId : null;
  const [visibility, setVisibility] = useState<EaVisibilityMode>("all");
  const eaVisibility: EaVisibilityMode =
    actor.role === "mentor" ? "own" : visibility;
  const visibleEas = easForActor(state.eas, actor, eaVisibility);
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [name, setName] = useState("");
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [symbols, setSymbols] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function beginCreate() {
    setEditingId("new");
    setName("");
    setImageDataUrl(null);
    setSymbols([]);
    setError(null);
  }

  function beginEdit(ea: ManagedEa) {
    setEditingId(ea.id);
    setName(ea.name);
    setImageDataUrl(ea.imageDataUrl);
    setSymbols(ea.symbols);
    setError(null);
    // Bulk admin state omits image blobs — reload full row for the form.
    if (!ea.imageDataUrl) {
      void remoteAdminFindEa(ea.id).then((result) => {
        if (result.ok && result.ea?.imageDataUrl) {
          setImageDataUrl(result.ea.imageDataUrl);
        }
      });
    }
  }

  function onImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    void (async () => {
      try {
        const compressed = await compressEaImageFile(file);
        setImageDataUrl(compressed);
        setError(null);
      } catch {
        setError("Could not process EA image. Try a smaller JPG/PNG.");
      }
    })();
  }

  function toggleSymbol(symbol: string) {
    setSymbols((current) =>
      current.includes(symbol)
        ? current.filter((item) => item !== symbol)
        : [...current, symbol],
    );
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("EA name is required.");
      return;
    }
    if (symbols.length === 0) {
      setError("Select at least one symbol.");
      return;
    }
    setSaving(true);
    setError(null);
    let draft: ManagedEa | null = null;
    let mode: "create" | "update" = "create";
    if (editingId === "new") {
      draft = newEa({
        name: trimmed,
        imageDataUrl,
        symbols,
        mentorId: mentorId ?? null,
      });
      mode = "create";
    } else if (editingId) {
      const existing = visibleEas.find((ea) => ea.id === editingId);
      if (!existing) {
        setSaving(false);
        return;
      }
      draft = {
        ...existing,
        name: trimmed,
        imageDataUrl,
        symbols,
        mentorId: existing.mentorId ?? mentorId ?? null,
        updatedAt: new Date().toISOString(),
      };
      mode = "update";
    }
    if (!draft) {
      setSaving(false);
      return;
    }
    const ok = await onSave(draft, mode);
    setSaving(false);
    if (!ok) {
      setError("Could not save EA. Try again.");
      return;
    }
    setEditingId(null);
    setError(null);
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ivory">
            Manage EAs
          </h1>
          <p className="mt-2 text-sm text-fog">
            {actor.role === "mentor"
              ? "Your robots only — name, image, symbols. Other mentors stay hidden."
              : "Create robots — name, image, symbols. Saved permanently and kept in sync with license keys."}
          </p>
        </div>
        <button
          type="button"
          onClick={beginCreate}
          disabled={busy || saving}
          className="console-cta rounded-full px-4 py-2 text-[0.68rem] font-semibold tracking-[0.12em] text-ivory uppercase disabled:opacity-45"
        >
          Create robot
        </button>
      </div>

      {actor.role === "superadmin" ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setVisibility("all")}
            className={`rounded-full border px-3 py-1.5 text-[0.65rem] font-semibold tracking-[0.1em] uppercase ${
              visibility === "all"
                ? "border-signal/50 text-ivory"
                : "border-line text-fog"
            }`}
          >
            All EAs
          </button>
          <button
            type="button"
            onClick={() => setVisibility("own")}
            className={`rounded-full border px-3 py-1.5 text-[0.65rem] font-semibold tracking-[0.1em] uppercase ${
              visibility === "own"
                ? "border-signal/50 text-ivory"
                : "border-line text-fog"
            }`}
          >
            Own EAs
          </button>
        </div>
      ) : null}

      {editingId ? (
        <form
          onSubmit={onSubmit}
          className="mt-6 border border-line bg-ink-elevated px-4 py-5"
        >
          <h2 className="text-sm font-semibold tracking-[0.08em] text-ivory uppercase">
            {editingId === "new" ? "New EA" : "Edit EA"}
          </h2>
          <label className="mt-4 block">
            <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
              EA name
            </span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="mt-2 w-full rounded-xl border border-line bg-ink px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
              placeholder="e.g. Pulse Edge"
            />
          </label>
          <label className="mt-4 block">
            <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
              EA image
            </span>
            <input
              type="file"
              accept="image/*"
              onChange={onImage}
              className="mt-2 block w-full text-sm text-fog file:mr-3 file:rounded-full file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-ivory"
            />
          </label>
          {imageDataUrl ? (
            <div className="relative mt-3 h-20 w-20 overflow-hidden rounded-full bg-ink">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageDataUrl}
                alt=""
                className="absolute inset-0 h-full w-full object-cover"
              />
            </div>
          ) : null}
          <p className="mt-4 text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
            Symbols
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {EA_SYMBOL_OPTIONS.map((symbol) => {
              const active = symbols.includes(symbol);
              return (
                <button
                  key={symbol}
                  type="button"
                  onClick={() => toggleSymbol(symbol)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${
                    active
                      ? "border-signal text-signal"
                      : "border-line text-fog hover:text-mist"
                  }`}
                >
                  {symbol}
                </button>
              );
            })}
          </div>
          {error ? <p className="mt-3 text-xs text-signal">{error}</p> : null}
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy || saving}
              className="console-cta rounded-full px-4 py-2 text-[0.68rem] font-semibold tracking-[0.12em] text-ivory uppercase disabled:opacity-45"
            >
              {saving ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => setEditingId(null)}
              className="rounded-full border border-line px-4 py-2 text-[0.68rem] font-semibold tracking-[0.12em] text-mist uppercase disabled:opacity-45"
            >
              Cancel
            </button>
          </div>
        </form>
      ) : null}

      <ul className="mt-6 divide-y divide-line border-y border-line">
        {visibleEas.length === 0 ? (
          <li className="py-6 text-sm text-fog">
            {actor.role === "mentor"
              ? "No EAs of yours yet — create a robot."
              : "No EAs in this view."}
          </li>
        ) : null}
        {visibleEas.map((ea) => {
          const keyCount = state.licenseKeys.filter(
            (key) => key.eaId === ea.id && key.status === "active",
          ).length;
          return (
            <li
              key={ea.id}
              className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-center gap-3">
                {ea.imageDataUrl ? (
                  <div className="relative h-12 w-12 overflow-hidden rounded-full bg-ink">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={ea.imageDataUrl}
                      alt=""
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  </div>
                ) : (
                  <span className="flex h-12 w-12 items-center justify-center rounded-full border border-line text-xs text-fog">
                    EA
                  </span>
                )}
                <div className="min-w-0">
                  <p className="font-semibold text-ivory">{ea.name}</p>
                  <p className="mt-1 text-xs text-fog">
                    {ea.symbols.join(" · ") || "No symbols"} · {keyCount} keys
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => beginEdit(ea)}
                className="rounded-full border border-line px-3 py-1.5 text-[0.65rem] font-semibold tracking-[0.1em] text-mist uppercase"
              >
                Edit
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function LicenseKeysPanel({
  state,
  actor,
  onGenerate,
  onRevoke,
}: {
  state: AdminState;
  actor: AdminActor;
  onGenerate: (input: {
    eaId: string;
    holderName: string;
    holderEmail: string;
    mentorId: string | null;
  }) => void | Promise<void>;
  onRevoke: (id: string) => void;
}) {
  const isMentor = actor.role === "mentor";
  const [visibility, setVisibility] = useState<EaVisibilityMode>("all");
  const mode: EaVisibilityMode = isMentor ? "own" : visibility;
  const visibleEas = easForActor(state.eas, actor, mode);
  const visibleKeys = licenseKeysForActor(
    state.licenseKeys,
    state.eas,
    actor,
    mode,
  );
  const [eaId, setEaId] = useState(visibleEas[0]?.id ?? "");
  const [holderName, setHolderName] = useState("");
  const [holderEmail, setHolderEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const selectedEaId = visibleEas.some((ea) => ea.id === eaId)
    ? eaId
    : (visibleEas[0]?.id ?? "");

  async function createKey() {
    if (!selectedEaId) {
      setError("Choose an EA.");
      return;
    }
    if (!holderName.trim() || !holderEmail.trim()) {
      setError("Name and email are required.");
      return;
    }
    const email = holderEmail.trim().toLowerCase();
    // Mentors cannot see Subscription rows — always verify remotely.
    // Superadmin can use local state first, then still confirm remotely.
    const local = state.subscribers.find(
      (subscriber) =>
        subscriber.email.trim().toLowerCase() === email &&
        hasSubscriptionAccess(subscriber),
    );
    setCreating(true);
    setError(null);
    const remote = local
      ? { ok: true as const, subscriber: local }
      : await remoteFindSubscriber(email);
    setCreating(false);
    if (!remote.ok) {
      setError(remote.error ?? "Could not verify Subscription status.");
      return;
    }
    if (!hasSubscriptionAccess(remote.subscriber)) {
      setError(
        "Subscription must be approved by superadmin before creating a license.",
      );
      return;
    }
    const ea = visibleEas.find((item) => item.id === selectedEaId);
    await onGenerate({
      eaId: selectedEaId,
      holderName: holderName.trim(),
      holderEmail: email,
      mentorId: mentorIdForNewLicenseKey({ actor, ea }),
    });
    setHolderName("");
    setHolderEmail("");
    setError(null);
  }

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold tracking-tight text-ivory">
        License keys
      </h1>
      <p className="mt-2 text-sm text-fog">
        {isMentor
          ? "Create a key under your EA only — other mentors’ EAs stay hidden."
          : "Create a key for a client under an EA — EA name/image stay synced."}
      </p>

      {!isMentor ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setVisibility("all")}
            className={`rounded-full border px-3 py-1.5 text-[0.65rem] font-semibold tracking-[0.1em] uppercase ${
              visibility === "all"
                ? "border-signal/50 text-ivory"
                : "border-line text-fog"
            }`}
          >
            All EAs
          </button>
          <button
            type="button"
            onClick={() => setVisibility("own")}
            className={`rounded-full border px-3 py-1.5 text-[0.65rem] font-semibold tracking-[0.1em] uppercase ${
              visibility === "own"
                ? "border-signal/50 text-ivory"
                : "border-line text-fog"
            }`}
          >
            Own EAs
          </button>
        </div>
      ) : null}

      <div className="mt-5 space-y-3 border border-line bg-ink-elevated px-4 py-5">
        <label className="block">
          <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
            Name
          </span>
          <input
            value={holderName}
            onChange={(event) => setHolderName(event.target.value)}
            placeholder="Client name"
            className="mt-2 w-full rounded-xl border border-line bg-ink px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
          />
        </label>
        <label className="block">
          <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
            Email
          </span>
          <input
            type="email"
            value={holderEmail}
            onChange={(event) => setHolderEmail(event.target.value)}
            placeholder="client@email.com"
            className="mt-2 w-full rounded-xl border border-line bg-ink px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
          />
        </label>
        <label className="block">
          <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
            Choose EA
          </span>
          <select
            value={selectedEaId}
            onChange={(event) => setEaId(event.target.value)}
            className="mt-2 w-full rounded-xl border border-line bg-ink px-3 py-3 text-sm text-ivory outline-none"
          >
            {visibleEas.length === 0 ? (
              <option value="">
                {isMentor ? "No EAs of yours yet" : "No EAs in this view"}
              </option>
            ) : (
              visibleEas.map((ea) => (
                <option key={ea.id} value={ea.id}>
                  {ea.name}
                </option>
              ))
            )}
          </select>
        </label>
        {error ? <p className="text-xs text-signal">{error}</p> : null}
        <button
          type="button"
          disabled={!selectedEaId || creating}
          onClick={() => void createKey()}
          className="console-cta rounded-full px-4 py-3 text-[0.68rem] font-semibold tracking-[0.12em] text-ivory uppercase disabled:opacity-45"
        >
          {creating ? "Checking…" : "Create license key"}
        </button>
      </div>

      <ul className="mt-6 divide-y divide-line border-y border-line">
        {visibleKeys.length === 0 ? (
          <li className="py-5 text-sm text-fog">No license keys in this view.</li>
        ) : (
          visibleKeys.map((key) => {
            const ea = state.eas.find((item) => item.id === key.eaId);
            return (
              <li
                key={key.id}
                className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {ea?.imageDataUrl ? (
                    <div className="relative h-10 w-10 overflow-hidden rounded-full bg-ink">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={ea.imageDataUrl}
                        alt=""
                        className="absolute inset-0 h-full w-full object-cover"
                      />
                    </div>
                  ) : (
                    <span className="flex h-10 w-10 items-center justify-center rounded-full border border-line text-[0.6rem] text-fog">
                      EA
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="font-mono text-sm text-ivory">{key.code}</p>
                    <p className="mt-1 text-xs text-fog">
                      {ea?.name ?? "Missing EA"} · {key.holderName} ·{" "}
                      {key.holderEmail} · {key.status}
                    </p>
                  </div>
                </div>
                {key.status === "active" ? (
                  <button
                    type="button"
                    onClick={() => onRevoke(key.id)}
                    className="rounded-full border border-line px-3 py-1.5 text-[0.65rem] font-semibold tracking-[0.1em] text-mist uppercase"
                  >
                    Revoke
                  </button>
                ) : null}
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}

function SettingsPanel({ state }: { state: AdminState }) {
  const connections = state.brokerConnections;
  const byBroker = connections.reduce<Record<string, number>>((acc, row) => {
    acc[row.companyName] = (acc[row.companyName] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold tracking-tight text-ivory">
        Settings
      </h1>
      <p className="mt-2 text-sm text-fog">
        Who is connected to brokers right now (from console Connect broker).
      </p>
      <p className="mt-4 text-sm font-semibold text-edge">
        {connections.length} people connected
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {Object.entries(byBroker).map(([broker, count]) => (
          <span
            key={broker}
            className="rounded-full border border-line px-3 py-1 text-xs text-mist"
          >
            {broker} · {count}
          </span>
        ))}
      </div>
      <ul className="mt-6 divide-y divide-line border-y border-line">
        {connections.length === 0 ? (
          <li className="py-5 text-sm text-fog">No broker connections yet.</li>
        ) : (
          connections.map((row) => (
            <li key={row.id} className="py-4">
              <p className="font-semibold text-ivory">{row.companyName}</p>
              <p className="mt-1 font-mono text-sm text-fog">{row.server}</p>
              <p className="mt-1 text-xs text-fog">
                Login {row.login} · connected{" "}
                {new Date(row.connectedAt).toLocaleString("en-ZA")}
              </p>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}

function SelfHostingPanel({
  state,
  onSendTrade,
}: {
  state: AdminState;
  onSendTrade: (input: {
    eaId: string;
    symbol: string;
    lotSize: string;
  }) => void;
}) {
  const [eaId, setEaId] = useState(state.eas[0]?.id ?? "");
  const [symbol, setSymbol] = useState("XAUUSD");
  const [lotSize, setLotSize] = useState("0.01");
  const [sentNote, setSentNote] = useState<string | null>(null);
  const selectedEaId =
    state.eas.some((ea) => ea.id === eaId) ? eaId : (state.eas[0]?.id ?? "");

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold tracking-tight text-ivory">
        Self hosting
      </h1>
      <p className="mt-2 text-sm text-fog">
        Send a trade to clients under a chosen EA — they get a popup on console.
      </p>
      <div className="mt-5 space-y-3 border border-line bg-ink-elevated px-4 py-5">
        <label className="block">
          <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
            Symbol
          </span>
          <input
            value={symbol}
            onChange={(event) => setSymbol(event.target.value.toUpperCase())}
            placeholder="XAUUSD"
            className="mt-2 w-full rounded-xl border border-line bg-ink px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
          />
        </label>
        <label className="block">
          <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
            Lot size
          </span>
          <input
            value={lotSize}
            onChange={(event) => setLotSize(event.target.value)}
            placeholder="0.01"
            className="mt-2 w-full rounded-xl border border-line bg-ink px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
          />
        </label>
        <label className="block">
          <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
            Choose EA
          </span>
          <select
            value={selectedEaId}
            onChange={(event) => setEaId(event.target.value)}
            className="mt-2 w-full rounded-xl border border-line bg-ink px-3 py-3 text-sm text-ivory outline-none"
          >
            {state.eas.map((ea) => (
              <option key={ea.id} value={ea.id}>
                {ea.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={!selectedEaId || !symbol.trim() || !lotSize.trim()}
          onClick={() => {
            onSendTrade({
              eaId: selectedEaId,
              symbol: symbol.trim().toUpperCase(),
              lotSize: lotSize.trim(),
            });
            const ea = state.eas.find((item) => item.id === selectedEaId);
            setSentNote(
              `Trade sent to clients on ${ea?.name ?? "EA"} · ${symbol} ${lotSize}`,
            );
          }}
          className="console-cta rounded-full px-4 py-3 text-[0.68rem] font-semibold tracking-[0.12em] text-ivory uppercase disabled:opacity-45"
        >
          Send trade
        </button>
        {sentNote ? <p className="text-xs text-edge">{sentNote}</p> : null}
      </div>
      <ul className="mt-6 divide-y divide-line border-y border-line">
        {state.tradePushes.length === 0 ? (
          <li className="py-5 text-sm text-fog">No trades sent yet.</li>
        ) : (
          state.tradePushes.map((trade) => {
            const ea = state.eas.find((item) => item.id === trade.eaId);
            return (
              <li key={trade.id} className="py-3 text-sm">
                <p className="font-semibold text-ivory">
                  {trade.symbol} · lot {trade.lotSize}
                </p>
                <p className="mt-1 text-xs text-fog">
                  {ea?.name ?? "EA"} ·{" "}
                  {new Date(trade.createdAt).toLocaleString("en-ZA")}
                  {trade.dismissed ? " · dismissed" : " · pending on clients"}
                </p>
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}

function AddSignalPanel({
  state,
  onAdd,
}: {
  state: AdminState;
  onAdd: (input: {
    title: string;
    message: string;
    eventAt: string;
  }) => void;
}) {
  const defaultWhen = () => {
    const d = new Date(Date.now() + 60_000);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [eventLocal, setEventLocal] = useState(defaultWhen);

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold tracking-tight text-ivory">
        Add signal direction
      </h1>
      <p className="mt-2 text-sm text-fog">
        Write a lumoedge event signal — it lands on Calendar and flashes when due.
      </p>
      <div className="mt-5 space-y-3 border border-line bg-ink-elevated px-4 py-5">
        <label className="block">
          <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
            Title
          </span>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="LUMOEDGE SIGNAL / XAUUSD BUY"
            className="mt-2 w-full rounded-xl border border-line bg-ink px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
          />
        </label>
        <label className="block">
          <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
            Message
          </span>
          <textarea
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            rows={3}
            className="mt-2 w-full rounded-xl border border-line bg-ink px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
            placeholder="Short message for clients"
          />
        </label>
        <label className="block">
          <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
            Event time
          </span>
          <input
            type="datetime-local"
            value={eventLocal}
            onChange={(event) => setEventLocal(event.target.value)}
            className="mt-2 w-full rounded-xl border border-line bg-ink px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
          />
        </label>
        <button
          type="button"
          disabled={!title.trim() || !eventLocal}
          onClick={() => {
            onAdd({
              title: title.trim(),
              message: message.trim(),
              eventAt: new Date(eventLocal).toISOString(),
            });
            setTitle("");
            setMessage("");
            setEventLocal(defaultWhen());
          }}
          className="console-cta rounded-full px-4 py-3 text-[0.68rem] font-semibold tracking-[0.12em] text-ivory uppercase disabled:opacity-45"
        >
          Send to calendar
        </button>
      </div>
      <ul className="mt-6 divide-y divide-line border-y border-line">
        {state.calendarEvents.map((event) => (
          <li key={event.id} className="py-3">
            <p className="font-semibold text-ivory">{event.title}</p>
            {event.message ? (
              <p className="mt-1 text-sm text-fog">{event.message}</p>
            ) : null}
            <p className="mt-1 text-xs text-fog">
              {new Date(event.eventAt).toLocaleString("en-ZA")}
              {event.flashed ? " · flashed" : ""}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

type AdminAuthView = "signin" | "forgot" | "signup";

function AdminUnlockGate({
  error,
  busy,
  onUnlock,
}: {
  error: string | null;
  busy: boolean;
  onUnlock: (input: { email: string; password: string }) => void;
}) {
  const [view, setView] = useState<AdminAuthView>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [contact, setContact] = useState("");
  const [password, setPassword] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [localBusy, setLocalBusy] = useState(false);

  const showBusy = busy || localBusy;
  const showError = localError ?? error;

  function goView(next: AdminAuthView) {
    setView(next);
    setLocalError(null);
    setInfo(null);
    if (next !== "signin") setPassword("");
  }

  async function onForgot(event: FormEvent) {
    event.preventDefault();
    const trimmedEmail = normalizeEmail(email);
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setLocalError("Enter a valid email.");
      return;
    }
    setLocalBusy(true);
    setLocalError(null);
    const result = await remoteForgotPassword(trimmedEmail);
    setLocalBusy(false);
    if (!result.ok) {
      setLocalError(result.error ?? "Could not send reset email.");
      return;
    }
    setInfo(
      result.message ??
        "If that email has an account, a reset link is on its way.",
    );
  }

  async function onSignUp(event: FormEvent) {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedEmail = normalizeEmail(email);
    const trimmedContact = contact.trim();
    if (!trimmedName || !trimmedEmail || !trimmedContact) {
      setLocalError("Name, email, and contact are required.");
      return;
    }
    if (!trimmedEmail.includes("@")) {
      setLocalError("Enter a valid email.");
      return;
    }
    if (password.length < 8) {
      setLocalError("Password must be at least 8 characters.");
      return;
    }
    setLocalBusy(true);
    setLocalError(null);
    setInfo(null);
    const created = await remoteSignUp({
      name: trimmedName,
      email: trimmedEmail,
      contact: trimmedContact,
      password,
    });
    setLocalBusy(false);
    if (!created.ok || !created.mentor) {
      setLocalError(created.error ?? "Could not create account.");
      return;
    }
    setPassword("");
    setInfo(
      "Account created. Mentors must approve you before portal access.",
    );
    setView("signin");
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-ink px-6 text-ivory">
      <div className="w-full max-w-md border border-line bg-ink-elevated px-5 py-6">
        {view === "signin" ? (
          <>
            <p className="text-[0.65rem] font-semibold tracking-[0.18em] text-mist uppercase">
              Admin unlock
            </p>
            <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight">
              Portal login
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-fog">
              Sign in with email and password to open Mentors approval and the
              rest of the admin portal.
            </p>
            <form
              className="mt-6 space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                setLocalError(null);
                setInfo(null);
                onUnlock({ email, password });
              }}
            >
              <label className="block">
                <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
                  Email
                </span>
                <input
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="mt-2 w-full rounded-xl border border-line bg-ink px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
                  placeholder="Email"
                />
              </label>
              <label className="block">
                <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
                  Password
                </span>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="mt-2 w-full rounded-xl border border-line bg-ink px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
                  placeholder="Password"
                />
              </label>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => goView("forgot")}
                  className="text-xs font-semibold tracking-[0.08em] text-mist uppercase hover:text-ivory"
                >
                  Forgot password
                </button>
              </div>
              {showError ? (
                <p className="text-sm text-signal">{showError}</p>
              ) : null}
              {info ? <p className="text-sm text-edge">{info}</p> : null}
              <button
                type="submit"
                disabled={showBusy || !email.trim() || !password}
                className="console-cta w-full rounded-full px-5 py-3.5 text-[0.72rem] font-semibold tracking-[0.12em] text-ivory uppercase disabled:opacity-45"
              >
                {showBusy ? "Signing in…" : "Unlock admin"}
              </button>
            </form>
            <button
              type="button"
              onClick={() => goView("signup")}
              className="mt-5 w-full text-center text-sm text-fog transition-colors hover:text-ivory"
            >
              Create account
            </button>
          </>
        ) : null}

        {view === "forgot" ? (
          <>
            <p className="text-[0.65rem] font-semibold tracking-[0.18em] text-mist uppercase">
              Admin unlock
            </p>
            <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight">
              Reset password
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-fog">
              We’ll email a reset link if this address has an account.
            </p>
            <form className="mt-6 space-y-4" onSubmit={onForgot}>
              <label className="block">
                <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
                  Email
                </span>
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="mt-2 w-full rounded-xl border border-line bg-ink px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
                  placeholder="you@email.com"
                />
              </label>
              {showError ? (
                <p className="text-sm text-signal">{showError}</p>
              ) : null}
              {info ? <p className="text-sm text-edge">{info}</p> : null}
              <button
                type="submit"
                disabled={showBusy}
                className="console-cta w-full rounded-full px-5 py-3.5 text-[0.72rem] font-semibold tracking-[0.12em] text-ivory uppercase disabled:opacity-45"
              >
                {showBusy ? "Sending…" : "Send reset link"}
              </button>
            </form>
            <button
              type="button"
              onClick={() => goView("signin")}
              className="mt-5 w-full text-center text-sm text-fog transition-colors hover:text-ivory"
            >
              Back to sign in
            </button>
          </>
        ) : null}

        {view === "signup" ? (
          <>
            <p className="text-[0.65rem] font-semibold tracking-[0.18em] text-mist uppercase">
              Admin unlock
            </p>
            <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight">
              Create account
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-fog">
              Register for Mentors. Mentors must approve you before portal
              access.
            </p>
            <form className="mt-6 space-y-4" onSubmit={onSignUp}>
              <label className="block">
                <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
                  Name
                </span>
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  autoComplete="name"
                  className="mt-2 w-full rounded-xl border border-line bg-ink px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
                  placeholder="Your name"
                />
              </label>
              <label className="block">
                <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
                  Email
                </span>
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="email"
                  className="mt-2 w-full rounded-xl border border-line bg-ink px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
                  placeholder="you@email.com"
                />
              </label>
              <label className="block">
                <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
                  Contact
                </span>
                <input
                  value={contact}
                  onChange={(event) => setContact(event.target.value)}
                  autoComplete="tel"
                  className="mt-2 w-full rounded-xl border border-line bg-ink px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
                  placeholder="Phone or WhatsApp"
                />
              </label>
              <label className="block">
                <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
                  Password
                </span>
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                  className="mt-2 w-full rounded-xl border border-line bg-ink px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
                  placeholder="At least 8 characters"
                />
              </label>
              {showError ? (
                <p className="text-sm text-signal">{showError}</p>
              ) : null}
              <button
                type="submit"
                disabled={showBusy}
                className="console-cta w-full rounded-full px-5 py-3.5 text-[0.72rem] font-semibold tracking-[0.12em] text-ivory uppercase disabled:opacity-45"
              >
                {showBusy ? "Creating…" : "Create account"}
              </button>
            </form>
            <button
              type="button"
              onClick={() => goView("signin")}
              className="mt-5 w-full text-center text-sm text-fog transition-colors hover:text-ivory"
            >
              Back to sign in
            </button>
          </>
        ) : null}

        <Link
          href="/sign-in"
          className="mt-5 inline-flex text-xs font-semibold tracking-[0.14em] text-fog uppercase hover:text-ivory"
        >
          ← Back to cover
        </Link>
      </div>
    </div>
  );
}

export function AdminDashboard() {
  // Fail closed on every deploy (preview + production): Portal login until
  // /api/admin/state accepts a signed leadmin.v1 session. Never open from
  // localStorage/seed stubs alone.
  const [unlocked, setUnlocked] = useState(false);
  // Start idle so SSR / first paint is Portal login, never Dashboard.
  const [sessionProbe, setSessionProbe] = useState<"idle" | "checking">("idle");
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const {
    state,
    session,
    setSession,
    hydrated,
    update,
    backend,
    saveError,
    setSaveError,
    patchLocalSubscribers,
    patchLocalAdmin,
    authError,
  } = useAdminState(unlocked);
  const [nav, setNav] = useState<NavId>("dashboard");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [subBusy, setSubBusy] = useState(false);
  const [mentorBusy, setMentorBusy] = useState(false);
  const [reactivateBusy, setReactivateBusy] = useState(false);

  const role: AdminActor["role"] = session?.role ?? "superadmin";
  const visibleNav = NAV.filter((item) => item.roles.includes(role));
  const sidebarLabel =
    role === "mentor" && session?.name?.trim()
      ? session.name.trim()
      : "Admin";
  // Superadmin-only strip — mentors must not see latest approved email.
  const latestApproved =
    role === "superadmin" && state
      ? latestApprovedSubscriber(state.subscribers)
      : null;

  useEffect(() => {
    let cancelled = false;
    const token = loadAdminSecret();
    // Only short-lived tokens from /api/admin/login may be considered — and
    // only after the server accepts them. Never unlock from raw secrets or
    // leftover values from older builds.
    if (!token.startsWith("leadmin.v1.")) {
      if (token) clearAdminSecret();
      setUnlocked(false);
      setSessionProbe("idle");
      return;
    }

    // Auth-first: verify session only. AdminState loads once via useAdminState
    // after unlock — never double-fetch the bulk payload during Checking….
    setSessionProbe("checking");
    void (async () => {
      const remote = await remoteProbeAdminSession();
      if (cancelled) return;
      if (remote.ok && remote.session) {
        saveAdminProfile(remote.session);
        setSession(remote.session);
        setUnlockError(null);
        setUnlocked(true);
        setSessionProbe("idle");
        return;
      }
      // Stale/corrupt leadmin.v1 or timed-out probe → Portal login.
      clearAdminSecret();
      setUnlocked(false);
      setUnlockError(authErrorMessage(remote.error));
      setSessionProbe("idle");
    })();

    return () => {
      cancelled = true;
    };
  }, [setSession]);

  useEffect(() => {
    if (!unlocked) return;
    if (authError) {
      clearAdminSecret();
      setUnlocked(false);
      setUnlockError(authError);
      setSessionProbe("idle");
    }
  }, [authError, unlocked]);

  // Fail-safe: never leave Checking… / Loading admin… if a fetch stalls
  // without AbortSignal support (older WebViews) or hydration never flips.
  useEffect(() => {
    if (sessionProbe !== "checking" && !(unlocked && !hydrated)) return;
    const timer = window.setTimeout(() => {
      clearAdminSecret();
      setUnlocked(false);
      setSessionProbe("idle");
      setUnlockError("Admin load timed out. Sign in again.");
    }, ADMIN_BOOT_FAILSAFE_MS);
    return () => window.clearTimeout(timer);
  }, [sessionProbe, unlocked, hydrated]);

  useEffect(() => {
    const allowed = NAV.filter((item) => item.roles.includes(role)).some(
      (item) => item.id === nav,
    );
    if (!allowed) setNav("dashboard");
  }, [nav, role]);

  async function unlockWithPassword(input: {
    email: string;
    password: string;
  }) {
    setUnlockBusy(true);
    setUnlockError(null);
    try {
      const response = await fetchWithTimeout(
        "/api/admin/login",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        },
        15_000,
      );
      const payload = (await response.json()) as {
        ok?: boolean;
        token?: string;
        error?: string;
        hint?: string;
        role?: AdminActor["role"];
        name?: string;
        email?: string;
        mentorId?: string | null;
      };
      if (!response.ok || !payload.ok || !payload.token) {
        setUnlockError(
          payload.error === "UNAUTHORIZED"
            ? "Invalid email or password."
            : payload.error === "MENTOR_PENDING"
              ? "Your Mentors registration is still pending approval."
              : payload.error === "MENTOR_DECLINED"
                ? "Your Mentors registration was declined."
              : payload.error === "ADMIN_API_SECRET_NOT_CONFIGURED"
                ? authErrorMessage(payload.error)
                : payload.hint &&
                    !/ADMIN_API_SECRET|SUPABASE|le_[a-z0-9_]+|142\.93/i.test(
                      payload.hint,
                    )
                  ? payload.hint
                  : authErrorMessage(payload.error) ||
                    payload.error ||
                    `HTTP ${response.status}`,
        );
        setUnlockBusy(false);
        return;
      }
      const profile: AdminActor = {
        role: payload.role === "mentor" ? "mentor" : "superadmin",
        email: (payload.email ?? input.email).trim().toLowerCase(),
        name:
          payload.name?.trim() ||
          (payload.role === "mentor" ? "Mentor" : "Admin"),
        mentorId:
          payload.role === "mentor" ? (payload.mentorId ?? null) : null,
      };
      saveAdminSecret(payload.token);
      saveAdminProfile(profile);
      setSession(profile);
      setUnlocked(true);
      setSessionProbe("idle");
    } catch (error) {
      setUnlockError(
        error instanceof Error && error.name === "AbortError"
          ? "Sign-in timed out. Try again."
          : toPublicErrorMessage(
              error instanceof Error ? error.message : "Could not unlock admin.",
              "Could not unlock admin.",
            ),
      );
    }
    setUnlockBusy(false);
  }

  // Always Portal login first — never Dashboard/Mentors without a verified session.
  if (sessionProbe === "checking") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-ink text-fog">
        Checking portal session…
      </div>
    );
  }

  if (!unlocked) {
    return (
      <AdminUnlockGate
        error={unlockError}
        busy={unlockBusy}
        onUnlock={unlockWithPassword}
      />
    );
  }

  if (!hydrated) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-ink text-fog">
        Loading admin…
      </div>
    );
  }

  if (!state) {
    return (
      <AdminUnlockGate
        error={unlockError ?? authError ?? "Could not unlock admin."}
        busy={unlockBusy}
        onUnlock={unlockWithPassword}
      />
    );
  }

  return (
    <div className="min-h-dvh bg-ink text-ivory">
      <div className="mx-auto flex min-h-dvh max-w-6xl">
        <aside
          className={`fixed inset-y-0 left-0 z-40 w-64 border-r border-line bg-[#0a0e14] p-4 transition-transform lg:static lg:translate-x-0 ${
            sidebarOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="font-display text-lg font-semibold tracking-[0.08em] uppercase">
                Lumoedge
              </p>
              <p className="mt-1 text-[0.65rem] tracking-[0.16em] text-fog uppercase">
                {sidebarLabel}
              </p>
            </div>
            <button
              type="button"
              className="text-fog lg:hidden"
              onClick={() => setSidebarOpen(false)}
              aria-label="Close sidebar"
            >
              ✕
            </button>
          </div>
          {role === "superadmin" ? (
            <div
              className="mt-4 rounded-lg border border-line bg-ink-elevated px-3 py-2.5"
              data-testid="latest-approved-bar"
              aria-label="Latest approved subscriber"
            >
              <p className="text-[0.58rem] font-semibold tracking-[0.14em] text-fog uppercase">
                Latest approved
              </p>
              <p
                className="mt-1 truncate text-sm text-ivory"
                title={latestApproved?.email ?? undefined}
              >
                {latestApproved?.email ?? "None yet"}
              </p>
            </div>
          ) : null}
          <nav className="mt-6 space-y-1">
            {visibleNav.map((item) => {
              const soon = item.comingSoonFor?.includes(role);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setNav(item.id);
                    setSidebarOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm transition-colors ${
                    nav === item.id
                      ? "bg-white/8 font-semibold text-ivory"
                      : "text-fog hover:bg-white/4 hover:text-mist"
                  }`}
                >
                  <span>{item.label}</span>
                  {soon ? (
                    <span className="shrink-0 text-[0.58rem] font-semibold tracking-[0.08em] text-mist uppercase">
                      Soon
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
          <button
            type="button"
            onClick={() => {
              clearAdminSecret();
              setUnlocked(false);
              setUnlockError(null);
              // Hard navigate so we leave the admin shell and land on cover auth.
              window.location.assign("/sign-in");
            }}
            className="mt-6 inline-flex text-xs font-semibold tracking-[0.14em] text-fog uppercase hover:text-ivory"
          >
            Logout
          </button>
        </aside>

        {sidebarOpen ? (
          <button
            type="button"
            aria-label="Close sidebar overlay"
            className="fixed inset-0 z-30 bg-black/50 lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        ) : null}

        <main className="min-w-0 flex-1 px-4 py-5 sm:px-6 lg:px-8">
          <div className="mb-5 flex items-center justify-between gap-3 lg:hidden">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-full border border-line px-3 py-1.5 text-[0.68rem] font-semibold tracking-[0.12em] text-mist uppercase"
            >
              Menu
            </button>
            <p className="text-[0.65rem] tracking-[0.16em] text-fog uppercase">
              {sidebarLabel}
            </p>
          </div>

          {saveError ? (
            <p className="mb-4 rounded-xl border border-signal/40 bg-signal/10 px-3 py-2 text-sm text-signal">
              Save issue: {saveError}
            </p>
          ) : null}
          {nav === "dashboard" ? (
            <DashboardPanel state={state} backend={backend} role={role} />
          ) : null}
          {nav === "mentors" && role === "superadmin" ? (
            <MentorsPanel
              state={state}
              busy={mentorBusy}
              onStatus={(id, status) => {
                setMentorBusy(true);
                setSaveError(null);
                void (async () => {
                  const result = await remoteUpdateMentorStatus({ id, status });
                  setMentorBusy(false);
                  if (!result.ok || !result.mentor) {
                    setSaveError(result.error ?? "Could not update mentor");
                    return;
                  }
                  patchLocalAdmin((current) => ({
                    ...current,
                    mentors: current.mentors.map((mentor) =>
                      mentor.id === id ? result.mentor! : mentor,
                    ),
                    subscribers: result.subscriber
                      ? (() => {
                          const next = current.subscribers.filter(
                            (subscriber) =>
                              subscriber.id !== result.subscriber!.id &&
                              normalizeEmail(subscriber.email) !==
                                normalizeEmail(result.subscriber!.email),
                          );
                          return [...next, result.subscriber!];
                        })()
                      : current.subscribers,
                  }));
                })();
              }}
              onApproveAll={() => {
                setMentorBusy(true);
                setSaveError(null);
                void (async () => {
                  const result = await remoteApproveAllPendingMentors();
                  setMentorBusy(false);
                  if (!result.ok) {
                    setSaveError(
                      result.error ?? "Could not approve pending mentors",
                    );
                    return;
                  }
                  const approvedMentors = result.mentors ?? [];
                  const approvedSubscribers = result.subscribers ?? [];
                  const mentorById = new Map(
                    approvedMentors.map((mentor) => [mentor.id, mentor]),
                  );
                  const subscriberByKey = new Map(
                    approvedSubscribers.map((subscriber) => [
                      subscriber.id,
                      subscriber,
                    ]),
                  );
                  const approvedEmails = new Set(
                    approvedSubscribers.map((subscriber) =>
                      normalizeEmail(subscriber.email),
                    ),
                  );
                  patchLocalAdmin((current) => ({
                    ...current,
                    mentors: current.mentors.map(
                      (mentor) => mentorById.get(mentor.id) ?? mentor,
                    ),
                    subscribers: (() => {
                      const kept = current.subscribers.filter(
                        (subscriber) =>
                          !subscriberByKey.has(subscriber.id) &&
                          !approvedEmails.has(
                            normalizeEmail(subscriber.email),
                          ),
                      );
                      return [...kept, ...approvedSubscribers];
                    })(),
                  }));
                })();
              }}
            />
          ) : null}
          {nav === "subscription" && role === "superadmin" ? (
            <SubscriptionPanel
              state={state}
              busy={subBusy}
              onStatus={(id, status) => {
                const approvedAt =
                  status === "approved" ? new Date().toISOString() : null;
                // Optimistic UI, then dedicated Supabase row update (not full-state PUT).
                patchLocalSubscribers((subscribers) =>
                  subscribers.map((subscriber) =>
                    subscriber.id === id
                      ? {
                          ...subscriber,
                          status,
                          approvedAt: approvedAt ?? subscriber.approvedAt,
                          // Subscription panel is the only Capepulse grant — always stamp.
                          source:
                            status === "approved"
                              ? "subscription"
                              : subscriber.source,
                        }
                      : subscriber,
                  ),
                );
                if (backend !== "supabase") return;
                setSubBusy(true);
                void remoteUpdateSubscriberStatus({ id, status }).then(
                  (result) => {
                    setSubBusy(false);
                    if (!result.ok || !result.subscriber) {
                      setSaveError(
                        result.error ?? "Could not update subscription status",
                      );
                      return;
                    }
                    setSaveError(null);
                    patchLocalSubscribers((subscribers) =>
                      subscribers.map((subscriber) =>
                        subscriber.id === id ? result.subscriber! : subscriber,
                      ),
                    );
                  },
                );
              }}
              onRemove={(id) => {
                if (!window.confirm("Remove this subscription row?")) return;
                patchLocalSubscribers((subscribers) =>
                  subscribers.filter((subscriber) => subscriber.id !== id),
                );
                if (backend !== "supabase") return;
                setSubBusy(true);
                void remoteDeleteSubscriber(id).then((result) => {
                  setSubBusy(false);
                  if (!result.ok) {
                    setSaveError(result.error ?? "Could not remove subscriber");
                  } else {
                    setSaveError(null);
                  }
                });
              }}
              onClearAll={() => {
                patchLocalSubscribers(() => []);
                if (backend !== "supabase") return;
                setSubBusy(true);
                void remoteClearSubscribers().then((result) => {
                  setSubBusy(false);
                  if (!result.ok) {
                    setSaveError(
                      result.error ?? "Could not clear subscriptions",
                    );
                  } else {
                    setSaveError(null);
                  }
                });
              }}
            />
          ) : null}
          {nav === "reactivate-email" && role === "superadmin" ? (
            <ReactivateEmailPanel
              busy={reactivateBusy}
              onReactivate={async (email) => {
                setReactivateBusy(true);
                setSaveError(null);
                const result = await remoteReactivateEmail(email);
                setReactivateBusy(false);
                if (!result.ok) {
                  setSaveError(result.error ?? "Could not reactivate email");
                }
                return result;
              }}
            />
          ) : null}
          {nav === "top-mentors" && role === "superadmin" ? (
            <TopMentorsPanel state={state} />
          ) : null}
          {nav === "manage-eas" && session ? (
            <ManageEasPanel
              state={state}
              actor={session}
              onSave={async (ea, mode) => {
                setSaveError(null);
                const result = await remoteUpsertEa(ea);
                if (!result.ok || !result.ea) {
                  setSaveError(result.error ?? "Could not save EA");
                  return false;
                }
                const saved = result.ea;
                patchLocalAdmin((current) => ({
                  ...current,
                  eas:
                    mode === "create" ||
                    !current.eas.some((item) => item.id === saved.id)
                      ? [saved, ...current.eas.filter((item) => item.id !== saved.id)]
                      : current.eas.map((item) =>
                          item.id === saved.id ? saved : item,
                        ),
                }));
                return true;
              }}
            />
          ) : null}
          {nav === "license-keys" && session ? (
            <LicenseKeysPanel
              state={state}
              actor={session}
              onGenerate={(input) => {
                // Create outside setState — StrictMode can run updaters twice.
                const key = newLicenseKey(input);
                update((current) => ({
                  ...current,
                  licenseKeys: [key, ...current.licenseKeys],
                }));
              }}
              onRevoke={(id) =>
                update((current) => ({
                  ...current,
                  licenseKeys: current.licenseKeys.map((key: LicenseKey) =>
                    key.id === id ? { ...key, status: "revoked" } : key,
                  ),
                }))
              }
            />
          ) : null}
          {nav === "settings" && role === "superadmin" ? (
            <SettingsPanel state={state} />
          ) : null}
          {nav === "self-hosting" ? (
            role === "mentor" ? (
              <ComingSoonPanel title="Self hosting" />
            ) : (
              <SelfHostingPanel
                state={state}
                onSendTrade={(input) => {
                  const trade = newTradePush(input);
                  update((current) => ({
                    ...current,
                    tradePushes: [trade, ...current.tradePushes],
                  }));
                }}
              />
            )
          ) : null}
          {nav === "add-signal" ? (
            role === "mentor" ? (
              <ComingSoonPanel title="Add signal direction" />
            ) : (
              <AddSignalPanel
                state={state}
                onAdd={(input) => {
                  const event = newCalendarEvent(input);
                  update((current) => ({
                    ...current,
                    calendarEvents: [event, ...current.calendarEvents],
                  }));
                }}
              />
            )
          ) : null}
        </main>
      </div>
    </div>
  );
}
