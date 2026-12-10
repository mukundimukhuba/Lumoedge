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
import { hasSubscriptionAccess } from "@/lib/admin-store";
import { remoteFindSubscriber, remoteKeyByCode } from "@/lib/remote-admin";

type CoverGate = "checking" | "open" | "cover";

/**
 * Single PWA shell for `/`, `/sign-in`, and `/app`.
 * License activate swaps cover → console in-place (no route change) so iOS
 * Home Screen stays display-standalone instead of opening Safari chrome.
 *
 * Cover gate is fail-closed: a local activated EA alone never opens the
 * console until Supabase confirms Subscription approved AND the license
 * code is still active for that email. Transient misses retry — never open.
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
      const code = session.licenseCode?.trim() ?? "";
      if (!email || !session.activatedAt || !session.eaId || !code) {
        clearAccessSession();
        if (!cancelled) setGate("cover");
        return;
      }

      const [remote, license] = await Promise.all([
        remoteFindSubscriber(email),
        remoteKeyByCode(code),
      ]);
      if (cancelled) return;
      // Transient network/API miss: stay checking and retry — never open console.
      if (!remote.ok || !license.ok) {
        window.setTimeout(() => {
          if (!cancelled) setRetryTick((n) => n + 1);
        }, 2000);
        return;
      }
      // Fail closed: Capepulse access is Subscription-panel only
      // (approved + source=subscription). paid_csv / null never open console.
      if (!hasSubscriptionAccess(remote.subscriber)) {
        clearAccessSession();
        setGate("cover");
        return;
      }
      const key = license.key;
      const holder = normalizeEmail(key?.holderEmail ?? "");
      const emailOk = !holder || holder === email;
      const eaOk = !key?.eaId || key.eaId === session.eaId;
      if (!key || key.status !== "active" || !emailOk || !eaOk) {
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
