"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  clearAccessSession,
  findEaById,
  loadAccessSession,
  loadActivatedEa,
  normalizeEmail,
  saveAccessSession,
  type AccessSession,
} from "@/lib/access-store";
import {
  hasSubscriptionAccess,
  type LicenseKey,
  type ManagedEa,
  type SubscriberStatus,
} from "@/lib/admin-store";
import { getOrCreateDeviceId } from "@/lib/device-id";
import {
  SERVICE_UNAVAILABLE_MESSAGE,
  toPublicErrorMessage,
} from "@/lib/public-error";
import {
  remoteActivateLicense,
  remoteClaimDevice,
  remoteFindEa,
  remoteFindSubscriber,
  remoteGenerateUnlimitedBullKey,
  remoteKeyByCode,
  remoteKeysForEmail,
  remoteUpsertAccessRequest,
} from "@/lib/remote-admin";

type Step = "cover" | "waiting" | "license";

/** Capepulse checkout — ACCESS LUMOEDGE APP opens this for payment before pending approve. */
export const CAPEPULSE_PAYMENT_URL = "https://capepaulse.lovable.app/";

const CAPEPULSE_WINDOW_NAME = "lumoedge_capepulse";

function openCapepulsePayment() {
  if (typeof window === "undefined") return;
  window.open(CAPEPULSE_PAYMENT_URL, "_blank", "noopener,noreferrer");
}

/**
 * Reserve a tab under the click gesture. `window.open` after `await` is often
 * blocked, which made clients think ACCESS skipped Capepulse payment.
 */
function reserveCapepulseWindow(): Window | null {
  if (typeof window === "undefined") return null;
  try {
    return window.open("about:blank", CAPEPULSE_WINDOW_NAME);
  } catch {
    return null;
  }
}

function sendToCapepulse(paymentWindow: Window | null) {
  if (paymentWindow && !paymentWindow.closed) {
    try {
      paymentWindow.location.href = CAPEPULSE_PAYMENT_URL;
      paymentWindow.focus();
      return;
    } catch {
      // Fall through to a fresh open.
    }
  }
  openCapepulsePayment();
}

function closeReservedWindow(paymentWindow: Window | null) {
  if (paymentWindow && !paymentWindow.closed) {
    try {
      paymentWindow.close();
    } catch {
      // Cross-origin / already navigated — ignore.
    }
  }
}

