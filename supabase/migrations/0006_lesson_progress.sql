-- 0006_lesson_progress.sql
-- Phase 4: learning progress — which lessons a member has opened / finished.
-- One row per (user, lesson). Members read and write only their own rows.
-- Run once in the Supabase SQL Editor. Safe to re-run.

create table if not exists public.lesson_progress (
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  lesson_id      uuid not null references public.lessons(id) on delete cascade,
  course_id      uuid not null references public.courses(id) on delete cascade, -- filled from the lesson
  completed_at   timestamptz,                         -- null = not finished
  last_viewed_at timestamptz not null default now(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  primary key (user_id, lesson_id)
);

create index if not exists lesson_progress_course_idx
  on public.lesson_progress(user_id, course_id, last_viewed_at desc);

-- course_id always comes from the lesson (the browser cannot set it wrongly)
create or replace function public.lesson_progress_fill_course() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select l.course_id into new.course_id from public.lessons l where l.id = new.lesson_id;
  if new.course_id is null then
    raise exception 'unknown lesson';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists lesson_progress_fill on public.lesson_progress;
create trigger lesson_progress_fill before insert or update on public.lesson_progress
  for each row execute function public.lesson_progress_fill_course();

-- API access (this project does not auto-grant tables)
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on public.lesson_progress to authenticated;
grant select on public.lesson_progress to service_role;

alter table public.lesson_progress enable row level security;

drop policy if exists "own progress: read" on public.lesson_progress;
create policy "own progress: read" on public.lesson_progress
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "own progress: add" on public.lesson_progress;
create policy "own progress: add" on public.lesson_progress
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "own progress: change" on public.lesson_progress;
create policy "own progress: change" on public.lesson_progress
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own progress: remove" on public.lesson_progress;
create policy "own progress: remove" on public.lesson_progress
  for delete to authenticated using (user_id = auth.uid());
