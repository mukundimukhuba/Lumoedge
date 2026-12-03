import type { Metadata } from "next";
import Link from "next/link";
import { WaitlistForm } from "@/components/waitlist-form";
import { getSupabasePublicEnv } from "@/lib/supabase/env";

export const metadata: Metadata = {
  title: "Waitlist",
};

export default function WaitlistPage() {
  const { isConfigured } = getSupabasePublicEnv();

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-ink">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(60% 45% at 80% 0%, rgba(111, 214, 176, 0.12), transparent 55%), linear-gradient(180deg, #06080c, #0b1117)",
        }}
      />
      <header className="relative z-10 flex items-center justify-between px-6 py-5 sm:px-10">
        <Link
          href="/"
          className="font-display text-sm font-semibold tracking-[0.18em] text-ivory/80 uppercase"
        >
          Lumoedge
        </Link>
        <Link
          href="/sign-in"
          className="text-sm text-fog transition-colors hover:text-ivory"
        >
          Get access
        </Link>
      </header>
      <main className="relative z-10 mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-6 pb-20 sm:px-10">
        <h1 className="font-display text-4xl font-semibold tracking-tight text-ivory sm:text-5xl">
          Join the waitlist
        </h1>
        <p className="mt-4 max-w-md text-base leading-relaxed text-fog">
          Be first when early access opens. One email — no noise.
        </p>
        <WaitlistForm configured={isConfigured} />
      </main>
    </div>
  );
}
