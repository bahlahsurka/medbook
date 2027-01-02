-- Recall quiz. Run once in Supabase > SQL Editor, BEFORE the new app version
-- goes live. Safe to run twice. It only adds things: no existing row, rating
-- or image is changed or deleted, and the current app keeps working.
begin;

-- 1. Saved questions, about four per note. source_line is copied word for word
--    from the note. slot stops two devices saving two sets for the same text.
create table if not exists public.recall_questions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  entry_id    uuid not null references public.entries(id) on delete cascade,
  note_hash   text not null,
  slot        smallint,
  kind        text not null check (kind in ('facts', 'mcq', 'gap')),
  prompt      text not null check (length(prompt) between 1 and 2000),
  options     jsonb not null default '[]',
  answer      jsonb not null,
  source_line text not null check (length(source_line) between 1 and 4000),
  bad_at      timestamptz,
  created_at  timestamptz not null default now(),
  unique (entry_id, note_hash, slot)
);
create index if not exists recall_questions_user_idx on public.recall_questions (user_id, entry_id);

-- 2. One row per question asked (first try only decides; the second try is kept
--    as retry_result). A cold answer also stores the days since the last review.
--    changed_at is when the phone last changed the row: older news never wins.
create table if not exists public.recall_attempts (
  id           uuid primary key,
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  entry_id     uuid not null references public.entries(id) on delete cascade,
  question_id  uuid,
  session_id   uuid,
  system       text,
  round        text not null check (round in ('checkpoint', 'final', 'cold')),
  result       text not null check (result in ('got', 'partly', 'missed')),
  retry_result text check (retry_result in ('got', 'partly', 'missed')),
  voided       boolean not null default false,
  gap_days     int check (gap_days >= 1),
  rating_id    uuid,
  rating_state text check (rating_state in ('undone', 'kept')),
  asked_at     timestamptz not null,
  changed_at   timestamptz not null
);
create index if not exists recall_attempts_user_idx on public.recall_attempts (user_id, round, asked_at);
create index if not exists recall_attempts_entry_idx on public.recall_attempts (entry_id);

-- 3. Marks a note that must come first. It counts only until the note is rated
--    again, because a new rating makes last_reviewed later than this.
alter table public.entries add column if not exists recall_missed_at timestamptz;

-- 4. Private: you can only ever see and change your own rows.
alter table public.recall_questions enable row level security;
alter table public.recall_attempts enable row level security;
revoke all on public.recall_questions, public.recall_attempts from anon, authenticated;
grant select, insert, update, delete on public.recall_questions to authenticated;
grant select, insert, update on public.recall_attempts to authenticated;

drop policy if exists "Own recall questions" on public.recall_questions;
create policy "Own recall questions" on public.recall_questions for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid())
    and exists (select 1 from public.entries e where e.id = entry_id and e.user_id = (select auth.uid())));
drop policy if exists "Own recall attempts" on public.recall_attempts;
create policy "Own recall attempts" on public.recall_attempts for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid())
    and exists (select 1 from public.entries e where e.id = entry_id and e.user_id = (select auth.uid())));

