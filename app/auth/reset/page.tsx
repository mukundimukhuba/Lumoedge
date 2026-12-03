"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const { error: updateError } = await supabase.auth.updateUser({
        password,
      });
      if (updateError) {
        setError(updateError.message);
        setBusy(false);
        return;
      }
      setDone(true);
      window.setTimeout(() => router.replace("/sign-in"), 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update password.");
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-ink px-6 text-ivory">
      <div className="w-full max-w-md border border-line bg-ink-elevated px-5 py-6">
        <p className="text-[0.65rem] font-semibold tracking-[0.18em] text-mist uppercase">
          Password reset
        </p>
        <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight">
          Choose a new password
        </h1>
        {done ? (
          <p className="mt-4 text-sm text-edge">
            Password updated. Redirecting to sign in…
          </p>
        ) : (
          <form className="mt-6 space-y-4" onSubmit={onSubmit}>
            <label className="block">
              <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
                New password
              </span>
              <input
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="mt-2 w-full rounded-xl border border-line bg-ink px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
              />
            </label>
            <label className="block">
              <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
                Confirm password
              </span>
              <input
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                className="mt-2 w-full rounded-xl border border-line bg-ink px-4 py-3 text-sm text-ivory outline-none focus:border-signal/45"
              />
            </label>
            {error ? <p className="text-sm text-signal">{error}</p> : null}
            <button
              type="submit"
              disabled={busy}
              className="console-cta w-full rounded-full px-5 py-3.5 text-[0.72rem] font-semibold tracking-[0.12em] text-ivory uppercase disabled:opacity-45"
            >
              {busy ? "Saving…" : "Update password"}
            </button>
          </form>
        )}
        <Link
          href="/sign-in"
          className="mt-5 inline-flex text-xs font-semibold tracking-[0.14em] text-fog uppercase hover:text-ivory"
        >
          ← Back to sign in
        </Link>
      </div>
    </div>
  );
}
