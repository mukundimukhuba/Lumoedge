-- Lumoedge robot console schema (preview).
-- Tables use le_ prefix to avoid colliding with legacy public tables
-- (license_keys, broker_connections, managed_eas, subscriptions, …).
-- Safe to re-run.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Mentors
-- ---------------------------------------------------------------------------
create table if not exists public.le_mentors (
  id text primary key,
  name text not null,
  email text not null,
  contact text not null default '',
  auth_user_id uuid,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'declined')),
  registered_at timestamptz not null default now()
);

create index if not exists le_mentors_email_idx on public.le_mentors (lower(email));
create index if not exists le_mentors_status_idx on public.le_mentors (status);

-- ---------------------------------------------------------------------------
-- Access requests / subscriptions (pending → approved / declined)
-- ---------------------------------------------------------------------------
create table if not exists public.le_subscribers (
  id text primary key,
  name text not null,
  email text not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'declined')),
  approved_at timestamptz not null default now(),
  mentor_id text references public.le_mentors (id) on delete set null,
  -- Origin of approval: paid_csv (prepaid import), subscription (admin panel), or null (cover/mentor link).
  -- Never use id prefix alone to classify paid clients — CSV updates keep pre-existing sub_* ids.
  source text
);

alter table public.le_subscribers
  add column if not exists source text;

create unique index if not exists le_subscribers_email_unique
  on public.le_subscribers (lower(email));
create index if not exists le_subscribers_status_idx on public.le_subscribers (status);

-- ---------------------------------------------------------------------------
-- Expert advisors (Manage EAs)
-- ---------------------------------------------------------------------------
create table if not exists public.le_eas (
  id text primary key,
  name text not null,
  image_data_url text, -- unused; EA pictures live in /public/ea-images
  symbols text[] not null default '{}',
  updated_at timestamptz not null default now(),
  mentor_id text references public.le_mentors (id) on delete set null
);

alter table public.le_eas
  add column if not exists mentor_id text references public.le_mentors (id)
    on delete set null;

create index if not exists le_eas_mentor_idx on public.le_eas (mentor_id);

-- ---------------------------------------------------------------------------
-- License keys (email + name + EA)
-- ---------------------------------------------------------------------------
create table if not exists public.le_license_keys (
  id text primary key,
  code text not null,
  ea_id text not null references public.le_eas (id) on delete cascade,
  mentor_id text references public.le_mentors (id) on delete set null,
  holder_name text not null default '',
  holder_email text not null default '',
  created_at timestamptz not null default now(),
  status text not null default 'active'
    check (status in ('active', 'revoked'))
);

create unique index if not exists le_license_keys_code_unique
  on public.le_license_keys (upper(code));
create index if not exists le_license_keys_holder_email_idx
  on public.le_license_keys (lower(holder_email));
create index if not exists le_license_keys_ea_idx on public.le_license_keys (ea_id);

-- ---------------------------------------------------------------------------
-- Broker connection counts (admin Settings)
-- ---------------------------------------------------------------------------
create table if not exists public.le_broker_connections (
  id text primary key,
  login text not null,
  company_name text not null,
  server text not null,
  connected_at timestamptz not null default now(),
  logo_url text,
  domain text
);

create index if not exists le_broker_connections_login_server_idx
  on public.le_broker_connections (login, server);

-- ---------------------------------------------------------------------------
-- Self-host trade popups (admin → console clients)
-- ---------------------------------------------------------------------------
create table if not exists public.le_trade_pushes (
  id text primary key,
  ea_id text not null references public.le_eas (id) on delete cascade,
  symbol text not null,
  lot_size text not null,
  created_at timestamptz not null default now(),
  dismissed boolean not null default false
);

create index if not exists le_trade_pushes_pending_idx
  on public.le_trade_pushes (dismissed, created_at desc);

-- ---------------------------------------------------------------------------
-- Signal / calendar events
-- ---------------------------------------------------------------------------
create table if not exists public.le_calendar_events (
  id text primary key,
  title text not null,
  message text not null default '',
  event_at timestamptz not null,
  flashed boolean not null default false
);

create index if not exists le_calendar_events_event_at_idx
  on public.le_calendar_events (event_at);

-- ---------------------------------------------------------------------------
-- One email → one device
-- ---------------------------------------------------------------------------
create table if not exists public.le_device_bindings (
  email text primary key,
  device_id text not null,
  bound_at timestamptz not null default now(),
  license_key_id text
);

create index if not exists le_device_bindings_device_idx
  on public.le_device_bindings (device_id);

