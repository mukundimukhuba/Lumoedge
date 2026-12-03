import type { Metadata } from "next";
import { AdminDashboard } from "@/components/admin-dashboard";

export const metadata: Metadata = {
  title: "Admin",
  description: "Lumoedge admin dashboard — preview only.",
};

export default function AdminPage() {
  return <AdminDashboard />;
}
