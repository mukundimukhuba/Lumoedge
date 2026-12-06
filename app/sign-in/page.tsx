import type { Metadata } from "next";
import { AppEntry } from "@/components/app-entry";

export const metadata: Metadata = {
  title: {
    absolute: "Lumoedge",
  },
  description:
    "Enter your name and email to request Lumoedge access, wait for approval, then activate your license.",
};

/** Same PWA shell as `/` — cover or console without leaving standalone scope. */
export default function AccessPage() {
  return <AppEntry />;
}