export function AccessCover() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("cover");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [licenseInput, setLicenseInput] = useState("");
  const [matchedKeys, setMatchedKeys] = useState<
    { key: LicenseKey; eaName: string; ea?: ManagedEa | null }[]
  >([]);
  const [subscriptionStatus, setSubscriptionStatus] =
    useState<SubscriberStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checkingApproval, setCheckingApproval] = useState(false);
  const [generatingKey, setGeneratingKey] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const logoTapRef = useRef<{ count: number; timer: number | null }>({
    count: 0,
    timer: null,
  });

  function onLogoTripleTap() {
    const tap = logoTapRef.current;
    tap.count += 1;
    if (tap.timer) window.clearTimeout(tap.timer);
    if (tap.count >= 3) {
      tap.count = 0;
      tap.timer = null;
      router.push("/admin");
      return;
    }
    tap.timer = window.setTimeout(() => {
      tap.count = 0;
      tap.timer = null;
    }, 700);
  }

  async function keysForEmail(emailValue: string) {
    // Only trust Supabase-backed keys — never localStorage/seed demos.
    return remoteKeysForEmail(emailValue);
  }

  const DEVICE_LOCK_MESSAGE =
    "This email is locked to a device. Ask a superadmin to Reactivate email before you can access Lumoedge again.";

  function isDeviceLockError(error?: string) {
    return error === "DEVICE_MISMATCH";
  }

  async function goToLicense(emailValue: string) {
    const matched = await keysForEmail(emailValue);
    setMatchedKeys(matched);
    setLicenseInput("");
    setSubscriptionStatus("approved");
    setError(null);
    setStep("license");
  }

  /** Check-only — never claim here. Binding is created on Activate EA. */
  async function assertCurrentDevice(emailValue: string): Promise<boolean> {
    const device = await remoteClaimDevice({
      email: emailValue,
      deviceId: getOrCreateDeviceId(),
      mode: "check",
    });
    if (device.ok) return true;
    // Transient network / API failures must not look like a device lock.
    if (!isDeviceLockError(device.error)) {
      setError(
        device.message ??
          device.error ??
          "Could not verify this device. Check your connection and try again.",
      );
      return false;
    }
    clearAccessSession();
    setError(device.message ?? DEVICE_LOCK_MESSAGE);
    setStep("cover");
    return false;
  }

  useEffect(() => {
    let cancelled = false;
    const boot = window.setTimeout(() => {
      void (async () => {
        const session = loadAccessSession();
        if (session.name) setName(session.name);
        if (session.email) setEmail(session.email);
        if (session.email) {
          const deviceOk = await assertCurrentDevice(session.email);
          if (cancelled) return;
          if (!deviceOk) {
            setHydrated(true);
            return;
          }
        }
        if (session.activatedAt && session.eaId) {
          const cached = loadActivatedEa();
          const ea =
            cached ??
            (await remoteFindEa(session.eaId)) ??
            findEaById(session.eaId);
          if (cancelled) return;
          if (ea) {
            // Already licensed — AppEntry swaps to console in-place (keep PWA standalone).
            persistPartial({
              eaId: ea.id,
              eaSnapshot: ea,
              activatedAt: session.activatedAt,
            });
            return;
          }
        }
        if (session.email) {
          const remote = await remoteFindSubscriber(session.email);
          if (cancelled) return;
          // Fail closed — never trust localStorage for approval / license advance.
          if (!remote.ok) {
            setSubscriptionStatus(null);
            setError(
              remote.error ??
                "Could not verify subscription. Stay on cover until approved.",
            );
            setStep("cover");
          } else {
            const subscriber = remote.subscriber;
            setSubscriptionStatus(subscriber?.status ?? null);
            if (hasSubscriptionAccess(subscriber)) {
              await goToLicense(session.email);
            } else if (subscriber) {
              setStep("waiting");
            } else {
              const created = await remoteUpsertAccessRequest({
                name: session.name || "Applicant",
                email: session.email,
              });
              if (!created.ok || !created.subscriber) {
                setError(
                  created.error ??
                    "Could not register access request. Try again.",
                );
                setStep("cover");
              } else {
                setSubscriptionStatus(created.subscriber.status);
                if (hasSubscriptionAccess(created.subscriber)) {
                  await goToLicense(session.email);
                } else {
                  setStep("waiting");
                }
              }
            }
          }
        }
        if (!cancelled) setHydrated(true);
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(boot);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- boot once
  }, []);

  // While waiting, watch Subscription status (admin approve → license)
  useEffect(() => {
    if (step !== "waiting") return;
    const emailValue = normalizeEmail(email);
    if (!emailValue) return;
    let cancelled = false;

    async function syncApproval() {
      const remote = await remoteFindSubscriber(emailValue);
      if (cancelled) return;
      // Ignore transient API failures — keep polling Supabase, never localStorage.
      if (!remote.ok) return;
      const status = remote.subscriber?.status ?? null;
      setSubscriptionStatus(status);
      if (hasSubscriptionAccess(remote.subscriber)) {
        const deviceOk = await assertCurrentDevice(emailValue);
        if (cancelled || !deviceOk) return;
        await goToLicense(emailValue);
      }
    }

    void syncApproval();
    const poll = window.setInterval(() => {
      void syncApproval();
    }, 8000);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- email/step drive the wait
  }, [step, email]);

  function persistPartial(partial: Partial<AccessSession>) {
    const current = loadAccessSession();
    saveAccessSession({ ...current, ...partial });
  }

  async function checkApprovalStatus() {
    const emailValue = normalizeEmail(email);
    if (!emailValue) {
      setError("Enter your email on the cover first.");
      return;
    }
    setCheckingApproval(true);
    setError(null);
    try {
      const remote = await remoteFindSubscriber(emailValue);
      if (!remote.ok) {
        setError(
          remote.error ??
            "Could not check approval status. Try again.",
        );
        return;
      }
      const status = remote.subscriber?.status ?? null;
      setSubscriptionStatus(status);
      if (hasSubscriptionAccess(remote.subscriber)) {
        const deviceOk = await assertCurrentDevice(emailValue);
        if (!deviceOk) return;
        await goToLicense(emailValue);
        return;
      }
      // Still waiting — stay on pending UI (never auto-approve).
      setStep("waiting");
    } finally {
      setCheckingApproval(false);
    }
  }

  async function onCoverSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedEmail = normalizeEmail(email);
    if (!trimmedName || !trimmedEmail) {
      setError("Name and email are required.");
      return;
    }
    if (!trimmedEmail.includes("@")) {
      setError("Enter a valid email.");
      return;
    }
    setError(null);
    // Reserve Capepulse under the click gesture BEFORE any await.
    // Popup blockers swallow window.open after remoteFindSubscriber/device checks,
    // which looked like “ACCESS didn’t require payment.”
    const paymentWindow = reserveCapepulseWindow();

    // Check-only on cover — do NOT claim. Premature claims locked users who
    // only opened Capepulse / waited for keys, then returned on another browser.
    const deviceId = getOrCreateDeviceId();
    const device = await remoteClaimDevice({
      email: trimmedEmail,
      deviceId,
      mode: "check",
    });
    if (!device.ok) {
      closeReservedWindow(paymentWindow);
      if (isDeviceLockError(device.error)) {
        clearAccessSession();
        setError(device.message ?? DEVICE_LOCK_MESSAGE);
      } else {
        setError(
          device.message ??
            device.error ??
            "Could not verify this device. Check your connection and try again.",
        );
      }
      setStep("cover");
      return;
    }
    const prior = loadAccessSession();
    const sameEmail = normalizeEmail(prior.email) === trimmedEmail;
    persistPartial({
      name: trimmedName,
      email: trimmedEmail,
      // Keep activation only when re-entering as the same email (network recovery).
      licenseKeyId: sameEmail ? prior.licenseKeyId : null,
      licenseCode: sameEmail ? prior.licenseCode : null,
      eaId: sameEmail ? prior.eaId : null,
      eaSnapshot: sameEmail ? prior.eaSnapshot : null,
      activatedAt: sameEmail ? prior.activatedAt : null,
    });

    // Capepulse payment → pending signup (never auto-approve on this CTA).
    // Skip checkout only when Subscription panel already granted access.
    const existing = await remoteFindSubscriber(trimmedEmail);
    // Fail closed on status miss — do not advance on local guess.
    if (!existing.ok) {
      closeReservedWindow(paymentWindow);
      setError(
        existing.error ??
          "Could not verify subscription status. Try again.",
      );
      setStep("cover");
      return;
    }
    const alreadyApproved = hasSubscriptionAccess(existing.subscriber);

    if (alreadyApproved) {
      closeReservedWindow(paymentWindow);
    } else {
      // Always force Capepulse for unpaid / non-Subscription rows (incl. paid_csv).
      sendToCapepulse(paymentWindow);
    }

    const remote = await remoteUpsertAccessRequest({
      name: trimmedName,
      email: trimmedEmail,
    });
    // Fail closed — never fall back to localStorage seed approval.
    if (!remote.ok || !remote.subscriber) {
      if (!alreadyApproved) {
        // Payment tab already open — keep waiting UI available via Back → retry.
      }
      setError(
        remote.error ?? "Could not register access request. Try again.",
      );
      setStep("cover");
      return;
    }
    const subscriber = remote.subscriber;
    setSubscriptionStatus(subscriber.status);
    if (hasSubscriptionAccess(subscriber)) {
      closeReservedWindow(paymentWindow);
      await goToLicense(trimmedEmail);
      return;
    }
    // Upsert keeps/creates pending (or declined until Reactivate) — never auto-approves.
    // paid_csv leftovers stay off Activate until Subscription panel grants access.
    setStep("waiting");
  }

  async function activateKey(
    key: LicenseKey,
    options: { source: "listed" | "paste"; eaHint?: ManagedEa | null } = {
      source: "listed",
    },
  ) {
    const sessionEmail = normalizeEmail(email);
    if (!sessionEmail) {
      setError("Enter your email on the cover first.");
      return;
    }
    const code = key.code?.trim() ?? "";
    // Listed keys are always redacted (LE-••••-…). Prefer keyId whenever
    // the row has an id — never require pasting the full code for that path.
    const looksMasked = isMaskedLicenseCode(code);
    const useKeyId =
      options.source === "listed" || looksMasked || (!code && Boolean(key.id));

    if (useKeyId && !key.id) {
      setError(
        options.source === "listed"
          ? "Could not activate this listed key. Try again or ask admin to reissue it."
          : "Enter the full license key (not the masked preview).",
      );
      return;
    }
    if (!useKeyId && (!code || looksMasked)) {
      setError("Enter the full license key (not the masked preview).");
      return;
    }

    const deviceId = getOrCreateDeviceId();
    const activated = await remoteActivateLicense({
      email: sessionEmail,
      deviceId,
      ...(useKeyId ? { keyId: key.id } : { code }),
    });
    if (!activated.ok || !activated.key) {
      if (activated.error === "DEVICE_MISMATCH") {
        clearAccessSession();
        setStep("cover");
      }
      setError(
        activated.message ??
          (activated.error === "DEVICE_MISMATCH"
            ? DEVICE_LOCK_MESSAGE
            : activated.error === "EMAIL_MISMATCH"
              ? "That key belongs to a different email."
              : activated.error === "EA_MISSING"
                ? "That license’s EA is missing from admin Manage EAs."
                : activated.error === "NOT_APPROVED"
                  ? "Your access request is not approved yet."
                  : activated.error === "INVALID_CODE"
                    ? "Enter the full license key (not the masked preview)."
                    : "Could not activate license on this device."),
      );
      return;
    }
    let ea =
      activated.ea ??
      options.eaHint ??
      (await remoteFindEa(activated.key.eaId)) ??
      findEaById(activated.key.eaId) ??
      null;
    // Listed license rows strip imageDataUrl — always prefer a full EA fetch
    // so Open Console gets the mentor-uploaded hero, not the build default.
    if (ea && !ea.imageDataUrl) {
      const full = await remoteFindEa(activated.key.eaId);
      if (full) ea = full;
    }
    if (!ea) {
      setError("That license’s EA is missing from admin Manage EAs.");
      return;
    }
    setError(null);
    persistPartial({
      licenseKeyId: activated.key.id,
      licenseCode: activated.key.code,
      eaId: ea.id,
      eaSnapshot: ea,
      activatedAt: new Date().toISOString(),
    });
    // Stay on this URL — AppEntry swaps cover → console so iOS Home Screen
    // keeps display-standalone (router.push/replace to /app opens Safari chrome).
  }

  async function onLicenseSubmit(event: FormEvent) {
    event.preventDefault();
    const typed = licenseInput.trim();
    if (!typed) {
      setError("Enter a license key.");
      return;
    }
    if (isMaskedLicenseCode(typed)) {
      setError("Enter the full license key (not the masked preview).");
      return;
    }
    const remote = await remoteKeyByCode(typed);
    const key = remote.key;
    if (!key) {
      setError("No active license key matches that code.");
      return;
    }
    const sessionEmail = normalizeEmail(email);
    if (
      sessionEmail &&
      normalizeEmail(key.holderEmail) &&
      normalizeEmail(key.holderEmail) !== sessionEmail
    ) {
      setError("That key belongs to a different email.");
      return;
    }
    await activateKey(key, { source: "paste", eaHint: remote.ea });
  }

  async function onNoLicenseKey() {
    const sessionEmail = normalizeEmail(email);
    if (!sessionEmail) {
      setError("Enter your email on the cover first.");
      return;
    }
    setGeneratingKey(true);
    setError(null);
    try {
      const generated = await remoteGenerateUnlimitedBullKey(sessionEmail);
      if (!generated.ok || !generated.key) {
        setError(
          generated.message ??
            (generated.error === "NOT_APPROVED"
              ? "Your access request is not approved yet."
              : generated.error === "UNLIMITED_BULL_EA_MISSING"
                ? "Unlimited Bull EA is missing from admin Manage EAs."
                : "Could not generate a license key. Try again."),
        );
        return;
      }
      // Refresh listing so Activate EA appears (same as admin-generated keys).
      const matched = await keysForEmail(sessionEmail);
      if (matched.length > 0) {
        setMatchedKeys(matched);
      } else {
        setMatchedKeys([
          {
            key: generated.key,
            eaName: generated.eaName ?? "UNLIMITED BULLv1",
            ea: generated.ea ?? null,
          },
        ]);
      }
      setLicenseInput("");
      setError(null);
    } finally {
      setGeneratingKey(false);
    }
  }

  if (!hydrated) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-ink text-fog">
        Loading…
      </div>
    );
  }

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-ink text-ivory">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(70% 50% at 50% 0%, rgba(255,106,42,0.14), transparent 55%), radial-gradient(50% 40% at 80% 90%, rgba(111,214,176,0.1), transparent 50%), linear-gradient(180deg, #06080c, #0b1117 55%, #06080c)",
        }}
      />

      <header className="relative z-10 flex items-center justify-between px-6 pt-[max(1.25rem,env(safe-area-inset-top))] pb-3 sm:px-10">
        <Link
          href="/"
          className="font-display text-sm font-semibold tracking-[0.18em] text-ivory/80 uppercase"
        >
          Lumoedge
        </Link>
        {step !== "cover" ? (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setStep("cover");
            }}
            className="text-sm text-fog transition-colors hover:text-ivory"
          >
            Back
          </button>
        ) : null}
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col px-6 pb-16 sm:px-10">
        {step === "cover" ? (
          <CoverStep
            name={name}
            email={email}
            error={error}
            onNameChange={setName}
            onEmailChange={setEmail}
            onSubmit={onCoverSubmit}
            onLogoTripleTap={onLogoTripleTap}
          />
        ) : null}

        {step === "waiting" ? (
          <WaitingStep
            name={name}
            email={email}
            status={subscriptionStatus}
            checking={checkingApproval}
            error={error}
            onCheckStatus={() => void checkApprovalStatus()}
            onOpenPayment={openCapepulsePayment}
            onLogoTripleTap={onLogoTripleTap}
          />
        ) : null}

        {step === "license" ? (
          <LicenseStep
            email={email}
            licenseInput={licenseInput}
            matchedKeys={matchedKeys}
            error={error}
            generatingKey={generatingKey}
            onLicenseChange={setLicenseInput}
            onSubmit={onLicenseSubmit}
            onActivateMatched={(key) =>
              void activateKey(key, { source: "listed" })
            }
            onNoLicenseKey={() => void onNoLicenseKey()}
          />
        ) : null}
      </main>
    </div>
  );
}

