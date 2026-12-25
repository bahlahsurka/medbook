-- ============================================================
-- My Profile: exam road, study calendar and mock tests.
-- Run this whole script in Supabase → SQL Editor → New query.
-- It only ADDS four new tables and one read-only function. It changes and
-- deletes no existing rows, and is safe to run more than once.
-- ============================================================

begin;

-- 1. PRACTICE TESTS. A score is the number of questions right, out of what
--    that test has. It is stored as typed: never converted, never predicted.
create table if not exists public.practice_tests (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  exam       text not null check (char_length(exam) between 1 and 20),
  name       text not null check (char_length(btrim(name)) between 1 and 40),
  kind       text not null check (kind in ('NBME','UWSA','Free 120','CMS','Own')),
  subject    text check (char_length(subject) <= 40),
  test_date  date not null,
  out_of     integer not null check (out_of between 1 and 999),
  score      integer,
  created_at timestamptz not null default now(),
  check (score is null or score between 0 and out_of)
);
create index if not exists practice_tests_user_idx on public.practice_tests (user_id, test_date);

-- 2. PLANS the user writes on a day ("Renal, 2 hours").
create table if not exists public.study_plans (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  plan_date  date not null,
  body       text not null check (char_length(btrim(body)) between 1 and 80),
  created_at timestamptz not null default now()
);
create index if not exists study_plans_user_idx on public.study_plans (user_id, plan_date);

-- 3. DAYS OFF. is_off = false means "study this day" on a weekday that is
--    normally off.
create table if not exists public.study_days_off (
  user_id uuid not null references auth.users(id) on delete cascade,
  day     date not null,
  is_off  boolean not null default true,
  primary key (user_id, day)
);

-- 4. PLAN SETTINGS, one row per user.
create table if not exists public.study_settings (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  started_on   date,                                -- first day of this plan
  weekdays_off smallint[] not null default '{}',    -- 0 = Monday … 6 = Sunday
  skipped      text[] not null default '{}',        -- systems left out of the plan
  target       real not null default 0.75 check (target between 0.3 and 1),
  rule_on      boolean not null default true,
  rule_days    smallint not null default 7 check (rule_days in (3, 7, 14)),
  boost_until  date,                                -- weakest systems first before this day
  cap_day      date,                                -- "Short on time": this day only…
  cap_notes    integer check (cap_notes >= 0),      -- …no more than this many notes
  updated_at   timestamptz not null default now()
);

