import type { Metadata } from "next";
import { AccessCover } from "@/components/access-cover";

export const metadata: Metadata = {
  title: "Get access",
  description:
    "Enter your name and email to request Lumoedge access, wait for approval, then activate your license.",
};

/** App access cover — Name + Email only, then wait / license / console. */
export default function AccessPage() {
  return <AccessCover />;
}
