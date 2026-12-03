import Link from "next/link";

export default function HomePage() {
  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(90% 70% at 70% 10%, rgba(111, 214, 176, 0.16), transparent 55%), radial-gradient(70% 55% at 15% 85%, rgba(216, 181, 106, 0.1), transparent 50%), linear-gradient(180deg, #06080c 0%, #0a1016 48%, #06080c 100%)",
        }}
      />
      <div
        aria-hidden
        className="light-band pointer-events-none absolute inset-x-[-20%] bottom-[-10%] h-[42vh] opacity-70"
        style={{
          background:
            "radial-gradient(closest-side at 50% 40%, rgba(111, 214, 176, 0.28), rgba(47, 143, 116, 0.08) 45%, transparent 75%)",
          filter: "blur(8px)",
        }}
      />
      <div
        aria-hidden
        className="light-pulse pointer-events-none absolute left-1/2 top-[18%] h-px w-[min(72vw,42rem)] -translate-x-1/2"
        style={{
          background:
            "linear-gradient(90deg, transparent, rgba(111, 214, 176, 0.7), transparent)",
        }}
      />

      <header className="relative z-10 flex items-center justify-between px-6 py-5 sm:px-10">
        <span className="font-display text-sm font-semibold tracking-[0.18em] text-ivory/80 uppercase">
          Lumoedge
        </span>
        <Link
          href="/sign-in"
          className="text-sm text-fog transition-colors hover:text-ivory"
        >
          Get access
        </Link>
      </header>

      <main className="relative z-10 flex flex-1 flex-col justify-center px-6 pb-24 pt-10 sm:px-10">
        <div className="mx-auto w-full max-w-3xl">
          <p className="animate-rise font-display text-[clamp(2.8rem,10vw,6.5rem)] leading-[0.92] font-semibold tracking-[-0.04em] text-ivory">
            Lumoedge
          </p>
          <h1 className="animate-rise-delay-1 mt-6 max-w-xl text-[clamp(1.35rem,3.4vw,2rem)] leading-snug font-medium text-mist">
            Clarity at the edge of every decision.
          </h1>
          <p className="animate-rise-delay-2 mt-4 max-w-md text-base leading-relaxed text-fog sm:text-lg">
            A rebuilt workspace for focused trading teams. Early access opens
            soon — claim a spot on the waitlist.
          </p>
          <div className="animate-rise-delay-3 mt-10 flex flex-wrap items-center gap-4">
            <Link
              href="/waitlist"
              className="inline-flex items-center justify-center rounded-md bg-edge px-6 py-3 text-sm font-semibold text-ink transition-[transform,background-color] duration-200 hover:-translate-y-0.5 hover:bg-[#8ae0c0]"
            >
              Join the waitlist
            </Link>
            <Link
              href="/sign-in"
              className="inline-flex items-center justify-center rounded-md border border-line px-6 py-3 text-sm font-medium text-mist transition-colors duration-200 hover:border-edge/40 hover:text-ivory"
            >
              Access app
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
