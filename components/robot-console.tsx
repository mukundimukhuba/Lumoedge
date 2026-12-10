"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  clearAccessSession,
  getActivatedEaServerSnapshot,
  getActivatedEaSnapshot,
  loadAccessSession,
  normalizeEmail,
  saveAccessSession,
  subscribeAccessStore,
} from "@/lib/access-store";
import {
  hasSubscriptionAccess,
  loadActiveBrokerLink,
  newBrokerConnection,
  saveActiveBrokerLink,
  type ActiveBrokerLink,
  type CalendarEvent,
  type ManagedEa,
  type TradePush,
} from "@/lib/admin-store";
import {
  clampLotsize,
  clampTrades,
  loadAllowedSymbols,
  saveAllowedSymbols,
  type AllowedSymbol,
  LOT_MAX,
  LOT_MIN,
  TRADES_MAX,
  TRADES_MIN,
} from "@/lib/allowed-symbols";
import {
  consumeScanQuota,
  fetchScanQuota,
  scanChartViaApi,
  scanChartWithTesseract,
  tradeCommentForEa,
  type ChartScanResult,
  type ScanDirection,
  type ScanQuotaClient,
} from "@/lib/chart-scan";
import {
  DAILY_SCAN_LIMIT,
  SCAN_LIMIT_MESSAGE,
  johannesburgDayKey,
} from "@/lib/scan-quota";
import { brokerLogoUrl } from "@/lib/mt5-brokers";
import {
  takeProfitForIndex,
  type TradeLevels,
} from "@/lib/mt5-levels";
import { getOrCreateDeviceId, invalidateLocalDeviceId } from "@/lib/device-id";
import {
  AutoTradeEngineOverlay,
  mergeMt5HistoryIntoEngine,
} from "@/components/auto-trade-engine";
import {
  formatPositionLine,
  type Mt5HistoryTrade,
  type Mt5LivePosition,
} from "@/lib/mt5-trades";
import {
  remoteClaimDevice,
  remoteDismissTrade,
  remoteFetchCalendar,
  remoteFindEa,
  remoteFindSubscriber,
  remoteKeyByCode,
  remoteMarkCalendarFlashed,
  remotePendingTrade,
  remoteRecordBroker,
  remoteRemoveBroker,
} from "@/lib/remote-admin";

type PositionsApiOk = {
  ok: true;
  openCount: number;
  openProfit: number;
  positions: Mt5LivePosition[];
  history: Mt5HistoryTrade[];
  source?: string;
  historySource?: string;
  error?: string;
  code?: string;
};

type PositionsApiErr = {
  ok: false;
  error?: string;
  code?: string;
};

async function fetchMt5Positions(): Promise<PositionsApiOk | PositionsApiErr> {
  const broker = loadActiveBrokerLink();
  if (!broker?.token) {
    return {
      ok: false,
      error: "No ConnectEx token. Connect broker under metatrader.",
      code: "RECONNECT",
    };
  }
  const params = new URLSearchParams({ id: broker.token });
  if (broker.apiBase) params.set("apiBase", broker.apiBase);
  try {
    const response = await fetch(`/api/brokers/positions?${params}`, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    const payload = (await response.json()) as PositionsApiOk | PositionsApiErr;
    if (!response.ok || !payload.ok) {
      return {
        ok: false,
        error:
          ("error" in payload && payload.error) ||
          "Failed to sync MT5 positions.",
        code: ("code" in payload && payload.code) || undefined,
      };
    }
    return payload;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Positions sync failed.",
    };
  }
}

type ActionId = "start" | "symbols" | "scan" | "remove" | "add";
type ConsoleView = "home" | "symbols" | "scan" | "metatrader" | "settings";
type BottomNavId = "home" | "metatrader" | "settings";

const ACTIONS: {
  id: Exclude<ActionId, "add">;
  label: string;
  hint?: string;
}[] = [
  { id: "start", label: "START", hint: "Auto Trade Engine — scan Quotes & OrderSend." },
  { id: "symbols", label: "SYMBOLS" },
  { id: "scan", label: "SCAN" },
  {
    id: "remove",
    label: "REMOVE",
    hint: "Log out — local access cleared. Superadmin must Reactivate email to unlock again.",
  },
];

const ALLOW_SYMBOLS: {
  symbol: string;
  name: string;
  bid: string;
  ask: string;
  change: string;
  up: boolean;
}[] = [
  {
    symbol: "XAUUSD",
    name: "Gold / USD",
    bid: "2,641.18",
    ask: "2,641.42",
    change: "+0.34%",
    up: true,
  },
  {
    symbol: "GBPUSD",
    name: "Cable",
    bid: "1.2714",
    ask: "1.2716",
    change: "-0.08%",
    up: false,
  },
  {
    symbol: "EURUSD",
    name: "Euro / USD",
    bid: "1.0842",
    ask: "1.0843",
    change: "+0.05%",
    up: true,
  },
  {
    symbol: "USDJPY",
    name: "USD / Yen",
    bid: "151.22",
    ask: "151.24",
    change: "+0.12%",
    up: true,
  },
  {
    symbol: "NAS100",
    name: "US Tech 100",
    bid: "21,084.5",
    ask: "21,086.0",
    change: "-0.21%",
    up: false,
  },
  {
    symbol: "US30",
    name: "Wall Street 30",
    bid: "44,218",
    ask: "44,222",
    change: "+0.09%",
    up: true,
  },
];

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

function ConsoleEaHeroBackground({
  src,
  isDataUrl,
  blurred,
  showFilament,
}: {
  src: string;
  isDataUrl: boolean;
  blurred: boolean;
  showFilament: boolean;
}) {
  // Soften the ink wash when blurred so the 60% EA blur stays readable behind panels.
  const wash = blurred
    ? "bg-[radial-gradient(72%_50%_at_50%_18%,rgba(255,106,42,0.08),transparent_60%),linear-gradient(180deg,rgba(6,8,12,0.28)_0%,rgba(6,8,12,0.45)_42%,rgba(6,8,12,0.72)_100%)]"
    : "bg-[radial-gradient(72%_50%_at_50%_18%,rgba(255,106,42,0.1),transparent_60%),linear-gradient(180deg,rgba(6,8,12,0.22)_0%,rgba(6,8,12,0.06)_24%,rgba(6,8,12,0.42)_56%,rgba(6,8,12,0.96)_100%)]";

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div
        className={`console-hero-blur-wrap${blurred ? " is-blurred" : ""}`}
      >
        {isDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt=""
            className="console-hero-media absolute inset-0 h-full w-full object-cover object-[center_top]"
          />
        ) : (
          <Image
            src={src}
            alt=""
            fill
            priority
            sizes="100vw"
            className="console-hero-media object-cover object-[center_top]"
          />
        )}
      </div>
      <div className={`absolute inset-0 ${wash}`} />
      {showFilament ? (
        <div className="console-filament pointer-events-none absolute inset-x-0 top-[8%] mx-auto h-[40%] w-[min(100vw,34rem)] opacity-50" />
      ) : null}
    </div>
  );
}

function ConsoleBottomNav({
  active,
  onHome,
  onMetatrader,
  onSettings,
}: {
  active: BottomNavId;
  onHome: () => void;
  onMetatrader: () => void;
  onSettings: () => void;
}) {
  return (
    <nav
      className="mt-4 grid grid-cols-3 items-center pb-[max(0.85rem,env(safe-area-inset-bottom))]"
      aria-label="Console navigation"
    >
      <button
        type="button"
        onClick={onMetatrader}
        className={`justify-self-start text-[0.68rem] font-semibold tracking-[0.12em] lowercase transition-colors sm:text-[0.72rem] ${
          active === "metatrader" ? "text-ivory" : "text-fog hover:text-mist"
        }`}
      >
        metatrader
      </button>
      <button
        type="button"
        onClick={onHome}
        className={`justify-self-center text-[0.72rem] font-semibold tracking-[0.18em] uppercase transition-colors ${
          active === "home" ? "text-ivory" : "text-fog hover:text-mist"
        }`}
      >
        Home
      </button>
      <button
        type="button"
        onClick={onSettings}
        className={`justify-self-end text-[0.72rem] font-semibold tracking-[0.14em] transition-colors ${
          active === "settings" ? "text-ivory" : "text-fog hover:text-mist"
        }`}
      >
        Settings
      </button>
    </nav>
  );
}