-- 5. Saves answers sent by the offline queue. Each item is the whole latest
--    state of one answer, so the same item sent twice does nothing.
--    item.undo (only after a miss, or a miss that was taken back) holds the
--    rating and the note's values before and after it.
create or replace function public.save_recall(p_items jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare
  item jsonb; q jsonb; u jsonb; v jsonb;
  v_entry uuid; v_changed timestamptz; v_rated timestamptz; v_state text; v_saved uuid;
begin
  for item in select * from jsonb_array_elements(p_items)
  loop
    v_entry := (item->>'entry_id')::uuid;
    v_changed := (item->>'changed_at')::timestamptz;
    u := nullif(item->'undo', 'null'::jsonb);
    q := nullif(item->'question', 'null'::jsonb);
    v_state := u->>'state';

    -- Locks the note, so two devices take turns. A deleted note has nothing to save.
    perform 1 from entries where id = v_entry and user_id = auth.uid() for update;
    continue when not found;

    -- A fill-the-gap question made on the phone is saved with its first answer.
    if q is not null then
      insert into recall_questions (id, entry_id, note_hash, kind, prompt, options, answer, source_line)
      values ((item->>'question_id')::uuid, v_entry, q->>'note_hash', q->>'kind', q->>'prompt',
        coalesce(q->'options', '[]'), q->'answer', q->>'source_line')
      on conflict do nothing;
    end if;

    v_saved := null;
    insert into recall_attempts as a (id, entry_id, question_id, session_id, system, round, result, retry_result,
      voided, gap_days, rating_id, rating_state, asked_at, changed_at)
    values ((item->>'id')::uuid, v_entry, (item->>'question_id')::uuid, (item->>'session_id')::uuid, item->>'system',
      item->>'round', item->>'result', item->>'retry_result', coalesce((item->>'voided')::boolean, false),
      (item->>'gap_days')::int, (u->>'rating_id')::uuid, v_state, (item->>'asked_at')::timestamptz, v_changed)
    on conflict (id) do update set result = excluded.result, retry_result = excluded.retry_result, voided = excluded.voided,
      rating_state = excluded.rating_state, rating_id = coalesce(excluded.rating_id, a.rating_id), changed_at = excluded.changed_at
      where a.changed_at < excluded.changed_at
    returning a.id into v_saved;
    continue when v_saved is null;   -- already have this, or something newer

    if coalesce((item->>'voided')::boolean, false) then
      update recall_questions set bad_at = coalesce(bad_at, now())
        where id = (item->>'question_id')::uuid and user_id = auth.uid();
    end if;
    continue when v_state is null;

    -- The rating stays in the history, marked undone (or unmarked again). If it
    -- has not arrived yet it is written here, and its later arrival is ignored.
    v_rated := (u->>'reviewed_at')::timestamptz;
    insert into review_log (id, user_id, entry_id, system, rating, reviewed_at)
      values ((u->>'rating_id')::uuid, auth.uid(), v_entry, item->>'system', u->>'rating', v_rated)
      on conflict (id) do nothing;
    update review_log set undone_at = case when v_state = 'undone' then coalesce(undone_at, now()) end
      where id = (u->>'rating_id')::uuid and user_id = auth.uid();

    -- Rated again since (here or on another device)? Then that rating stands.
    continue when exists (select 1 from review_log where entry_id = v_entry and user_id = auth.uid()
      and undone_at is null and id <> (u->>'rating_id')::uuid and reviewed_at > v_rated);

    v := case when v_state = 'undone' then u->'before' else u->'after' end;
    update entries set
      review_interval  = (v->>'review_interval')::int,
      ease_factor      = (v->>'ease_factor')::float8,
      review_count     = (v->>'review_count')::int,
      next_review      = case when v_state = 'undone' then (u->>'due_tomorrow')::timestamptz else (v->>'next_review')::timestamptz end,
      last_reviewed    = v_changed,
      recall_missed_at = case when v_state = 'undone' then v_changed end
      where id = v_entry and user_id = auth.uid()
        and (last_reviewed is null or last_reviewed < v_changed);
  end loop;
end $$;
revoke all on function public.save_recall(jsonb) from public, anon;
grant execute on function public.save_recall(jsonb) to authenticated;

-- 6. Where you are in a paused review, so another device can carry on. One row
--    per review screen; the newest place wins. Notes still to be quizzed from a
--    review you never went back to are kept in the row named 'owed'.
create table if not exists public.review_places (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  scope      text not null check (length(scope) between 1 and 200),
  session_id text not null default '',
  entry_ids  jsonb not null default '[]',
  state      jsonb not null default '{}',
  device     text,
  changed_at timestamptz not null,
  primary key (user_id, scope)
);
alter table public.review_places enable row level security;
revoke all on public.review_places from anon, authenticated;
grant select, insert, update, delete on public.review_places to authenticated;
drop policy if exists "Own review places" on public.review_places;
create policy "Own review places" on public.review_places for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- p_entry_ids (the long list) is only sent when a session starts. false means
-- "I don't have that list, send it too".
create or replace function public.save_review_place(p_scope text, p_session text, p_entry_ids jsonb, p_state jsonb, p_device text, p_changed_at timestamptz)
returns boolean language plpgsql security invoker set search_path = public as $$
begin
  if p_entry_ids is null and not exists (select 1 from review_places
      where user_id = auth.uid() and scope = p_scope and session_id = p_session) then
    return false;
  end if;
  insert into review_places as r (scope, session_id, entry_ids, state, device, changed_at)
    values (p_scope, p_session, coalesce(p_entry_ids, '[]'), p_state, p_device, p_changed_at)
  on conflict (user_id, scope) do update set session_id = excluded.session_id,
      entry_ids = coalesce(p_entry_ids, r.entry_ids), state = excluded.state, device = excluded.device, changed_at = excluded.changed_at
    where r.changed_at < excluded.changed_at;
  return true;
end $$;
revoke all on function public.save_review_place(text, text, jsonb, jsonb, text, timestamptz) from public, anon;
grant execute on function public.save_review_place(text, text, jsonb, jsonb, text, timestamptz) to authenticated;

commit;
notify pgrst, 'reload schema';
