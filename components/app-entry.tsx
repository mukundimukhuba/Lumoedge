"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { AccessCover } from "@/components/access-cover";
import { RobotConsole } from "@/components/robot-console";
import {
  clearAccessSession,
  getActivatedEaServerSnapshot,
  getActivatedEaSnapshot,
  loadAccessSession,
  normalizeEmail,
  subscribeAccessStore,
} from "@/lib/access-store";
import { remoteFindSubscriber } from "@/lib/remote-admin";

type CoverGate = "checking" | "open" | "cover";

/**
 * Single PWA shell for `/`, `/sign-in`, and `/app`.
 * License activate swaps cover → console in-place (no route change) so iOS
 * Home Screen stays display-standalone instead of opening Safari chrome.
 *
 * Cover gate is fail-closed: a local activated EA alone never opens the
 * console until Supabase confirms le_subscribers status === "approved".
 * Transient network misses stay on checking (retry) — never open console.
 */
export function AppEntry() {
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
  const [gate, setGate] = useState<CoverGate>("checking");
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (!isClient || hostedEaJson === "__pending__") return;

    // No local activation → cover. No remote call needed.
    if (!hostedEaJson) {
      setGate("cover");
      return;
    }

    let cancelled = false;
    setGate("checking");

    void (async () => {
      const session = loadAccessSession();
      const email = normalizeEmail(session.email);
      if (!email || !session.activatedAt || !session.eaId) {
        clearAccessSession();
        if (!cancelled) setGate("cover");
        return;
      }

      const remote = await remoteFindSubscriber(email);
      if (cancelled) return;
      // Transient network/API miss: stay checking and retry — never open console.
      if (!remote.ok) {
        window.setTimeout(() => {
          if (!cancelled) setRetryTick((n) => n + 1);
        }, 2000);
        return;
      }
      // Fail closed on definitive remote status (pending / declined / missing).
      if (remote.subscriber?.status !== "approved") {
        clearAccessSession();
        setGate("cover");
        return;
      }
      setGate("open");
    })();

    return () => {
      cancelled = true;
    };
  }, [isClient, hostedEaJson, retryTick]);

  if (
    !isClient ||
    hostedEaJson === "__pending__" ||
    (Boolean(hostedEaJson) && gate === "checking")
  ) {
    return (
      <div
        className="flex min-h-dvh items-center justify-center bg-ink text-fog"
        aria-busy="true"
        aria-label="Loading"
      >
        Loading…
      </div>
    );
  }

  if (hostedEaJson && gate === "open") {
    return <RobotConsole />;
  }

  return <AccessCover />;
}
