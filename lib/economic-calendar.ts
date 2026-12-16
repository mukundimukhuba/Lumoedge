/**
 * Economic calendar: live Forex Factory week feed (Faireconomy) +
 * maintainable horizon schedule for major gold-moving events.
 * Never invents forecast/actual figures — only surfaces numbers from the feed.
 */

export const LIVE_CALENDAR_URL =
  "https://nfs.faireconomy.media/ff_calendar_thisweek.json";

export const SAST_TZ = "Africa/Johannesburg";
export const PAIR = "XAUUSD";

export type ImpactLevel = "HIGH" | "MEDIUM" | "LOW";
export type EventStatus =
  | "UPCOMING"
  | "PRE-EVENT SIGNAL"
  | "RELEASED"
  | "UPDATED SIGNAL";
export type BiasDirection = "BUY" | "SELL";
export type BiasKind = "PRE-EVENT BIAS" | "UPDATED BIAS";

export type EconomicEvent = {
  id: string;
  title: string;
  country: string;
  currency: string;
  flag: string;
  impact: ImpactLevel;
  eventAt: string;
  sastDate: string;
  sastTime: string;
  daysAway: number;
  previous: string | null;
  forecast: string | null;
  actual: string | null;
  source: "live" | "schedule";
  signalWorthy: boolean;
  status: EventStatus;
  signal: PreEventSignal | null;
};

export type PreEventSignal = {
  brand: "LUMOEDGE SIGNAL";
  pair: typeof PAIR;
  direction: BiasDirection;
  biasKind: BiasKind;
  eventName: string;
  expectedScenario: string;
  reason: string;
  riskWarning: string;
};

type LiveRow = {
  title?: string;
  country?: string;
  date?: string;
  impact?: string;
  forecast?: string;
  previous?: string;
  actual?: string;
};

const CURRENCY_FLAG: Record<string, string> = {
  USD: "🇺🇸",
  EUR: "🇪🇺",
  GBP: "🇬🇧",
  JPY: "🇯🇵",
  AUD: "🇦🇺",
  CAD: "🇨🇦",
  CHF: "🇨🇭",
  NZD: "🇳🇿",
  CNY: "🇨🇳",
  CNH: "🇨🇳",
};

const SIGNAL_TITLE_RE =
  /non[\s-]?farm|nonfarm|\bnfp\b|employment(?:\s+change|\s+situation)?|payroll|unemployment rate|average hourly|consumer price|\bcpi\b|producer price|\bppi\b|\bfomc\b|federal funds|interest rate decision|official bank rate|main refinancing|boj policy|cash rate|fed chair|monetary policy statement|retail sales|\bpce\b|\bgdp\b/i;

const RISK_WARNING =
  "News volatility can reverse quickly — treat as bias only, not a trade signal. Manage risk.";

function normalizeImpact(value: string | undefined): ImpactLevel {
  const raw = String(value || "")
    .trim()
    .toUpperCase();
  if (raw === "HIGH") return "HIGH";
  if (raw === "MEDIUM" || raw === "MED") return "MEDIUM";
  return "LOW";
}

function countryToCurrency(country: string): string {
  const c = country.trim().toUpperCase();
  if (CURRENCY_FLAG[c]) return c;
  if (c === "US" || c === "USA" || c === "UNITED STATES") return "USD";
  if (c === "UK" || c === "GB") return "GBP";
  if (c === "EU" || c === "EMU") return "EUR";
  if (c === "JP") return "JPY";
  if (c === "AU") return "AUD";
  if (c === "CA") return "CAD";
  if (c === "NZ") return "NZD";
  if (c === "CN" || c === "CHINA") return "CNY";
  return c.slice(0, 3) || "USD";
}

export function flagForCurrency(currency: string): string {
  return CURRENCY_FLAG[currency.toUpperCase()] || "🏳️";
}

function cleanFigure(value: string | undefined | null): string | null {
  const raw = String(value ?? "").trim();
  if (!raw || raw === "-" || raw.toLowerCase() === "n/a") return null;
  return raw;
}

