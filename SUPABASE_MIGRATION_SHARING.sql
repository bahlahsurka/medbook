-- ============================================================
-- Sharing systems and My Cards decks between users.
-- Run this whole script in Supabase → SQL Editor → New query.
-- Extends the existing shared_entries table. Safe to run more than once.
-- It changes no entry, flashcard, system or image.
-- Run SUPABASE_MIGRATION_IMAGE_TRASH.sql first.
-- ============================================================

begin;

-- 1. THE LINK. One row per link, as today. A single entry's link keeps
--    working; systems and decks become new kinds of the same thing.
alter table public.shared_entries alter column entry_id drop not null;
alter table public.shared_entries
  add column if not exists kind          text not null default 'entry',
  add column if not exists title         text,
  add column if not exists sender_name   text,
  add column if not exists entry_count   integer not null default 0,
  add column if not exists card_count    integer not null default 0,
  add column if not exists image_count   integer not null default 0,
  -- Existing links also get 90 days, counted from the day this is run.
  add column if not exists expires_at    timestamptz not null default now() + interval '90 days',
  add column if not exists turned_off_at timestamptz;

alter table public.shared_entries drop constraint if exists shared_entries_kind_check;
alter table public.shared_entries add constraint shared_entries_kind_check check (kind in ('entry', 'system', 'cards'));
alter table public.shared_entries drop constraint if exists shared_entries_sender_name_check;
alter table public.shared_entries add constraint shared_entries_sender_name_check check (char_length(sender_name) <= 60);

-- 2. WHAT IS IN IT. One row per entry or card, copied when the link is made.
create table if not exists public.shared_items (
  id              uuid primary key default gen_random_uuid(),
  token           uuid not null references public.shared_entries(token) on delete cascade,
  position        integer not null,
  kind            text not null check (kind in ('entry', 'card')),
  source_id       uuid not null,      -- the sender's row, only to recognise repeats
  source_entry_id uuid,               -- a card's entry
  payload         jsonb not null,
  unique (token, kind, source_id)
);
create index if not exists shared_items_order_idx on public.shared_items (token, position);