-- ---------------------------------------------------------------------------
-- Daily Chart Scanner / Auto Trade scan quota (Africa/Johannesburg day)
-- Full RPC + RLS also in supabase/daily-scan-quota.sql
-- ---------------------------------------------------------------------------
create table if not exists public.le_daily_scan_usage (
  email text not null,
  day_key text not null,
  device_id text not null default '',
  used_count integer not null default 0
    check (used_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (email, day_key)
);

create index if not exists le_daily_scan_usage_day_idx
  on public.le_daily_scan_usage (day_key);

-- ---------------------------------------------------------------------------
-- Admin settings (singleton)
-- ---------------------------------------------------------------------------
create table if not exists public.le_admin_settings (
  id text primary key default 'default',
  self_host_url text not null default '',
  self_host_notes text not null default '',
  console_notice text not null default 'Preview admin · Supabase'
);

insert into public.le_admin_settings (id)
values ('default')
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Waitlist (MVP) — keep if already present
-- ---------------------------------------------------------------------------
create table if not exists public.waitlist (
  id bigint generated always as identity primary key,
  email text not null unique,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- RLS
-- Anon: waitlist insert + access-request insert only.
-- Admin + status/license/trade/calendar reads go through Next.js service-role
-- API routes (bypasses RLS). Service role is never exposed to the browser.
-- ---------------------------------------------------------------------------
alter table public.le_mentors enable row level security;
alter table public.le_subscribers enable row level security;
alter table public.le_eas enable row level security;
alter table public.le_license_keys enable row level security;
alter table public.le_broker_connections enable row level security;
alter table public.le_trade_pushes enable row level security;
alter table public.le_calendar_events enable row level security;
alter table public.le_device_bindings enable row level security;
alter table public.le_daily_scan_usage enable row level security;
alter table public.le_admin_settings enable row level security;
alter table public.waitlist enable row level security;

do $$
declare
  pol record;
begin
  for pol in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in (
        'le_mentors', 'le_subscribers', 'le_eas', 'le_license_keys',
        'le_broker_connections', 'le_trade_pushes', 'le_calendar_events',
        'le_device_bindings', 'le_daily_scan_usage', 'le_admin_settings',
        'waitlist'
      )
  loop
    execute format(
      'drop policy if exists %I on %I.%I',
      pol.policyname, pol.schemaname, pol.tablename
    );
  end loop;
end $$;

create policy "waitlist_anon_insert"
  on public.waitlist for insert to anon, authenticated
  with check (true);

create policy "waitlist_no_public_select"
  on public.waitlist for select to anon, authenticated
  using (false);

-- Cover flow may insert an access request with the anon key (optional path).
-- Status polling and admin writes use the service-role API.
create policy "le_subscribers_anon_insert"
  on public.le_subscribers for insert to anon, authenticated
  with check (
    status = 'pending'
    and length(trim(email)) > 3
    and length(trim(name)) > 0
  );

-- Seed EAs / mentors once when empty (preview demo)
insert into public.le_eas (id, name, image_data_url, symbols, updated_at)
select *
from (
  values
    (
      'ea_pulse',
      'Pulse Edge',
      null::text,
      array['XAUUSD', 'NAS100']::text[],
      '2026-12-01T10:00:00.000Z'::timestamptz
    ),
    (
      'ea_volt',
      'Volt Scalper',
      null::text,
      array['EURUSD', 'GBPUSD']::text[],
      '2026-12-02T16:30:00.000Z'::timestamptz
    )
) as seed(id, name, image_data_url, symbols, updated_at)
where not exists (select 1 from public.le_eas limit 1);

insert into public.le_mentors (id, name, email, status, registered_at)
select *
from (
  values
    (
      'mentor_nova',
      'Nova Mokoena',
      'nova@example.com',
      'approved',
      '2026-11-12T09:00:00.000Z'::timestamptz
    ),
    (
      'mentor_kai',
      'Kai Dlamini',
      'kai@example.com',
      'pending',
      '2026-12-01T14:20:00.000Z'::timestamptz
    ),
    (
      'mentor_ria',
      'Ria Naidoo',
      'ria@example.com',
      'declined',
      '2026-11-28T11:05:00.000Z'::timestamptz
    ),
    (
      'mentor_leo',
      'Leo Botha',
      'leo@example.com',
      'approved',
      '2026-10-03T08:40:00.000Z'::timestamptz
    )
) as seed(id, name, email, status, registered_at)
where not exists (select 1 from public.le_mentors limit 1);
