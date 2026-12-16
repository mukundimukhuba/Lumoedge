"use client";

import { EconomicCalendarScreen } from "@/components/economic-calendar";

export function DevEconomicCalendarClient() {
  return (
    <EconomicCalendarScreen
      onBack={() => {
        window.history.back();
      }}
    />
  );
}
