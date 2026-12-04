-- One email → one device. First binder wins; other devices are denied.
-- Safe to re-run.

create table if not exists public.le_device_bindings (
  email text primary key,
  device_id text not null,
  bound_at timestamptz not null default now(),
  license_key_id text
);

create index if not exists le_device_bindings_device_idx
  on public.le_device_bindings (device_id);

alter table public.le_device_bindings enable row level security;

do $$
begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'le_device_bindings'
      and policyname = 'le_device_bindings_no_public'
  ) then
    drop policy le_device_bindings_no_public on public.le_device_bindings;
  end if;
end $$;

-- No direct anon/authenticated access — Next.js service-role API only.
create policy "le_device_bindings_no_public"
  on public.le_device_bindings for all to anon, authenticated
  using (false)
  with check (false);
