-- Daily Chart Scanner / Auto Trade scan quota (Africa/Johannesburg calendar day).
-- Safe to re-run. Service-role API routes only (RLS on, no anon policies).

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

alter table public.le_daily_scan_usage enable row level security;

do $$
declare
  pol record;
begin
  for pol in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'le_daily_scan_usage'
  loop
    execute format(
      'drop policy if exists %I on public.le_daily_scan_usage',
      pol.policyname
    );
  end loop;
end $$;

-- Atomic consume: returns jsonb { ok, used, remaining, limit }.
create or replace function public.le_consume_daily_scan(
  p_email text,
  p_device_id text,
  p_day_key text,
  p_limit integer default 5
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(trim(p_email));
  v_device text := trim(p_device_id);
  v_day text := trim(p_day_key);
  v_limit integer := greatest(1, coalesce(p_limit, 5));
  v_used integer;
begin
  if v_email is null or position('@' in v_email) = 0 or length(v_device) < 8 or v_day is null or v_day = '' then
    return jsonb_build_object(
      'ok', false,
      'used', 0,
      'remaining', 0,
      'limit', v_limit,
      'error', 'INVALID'
    );
  end if;

  insert into public.le_daily_scan_usage as u (email, day_key, device_id, used_count, updated_at)
  values (v_email, v_day, v_device, 1, now())
  on conflict (email, day_key) do update
    set used_count = case
          when u.used_count >= v_limit then u.used_count
          else u.used_count + 1
        end,
        device_id = excluded.device_id,
        updated_at = now()
    where u.used_count < v_limit
  returning u.used_count into v_used;

  if v_used is null then
    select used_count into v_used
    from public.le_daily_scan_usage
    where email = v_email and day_key = v_day;
    v_used := coalesce(v_used, v_limit);
    return jsonb_build_object(
      'ok', false,
      'used', v_used,
      'remaining', greatest(0, v_limit - v_used),
      'limit', v_limit,
      'error', 'SCAN_LIMIT'
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'used', v_used,
    'remaining', greatest(0, v_limit - v_used),
    'limit', v_limit
  );
end;
$$;

revoke all on function public.le_consume_daily_scan(text, text, text, integer) from public;
grant execute on function public.le_consume_daily_scan(text, text, text, integer) to service_role;
