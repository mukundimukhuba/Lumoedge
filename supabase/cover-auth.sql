-- Cover auth: contact on mentors + email uniqueness for signup.
-- Safe to re-run.

alter table public.le_mentors
  add column if not exists contact text not null default '';

alter table public.le_mentors
  add column if not exists auth_user_id uuid;

create unique index if not exists le_mentors_email_unique
  on public.le_mentors (lower(email));

-- Pending mentor insert via service-role API only (RLS stays locked for anon).
-- No public select/update on le_mentors.
