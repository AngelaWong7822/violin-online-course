-- 0010_admin_students.sql
-- Admin tools in admin.html:
--   · 學生: enrolled students with progress, registered members (trial),
--     launch waiting list
--   · manual course access (complimentary / F2F students), change expiry
--   · lesson videos (Bunny IDs) without opening the Table Editor
-- Plus the waiting list behind "推出時通知我".
--
-- Admin reads/writes go through the functions below. Each one checks
-- public.is_admin() first, so other accounts get "forbidden".
-- Run once in the Supabase SQL Editor. Safe to re-run.

-- ------------------------------------------------------------------
-- Waiting list for courses that are "coming soon"
-- ------------------------------------------------------------------
create table if not exists public.course_waitlist (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  course_id  uuid not null references public.courses(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, course_id)
);

alter table public.course_waitlist enable row level security;
grant usage on schema public to authenticated, service_role;
grant select, insert, delete on public.course_waitlist to authenticated;
grant select on public.course_waitlist to service_role;

drop policy if exists "waitlist: own rows read" on public.course_waitlist;
create policy "waitlist: own rows read" on public.course_waitlist
  for select to authenticated using (user_id = auth.uid());
drop policy if exists "waitlist: join" on public.course_waitlist;
create policy "waitlist: join" on public.course_waitlist
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "waitlist: leave" on public.course_waitlist;
create policy "waitlist: leave" on public.course_waitlist
  for delete to authenticated using (user_id = auth.uid());

-- ------------------------------------------------------------------
-- Helper: stop unless the caller is an admin
-- ------------------------------------------------------------------
create or replace function public.assert_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end $$;

-- ------------------------------------------------------------------
-- 學生: enrolled students (one row per enrollment)
-- ------------------------------------------------------------------
create or replace function public.admin_students()
returns table (
  enrollment_id uuid, user_id uuid, email text, name text, whatsapp text,
  course_id uuid, course_title text, status text, source text, amount_hkd integer,
  starts_at timestamptz, expires_at timestamptz, note text,
  lessons_done integer, lessons_total integer, last_viewed_at timestamptz
)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_admin();
  return query
  select e.id, e.user_id, u.email::text, p.name, p.whatsapp,
         e.course_id, c.title, e.status, e.source, e.amount_hkd,
         e.starts_at, e.expires_at, e.note,
         (select count(*)::integer from public.lesson_progress lp
           where lp.user_id = e.user_id and lp.course_id = e.course_id and lp.completed_at is not null),
         (select count(*)::integer from public.lessons l where l.course_id = e.course_id),
         (select max(lp.last_viewed_at) from public.lesson_progress lp
           where lp.user_id = e.user_id and lp.course_id = e.course_id)
  from public.enrollments e
  join auth.users u on u.id = e.user_id
  join public.courses c on c.id = e.course_id
  left join public.profiles p on p.id = e.user_id
  order by e.starts_at desc;
end $$;

-- Registered members without any enrollment (free-trial leads)
create or replace function public.admin_members()
returns table (
  user_id uuid, email text, name text, whatsapp text, marketing_consent boolean,
  joined_at timestamptz, lessons_viewed integer, last_viewed_at timestamptz
)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_admin();
  return query
  select p.id, u.email::text, p.name, p.whatsapp, p.marketing_consent, p.created_at,
         (select count(*)::integer from public.lesson_progress lp where lp.user_id = p.id),
         (select max(lp.last_viewed_at) from public.lesson_progress lp where lp.user_id = p.id)
  from public.profiles p
  join auth.users u on u.id = p.id
  where not exists (select 1 from public.enrollments e where e.user_id = p.id)
    and not exists (select 1 from public.admins a where a.user_id = p.id)
  order by p.created_at desc;
end $$;

-- Waiting list with contact details
create or replace function public.admin_waitlist()
returns table (
  user_id uuid, email text, name text, whatsapp text, marketing_consent boolean,
  course_title text, joined_at timestamptz
)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_admin();
  return query
  select w.user_id, u.email::text, p.name, p.whatsapp, p.marketing_consent, c.title, w.created_at
  from public.course_waitlist w
  join auth.users u on u.id = w.user_id
  join public.courses c on c.id = w.course_id
  left join public.profiles p on p.id = w.user_id
  order by c.title, w.created_at;
end $$;

-- ------------------------------------------------------------------
-- Manual course access
-- ------------------------------------------------------------------
-- The member must have registered on the site first (by e-mail).
create or replace function public.admin_grant_course(
  p_email text, p_course uuid, p_months integer, p_note text default ''
) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  v_user uuid;
  v_id uuid;
