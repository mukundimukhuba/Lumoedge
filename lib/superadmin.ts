/** Server-only superadmin allowlist (never NEXT_PUBLIC_*). */

export function getSuperadminEmail() {
  return process.env.SUPERADMIN_EMAIL?.trim().toLowerCase() || "";
}

export function getSuperadminPassword() {
  return process.env.SUPERADMIN_PASSWORD ?? "";
}

export function isSuperadminEmail(email: string) {
  const expected = getSuperadminEmail();
  if (!expected) return false;
  return email.trim().toLowerCase() === expected;
}

export function isSuperadminSeedConfigured() {
  return Boolean(getSuperadminEmail() && getSuperadminPassword());
}
