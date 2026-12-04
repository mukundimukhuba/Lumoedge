import { createAdminClient } from "@/lib/supabase/admin";
import {
  getSuperadminEmail,
  getSuperadminPassword,
  isSuperadminSeedConfigured,
} from "@/lib/superadmin";

/**
 * Idempotent server seed: create or update the Supabase Auth superadmin
 * from SUPERADMIN_EMAIL + SUPERADMIN_PASSWORD. Never call from the browser.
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

  const { data: listed, error: listError } = await supabase.auth.admin.listUsers({
    page: 1,
    perPage: 200,
  });
  if (listError) {
    return {
      ok: false,
      created: false,
      updated: false,
      error: listError.message,
    };
  }

  const existing = (listed.users ?? []).find(
    (user) => (user.email ?? "").trim().toLowerCase() === email,
  );

  if (existing) {
    const { data, error } = await supabase.auth.admin.updateUserById(
      existing.id,
      {
        password,
        email_confirm: true,
        user_metadata: {
          ...(existing.user_metadata ?? {}),
          role: "superadmin",
          name: "Lumoedge Superadmin",
        },
      },
    );
    if (error) {
      return {
        ok: false,
        created: false,
        updated: false,
        error: error.message,
      };
    }
    return {
      ok: true,
      created: false,
      updated: true,
      userId: data.user?.id ?? existing.id,
    };
  }

  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      role: "superadmin",
      name: "Lumoedge Superadmin",
    },
  });
  if (error || !data.user) {
    return {
      ok: false,
      created: false,
      updated: false,
      error: error?.message ?? "Could not create portal login user",
    };
  }
  return { ok: true, created: true, updated: false, userId: data.user.id };
}
