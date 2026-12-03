import type { Metadata } from "next";
import Link from "next/link";
import { getSupabasePublicEnv } from "@/lib/supabase/env";

export const metadata: Metadata = {
  title: "Sign in",
};

export default function SignInPage() {
  const { isConfigured } = getSupabasePublicEnv();

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-ink">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(55% 40% at 20% 10%, rgba(216, 181, 106, 0.1), transparent 55%), linear-gradient(180deg, #06080c, #0b1117)",
        }}
      />
      <header className="relative z-10 px-6 py-5 sm:px-10">
        <Link
          href="/"
          className="font-display text-sm font-semibold tracking-[0.18em] text-ivory/80 uppercase"
        >
          Lumoedge
        </Link>
      </header>
      <main className="relative z-10 mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-6 pb-20 sm:px-10">
        <h1 className="font-display text-4xl font-semibold tracking-tight text-ivory sm:text-5xl">
          Sign in
        </h1>
        <p className="mt-4 text-base leading-relaxed text-fog">
          Auth is wired for Supabase. Connect your project env vars to enable
          sessions.
        </p>
        <div className="mt-8 border-t border-line pt-8">
          {isConfigured ? (
            <p className="text-sm text-mist">
              Supabase public env is present. Auth UI hooks can be added next —
              for now use the waitlist or open the app shell.
            </p>
          ) : (
            <p className="text-sm text-fog">
              Missing{" "}
              <code className="text-ember">NEXT_PUBLIC_SUPABASE_URL</code> /{" "}
              <code className="text-ember">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>.
              Add them in Vercel and locally via <code>.env.local</code>.
            </p>
          )}
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/waitlist"
              className="inline-flex rounded-md bg-edge px-5 py-3 text-sm font-semibold text-ink transition-colors hover:bg-[#8ae0c0]"
            >
              Join waitlist
            </Link>
            <Link
              href="/app"
              className="inline-flex rounded-md border border-line px-5 py-3 text-sm font-medium text-mist transition-colors hover:border-edge/40 hover:text-ivory"
            >
              App shell
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
