-- 0005_lesson_media.sql
-- Phase 3b: lesson videos (Bunny Stream).
-- Video IDs live in their own table that the website (anon / authenticated)
-- can NOT read. Only the lesson-video Edge Function (service_role) reads it,
-- after checking that the viewer may watch the lesson, and then hands out a
-- short-lived signed player link.
-- Run once in the Supabase SQL Editor. Safe to re-run.

create table if not exists public.lesson_media (
  lesson_id        uuid primary key references public.lessons(id) on delete cascade,
  bunny_library_id text not null check (bunny_library_id ~ '^[0-9]+$'),
  bunny_video_id   text not null check (bunny_video_id ~ '^[0-9a-f-]{36}$'),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

drop trigger if exists lesson_media_touch on public.lesson_media;
create trigger lesson_media_touch before update on public.lesson_media
  for each row execute function public.touch_updated_at();

-- Locked down: RLS on, no policies, no grants for the website roles.
alter table public.lesson_media enable row level security;
revoke all on public.lesson_media from anon, authenticated;

-- The Edge Function needs to read it.
grant usage on schema public to service_role;
grant select on public.lesson_media to service_role;

-- ------------------------------------------------------------------
-- Test video for every kids-8 lesson until the real videos are filmed.
-- Later: Table Editor → lesson_media → change bunny_video_id per lesson.
-- (Existing rows are kept, so re-running will not overwrite real videos.)
-- ------------------------------------------------------------------
insert into public.lesson_media (lesson_id, bunny_library_id, bunny_video_id)
select l.id, '836591', 'b2a50c8c-2f0e-405c-9563-42061d91afae'
from public.lessons l
join public.courses c on c.id = l.course_id
where c.slug = 'kids-8'
on conflict (lesson_id) do nothing;
