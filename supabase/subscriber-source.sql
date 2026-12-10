-- Durable subscriber origin tag (paid CSV vs subscription vs cover/mentor).
-- Paid CSV imports must set source = 'paid_csv' so ops never rely on sub_imp_* id prefixes
-- (CSV updates keep existing ids and were mis-revoked by that heuristic).

alter table public.le_subscribers
  add column if not exists source text;

comment on column public.le_subscribers.source is
  'paid_csv (CSV audit only) | subscription (Capepulse grant via Subscription panel) | null (cover/mentor link). Capepulse access requires status=approved AND source=subscription.';
