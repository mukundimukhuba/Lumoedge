-- Durable subscriber origin tag (paid CSV vs subscription vs cover/mentor).
-- Paid CSV imports must set source = 'paid_csv' so ops never rely on sub_imp_* id prefixes
-- (CSV updates keep existing ids and were mis-revoked by that heuristic).

alter table public.le_subscribers
  add column if not exists source text;

comment on column public.le_subscribers.source is
  'paid_csv | subscription | null (cover/mentor link only). Capepulse access follows status, not mentor approve.';
