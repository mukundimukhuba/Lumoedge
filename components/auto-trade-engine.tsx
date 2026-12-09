"use client";

import { useEffect, useRef, useState } from "react";
import {
  clampLotsize,
  clampTrades,
  loadAllowedSymbols,
  type AllowedSymbol,
} from "@/lib/allowed-symbols";
import { loadActiveBrokerLink } from "@/lib/admin-store";
import {
  loadAccessSession,
  normalizeEmail,
} from "@/lib/access-store";
import {
  consumeScanQuota,
  fetchScanQuota,
  tradeCommentForEa,
  type ScanDirection,
} from "@/lib/chart-scan";
import { getOrCreateDeviceId } from "@/lib/device-id";
import {
  takeProfitForIndex,
  type TradeLevels,
} from "@/lib/mt5-levels";
import { SCAN_LIMIT_MESSAGE } from "@/lib/scan-quota";

export type AutoEnginePhase =
  | "idle"
  | "scanning"
  | "signal"
  | "countdown"
  | "sending"
  | "done"
  | "skip"
  | "error";

export type AutoEngineHistoryRow = {
  id: string;
  at: string;
  symbol: string;
  direction: ScanDirection | "skip";
  lotsize: string;
  trades: number;
  opened: number;
  detail: string;
};

type AutoPassPayload = {
  action: "buy" | "sell";
  direction: ScanDirection;
  accuracy: number;
  symbol: string;
  requestedSymbol: string;
  summary?: string;
  entry: number;
  stopLoss: number;
  levels: TradeLevels;
  source?: string;
};

type AutoSkipPayload = {
  action: "skip";
  accuracy?: number;
  symbol?: string;
  reason?: string;
  error?: string;
  code?: string;
};

type ScanWalkRow = {
  symbol: string;
  status: "pending" | "scanning" | "skip" | "pass";
  accuracy?: number;
  reason?: string;
};

function johannesburgDayKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function engineHistoryStorageKey(date = new Date()) {
  return `lumoedge.auto.history.${johannesburgDayKey(date)}`;
}

