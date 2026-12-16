"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  EconomicEvent,
  ImpactLevel,
} from "@/lib/economic-calendar";
import type { CalendarEvent } from "@/lib/admin-store";
import {
  remoteFetchCalendar,
  remoteMarkCalendarFlashed,
} from "@/lib/remote-admin";

type FilterMode = "ALL" | "HIGH" | "UPCOMING";
type ViewMode = "DATES" | "DAYS";

type EconomicCalendarResponse = {
  ok: boolean;
  subtitle?: string;
  displayMonth?: string;
  nextMonthLoaded?: boolean;
  source?: string;
  events?: EconomicEvent[];
  adminSignals?: CalendarEvent[];
  error?: string;
};

function scrubBrand(text: string): string {
  return text.replace(/apexea|apexa/gi, "lumoedge");
}

function shortDatePill(eventAt: string): string {
  const d = new Date(eventAt);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Johannesburg",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(d);
}

function impactTone(impact: ImpactLevel): string {
  if (impact === "HIGH") return "eco-impact-high";
  if (impact === "MEDIUM") return "eco-impact-med";
  return "eco-impact-low";
}

function statusTone(status: EconomicEvent["status"]): string {
  if (status === "PRE-EVENT SIGNAL" || status === "UPDATED SIGNAL") {
    return "eco-status-signal";
  }
  if (status === "RELEASED") return "eco-status-released";
  return "eco-status-upcoming";
}

function whenLabel(event: EconomicEvent, viewMode: ViewMode): string {
  if (viewMode === "DAYS") {
    if (event.daysAway > 0) {
      return `In ${event.daysAway} day${event.daysAway === 1 ? "" : "s"}`;
    }
    if (event.daysAway === 0) return "Today";
    const ago = Math.abs(event.daysAway);
    return `${ago} day${ago === 1 ? "" : "s"} ago`;
  }
  return shortDatePill(event.eventAt);
}