function CoverLogo({ onLogoTripleTap }: { onLogoTripleTap: () => void }) {
  return (
    <button
      type="button"
      onClick={onLogoTripleTap}
      aria-label="Lumoedge logo"
      className="relative h-36 w-36 overflow-hidden rounded-full border border-line bg-ink-elevated sm:h-40 sm:w-40"
    >
      <Image
        src="/media/lumoedge-logo-robot.png"
        alt=""
        fill
        priority
        sizes="160px"
        className="object-cover object-center"
      />
    </button>
  );
}

function CoverStep({
  name,
  email,
  error,
  onNameChange,
  onEmailChange,
  onSubmit,
  onLogoTripleTap,
}: {
  name: string;
  email: string;
  error: string | null;
  onNameChange: (value: string) => void;
  onEmailChange: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
  onLogoTripleTap: () => void;
}) {
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-col items-center pt-6 text-center sm:pt-10">
        <CoverLogo onLogoTripleTap={onLogoTripleTap} />
        <p className="mt-8 font-display text-[clamp(1.35rem,5.5vw,1.85rem)] leading-snug font-semibold tracking-tight text-ivory">
          get access to lumo edge today
          <br />
          start using our app
        </p>
      </div>

      <form onSubmit={onSubmit} className="mt-10 space-y-4">
        <label className="block text-left">
          <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
            Name
          </span>
          <input
            value={name}
            onChange={(event) => onNameChange(event.target.value)}
            autoComplete="name"
            placeholder="Your name"
            className="mt-2 w-full rounded-xl border border-line bg-ink-elevated px-4 py-3.5 text-sm text-ivory outline-none focus:border-signal/45"
          />
        </label>
        <label className="block text-left">
          <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
            Email
          </span>
          <input
            type="email"
            value={email}
            onChange={(event) => onEmailChange(event.target.value)}
            autoComplete="email"
            placeholder="you@email.com"
            className="mt-2 w-full rounded-xl border border-line bg-ink-elevated px-4 py-3.5 text-sm text-ivory outline-none focus:border-signal/45"
          />
        </label>
        {error ? (
          <p className="text-sm text-signal">
            {toPublicErrorMessage(error, SERVICE_UNAVAILABLE_MESSAGE)}
          </p>
        ) : null}
        <button
          type="submit"
          className="console-cta mt-2 w-full rounded-full px-5 py-4 text-[0.72rem] font-semibold tracking-[0.12em] text-ivory uppercase"
        >
          access lumoedge app
        </button>
      </form>
    </div>
  );
}

