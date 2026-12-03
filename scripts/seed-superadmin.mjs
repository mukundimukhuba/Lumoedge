#!/usr/bin/env node
/**
 * Idempotent superadmin seed for Supabase Auth.
 * Reads SUPERADMIN_EMAIL + SUPERADMIN_PASSWORD (+ service role) from env.
 * Never prints credential values.
 */
import { createClient } from "@supabase/supabase-js";

function normalizeUrl(raw) {
  return String(raw || "")
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/rest\/v1$/i, "");
}

const email = (process.env.SUPERADMIN_EMAIL || "").trim().toLowerCase();
const password = process.env.SUPERADMIN_PASSWORD || "";
const url = normalizeUrl(
  process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "",
);
const serviceKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SECRET_KEY ||
  "";

if (!email || !password) {
  console.error("Missing SUPERADMIN_EMAIL or SUPERADMIN_PASSWORD");
  process.exit(1);
}
if (!url || !serviceKey) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const supabase = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { data: listed, error: listError } = await supabase.auth.admin.listUsers({
  page: 1,
  perPage: 200,
});
if (listError) {
  console.error("listUsers failed");
  process.exit(1);
}

const existing = (listed.users || []).find(
  (user) => (user.email || "").trim().toLowerCase() === email,
);

if (existing) {
  const { error } = await supabase.auth.admin.updateUserById(existing.id, {
    password,
    email_confirm: true,
    user_metadata: {
      ...(existing.user_metadata || {}),
      role: "superadmin",
      name: "Lumoedge Superadmin",
    },
  });
  if (error) {
    console.error("updateUser failed");
    process.exit(1);
  }
  console.log("superadmin updated");
  process.exit(0);
}

const { error } = await supabase.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
  user_metadata: {
    role: "superadmin",
    name: "Lumoedge Superadmin",
  },
});
if (error) {
  console.error("createUser failed");
  process.exit(1);
}
console.log("superadmin created");
