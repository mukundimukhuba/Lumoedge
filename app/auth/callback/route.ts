import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { getSupabasePublicEnv } from "@/lib/supabase/env";

/** Exchange auth code (password recovery / magic link) for a session cookie. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = url.searchParams.get("next") || "/auth/reset";
  const { url: supabaseUrl, anonKey, isConfigured } = getSupabasePublicEnv();

  if (!code || !isConfigured) {
    return NextResponse.redirect(new URL("/sign-in", url.origin));
  }

  const redirect = NextResponse.redirect(new URL(next, url.origin));
  const supabase = createServerClient(supabaseUrl, anonKey, {
    cookies: {
      getAll() {
        return request.headers
          .get("cookie")
          ?.split("; ")
          .filter(Boolean)
          .map((part) => {
            const idx = part.indexOf("=");
            return {
              name: idx === -1 ? part : part.slice(0, idx),
              value: idx === -1 ? "" : part.slice(idx + 1),
            };
          }) ?? [];
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          redirect.cookies.set(name, value, options);
        });
      },
    },
  });

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    return NextResponse.redirect(
      new URL("/sign-in?error=auth_callback", url.origin),
    );
  }
  return redirect;
}
