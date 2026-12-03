-- Run in the Supabase SQL editor when provisioning the MVP waitlist.
create table if not exists public.waitlist (
  id bigint generated always as identity primary key,
  email text not null unique,
  created_at timestamptz not null default now()
);

alter table public.waitlist enable row level security;

create policy "Allow anonymous waitlist inserts"
  on public.waitlist
  for insert
  to anon, authenticated
  with check (true);

create policy "No public reads of waitlist"
  on public.waitlist
  for select
  to anon, authenticated
  using (false);
