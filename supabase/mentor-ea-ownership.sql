-- Mentor-owned EAs (isolation for approved mentor admin portal).
-- Safe to re-run.

alter table public.le_eas
  add column if not exists mentor_id text references public.le_mentors (id)
    on delete set null;

create index if not exists le_eas_mentor_idx on public.le_eas (mentor_id);