function parseFigure(value: string | null): number | null {
  if (!value) return null;
  const cleaned = value
    .replace(/,/g, "")
    .replace(/%/g, "")
    .replace(/k$/i, "")
    .replace(/m$/i, "")
    .replace(/b$/i, "")
    .replace(/[<>]/g, "")
    .trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function sastParts(iso: string): { date: string; time: string; dayKey: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { date: "", time: "", dayKey: "" };
  }
  const date = new Intl.DateTimeFormat("en-ZA", {
    timeZone: SAST_TZ,
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
  const time = new Intl.DateTimeFormat("en-ZA", {
    timeZone: SAST_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  const dayKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: SAST_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
  return { date, time, dayKey };
}

function daysAwayFrom(iso: string, nowMs: number): number {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return 0;
  return Math.ceil((at - nowMs) / 86_400_000);
}

function eventId(title: string, currency: string, iso: string): string {
  const day = iso.slice(0, 16);
  const slug = `${currency}-${title}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return `eco_${slug}_${day}`;
}

export function isSignalWorthy(title: string, impact: ImpactLevel): boolean {
  return impact === "HIGH" && SIGNAL_TITLE_RE.test(title);
}

/** Classify how a print typically moves USD strength (hence inverse gold). */
function eventUsdTone(title: string): "growth" | "inflation" | "rates" | "other" {
  const t = title.toLowerCase();
  if (/interest rate|federal funds|fomc|bank rate|refinancing|policy rate|cash rate/.test(t)) {
    return "rates";
  }
  if (/cpi|ppi|pce|inflation|price/.test(t)) return "inflation";
  if (/payroll|non[\s-]?farm|nfp|employment|unemployment|gdp|retail sales|hourly/.test(t)) {
    return "growth";
  }
  return "other";
}

/**
 * Deterministic XAUUSD bias from available figures.
 * Stronger USD (or weaker foreign FX) → SELL gold; softer USD → BUY.
 * Never invents numbers — returns null when figures are missing.
 */
export function computeXauBias(input: {
  title: string;
  currency?: string;
  previous: string | null;
  forecast: string | null;
  actual: string | null;
  released: boolean;
}): {
  direction: BiasDirection;
  biasKind: BiasKind;
  expectedScenario: string;
  reason: string;
} | null {
  const prev = parseFigure(input.previous);
  const fc = parseFigure(input.forecast);
  const act = parseFigure(input.actual);
  const tone = eventUsdTone(input.title);
  const invertedUnemployment = /unemployment/.test(input.title.toLowerCase());
  const currency = String(input.currency || "USD").toUpperCase();
  const isUsd = currency === "USD";

  let compare: number | null = null;
  let basis = "";

  if (input.released && act != null && fc != null) {
    compare = act - fc;
    basis = `actual ${input.actual} vs forecast ${input.forecast}`;
  } else if (input.released && act != null && prev != null) {
    compare = act - prev;
    basis = `actual ${input.actual} vs previous ${input.previous}`;
  } else if (!input.released && fc != null && prev != null) {
    compare = fc - prev;
    basis = `forecast ${input.forecast} vs previous ${input.previous}`;
  } else {
    return null;
  }

  if (compare === 0) {
    if (tone === "rates") {
      return {
        direction: isUsd ? "SELL" : "BUY",
        biasKind: input.released ? "UPDATED BIAS" : "PRE-EVENT BIAS",
        expectedScenario: isUsd
          ? "In-line USD rate path — gold typically cautious"
          : "In-line non-USD rate path — gold often finds support vs USD",
        reason: `${basis}. Consensus aligned for ${currency}; XAUUSD bias set from dollar relativity.`,
      };
    }
    return {
      direction: "BUY",
      biasKind: input.released ? "UPDATED BIAS" : "PRE-EVENT BIAS",
      expectedScenario:
        "In-line expectations — muted surprise often supports gold dips",
      reason: `${basis}. No surprise vs consensus; muted FX reaction often supports gold.`,
    };
  }

  // Positive compare = hotter print for that economy (or higher rates).
  let strongerLocal = compare > 0;
  if (invertedUnemployment) strongerLocal = compare < 0;

  // Map local strength → USD strength for gold.
  const strongerUsd = isUsd ? strongerLocal : !strongerLocal;

  const direction: BiasDirection = strongerUsd ? "SELL" : "BUY";
  const biasKind: BiasKind = input.released ? "UPDATED BIAS" : "PRE-EVENT BIAS";
  const expectedScenario = strongerUsd
    ? "Stronger USD path — gold pressured (SELL bias)"
    : "Softer USD path — gold supported (BUY bias)";

  return {
    direction,
    biasKind,
    expectedScenario,
    reason: `${basis} (${currency}). ${
      strongerUsd
        ? "Implies firmer USD → XAUUSD SELL bias."
        : "Implies softer USD → XAUUSD BUY bias."
    }`,
  };
}

function buildSignal(event: {
  title: string;
  currency: string;
  previous: string | null;
  forecast: string | null;
  actual: string | null;
  released: boolean;
}): PreEventSignal | null {
  const bias = computeXauBias({
    title: event.title,
    currency: event.currency,
    previous: event.previous,
    forecast: event.forecast,
    actual: event.actual,
    released: event.released,
  });
  if (!bias) return null;
  return {
    brand: "LUMOEDGE SIGNAL",
    pair: PAIR,
    direction: bias.direction,
    biasKind: bias.biasKind,
    eventName: event.title,
    expectedScenario: bias.expectedScenario,
    reason: bias.reason,
    riskWarning: RISK_WARNING,
  };
}

function nthWeekdayUtc(
  year: number,
  monthIndex: number,
  weekday: number,
  n: number,
): Date {
  const first = new Date(Date.UTC(year, monthIndex, 1, 13, 30, 0));
  const firstDow = first.getUTCDay();
  const offset = (weekday - firstDow + 7) % 7;
  const day = 1 + offset + (n - 1) * 7;
  return new Date(Date.UTC(year, monthIndex, day, 13, 30, 0)); // 08:30 ET ≈ 13:30 UTC (EST)
}

/** Real, rule-based major USD events for horizon beyond the live week feed. */
export function scheduledMajorEvents(
  fromMs: number,
  toMs: number,
): LiveRow[] {
  const rows: LiveRow[] = [];
  const start = new Date(fromMs);
  const end = new Date(toMs);
  const y0 = start.getUTCFullYear();
  const y1 = end.getUTCFullYear();

  // Known FOMC decision days (2pm ET) — public Fed calendar, 2026–2027.
  const fomc: Array<[number, number, number]> = [
    [2026, 0, 28],
    [2026, 2, 18],
    [2026, 4, 6],
    [2026, 5, 17],
    [2026, 6, 29],
    [2026, 8, 16],
    [2026, 10, 5],
    [2026, 11, 9],
    [2027, 0, 27],
    [2027, 2, 17],
    [2027, 4, 5],
    [2027, 5, 16],
    [2027, 6, 28],
    [2027, 8, 15],
    [2027, 10, 3],
    [2027, 11, 8],
  ];

  for (const [y, m, d] of fomc) {
    const at = new Date(Date.UTC(y, m, d, 19, 0, 0)); // 14:00 ET ≈ 19:00 UTC EST
    const ms = at.getTime();
    if (ms >= fromMs && ms <= toMs) {
      rows.push({
        title: "FOMC Interest Rate Decision",
        country: "USD",
        date: at.toISOString(),
        impact: "High",
        forecast: "",
        previous: "",
        actual: "",
      });
    }
  }

  for (let y = y0; y <= y1; y += 1) {
    for (let m = 0; m < 12; m += 1) {
      const nfp = nthWeekdayUtc(y, m, 5, 1); // first Friday
      const ms = nfp.getTime();
      if (ms >= fromMs && ms <= toMs) {
        rows.push({
          title: "Non-Farm Employment Change",
          country: "USD",
          date: nfp.toISOString(),
          impact: "High",
          forecast: "",
          previous: "",
          actual: "",
        });
      }
      // Mid-month CPI / PPI placeholders only when outside live week —
      // dates are approximate BLS windows (around 10–15); no figures.
      const cpi = new Date(Date.UTC(y, m, 12, 13, 30, 0));
      if (cpi.getTime() >= fromMs && cpi.getTime() <= toMs) {
        rows.push({
          title: "CPI m/m",
          country: "USD",
          date: cpi.toISOString(),
          impact: "High",
          forecast: "",
          previous: "",
          actual: "",
        });
      }
      const ppi = new Date(Date.UTC(y, m, 13, 13, 30, 0));
      if (ppi.getTime() >= fromMs && ppi.getTime() <= toMs) {
        rows.push({
          title: "PPI m/m",
          country: "USD",
          date: ppi.toISOString(),
          impact: "High",
          forecast: "",
          previous: "",
          actual: "",
        });
      }
    }
  }

  return rows;
}

function mapRow(
  row: LiveRow,
  source: "live" | "schedule",
  nowMs: number,
): EconomicEvent | null {
  const title = String(row.title || "").trim();
  const at = Date.parse(String(row.date || ""));
  if (!title || !Number.isFinite(at)) return null;

  const currency = countryToCurrency(String(row.country || "USD"));
  const impact = normalizeImpact(row.impact);
  const previous = cleanFigure(row.previous);
  const forecast = cleanFigure(row.forecast);
  const actual = cleanFigure(row.actual);
  const released = at <= nowMs;
  const signalWorthy = isSignalWorthy(title, impact);
  const iso = new Date(at).toISOString();
  const sast = sastParts(iso);

  let status: EventStatus = released ? "RELEASED" : "UPCOMING";
  let signal: PreEventSignal | null = null;

  if (signalWorthy) {
    signal = buildSignal({
      title,
      currency,
      previous,
      forecast,
      actual,
      released,
    });
    if (!released && signal) status = "PRE-EVENT SIGNAL";
    if (released && signal) status = "UPDATED SIGNAL";
    if (released && !signal) status = "RELEASED";
  }

  // Keep pre-event signal cards visible until release (even if bias null → no card).
  if (!released && signalWorthy && !signal) {
    status = "UPCOMING";
  }

  return {
    id: eventId(title, currency, iso),
    title,
    country: currency,
    currency,
    flag: flagForCurrency(currency),
    impact,
    eventAt: iso,
    sastDate: sast.date,
    sastTime: sast.time,
    daysAway: daysAwayFrom(iso, nowMs),
    previous,
    forecast,
    actual,
    source,
    signalWorthy,
    status,
    signal,
  };
}

function mergeKey(event: EconomicEvent): string {
  return `${event.currency}|${event.title.toLowerCase()}|${event.eventAt.slice(0, 10)}`;
}

export function mergeEconomicEvents(
  live: EconomicEvent[],
  scheduled: EconomicEvent[],
): EconomicEvent[] {
  const byKey = new Map<string, EconomicEvent>();
  for (const row of scheduled) byKey.set(mergeKey(row), row);
  for (const row of live) {
    // Live always wins (has real figures when present).
    byKey.set(mergeKey(row), row);
  }
  return [...byKey.values()].sort(
    (a, b) => Date.parse(a.eventAt) - Date.parse(b.eventAt),
  );
}

/** Warm-instance cache — Faireconomy/Cloudflare rate-limits (429) datacenter IPs. */
let liveFeedMemory: { rows: LiveRow[]; at: number } | null = null;
let liveFeedInflight: Promise<LiveFeedResult> | null = null;
const LIVE_FEED_FRESH_MS = 5 * 60_000;
const LIVE_FEED_STALE_MS = 45 * 60_000;

const LIVE_FEED_HEADERS: HeadersInit = {
  Accept: "application/json",
  "Accept-Language": "en-US,en;q=0.9",
  // Avoid UA strings that include "vercel" — those get 429 more often.
  "User-Agent":
    "Mozilla/5.0 (compatible; LumoedgeCalendar/1.1; +https://lumoedge.com)",
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type FeedStatus = "live" | "cached" | "degraded";

export type LiveFeedResult = {
  rows: LiveRow[];
  status: FeedStatus;
};

/**
 * Fetch the live week JSON with retries + last-good fallback.
 * Never invents rows — empty only when upstream and cache both fail.
 */
export async function fetchLiveCalendarRows(
  fetchFn: typeof fetch = fetch,
): Promise<LiveRow[]> {
  const result = await fetchLiveCalendarFeed(fetchFn);
  return result.rows;
}

export async function fetchLiveCalendarFeed(
  fetchFn: typeof fetch = fetch,
): Promise<LiveFeedResult> {
  const now = Date.now();
  if (
    liveFeedMemory &&
    liveFeedMemory.rows.length > 0 &&
    now - liveFeedMemory.at < LIVE_FEED_FRESH_MS
  ) {
    return { rows: liveFeedMemory.rows, status: "cached" };
  }

  // Coalesce concurrent callers on a warm instance (calendar poll + parallel tabs).
  if (!liveFeedInflight) {
    liveFeedInflight = (async () => {
      try {
        return await pullLiveCalendarFeed(fetchFn);
      } finally {
        liveFeedInflight = null;
      }
    })();
  }
  return liveFeedInflight;
}

async function pullLiveCalendarFeed(
  fetchFn: typeof fetch,
): Promise<LiveFeedResult> {
  const now = Date.now();
  if (
    liveFeedMemory &&
    liveFeedMemory.rows.length > 0 &&
    now - liveFeedMemory.at < LIVE_FEED_FRESH_MS
  ) {
    return { rows: liveFeedMemory.rows, status: "cached" };
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 9000);
    try {
      const res = await fetchFn(LIVE_CALENDAR_URL, {
        headers: LIVE_FEED_HEADERS,
        signal: ctrl.signal,
        // Do not cache error/empty responses in the platform data cache.
        cache: "no-store",
      });
      if (res.status === 429 || res.status >= 500) {
        await sleep(500 * 2 ** attempt + Math.floor(Math.random() * 200));
        continue;
      }
      if (!res.ok) {
        await sleep(250 * 2 ** attempt);
        continue;
      }
      const data = (await res.json()) as unknown;
      if (Array.isArray(data) && data.length > 0) {
        const rows = data as LiveRow[];
        liveFeedMemory = { rows, at: Date.now() };
        return { rows, status: "live" };
      }
    } catch {
      await sleep(300 * 2 ** attempt);
    } finally {
      clearTimeout(timer);
    }
  }

  if (liveFeedMemory && liveFeedMemory.rows.length > 0) {
    return { rows: liveFeedMemory.rows, status: "cached" };
  }

  return { rows: [], status: "degraded" };
}

export type EconomicCalendarPayload = {
  ok: true;
  pair: typeof PAIR;
  subtitle: string;
  displayMonth: string;
  nextMonthLoaded: boolean;
  source: string;
  feedStatus: FeedStatus;
  fetchedAt: string;
  events: EconomicEvent[];
};

function monthKeyInSast(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SAST_TZ,
    year: "numeric",
    month: "2-digit",
  }).format(new Date(ms));
}

function monthLabel(ms: number): string {
  return new Intl.DateTimeFormat("en-ZA", {
    timeZone: SAST_TZ,
    month: "long",
    year: "numeric",
  }).format(new Date(ms));
}

function monthBoundsSast(yearMonth: string): { startMs: number; endMs: number } {
  // yearMonth = YYYY-MM — use UTC month edges expanded for TZ safety.
  const [y, m] = yearMonth.split("-").map(Number);
  const start = Date.UTC(y, m - 1, 1, 0, 0, 0);
  const end = Date.UTC(y, m, 1, 0, 0, 0) - 1;
  return {
    startMs: start - 12 * 3600_000,
    endMs: end + 12 * 3600_000,
  };
}

export async function buildEconomicCalendar(
  nowMs: number = Date.now(),
  fetchFn: typeof fetch = fetch,
): Promise<EconomicCalendarPayload> {
  const feed = await fetchLiveCalendarFeed(fetchFn);
  const liveRows = feed.rows;
  const feedStatus = feed.status;
  const live = liveRows
    .map((row) => mapRow(row, "live", nowMs))
    .filter((row): row is EconomicEvent => Boolean(row));

  let displayMonth = monthKeyInSast(nowMs);
  let nextMonthLoaded = false;

  const upcomingInMonth = (month: string, rows: EconomicEvent[]) =>
    rows.filter((e) => {
      const key = monthKeyInSast(Date.parse(e.eventAt));
      return key === month && Date.parse(e.eventAt) >= nowMs - 2 * 3600_000;
    });

  // Horizon: rest of this month + next month for major USD events.
  const thisBounds = monthBoundsSast(displayMonth);
  const [yy, mm] = displayMonth.split("-").map(Number);
  const nextMonthDate = new Date(Date.UTC(yy, mm, 1));
  const nextMonth = monthKeyInSast(nextMonthDate.getTime());
  const nextBounds = monthBoundsSast(nextMonth);

  const liveMaxMs = live.reduce((max, row) => {
    const at = Date.parse(row.eventAt);
    return Number.isFinite(at) && at > max ? at : max;
  }, 0);

  // Only schedule beyond the live week (or from now if feed empty).
  const scheduleFrom = Math.max(nowMs + 60_000, liveMaxMs + 60_000);
  let scheduleTo = thisBounds.endMs;

  // Auto-load next month near month-end or when few highs remain after live week.
  const dayOfMonth = Number(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: SAST_TZ,
      day: "2-digit",
    }).format(new Date(nowMs)),
  );
  const liveUpcomingHigh = upcomingInMonth(displayMonth, live).filter(
    (e) => e.impact === "HIGH" && Date.parse(e.eventAt) >= nowMs,
  );
  if (liveUpcomingHigh.length < 3 || dayOfMonth >= 16) {
    scheduleTo = nextBounds.endMs;
    nextMonthLoaded = true;
  }

  const scheduled = scheduledMajorEvents(scheduleFrom, scheduleTo)
    .map((row) => mapRow(row, "schedule", nowMs))
    .filter((row): row is EconomicEvent => Boolean(row));

  let events = mergeEconomicEvents(live, scheduled).filter((e) => {
    const key = monthKeyInSast(Date.parse(e.eventAt));
    if (key === displayMonth) return true;
    if (nextMonthLoaded && key === nextMonth) return true;
    // Always keep near-term live week items even if month edges odd.
    if (e.source === "live" && Math.abs(Date.parse(e.eventAt) - nowMs) < 10 * 86_400_000) {
      return true;
    }
    return false;
  });

  // If current month has no upcoming at all, flip display focus to next month.
  const upcomingNow = events.filter((e) => Date.parse(e.eventAt) >= nowMs);
  if (
    upcomingInMonth(displayMonth, upcomingNow).length === 0 &&
    upcomingInMonth(nextMonth, upcomingNow).length > 0
  ) {
    displayMonth = nextMonth;
    nextMonthLoaded = true;
  }

  // Nearest upcoming first, then recently released (newest past next).
  events = events.sort((a, b) => {
    const aAt = Date.parse(a.eventAt);
    const bAt = Date.parse(b.eventAt);
    const aFuture = aAt >= nowMs;
    const bFuture = bAt >= nowMs;
    if (aFuture !== bFuture) return aFuture ? -1 : 1;
    if (aFuture && bFuture) return aAt - bAt;
    return bAt - aAt;
  });

  const sourceBase =
    "Faireconomy Forex Factory week feed + scheduled major USD events";
  const source =
    feedStatus === "live"
      ? sourceBase
      : feedStatus === "cached"
        ? `${sourceBase} (cached live week)`
        : `${sourceBase} (live week unavailable — schedule only)`;

  return {
    ok: true,
    pair: PAIR,
    subtitle: `Signals from lumoedge · ${PAIR} directions for this month`,
    displayMonth: monthLabel(
      Date.UTC(
        Number(displayMonth.slice(0, 4)),
        Number(displayMonth.slice(5, 7)) - 1,
        15,
      ),
    ),
    nextMonthLoaded,
    source,
    feedStatus,
    fetchedAt: new Date(nowMs).toISOString(),
    events,
  };
}