export function EconomicCalendarScreen({ onBack }: { onBack: () => void }) {
  const [events, setEvents] = useState<EconomicEvent[]>([]);
  const [adminSignals, setAdminSignals] = useState<CalendarEvent[]>([]);
  const [subtitle, setSubtitle] = useState(
    "Signals from lumoedge · XAUUSD directions for this month",
  );
  const [displayMonth, setDisplayMonth] = useState("");
  const [nextMonthLoaded, setNextMonthLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("DATES");
  const [filter, setFilter] = useState<FilterMode>("UPCOMING");
  const [flashingIds, setFlashingIds] = useState<string[]>([]);
  const [nowMs, setNowMs] = useState(0);
  const flashedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;

    async function loadEconomic() {
      try {
        const res = await fetch("/api/console/economic-calendar", {
          cache: "no-store",
        });
        const payload = (await res.json()) as EconomicCalendarResponse;
        if (!res.ok || !payload.ok) {
          throw new Error(payload.error || "Calendar unavailable");
        }
        if (cancelled) return;
        setEvents(payload.events ?? []);
        setAdminSignals(payload.adminSignals ?? []);
        if (payload.subtitle) setSubtitle(payload.subtitle);
        if (payload.displayMonth) setDisplayMonth(payload.displayMonth);
        setNextMonthLoaded(Boolean(payload.nextMonthLoaded));
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Calendar failed");
          const admin = await remoteFetchCalendar();
          if (!cancelled) setAdminSignals(admin);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          setNowMs(Date.now());
        }
      }
    }

    const boot = window.setTimeout(() => {
      void loadEconomic();
    }, 0);

    const poll = window.setInterval(() => {
      void loadEconomic();
    }, 60_000);

    const clock = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      setAdminSignals((prev) => {
        const due = prev.filter(
          (event) =>
            !event.flashed &&
            !flashedRef.current.has(event.id) &&
            new Date(event.eventAt).getTime() <= now,
        );
        if (due.length === 0) return prev;
        const ids = due.map((event) => event.id);
        ids.forEach((id) => flashedRef.current.add(id));
        setFlashingIds(ids);
        void remoteMarkCalendarFlashed(ids);
        window.setTimeout(() => setFlashingIds([]), 1500);
        return prev.map((event) =>
          ids.includes(event.id) ? { ...event, flashed: true } : event,
        );
      });
    }, 500);

    return () => {
      cancelled = true;
      window.clearTimeout(boot);
      window.clearInterval(poll);
      window.clearInterval(clock);
    };
  }, []);

  const filtered = useMemo(() => {
    return events.filter((event) => {
      if (filter === "HIGH") return event.impact === "HIGH";
      if (filter === "UPCOMING") {
        if (!nowMs) return true;
        return Date.parse(event.eventAt) >= nowMs;
      }
      return true;
    });
  }, [events, filter, nowMs]);

  const upcomingAdmin = useMemo(() => {
    return [...adminSignals]
      .sort((a, b) => Date.parse(a.eventAt) - Date.parse(b.eventAt))
      .filter((event) => {
        if (!nowMs) return true;
        return Date.parse(event.eventAt) >= nowMs - 6 * 3600_000;
      });
  }, [adminSignals, nowMs]);

  return (
    <div className="console-panel eco-cal-page relative z-10 flex min-h-dvh flex-col text-ivory">
      <header className="flex items-center justify-between px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-2 sm:px-8">
        <button
          type="button"
          onClick={onBack}
          className="text-[0.7rem] font-semibold tracking-[0.22em] text-ivory/80 uppercase transition-colors hover:text-ivory"
        >
          Back
        </button>
        <span className="text-[0.65rem] font-medium tracking-[0.22em] text-mist uppercase">
          Calendar
        </span>
      </header>

      <div className="mx-auto w-full max-w-lg flex-1 px-5 pb-10 sm:px-8">
        <div className="eco-cal-rise flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-[1.65rem] font-semibold tracking-tight text-white">
              Economic calendar
            </h1>
            <p className="eco-cal-rise-delay mt-1.5 text-[0.82rem] leading-snug text-[#9aa3b2]">
              {subtitle}
            </p>
            {displayMonth ? (
              <p className="mt-1 text-[0.65rem] tracking-[0.1em] text-[#7a8496] uppercase">
                {displayMonth}
                {nextMonthLoaded ? " · next month loaded" : ""}
              </p>
            ) : null}
          </div>

          <div
            className="eco-view-toggle eco-cal-rise-delay shrink-0"
            role="group"
            aria-label="Date view mode"
          >
            {(["DATES", "DAYS"] as const).map((mode) => {
              const active = viewMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setViewMode(mode)}
                  className={`eco-view-btn${active ? " is-active" : ""}`}
                  aria-pressed={active}
                >
                  {mode}
                </button>
              );
            })}
          </div>
        </div>

        <div className="eco-filter-row mt-4 flex gap-2 overflow-x-auto pb-1">
          {(
            [
              ["ALL", "ALL"],
              ["HIGH", "HIGH IMPACT"],
              ["UPCOMING", "UPCOMING"],
            ] as const
          ).map(([id, label]) => {
            const active = filter === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`eco-filter-chip${active ? " is-active" : ""}`}
                aria-pressed={active}
              >
                {label}
              </button>
            );
          })}
        </div>

        {upcomingAdmin.length > 0 ? (
          <section className="mt-5">
            <p className="mb-2 text-[0.62rem] font-semibold tracking-[0.16em] text-[#8a93a5] uppercase">
              Admin flash signals
            </p>
            <div className="eco-card-stack">
              {upcomingAdmin.map((event) => {
                const due =
                  nowMs > 0 && new Date(event.eventAt).getTime() <= nowMs;
                return (
                  <article
                    key={event.id}
                    className={`eco-event-card${
                      flashingIds.includes(event.id)
                        ? " calendar-event-flash"
                        : ""
                    }`}
                  >
                    <div className="eco-event-accent" aria-hidden />
                    <div className="eco-event-body">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[0.72rem] text-[#9aa3b2]">
                            {new Date(event.eventAt).toLocaleString("en-ZA", {
                              timeZone: "Africa/Johannesburg",
                            })}{" "}
                            SAST
                          </p>
                          <p className="mt-1 text-lg font-bold tracking-tight text-white">
                            {scrubBrand(event.title)}
                          </p>
                          {event.message ? (
                            <p className="mt-1 text-sm text-[#9aa3b2]">
                              {scrubBrand(event.message)}
                            </p>
                          ) : null}
                        </div>
                        <span
                          className={`eco-status-pill ${
                            due ? "eco-status-released" : "eco-status-upcoming"
                          }`}
                        >
                          {due ? (event.flashed ? "FIRED" : "DUE") : "SOON"}
                        </span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ) : null}

        <div className="eco-card-stack mt-5">
          {loading ? (
            <p className="py-5 text-sm text-[#9aa3b2]">
              Loading economic events…
            </p>
          ) : error && filtered.length === 0 ? (
            <p className="py-5 text-sm text-[#ff6b81]">{error}</p>
          ) : filtered.length === 0 ? (
            <p className="py-5 text-sm text-[#9aa3b2]">
              No events for this filter. Try ALL or next month.
            </p>
          ) : (
            filtered.map((event) => (
              <article key={event.id} className="eco-event-card eco-cal-section">
                <div className="eco-event-accent" aria-hidden />
                <div className="eco-event-body">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[0.78rem] text-[#c5ccd8]">
                      <span aria-hidden className="text-base leading-none">
                        {event.flag}
                      </span>
                      <span className="font-semibold tracking-wide">
                        {event.currency}
                      </span>
                      <span className="text-[#7a8496]">·</span>
                      <span>
                        {event.sastTime} SAST
                      </span>
                    </div>
                    <span
                      className={`eco-impact-pill ${impactTone(event.impact)}`}
                    >
                      {event.impact}
                    </span>
                  </div>

                  <div className="mt-3 flex items-start justify-between gap-3">
                    <h2 className="min-w-0 text-[1.35rem] leading-tight font-bold tracking-tight text-white">
                      {event.title}
                    </h2>
                    <span className="eco-date-pill shrink-0">
                      {whenLabel(event, viewMode)}
                    </span>
                  </div>

                  <div className="eco-figures mt-3">
                    <div>
                      <span>Actual</span>
                      <strong>{event.actual ?? "—"}</strong>
                    </div>
                    <div>
                      <span>Forecast</span>
                      <strong>{event.forecast ?? "—"}</strong>
                    </div>
                    <div>
                      <span>Previous</span>
                      <strong>{event.previous ?? "—"}</strong>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    <span
                      className={`eco-status-pill ${statusTone(event.status)}`}
                    >
                      {event.status}
                    </span>
                  </div>

                  {event.signal ? (
                    <div className="eco-signal-box mt-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className="eco-signal-brand">
                          {event.signal.brand}
                        </p>
                        <span
                          className={`eco-dir-pill ${
                            event.signal.direction === "BUY"
                              ? "is-buy"
                              : "is-sell"
                          }`}
                        >
                          {event.signal.pair} {event.signal.direction}
                        </span>
                      </div>

                      <p className="eco-signal-headline">
                        ⚡ {event.signal.brand} — {event.signal.pair}{" "}
                        {event.signal.direction} ⚡
                      </p>
                      <p className="eco-signal-bias">{event.signal.biasKind}</p>

                      <ul className="eco-signal-list">
                        <li>
                          <span aria-hidden>📈</span>
                          <div>
                            <strong>PAIR</strong>
                            <em>{event.signal.pair}</em>
                          </div>
                        </li>
                        <li>
                          <span aria-hidden>
                            {event.signal.direction === "BUY" ? "🟢" : "🔴"}
                          </span>
                          <div>
                            <strong
                              className={
                                event.signal.direction === "BUY"
                                  ? "is-buy"
                                  : "is-sell"
                              }
                            >
                              DIRECTION
                            </strong>
                            <em>{event.signal.direction}</em>
                          </div>
                        </li>
                        <li>
                          <span aria-hidden>🗓️</span>
                          <div>
                            <strong>EVENT</strong>
                            <em>{event.signal.eventName}</em>
                          </div>
                        </li>
                        <li>
                          <span aria-hidden>📝</span>
                          <div>
                            <strong>BIAS</strong>
                            <em>{event.signal.expectedScenario}</em>
                          </div>
                        </li>
                        <li>
                          <span aria-hidden>📝</span>
                          <div>
                            <strong>REASON</strong>
                            <em>{event.signal.reason}</em>
                          </div>
                        </li>
                        <li>
                          <span aria-hidden>⚠️</span>
                          <div>
                            <strong>RISK</strong>
                            <em>{event.signal.riskWarning}</em>
                          </div>
                        </li>
                      </ul>
                    </div>
                  ) : null}
                </div>
              </article>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
