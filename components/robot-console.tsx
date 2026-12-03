"use client";

import Image from "next/image";
import Link from "next/link";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";

type ActionId = "start" | "symbols" | "scan" | "remove" | "add";
type ConsoleView = "home" | "symbols" | "scan" | "metatrader" | "settings";
type BottomNavId = "home" | "metatrader" | "settings";

type AllowedSymbol = {
  symbol: string;
  name: string;
  lotsize: string;
  trades: string;
};

const ACTIONS: {
  id: Exclude<ActionId, "add">;
  label: string;
  hint?: string;
}[] = [
  { id: "start", label: "START", hint: "Engine armed — awaiting host key." },
  { id: "symbols", label: "SYMBOLS" },
  { id: "scan", label: "SCAN" },
  { id: "remove", label: "REMOVE", hint: "Nothing to remove. Host a robot first." },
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
  const [allowed, setAllowed] = useState<AllowedSymbol[]>([]);
  const [selected, setSelected] = useState<{
    symbol: string;
    name: string;
  } | null>(null);
  const [lotsize, setLotsize] = useState("0.01");
  const [trades, setTrades] = useState("1");
  const [formError, setFormError] = useState<string | null>(null);
  const lotInputRef = useRef<HTMLInputElement>(null);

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

    const lot = lotsize.trim();
    const tradeCount = trades.trim();
    const lotValue = Number(lot);
    const tradesValue = Number(tradeCount);

    if (!lot || Number.isNaN(lotValue) || lotValue <= 0) {
      setFormError("Enter a valid lot size greater than 0.");
      return;
    }
    if (
      !tradeCount ||
      Number.isNaN(tradesValue) ||
      !Number.isInteger(tradesValue) ||
      tradesValue < 1
    ) {
      setFormError("Enter how many trades as a whole number ≥ 1.");
      return;
    }

    setAllowed((prev) => [
      ...prev.filter((item) => item.symbol !== selected.symbol),
      {
        symbol: selected.symbol,
        name: selected.name,
        lotsize: lot,
        trades: String(tradesValue),
      },
    ]);
    setSelected(null);
    setFormError(null);
    setQuery("");
    setTab("allowed");
  }

  function removeAllowed(symbol: string) {
    setAllowed((prev) => prev.filter((item) => item.symbol !== symbol));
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
              Choosing a symbol does not save it. Enter lot size and trades,
              then Save.
            </p>
            <div className="mt-5 grid gap-4">
              <label className="block text-xs tracking-[0.12em] text-fog uppercase">
                Lot size
                <input
                  ref={lotInputRef}
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0.01"
                  value={lotsize}
                  onChange={(event) => setLotsize(event.target.value)}
                  className="mt-2 w-full border border-line bg-ink px-3 py-2.5 text-sm normal-case tracking-normal text-ivory outline-none focus:border-signal/50"
                />
              </label>
              <label className="block text-xs tracking-[0.12em] text-fog uppercase">
                Trades
                <input
                  type="number"
                  inputMode="numeric"
                  step="1"
                  min="1"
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

function ScanPanel({ onBack }: { onBack: () => void }) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(file));
    setFileName(file.name);
  }

  function clearPreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setFileName(null);
    if (inputRef.current) inputRef.current.value = "";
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
          Scan
        </span>
      </header>
      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col px-5 pb-8 sm:px-8">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-ivory sm:text-3xl">
          Chart Scanner
        </h1>
        <p className="mt-2 text-sm text-fog">
          Upload an MT5 chart screenshot. Preview stays on-device for now —
          nothing is uploaded.
        </p>

        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={onFileChange}
        />

        {!previewUrl ? (
          <label
            htmlFor={inputId}
            className="mt-8 flex min-h-56 cursor-pointer flex-col items-center justify-center border border-dashed border-line px-6 py-10 text-center transition-colors hover:border-signal/50 hover:bg-white/[0.02]"
          >
            <IconScan className="h-8 w-8 text-mist" />
            <span className="mt-4 text-sm font-semibold tracking-[0.12em] text-ivory uppercase">
              Upload MT5 screenshot
            </span>
            <span className="mt-2 max-w-xs text-xs leading-relaxed text-fog">
              PNG or JPG from MetaTrader 5. Client-side preview only.
            </span>
          </label>
        ) : (
          <div className="mt-8 flex flex-1 flex-col">
            <div className="relative min-h-56 overflow-hidden border border-line bg-ink-elevated">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewUrl}
                alt={fileName ? `Preview of ${fileName}` : "Chart preview"}
                className="max-h-[50vh] w-full object-contain"
              />
            </div>
            <p className="mt-3 truncate text-xs text-fog">{fileName}</p>
            <div className="mt-5 flex flex-wrap gap-3">
              <label
                htmlFor={inputId}
                className="inline-flex cursor-pointer items-center justify-center border border-line px-4 py-2.5 text-xs font-semibold tracking-[0.14em] text-mist uppercase transition-colors hover:border-edge/40 hover:text-ivory"
              >
                Replace
              </label>
              <button
                type="button"
                onClick={clearPreview}
                className="inline-flex items-center justify-center border border-line px-4 py-2.5 text-xs font-semibold tracking-[0.14em] text-mist uppercase transition-colors hover:border-signal/40 hover:text-ivory"
              >
                Clear
              </button>
            </div>
            <p className="mt-6 text-xs leading-relaxed text-fog">
              Scan analysis is stubbed — connect vision/processing when ready.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function MetatraderPanel({
  onHome,
  onSettings,
}: {
  onHome: () => void;
  onSettings: () => void;
}) {
  return (
    <div className="console-panel relative z-10 flex min-h-dvh flex-col bg-ink text-ivory">
      <header className="flex items-center justify-between px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-3 sm:px-8">
        <button
          type="button"
          onClick={onHome}
          className="text-[0.7rem] font-semibold tracking-[0.22em] text-ivory/80 uppercase transition-colors hover:text-ivory"
        >
          Back
        </button>
        <span className="text-[0.65rem] font-medium tracking-[0.18em] text-mist lowercase">
          metatrader
        </span>
      </header>
      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col px-5 pb-3 sm:px-8">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-ivory sm:text-3xl">
          MetaTrader
        </h1>
        <p className="mt-2 text-sm text-fog">
          Connection stub — host a robot key and link an MT5 terminal later.
        </p>
        <div className="mt-8 border border-dashed border-line px-4 py-8 text-sm text-fog">
          No terminal linked yet.
        </div>
        <div className="mt-auto">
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

function SettingsPanel({
  onHome,
  onMetatrader,
}: {
  onHome: () => void;
  onMetatrader: () => void;
}) {
  return (
    <div className="console-panel relative z-10 flex min-h-dvh flex-col bg-ink text-ivory">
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
          Preferences stub — account, notifications, and host defaults land
          here later.
        </p>
        <div className="mt-8 border border-dashed border-line px-4 py-8 text-sm text-fog">
          No settings configured yet.
        </div>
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

export function RobotConsole() {
  const [view, setView] = useState<ConsoleView>("home");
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

  function onAction(id: Exclude<ActionId, "add">) {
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
    const action = ACTIONS.find((item) => item.id === id);
    flash(id, action?.hint ?? "");
  }

  if (view === "symbols") {
    return <SymbolsPanel onBack={() => setView("home")} />;
  }

  if (view === "scan") {
    return <ScanPanel onBack={() => setView("home")} />;
  }

  if (view === "metatrader") {
    return (
      <MetatraderPanel
        onHome={() => setView("home")}
        onSettings={() => setView("settings")}
      />
    );
  }

  if (view === "settings") {
    return (
      <SettingsPanel
        onHome={() => setView("home")}
        onMetatrader={() => setView("metatrader")}
      />
    );
  }

  return (
    <div className="console-shell relative flex min-h-dvh flex-col overflow-hidden bg-ink text-ivory">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <Image
          src="/media/robot-console-hero-v4.jpg"
          alt=""
          fill
          priority
          sizes="100vw"
          className="console-hero-media object-cover object-[center_top]"
        />
        <div className="absolute inset-0 bg-[radial-gradient(72%_50%_at_50%_18%,rgba(255,106,42,0.1),transparent_60%),linear-gradient(180deg,rgba(6,8,12,0.22)_0%,rgba(6,8,12,0.06)_24%,rgba(6,8,12,0.42)_56%,rgba(6,8,12,0.96)_100%)]" />
        <div className="console-filament pointer-events-none absolute inset-x-0 top-[8%] mx-auto h-[40%] w-[min(100vw,34rem)] opacity-50" />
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

          <ConsoleBottomNav
            active="home"
            onHome={() => setView("home")}
            onMetatrader={() => setView("metatrader")}
            onSettings={() => setView("settings")}
          />
        </section>
      </main>
    </div>
  );
}