function SymbolsPanel({ onBack }: { onBack: () => void }) {
  const [tab, setTab] = useState<"allow" | "allowed">("allow");
  const [query, setQuery] = useState("");
  const [allowed, setAllowed] = useState<AllowedSymbol[]>(() =>
    typeof window === "undefined" ? [] : loadAllowedSymbols(),
  );
  const [selected, setSelected] = useState<{
    symbol: string;
    name: string;
  } | null>(null);
  const [lotsize, setLotsize] = useState("0.01");
  const [trades, setTrades] = useState("1");
  const [formError, setFormError] = useState<string | null>(null);
  const lotInputRef = useRef<HTMLInputElement>(null);

  function commitAllowed(next: AllowedSymbol[]) {
    setAllowed(next);
    saveAllowedSymbols(next);
  }

  const typedSymbol = query.trim();
  const normalizedQuery = typedSymbol.toLowerCase();
  const showSearchSave = typedSymbol.length > 0;

  const allowList = ALLOW_SYMBOLS.filter(
    (row) => !allowed.some((item) => item.symbol === row.symbol),
  ).filter((row) => {
    if (!normalizedQuery) return true;
    return (
      row.symbol.toLowerCase().includes(normalizedQuery) ||
      row.name.toLowerCase().includes(normalizedQuery)
    );
  });

  const allowedList = allowed.filter((item) => {
    if (!normalizedQuery) return true;
    return (
      item.symbol.toLowerCase().includes(normalizedQuery) ||
      item.name.toLowerCase().includes(normalizedQuery)
    );
  });

  function selectSymbol(row: { symbol: string; name: string }) {
    setSelected(row);
    setLotsize("0.01");
    setTrades("1");
    setFormError(null);
  }

  function cancelDraft() {
    setSelected(null);
    setFormError(null);
  }

  useEffect(() => {
    if (!selected) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => lotInputRef.current?.focus(), 40);
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSelected(null);
        setFormError(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [selected]);

  function saveSymbol(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;

    const lotValue = clampLotsize(lotsize.trim());
    const tradesValue = clampTrades(trades.trim());

    if (lotValue === null) {
      setFormError(`Lot size must be between ${LOT_MIN} and ${LOT_MAX}.`);
      return;
    }
    if (tradesValue === null) {
      setFormError(
        `Trades must be a whole number from ${TRADES_MIN} to ${TRADES_MAX}.`,
      );
      return;
    }

    commitAllowed([
      ...allowed.filter((item) => item.symbol !== selected.symbol),
      {
        symbol: selected.symbol,
        name: selected.name,
        lotsize: String(lotValue),
        trades: String(tradesValue),
      },
    ]);
    setSelected(null);
    setFormError(null);
    setQuery("");
    setTab("allowed");
  }

  function removeAllowed(symbol: string) {
    commitAllowed(allowed.filter((item) => item.symbol !== symbol));
    if (selected?.symbol === symbol) cancelDraft();
  }

  function beginSaveTypedSymbol() {
    const raw = typedSymbol;
    if (!raw) return;

    const exactAllowed = allowed.find(
      (item) => item.symbol.toLowerCase() === normalizedQuery,
    );
    if (exactAllowed) {
      setTab("allowed");
      return;
    }

    const catalogMatch = ALLOW_SYMBOLS.find(
      (row) => row.symbol.toLowerCase() === normalizedQuery,
    );
    if (catalogMatch) {
      selectSymbol(catalogMatch);
      return;
    }

    // Custom / edited symbol (e.g. Xauusd.cent) → configure modal then Allowed
    selectSymbol({
      symbol: raw.toUpperCase(),
      name: "Custom symbol",
    });
  }

  return (
    <div className="console-panel relative z-10 flex min-h-dvh flex-col bg-ink/95 text-ivory backdrop-blur-md">
      <header className="flex items-center justify-between px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-3 sm:px-8">
        <button
          type="button"
          onClick={onBack}
          className="text-[0.7rem] font-semibold tracking-[0.22em] text-ivory/80 uppercase transition-colors hover:text-ivory"
        >
          Back
        </button>
        <span className="text-[0.65rem] font-medium tracking-[0.28em] text-mist uppercase">
          Symbols
        </span>
      </header>

      <div className="mx-auto w-full max-w-3xl flex-1 px-4 pb-8 sm:px-8">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-ivory sm:text-3xl">
          Quotes
        </h1>

        <div
          className="mt-4 flex rounded-full bg-ink-elevated p-1"
          role="tablist"
          aria-label="Symbol lists"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "allow"}
            onClick={() => setTab("allow")}
            className={`flex-1 rounded-full px-3 py-2.5 text-center text-[0.72rem] font-semibold tracking-[0.04em] transition-colors sm:text-sm ${
              tab === "allow"
                ? "bg-[linear-gradient(90deg,var(--cta-from),var(--cta-to))] text-ink"
                : "text-fog hover:text-mist"
            }`}
          >
            Allow Symbols
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "allowed"}
            onClick={() => setTab("allowed")}
            className={`flex-1 rounded-full px-3 py-2.5 text-center text-[0.72rem] font-semibold tracking-[0.04em] transition-colors sm:text-sm ${
              tab === "allowed"
                ? "bg-[linear-gradient(90deg,var(--cta-from),var(--cta-to))] text-ink"
                : "text-fog hover:text-mist"
            }`}
          >
            Allowed Symbols
          </button>
        </div>

        <div className="mt-4 flex items-center gap-2">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Search symbols</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  beginSaveTypedSymbol();
                }
              }}
              placeholder="Type or edit a symbol, e.g. XAUUSD.mic"
              className={`w-full rounded-full border bg-[#151a22] py-3.5 text-sm text-ivory outline-none placeholder:text-fog/80 focus:border-signal/45 ${
                showSearchSave ? "border-signal/55 pl-5 pr-14" : "border-line px-5"
              }`}
            />
            {showSearchSave ? (
              <button
                type="button"
                onClick={beginSaveTypedSymbol}
                aria-label="Save symbol"
                className="absolute top-1/2 right-2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-ivory transition-colors hover:bg-white/10"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-5 w-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden
                >
                  <path d="M5 12.5 10 17.5 19 7.5" />
                </svg>
              </button>
            ) : null}
          </label>
          {showSearchSave ? (
            <button
              type="button"
              onClick={beginSaveTypedSymbol}
              className="console-cta shrink-0 rounded-full px-4 py-3 text-[0.68rem] font-semibold tracking-[0.14em] text-ivory uppercase"
            >
              Save
            </button>
          ) : null}
        </div>

        <div className="mt-6 grid grid-cols-2 items-start gap-3 sm:gap-6">
          <section
            className={`min-w-0 border-r border-line pr-3 sm:pr-6 ${
              tab === "allow" ? "opacity-100" : "opacity-55"
            }`}
            aria-labelledby="allow-symbol-heading"
          >
            <h2
              id="allow-symbol-heading"
              className="text-[0.62rem] font-semibold tracking-[0.16em] text-mist uppercase sm:text-[0.7rem] sm:tracking-[0.22em]"
            >
              Allow symbol
            </h2>
            <ul className="mt-3 divide-y divide-line border-y border-line">
              {allowList.length === 0 ? (
                <li className="py-4 text-xs text-fog sm:text-sm">
                  {normalizedQuery
                    ? "No matching symbols to allow."
                    : "Every listed symbol is already allowed."}
                </li>
              ) : (
                allowList.map((row) => (
                  <li key={row.symbol}>
                    <button
                      type="button"
                      onClick={() => {
                        setTab("allow");
                        selectSymbol(row);
                      }}
                      className="flex w-full flex-col gap-1 py-3 text-left transition-colors hover:bg-white/[0.02] sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:py-3.5"
                    >
                      <div className="min-w-0">
                        <p className="text-[0.8rem] font-semibold tracking-[0.06em] text-ivory sm:text-sm sm:tracking-[0.08em]">
                          {row.symbol}
                        </p>
                        <p className="mt-0.5 text-[0.65rem] text-fog sm:text-xs">
                          {row.name}
                        </p>
                      </div>
                      <div className="sm:text-right">
                        <p className="text-[0.7rem] tabular-nums text-mist sm:text-sm">
                          {row.bid}
                          <span className="text-fog"> / </span>
                          {row.ask}
                        </p>
                        <p
                          className={`mt-0.5 text-[0.65rem] font-medium tabular-nums sm:text-xs ${
                            row.up ? "text-edge" : "text-signal"
                          }`}
                        >
                          {row.change}
                        </p>
                      </div>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </section>

          <section
            className={`min-w-0 pl-1 sm:pl-0 ${
              tab === "allowed" ? "opacity-100" : "opacity-55"
            }`}
            aria-labelledby="allowed-symbol-heading"
          >
            <h2
              id="allowed-symbol-heading"
              className="text-[0.62rem] font-semibold tracking-[0.16em] text-mist uppercase sm:text-[0.7rem] sm:tracking-[0.22em]"
            >
              Allowed symbol
            </h2>
            {allowedList.length === 0 ? (
              <p className="mt-3 border border-dashed border-line px-3 py-4 text-xs leading-relaxed text-fog sm:text-sm">
                {normalizedQuery
                  ? "No matching allowed symbols."
                  : "No allowed symbols yet. Select one on the left, set lot size and trades, then Save."}
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-line border-y border-line">
                {allowedList.map((item) => (
                  <li
                    key={item.symbol}
                    className="flex items-start justify-between gap-2 py-3 sm:gap-3 sm:py-3.5"
                  >
                    <div className="min-w-0">
                      <p className="text-[0.8rem] font-semibold tracking-[0.06em] text-ivory sm:text-sm sm:tracking-[0.08em]">
                        {item.symbol}
                      </p>
                      <p className="mt-0.5 text-[0.65rem] text-fog sm:text-xs">
                        {item.name}
                      </p>
                      <p className="mt-1.5 text-[0.65rem] tabular-nums text-mist sm:text-xs">
                        Lot {item.lotsize}
                        <span className="text-fog"> · </span>
                        Trades {item.trades}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeAllowed(item.symbol)}
                      className="shrink-0 pt-0.5 text-[0.58rem] font-semibold tracking-[0.12em] text-fog uppercase transition-colors hover:text-signal sm:text-[0.65rem] sm:tracking-[0.16em]"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {selected ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 py-8 backdrop-blur-sm"
          role="presentation"
          onClick={cancelDraft}
        >
          <form
            onSubmit={saveSymbol}
            role="dialog"
            aria-modal="true"
            aria-labelledby="configure-symbol-heading"
            onClick={(event) => event.stopPropagation()}
            className="max-h-[min(85dvh,36rem)] w-full max-w-md overflow-y-auto border border-line bg-ink-elevated px-5 py-6 shadow-[0_20px_60px_rgba(0,0,0,0.45)]"
          >
            <h3
              id="configure-symbol-heading"
              className="text-lg font-semibold tracking-[0.06em] text-ivory"
            >
              Configure {selected.symbol}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-fog">
              Choosing a symbol does not save it. Lot {LOT_MIN}–{LOT_MAX},
              trades {TRADES_MIN}–{TRADES_MAX}, then Save for Auto Trade.
            </p>
            <div className="mt-5 grid gap-4">
              <label className="block text-xs tracking-[0.12em] text-fog uppercase">
                Lot size ({LOT_MIN}–{LOT_MAX})
                <input
                  ref={lotInputRef}
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min={LOT_MIN}
                  max={LOT_MAX}
                  value={lotsize}
                  onChange={(event) => setLotsize(event.target.value)}
                  className="mt-2 w-full border border-line bg-ink px-3 py-2.5 text-sm normal-case tracking-normal text-ivory outline-none focus:border-signal/50"
                />
              </label>
              <label className="block text-xs tracking-[0.12em] text-fog uppercase">
                Trades ({TRADES_MIN}–{TRADES_MAX})
                <input
                  type="number"
                  inputMode="numeric"
                  step="1"
                  min={TRADES_MIN}
                  max={TRADES_MAX}
                  value={trades}
                  onChange={(event) => setTrades(event.target.value)}
                  className="mt-2 w-full border border-line bg-ink px-3 py-2.5 text-sm normal-case tracking-normal text-ivory outline-none focus:border-signal/50"
                />
              </label>
            </div>
            {formError ? (
              <p className="mt-3 text-xs text-signal" role="alert">
                {formError}
              </p>
            ) : null}
            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="submit"
                className="console-cta inline-flex flex-1 items-center justify-center rounded-full px-5 py-3 text-xs font-semibold tracking-[0.16em] text-ivory uppercase"
              >
                Save
              </button>
              <button
                type="button"
                onClick={cancelDraft}
                className="inline-flex items-center justify-center rounded-full border border-line px-5 py-3 text-xs font-semibold tracking-[0.16em] text-mist uppercase transition-colors hover:text-ivory"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}

function ScannerRadar({ previewUrl }: { previewUrl: string | null }) {
  return (
    <div className="relative mx-auto mt-6 aspect-square w-[min(100%,18.5rem)]">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-[-12%] rounded-full bg-[radial-gradient(circle,color-mix(in_oklab,var(--cta-from)_35%,transparent)_0%,transparent_68%)] blur-md"
      />
      <svg
        viewBox="0 0 200 200"
        className="relative z-10 h-full w-full"
        aria-hidden
      >
        <defs>
          <radialGradient id="radar-fade" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--cta-from)" stopOpacity="0.18" />
            <stop offset="70%" stopColor="var(--cta-from)" stopOpacity="0.05" />
            <stop offset="100%" stopColor="var(--cta-from)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="100" cy="100" r="96" fill="url(#radar-fade)" />
        {[30, 52, 74, 96].map((r) => (
          <circle
            key={r}
            cx="100"
            cy="100"
            r={r}
            fill="none"
            stroke="var(--cta-from)"
            strokeOpacity="0.55"
            strokeWidth="1"
          />
        ))}
        <line
          x1="100"
          y1="4"
          x2="100"
          y2="196"
          stroke="var(--cta-from)"
          strokeOpacity="0.45"
          strokeWidth="1"
        />
        <line
          x1="4"
          y1="100"
          x2="196"
          y2="100"
          stroke="var(--cta-from)"
          strokeOpacity="0.45"
          strokeWidth="1"
        />
        <g className="console-radar-sweep origin-center">
          <path
            d="M100 100 L100 8 A92 92 0 0 1 168 42 Z"
            fill="var(--cta-from)"
            fillOpacity="0.22"
          />
          <line
            x1="100"
            y1="100"
            x2="100"
            y2="8"
            stroke="var(--cta-from)"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>
        <circle cx="100" cy="100" r="3.5" fill="var(--cta-from)" />
      </svg>
      {previewUrl ? (
        <div className="pointer-events-none absolute inset-[18%] overflow-hidden rounded-full border border-[color-mix(in_oklab,var(--cta-from)_40%,transparent)]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewUrl}
            alt=""
            className="h-full w-full object-cover opacity-80"
          />
        </div>
      ) : null}
    </div>
  );
}

type ScanDetection = ChartScanResult;

type ScanHistoryRow = {
  id: string;
  at: string;
  symbol: string;
  direction: ScanDirection;
  lotsize: string;
  trades: number;
  executed: boolean;
  detail: string;
};

function formatLevel(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  if (value >= 100) return value.toFixed(2);
  if (value >= 10) return value.toFixed(3);
  return value.toFixed(5);
}

function ScanPanel({
  onBack,
  eaName,
  eaSymbols,
}: {
  onBack: () => void;
  eaName: string | null;
  eaSymbols: string[];
}) {
  const uploadId = useId();
  const cameraId = useId();
  const uploadRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [lotsize, setLotsize] = useState("0.01");
  const [trades, setTrades] = useState("1");
  // Default OFF so symbol/direction can be reviewed/edited before OrderSend
  const [autoOpenTrades, setAutoOpenTrades] = useState(false);
  const [radarReady, setRadarReady] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [detection, setDetection] = useState<ScanDetection | null>(null);
  const [levels, setLevels] = useState<TradeLevels | null>(null);
  const [levelsLoading, setLevelsLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [executing, setExecuting] = useState(false);
  const [executeNote, setExecuteNote] = useState<string | null>(null);
  const [quota, setQuota] = useState<ScanQuotaClient | null>(null);
  const [quotaLoading, setQuotaLoading] = useState(true);
  const [history, setHistory] = useState<ScanHistoryRow[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const key = `lumoedge.scan.history.${johannesburgDayKey()}`;
      const raw = window.localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as ScanHistoryRow[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const autoFiredRef = useRef<string | null>(null);

  const session = loadAccessSession();
  const scanEmail = normalizeEmail(session.email);
  const scanDeviceId =
    typeof window !== "undefined" ? getOrCreateDeviceId() : "";

  const lotOk = Number(lotsize) > 0 && Number.isFinite(Number(lotsize));
  const tradesCount = Math.floor(Number(trades));
  const tradesOk = Number.isFinite(tradesCount) && tradesCount >= 1 && tradesCount <= 20;
  const remaining =
    quota?.remaining ??
    Math.max(0, DAILY_SCAN_LIMIT - history.length);
  const atLimit = remaining <= 0;
  const canUpload = lotOk && tradesOk && !atLimit;

  useEffect(() => {
    let cancelled = false;
    async function loadQuota() {
      if (!scanEmail || !scanDeviceId) {
        if (!cancelled) {
          setQuota({
            used: 0,
            remaining: DAILY_SCAN_LIMIT,
            limit: DAILY_SCAN_LIMIT,
            dayKey: johannesburgDayKey(),
            timezone: "Africa/Johannesburg",
          });
          setQuotaLoading(false);
        }
        return;
      }
      setQuotaLoading(true);
      const result = await fetchScanQuota({
        email: scanEmail,
        deviceId: scanDeviceId,
      });
      if (cancelled) return;
      if (result.ok) {
        setQuota(result.quota);
      } else if (result.quota) {
        setQuota(result.quota);
      }
      setQuotaLoading(false);
    }
    void loadQuota();
    return () => {
      cancelled = true;
    };
  }, [scanEmail, scanDeviceId]);

  useEffect(() => {
    if (previewUrl) return;
    const readyTimer = window.setTimeout(() => setRadarReady(true), 1600);
    return () => window.clearTimeout(readyTimer);
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function persistHistory(rows: ScanHistoryRow[]) {
    setHistory(rows);
    try {
      const key = `lumoedge.scan.history.${johannesburgDayKey()}`;
      window.localStorage.setItem(key, JSON.stringify(rows.slice(0, 40)));
    } catch {
      // ignore
    }
  }

  async function loadTradeLevels(signal: ScanDetection): Promise<TradeLevels | null> {
    const broker = loadActiveBrokerLink();
    if (!broker?.token) {
      setLevels(null);
      return null;
    }
    setLevelsLoading(true);
    try {
      const response = await fetch("/api/brokers/plan", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        cache: "no-store",
        body: JSON.stringify({
          token: broker.token,
          apiBase: broker.apiBase || undefined,
          symbol: signal.symbol,
          direction: signal.direction,
        }),
      });
      const payload = (await response.json()) as {
        ok?: boolean;
        levels?: TradeLevels;
        error?: string;
        code?: string;
        symbol?: string;
      };
      if (!response.ok || !payload.ok || !payload.levels) {
        setLevels(null);
        if (payload.code === "RECONNECT") {
          setFormError(
            payload.error ||
              "MT5 session invalid — reconnect under metatrader.",
          );
        }
        return null;
      }
      setLevels(payload.levels);
      if (payload.symbol && payload.symbol !== signal.symbol) {
        setDetection({ ...signal, symbol: payload.symbol });
      }
      return payload.levels;
    } catch {
      setLevels(null);
      return null;
    } finally {
      setLevelsLoading(false);
    }
  }

  async function runScan(file: File) {
    setScanning(true);
    setDetection(null);
    setLevels(null);
    setExecuteNote(null);
    setFormError(null);
    autoFiredRef.current = null;

    if (!scanEmail || !scanDeviceId) {
      setFormError("Activate your license on this device before scanning.");
      setScanning(false);
      return null;
    }

    const reserved = await consumeScanQuota({
      email: scanEmail,
      deviceId: scanDeviceId,
    });
    if (!reserved.ok) {
      if (reserved.quota) setQuota(reserved.quota);
      setFormError(
        reserved.code === "SCAN_LIMIT"
          ? SCAN_LIMIT_MESSAGE
          : reserved.error || SCAN_LIMIT_MESSAGE,
      );
      setScanning(false);
      return null;
    }
    setQuota(reserved.quota);

    await new Promise((resolve) => window.setTimeout(resolve, 600));

    let result: ScanDetection | null = null;
    const vision = await scanChartViaApi(file, {
      email: scanEmail,
      deviceId: scanDeviceId,
      quotaReserved: true,
    }).catch((error: unknown) => ({
      ok: false as const,
      error: error instanceof Error ? error.message : "Vision request failed",
    }));
    if (vision.ok) {
      result = vision.result;
      if (vision.quota) setQuota(vision.quota);
    } else {
      const visionError =
        "error" in vision ? vision.error : "Vision unavailable";
      const visionCode = "code" in vision ? vision.code : undefined;
      if ("quota" in vision && vision.quota) setQuota(vision.quota);
      if (visionCode === "SCAN_LIMIT") {
        setFormError(SCAN_LIMIT_MESSAGE);
        setScanning(false);
        return null;
      }
      const ocr = await scanChartWithTesseract(file);
      if (ocr) {
        result = {
          ...ocr,
          reason: `${ocr.reason} · vision skipped`,
        };
        // Soft note only — OCR succeeded
        if (visionCode === "MISSING_OPENAI_API_KEY") {
          setFormError(
            "OPENAI_API_KEY missing on preview — used on-device OCR. Add the secret for Vision.",
          );
        } else if (visionCode === "OPENAI_RATE_LIMIT") {
          setFormError(
            "Cloud chart reading unavailable — used on-device OCR for this scan.",
          );
        }
      } else {
        setFormError(
          visionError ||
            "Could not read chart. Enter symbol and direction manually.",
        );
        result = {
          symbol: eaSymbols[0] || "XAUUSD",
          direction: "buy",
          confidence: 0.2,
          reason: "manual — vision/OCR could not read screenshot",
          source: "manual",
        };
      }
    }

    setDetection(result);
    setScanning(false);
    if (result) {
      void loadTradeLevels(result);
    }
    return result;
  }

  async function executeOrders(signal: ScanDetection) {
    const broker = loadActiveBrokerLink();
    const comment = tradeCommentForEa(eaName);
    if (!broker?.token) {
      const detail =
        "No MT5 session. Open metatrader, Connect with a real login, then Execute again.";
      setFormError(detail);
      persistHistory([
        {
          id: `scan_${Date.now()}`,
          at: new Date().toISOString(),
          symbol: signal.symbol,
          direction: signal.direction,
          lotsize,
          trades: tradesCount,
          executed: false,
          detail: `${detail} · ${comment}`,
        },
        ...history,
      ]);
      return false;
    }
    setExecuting(true);
    setFormError(null);
    setExecuteNote(null);
    let opened = 0;
    let lastError: string | null = null;
    let plan = levels;
    try {
      if (!plan || plan.symbol !== signal.symbol || plan.direction !== signal.direction) {
        plan = await loadTradeLevels(signal);
      }
      if (!plan) {
        lastError =
          "Could not build ATR/structure SL→TP1/TP2/TP3 from M15 bars. Reconnect MT5 or check symbol.";
        setFormError(lastError);
        persistHistory([
          {
            id: `scan_${Date.now()}`,
            at: new Date().toISOString(),
            symbol: signal.symbol,
            direction: signal.direction,
            lotsize,
            trades: tradesCount,
            executed: false,
            detail: `${lastError} · ${comment}`,
          },
          ...history,
        ]);
        return false;
      }

      for (let i = 0; i < tradesCount; i += 1) {
        // Cycle TP1/TP2/TP3 (1R / 1.5R / 2R); single trade uses TP3 (2R).
        const tpIndex = tradesCount === 1 ? 3 : (i % 3) + 1;
        const takeprofit =
          tradesCount === 1 ? plan.tp3 : takeProfitForIndex(plan, i);
        const response = await fetch("/api/brokers/order", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          cache: "no-store",
          body: JSON.stringify({
            token: broker.token,
            apiBase: broker.apiBase || undefined,
            symbol: plan.symbol || signal.symbol,
            direction: signal.direction,
            volume: Number(lotsize),
            comment,
            stoploss: plan.stopLoss,
            takeprofit,
            tpIndex,
          }),
        });
        const payload = (await response.json()) as {
          ok?: boolean;
          error?: string;
          code?: string;
          detail?: string | string[];
        };
        if (!response.ok || !payload.ok) {
          const detailRaw = Array.isArray(payload.detail)
            ? payload.detail.join(" · ")
            : payload.detail;
          const detailText =
            typeof detailRaw === "string"
              ? detailRaw.replace(/https?:\/\/[^\s)·]+/gi, "upstream")
              : detailRaw;
          lastError =
            payload.code === "RECONNECT"
              ? payload.error ||
                "MT5 session invalid — reconnect under metatrader."
              : payload.error ||
                detailText ||
                "OrderSend failed on the trading connection";
          break;
        }
        opened += 1;
      }
      const levelNote = `SL ${formatLevel(plan.stopLoss)} · TP1 ${formatLevel(plan.tp1)} · TP2 ${formatLevel(plan.tp2)} · TP3 ${formatLevel(plan.tp3)}`;
      const detail =
        opened > 0
          ? `OrderSend ${opened}/${tradesCount} · ${levelNote} · ${comment}`
          : `${lastError || "OrderSend failed"} · ${comment}`;
      setExecuteNote(
        opened > 0
          ? `Sent ${opened} ${signal.direction.toUpperCase()} ${plan.symbol} @ ${lotsize} lots · ${levelNote} · ${comment}`
          : detail.replace(/\bfake-token-[^\s)]+/gi, "token").replace(/\bid\s*=\s*[^\s)]+/gi, "id=…"),
      );
      if (opened === 0 && lastError) {
        setFormError(
          lastError.replace(/\bfake-token-[^\s)]+/gi, "token").replace(/\bid\s*=\s*[^\s)]+/gi, "id=…"),
        );
      }
      persistHistory([
        {
          id: `scan_${Date.now()}`,
          at: new Date().toISOString(),
          symbol: signal.symbol,
          direction: signal.direction,
          lotsize,
          trades: tradesCount,
          executed: opened > 0,
          detail,
        },
        ...history,
      ]);
      return opened > 0;
    } catch {
      const detail = `Could not reach the trading connection for OrderSend. · ${comment}`;
      setFormError("Could not reach the trading connection for OrderSend.");
      persistHistory([
        {
          id: `scan_${Date.now()}`,
          at: new Date().toISOString(),
          symbol: signal.symbol,
          direction: signal.direction,
          lotsize,
          trades: tradesCount,
          executed: false,
          detail,
        },
        ...history,
      ]);
      return false;
    } finally {
      setExecuting(false);
    }
  }

  useEffect(() => {
    if (!detection || scanning || !autoOpenTrades || executing) return;
    const stamp = `${detection.symbol}:${detection.direction}:${fileName ?? ""}`;
    if (autoFiredRef.current === stamp) return;
    autoFiredRef.current = stamp;
    void executeOrders(detection);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire once per detection
  }, [detection, scanning, autoOpenTrades]);

  function guardUpload(): boolean {
    if (atLimit) {
      setFormError(SCAN_LIMIT_MESSAGE);
      return false;
    }
    if (!lotOk) {
      setFormError("Enter lot size before uploading a chart.");
      return false;
    }
    if (!tradesOk) {
      setFormError("Enter number of trades (1–20) before uploading.");
      return false;
    }
    setFormError(null);
    return true;
  }

  async function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!guardUpload()) {
      event.target.value = "";
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(file));
    setFileName(file.name);
    await runScan(file);
  }

  function clearPreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setRadarReady(false);
    setPreviewUrl(null);
    setFileName(null);
    setDetection(null);
    setScanning(false);
    setExecuteNote(null);
    setFormError(null);
    autoFiredRef.current = null;
    if (uploadRef.current) uploadRef.current.value = "";
    if (cameraRef.current) cameraRef.current.value = "";
  }

  const statusLabel = scanning
    ? "Scanning"
    : detection
      ? "Signal ready"
      : previewUrl
        ? "Scanning"
        : radarReady
          ? "Ready"
          : "Initialising";

  return (
    <div className="console-panel relative z-10 flex min-h-dvh flex-col bg-ink text-ivory">
      <header className="flex items-center justify-between px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-2 sm:px-8">
        <button
          type="button"
          onClick={onBack}
          className="flex h-9 w-9 items-center justify-center rounded-full border border-line bg-ink-elevated text-ivory"
          aria-label="Back"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" aria-hidden>
            <path
              d="M14.5 6.5 9 12l5.5 5.5"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <span
          className="inline-flex items-center gap-1.5 rounded-full border border-[color-mix(in_oklab,var(--cta-from)_70%,transparent)] px-3 py-1 text-sm font-semibold text-ivory"
          title={`Daily scans remaining · resets 00:00 Africa/Johannesburg · ${quota?.used ?? 0}/${quota?.limit ?? DAILY_SCAN_LIMIT} used`}
          aria-label={`${remaining} scans remaining today`}
        >
          <svg
            viewBox="0 0 24 24"
            className="h-3.5 w-3.5 text-[var(--cta-from)]"
            fill="currentColor"
            aria-hidden
          >
            <path d="M13 2 4 14h6l-1 8 11-14h-7l1-6Z" />
          </svg>
          {quotaLoading ? "…" : remaining}
        </span>
      </header>

      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col px-5 pb-8 sm:px-8">
        <p className="text-[0.65rem] font-semibold tracking-[0.22em] text-fog uppercase">
          Edges
        </p>
        <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-ivory sm:text-3xl">
          Chart Scanner
        </h1>

        <ScannerRadar previewUrl={previewUrl} />

        <p className="mt-4 text-center text-sm font-bold tracking-[0.22em] text-ivory uppercase">
          {statusLabel}
        </p>
        <p className="mt-1 text-center text-xs text-fog">
          {previewUrl
            ? fileName
              ? `Chart locked · ${fileName}`
              : "Chart locked in radar"
            : "Set lot size + trades, then upload an MT5 chart"}
        </p>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
              Lot size
            </span>
            <input
              inputMode="decimal"
              value={lotsize}
              onChange={(event) => {
                setLotsize(event.target.value);
                setFormError(null);
              }}
              placeholder="0.01"
              className="mt-2 w-full rounded-xl border border-line bg-ink-elevated px-3 py-3 text-sm text-ivory outline-none focus:border-signal/45"
            />
          </label>
          <label className="block">
            <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
              Trades
            </span>
            <input
              inputMode="numeric"
              value={trades}
              onChange={(event) => {
                setTrades(event.target.value);
                setFormError(null);
              }}
              placeholder="1"
              className="mt-2 w-full rounded-xl border border-line bg-ink-elevated px-3 py-3 text-sm text-ivory outline-none focus:border-signal/45"
            />
          </label>
        </div>

        <input
          ref={uploadRef}
          id={uploadId}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={onFileChange}
        />
        <input
          ref={cameraRef}
          id={cameraId}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          onChange={onFileChange}
        />

        {atLimit ? (
          <p className="mt-4 text-center text-sm text-signal" role="alert">
            {SCAN_LIMIT_MESSAGE}
          </p>
        ) : null}

        <div className="mt-4 grid grid-cols-2 gap-3">
          <button
            type="button"
            disabled={!canUpload || scanning || executing}
            onClick={() => {
              if (!guardUpload()) return;
              uploadRef.current?.click();
            }}
            className="rounded-2xl border border-[color-mix(in_oklab,var(--cta-from)_55%,transparent)] bg-ink-elevated px-4 py-4 text-left transition-colors hover:bg-white/[0.02] disabled:opacity-45"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5 text-[var(--cta-from)]"
              fill="none"
              aria-hidden
            >
              <path
                d="M7 16a4.5 4.5 0 0 1 .4-9 5.5 5.5 0 0 1 10.5 1.6A3.8 3.8 0 0 1 18 16"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
              />
              <path
                d="M12 19V10m0 0-3 3m3-3 3 3"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="mt-3 block text-sm font-bold text-ivory">
              Upload
            </span>
            <span className="mt-0.5 block text-xs text-fog">MT5 screenshot</span>
          </button>
          <button
            type="button"
            disabled={!canUpload || scanning || executing}
            onClick={() => {
              if (!guardUpload()) return;
              cameraRef.current?.click();
            }}
            className="rounded-2xl border border-[color-mix(in_oklab,var(--cta-from)_55%,transparent)] bg-ink-elevated px-4 py-4 text-left transition-colors hover:bg-white/[0.02] disabled:opacity-45"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5 text-[var(--cta-from)]"
              fill="none"
              aria-hidden
            >
              <path
                d="M4 8.5h3l1.4-2h7.2l1.4 2H20a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 20 19.5H4A1.5 1.5 0 0 1 2.5 18v-8A1.5 1.5 0 0 1 4 8.5Z"
                stroke="currentColor"
                strokeWidth="1.7"
              />
              <circle
                cx="12"
                cy="13.5"
                r="3.2"
                stroke="currentColor"
                strokeWidth="1.7"
              />
            </svg>
            <span className="mt-3 block text-sm font-bold text-ivory">
              Camera
            </span>
            <span className="mt-0.5 block text-xs text-fog">Snap the screen</span>
          </button>
        </div>

        <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-[color-mix(in_oklab,var(--cta-from)_55%,transparent)] bg-ink-elevated px-4 py-3.5">
          <div className="min-w-0">
            <p className="text-sm font-bold text-ivory">Auto Open Trades</p>
            <p className="mt-0.5 text-xs text-fog">
              {autoOpenTrades
                ? "ON — OrderSend after signal"
                : "OFF — review signal, then Execute"}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoOpenTrades}
            onClick={() => setAutoOpenTrades((value) => !value)}
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
              autoOpenTrades
                ? "bg-[linear-gradient(90deg,var(--cta-from),var(--cta-to))]"
                : "bg-[#2a313c]"
            }`}
          >
            <span
              aria-hidden
              className={`absolute top-0.5 h-6 w-6 rounded-full bg-edge shadow transition-transform ${
                autoOpenTrades ? "translate-x-5" : "translate-x-0.5"
              }`}
            />
          </button>
        </div>

        {detection && !scanning ? (
          <div className="mt-3 border border-line bg-ink-elevated px-4 py-4">
            <p className="text-[0.65rem] font-semibold tracking-[0.16em] text-mist uppercase">
              Detected signal
            </p>
            <p className="mt-1 text-xs text-fog">
              {detection.source} · conf {Math.round(detection.confidence * 100)}%
              {detection.reason ? ` · ${detection.reason.slice(0, 110)}` : ""}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
                  Symbol
                </span>
                <input
                  value={detection.symbol}
                  onChange={(event) => {
                    const next = {
                      ...detection,
                      symbol: event.target.value.trim(),
                      source: "manual" as const,
                    };
                    setDetection(next);
                    setLevels(null);
                  }}
                  onBlur={() => {
                    if (detection.symbol.trim()) {
                      void loadTradeLevels(detection);
                    }
                  }}
                  className="mt-2 w-full rounded-xl border border-line bg-ink px-3 py-3 font-mono text-sm text-ivory outline-none focus:border-signal/45"
                  placeholder="XAUUSD.cent"
                />
              </label>
              <label className="block">
                <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
                  Direction
                </span>
                <select
                  value={detection.direction}
                  onChange={(event) => {
                    const next = {
                      ...detection,
                      direction: event.target.value as ScanDirection,
                      source: "manual" as const,
                    };
                    setDetection(next);
                    void loadTradeLevels(next);
                  }}
                  className="mt-2 w-full rounded-xl border border-line bg-ink px-3 py-3 text-sm font-semibold tracking-[0.12em] text-ivory uppercase outline-none focus:border-signal/45"
                >
                  <option value="buy">Buy</option>
                  <option value="sell">Sell</option>
                </select>
              </label>
            </div>
            <div className="mt-3 border border-line/80 bg-ink px-3 py-3">
              <p className="text-[0.65rem] font-semibold tracking-[0.14em] text-fog uppercase">
                ATR/structure · SL → entry → TP1/TP2/TP3 (1 / 1.5 / 2R)
              </p>
              {levelsLoading ? (
                <p className="mt-2 text-xs text-fog">Reading PriceHistoryEx…</p>
              ) : levels ? (
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-xs text-ivory sm:grid-cols-3">
                  <div>
                    <dt className="text-fog">Entry</dt>
                    <dd>{formatLevel(levels.entry)}</dd>
                  </div>
                  <div>
                    <dt className="text-fog">SL</dt>
                    <dd>{formatLevel(levels.stopLoss)}</dd>
                  </div>
                  <div>
                    <dt className="text-fog">Risk</dt>
                    <dd>{formatLevel(levels.risk)}</dd>
                  </div>
                  <div>
                    <dt className="text-fog">TP1 · 1R</dt>
                    <dd>{formatLevel(levels.tp1)}</dd>
                  </div>
                  <div>
                    <dt className="text-fog">TP2 · 1.5R</dt>
                    <dd>{formatLevel(levels.tp2)}</dd>
                  </div>
                  <div>
                    <dt className="text-fog">TP3 · 2R</dt>
                    <dd>{formatLevel(levels.tp3)}</dd>
                  </div>
                  {"atr" in levels && typeof levels.atr === "number" ? (
                    <div>
                      <dt className="text-fog">ATR</dt>
                      <dd>{formatLevel(levels.atr)}</dd>
                    </div>
                  ) : null}
                </dl>
              ) : (
                <p className="mt-2 text-xs text-fog">
                  Connect MT5 under metatrader to compute ATR/structure SL/TPs.
                </p>
              )}
            </div>
            <p className="mt-3 text-xs text-fog">
              {lotsize} lots · {tradesCount} trade
              {tradesCount === 1 ? "" : "s"} · comment{" "}
              {tradeCommentForEa(eaName)}
              {tradesCount === 1
                ? " · OrderSend uses TP3 (2R)"
                : " · fills cycle TP1→TP2→TP3 (1 / 1.5 / 2R)"}
            </p>
            <button
              type="button"
              disabled={executing || !detection.symbol.trim()}
              onClick={() => void executeOrders(detection)}
              className="console-cta mt-4 w-full rounded-full px-5 py-3 text-[0.72rem] font-semibold tracking-[0.12em] text-ivory uppercase disabled:opacity-45"
            >
              {executing ? "Sending…" : "Execute OrderSend"}
            </button>
            {autoOpenTrades ? (
              <p className="mt-2 text-xs text-fog">
                Auto Open is ON — also fires once after detection.
              </p>
            ) : null}
            {executeNote ? (
              <p
                className={`mt-3 text-xs ${
                  /sent \d+/i.test(executeNote) ? "text-edge" : "text-signal"
                }`}
              >
                {executeNote}
              </p>
            ) : null}
          </div>
        ) : null}

        {formError && !executeNote ? (
          <p className="mt-3 text-sm text-signal">{formError}</p>
        ) : null}

        {previewUrl ? (
          <div className="mt-3 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={clearPreview}
              className="inline-flex items-center justify-center border border-line px-4 py-2.5 text-xs font-semibold tracking-[0.14em] text-mist uppercase transition-colors hover:border-signal/40 hover:text-ivory"
            >
              Clear radar
            </button>
          </div>
        ) : null}

        <div className="mt-7">
          <p className="text-[0.65rem] font-semibold tracking-[0.2em] text-fog uppercase">
            History
          </p>
          {history.length === 0 ? (
            <p className="mt-2 text-sm text-fog">
              No scans yet today · {DAILY_SCAN_LIMIT}/day · clears
              00:00 Africa/Johannesburg
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-line border-y border-line">
              {history.slice(0, 8).map((row) => (
                <li key={row.id} className="py-3">
                  <p className="font-mono text-sm text-ivory">
                    {row.symbol} · {row.direction.toUpperCase()}
                  </p>
                  <p className="mt-1 text-xs text-fog">
                    {row.lotsize} lots × {row.trades} ·{" "}
                    {row.executed ? "sent" : "not sent"} · {row.detail}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

type LiveBrokerCompany = {
  companyName: string;
  logoUrl: string;
  domain: string | null;
  servers: { name: string; access: string[] }[];
};

type AppThemeId = "ember" | "signal" | "edge" | "ivory";

const APP_THEMES: {
  id: AppThemeId;
  label: string;
  ctaFrom: string;
  ctaTo: string;
  signal: string;
}[] = [
  {
    id: "signal",
    label: "Signal ember",
    ctaFrom: "#b91c1c",
    ctaTo: "#fb7185",
    signal: "#ff6a2a",
  },
  {
    id: "ember",
    label: "Gold filament",
    ctaFrom: "#92400e",
    ctaTo: "#d8b56a",
    signal: "#d8b56a",
  },
  {
    id: "edge",
    label: "Edge teal",
    ctaFrom: "#0f766e",
    ctaTo: "#6fd6b0",
    signal: "#6fd6b0",
  },
  {
    id: "ivory",
    label: "Ivory steel",
    ctaFrom: "#334155",
    ctaTo: "#94a3b8",
    signal: "#c8d2dc",
  },
];

function MetatraderPanel({
  onHome,
  onSettings,
  onBrokerConnected,
  initialBroker,
}: {
  onHome: () => void;
  onSettings: () => void;
  onBrokerConnected?: (broker: ActiveBrokerLink | null) => void;
  initialBroker?: ActiveBrokerLink | null;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<LiveBrokerCompany[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchSource, setSearchSource] = useState<string | null>(null);
  const [selectedBroker, setSelectedBroker] = useState<LiveBrokerCompany | null>(
    null,
  );
  const [selectedServer, setSelectedServer] = useState<string | null>(null);
  const [accountLogin, setAccountLogin] = useState("");
  const [accountPassword, setAccountPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [serverStatus, setServerStatus] = useState<
    Record<string, "checking" | "live" | "dead">
  >({});
  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState<ActiveBrokerLink | null>(
    () => initialBroker ?? loadActiveBrokerLink(),
  );

  useEffect(() => {
    const company = query.trim();
    if (company.length < 2) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const response = await fetch(
          `/api/brokers/search?company=${encodeURIComponent(company)}`,
          { signal: controller.signal, cache: "no-store" },
        );
        const payload = (await response.json()) as {
          ok: boolean;
          source?: string;
          companies?: LiveBrokerCompany[];
          error?: string;
        };
        if (!response.ok || !payload.ok) {
          throw new Error(payload.error || "Broker search failed");
        }
        setResults(
          (payload.companies ?? []).map((row) => {
            const raw = row as LiveBrokerCompany & {
              results?: { name: string; access: string[] }[];
            };
            return {
              companyName: raw.companyName,
              logoUrl: raw.logoUrl,
              domain: raw.domain,
              servers: raw.servers?.length
                ? raw.servers
                : (raw.results ?? []).map((server) => ({
                    name: server.name,
                    access: server.access ?? [],
                  })),
            };
          }),
        );
        setSearchSource(payload.source ?? null);
      } catch (error) {
        if (controller.signal.aborted) return;
        setResults([]);
        setSearchError(
          error instanceof Error ? error.message : "Broker search failed",
        );
        setSearchSource(null);
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 350);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  const activeQuery = query.trim();
  const brokersVisible = activeQuery.length >= 2 ? results : [];
  const errorVisible = activeQuery.length >= 2 ? searchError : null;
  const searchingVisible = activeQuery.length >= 2 && searching;

  useEffect(() => {
    if (!selectedBroker) return;

    let cancelled = false;
    const broker = selectedBroker;

    void (async () => {
      await Promise.all(
        broker.servers.map(async (server) => {
          const access = server.access[0];
          if (!access) {
            if (!cancelled) {
              setServerStatus((prev) => ({ ...prev, [server.name]: "dead" }));
            }
            return;
          }
          try {
            const response = await fetch(
              `/api/brokers/ping?access=${encodeURIComponent(access)}`,
              { cache: "no-store" },
            );
            const payload = (await response.json()) as {
              ok?: boolean;
              live?: boolean;
            };
            if (cancelled) return;
            setServerStatus((prev) => ({
              ...prev,
              [server.name]: payload.live ? "live" : "dead",
            }));
          } catch {
            if (cancelled) return;
            setServerStatus((prev) => ({ ...prev, [server.name]: "dead" }));
          }
        }),
      );
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedBroker]);

  function resetCredentials() {
    setAccountLogin("");
    setAccountPassword("");
    setFormError(null);
  }

  function goBackStep() {
    if (connected) {
      // Back from Active link returns to broker search — keep the link unless Disconnect.
      onHome();
      return;
    }
    if (selectedBroker) {
      setSelectedBroker(null);
      setSelectedServer(null);
      setServerStatus({});
      resetCredentials();
      return;
    }
    onHome();
  }

  async function connectServer() {
    if (!selectedBroker || !selectedServer) return;
    const login = accountLogin.trim();
    const password = accountPassword;
    if (!login) {
      setFormError("Enter your trading account login.");
      return;
    }
    if (!/^\d+$/.test(login)) {
      setFormError("Trading login must be a number.");
      return;
    }
    if (!password.trim()) {
      setFormError("Enter your trading account password.");
      return;
    }
    setFormError(null);
    setConnecting(true);
    try {
      const serverRow = selectedBroker.servers.find(
        (row) => row.name === selectedServer,
      );
      const response = await fetch("/api/brokers/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          user: login,
          password,
          server: selectedServer,
          access: serverRow?.access ?? [],
        }),
      });
      const payload = (await response.json()) as {
        ok?: boolean;
        token?: string;
        source?: string;
        error?: string;
        code?: string;
      };
      if (!response.ok || !payload.ok || !payload.token) {
        setFormError(
          payload.error ||
            "Broker rejected this login. Check account, password, and server.",
        );
        return;
      }
      const next: ActiveBrokerLink = {
        companyName: selectedBroker.companyName,
        server: selectedServer,
        logoUrl:
          selectedBroker.logoUrl ||
          brokerLogoUrl(selectedBroker.companyName, selectedBroker.domain),
        domain: selectedBroker.domain,
        login,
        token: payload.token,
        apiBase: payload.source || null,
      };
      setConnected(next);
      saveActiveBrokerLink(next);
      void remoteRecordBroker(
        newBrokerConnection({
          login: next.login,
          companyName: next.companyName,
          server: next.server,
          logoUrl: next.logoUrl,
          domain: next.domain,
        }),
      );
      onBrokerConnected?.(next);
      setAccountPassword("");
    } catch {
      setFormError("Could not reach the trading connection. Try again.");
    } finally {
      setConnecting(false);
    }
  }

  return (
    <div className="console-panel relative z-10 flex h-dvh min-h-dvh flex-col overflow-hidden bg-ink/40 text-ivory">
      <header className="flex shrink-0 items-center justify-between px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-3 sm:px-8">
        <button
          type="button"
          onClick={goBackStep}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-[linear-gradient(90deg,var(--cta-from),var(--cta-to))] text-ivory"
          aria-label="Back"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" aria-hidden>
            <path
              d="M14.5 6.5 9 12l5.5 5.5"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <span className="text-[0.65rem] font-medium tracking-[0.18em] text-mist lowercase">
          metatrader
        </span>
      </header>

      <div className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col px-5 sm:px-8">
        <div className="min-h-0 flex-1 overflow-y-auto pb-8">
          <p className="text-[0.65rem] font-semibold tracking-[0.22em] text-fog uppercase">
            Edges
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-ivory sm:text-3xl">
            Connect broker
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-fog">
            Search MetaQuotes companies, select a server, enter your trading
            account login, then connect. Logos are tracked per company.
          </p>
          <p className="mt-3 text-sm font-medium text-edge">
            {connected
              ? `Connected · ${connected.server}`
              : searchSource
                ? "Live search ready"
                : "Search ready"}
          </p>

          {connected ? (
            <div className="mt-8 border border-line bg-ink-elevated px-4 py-5">
              <p className="text-[0.65rem] font-semibold tracking-[0.16em] text-mist uppercase">
                Active link
              </p>
              <div className="mt-3 flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={connected.logoUrl}
                  alt=""
                  width={40}
                  height={40}
                  className="h-10 w-10 rounded-full bg-white object-contain p-1"
                />
                <div className="min-w-0">
                  <p className="truncate text-lg font-semibold text-ivory">
                    {connected.companyName}
                  </p>
                  <p className="mt-0.5 font-mono text-sm text-fog">
                    {connected.server}
                  </p>
                  <p className="mt-0.5 text-xs text-fog">
                    Login {connected.login}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const login = connected.login;
                  const server = connected.server;
                  const token = connected.token;
                  if (token) {
                    void fetch(
                      `/api/brokers/disconnect?id=${encodeURIComponent(token)}`,
                      { cache: "no-store" },
                    ).catch(() => undefined);
                  }
                  saveActiveBrokerLink(null);
                  void remoteRemoveBroker({ login, server });
                  setConnected(null);
                  onBrokerConnected?.(null);
                  setSelectedServer(null);
                  setSelectedBroker(null);
                  resetCredentials();
                }}
                className="mt-5 text-sm font-semibold tracking-[0.08em] text-signal uppercase"
              >
                Disconnect
              </button>
            </div>
          ) : selectedBroker ? (
            <div className="mt-6">
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={selectedBroker.logoUrl}
                  alt=""
                  width={40}
                  height={40}
                  className="h-10 w-10 rounded-full bg-white object-contain p-1"
                />
                <div className="min-w-0">
                  <p className="text-[0.65rem] font-semibold tracking-[0.16em] text-fog uppercase">
                    MT5 server
                  </p>
                  <p className="truncate font-semibold text-ivory">
                    {selectedBroker.companyName}
                  </p>
                </div>
              </div>
              <ul className="mt-4 divide-y divide-line border-y border-line">
                {selectedBroker.servers.map((server) => {
                  const active = selectedServer === server.name;
                  const status =
                    serverStatus[server.name] ??
                    (server.access[0] ? "checking" : "dead");
                  return (
                    <li key={server.name}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedServer(server.name);
                          setFormError(null);
                        }}
                        className={`flex w-full items-center justify-between gap-3 py-3.5 text-left transition-colors ${
                          active ? "text-signal" : "text-ivory hover:text-mist"
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block font-mono text-sm">
                            {server.name}
                          </span>
                          <span className="mt-1 flex items-center gap-1.5 text-[0.65rem] tracking-[0.08em] uppercase">
                            <span
                              aria-hidden
                              className={`inline-block h-1.5 w-1.5 rounded-full ${
                                status === "live"
                                  ? "bg-edge"
                                  : status === "dead"
                                    ? "bg-signal"
                                    : "bg-fog animate-pulse"
                              }`}
                            />
                            <span
                              className={
                                status === "live"
                                  ? "text-edge"
                                  : status === "dead"
                                    ? "text-signal"
                                    : "text-fog"
                              }
                            >
                              {status === "live"
                                ? "Live"
                                : status === "dead"
                                  ? "Dead"
                                  : "Checking"}
                            </span>
                          </span>
                        </span>
                        <span
                          className={`h-4 w-4 shrink-0 rounded-full border ${
                            active
                              ? "border-signal bg-signal"
                              : "border-line bg-transparent"
                          }`}
                        />
                      </button>
                    </li>
                  );
                })}
              </ul>

              {selectedServer ? (
                <div className="mt-5 space-y-3">
                  <p className="text-[0.65rem] font-semibold tracking-[0.16em] text-fog uppercase">
                    Trading account
                  </p>
                  <label className="block">
                    <span className="sr-only">Trading account login</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="username"
                      value={accountLogin}
                      onChange={(event) => {
                        setAccountLogin(event.target.value);
                        setFormError(null);
                      }}
                      placeholder="Account login"
                      className="w-full rounded-xl border border-line bg-ink-elevated px-4 py-3 text-sm text-ivory outline-none placeholder:text-fog/80 focus:border-signal/45"
                    />
                  </label>
                  <label className="block">
                    <span className="sr-only">Trading account password</span>
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={accountPassword}
                      onChange={(event) => {
                        setAccountPassword(event.target.value);
                        setFormError(null);
                      }}
                      placeholder="Password"
                      className="w-full rounded-xl border border-line bg-ink-elevated px-4 py-3 text-sm text-ivory outline-none placeholder:text-fog/80 focus:border-signal/45"
                    />
                  </label>
                  {formError ? (
                    <p className="text-xs text-signal">{formError}</p>
                  ) : null}
                </div>
              ) : (
                <p className="mt-4 text-xs text-fog">
                  Select a server, then enter your trading account login.
                </p>
              )}

              <button
                type="button"
                disabled={
                  !selectedServer ||
                  !accountLogin.trim() ||
                  !accountPassword.trim() ||
                  connecting
                }
                onClick={connectServer}
                className="console-cta mt-6 w-full rounded-full px-5 py-3.5 text-sm font-bold tracking-[0.14em] text-ivory uppercase disabled:opacity-45"
              >
                {connecting ? "Connecting…" : "Connect"}
              </button>
            </div>
          ) : (
            <div className="mt-6">
              <p className="text-[0.65rem] font-semibold tracking-[0.16em] text-fog uppercase">
                Broker
              </p>
              <label className="mt-2 flex items-center gap-3 rounded-xl border border-[color-mix(in_oklab,var(--cta-from)_75%,transparent)] bg-ink-elevated px-3 py-3">
                <svg
                  viewBox="0 0 24 24"
                  className="h-4 w-4 shrink-0 text-[var(--cta-from)]"
                  fill="none"
                  aria-hidden
                >
                  <circle
                    cx="11"
                    cy="11"
                    r="6.5"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  />
                  <path
                    d="m16 16 3.5 3.5"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                </svg>
                <span className="sr-only">Search brokers</span>
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search Exness, XM Global, Razor..."
                  className="w-full bg-transparent text-sm text-ivory outline-none placeholder:text-fog/80"
                />
              </label>

              <ul className="mt-4 divide-y divide-line border-y border-line">
                {searchingVisible ? (
                  <li className="py-5 text-sm text-fog">Searching companies…</li>
                ) : errorVisible ? (
                  <li className="py-5 text-sm text-signal">{errorVisible}</li>
                ) : activeQuery.length < 2 ? (
                  <li className="py-5 text-sm text-fog">
                    Type a company name to search live MetaQuotes servers.
                  </li>
                ) : brokersVisible.length === 0 ? (
                  <li className="py-5 text-sm text-fog">
                    No matching companies.
                  </li>
                ) : (
                  brokersVisible.map((broker) => (
                    <li key={broker.companyName}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBroker(broker);
                          setSelectedServer(null);
                          setServerStatus({});
                          resetCredentials();
                        }}
                        className="flex w-full items-center gap-3 py-3.5 text-left transition-colors hover:bg-white/[0.02]"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={broker.logoUrl}
                          alt=""
                          width={40}
                          height={40}
                          className="h-10 w-10 shrink-0 rounded-full bg-white object-contain p-1"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold text-ivory">
                            {broker.companyName}
                          </span>
                          <span className="mt-0.5 block text-xs text-fog">
                            {broker.servers.length} MT5 server
                            {broker.servers.length === 1 ? "" : "s"}
                            {broker.domain ? ` · ${broker.domain}` : ""}
                          </span>
                        </span>
                        <svg
                          viewBox="0 0 24 24"
                          className="h-4 w-4 shrink-0 text-fog"
                          fill="none"
                          aria-hidden
                        >
                          <path
                            d="m9 6 6 6-6 6"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </div>
          )}
        </div>

        <div className="shrink-0 border-t border-line/60 bg-ink/35 pt-1">
          <ConsoleBottomNav
            active="metatrader"
            onHome={onHome}
            onMetatrader={() => undefined}
            onSettings={onSettings}
          />
        </div>
      </div>
    </div>
  );
}