-- 3. WHO SAVED WHAT. The new ids and image names are chosen before anything is
--    copied, so a retry repeats the same work instead of adding it twice.
create table if not exists public.share_saves (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  token           uuid not null,      -- no link to the share: the copy outlives it
  title           text,
  runs            integer not null default 0,
  created_systems text[] not null default '{}',
  created_at      timestamptz not null default now(),
  unique (user_id, token)
);
create table if not exists public.share_save_items (
  id          uuid primary key default gen_random_uuid(),  -- the receiver's new entry or card id
  save_id     uuid not null references public.share_saves(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  item_id     uuid not null,
  position    integer not null,
  kind        text not null check (kind in ('entry', 'card')),
  source_id   uuid not null,
  images      jsonb not null default '[]',  -- [{from, to}] in the entry's own order
  saved_at    timestamptz,
  lost_images integer not null default 0,
  fingerprint text,                         -- the row as saved, to tell if it was touched
  unique (save_id, item_id)
);
create index if not exists share_save_items_source_idx on public.share_save_items (user_id, kind, source_id);
create index if not exists share_save_items_todo_idx on public.share_save_items (save_id, position) where saved_at is null;

-- 4. REPORTS. Read them in Table Editor → share_reports.
create table if not exists public.share_reports (
  id          uuid primary key default gen_random_uuid(),
  token       uuid not null,
  owner_id    uuid not null,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  title       text,
  reason      text not null check (reason in ('patient_details', 'not_their_work', 'offensive', 'other')),
  note        text check (char_length(note) <= 500),
  created_at  timestamptz not null default now(),
  unique (token, reporter_id)
);

-- 5. ACCESS. Browsers never read or write these tables: only MedBook's server
--    does, for the user in the verified session. People can still see the list
--    of their own links and their own saves.
alter table public.shared_items     enable row level security;
alter table public.share_saves      enable row level security;
alter table public.share_save_items enable row level security;
alter table public.share_reports    enable row level security;
revoke all on public.shared_items, public.share_saves, public.share_save_items, public.share_reports from anon, authenticated;
grant all on public.shared_items, public.share_saves, public.share_save_items, public.share_reports to service_role;
grant select on public.share_saves to authenticated;
drop policy if exists "Users see own saves" on public.share_saves;
create policy "Users see own saves" on public.share_saves for select to authenticated using ((select auth.uid()) = user_id);

-- The browser keeps only what single-entry sharing uses today. It can't extend
-- a link, bring one back, or delete one to get round the daily limit.
revoke all on public.shared_entries from anon, authenticated;
grant select on public.shared_entries to authenticated;
grant insert (entry_id, user_id, snapshot) on public.shared_entries to authenticated;
grant update (snapshot, updated_at) on public.shared_entries to authenticated;

-- 6. SMALL HELPERS
create or replace function public.share_norm(p text) returns text
language sql immutable set search_path = '' as $$
  select lower(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g'))
$$;

create or replace function public.share_array(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end
$$;

-- "<user id>/<file>" from a saved image address, only inside that user's folder.
create or replace function public.share_image_path(p_url text, p_owner uuid) returns text
language sql immutable set search_path = '' as $$
  select x.path from (select substring(p_url from '([0-9a-f-]{36}/[A-Za-z0-9_-][A-Za-z0-9._-]*)$') as path) x
  where split_part(x.path, '/', 1) = p_owner::text
$$;

-- 7. EVERY NEW LINK: the daily limit, and one entry's snapshot as an item.
create or replace function public.shared_entries_before() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtextextended('share:' || new.user_id::text, 0));
    if (select count(*) from public.shared_entries s
        where s.user_id = new.user_id and s.created_at > now() - interval '1 day') >= 50 then
      raise exception 'SHARE_LIMIT' using errcode = 'P0001';
    end if;
    -- Only the name chosen on the profile, never an email address.
    new.sender_name := (select nullif(left(btrim(p.display_name), 60), '') from public.profiles p
      where p.user_id = new.user_id and p.display_name !~ '@');
    -- An expired link lets go of its entry, so sharing again makes a new one.
    update public.shared_entries s set entry_id = null
      where new.entry_id is not null and s.entry_id = new.entry_id and s.expires_at <= now();
  end if;
  if new.kind = 'entry' and new.turned_off_at is null then
    new.title := left(coalesce(nullif(btrim(new.snapshot->>'title'), ''), 'Untitled'), 200);
    new.entry_count := 1;
    new.image_count := jsonb_array_length(public.share_array(new.snapshot->'images'));
    if tg_op = 'UPDATE' then new.expires_at := now() + interval '90 days'; end if; -- "Update shared copy"
  end if;
  return new;
end $$;

create or replace function public.shared_entries_after() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'entry' and new.turned_off_at is null and new.entry_id is not null then
    insert into public.shared_items (token, position, kind, source_id, payload)
      values (new.token, 1, 'entry', new.entry_id, new.snapshot)
      on conflict (token, kind, source_id) do update set payload = excluded.payload;
  end if;
  return null;
end $$;

drop trigger if exists shared_entries_before on public.shared_entries;
create trigger shared_entries_before before insert or update of snapshot on public.shared_entries
  for each row execute function public.shared_entries_before();
drop trigger if exists shared_entries_after on public.shared_entries;
create trigger shared_entries_after after insert or update of snapshot on public.shared_entries
  for each row execute function public.shared_entries_after();

-- Links that already exist.
insert into public.shared_items (token, position, kind, source_id, payload)
  select token, 1, 'entry', entry_id, snapshot from public.shared_entries
  where kind = 'entry' and entry_id is not null and turned_off_at is null
  on conflict do nothing;
update public.shared_entries set entry_count = 1,
    title = left(coalesce(nullif(btrim(snapshot->>'title'), ''), 'Untitled'), 200),
    image_count = jsonb_array_length(public.share_array(snapshot->'images'))
  where kind = 'entry' and title is null;

-- The app's current single-entry screen, now respecting expiry and Turn off.
create or replace function public.get_shared_entry(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('snapshot', s.snapshot, 'isOwner', s.user_id = auth.uid(),
    'entryId', case when s.user_id = auth.uid() then s.entry_id end)
  from public.shared_entries s
  where s.token = p_token and auth.uid() is not null and s.kind = 'entry'
    and s.turned_off_at is null and s.expires_at > now()
$$;

-- 8. SENDER: make a link for a system (p_entry_ids: the notes left ticked), a
--    deck, or chosen cards.
--    One statement of the database = one moment in time.
--    Never included: review history, schedule, pins, the cover photo.
create or replace function public.share_create(p_user uuid, p_kind text, p_system text, p_entry_ids uuid[], p_card_ids uuid[],
  p_with_cards boolean) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_token uuid; v_entries int; v_cards int; v_images int; v_sys jsonb;
begin
  if p_kind not in ('system', 'cards') or (p_kind = 'system' and (p_system is null or p_entry_ids is null)) then raise exception 'SHARE_BAD_REQUEST'; end if;
  select s into v_sys from public.user_systems us, jsonb_array_elements(public.share_array(us.systems)) s
    where us.user_id = p_user and s->>'name' = p_system limit 1;

  insert into public.shared_entries (user_id, kind, title, snapshot)
    values (p_user, p_kind,
      case when p_card_ids is not null then 'Selected cards' else left(coalesce(p_system, 'Uncategorized cards'), 200) end,
      jsonb_strip_nulls(jsonb_build_object('system', p_system, 'systemColor', v_sys->>'color')))
    returning token into v_token;

  if p_kind = 'system' then
    insert into public.shared_items (token, position, kind, source_id, payload)
      select v_token, row_number() over (order by e.created_at desc nulls last, e.id), 'entry', e.id,
        jsonb_build_object('v', 1, 'title', e.title, 'topic', e.topic, 'notes', e.notes, 'difficulty', e.difficulty,
          'system', e.system, 'systemColor', v_sys->>'color', 'highlights', public.share_array(e.highlights),
          'images', to_jsonb(coalesce(e.images, '{}')), 'keyPoints', e.ai_sections->'keyPoints',
          'flashcards', case when p_with_cards then public.share_array(e.ai_sections->'flashcards') else '[]' end,
          'visualizations', coalesce((select jsonb_agg(jsonb_build_object('vizType', v.viz_type, 'graphData', v.graph_data,
              'sourceContentHash', v.source_content_hash, 'extraContext', v.extra_context,
              'aiProvider', v.ai_provider, 'aiModel', v.ai_model) order by v.viz_type)
            from public.entry_visualizations v where v.entry_id = e.id and v.graph_data <> '{}'), '[]'))
      from public.entries e where e.user_id = p_user and e.system = p_system and e.id = any (p_entry_ids);
  end if;

  if p_kind = 'cards' or p_with_cards then
    insert into public.shared_items (token, position, kind, source_id, source_entry_id, payload)
      select v_token, 1000000 + row_number() over (order by f.created_at desc nulls last, f.id), 'card', f.id, f.source_entry_id,
        jsonb_build_object('question', f.question, 'answer', f.answer, 'system', nullif(btrim(f.system), ''),
          'systemColor', (select s->>'color' from public.user_systems us, jsonb_array_elements(public.share_array(us.systems)) s
                          where us.user_id = p_user and s->>'name' = f.system limit 1))
      from public.flashcards f where f.user_id = p_user
        and case when p_card_ids is not null then f.id = any (p_card_ids)
                 else coalesce(btrim(f.system), '') = coalesce(btrim(p_system), '') end
        -- A card made from a note that was unticked stays home with it.
        and (p_kind = 'cards' or not exists (select 1 from public.entries e where e.id = f.source_entry_id
          and e.user_id = p_user and e.system = p_system and e.id <> all (p_entry_ids)));
  end if;

  select count(*) filter (where i.kind = 'entry'), count(*) filter (where i.kind = 'card'),
      coalesce(sum(jsonb_array_length(public.share_array(i.payload->'images'))), 0)
    into v_entries, v_cards, v_images from public.shared_items i where i.token = v_token;
  if v_entries + v_cards = 0 then raise exception 'SHARE_EMPTY'; end if;
  if v_entries > 1000 or v_cards > 5000 or v_images > 1000 then raise exception 'SHARE_TOO_BIG'; end if;
  update public.shared_entries set entry_count = v_entries, card_count = v_cards, image_count = v_images where token = v_token;
  return jsonb_build_object('token', v_token, 'entries', v_entries, 'cards', v_cards, 'images', v_images);
end $$;

-- The trash check from SUPABASE_MIGRATION_IMAGE_TRASH.sql, now also looking
-- inside links, so a shared image is never removed while its link has content.
create or replace function public.image_paths_in_use(p_paths text[])
returns setof text language sql stable security definer set search_path = '' as $$
  select p from unnest(p_paths) p
  where exists (select 1 from public.entries e
      where strpos(array_to_string(e.images, ' '), p) > 0
         or strpos(coalesce(e.notes, ''), p) > 0 or strpos(coalesce(e.ai_sections::text, ''), p) > 0)
    or exists (select 1 from public.shared_entries s where strpos(s.snapshot::text, p) > 0)
    or exists (select 1 from public.shared_items i where strpos(i.payload::text, p) > 0)
    or exists (select 1 from public.entry_visualizations v where strpos(v.graph_data::text, p) > 0)
    or exists (select 1 from public.user_systems u where strpos(u.systems::text, p) > 0)
    or exists (select 1 from public.flashcards f where strpos(coalesce(f.question, '') || ' ' || coalesce(f.answer, ''), p) > 0)
$$;
revoke all on function public.image_paths_in_use(text[]) from public, anon, authenticated;
grant execute on function public.image_paths_in_use(text[]) to service_role;

-- Turn one link off (or, without a token, tidy the caller's expired ones). The
-- shared content is erased. Returns the images it used, so the server can put
-- those that nothing else shows in the trash. Reported links keep their content.
create or replace function public.share_turn_off(p_user uuid, p_token uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare v_tokens uuid[]; v_images jsonb;
begin
  update public.shared_entries s
    set turned_off_at = case when p_token is null then s.turned_off_at else coalesce(s.turned_off_at, now()) end, entry_id = null
    where s.user_id = p_user and (s.token = p_token or (p_token is null and s.expires_at <= now()));
  select array_agg(s.token) into v_tokens from public.shared_entries s
    where s.user_id = p_user and (s.token = p_token or (p_token is null and s.expires_at <= now()))
      and not exists (select 1 from public.share_reports r where r.token = s.token);
  select jsonb_agg(distinct u) into v_images from public.shared_items i,
    jsonb_array_elements_text(public.share_array(i.payload->'images')) u where i.token = any (v_tokens);
  delete from public.shared_items i where i.token = any (v_tokens);
  update public.shared_entries s set snapshot = '{}' where s.token = any (v_tokens) and s.snapshot <> '{}' and s.turned_off_at is not null;
  return coalesce(v_images, '[]');
end $$;

-- 9. RECEIVER: the preview. Nothing about the sender except the name they chose.
create or replace function public.share_preview(p_token uuid, p_user uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare s public.shared_entries;
begin
  select * into s from public.shared_entries where token = p_token;
  if not found then return jsonb_build_object('state', 'missing'); end if;
  if s.turned_off_at is not null then return jsonb_build_object('state', 'off'); end if;
  if s.expires_at <= now() then return jsonb_build_object('state', 'expired'); end if;
  return jsonb_build_object('state', 'ok', 'kind', s.kind, 'title', s.title, 'senderName', s.sender_name,
    'entries', s.entry_count, 'cards', s.card_count, 'images', s.image_count, 'expiresAt', s.expires_at,
    'isOwner', coalesce(s.user_id = p_user, false),
    'samples', (select jsonb_agg(x.t order by x.position) from (
        select i.position, left(coalesce(i.payload->>'title', i.payload->>'question'), 140) as t
        from public.shared_items i where i.token = p_token order by i.position limit 5) x));
end $$;

-- True for a saved item that is still in the receiver's library.
create or replace function public.share_item_live(p_kind text, p_id uuid) returns boolean
language sql stable set search_path = '' as $$
  select case p_kind when 'entry' then exists (select 1 from public.entries e where e.id = p_id)
                     else exists (select 1 from public.flashcards f where f.id = p_id) end
$$;

create or replace function public.share_progress(p_user uuid, p_token uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('total', count(i.id), 'done', count(i.saved_at),
    'entries', count(*) filter (where i.kind = 'entry' and i.saved_at is not null),
    'cards', count(*) filter (where i.kind = 'card' and i.saved_at is not null),
    'images', coalesce(sum(jsonb_array_length(i.images) - i.lost_images) filter (where i.saved_at is not null), 0),
    'lostImages', coalesce(sum(i.lost_images), 0),
    -- The receiver's own name for the system, to open afterwards.
    'system', (select coalesce((select e.system from public.entries e where e.id = o.id), (select f.system from public.flashcards f where f.id = o.id))
      from public.shared_entries x join public.share_saves s2 on s2.token = x.token and s2.user_id = p_user
        join public.share_save_items o on o.save_id = s2.id
      where x.token = p_token and o.saved_at is not null and public.share_item_live(o.kind, o.id) order by o.position limit 1))
  from public.share_saves s join public.share_save_items i on i.save_id = s.id
  where s.user_id = p_user and s.token = p_token
$$;

-- "Add to my library": plan every item that isn't in the library yet.
create or replace function public.share_save_begin(p_user uuid, p_token uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare s public.shared_entries; v_save public.share_saves; v_new int;
begin
  perform pg_advisory_xact_lock(hashtextextended('save:' || p_user::text, 0));
  select * into s from public.shared_entries where token = p_token;
  if not found or s.turned_off_at is not null or s.expires_at <= now() then raise exception 'SHARE_UNAVAILABLE'; end if;
  if s.user_id = p_user then raise exception 'SHARE_OWN'; end if;

  select * into v_save from public.share_saves where user_id = p_user and token = p_token;
  if not found then
    if (select count(*) from public.share_saves where user_id = p_user and created_at > now() - interval '1 day') >= 50 then
      raise exception 'SAVE_LIMIT';
    end if;
    insert into public.share_saves (user_id, token, title) values (p_user, p_token, s.title) returning * into v_save;
  end if;

  -- Items the receiver has deleted since: they can be added again.
  delete from public.share_save_items i
    where i.save_id = v_save.id and i.saved_at is not null and not public.share_item_live(i.kind, i.id);

  insert into public.share_save_items (save_id, user_id, item_id, position, kind, source_id, images)
    select v_save.id, p_user, it.id, it.position, it.kind, it.source_id,
      coalesce((select jsonb_agg(jsonb_build_object('from', public.share_image_path(u.url, s.user_id),
          'to', p_user::text || '/' || (extract(epoch from clock_timestamp()) * 1000)::bigint || '_' || replace(gen_random_uuid()::text, '-', '')
                || '.' || coalesce(lower(substring(u.url from '\.([A-Za-z0-9]{2,5})$')), 'jpg')) order by u.n)
        from jsonb_array_elements_text(public.share_array(it.payload->'images')) with ordinality u(url, n)), '[]')
    from public.shared_items it
    where it.token = p_token
      -- Already added, from this link or an earlier one with the same notes.
      and not exists (select 1 from public.share_save_items o where o.user_id = p_user and o.kind = it.kind
                      and o.source_id = it.source_id and o.saved_at is not null and public.share_item_live(o.kind, o.id))
    on conflict (save_id, item_id) do nothing;
  get diagnostics v_new = row_count;
  if v_new > 0 then
    if v_save.runs >= 25 then raise exception 'SAVE_LIMIT'; end if;
    update public.share_saves set runs = runs + 1 where id = v_save.id;
  end if;
  return public.share_progress(p_user, p_token) || jsonb_build_object('new', v_new);
end $$;

-- The next few items, with the images to copy first. Entries before cards.
create or replace function public.share_save_next(p_user uuid, p_token uuid, p_limit integer) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  if not exists (select 1 from public.shared_entries s where s.token = p_token and s.turned_off_at is null and s.expires_at > now()) then
    raise exception 'SHARE_UNAVAILABLE';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'images', x.images) order by x.position)
    from (select i.* from public.share_saves s join public.share_save_items i on i.save_id = s.id
          where s.user_id = p_user and s.token = p_token and i.saved_at is null
          order by i.position limit least(greatest(p_limit, 1), 200)) x), '[]');
end $$;

-- The receiver's own system for a name, ignoring capitals and extra spaces.
-- Added to their list if absent; the rest of the list is left as it is.
create or replace function public.share_system_for(p_user uuid, p_name text, p_color text, p_defaults jsonb, p_save uuid) returns text
language plpgsql set search_path = '' as $$
declare v_list jsonb; v_name text; v_clean text := left(regexp_replace(btrim(p_name), '\s+', ' ', 'g'), 120);
begin
  if coalesce(v_clean, '') = '' then return null; end if;
  -- Someone who never changed their systems has no row: they see the app's defaults.
  insert into public.user_systems (user_id, systems) values (p_user, p_defaults) on conflict (user_id) do nothing;
  select us.systems into v_list from public.user_systems us where us.user_id = p_user for update;
  if jsonb_array_length(public.share_array(v_list)) = 0 then v_list := p_defaults; end if;
  select x->>'name' into v_name from jsonb_array_elements(v_list) x
    where public.share_norm(x->>'name') = public.share_norm(v_clean) order by (x->>'name' = v_clean) desc limit 1;
  if v_name is not null then return v_name; end if;
  -- Not listed, but they may have entries under that name already.
  select e.system into v_name from public.entries e
    where e.user_id = p_user and public.share_norm(e.system) = public.share_norm(v_clean) limit 1;
  v_name := coalesce(v_name, v_clean);
  update public.user_systems us set updated_at = now(), systems = v_list || jsonb_build_object('name', v_name, 'custom', true,
      'color', case when p_color ~ '^#[0-9a-fA-F]{6}$' then p_color else '#2563eb' end)
    where us.user_id = p_user;
  update public.share_saves set created_systems = created_systems || v_name where id = p_save;
  return v_name;
end $$;

-- The whole row as text, to notice any later change to it.
create or replace function public.share_fingerprint(p_kind text, p_id uuid) returns text
language sql stable set search_path = '' set timezone = 'UTC' as $$
  select md5(case p_kind
    when 'entry' then (select to_jsonb(e)::text from public.entries e where e.id = p_id)
      || coalesce((select jsonb_agg(to_jsonb(v) order by v.viz_type)::text from public.entry_visualizations v where v.entry_id = p_id), '')
    else (select (to_jsonb(f) - 'source_entry_id')::text from public.flashcards f where f.id = p_id) end)
$$;

-- Save one batch, all or nothing. p_items: [{id, images: [names copied and checked]}]
create or replace function public.share_save_batch(p_user uuid, p_token uuid, p_items jsonb, p_image_base text, p_defaults jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare v_save uuid; r record; v_system text; v_images text[];
begin
  select id into v_save from public.share_saves where user_id = p_user and token = p_token for update;
  if v_save is null then raise exception 'SHARE_BAD_REQUEST'; end if;
  if not exists (select 1 from public.shared_entries s where s.token = p_token and s.turned_off_at is null and s.expires_at > now()) then
    raise exception 'SHARE_UNAVAILABLE';
  end if;
  for r in
    select i.*, it.payload as p, it.source_entry_id, public.share_array(x->'images') as copied
    from jsonb_array_elements(public.share_array(p_items)) x
      join public.share_save_items i on i.id = (x->>'id')::uuid and i.save_id = v_save and i.saved_at is null
      join public.shared_items it on it.id = i.item_id and it.token = p_token
    order by i.position
  loop
    v_system := public.share_system_for(p_user, r.p->>'system', r.p->>'systemColor', p_defaults, v_save);
    if r.kind = 'entry' then
      -- Only this entry's own planned copies, in the original order.
      select coalesce(array_agg(p_image_base || '/' || (m->>'to') order by n), '{}') into v_images
        from jsonb_array_elements(r.images) with ordinality a(m, n)
        where m->>'from' is not null and r.copied ? (m->>'to');
      insert into public.entries (id, user_id, system, title, topic, notes, difficulty, images, highlights, ai_sections, created_at,
          pinned, review_count, last_reviewed, next_review, review_interval, ease_factor)
        values (r.id, p_user, coalesce(v_system, 'Internal Medicine'), coalesce(nullif(btrim(r.p->>'title'), ''), 'Untitled'),
          coalesce(r.p->>'topic', ''), coalesce(r.p->>'notes', ''),
          case when r.p->>'difficulty' in ('Easy', 'Medium', 'Hard') then r.p->>'difficulty' else 'Medium' end,
          v_images, public.share_array(r.p->'highlights'),
          case when jsonb_typeof(r.p->'keyPoints') = 'object' then jsonb_build_object('keyPoints', r.p->'keyPoints') else '{}' end
            || case when jsonb_array_length(public.share_array(r.p->'flashcards')) > 0 then jsonb_build_object('flashcards', r.p->'flashcards') else '{}' end,
          now() - r.position * interval '1 millisecond',  -- keeps the sender's order
          false, 0, null, null, 1, 2.5)
        on conflict (id) do nothing;
      insert into public.entry_visualizations (entry_id, user_id, viz_type, graph_data, source_content_hash, extra_context, ai_provider, ai_model)
        select r.id, p_user, v->>'vizType', v->'graphData', coalesce(nullif(v->>'sourceContentHash', ''), 'shared'),
          v->>'extraContext', v->>'aiProvider', v->>'aiModel'
        from jsonb_array_elements(public.share_array(r.p->'visualizations')) v
        where v->>'vizType' in ('mind_map', 'knowledge_network', 'clinical_flowchart', 'mechanism_diagram', 'comparison_map', 'visual_summary')
          and jsonb_typeof(v->'graphData') = 'object'
        on conflict (entry_id, viz_type) do nothing;
    else
      insert into public.flashcards (id, user_id, question, answer, system, source_entry_id, created_at)
        values (r.id, p_user, coalesce(r.p->>'question', ''), coalesce(r.p->>'answer', ''), v_system,
          (select o.id from public.share_save_items o join public.entries e on e.id = o.id and e.user_id = p_user
            where o.user_id = p_user and o.kind = 'entry' and o.source_id = r.source_entry_id and o.saved_at is not null
            order by o.saved_at desc limit 1),
          now() - (r.position - 1000000) * interval '1 millisecond')
        on conflict (id) do nothing;
    end if;
    update public.share_save_items i set saved_at = now(), fingerprint = public.share_fingerprint(r.kind, r.id),
        lost_images = case when r.kind = 'entry' then jsonb_array_length(r.images) - cardinality(v_images) else 0 end
      where i.id = r.id;
  end loop;
  return public.share_progress(p_user, p_token);
end $$;

-- UNDO: removes what this link added and nobody has touched since. Anything
-- edited, reviewed, pinned or moved stays, and so does an entry that still has
-- a card. Returns its image names.
create or replace function public.share_undo(p_user uuid, p_token uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare v_save public.share_saves; v_gone uuid[]; v_images jsonb; v_entries int; v_cards int; v_kept int; n text;
begin
  select * into v_save from public.share_saves where user_id = p_user and token = p_token for update;
  if not found then return jsonb_build_object('entries', 0, 'cards', 0, 'kept', 0, 'images', '[]'::jsonb); end if;

  with d as (delete from public.flashcards f using public.share_save_items i
      where i.save_id = v_save.id and i.kind = 'card' and i.saved_at is not null and f.id = i.id and f.user_id = p_user
        and public.share_fingerprint('card', f.id) = i.fingerprint returning f.id)
    select coalesce(array_agg(id), '{}'), count(*) into v_gone, v_cards from d;
  with d as (delete from public.entries e using public.share_save_items i
      where i.save_id = v_save.id and i.kind = 'entry' and i.saved_at is not null and e.id = i.id and e.user_id = p_user
        and public.share_fingerprint('entry', e.id) = i.fingerprint
        and not exists (select 1 from public.flashcards f where f.source_entry_id = e.id) returning e.id)
    select v_gone || coalesce(array_agg(id), '{}'), count(*) into v_gone, v_entries from d;

  select count(*) into v_kept from public.share_save_items i
    where i.save_id = v_save.id and i.saved_at is not null and public.share_item_live(i.kind, i.id);
  -- Also images of items that never finished saving.
  with d as (delete from public.share_save_items i
      where i.save_id = v_save.id and (i.id = any (v_gone) or i.saved_at is null) returning i.images)
    select coalesce(jsonb_agg(m->>'to'), '[]') into v_images from d, jsonb_array_elements(d.images) m;

  -- A system this link created goes too, if nothing is in it.
  foreach n in array v_save.created_systems loop
    if not exists (select 1 from public.entries e where e.user_id = p_user and e.system = n)
       and not exists (select 1 from public.flashcards f where f.user_id = p_user and f.system = n) then
      update public.user_systems us set updated_at = now(), systems = coalesce(
          (select jsonb_agg(x order by o) from jsonb_array_elements(us.systems) with ordinality a(x, o) where x->>'name' <> n), '[]')
        where us.user_id = p_user;
      update public.share_saves set created_systems = array_remove(created_systems, n) where id = v_save.id;
    end if;
  end loop;
  return jsonb_build_object('entries', v_entries, 'cards', v_cards, 'kept', v_kept, 'images', v_images);
end $$;

-- 10. REPORT. Three different people turn a link off until you have looked.
create or replace function public.share_report(p_user uuid, p_token uuid, p_reason text, p_note text) returns void
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.share_reports where reporter_id = p_user and created_at > now() - interval '1 day') >= 10 then
    raise exception 'REPORT_LIMIT';
  end if;
  insert into public.share_reports (token, owner_id, reporter_id, title, reason, note)
    select s.token, s.user_id, p_user, s.title, p_reason, nullif(left(btrim(p_note), 500), '')
    from public.shared_entries s where s.token = p_token and s.user_id <> p_user
    on conflict (token, reporter_id) do nothing;
  update public.shared_entries s set turned_off_at = now(), entry_id = null
    where s.token = p_token and s.turned_off_at is null
      and (select count(*) from public.share_reports r where r.token = p_token) >= 3;
end $$;

-- 11. Only MedBook's server may call these. (Supabase lets everyone by default.)
do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p
           where p.pronamespace = 'public'::regnamespace and (p.proname like 'share\_%' or p.proname like 'shared\_entries\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
revoke all on function public.get_shared_entry(uuid) from public, anon;
grant execute on function public.get_shared_entry(uuid) to authenticated, service_role;

commit;

notify pgrst, 'reload schema';

-- Should show: 4 tables, 0 open functions, and your existing links.
select
  (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relrowsecurity
    and relname in ('shared_items', 'share_saves', 'share_save_items', 'share_reports')) as new_tables_protected,
  (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'share%'
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))) as open_functions,
  (select count(*) from public.shared_entries) as existing_links;
