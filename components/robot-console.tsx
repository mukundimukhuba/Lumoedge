"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";

type ActionId = "start" | "symbols" | "scan" | "remove" | "add";

const ACTIONS: {
  id: Exclude<ActionId, "add">;
  label: string;
  hint: string;
}[] = [
  { id: "start", label: "START", hint: "Engine armed — awaiting host key." },
  { id: "symbols", label: "SYMBOLS", hint: "Symbol board opens once a robot is hosted." },
  { id: "scan", label: "SCAN", hint: "Scan stub ready — no network call yet." },
  { id: "remove", label: "REMOVE", hint: "Nothing to remove. Host a robot first." },
];

const PAGE_COUNT = 4;

function IconStart({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M8.2 5.6v12.8c0 .7.8 1.1 1.4.7l9.2-6.4c.5-.4.5-1.1 0-1.4L9.6 4.9c-.6-.4-1.4 0-1.4.7Z" />
    </svg>
  );
}

function IconSymbols({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M3.5 14.5 7 11l3.2 3.2L16 8.5l4.5 4.5" />
      <path d="M3.5 18.5h17" />
    </svg>
  );
}

function IconScan({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden
    >
      <path d="M7 4.5H5.5A1.5 1.5 0 0 0 4 6v1.5" />
      <path d="M17 4.5h1.5A1.5 1.5 0 0 1 20 6v1.5" />
      <path d="M7 19.5H5.5A1.5 1.5 0 0 1 4 18v-1.5" />
      <path d="M17 19.5h1.5A1.5 1.5 0 0 0 20 18v-1.5" />
      <path d="M7.5 12h9" />
    </svg>
  );
}

function IconRemove({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M5 8h14" />
      <path d="M9.5 8V6.8A1.3 1.3 0 0 1 10.8 5.5h2.4A1.3 1.3 0 0 1 14.5 6.8V8" />
      <path d="M7.5 8l.7 10.2A1.5 1.5 0 0 0 9.7 19.5h4.6a1.5 1.5 0 0 0 1.5-1.3L16.5 8" />
    </svg>
  );
}

const ICONS = {
  start: IconStart,
  symbols: IconSymbols,
  scan: IconScan,
  remove: IconRemove,
} as const;

export function RobotConsole() {
  const [activePage, setActivePage] = useState(0);
  const [status, setStatus] = useState<string | null>(null);
  const [pressed, setPressed] = useState<ActionId | null>(null);

  useEffect(() => {
    if (!status) return;
    const id = window.setTimeout(() => setStatus(null), 2600);
    return () => window.clearTimeout(id);
  }, [status]);

  function flash(id: ActionId, message: string) {
    setPressed(id);
    setStatus(message);
    window.setTimeout(() => setPressed(null), 220);
  }

  return (
    <div className="console-shell relative flex min-h-dvh flex-col overflow-hidden bg-ink text-ivory">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <Image
          src="/media/robot-console-hero.jpg"
          alt=""
          fill
          priority
          sizes="100vw"
          className="console-hero-media object-cover object-[center_28%]"
        />
        <div className="absolute inset-0 bg-[radial-gradient(70%_48%_at_50%_22%,rgba(255,106,42,0.16),transparent_58%),linear-gradient(180deg,rgba(6,8,12,0.55)_0%,rgba(6,8,12,0.18)_28%,rgba(6,8,12,0.55)_58%,rgba(6,8,12,0.96)_100%)]" />
        <div className="console-filament pointer-events-none absolute inset-x-0 top-[10%] mx-auto h-[46%] w-[min(100vw,40rem)] opacity-70" />
      </div>

      <header className="relative z-20 flex items-center justify-between px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-3 sm:px-10">
        <Link
          href="/"
          className="text-[0.7rem] font-semibold tracking-[0.22em] text-ivory/80 uppercase transition-colors hover:text-ivory"
        >
          Home
        </Link>
        <span className="text-[0.65rem] font-medium tracking-[0.28em] text-mist uppercase">
          Console
        </span>
      </header>

      <main className="relative z-10 flex flex-1 flex-col justify-end">
        <section className="mx-auto flex w-full max-w-lg flex-col px-5 pb-3 sm:max-w-xl sm:px-8">
          <div className="flex flex-col items-center text-center">
            <p className="console-rise font-display text-[clamp(2.35rem,11vw,3.75rem)] leading-none font-semibold tracking-[0.08em] text-ivory uppercase">
              Lumoedge
            </p>
            <p className="console-rise-delay-1 mt-2 text-[0.7rem] font-medium tracking-[0.34em] text-fog uppercase">
              Robot console
            </p>
          </div>

          <div className="console-rise-delay-2 mt-8 grid w-full grid-cols-4 gap-1 sm:mt-10">
            {ACTIONS.map((action) => {
              const Icon = ICONS[action.id];
              const isPressed = pressed === action.id;
              return (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => flash(action.id, action.hint)}
                  className={`group flex flex-col items-center gap-2 px-1 py-2 text-ivory transition-[transform,color] duration-200 hover:text-signal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal ${
                    isPressed ? "scale-95 text-signal" : ""
                  }`}
                >
                  <span className="flex h-9 w-9 items-center justify-center">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="text-[0.62rem] font-semibold tracking-[0.16em]">
                    {action.label}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="console-rise-delay-3 mt-5 sm:mt-6">
            <button
              type="button"
              onClick={() =>
                flash(
                  "add",
                  "Host flow stubbed — connect a robot key when auth is live.",
                )
              }
              className={`console-cta relative flex w-full items-center gap-4 overflow-hidden rounded-full px-5 py-4 text-left transition-transform duration-200 hover:scale-[1.01] active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal ${
                pressed === "add" ? "scale-[0.99]" : ""
              }`}
            >
              <span
                aria-hidden
                className="console-cta-sheen pointer-events-none absolute inset-0"
              />
              <span className="relative z-10 flex h-10 w-10 shrink-0 items-center justify-center text-2xl font-light text-ivory">
                +
              </span>
              <span className="relative z-10 flex min-w-0 flex-col">
                <span className="text-sm font-bold tracking-[0.14em] text-ivory uppercase sm:text-[0.95rem]">
                  Add robot
                </span>
                <span className="mt-0.5 text-[0.65rem] font-medium tracking-[0.18em] text-white/80 uppercase">
                  Host robot key
                </span>
              </span>
            </button>
          </div>

          <div
            aria-live="polite"
            className={`mx-auto mt-4 flex min-h-10 max-w-md items-center justify-center px-2 transition-opacity duration-300 ${
              status ? "opacity-100" : "opacity-0"
            }`}
          >
            <p className="text-center text-xs tracking-wide text-mist">
              {status ?? "\u00a0"}
            </p>
          </div>

          <div
            className="mt-3 flex items-center justify-center gap-2 pb-[max(0.85rem,env(safe-area-inset-bottom))]"
            role="tablist"
            aria-label="Console pages"
          >
            {Array.from({ length: PAGE_COUNT }, (_, index) => {
              const active = index === activePage;
              return (
                <button
                  key={index}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={`Page ${index + 1}`}
                  onClick={() => setActivePage(index)}
                  className={`h-1.5 rounded-full transition-[width,background-color,opacity] duration-300 ${
                    active
                      ? "w-5 bg-ivory"
                      : "w-1.5 bg-ivory/30 hover:bg-ivory/55"
                  }`}
                />
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
