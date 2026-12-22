-- ============================================================
-- Profiles, private profile photos, and the entry-image listing fix.
-- Run this whole script in Supabase → SQL Editor → New query.
-- Additive, and safe to run more than once. It changes no existing rows.
-- ============================================================

begin;

-- 1. PROFILES: one private row per user, removed with the account.
create table if not exists public.profiles (
  user_id            uuid primary key references auth.users(id) on delete cascade,
  display_name       text check (char_length(display_name) <= 80),
  avatar_path        text check (char_length(avatar_path) <= 200),
  exam               text check (exam in ('step1','step2ck','step3','neetpg','inicet','plab','dental','university','other')),
  exam_other         text check (char_length(exam_other) <= 60),
  exam_date          date,
  college            text check (char_length(college) <= 120),
  year_of_study      text check (char_length(year_of_study) <= 40),
  country            text check (char_length(country) <= 60),
  target_specialty   text check (char_length(target_specialty) <= 80),
  end_goal           text check (char_length(end_goal) <= 160),
  daily_goal_minutes integer check (daily_goal_minutes between 5 and 1440),
  onboarded_at       timestamptz,   -- finished, or chose not to answer: don't ask again
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

alter table public.profiles enable row level security;
revoke all on public.profiles from anon;
grant select, insert, update, delete on public.profiles to authenticated;

drop policy if exists "Users see own profile"    on public.profiles;
drop policy if exists "Users insert own profile" on public.profiles;
drop policy if exists "Users update own profile" on public.profiles;
drop policy if exists "Users delete own profile" on public.profiles;
create policy "Users see own profile"    on public.profiles for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users insert own profile" on public.profiles for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users update own profile" on public.profiles for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users delete own profile" on public.profiles for delete to authenticated using ((select auth.uid()) = user_id);

-- 2. ACTIVITY PER DAY, for the profile's weekly hours, streak and milestones.
--    Summed here because the raw rows are many (one per minute of study).
--    Security invoker: it can only ever see the caller's own rows.
create or replace function public.profile_activity(p_tz text default 'UTC')
returns table (day date, study_seconds bigint, ratings bigint, entry_ratings bigint)
language sql stable security invoker set search_path = public
as $$
  select d.day, sum(d.secs)::bigint, sum(d.n)::bigint, sum(d.e)::bigint
  from (
    select (started_at at time zone p_tz)::date as day, duration_seconds as secs, 0 as n, 0 as e
      from study_sessions where user_id = (select auth.uid())
    union all
    select (reviewed_at at time zone p_tz)::date, 0, 1, 1
      from review_log where user_id = (select auth.uid()) and undone_at is null
    union all
    select (reviewed_at at time zone p_tz)::date, 0, 1, 0
      from flashcard_review_log where user_id = (select auth.uid()) and undone_at is null
    union all
    select (reviewed_at at time zone p_tz)::date, 0, 1, 0
      from imported_review_log where user_id = (select auth.uid()) and undone_at is null
  ) d
  group by d.day order by d.day
$$;
revoke all on function public.profile_activity(text) from public, anon;
grant execute on function public.profile_activity(text) to authenticated;

-- 3. PROFILE PHOTOS: a private bucket; each user reaches only their own folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 1048576, array['image/jpeg'])
on conflict (id) do update set public = false,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users read own avatar"   on storage.objects;
drop policy if exists "Users upload own avatar" on storage.objects;
drop policy if exists "Users delete own avatar" on storage.objects;
create policy "Users read own avatar" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (select auth.uid())::text = (storage.foldername(name))[1]);
create policy "Users upload own avatar" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (select auth.uid())::text = (storage.foldername(name))[1]);
create policy "Users delete own avatar" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (select auth.uid())::text = (storage.foldername(name))[1]);

-- 4. PRIVACY FIX: entry images could be LISTED by anyone, signed in or not,
--    because the read policy never checked whose they were. Only the owner
--    can list them now. Images still open by their exact link (the bucket
--    stays public), which entries, offline use and shared entries rely on.
drop policy if exists "Public image read"     on storage.objects;
drop policy if exists "Users list own images" on storage.objects;
create policy "Users list own images" on storage.objects for select to authenticated
  using (bucket_id = 'entry-images' and (select auth.uid())::text = (storage.foldername(name))[1]);

commit;

-- Make the new table visible to the app straight away.
notify pgrst, 'reload schema';