export function loadEngineHistory(): AutoEngineHistoryRow[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(engineHistoryStorageKey());
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AutoEngineHistoryRow[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function persistEngineHistory(rows: AutoEngineHistoryRow[]) {
  try {
    window.localStorage.setItem(
      engineHistoryStorageKey(),
      JSON.stringify(rows.slice(0, 40)),
    );
  } catch {
    // ignore
  }
}

/** Merge MT5 OrderHistory rows into today’s Auto Trade Engine history. */
export function mergeMt5HistoryIntoEngine(
  rows: Array<{
    ticket: string;
    symbol: string;
    direction: "buy" | "sell";
    lots: number;
    openTime?: string | null;
    closeTime?: string | null;
    detail: string;
  }>,
): AutoEngineHistoryRow[] {
  const existing = loadEngineHistory();
  const byId = new Map(existing.map((row) => [row.id, row]));
  for (const row of rows) {
    const id = `mt5_${row.ticket}`;
    if (byId.has(id)) continue;
    byId.set(id, {
      id,
      at: row.closeTime || row.openTime || new Date().toISOString(),
      symbol: row.symbol,
      direction: row.direction,
      lotsize: String(row.lots || 0),
      trades: 1,
      opened: 1,
      detail: row.detail,
    });
  }
  const next = Array.from(byId.values())
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 40);
  persistEngineHistory(next);
  return next;
}

async function postAutoScan(
  symbol: string,
  token: string,
  apiBase?: string | null,
  opts?: {
    email?: string;
    deviceId?: string;
    requireQuota?: boolean;
    consumeQuota?: boolean;
  },
): Promise<
  | AutoPassPayload
  | AutoSkipPayload
  | { action: "error"; error: string; code?: string }
> {
  const response = await fetch("/api/scan/auto", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    cache: "no-store",
    body: JSON.stringify({
      symbol,
      id: token,
      apiBase: apiBase || undefined,
      email: opts?.email,
      deviceId: opts?.deviceId,
      requireQuota: opts?.requireQuota === true,
      consumeQuota: opts?.consumeQuota === true,
    }),
  });
  const payload = (await response.json()) as {
    ok?: boolean;
    action?: string;
    direction?: ScanDirection;
    accuracy?: number;
    symbol?: string;
    requestedSymbol?: string;
    summary?: string;
    entry?: number;
    stopLoss?: number;
    levels?: TradeLevels;
    source?: string;
    reason?: string;
    error?: string;
    code?: string;
    message?: string | null;
  };

  if (payload.code === "SCAN_LIMIT" || response.status === 429) {
    return {
      action: "error",
      error: payload.message || payload.error || SCAN_LIMIT_MESSAGE,
      code: "SCAN_LIMIT",
    };
  }

  if (response.status === 401 || payload.code === "RECONNECT") {
    return {
      action: "error",
      error:
        payload.error ||
        "MT5 session expired. Reconnect under metatrader.",
      code: "RECONNECT",
    };
  }

  if (payload.action === "buy" || payload.action === "sell") {
    if (!payload.levels || !payload.symbol) {
      return {
        action: "skip",
        reason: "Pass missing entry+SL levels.",
        accuracy: payload.accuracy,
        symbol,
      };
    }
    return {
      action: payload.action,
      direction: payload.direction || payload.action,
      accuracy: payload.accuracy ?? 0,
      symbol: payload.symbol,
      requestedSymbol: payload.requestedSymbol || symbol,
      summary: payload.summary,
      entry: payload.entry ?? payload.levels.entry,
      stopLoss: payload.stopLoss ?? payload.levels.stopLoss,
      levels: payload.levels,
      source: payload.source,
    };
  }

  if (!response.ok && payload.error) {
    return {
      action: "error",
      error: payload.error,
      code: payload.code,
    };
  }

  return {
    action: "skip",
    accuracy: payload.accuracy,
    symbol: payload.symbol || symbol,
    reason: payload.reason || payload.error || "Skipped.",
    code: payload.code,
  };
}

