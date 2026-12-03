import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAdminEnv } from "./env";

let cached: SupabaseClient | null = null;

/** Service-role client for Next.js API routes only — never import in client components. */
export function createAdminClient(): SupabaseClient {
  const { url, serviceRoleKey, isConfigured } = getSupabaseAdminEnv();
  if (!isConfigured) {
    throw new Error(
      "Supabase admin is not configured. Set SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.",
    );
  }
  if (!cached) {
    cached = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return cached;
}

export function isAdminConfigured() {
  return getSupabaseAdminEnv().isConfigured;
}
