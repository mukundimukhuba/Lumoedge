import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { AdminDashboard } from "@/components/admin-dashboard";

export const metadata: Metadata = {
  title: "Admin",
  description: "Lumoedge admin portal — Portal login required.",
  robots: { index: false, follow: false },
};

function AdminPortalFallback() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-ink px-6 text-ivory">
      <div className="w-full max-w-md border border-line bg-ink-elevated px-5 py-6">
        <p className="text-[0.65rem] font-semibold tracking-[0.18em] text-mist uppercase">
          Admin unlock
        </p>
        <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight">
          Portal login
        </h1>
        <p className="mt-3 text-sm text-fog">Loading portal…</p>
      </div>
    </div>
  );
}

async function AdminPortal() {
  // Request-time only (Cache Components): never bake an open admin shell into
  // a static preview/production prerender. Client still requires Portal login.
  await connection();
  return <AdminDashboard />;
}

export default function AdminPage() {
  return (
    <Suspense fallback={<AdminPortalFallback />}>
      <AdminPortal />
    </Suspense>
  );
}
