import type { Metadata } from "next";
import { AccessCover } from "@/components/access-cover";

export const metadata: Metadata = {
  title: "Sign in",
  description:
    "Sign in or create a Lumoedge account, wait for Mentors approval, then enter a license key.",
};

/** Cover login / registration surface. */
export default function AccessPage() {
  return <AccessCover />;
}