begin
  perform public.assert_admin();
  if p_months is null or p_months < 1 or p_months > 60 then
    raise exception 'bad_months';
  end if;
  select id into v_user from auth.users where lower(email) = lower(btrim(p_email)) limit 1;
  if v_user is null then
    raise exception 'user_not_found';
  end if;
  if not exists (select 1 from public.courses where id = p_course) then
    raise exception 'course_not_found';
  end if;
  if exists (select 1 from public.enrollments
             where user_id = v_user and course_id = p_course
               and status = 'active' and expires_at > now()) then
    raise exception 'already_enrolled';
  end if;
  insert into public.enrollments (user_id, course_id, status, source, amount_hkd, starts_at, expires_at, note)
  values (v_user, p_course, 'active', 'manual', 0, now(),
          now() + make_interval(months => p_months), nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;
  return v_id;
end $$;

-- Change status / expiry / note of one enrollment
create or replace function public.admin_update_enrollment(
  p_id uuid, p_status text, p_expires timestamptz, p_note text
) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  perform public.assert_admin();
  if p_status not in ('active', 'refunded', 'cancelled') then
    raise exception 'bad_status';
  end if;
  update public.enrollments
     set status = p_status,
         expires_at = coalesce(p_expires, expires_at),
         note = nullif(btrim(coalesce(p_note, '')), '')
   where id = p_id;
  if not found then
    raise exception 'not_found';
  end if;
end $$;

-- ------------------------------------------------------------------
-- Lesson videos (public.lesson_media stays closed to the website)
-- ------------------------------------------------------------------
create or replace function public.admin_lesson_videos()
returns table (
  lesson_id uuid, course_title text, course_slug text, number integer, title text,
  bunny_library_id text, bunny_video_id text, updated_at timestamptz
)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_admin();
  return query
  select l.id, c.title, c.slug, l.number, l.title, m.bunny_library_id, m.bunny_video_id, m.updated_at
  from public.lessons l
  join public.courses c on c.id = l.course_id
  left join public.lesson_media m on m.lesson_id = l.id
  order by c.sort_order, l.number;
end $$;

-- Set a lesson's video; an empty video id removes it ("影片即將上載").
create or replace function public.admin_set_lesson_video(
  p_lesson uuid, p_library text, p_video text
) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  perform public.assert_admin();
  if coalesce(btrim(p_video), '') = '' then
    delete from public.lesson_media where lesson_id = p_lesson;
    return;
  end if;
  if btrim(p_library) !~ '^[0-9]+$' then
    raise exception 'bad_library';
  end if;
  if lower(btrim(p_video)) !~ '^[0-9a-f-]{36}$' then
    raise exception 'bad_video';
  end if;
  insert into public.lesson_media (lesson_id, bunny_library_id, bunny_video_id)
  values (p_lesson, btrim(p_library), lower(btrim(p_video)))
  on conflict (lesson_id) do update
    set bunny_library_id = excluded.bunny_library_id,
        bunny_video_id   = excluded.bunny_video_id,
        updated_at       = now();
end $$;

-- ------------------------------------------------------------------
-- Who may call what: logged-in users may call them, the admin check
-- inside each function decides. Nobody else.
-- ------------------------------------------------------------------
revoke all on function public.assert_admin() from public, anon;
revoke all on function public.admin_students() from public, anon;
revoke all on function public.admin_members() from public, anon;
revoke all on function public.admin_waitlist() from public, anon;
revoke all on function public.admin_grant_course(text, uuid, integer, text) from public, anon;
revoke all on function public.admin_update_enrollment(uuid, text, timestamptz, text) from public, anon;
revoke all on function public.admin_lesson_videos() from public, anon;
revoke all on function public.admin_set_lesson_video(uuid, text, text) from public, anon;

grant execute on function public.assert_admin() to authenticated, service_role;
grant execute on function public.admin_students() to authenticated, service_role;
grant execute on function public.admin_members() to authenticated, service_role;
grant execute on function public.admin_waitlist() to authenticated, service_role;
grant execute on function public.admin_grant_course(text, uuid, integer, text) to authenticated, service_role;
grant execute on function public.admin_update_enrollment(uuid, text, timestamptz, text) to authenticated, service_role;
grant execute on function public.admin_lesson_videos() to authenticated, service_role;
grant execute on function public.admin_set_lesson_video(uuid, text, text) to authenticated, service_role;
