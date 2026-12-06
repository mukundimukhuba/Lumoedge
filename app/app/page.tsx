import type { Metadata } from "next";
import { AppEntry } from "@/components/app-entry";

export const metadata: Metadata = {
  title: "Lumoedge",
  description: "Lumoedge robot console — host and run your edge.",
  openGraph: {
    title: "Lumoedge",
  },
  appleWebApp: {
    title: "Lumoedge",
  },
};

/** Console deep link uses the same in-scope shell as `/` (no Safari handoff). */
export default function AppShellPage() {
  return <AppEntry />;
}
