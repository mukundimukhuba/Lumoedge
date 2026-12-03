"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  findEaById,
  loadAccessSession,
  loadActivatedEa,
  normalizeEmail,
  saveAccessSession,
  type AccessSession,
} from "@/lib/access-store";
import {
  type LicenseKey,
  type ManagedEa,
  type MentorStatus,
} from "@/lib/admin-store";
import {
  remoteFindEa,
  remoteFindMentor,
  remoteForgotPassword,
  remoteKeyByCode,
  remoteKeysForEmail,
  remoteSignUp,
} from "@/lib/remote-admin";
import { createClient } from "@/lib/supabase/client";

type Step =
  | "signin"
  | "signup"
  | "forgot"
  | "waiting"
  | "license"
  | "activated";

export function AccessCover() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [contact, setContact] = useState("");
  const [password, setPassword] = useState("");
  const [licenseInput, setLicenseInput] = useState("");
  const [matchedKeys, setMatchedKeys] = useState<
    { key: LicenseKey; eaName: string; ea?: ManagedEa | null }[]
  >([]);
  const [selectedKey, setSelectedKey] = useState<LicenseKey | null>(null);
  const [activatedEa, setActivatedEa] = useState<ManagedEa | null>(null);
  const [activatedCode, setActivatedCode] = useState<string | null>(null);
  const [approvalStatus, setApprovalStatus] = useState<MentorStatus | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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
    return remoteKeysForEmail(emailValue);
  }

  async function goToLicense(emailValue: string) {
    const matched = await keysForEmail(emailValue);
    setMatchedKeys(matched);
    setSelectedKey(null);
    setLicenseInput("");
    setApprovalStatus("approved");
    setError(null);
    setInfo(null);
    setPassword("");
    setStep("license");
  }

  async function routeAfterAuth(emailValue: string, displayName?: string) {
    const remote = await remoteFindMentor(emailValue);
    if (!remote.ok) {
      setError(remote.error ?? "Could not check Mentors approval.");
      return;
    }
    const mentor = remote.mentor;
    if (!mentor) {
      setError(
        "No Mentors registration found for this account. Create an account first.",
      );
      setStep("signup");
      return;
    }
    if (displayName || mentor.name) {
      setName(displayName || mentor.name);
    }
    if (mentor.contact) setContact(mentor.contact);
    setApprovalStatus(mentor.status);
    persistPartial({
      name: displayName || mentor.name,
      email: emailValue,
      licenseKeyId: null,
      licenseCode: null,
      eaId: null,
      eaSnapshot: null,
      activatedAt: null,
    });
    if (mentor.status === "approved") {
      await goToLicense(emailValue);
      return;
    }
    setStep("waiting");
  }

  useEffect(() => {
    let cancelled = false;
    const boot = window.setTimeout(() => {
      void (async () => {
        const session = loadAccessSession();
        if (session.name) setName(session.name);
        if (session.email) setEmail(session.email);
        if (session.activatedAt && session.eaId) {
          const cached = loadActivatedEa();
          const ea =
            cached ??
            (await remoteFindEa(session.eaId)) ??
            findEaById(session.eaId);
          if (cancelled) return;
          if (ea) {
            setActivatedEa(ea);
            setActivatedCode(session.licenseCode);
            setStep("activated");
            setHydrated(true);
            return;
          }
        }

        try {
          const supabase = createClient();
          const { data } = await supabase.auth.getSession();
          const authEmail = normalizeEmail(data.session?.user.email ?? "");
          if (authEmail) {
            setEmail(authEmail);
            await routeAfterAuth(
              authEmail,
              (data.session?.user.user_metadata?.name as string | undefined) ||
                session.name,
            );
            if (!cancelled) setHydrated(true);
            return;
          }
        } catch {
          // Supabase public env may be missing in some local shells.
        }

        if (session.email) {
          const remote = await remoteFindMentor(session.email);
          if (cancelled) return;
          if (remote.ok && remote.mentor) {
            setApprovalStatus(remote.mentor.status);
            if (remote.mentor.status === "approved") {
              await goToLicense(session.email);
            } else {
              setStep("waiting");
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

  useEffect(() => {
    if (step !== "waiting") return;
    const emailValue = normalizeEmail(email);
    if (!emailValue) return;
    let cancelled = false;

    async function syncApproval() {
      const remote = await remoteFindMentor(emailValue);
      if (cancelled || !remote.ok) return;
      const status = remote.mentor?.status ?? null;
      setApprovalStatus(status);
      if (status === "approved") {
        await goToLicense(emailValue);
      }
    }

    void syncApproval();
    const poll = window.setInterval(() => {
      void syncApproval();
    }, 1200);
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

  async function onSignIn(event: FormEvent) {
    event.preventDefault();
    const trimmedEmail = normalizeEmail(email);
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setError("Enter a valid email.");
      return;
    }
    if (!password) {
      setError("Enter your password.");
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const supabase = createClient();
      const { data, error: signError } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });
      if (signError || !data.user) {
        setError(signError?.message ?? "Could not sign in.");
        setBusy(false);
        return;
      }
      const metaName = data.user.user_metadata?.name as string | undefined;
      await routeAfterAuth(trimmedEmail, metaName || name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
    }
    setBusy(false);
  }

  async function onSignUp(event: FormEvent) {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedEmail = normalizeEmail(email);
    const trimmedContact = contact.trim();
    if (!trimmedName || !trimmedEmail || !trimmedContact) {
      setError("Name, email, and contact are required.");
      return;
    }
    if (!trimmedEmail.includes("@")) {
      setError("Enter a valid email.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    const created = await remoteSignUp({
      name: trimmedName,
      email: trimmedEmail,
      contact: trimmedContact,
      password,
    });
    if (!created.ok || !created.mentor) {
      setError(created.error ?? "Could not create account.");
      setBusy(false);
      return;
    }

    try {
      const supabase = createClient();
      const { error: signError } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });
      if (signError) {
        // Account exists — they can sign in after Mentors approval either way.
        setInfo(
          "Account created. Sign in after Mentors approval, or stay on this wait screen.",
        );
      }
    } catch {
      // ignore — wait screen still works from email
    }

    setApprovalStatus(created.mentor.status);
    persistPartial({
      name: trimmedName,
      email: trimmedEmail,
      licenseKeyId: null,
      licenseCode: null,
      eaId: null,
      eaSnapshot: null,
      activatedAt: null,
    });
    setPassword("");
    setBusy(false);
    if (created.mentor.status === "approved") {
      await goToLicense(trimmedEmail);
      return;
    }
    setStep("waiting");
  }

  async function onForgot(event: FormEvent) {
    event.preventDefault();
    const trimmedEmail = normalizeEmail(email);
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setError("Enter a valid email.");
      return;
    }
    setBusy(true);
    setError(null);
    const result = await remoteForgotPassword(trimmedEmail);
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Could not send reset email.");
      return;
    }
    setInfo(
      result.message ??
        "If that email has an account, a reset link is on its way.",
    );
  }

  async function activateKey(key: LicenseKey, eaHint?: ManagedEa | null) {
    const ea =
      eaHint ??
      (await remoteFindEa(key.eaId)) ??
      findEaById(key.eaId) ??
      matchedKeys.find((row) => row.key.id === key.id)?.ea ??
      null;
    if (!ea) {
      setError("That license’s EA is missing from admin Manage EAs.");
      return;
    }
    setError(null);
    setSelectedKey(key);
    setActivatedEa(ea);
    setActivatedCode(key.code);
    persistPartial({
      licenseKeyId: key.id,
      licenseCode: key.code,
      eaId: ea.id,
      eaSnapshot: ea,
      activatedAt: new Date().toISOString(),
    });
    setStep("activated");
  }

  async function onLicenseSubmit(event: FormEvent) {
    event.preventDefault();
    const typed = licenseInput.trim();
    if (!typed) {
      setError("Enter a license key.");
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
    await activateKey(key, remote.ea);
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
        {step !== "signin" ? (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setInfo(null);
              if (step === "activated") {
                setStep("license");
                return;
              }
              if (step === "license" || step === "waiting") {
                setStep("signin");
                return;
              }
              setStep("signin");
            }}
            className="text-sm text-fog transition-colors hover:text-ivory"
          >
            Back
          </button>
        ) : null}
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col px-6 pb-16 sm:px-10">
        {step === "signin" ? (
          <SignInStep
            email={email}
            password={password}
            error={error}
            info={info}
            busy={busy}
            onEmailChange={setEmail}
            onPasswordChange={setPassword}
            onSubmit={onSignIn}
            onForgot={() => {
              setError(null);
              setInfo(null);
              setStep("forgot");
            }}
            onCreateAccount={() => {
              setError(null);
              setInfo(null);
              setPassword("");
              setStep("signup");
            }}
            onLogoTripleTap={onLogoTripleTap}
          />
        ) : null}

        {step === "signup" ? (
          <SignUpStep
            name={name}
            email={email}
            contact={contact}
            password={password}
            error={error}
            busy={busy}
            onNameChange={setName}
            onEmailChange={setEmail}
            onContactChange={setContact}
            onPasswordChange={setPassword}
            onSubmit={onSignUp}
            onLogoTripleTap={onLogoTripleTap}
          />
        ) : null}

        {step === "forgot" ? (
          <ForgotStep
            email={email}
            error={error}
            info={info}
            busy={busy}
            onEmailChange={setEmail}
            onSubmit={onForgot}
            onLogoTripleTap={onLogoTripleTap}
          />
        ) : null}

        {step === "waiting" ? (
          <WaitingStep
            name={name}
            email={email}
            status={approvalStatus}
            onLogoTripleTap={onLogoTripleTap}
          />
        ) : null}

        {step === "license" ? (
          <LicenseStep
            email={email}
            licenseInput={licenseInput}
            matchedKeys={matchedKeys}
            error={error}
            onLicenseChange={setLicenseInput}
            onSubmit={onLicenseSubmit}
            onActivateMatched={activateKey}
          />
        ) : null}

        {step === "activated" && activatedEa ? (
          <ActivatedStep
            ea={activatedEa}
            licenseCode={activatedCode ?? selectedKey?.code ?? null}
            onOpenConsole={() => router.push("/app")}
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

function SignInStep({
  email,
  password,
  error,
  info,
  busy,
  onEmailChange,
  onPasswordChange,
  onSubmit,
  onForgot,
  onCreateAccount,
  onLogoTripleTap,
}: {
  email: string;
  password: string;
  error: string | null;
  info: string | null;
  busy: boolean;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
  onForgot: () => void;
  onCreateAccount: () => void;
  onLogoTripleTap: () => void;
}) {
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-col items-center pt-6 text-center sm:pt-10">
        <CoverLogo onLogoTripleTap={onLogoTripleTap} />
        <p className="mt-8 font-display text-[clamp(1.35rem,5.5vw,1.85rem)] leading-snug font-semibold tracking-tight text-ivory">
          sign in to lumoedge
        </p>
      </div>

      <form onSubmit={onSubmit} className="mt-10 space-y-4">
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
        <label className="block text-left">
          <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
            Password
          </span>
          <input
            type="password"
            value={password}
            onChange={(event) => onPasswordChange(event.target.value)}
            autoComplete="current-password"
            placeholder="••••••••"
            className="mt-2 w-full rounded-xl border border-line bg-ink-elevated px-4 py-3.5 text-sm text-ivory outline-none focus:border-signal/45"
          />
        </label>
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onForgot}
            className="text-xs font-semibold tracking-[0.08em] text-mist uppercase hover:text-ivory"
          >
            Forgot password
          </button>
        </div>
        {error ? <p className="text-sm text-signal">{error}</p> : null}
        {info ? <p className="text-sm text-edge">{info}</p> : null}
        <button
          type="submit"
          disabled={busy}
          className="console-cta mt-2 w-full rounded-full px-5 py-4 text-[0.72rem] font-semibold tracking-[0.12em] text-ivory uppercase disabled:opacity-45"
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>

      <button
        type="button"
        onClick={onCreateAccount}
        className="mt-6 text-sm text-fog transition-colors hover:text-ivory"
      >
        Create an account
      </button>
    </div>
  );
}

function SignUpStep({
  name,
  email,
  contact,
  password,
  error,
  busy,
  onNameChange,
  onEmailChange,
  onContactChange,
  onPasswordChange,
  onSubmit,
  onLogoTripleTap,
}: {
  name: string;
  email: string;
  contact: string;
  password: string;
  error: string | null;
  busy: boolean;
  onNameChange: (value: string) => void;
  onEmailChange: (value: string) => void;
  onContactChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
  onLogoTripleTap: () => void;
}) {
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-col items-center pt-6 text-center sm:pt-10">
        <CoverLogo onLogoTripleTap={onLogoTripleTap} />
        <p className="mt-8 font-display text-[clamp(1.35rem,5.5vw,1.85rem)] leading-snug font-semibold tracking-tight text-ivory">
          create your account
        </p>
        <p className="mt-3 max-w-sm text-sm text-fog">
          After you register, a superadmin must approve you under Mentors before
          license activation.
        </p>
      </div>

      <form onSubmit={onSubmit} className="mt-8 space-y-4">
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
        <label className="block text-left">
          <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
            Contact
          </span>
          <input
            value={contact}
            onChange={(event) => onContactChange(event.target.value)}
            autoComplete="tel"
            placeholder="Phone or WhatsApp"
            className="mt-2 w-full rounded-xl border border-line bg-ink-elevated px-4 py-3.5 text-sm text-ivory outline-none focus:border-signal/45"
          />
        </label>
        <label className="block text-left">
          <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
            Password
          </span>
          <input
            type="password"
            value={password}
            onChange={(event) => onPasswordChange(event.target.value)}
            autoComplete="new-password"
            placeholder="At least 8 characters"
            className="mt-2 w-full rounded-xl border border-line bg-ink-elevated px-4 py-3.5 text-sm text-ivory outline-none focus:border-signal/45"
          />
        </label>
        {error ? <p className="text-sm text-signal">{error}</p> : null}
        <button
          type="submit"
          disabled={busy}
          className="console-cta mt-2 w-full rounded-full px-5 py-4 text-[0.72rem] font-semibold tracking-[0.12em] text-ivory uppercase disabled:opacity-45"
        >
          {busy ? "Creating…" : "Create account"}
        </button>
      </form>
    </div>
  );
}

function ForgotStep({
  email,
  error,
  info,
  busy,
  onEmailChange,
  onSubmit,
  onLogoTripleTap,
}: {
  email: string;
  error: string | null;
  info: string | null;
  busy: boolean;
  onEmailChange: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
  onLogoTripleTap: () => void;
}) {
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-col items-center pt-6 text-center sm:pt-10">
        <CoverLogo onLogoTripleTap={onLogoTripleTap} />
        <p className="mt-8 font-display text-[clamp(1.35rem,5.5vw,1.85rem)] leading-snug font-semibold tracking-tight text-ivory">
          reset your password
        </p>
        <p className="mt-3 max-w-sm text-sm text-fog">
          We’ll email a reset link if this address has an account.
        </p>
      </div>

      <form onSubmit={onSubmit} className="mt-10 space-y-4">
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
        {error ? <p className="text-sm text-signal">{error}</p> : null}
        {info ? <p className="text-sm text-edge">{info}</p> : null}
        <button
          type="submit"
          disabled={busy}
          className="console-cta mt-2 w-full rounded-full px-5 py-4 text-[0.72rem] font-semibold tracking-[0.12em] text-ivory uppercase disabled:opacity-45"
        >
          {busy ? "Sending…" : "Send reset link"}
        </button>
      </form>
    </div>
  );
}

function WaitingStep({
  name,
  email,
  status,
  onLogoTripleTap,
}: {
  name: string;
  email: string;
  status: MentorStatus | null;
  onLogoTripleTap: () => void;
}) {
  const declined = status === "declined";

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-col items-center pt-6 text-center sm:pt-10">
        <CoverLogo onLogoTripleTap={onLogoTripleTap} />
        <p className="mt-8 text-[0.65rem] font-semibold tracking-[0.18em] text-mist uppercase">
          {declined ? "Access declined" : "Waiting for approval"}
        </p>
        <h1 className="mt-3 font-display text-[clamp(1.45rem,5.5vw,1.95rem)] leading-snug font-semibold tracking-tight text-ivory">
          {declined
            ? "your request was declined"
            : "you’re waiting on Mentors"}
        </h1>
        <p className="mt-4 max-w-sm text-sm leading-relaxed text-fog">
          {declined ? (
            <>
              An admin declined access for{" "}
              <span className="text-ivory">{email}</span>. Ask the team to
              reactivate you under Mentors.
            </>
          ) : (
            <>
              Thanks{name ? `, ${name.split(" ")[0]}` : ""}. Your account for{" "}
              <span className="text-ivory">{email}</span> is pending. A
              superadmin must approve you under Mentors before you can enter a
              license key. This page advances automatically when approved.
            </>
          )}
        </p>
      </div>

      <div className="mt-10 border border-line bg-ink-elevated px-4 py-4 text-left">
        <p className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
          Status
        </p>
        <p
          className={`mt-2 text-sm font-semibold ${
            declined ? "text-signal" : "text-edge"
          }`}
        >
          {declined ? "Declined" : "Pending Mentors approval"}
        </p>
        {!declined ? (
          <p className="mt-2 text-xs leading-relaxed text-fog">
            Keep this tab open, or return anytime — we’ll pick up when you’re
            approved.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function LicenseStep({
  email,
  licenseInput,
  matchedKeys,
  error,
  onLicenseChange,
  onSubmit,
  onActivateMatched,
}: {
  email: string;
  licenseInput: string;
  matchedKeys: { key: LicenseKey; eaName: string }[];
  error: string | null;
  onLicenseChange: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
  onActivateMatched: (key: LicenseKey) => void;
}) {
  return (
    <div className="flex flex-1 flex-col pt-4">
      <p className="text-[0.65rem] font-semibold tracking-[0.18em] text-mist uppercase">
        License
      </p>
      <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-ivory">
        Enter license key
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-fog">
        Use a key generated in the admin portal for{" "}
        <span className="text-ivory">{email}</span>. Matching keys for this
        email appear below.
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
          one.
        </p>
      )}

      <form onSubmit={onSubmit} className="mt-8 space-y-4">
        <label className="block">
          <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
            License key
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
        {error ? <p className="text-sm text-signal">{error}</p> : null}
        <button
          type="submit"
          className="w-full rounded-full border border-line px-5 py-3.5 text-[0.72rem] font-semibold tracking-[0.12em] text-mist uppercase transition-colors hover:border-mist/50 hover:text-ivory"
        >
          Activate EA
        </button>
      </form>
    </div>
  );
}

function ActivatedStep({
  ea,
  licenseCode,
  onOpenConsole,
}: {
  ea: ManagedEa;
  licenseCode: string | null;
  onOpenConsole: () => void;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center pt-6 text-center">
      <p className="text-[0.65rem] font-semibold tracking-[0.18em] text-edge uppercase">
        EA activated
      </p>
      <div className="relative mt-6 h-40 w-40 overflow-hidden rounded-full border border-line bg-ink-elevated">
        {ea.imageDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={ea.imageDataUrl}
            alt=""
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <Image
            src="/media/lumoedge-logo-robot.png"
            alt=""
            fill
            sizes="160px"
            className="object-cover object-center"
          />
        )}
      </div>
      <h1 className="mt-6 font-display text-3xl font-semibold tracking-tight text-ivory">
        {ea.name}
      </h1>
      {licenseCode ? (
        <p className="mt-2 font-mono text-sm text-fog">{licenseCode}</p>
      ) : null}
      <p className="mt-4 max-w-sm text-sm text-fog">
        License linked. Open the console to host and run this EA.
      </p>
      <button
        type="button"
        onClick={onOpenConsole}
        className="console-cta mt-8 rounded-full px-6 py-3.5 text-[0.72rem] font-semibold tracking-[0.12em] text-ivory uppercase"
      >
        Open console
      </button>
    </div>
  );
}
