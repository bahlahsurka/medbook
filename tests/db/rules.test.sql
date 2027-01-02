-- Two users, A (…01) and B (…02). Everything is checked as the signed-in role.
begin;
create schema t; grant usage, create on schema t to authenticated;
create function t.login(n int) returns void language sql as $$
  select set_config('request.uid', '00000000-0000-4000-8000-' || lpad(n::text, 12, '0'), true), set_config('role', 'authenticated', true) $$;
create function t.same(what text, got anyelement, want anyelement) returns void language plpgsql as $$
  begin if got is distinct from want then raise exception '%: got %, expected %', what, got, want; end if; end $$;

insert into auth.users (id) values ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000002');
select t.login(1);
insert into entries (id, user_id, system, title, images) values
  ('10000000-0000-4000-8000-000000000001', auth.uid(), 'Renal', 'AKI', array['https://x/' || auth.uid() || '/a.png', 'https://x/' || auth.uid() || '/b.png']),
  ('10000000-0000-4000-8000-000000000002', auth.uid(), 'Cardiology', 'AF', '{}');
insert into flashcards (id, user_id, question, answer) values ('20000000-0000-4000-8000-000000000001', auth.uid(), 'Q', 'A');
insert into imported_decks (id, user_id, full_name, display_name) values ('30000000-0000-4000-8000-000000000001', auth.uid(), 'D', 'D');
insert into imported_notes (id, user_id, root_deck_id) values ('31000000-0000-4000-8000-000000000001', auth.uid(), '30000000-0000-4000-8000-000000000001');
insert into imported_cards (id, user_id, deck_id, note_id) values ('32000000-0000-4000-8000-000000000001', auth.uid(), '30000000-0000-4000-8000-000000000001', '31000000-0000-4000-8000-000000000001');
insert into user_systems (user_id, systems) values (auth.uid(), '[]');
insert into shared_entries (entry_id, user_id, snapshot) values ('10000000-0000-4000-8000-000000000001', auth.uid(), '{"title":"AKI"}');

-- ── Ratings: notes, My Cards and Anki cards go through the same three steps ──
create function t.rating(rid text, item text, at text, word text, n int) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('id', rid, 'item_id', item, 'rating', word, 'reviewed_at', at,
    'log_fields', jsonb_build_object('system', 'Renal', 'prev_interval_days', 0, 'new_interval_days', n),
    'new_fields', jsonb_build_object('review_count', n, 'last_reviewed', at, 'review_interval', n, 'interval_days', n, 'ease_factor', 2.5,
      'state', 'review', 'lapse_count', 0, 'due_at', at::timestamptz + n * interval '1 day', 'next_review', at::timestamptz + n * interval '1 day'))) $$;
do $$
declare
  k record; due timestamptz; n int; logged int;
begin
  for k in select * from (values
    ('apply_entry_ratings', 'entries', 'next_review', 'review_log', 'id', '10000000-0000-4000-8000-000000000001'),
    ('apply_own_card_ratings', 'flashcards', 'due_at', 'flashcard_review_log', 'id', '20000000-0000-4000-8000-000000000001'),
    ('apply_imported_card_ratings', 'imported_cards', 'due_at', 'imported_review_log', 'client_id', '32000000-0000-4000-8000-000000000001')) v(fn, tbl, due_col, log, log_id, item)
  loop
    -- Sent twice (the answer was lost the first time): one log row, one due date.
    for i in 1..2 loop execute format('select %I($1)', k.fn) using t.rating('40000000-0000-4000-8000-000000000003', k.item, '2026-12-10T10:00:00Z', 'good', 3); end loop;
    execute format('select %I, review_count from %I where id = $1', k.due_col, k.tbl) into due, n using k.item::uuid;
    perform t.same(k.tbl || ' due date', due, '2026-12-13T10:00:00Z'::timestamptz);
    -- An older rating that arrives late from another device is kept in the log but changes no date.
    execute format('select %I($1)', k.fn) using t.rating('40000000-0000-4000-8000-000000000001', k.item, '2026-12-09T10:00:00Z', 'again', 1);
    execute format('select %I from %I where id = $1', k.due_col, k.tbl) into due using k.item::uuid;
    perform t.same(k.tbl || ' due date after a late older rating', due, '2026-12-13T10:00:00Z'::timestamptz);
    execute format('select count(*) from %I', k.log) into logged;
    perform t.same(k.log || ' rows', logged, 2);
    -- Undo marks the log row and puts the old date back.
    execute format('select %I($1)', k.fn) using jsonb_build_array((t.rating('40000000-0000-4000-8000-000000000009', k.item, '2026-12-10T10:00:01Z', 'good', 0)->0)
      || '{"is_undo":true,"undo_of":"40000000-0000-4000-8000-000000000003"}');
    execute format('select review_count from %I where id = $1', k.tbl) into n using k.item::uuid;
    perform t.same(k.tbl || ' count after undo', n, 0);
    execute format('select count(*) from %I where undone_at is not null and %I = $1', k.log, k.log_id) into logged using '40000000-0000-4000-8000-000000000003'::uuid;
    perform t.same(k.log || ' undone rows', logged, 1);
  end loop;
