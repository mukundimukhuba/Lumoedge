import type { Metadata } from "next";
import { AppEntry } from "@/components/app-entry";

export const metadata: Metadata = {
  title: "Lumoedge",
  description:
    "Enter your name and email to request Lumoedge access, wait for approval, then enter a license key.",
  openGraph: {
    title: "Lumoedge",
    images: [{ url: "/icons/og-share.jpg", width: 1200, height: 630 }],
  },
  twitter: {
    title: "Lumoedge",
    images: ["/icons/og-share.jpg"],
  },
  appleWebApp: {
    title: "Lumoedge",
  },
};

/** Access cover ↔ console shell — same URL so PWA standalone never breaks. */
export default function HomePage() {
  return <AppEntry />;
}
