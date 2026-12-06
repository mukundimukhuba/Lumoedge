"use client";

import { useSyncExternalStore } from "react";
import { AccessCover } from "@/components/access-cover";
import { RobotConsole } from "@/components/robot-console";
import {
  getActivatedEaServerSnapshot,
  getActivatedEaSnapshot,
  subscribeAccessStore,
} from "@/lib/access-store";

/**
 * Single PWA shell for `/`, `/sign-in`, and `/app`.
 * License activate swaps cover → console in-place (no route change) so iOS
 * Home Screen stays display-standalone instead of opening Safari chrome.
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

  if (!isClient || hostedEaJson === "__pending__") {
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

  if (hostedEaJson) {
    return <RobotConsole />;
  }

  return <AccessCover />;
}