export function AutoTradeEngineOverlay({
  open,
  eaName,
  onClose,
  onOpened,
  onStatus,
}: {
  open: boolean;
  eaName: string | null;
  onClose: () => void;
  onOpened: (count: number) => void;
  onStatus: (message: string) => void;
}) {
  const [phase, setPhase] = useState<AutoEnginePhase>("idle");
  const [walk, setWalk] = useState<ScanWalkRow[]>([]);
  const [signal, setSignal] = useState<AutoPassPayload | null>(null);
  const [lotsize, setLotsize] = useState("0.01");
  const [trades, setTrades] = useState(1);
  const [countdown, setCountdown] = useState(8);
  const [detail, setDetail] = useState<string | null>(null);
  const [opened, setOpened] = useState(0);
  const [history, setHistory] = useState<AutoEngineHistoryRow[]>(() =>
    loadEngineHistory(),
  );
  const abortRef = useRef(false);
  const runIdRef = useRef(0);

  useEffect(() => {
    if (!open) {
      abortRef.current = true;
      return;
    }
    abortRef.current = false;
    const runId = ++runIdRef.current;
    void runEngine(runId);
    return () => {
      abortRef.current = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- start once per open
  }, [open]);

  function pushHistory(row: AutoEngineHistoryRow) {
    setHistory((prev) => {
      const next = [row, ...prev].slice(0, 40);
      persistEngineHistory(next);
      return next;
    });
  }

  async function runEngine(runId: number) {
    const broker = loadActiveBrokerLink();
    if (!broker?.token) {
      setPhase("error");
      setDetail(
        "ConnectEx token required. Open metatrader and Connect before START.",
      );
      onStatus("Connect broker first — Auto Trade skipped.");
      return;
    }

    const allowed = loadAllowedSymbols();
    if (allowed.length === 0) {
      setPhase("error");
      setDetail(
        "No Quotes symbols. Add Allowed symbols (lot 0.01–1, trades 1–15) under SYMBOLS.",
      );
      onStatus("Add Allowed symbols under SYMBOLS first.");
      return;
    }

    const session = loadAccessSession();
    const email = normalizeEmail(session.email);
    const deviceId = getOrCreateDeviceId();
    if (!email || !deviceId) {
      setPhase("error");
      setDetail("Activate your license on this device before Auto Trade.");
      onStatus("License required for Auto Trade scans.");
      return;
    }

    const quota = await fetchScanQuota({ email, deviceId });
    const remaining = quota.ok
      ? quota.quota.remaining
      : quota.quota?.remaining;
    if (!quota.ok && remaining === undefined) {
      setPhase("error");
      setDetail(quota.error || "Could not verify daily scan quota.");
      onStatus(quota.error || "Scan quota unavailable.");
      return;
    }
    if ((remaining ?? 0) <= 0) {
      setPhase("error");
      setDetail(SCAN_LIMIT_MESSAGE);
      onStatus(SCAN_LIMIT_MESSAGE);
      pushHistory({
        id: `auto_${Date.now()}`,
        at: new Date().toISOString(),
        symbol: allowed[0]?.symbol || "—",
        direction: "skip",
        lotsize: allowed[0]?.lotsize || "0.01",
        trades: Number(allowed[0]?.trades) || 1,
        opened: 0,
        detail: SCAN_LIMIT_MESSAGE,
      });
      return;
    }

    setPhase("scanning");
    setSignal(null);
    setOpened(0);
    setDetail(null);
    setCountdown(8);
    setWalk(
      allowed.map((row) => ({
        symbol: row.symbol,
        status: "pending",
      })),
    );

    let winner: AutoPassPayload | null = null;
    let winnerCfg: AllowedSymbol | null = null;
    const identity = { email, deviceId };

    for (let i = 0; i < allowed.length; i += 1) {
      if (abortRef.current || runId !== runIdRef.current) return;
      const row = allowed[i]!;
      setWalk((prev) =>
        prev.map((item, idx) =>
          idx === i ? { ...item, status: "scanning" } : item,
        ),
      );

      const result = await postAutoScan(
        row.symbol,
        broker.token,
        broker.apiBase,
        { ...identity, requireQuota: true },
      );
      if (abortRef.current || runId !== runIdRef.current) return;

      if (result.action === "error") {
        setPhase("error");
        setDetail(result.error);
        onStatus(result.error);
        pushHistory({
          id: `auto_${Date.now()}`,
          at: new Date().toISOString(),
          symbol: row.symbol,
          direction: "skip",
          lotsize: row.lotsize,
          trades: Number(row.trades) || 1,
          opened: 0,
          detail: result.error,
        });
        return;
      }

      if (result.action === "buy" || result.action === "sell") {
        setWalk((prev) =>
          prev.map((item, idx) =>
            idx === i
              ? {
                  ...item,
                  status: "pass",
                  accuracy: result.accuracy,
                  reason: result.summary,
                }
              : item,
          ),
        );
        winner = result;
        winnerCfg = row;
        break;
      }

      setWalk((prev) =>
        prev.map((item, idx) =>
          idx === i
            ? {
                ...item,
                status: "skip",
                accuracy: result.accuracy,
                reason:
                  result.action === "skip" ? result.reason : "Skipped.",
              }
            : item,
        ),
      );
    }

    if (!winner || !winnerCfg) {
      setPhase("skip");
      setDetail("No symbol passed the ≥70% gate. SKIP — try again later.");
      onStatus("Auto Trade SKIP — no clear signal.");
      pushHistory({
        id: `auto_${Date.now()}`,
        at: new Date().toISOString(),
        symbol: allowed[0]?.symbol || "—",
        direction: "skip",
        lotsize: allowed[0]?.lotsize || "0.01",
        trades: Number(allowed[0]?.trades) || 1,
        opened: 0,
        detail: "Walked Quotes — no ≥70% pass.",
      });
      return;
    }

    const lot = clampLotsize(winnerCfg.lotsize) ?? 0.01;
    const tradeCount = clampTrades(winnerCfg.trades) ?? 1;
    setLotsize(String(lot));
    setTrades(tradeCount);
    setSignal(winner);
    setPhase("signal");
    onStatus(
      `${winner.direction.toUpperCase()} ${winner.symbol} · ${winner.accuracy}%`,
    );

    // Brief signal display, then 8s countdown.
    await sleep(900);
    if (abortRef.current || runId !== runIdRef.current) return;

    setPhase("countdown");
    for (let n = 8; n >= 1; n -= 1) {
      if (abortRef.current || runId !== runIdRef.current) return;
      setCountdown(n);
      await sleep(1000);
    }
    if (abortRef.current || runId !== runIdRef.current) return;

    // Re-gate before send.
    setPhase("sending");
    setDetail("Re-gating signal before OrderSend…");
    const freshBroker = loadActiveBrokerLink();
    if (!freshBroker?.token) {
      setPhase("error");
      setDetail("ConnectEx token lost before send. Reconnect under metatrader.");
      return;
    }

    const regate = await postAutoScan(
      winner.requestedSymbol || winner.symbol,
      freshBroker.token,
      freshBroker.apiBase,
      { ...identity, requireQuota: true },
    );
    if (abortRef.current || runId !== runIdRef.current) return;

    if (regate.action !== "buy" && regate.action !== "sell") {
      const reason =
        regate.action === "error"
          ? regate.error
          : regate.action === "skip"
            ? regate.reason || "Re-gate failed — SKIP."
            : "Re-gate failed — SKIP.";
      setPhase("skip");
      setDetail(reason);
      onStatus(
        regate.action === "error" && regate.code === "SCAN_LIMIT"
          ? SCAN_LIMIT_MESSAGE
          : "Re-gate SKIP — trades not opened.",
      );
      pushHistory({
        id: `auto_${Date.now()}`,
        at: new Date().toISOString(),
        symbol: winner.symbol,
        direction: "skip",
        lotsize: String(lot),
        trades: tradeCount,
        opened: 0,
        detail: `Re-gate: ${reason}`,
      });
      return;
    }

    if (regate.direction !== winner.direction) {
      setPhase("skip");
      setDetail(
        `Re-gate flipped ${winner.direction.toUpperCase()} → ${regate.direction.toUpperCase()}. SKIP.`,
      );
      onStatus("Re-gate side flip — SKIP.");
      pushHistory({
        id: `auto_${Date.now()}`,
        at: new Date().toISOString(),
        symbol: winner.symbol,
        direction: "skip",
        lotsize: String(lot),
        trades: tradeCount,
        opened: 0,
        detail: "Re-gate direction changed — not sent.",
      });
      return;
    }

    // Same daily scan pool as Chart Scanner — consume once before OrderSend.
    const consumed = await consumeScanQuota(identity);
    if (!consumed.ok) {
      const message =
        consumed.code === "SCAN_LIMIT"
          ? SCAN_LIMIT_MESSAGE
          : consumed.error || SCAN_LIMIT_MESSAGE;
      setPhase("error");
      setDetail(message);
      onStatus(message);
      pushHistory({
        id: `auto_${Date.now()}`,
        at: new Date().toISOString(),
        symbol: winner.symbol,
        direction: "skip",
        lotsize: String(lot),
        trades: tradeCount,
        opened: 0,
        detail: message,
      });
      return;
    }

    setSignal(regate);
    const plan = regate.levels;
    const comment = tradeCommentForEa(eaName);
    let filled = 0;
    let lastError: string | null = null;

    for (let i = 0; i < tradeCount; i += 1) {
      if (abortRef.current || runId !== runIdRef.current) return;
      const tpIndex = tradeCount === 1 ? 3 : (i % 3) + 1;
      const takeprofit =
        tradeCount === 1 ? plan.tp3 : takeProfitForIndex(plan, i);
      setDetail(
        `OrderSend ${i + 1}/${tradeCount} · ${regate.direction.toUpperCase()} ${plan.symbol} · SL ${plan.stopLoss} TP ${takeprofit}`,
      );

      try {
        const response = await fetch("/api/brokers/order", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          cache: "no-store",
          body: JSON.stringify({
            token: freshBroker.token,
            apiBase: freshBroker.apiBase || undefined,
            symbol: plan.symbol,
            direction: regate.direction,
            volume: lot,
            comment,
            slippage: 30,
            stoploss: plan.stopLoss,
            takeprofit,
            tpIndex,
          }),
        });
        const payload = (await response.json()) as {
          ok?: boolean;
          error?: string;
          code?: string;
          symbol?: string;
        };
        if (!response.ok || !payload.ok) {
          lastError = payload.error || "OrderSend rejected.";
          setDetail(`Reject on trade ${i + 1}: ${lastError}`);
          break;
        }
        filled += 1;
        setOpened(filled);
      } catch (error) {
        lastError =
          error instanceof Error ? error.message : "OrderSend failed.";
        break;
      }
    }

    setOpened(filled);
    onOpened(filled);

    if (filled > 0) {
      setPhase("done");
      const note = lastError
        ? `Opened ${filled}/${tradeCount} then stop: ${lastError}`
        : `Opened ${filled} ${regate.direction.toUpperCase()} ${plan.symbol} @ ${lot}`;
      setDetail(note);
      onStatus(note);
      pushHistory({
        id: `auto_${Date.now()}`,
        at: new Date().toISOString(),
        symbol: plan.symbol,
        direction: regate.direction,
        lotsize: String(lot),
        trades: tradeCount,
        opened: filled,
        detail: note,
      });
    } else {
      setPhase("error");
      const note = lastError || "OrderSend failed — no fills.";
      setDetail(note);
      onStatus(note);
      pushHistory({
        id: `auto_${Date.now()}`,
        at: new Date().toISOString(),
        symbol: plan.symbol,
        direction: regate.direction,
        lotsize: String(lot),
        trades: tradeCount,
        opened: 0,
        detail: note,
      });
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/75 px-4 py-6 backdrop-blur-sm sm:items-center"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auto-engine-heading"
        className="relative max-h-[min(92dvh,40rem)] w-full max-w-md overflow-y-auto border border-line bg-[#0b1017] px-5 pt-7 pb-5 shadow-[0_24px_70px_rgba(0,0,0,0.55)]"
      >
        <button
          type="button"
          onClick={() => {
            abortRef.current = true;
            onClose();
          }}
          aria-label="Close Auto Trade Engine"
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
          Auto Trade Engine
        </p>
        <h2
          id="auto-engine-heading"
          className="mt-1 font-display text-xl font-semibold tracking-[0.08em] text-ivory uppercase"
        >
          {phaseHeading(phase, countdown)}
        </h2>

        {phase === "scanning" || phase === "signal" || phase === "countdown" ? (
          <ul className="mt-5 space-y-2 border border-line bg-black/30 px-3 py-3">
            {walk.map((row) => (
              <li
                key={row.symbol}
                className="flex items-center justify-between gap-2 text-[0.72rem]"
              >
                <span className="font-semibold tracking-[0.06em] text-ivory">
                  {row.symbol}
                </span>
                <span
                  title={row.reason || undefined}
                  className={`tabular-nums ${
                    row.status === "pass"
                      ? "text-edge"
                      : row.status === "skip"
                        ? "text-fog"
                        : row.status === "scanning"
                          ? "text-signal"
                          : "text-mist"
                  }`}
                >
                  {row.status === "pass"
                    ? `PASS ${row.accuracy}%`
                    : row.status === "skip"
                      ? `SKIP ${row.accuracy ?? "—"}%`
                      : row.status === "scanning"
                        ? "Scanning…"
                        : "Queued"}
                </span>
              </li>
            ))}
          </ul>
        ) : null}

        {signal &&
        (phase === "signal" ||
          phase === "countdown" ||
          phase === "sending" ||
          phase === "done") ? (
          <div className="mt-5 border border-line bg-black/35 px-3 py-3">
            <p className="text-[0.72rem] font-semibold tracking-[0.1em] text-ivory uppercase">
              {signal.direction} · {signal.symbol} · {signal.accuracy}%
            </p>
            <p className="mt-2 font-mono text-[0.68rem] text-mist">
              Entry {signal.entry} · SL {signal.stopLoss}
            </p>
            <p className="mt-1 font-mono text-[0.68rem] text-fog">
              TP1 {signal.levels.tp1} · TP2 {signal.levels.tp2} · TP3{" "}
              {signal.levels.tp3}
            </p>
            <p className="mt-2 text-[0.65rem] text-fog">
              Lot {lotsize} · Trades {trades}
            </p>
          </div>
        ) : null}

        {phase === "countdown" ? (
          <p className="mt-5 text-center text-sm font-semibold tracking-[0.08em] text-signal">
            Opening trades in {countdown}s…
          </p>
        ) : null}

        {phase === "sending" ? (
          <div className="mt-5 flex items-center justify-center gap-2 text-sm text-mist">
            <span
              aria-hidden
              className="inline-block h-2 w-2 animate-pulse rounded-full bg-signal"
            />
            Sending OrderSend…
          </div>
        ) : null}

        {detail ? (
          <p
            className={`mt-4 text-xs leading-relaxed ${
              phase === "error" || phase === "skip"
                ? "text-signal"
                : "text-mist"
            }`}
            role="status"
          >
            {detail}
          </p>
        ) : null}

        {(phase === "done" || phase === "skip" || phase === "error") &&
        history.length > 0 ? (
          <div className="mt-5 border-t border-line pt-4">
            <p className="text-[0.62rem] font-semibold tracking-[0.16em] text-fog uppercase">
              Today · opened {opened}
            </p>
            <ul className="mt-2 max-h-36 space-y-2 overflow-y-auto">
              {history.slice(0, 6).map((row) => (
                <li
                  key={row.id}
                  className="border-b border-line/60 pb-2 text-[0.65rem] text-mist last:border-0"
                >
                  <span className="font-semibold text-ivory">
                    {row.direction.toUpperCase()} {row.symbol}
                  </span>
                  <span className="text-fog">
                    {" "}
                    · {row.opened}/{row.trades} @ {row.lotsize}
                  </span>
                  <p className="mt-0.5 text-fog">{row.detail}</p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {(phase === "done" ||
          phase === "skip" ||
          phase === "error" ||
          phase === "idle") && (
          <button
            type="button"
            onClick={onClose}
            className="console-cta mt-6 inline-flex w-full items-center justify-center rounded-full px-5 py-3 text-xs font-semibold tracking-[0.16em] text-ivory uppercase"
          >
            Close
          </button>
        )}
      </div>
    </div>
  );
}

function phaseHeading(phase: AutoEnginePhase, countdown: number): string {
  switch (phase) {
    case "scanning":
      return "Scanning Quotes…";
    case "signal":
      return "Signal locked";
    case "countdown":
      return `Opening in ${countdown}s`;
    case "sending":
      return "Sending trades";
    case "done":
      return "Done";
    case "skip":
      return "SKIP";
    case "error":
      return "Engine stopped";
    default:
      return "Armed";
  }
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });
}