end $$;

-- ── My Profile numbers ──
insert into study_sessions (user_id, started_at, duration_seconds) values
  (auth.uid(), '2026-12-20T18:00:00Z', 600), (auth.uid(), '2026-12-20T19:00:00Z', 300); -- 23:30 and 00:30 in India
select t.same('study time, India', (select array_agg(day || '=' || study_seconds order by day) from profile_activity('Asia/Kolkata') where study_seconds > 0), array['2026-12-20=600', '2026-12-21=300']);
select t.same('study time, UTC', (select array_agg(day || '=' || study_seconds order by day) from profile_activity('UTC') where study_seconds > 0), array['2026-12-20=900']);
select t.same('undone ratings are not counted', (select sum(ratings) from profile_activity('UTC')), 3::numeric);
select t.same('of which on notes', (select sum(entry_ratings) from profile_activity('UTC')), 1::numeric);
select t.same('notes per system', (select jsonb_agg(jsonb_build_array(s->'name', s->'n', s->'unseen') order by s->>'name') from jsonb_array_elements(exam_road('UTC')->'systems') s), '[["Cardiology", 1, 1], ["Renal", 1, 0]]'::jsonb);

-- ── B sees and changes nothing of A's ──
select t.login(2);
do $$
declare tbl text; n int;
begin
  for tbl in select c.relname from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'user_id'
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' loop
    begin
      execute format('select count(*) from %I', tbl) into n;
      perform t.same('rows B sees in ' || tbl, n, 0);
      execute format('delete from %I', tbl); get diagnostics n = row_count;
      perform t.same('rows B deletes from ' || tbl, n, 0);
      execute format('update %I set user_id = auth.uid()', tbl); get diagnostics n = row_count;
      perform t.same('rows B takes over in ' || tbl, n, 0);
    exception when insufficient_privilege then null; -- server-only table
    end;
  end loop;
  begin
    insert into entries (user_id, system, title) values ('00000000-0000-4000-8000-000000000001', 'x', 'x');
    raise exception 'B could add a note to A';
  exception when insufficient_privilege then null; end;
end $$;
select apply_entry_ratings(t.rating('40000000-0000-4000-8000-00000000000b', '10000000-0000-4000-8000-000000000002', '2026-12-30T10:00:00Z', 'good', 9));
select t.same('B''s profile', (select count(*) from profile_activity('UTC') where study_seconds > 0), 0::bigint);

reset role;
select t.same('A''s note B tried to rate', (select review_count from entries where id = '10000000-0000-4000-8000-000000000002'), 0);
select t.same('A''s images', (select images from entries where id = '10000000-0000-4000-8000-000000000001'),
  array['https://x/00000000-0000-4000-8000-000000000001/a.png', 'https://x/00000000-0000-4000-8000-000000000001/b.png']);
-- An image any note still uses is never up for removal, whoever asks.
select t.same('images in use', (select array_agg(p) from image_paths_in_use(array['00000000-0000-4000-8000-000000000001/a.png', '00000000-0000-4000-8000-000000000001/gone.png']) p),
  array['00000000-0000-4000-8000-000000000001/a.png']);
rollback;
