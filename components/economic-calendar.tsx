"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  EconomicEvent,
  FeedStatus,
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
  feedStatus?: FeedStatus;
  events?: EconomicEvent[];
  adminSignals?: CalendarEvent[];
  error?: string;
};

function impactClass(impact: ImpactLevel): string {
  if (impact === "HIGH") return "text-signal";
  if (impact === "MEDIUM") return "text-amber-300";
  return "text-fog";
}

function statusClass(status: EconomicEvent["status"]): string {
  if (status === "PRE-EVENT SIGNAL") return "text-edge";
  if (status === "UPDATED SIGNAL") return "text-edge";
  if (status === "RELEASED") return "text-signal";
  return "text-edge";
}

function directionClass(direction: "BUY" | "SELL"): string {
  return direction === "BUY" ? "text-edge" : "text-signal";
}

export function EconomicCalendarScreen({ onBack }: { onBack: () => void }) {
  const [events, setEvents] = useState<EconomicEvent[]>([]);
  const [adminSignals, setAdminSignals] = useState<CalendarEvent[]>([]);
  const [subtitle, setSubtitle] = useState(
    "Signals from lumoedge · XAUUSD directions for this month",
  );
  const [displayMonth, setDisplayMonth] = useState("");
  const [nextMonthLoaded, setNextMonthLoaded] = useState(false);
  const [feedStatus, setFeedStatus] = useState<FeedStatus | null>(null);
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
        setFeedStatus(payload.feedStatus ?? "live");
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Calendar failed");
          // Fall back to admin-only list so flash calendar still works.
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

    // Poll less often — upstream Faireconomy rate-limits aggressive refreshes.
    const poll = window.setInterval(() => {
      void loadEconomic();
    }, 120_000);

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

  const grouped = useMemo(() => {
    if (viewMode === "DAYS") {
      return [
        {
          key: "days",
          label: null as string | null,
          items: filtered,
        },
      ];
    }
    const map = new Map<string, EconomicEvent[]>();
    for (const event of filtered) {
      const key = event.sastDate || event.eventAt.slice(0, 10);
      const list = map.get(key) ?? [];
      list.push(event);
      map.set(key, list);
    }
    return [...map.entries()].map(([key, items]) => ({
      key,
      label: key,
      items,
    }));
  }, [filtered, viewMode]);

  const upcomingAdmin = useMemo(() => {
    return [...adminSignals]
      .sort((a, b) => Date.parse(a.eventAt) - Date.parse(b.eventAt))
      .filter((event) => {
        if (!nowMs) return true;
        // Keep visible around due window; flash path still handles due.
        return Date.parse(event.eventAt) >= nowMs - 6 * 3600_000;
      });
  }, [adminSignals, nowMs]);

  return (
    <div className="console-panel relative z-10 flex min-h-dvh flex-col bg-ink/40 text-ivory">
      <header className="flex items-center justify-between px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-3 sm:px-8">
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
        <h1 className="eco-cal-rise font-display text-2xl font-semibold tracking-tight text-ivory">
          Economic Calendar
        </h1>
        <p className="eco-cal-rise-delay mt-2 text-sm text-fog">{subtitle}</p>
        {displayMonth ? (
          <p className="mt-1 text-[0.7rem] tracking-[0.08em] text-mist uppercase">
            {displayMonth}
            {nextMonthLoaded ? " · next month loaded" : ""}
          </p>
        ) : null}
        {feedStatus === "degraded" ? (
          <p className="mt-2 text-[0.72rem] leading-snug text-amber-300/90">
            Live week feed temporarily unavailable — showing schedule stubs
            without invented figures. Biases return when the live feed
            reconnects (same for every user).
          </p>
        ) : feedStatus === "cached" ? (
          <p className="mt-2 text-[0.72rem] leading-snug text-mist">
            Showing recently cached live week while the upstream feed rate-limits.
          </p>
        ) : null}

        <div className="eco-cal-rise-delay mt-5 flex gap-2">
          {(["DATES", "DAYS"] as const).map((mode) => {
            const active = viewMode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                className={`flex-1 rounded-full border px-3 py-2 text-[0.65rem] font-semibold tracking-[0.16em] uppercase transition-colors ${
                  active
                    ? "border-edge/60 bg-edge/15 text-edge"
                    : "border-line text-fog hover:border-mist/40 hover:text-ivory"
                }`}
              >
                {mode}
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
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
                className={`shrink-0 rounded-full border px-3 py-1.5 text-[0.62rem] font-semibold tracking-[0.12em] uppercase transition-colors ${
                  active
                    ? "border-signal/55 bg-signal/10 text-signal"
                    : "border-line text-fog hover:border-mist/40 hover:text-ivory"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {upcomingAdmin.length > 0 ? (
          <section className="mt-6">
            <p className="text-[0.62rem] font-semibold tracking-[0.16em] text-mist uppercase">
              Admin flash signals
            </p>
            <div className="mt-2 divide-y divide-line border-y border-line">
              {upcomingAdmin.map((event) => {
                const due =
                  nowMs > 0 && new Date(event.eventAt).getTime() <= nowMs;
                return (
                  <div
                    key={event.id}
                    className={`flex items-start justify-between gap-3 px-2 py-3.5 ${
                      flashingIds.includes(event.id)
                        ? "calendar-event-flash"
                        : ""
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs text-fog">
                        {new Date(event.eventAt).toLocaleString("en-ZA", {
                          timeZone: "Africa/Johannesburg",
                        })}{" "}
                        SAST
                      </p>
                      <p className="mt-1 font-semibold text-ivory">
                        {event.title.replace(/apexea|apexa/gi, "lumoedge")}
                      </p>
                      {event.message ? (
                        <p className="mt-1 text-sm text-fog">
                          {event.message.replace(/apexea|apexa/gi, "lumoedge")}
                        </p>
                      ) : null}
                    </div>
                    <span
                      className={`shrink-0 text-[0.62rem] font-semibold tracking-[0.12em] uppercase ${
                        due ? "text-signal" : "text-edge"
                      }`}
                    >
                      {due ? (event.flashed ? "Fired" : "Due") : "Soon"}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        <div className="mt-6 space-y-5">
          {loading ? (
            <p className="py-5 text-sm text-fog">Loading economic events…</p>
          ) : error && filtered.length === 0 ? (
            <p className="py-5 text-sm text-signal">{error}</p>
          ) : filtered.length === 0 ? (
            <p className="py-5 text-sm text-fog">
              No events for this filter. Try ALL or next month.
            </p>
          ) : (
            grouped.map((group) => (
              <section key={group.key} className="eco-cal-section">
                {group.label ? (
                  <h2 className="mb-2 text-[0.68rem] font-semibold tracking-[0.14em] text-mist uppercase">
                    {group.label}
                  </h2>
                ) : null}
                <div className="divide-y divide-line border-y border-line">
                  {group.items.map((event) => (
                    <article
                      key={event.id}
                      className="eco-cal-card space-y-3 px-2 py-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs text-fog">
                            {viewMode === "DAYS" ? (
                              <>
                                {event.daysAway > 0
                                  ? `In ${event.daysAway} day${event.daysAway === 1 ? "" : "s"}`
                                  : event.daysAway === 0
                                    ? "Today"
                                    : `${Math.abs(event.daysAway)} day${Math.abs(event.daysAway) === 1 ? "" : "s"} ago`}
                                {" · "}
                                {event.sastTime} SAST
                              </>
                            ) : (
                              <>
                                {event.sastDate} · {event.sastTime} SAST
                              </>
                            )}
                          </p>
                          <p className="mt-1 flex items-center gap-2 font-semibold text-ivory">
                            <span aria-hidden className="text-base leading-none">
                              {event.flag}
                            </span>
                            <span className="min-w-0">{event.title}</span>
                          </p>
                          <p className="mt-1 text-xs text-fog">
                            {event.currency}
                            {event.previous ? ` · Prev ${event.previous}` : ""}
                            {event.forecast ? ` · FC ${event.forecast}` : ""}
                            {event.actual ? ` · Act ${event.actual}` : ""}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span
                            className={`text-[0.62rem] font-semibold tracking-[0.12em] uppercase ${impactClass(event.impact)}`}
                          >
                            {event.impact} IMPACT
                          </span>
                          <span
                            className={`text-[0.58rem] font-semibold tracking-[0.1em] uppercase ${statusClass(event.status)}`}
                          >
                            {event.status}
                          </span>
                        </div>
                      </div>

                      {event.signal ? (
                        <div className="eco-signal-card rounded-xl border border-edge/35 bg-edge/5 px-3.5 py-3">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[0.62rem] font-semibold tracking-[0.16em] text-edge uppercase">
                              {event.signal.brand}
                            </p>
                            <p
                              className={`text-[0.7rem] font-semibold tracking-[0.12em] uppercase ${directionClass(event.signal.direction)}`}
                            >
                              {event.signal.direction}
                            </p>
                          </div>
                          <p className="mt-1 text-sm font-semibold text-ivory">
                            {event.signal.pair} · {event.signal.biasKind}
                          </p>
                          <p className="mt-1 text-xs text-fog">
                            {event.signal.eventName}
                          </p>
                          <p className="mt-2 text-sm text-ivory/90">
                            {event.signal.expectedScenario}
                          </p>
                          <p className="mt-1.5 text-xs text-fog">
                            {event.signal.reason}
                          </p>
                          <p className="mt-2 text-[0.68rem] leading-snug text-signal/90">
                            {event.signal.riskWarning}
                          </p>
                        </div>
                      ) : null}
                    </article>
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
