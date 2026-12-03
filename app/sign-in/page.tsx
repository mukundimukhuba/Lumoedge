import type { Metadata } from "next";
import { AccessCover } from "@/components/access-cover";

export const metadata: Metadata = {
  title: "Get access",
  description:
    "Request Lumoedge access, wait for Subscription approval, then enter a license key.",
};

export default function AccessPage() {
  return <AccessCover />;
}