function WaitingStep({
  name,
  email,
  status,
  checking,
  error,
  onCheckStatus,
  onOpenPayment,
  onLogoTripleTap,
}: {
  name: string;
  email: string;
  status: SubscriberStatus | null;
  checking: boolean;
  error: string | null;
  onCheckStatus: () => void;
  onOpenPayment: () => void;
  onLogoTripleTap: () => void;
}) {
  const declined = status === "declined";

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-col items-center pt-6 text-center sm:pt-10">
        <CoverLogo onLogoTripleTap={onLogoTripleTap} />
        <p className="mt-8 text-[0.65rem] font-semibold tracking-[0.18em] text-mist uppercase">
          {declined ? "Access declined" : "Approval pending"}
        </p>
        <h1 className="mt-3 font-display text-[clamp(1.45rem,5.5vw,1.95rem)] leading-snug font-semibold tracking-tight text-ivory">
          {declined
            ? "your request was declined"
            : "you’re on the waiting list"}
        </h1>
        <p className="mt-4 max-w-sm text-sm leading-relaxed text-fog">
          {declined ? (
            <>
              An admin declined access for{" "}
              <span className="text-ivory">{email}</span>. Go back to update
              your details, or ask the team to reactivate you in Subscription.
            </>
          ) : (
            <>
              Thanks{name ? `, ${name.split(" ")[0]}` : ""}.{" "}
              <span className="text-ivory">Pay externally</span> on Capepulse
              first — ACCESS never skips payment. Your request for{" "}
              <span className="text-ivory">{email}</span> stays{" "}
              <span className="text-ivory">pending</span> until lumoedge
              approves you under Subscription. License unlocks only after that
              approve — never automatically.
            </>
          )}
        </p>
      </div>

      {!declined ? (
        <div className="mt-8 space-y-3">
          <a
            href={CAPEPULSE_PAYMENT_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(event) => {
              // Keep a click-path open even if the reserved ACCESS popup was blocked.
              event.preventDefault();
              onOpenPayment();
            }}
            className="console-cta block w-full rounded-full px-5 py-4 text-center text-[0.72rem] font-semibold tracking-[0.12em] text-ivory uppercase"
          >
            Open payment page
          </a>
          <button
            type="button"
            onClick={onCheckStatus}
            disabled={checking}
            className="w-full rounded-full border border-line px-5 py-3.5 text-[0.72rem] font-semibold tracking-[0.12em] text-mist uppercase transition-colors hover:border-mist/50 hover:text-ivory disabled:opacity-60"
          >
            {checking ? "Checking…" : "Check approval status"}
          </button>
        </div>
      ) : null}

      {error ? (
        <p className="mt-4 text-sm text-signal">
          {toPublicErrorMessage(error, SERVICE_UNAVAILABLE_MESSAGE)}
        </p>
      ) : null}

      <div className="mt-10 border border-line bg-ink-elevated px-4 py-4 text-left">
        <p className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
          Status
        </p>
        <p
          className={`mt-2 text-sm font-semibold ${
            declined ? "text-signal" : "text-edge"
          }`}
        >
          {declined ? "Declined" : "Pending approval"}
        </p>
        {!declined ? (
          <p className="mt-2 text-xs leading-relaxed text-fog">
            Pay on Capepulse, then tap Check approval status anytime — or keep
            this tab open; it advances only after Subscription approve.
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** True for redacted listing previews (LE-••••-••••-6J6Z) or incomplete paste. */
function isMaskedLicenseCode(code: string) {
  const value = code.trim();
  if (!value) return true;
  // Bullet / mask glyphs mean the listing preview, not a usable code.
  return /[•●·*]/.test(value);
}

function LicenseStep({
  email,
  licenseInput,
  matchedKeys,
  error,
  generatingKey,
  onLicenseChange,
  onSubmit,
  onActivateMatched,
  onNoLicenseKey,
}: {
  email: string;
  licenseInput: string;
  matchedKeys: { key: LicenseKey; eaName: string }[];
  error: string | null;
  generatingKey: boolean;
  onLicenseChange: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
  onActivateMatched: (key: LicenseKey) => void;
  onNoLicenseKey: () => void;
}) {
  // Paste-only warning: never show for listed-key activation failures that
  // mention re-paste / full code when a matched key is present.
  const listedActive = matchedKeys.length > 0;
  const showError =
    error &&
    !(
      listedActive &&
      /paste the full license key/i.test(error)
    );

  return (
    <div className="flex flex-1 flex-col pt-4">
      <p className="text-[0.65rem] font-semibold tracking-[0.18em] text-mist uppercase">
        License
      </p>
      <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-ivory">
        Activate your license
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-fog">
        Keys generated in the admin portal for{" "}
        <span className="text-ivory">{email}</span> appear below. Tap
        Activate EA — no need to paste the full code.
      </p>

      {matchedKeys.length > 0 ? (
        <ul className="mt-6 divide-y divide-line border-y border-line">
          {matchedKeys.map(({ key, eaName }) => (
            <li
              key={key.id}
              className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="font-mono text-sm text-ivory">{key.code}</p>
                <p className="mt-1 text-xs text-fog">
                  {eaName} · {key.holderName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onActivateMatched(key)}
                className="console-cta shrink-0 rounded-full px-4 py-2.5 text-[0.65rem] font-semibold tracking-[0.12em] text-ivory uppercase"
              >
                Activate EA
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-6 border border-line bg-ink-elevated px-4 py-3 text-sm text-fog">
          No admin keys found for this email yet. Paste a key below if you have
          one. Your device is not locked until you successfully Activate EA.
        </p>
      )}

      {showError ? (
        <p className="mt-4 text-sm text-signal">
          {toPublicErrorMessage(error, SERVICE_UNAVAILABLE_MESSAGE)}
        </p>
      ) : null}

      <form onSubmit={onSubmit} className="mt-8 space-y-4">
        <label className="block">
          <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
            Or paste a license key
          </span>
          <input
            value={licenseInput}
            onChange={(event) =>
              onLicenseChange(event.target.value.toUpperCase())
            }
            placeholder="LE-····-····-····"
            className="mt-2 w-full rounded-xl border border-line bg-ink-elevated px-4 py-3.5 font-mono text-sm text-ivory outline-none focus:border-signal/45"
          />
        </label>
        <button
          type="submit"
          className="w-full rounded-full border border-line px-5 py-3.5 text-[0.72rem] font-semibold tracking-[0.12em] text-mist uppercase transition-colors hover:border-mist/50 hover:text-ivory"
        >
          Activate pasted key
        </button>
      </form>

      <button
        type="button"
        disabled={generatingKey}
        onClick={onNoLicenseKey}
        className="mt-3 w-full py-3 text-[0.72rem] font-semibold tracking-[0.12em] text-fog uppercase transition-colors hover:text-ivory disabled:opacity-45"
      >
        {generatingKey ? "Generating…" : "I don't have license key"}
      </button>
    </div>
  );
}

