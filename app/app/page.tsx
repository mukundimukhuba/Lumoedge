import type { Metadata } from "next";
import { AppEntry } from "@/components/app-entry";

export const metadata: Metadata = {
  title: {
    absolute: "Lumoedge",
  },
  description: "Lumoedge robot console — host and run your edge.",
};

/** Console deep link uses the same in-scope shell as `/` (no Safari handoff). */
export default function AppShellPage() {
  return <AppEntry />;
}
