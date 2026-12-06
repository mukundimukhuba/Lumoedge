import { createAdminClient } from "@/lib/supabase/admin";
import {
  getSuperadminEmail,
  getSuperadminPassword,
  isSuperadminSeedConfigured,
} from "@/lib/superadmin";
import { sanitizeUpstreamError, withTimeout } from "@/lib/with-timeout";

const AUTH_ADMIN_MS = 12_000;

/**
 * Idempotent server seed: create or update the Supabase Auth superadmin
 * from SUPERADMIN_EMAIL + SUPERADMIN_PASSWORD. Never call from the browser.
 *
 * Avoids listing the entire Auth user directory on every portal login — that
 * path was hanging the SIGNING IN… UI when Auth Admin stalled.
 */
export async function ensureSuperadminUser(): Promise<{
  ok: boolean;
  created: boolean;
  updated: boolean;
  userId?: string;
  error?: string;
}> {
  if (!isSuperadminSeedConfigured()) {
    return {
      ok: false,
      created: false,
      updated: false,
      error: "SUPERADMIN_EMAIL_OR_PASSWORD_MISSING",
    };
  }

  const email = getSuperadminEmail();
  const password = getSuperadminPassword();
  const supabase = createAdminClient();

  try {
    const { data, error } = await withTimeout(
      supabase.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          role: "superadmin",
          name: "Lumoedge Superadmin",
        },
      }),
      AUTH_ADMIN_MS,
      "Superadmin create",
    );

    if (!error && data.user) {
      return {
        ok: true,
        created: true,
        updated: false,
        userId: data.user.id,
      };
    }

    const message = error?.message ?? "Could not create portal login user";
    if (!/already|registered|exists/i.test(message)) {
      return {
        ok: false,
        created: false,
        updated: false,
        error: sanitizeUpstreamError(message, "Auth unavailable. Try again."),
      };
    }

    // User already exists — find id with a small paginated scan (early exit).
    let page = 1;
    while (page <= 8) {
      const listed = await withTimeout(
        supabase.auth.admin.listUsers({ page, perPage: 50 }),
        AUTH_ADMIN_MS,
        "Superadmin lookup",
      );
      if (listed.error) {
        return {
          ok: false,
          created: false,
          updated: false,
          error: sanitizeUpstreamError(
            listed.error.message,
            "Auth unavailable. Try again.",
          ),
        };
      }
      const users = listed.data.users ?? [];
      const existing = users.find(
        (user) => (user.email ?? "").trim().toLowerCase() === email,
      );
      if (existing) {
        const updated = await withTimeout(
          supabase.auth.admin.updateUserById(existing.id, {
            password,
            email_confirm: true,
            user_metadata: {
              ...(existing.user_metadata ?? {}),
              role: "superadmin",
              name: "Lumoedge Superadmin",
            },
          }),
          AUTH_ADMIN_MS,
          "Superadmin update",
        );
        if (updated.error) {
          return {
            ok: false,
            created: false,
            updated: false,
            error: sanitizeUpstreamError(
              updated.error.message,
              "Auth unavailable. Try again.",
            ),
          };
        }
        return {
          ok: true,
          created: false,
          updated: true,
          userId: updated.data.user?.id ?? existing.id,
        };
      }
      if (users.length < 50) break;
      page += 1;
    }

    return {
      ok: false,
      created: false,
      updated: false,
      error: "SUPERADMIN_AUTH_USER_NOT_FOUND",
    };
  } catch (error) {
    return {
      ok: false,
      created: false,
      updated: false,
      error:
        error instanceof Error
          ? sanitizeUpstreamError(error.message, "Auth unavailable. Try again.")
          : "Could not prepare portal login",
    };
  }
}
