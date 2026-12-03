/**
 * Some secret stores ship SUPABASE_URL as the REST root
 * (`https://…supabase.co/rest/v1`). supabase-js expects the project URL
 * (`https://…supabase.co`).
 */
export function normalizeSupabaseUrl(raw: string) {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  return trimmed.replace(/\/rest\/v1$/i, "");
}

/**
 * Resolve Supabase env for server + browser.
 * Accepts both NEXT_PUBLIC_* (Vercel / Next client bundle) and plain
 * SUPABASE_* names (Cursor app secrets / agent env).
 */
export function getSupabasePublicEnv() {
  const url = normalizeSupabaseUrl(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
      process.env.SUPABASE_URL?.trim() ||
      "",
  );
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.SUPABASE_ANON_KEY?.trim() ||
    "";
  return { url, anonKey, isConfigured: Boolean(url && anonKey) };
}

export function getSupabaseServiceRoleKey() {
  return process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
}

/** Server admin path: URL + service role (bypasses RLS). */
export function getSupabaseAdminEnv() {
  const { url } = getSupabasePublicEnv();
  const serviceRoleKey = getSupabaseServiceRoleKey();
  return {
    url,
    serviceRoleKey,
    isConfigured: Boolean(url && serviceRoleKey),
  };
}