-- Private: each user reaches only their own rows, and signed-out visitors none.
do $$
declare tb text;
begin
  foreach tb in array array['practice_tests','study_plans','study_days_off','study_settings'] loop
    execute format('alter table public.%I enable row level security', tb);
    execute format('revoke all on public.%I from public, anon, authenticated', tb);
    execute format('grant select, insert, update, delete on public.%I to authenticated', tb);
    execute format('grant all on public.%I to service_role', tb);
    execute format('drop policy if exists "Users manage own rows" on public.%I', tb);
    execute format('create policy "Users manage own rows" on public.%I for all to authenticated
      using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', tb);
  end loop;
end $$;

-- 5. THE SUMMARY the page opens with, in one call instead of downloading notes.
--    It only reads. Security invoker: it can only ever see the caller's own rows.
--    A note is "done" once reviewed since the plan started, and "slipping" when
--    it has been opened but is overdue or was last rated Again or Hard.
create or replace function public.exam_road(p_tz text default 'UTC')
returns jsonb
language sql stable security invoker set search_path = public
as $$
with me as (select (select auth.uid()) as uid, (now() at time zone p_tz)::date as today),
cfg as (
  select me.uid, me.today, least(coalesce(s.started_on, me.today - 30), me.today) as start_day, to_jsonb(s) - 'user_id' as settings
  from me left join study_settings s on s.user_id = me.uid
),
log as materialized (
  select l.entry_id, lower(l.rating) as rating, l.reviewed_at, (l.reviewed_at at time zone p_tz)::date as day
  from review_log l where l.user_id = (select uid from me) and l.undone_at is null
),
latest as (select distinct on (entry_id) entry_id, rating from log order by entry_id, reviewed_at desc),
first_day as (select entry_id, min(day) as day from log where day >= (select start_day from cfg) group by entry_id),
note as materialized (
  select e.id, e.system, e.title, coalesce(e.pinned, false) as pinned, e.next_review, e.created_at,
    coalesce(f.day, case when (e.last_reviewed at time zone p_tz)::date >= c.start_day then (e.last_reviewed at time zone p_tz)::date end) as done_day,
    coalesce(l.rating in ('again','hard'), false) as hard, l.rating,
    (l.entry_id is null and coalesce(e.review_count, 0) = 0 and e.last_reviewed is null) as unseen,
    coalesce(e.next_review <= now(), false) as due
  from entries e cross join cfg c
  left join latest l on l.entry_id = e.id
  left join first_day f on f.entry_id = e.id
  where e.user_id = c.uid
),
sys as (
  select system, (row_number() over (order by system) - 1)::int as i, count(*) as n,
    count(*) filter (where unseen) as unseen,
    count(*) filter (where not unseen and (hard or due)) as slip
  from note group by system
),
slipping as (
  select system, jsonb_agg(jsonb_build_array(id, title, case when hard then rating end, late) order by k) as top from (
    select system, id, title, hard, rating, case when due then current_date - next_review::date end as late, row_number() over (partition by system order by hard desc, next_review nulls last, id) as k
    from note where not unseen and (hard or due)) x
  where k <= 5 group by system
),
recent as (
  select count(distinct entry_id) as notes, count(distinct day) as days
  from log, me where day between me.today - 14 and me.today - 1
)
select jsonb_build_object(
  'today', c.today, 'start', c.start_day, 'settings', c.settings,
  'since', (select min((created_at at time zone p_tz)::date) from note),
  'systems', coalesce((select jsonb_agg(jsonb_build_object('name', s.system, 'n', s.n, 'unseen', s.unseen, 'slip', s.slip,
      'top', coalesce(p.top, '[]'::jsonb)) order by s.i) from sys s left join slipping p using (system)), '[]'::jsonb),
  -- What is left, in study order: Again or Hard, pinned, longest overdue, never opened, then the rest.
  'queue', coalesce((select jsonb_agg(jsonb_build_array(n.id, s.i)
      order by case when n.hard then 0 when n.pinned then 1 when n.due then 2 when n.unseen then 3 else 4 end,
        n.next_review nulls last, n.created_at, n.id)
      from note n join sys s using (system) where n.done_day is null), '[]'::jsonb),
  -- Done notes by the day each was first reviewed in this plan, and by system.
  'done', coalesce((select jsonb_agg(jsonb_build_array(x.day, x.i, x.k) order by x.day, x.i) from (
      select n.done_day as day, s.i, count(*) as k from note n join sys s using (system) where n.done_day is not null group by 1, 2) x), '[]'::jsonb),
  -- Different notes reviewed on each day, repeats included.
  'days', coalesce((select jsonb_object_agg(day, k) from (select day, count(distinct entry_id) as k from log
      where day >= c.start_day group by day) d), '{}'::jsonb),
  'pace', (select jsonb_build_object('notes', notes, 'days', days) from recent),
  'tests', coalesce((select jsonb_agg(to_jsonb(t) - 'user_id' - 'created_at' order by t.test_date, t.created_at)
      from practice_tests t where t.user_id = c.uid), '[]'::jsonb),
  'plans', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'day', p.plan_date, 'body', p.body) order by p.created_at)
      from study_plans p where p.user_id = c.uid), '[]'::jsonb),
  'off', coalesce((select jsonb_object_agg(o.day, o.is_off) from study_days_off o where o.user_id = c.uid), '{}'::jsonb)
) from cfg c
$$;
revoke all on function public.exam_road(text) from public, anon;
grant execute on function public.exam_road(text) to authenticated;

commit;

-- Make the new tables and function visible to the app straight away.
notify pgrst, 'reload schema';

-- CHECK: this should show 4 tables, all with rls = true, and 1 function.
select 'table' as kind, relname as name, relrowsecurity as rls from pg_class
  where relnamespace = 'public'::regnamespace and relname in ('practice_tests','study_plans','study_days_off','study_settings')
union all
select 'function', proname, null from pg_proc where pronamespace = 'public'::regnamespace and proname = 'exam_road'
order by 1, 2;
