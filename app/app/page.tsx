import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "App",
};

export default function AppShellPage() {
  return (
    <div className="flex min-h-screen flex-col bg-ink">
      <header className="flex items-center justify-between border-b border-line px-6 py-4 sm:px-8">
        <Link
          href="/"
          className="font-display text-sm font-semibold tracking-[0.18em] text-ivory/80 uppercase"
        >
          Lumoedge
        </Link>
        <nav className="flex items-center gap-4 text-sm text-fog">
          <Link href="/waitlist" className="hover:text-ivory">
            Waitlist
          </Link>
          <Link href="/sign-in" className="hover:text-ivory">
            Sign in
          </Link>
        </nav>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-6 py-16 sm:px-8">
        <p className="text-xs font-semibold tracking-[0.2em] text-edge uppercase">
          App shell
        </p>
        <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight text-ivory sm:text-4xl">
          Workspace stub
        </h1>
        <p className="mt-4 max-w-xl text-base leading-relaxed text-fog">
          This is an empty shell for the non-Pro rebuild. Product surfaces land
          here once auth and Supabase tables are live — no legacy UX carried
          forward.
        </p>
      </main>
    </div>
  );
}
