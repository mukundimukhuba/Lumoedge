import { redirect } from "next/navigation";
import { DevEconomicCalendarClient } from "./client";

export default function DevEconomicCalendarPage() {
  if (process.env.NODE_ENV === "production") {
    redirect("/");
  }
  return <DevEconomicCalendarClient />;
}