function CalendarScreen({ onBack }: { onBack: () => void }) {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [flashingIds, setFlashingIds] = useState<string[]>([]);
  const [nowMs, setNowMs] = useState(0);
  const flashedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;

    async function readEvents() {
      const events = await remoteFetchCalendar();
      return [...events].sort(
        (a, b) =>
          new Date(a.eventAt).getTime() - new Date(b.eventAt).getTime(),
      );
    }

    const boot = window.setTimeout(() => {
      void readEvents().then((rows) => {
        if (!cancelled) {
          setEvents(rows);
          setNowMs(Date.now());
        }
      });
    }, 0);

    const poll = window.setInterval(() => {
      void readEvents().then((rows) => {
        if (!cancelled) setEvents(rows);
      });
    }, 1500);

    const clock = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      setEvents((prev) => {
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
      <div className="mx-auto w-full max-w-lg flex-1 px-5 pb-8 sm:px-8">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-ivory">
          Calendar
        </h1>
        <p className="mt-2 text-sm text-fog">
          Event signals from admin — due items flash bright twice.
        </p>
        <div className="mt-6 divide-y divide-line border-y border-line">
          {events.length === 0 ? (
            <p className="py-5 text-sm text-fog">No calendar events yet.</p>
          ) : (
            events.map((event) => {
              const due =
                nowMs > 0 && new Date(event.eventAt).getTime() <= nowMs;
              return (
                <div
                  key={event.id}
                  className={`flex items-start justify-between gap-3 px-2 py-3.5 ${
                    flashingIds.includes(event.id) ? "calendar-event-flash" : ""
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs text-fog">
                      {new Date(event.eventAt).toLocaleString("en-ZA")}
                    </p>
                    <p className="mt-1 font-semibold text-ivory">{event.title}</p>
                    {event.message ? (
                      <p className="mt-1 text-sm text-fog">{event.message}</p>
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
            })
          )}
        </div>
      </div>
    </div>
  );
}

function TradePushPopup({
  trade,
  eaName,
  onDismiss,
}: {
  trade: TradePush;
  eaName: string;
  onDismiss: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 px-5">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="trade-push-title"
        className="w-full max-w-sm border border-line bg-ink-elevated px-5 py-6 shadow-[0_20px_50px_rgba(0,0,0,0.55)]"
      >
        <p className="text-[0.65rem] font-semibold tracking-[0.16em] text-mist uppercase">
          Trade from admin
        </p>
        <h2
          id="trade-push-title"
          className="mt-2 font-display text-2xl font-semibold tracking-tight text-ivory"
        >
          {trade.symbol}
        </h2>
        <p className="mt-2 text-sm text-fog">
          Lot {trade.lotSize} · {eaName}
        </p>
        <p className="mt-4 text-xs text-fog">
          Preview popup for clients under this EA.
        </p>
        <button
          type="button"
          onClick={onDismiss}
          className="console-cta mt-5 w-full rounded-full px-4 py-3 text-[0.68rem] font-semibold tracking-[0.12em] text-ivory uppercase"
        >
          Got it
        </button>
      </div>
    </div>
  );
}

function SettingsPanel({
  onHome,
  onMetatrader,
  onOpenScanner,
  themeId,
  onThemeChange,
}: {
  onHome: () => void;
  onMetatrader: () => void;
  onOpenScanner: () => void;
  themeId: AppThemeId;
  onThemeChange: (id: AppThemeId) => void;
}) {
  const [screen, setScreen] = useState<"list" | "colour" | "calendar">("list");

  if (screen === "colour") {
    return (
      <div className="console-panel relative z-10 flex min-h-dvh flex-col bg-ink/40 text-ivory">
        <header className="flex items-center justify-between px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-3 sm:px-8">
          <button
            type="button"
            onClick={() => setScreen("list")}
            className="text-[0.7rem] font-semibold tracking-[0.22em] text-ivory/80 uppercase transition-colors hover:text-ivory"
          >
            Back
          </button>
          <span className="text-[0.65rem] font-medium tracking-[0.22em] text-mist uppercase">
            Colour
          </span>
        </header>
        <div className="mx-auto w-full max-w-lg flex-1 px-5 pb-8 sm:px-8">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ivory">
            Colour app changer
          </h1>
          <p className="mt-2 text-sm text-fog">
            Pick a console accent. Applies instantly on this device.
          </p>
          <ul className="mt-6 space-y-3">
            {APP_THEMES.map((theme) => {
              const active = theme.id === themeId;
              return (
                <li key={theme.id}>
                  <button
                    type="button"
                    onClick={() => onThemeChange(theme.id)}
                    className={`flex w-full items-center gap-3 border px-4 py-3 text-left transition-colors ${
                      active
                        ? "border-signal bg-ink-elevated"
                        : "border-line hover:border-mist/40"
                    }`}
                  >
                    <span
                      aria-hidden
                      className="h-8 w-8 rounded-full"
                      style={{
                        background: `linear-gradient(90deg, ${theme.ctaFrom}, ${theme.ctaTo})`,
                      }}
                    />
                    <span className="flex-1 font-semibold text-ivory">
                      {theme.label}
                    </span>
                    {active ? (
                      <span className="text-[0.65rem] font-semibold tracking-[0.14em] text-edge uppercase">
                        Active
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    );
  }

  if (screen === "calendar") {
    return (
      <CalendarScreen onBack={() => setScreen("list")} />
    );
  }

  const items = [
    {
      id: "colour",
      label: "Colour app changer",
      hint: "Accent and CTA theme",
      onClick: () => setScreen("colour"),
    },
    {
      id: "scanner",
      label: "Chart scanner",
      hint: "Upload MT5 chart screenshots",
      onClick: onOpenScanner,
    },
    {
      id: "calendar",
      label: "Calendar",
      hint: "Admin event signals",
      onClick: () => setScreen("calendar"),
    },
  ] as const;

  return (
    <div className="console-panel relative z-10 flex min-h-dvh flex-col bg-ink/40 text-ivory">
      <header className="flex items-center justify-between px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-3 sm:px-8">
        <button
          type="button"
          onClick={onHome}
          className="text-[0.7rem] font-semibold tracking-[0.22em] text-ivory/80 uppercase transition-colors hover:text-ivory"
        >
          Back
        </button>
        <span className="text-[0.65rem] font-medium tracking-[0.22em] text-mist uppercase">
          Settings
        </span>
      </header>
      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col px-5 pb-3 sm:px-8">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-ivory sm:text-3xl">
          Settings
        </h1>
        <p className="mt-2 text-sm text-fog">
          Console preferences for colour, scanning, and calendar.
        </p>
        <ul className="mt-6 divide-y divide-line border-y border-line">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={item.onClick}
                className="flex w-full items-center justify-between gap-3 py-4 text-left transition-colors hover:bg-white/[0.02]"
              >
                <span>
                  <span className="block font-semibold text-ivory">
                    {item.label}
                  </span>
                  <span className="mt-0.5 block text-xs text-fog">
                    {item.hint}
                  </span>
                </span>
                <svg
                  viewBox="0 0 24 24"
                  className="h-4 w-4 shrink-0 text-fog"
                  fill="none"
                  aria-hidden
                >
                  <path
                    d="m9 6 6 6-6 6"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-auto">
          <ConsoleBottomNav
            active="settings"
            onHome={onHome}
            onMetatrader={onMetatrader}
            onSettings={() => undefined}
          />
        </div>
      </div>
    </div>
  );
}

function EaControlBubble({
  onOpen,
  logoUrl,
}: {
  onOpen: () => void;
  logoUrl?: string | null;
}) {
  const bubbleRef = useRef<HTMLButtonElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    offsetX: number;
    offsetY: number;
    moved: boolean;
  } | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  function clamp(nextX: number, nextY: number) {
    const size = 56;
    const margin = 8;
    const maxX = Math.max(margin, window.innerWidth - size - margin);
    const maxY = Math.max(margin, window.innerHeight - size - margin);
    return {
      x: Math.min(maxX, Math.max(margin, nextX)),
      y: Math.min(maxY, Math.max(margin, nextY)),
    };
  }

  function onPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const origin = pos ?? { x: rect.left, y: rect.top };
    if (!pos) setPos(origin);
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - origin.x,
      offsetY: event.clientY - origin.y,
      moved: false,
    };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const next = clamp(
      event.clientX - drag.offsetX,
      event.clientY - drag.offsetY,
    );
    if (
      Math.abs(next.x - (pos?.x ?? next.x)) > 3 ||
      Math.abs(next.y - (pos?.y ?? next.y)) > 3
    ) {
      drag.moved = true;
    }
    setPos(next);
  }

  function onPointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* already released */
    }
    if (!drag.moved) onOpen();
  }

  return (
    <button
      ref={bubbleRef}
      type="button"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      aria-label="Open EA controls (drag to move)"
      style={pos ? { left: pos.x, top: pos.y } : undefined}
      className={`console-ea-bubble fixed z-40 h-14 w-14 touch-none overflow-hidden rounded-full border border-white/25 bg-ink-elevated shadow-[0_10px_28px_rgba(0,0,0,0.55)] active:scale-95 ${
        pos
          ? ""
          : "right-4 bottom-[max(5.5rem,env(safe-area-inset-bottom)+4.5rem)] sm:right-6"
      }`}
    >
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logoUrl}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
          draggable={false}
        />
      ) : (
        <Image
          src="/media/robot-console-hero-v4.jpg"
          alt=""
          fill
          sizes="56px"
          className="object-cover object-[center_18%]"
          draggable={false}
        />
      )}
      <span
        aria-hidden
        className="absolute right-0.5 bottom-0.5 h-2.5 w-2.5 rounded-full border border-ink bg-edge"
      />
    </button>
  );
}

function TradesSyncPanel({
  openCount,
  openProfit,
  positions,
  history,
  syncing,
  error,
  onClose,
  onRefresh,
}: {
  openCount: number;
  openProfit: number;
  positions: Mt5LivePosition[];
  history: Mt5HistoryTrade[];
  syncing: boolean;
  error: string | null;
  onClose: () => void;
  onRefresh: () => void;
}) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const profitLabel =
    openProfit >= 0 ? `+${openProfit.toFixed(2)}` : openProfit.toFixed(2);

  return (
    <div
      className="fixed inset-0 z-[55] flex items-end justify-center bg-black/75 px-4 py-6 backdrop-blur-sm sm:items-center"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="trades-sync-heading"
        onClick={(event) => event.stopPropagation()}
        className="relative max-h-[min(92dvh,40rem)] w-full max-w-md overflow-y-auto border border-line bg-[#0b1017] px-5 pt-7 pb-5 shadow-[0_24px_70px_rgba(0,0,0,0.55)]"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close trades"
          className="absolute top-3 right-3 flex h-8 w-8 items-center justify-center text-fog transition-colors hover:text-ivory"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" aria-hidden>
            <path
              d="M6 6l12 12M18 6 6 18"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>

        <p className="text-[0.62rem] font-semibold tracking-[0.2em] text-mist uppercase">
          Account sync
        </p>
        <h2
          id="trades-sync-heading"
          className="mt-1 font-display text-xl font-semibold tracking-[0.08em] text-ivory uppercase"
        >
          Trades running
        </h2>
        <p className="mt-2 font-mono text-[0.72rem] text-mist">
          {syncing
            ? "Syncing open trades…"
            : `${openCount} open · floating ${profitLabel}`}
        </p>
        {error ? (
          <p className="mt-3 text-xs text-signal" role="status">
            {error}
          </p>
        ) : null}

        <div className="mt-5">
          <p className="text-[0.62rem] font-semibold tracking-[0.16em] text-fog uppercase">
            Open positions
          </p>
          {positions.length === 0 && !syncing ? (
            <p className="mt-2 text-xs text-fog">No open positions.</p>
          ) : (
            <ul className="mt-2 max-h-44 space-y-2 overflow-y-auto">
              {positions.map((row) => (
                <li
                  key={row.ticket}
                  className="border-b border-line/60 pb-2 text-[0.68rem] text-mist last:border-0"
                >
                  <span className="font-semibold text-ivory">
                    {formatPositionLine(row)}
                  </span>
                  <p className="mt-0.5 font-mono text-[0.62rem] text-fog">
                    #{row.ticket}
                    {row.openPrice ? ` · open ${row.openPrice}` : ""}
                    {row.stopLoss ? ` · SL ${row.stopLoss}` : ""}
                    {row.takeProfit ? ` · TP ${row.takeProfit}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="mt-5 border-t border-line pt-4">
          <p className="text-[0.62rem] font-semibold tracking-[0.16em] text-fog uppercase">
            History today
          </p>
          {history.length === 0 ? (
            <p className="mt-2 text-xs text-fog">No closed trades yet today.</p>
          ) : (
            <ul className="mt-2 max-h-36 space-y-2 overflow-y-auto">
              {history.slice(0, 12).map((row) => (
                <li
                  key={row.ticket}
                  className="border-b border-line/60 pb-2 text-[0.65rem] text-mist last:border-0"
                >
                  <span className="font-semibold text-ivory">{row.detail}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onRefresh}
            disabled={syncing}
            className="inline-flex items-center justify-center rounded-full border border-line px-4 py-3 text-xs font-semibold tracking-[0.14em] text-ivory uppercase transition-colors hover:border-signal/45 disabled:opacity-50"
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={onClose}
            className="console-cta inline-flex items-center justify-center rounded-full px-4 py-3 text-xs font-semibold tracking-[0.14em] text-ivory uppercase"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function EaControlMenu({
  tradesRunning,
  logLines,
  brandName,
  logoUrl,
  onClose,
  onScript,
  onTradesRunning,
  onStopEa,
}: {
  tradesRunning: number;
  logLines: string[];
  brandName: string;
  logoUrl?: string | null;
  onClose: () => void;
  onScript: () => void;
  onTradesRunning: () => void;
  onStopEa: () => void;
}) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const actions = [
    { id: "script", label: "Script", onClick: onScript },
    {
      id: "trades",
      label:
        tradesRunning > 0
          ? `trades running (${tradesRunning})`
          : "trades running",
      onClick: onTradesRunning,
    },
    { id: "stop", label: "Stop EA", onClick: onStopEa },
  ] as const;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 py-8 backdrop-blur-sm"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ea-control-heading"
        onClick={(event) => event.stopPropagation()}
        className="relative w-full max-w-sm border border-line bg-[#0b1017]/95 px-5 pt-8 pb-5 shadow-[0_24px_70px_rgba(0,0,0,0.55)]"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close EA menu"
          className="absolute top-3 right-3 flex h-8 w-8 items-center justify-center text-fog transition-colors hover:text-ivory"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" aria-hidden>
            <path
              d="M6 6l12 12M18 6 6 18"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>

        <div className="flex flex-col items-center text-center">
          <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-full border border-white/20 bg-ink-elevated">
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={logoUrl}
                alt=""
                className="absolute inset-0 h-full w-full object-cover"
              />
            ) : (
              <Image
                src="/media/robot-console-hero-v4.jpg"
                alt=""
                fill
                sizes="64px"
                className="object-cover object-[center_18%]"
              />
            )}
            <span
              aria-hidden
              className="absolute right-1 bottom-1 h-2.5 w-2.5 rounded-full border border-ink bg-edge"
            />
          </div>
          <span className="mt-3 rounded-full bg-edge px-2.5 py-0.5 text-[0.62rem] font-bold tracking-[0.16em] text-ink uppercase">
            Active
          </span>
          <h2
            id="ea-control-heading"
            className="mt-2 font-display text-xl font-semibold tracking-[0.12em] text-ivory uppercase"
          >
            {brandName}
          </h2>
        </div>

        <div className="mt-6 grid grid-cols-3 gap-3">
          {actions.map((action) => (
            <button
              key={action.id}
              type="button"
              onClick={action.onClick}
              className="flex aspect-square flex-col items-center justify-center rounded-full border border-line bg-[#121821] px-2 text-center transition-colors hover:border-signal/45 hover:text-signal"
            >
              <span className="text-[0.62rem] leading-tight font-semibold tracking-[0.04em] text-ivory uppercase">
                {action.label}
              </span>
            </button>
          ))}
        </div>

        <div className="mt-5 rounded-xl border border-line bg-black/35 px-3 py-3 font-mono text-[0.68rem] leading-relaxed text-mist">
          {logLines.map((line) => (
            <p key={line}>{line}</p>
          ))}
          <p className="mt-2 text-fog">
            trades live: {tradesRunning}
          </p>
          <p className="mt-2 flex items-center gap-2 text-[0.62rem] tracking-[0.08em] text-edge uppercase">
            <span
              aria-hidden
              className="inline-block h-1.5 w-1.5 rounded-full bg-edge"
            />
            Server connected
          </p>
        </div>
      </div>
    </div>
  );
}

export function RobotConsole() {
  const router = useRouter();
  const [view, setView] = useState<ConsoleView>("home");
  const [status, setStatus] = useState<string | null>(null);
  const [pressed, setPressed] = useState<ActionId | null>(null);
  const [eaRunning, setEaRunning] = useState(false);
  const [eaMenuOpen, setEaMenuOpen] = useState(false);
  const [autoEngineOpen, setAutoEngineOpen] = useState(false);
  const [tradesRunning, setTradesRunning] = useState(0);
  const [openProfit, setOpenProfit] = useState(0);
  const [livePositions, setLivePositions] = useState<Mt5LivePosition[]>([]);
  const [tradeHistory, setTradeHistory] = useState<Mt5HistoryTrade[]>([]);
  const [tradesPanelOpen, setTradesPanelOpen] = useState(false);
  const [tradesSyncing, setTradesSyncing] = useState(false);
  const [tradesSyncError, setTradesSyncError] = useState<string | null>(null);
  const [eaLog, setEaLog] = useState<string[]>([
    "EA idle — press START on Home.",
  ]);
  const [themeId, setThemeId] = useState<AppThemeId>("signal");
  const [trackedBroker, setTrackedBroker] = useState<ActiveBrokerLink | null>(
    () => (typeof window === "undefined" ? null : loadActiveBrokerLink()),
  );
  const [pendingTrade, setPendingTrade] = useState<{
    trade: TradePush;
    eaName: string;
  } | null>(null);
  // Avoid SSR/hydration flash of default Lumoedge when an EA session exists.
  // Server + first hydration paint: ink shell. After mount: real EA or Lumoedge.
  const isClient = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const hostedEaJson = useSyncExternalStore(
    subscribeAccessStore,
    getActivatedEaSnapshot,
    getActivatedEaServerSnapshot,
  );
  const hostedEa: ManagedEa | null =
    !isClient || hostedEaJson === "__pending__" || hostedEaJson === ""
      ? null
      : (JSON.parse(hostedEaJson) as ManagedEa);
  const sessionReady = isClient;
  const logoTapRef = useRef<{ count: number; timer: number | null }>({
    count: 0,
    timer: null,
  });

  function onBrandLogoTripleTap() {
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

  useEffect(() => {
    if (!status) return;
    const id = window.setTimeout(() => setStatus(null), 2600);
    return () => window.clearTimeout(id);
  }, [status]);

  useEffect(() => {
    const theme = APP_THEMES.find((item) => item.id === themeId) ?? APP_THEMES[0];
    const root = document.documentElement;
    root.style.setProperty("--cta-from", theme.ctaFrom);
    root.style.setProperty("--cta-to", theme.ctaTo);
    root.style.setProperty("--signal", theme.signal);
  }, [themeId]);

  useEffect(() => {
    let cancelled = false;
    async function syncTradePush() {
      const pending = await remotePendingTrade();
      if (cancelled) return;
      setPendingTrade(pending);
    }
    void syncTradePush();
    const poll = window.setInterval(() => {
      void syncTradePush();
    }, 1200);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
    };
  }, []);

  // Without an activated EA, AppEntry unmounts this console and shows the cover
  // on the same URL — do not router-navigate (that opens Safari chrome in iOS PWA).

  // Sync mentor-uploaded EA image + name from Supabase so Open Console hero
  // matches the activated license (not a stale snapshot / build-default robot).
  useEffect(() => {
    if (!sessionReady) return;
    const session = loadAccessSession();
    if (!session.activatedAt || !session.eaId) return;
    let cancelled = false;
    void (async () => {
      const remote = await remoteFindEa(session.eaId!);
      if (cancelled || !remote) return;
      const snap = session.eaSnapshot;
      const changed =
        !snap ||
        snap.id !== remote.id ||
        snap.name !== remote.name ||
        snap.imageDataUrl !== remote.imageDataUrl;
      if (!changed) return;
      saveAccessSession({
        ...session,
        eaId: remote.id,
        eaSnapshot: remote,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionReady]);

  // Re-check approval + license against Supabase — localStorage alone must not grant console.
  useEffect(() => {
    if (!sessionReady || !hostedEa) return;
    let cancelled = false;
    void (async () => {
      const session = loadAccessSession();
      const code = session.licenseCode?.trim();
      const email = normalizeEmail(session.email);
      if (!code || !email) {
        clearAccessSession();
        return;
      }
      const [remote, sub, device] = await Promise.all([
        remoteKeyByCode(code),
        remoteFindSubscriber(email),
        remoteClaimDevice({
          email,
          deviceId: getOrCreateDeviceId(),
          mode: "check",
        }),
      ]);
      if (cancelled) return;
      // Transient misses (network / timeout): keep console — AppEntry already
      // fail-closed on entry; only definitive denials clear the session here.
      if (
        !remote.ok ||
        !sub.ok ||
        (!device.ok && device.error !== "DEVICE_MISMATCH")
      ) {
        return;
      }
      const key = remote.key;
      const holder = normalizeEmail(key?.holderEmail ?? "");
      const emailOk = !holder || email === holder;
      const eaOk = !key?.eaId || key.eaId === session.eaId;
      const approved = hasSubscriptionAccess(sub.subscriber);
      const deviceLocked = !device.ok && device.error === "DEVICE_MISMATCH";
      if (
        deviceLocked ||
        !approved ||
        !key ||
        key.status !== "active" ||
        !emailOk ||
        !eaOk
      ) {
        clearAccessSession();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionReady, hostedEa]);

  function flash(id: ActionId, message: string) {
    setPressed(id);
    setStatus(message);
    window.setTimeout(() => setPressed(null), 220);
  }

  async function syncLiveTrades(options?: { openPanel?: boolean }) {
    setTradesSyncing(true);
    if (options?.openPanel) setTradesSyncError(null);
    const result = await fetchMt5Positions();
    setTradesSyncing(false);
    if (!result.ok) {
      setTradesSyncError(result.error || "Trade sync failed.");
      if (options?.openPanel) {
        setTradesPanelOpen(true);
        setEaLog([
          "Positions sync failed.",
          result.error || "Reconnect under metatrader.",
        ]);
      }
      return result;
    }

    setTradesRunning(result.openCount);
    setOpenProfit(result.openProfit);
    setLivePositions(result.positions);
    setTradeHistory(result.history);
    setTradesSyncError(null);
    mergeMt5HistoryIntoEngine(result.history);

    const lines = [
      `Trades running: ${result.openCount}.`,
      result.openCount > 0
        ? `Floating P/L ${result.openProfit >= 0 ? "+" : ""}${result.openProfit.toFixed(2)}.`
        : "No open positions on this account.",
      result.history.length > 0
        ? `History today: ${result.history.length} closed.`
        : "History today empty.",
    ];
    if (result.positions[0]) {
      lines.splice(1, 0, formatPositionLine(result.positions[0]));
    }
    setEaLog(lines);

    if (options?.openPanel) {
      setTradesPanelOpen(true);
      setStatus(
        result.openCount > 0
          ? `${result.openCount} live position${result.openCount === 1 ? "" : "s"}.`
          : "No open positions.",
      );
    }
    return result;
  }

  useEffect(() => {
    if (!eaRunning) return;
    let cancelled = false;
    async function tick() {
      if (cancelled) return;
      await syncLiveTrades();
    }
    void tick();
    const timer = window.setInterval(() => {
      void tick();
    }, 8_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- poll while EA bubble is armed
  }, [eaRunning, trackedBroker?.token, trackedBroker?.apiBase]);

  function startEa() {
    setPressed("start");
    window.setTimeout(() => setPressed(null), 220);
    setEaRunning(true);
    setEaMenuOpen(false);
    setEaLog([
      "Auto Trade Engine armed.",
      "Syncing live open trades…",
      "Tap the bubble for Script / trades running / Stop EA.",
    ]);
    void syncLiveTrades();
    const broker = loadActiveBrokerLink();
    if (!broker?.token) {
      setStatus("ConnectEx required — open metatrader and Connect.");
      setAutoEngineOpen(true);
      return;
    }
    const quotes = loadAllowedSymbols();
    if (quotes.length === 0) {
      setStatus("Add Allowed symbols under SYMBOLS, then START again.");
      setAutoEngineOpen(true);
      return;
    }
    setStatus("Auto Trade Engine scanning Quotes…");
    setAutoEngineOpen(true);
  }

  function stopEa() {
    setEaRunning(false);
    setEaMenuOpen(false);
    setAutoEngineOpen(false);
    setTradesPanelOpen(false);
    setEaLog([
      "EA stopped.",
      tradesRunning > 0
        ? `Account still shows ${tradesRunning} open — reconnect START to resync.`
        : "No open positions at stop.",
    ]);
    setStatus("EA stopped.");
  }

  function startOverToCover() {
    setPressed("remove");
    stopEa();
    // Keep MT5/broker link (admin brokerConnections + trackedBroker) — only clear EA/access.
    setPendingTrade(null);
    setStatus(null);
    clearAccessSession();
    // Invalidate local device id so this browser can no longer match
    // le_device_bindings. Binding stays until superadmin Reactivate email.
    invalidateLocalDeviceId();
    // AppEntry swaps back to the access cover on this same URL (PWA standalone-safe).
  }

  function onAction(id: Exclude<ActionId, "add">) {
    if (id === "start") {
      startEa();
      return;
    }
    if (id === "symbols") {
      setPressed(id);
      window.setTimeout(() => setPressed(null), 220);
      setView("symbols");
      return;
    }
    if (id === "scan") {
      setPressed(id);
      window.setTimeout(() => setPressed(null), 220);
      setView("scan");
      return;
    }
    if (id === "remove") {
      startOverToCover();
      return;
    }
    const action = ACTIONS.find((item) => item.id === id);
    flash(id, action?.hint ?? "");
  }

  const activeEa = sessionReady ? hostedEa : null;
  const consoleTitle = activeEa?.name ?? "Lumoedge";
  const consoleHeroSrc =
    activeEa?.imageDataUrl || "/media/robot-console-hero-v4.jpg";
  const consoleHeroIsData = Boolean(activeEa?.imageDataUrl);

  // No activated EA → ink while redirecting to signup cover (never show empty Add Robot shell)
  if (!sessionReady || !activeEa) {
    return (
      <div
        className="min-h-dvh bg-ink"
        aria-busy="true"
        aria-label="Loading console"
      />
    );
  }

  // Persistent EA hero: sharp on HOME + Symbols; 60% blur on Settings + metatrader.
  // Scan keeps its own opaque panel (no shared hero).
  const heroBlurred = view === "settings" || view === "metatrader";
  const showSharedHero = view !== "scan";

  const homeShell = (
    <>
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
            {activeEa ? (
              <button
                type="button"
                onClick={onBrandLogoTripleTap}
                aria-label={`${consoleTitle} logo`}
                className="console-rise relative mb-4 h-24 w-24 overflow-hidden rounded-full border border-white/25 bg-ink-elevated sm:h-28 sm:w-28"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={
                    activeEa.imageDataUrl ||
                    "/media/lumoedge-logo-robot.png"
                  }
                  alt=""
                  className="absolute inset-0 h-full w-full object-cover"
                />
              </button>
            ) : null}
            <button
              type="button"
              onClick={onBrandLogoTripleTap}
              className="console-rise font-display text-[clamp(2.1rem,10vw,3.5rem)] leading-none font-semibold tracking-[0.06em] text-ivory uppercase"
              aria-label={consoleTitle}
            >
              {consoleTitle}
            </button>
            <p className="console-rise-delay-1 mt-2 text-[0.72rem] font-medium tracking-[0.08em] text-fog normal-case">
              powered by lumoedge.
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
                  onClick={() => onAction(action.id)}
                  className={`group flex flex-col items-center gap-2 px-1 py-2 text-ivory transition-[transform,color] duration-200 hover:text-signal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal ${
                    isPressed || (action.id === "start" && eaRunning)
                      ? "scale-95 text-signal"
                      : ""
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

          <ConsoleBottomNav
            active="home"
            onHome={() => setView("home")}
            onMetatrader={() => setView("metatrader")}
            onSettings={() => setView("settings")}
          />
        </section>
      </main>
    </>
  );

  const shell =
    view === "symbols" ? (
      <SymbolsPanel onBack={() => setView("home")} />
    ) : view === "scan" ? (
      <ScanPanel
        onBack={() => setView("home")}
        eaName={activeEa?.name ?? null}
        eaSymbols={activeEa?.symbols ?? []}
      />
    ) : view === "metatrader" ? (
      <MetatraderPanel
        onHome={() => setView("home")}
        onSettings={() => setView("settings")}
        onBrokerConnected={setTrackedBroker}
        initialBroker={trackedBroker}
      />
    ) : view === "settings" ? (
      <SettingsPanel
        onHome={() => setView("home")}
        onMetatrader={() => setView("metatrader")}
        onOpenScanner={() => setView("scan")}
        themeId={themeId}
        onThemeChange={setThemeId}
      />
    ) : (
      homeShell
    );

  return (
    <>
      {showSharedHero ? (
        <div className="console-shell relative flex min-h-dvh flex-col overflow-hidden bg-ink text-ivory">
          <ConsoleEaHeroBackground
            src={consoleHeroSrc}
            isDataUrl={consoleHeroIsData}
            blurred={heroBlurred}
            showFilament={view === "home"}
          />
          {shell}
        </div>
      ) : (
        shell
      )}
      {eaRunning && !eaMenuOpen ? (
        <EaControlBubble
          onOpen={() => setEaMenuOpen(true)}
          logoUrl={activeEa?.imageDataUrl || trackedBroker?.logoUrl}
        />
      ) : null}
      {eaMenuOpen ? (
        <EaControlMenu
          tradesRunning={tradesRunning}
          logLines={eaLog}
          brandName={activeEa?.name ?? "Lumoedge"}
          logoUrl={activeEa?.imageDataUrl || trackedBroker?.logoUrl}
          onClose={() => setEaMenuOpen(false)}
          onScript={() => {
            setEaMenuOpen(false);
            setEaLog([
              "Script → Auto Trade Engine.",
              "Walking Allowed Quotes with candle gate ≥70%.",
              activeEa
                ? `${activeEa.name} · ${tradeCommentForEa(activeEa.name)}`
                : "lumoedge~lumoedge",
            ]);
            setStatus("Auto Trade Engine scanning…");
            setAutoEngineOpen(true);
          }}
          onTradesRunning={() => {
            setEaMenuOpen(false);
            void syncLiveTrades({ openPanel: true });
          }}
          onStopEa={stopEa}
        />
      ) : null}
      {tradesPanelOpen ? (
        <TradesSyncPanel
          openCount={tradesRunning}
          openProfit={openProfit}
          positions={livePositions}
          history={tradeHistory}
          syncing={tradesSyncing}
          error={tradesSyncError}
          onClose={() => setTradesPanelOpen(false)}
          onRefresh={() => {
            void syncLiveTrades({ openPanel: true });
          }}
        />
      ) : null}
      {autoEngineOpen ? (
        <AutoTradeEngineOverlay
          open={autoEngineOpen}
          eaName={activeEa?.name ?? null}
          onClose={() => setAutoEngineOpen(false)}
          onOpened={(count) => {
            setEaLog([
              `Auto Trade opened ${count} — resyncing trades…`,
              "Tap bubble → trades running for live tickets.",
            ]);
            void syncLiveTrades();
          }}
          onStatus={setStatus}
        />
      ) : null}
      {pendingTrade ? (
        <TradePushPopup
          trade={pendingTrade.trade}
          eaName={pendingTrade.eaName}
          onDismiss={() => {
            const tradeId = pendingTrade.trade.id;
            void remoteDismissTrade(tradeId);
            setPendingTrade(null);
            setStatus(
              `Trade noted · ${pendingTrade.trade.symbol} lot ${pendingTrade.trade.lotSize}`,
            );
          }}
        />
      ) : null}
    </>
  );
}
