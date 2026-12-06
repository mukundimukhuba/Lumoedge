import type { Metadata } from "next";
import { AppEntry } from "@/components/app-entry";

export const metadata: Metadata = {
  // Absolute so iOS Add to Home Screen uses "Lumoedge", not "Get access".
  title: {
    absolute: "Lumoedge",
  },
  description:
    "Enter your name and email to request Lumoedge access, wait for approval, then enter a license key.",
};

/** Access cover ↔ console shell — same URL so PWA standalone never breaks. */
export default function HomePage() {
  return <AppEntry />;
}
