import type { Metadata } from "next";
import { AccessCover } from "@/components/access-cover";

export const metadata: Metadata = {
  title: "Get access",
  description: "Get access to Lumoedge — enter your details and license key.",
};

export default function AccessPage() {
  return <AccessCover />;
}
