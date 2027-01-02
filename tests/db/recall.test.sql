-- The recall quiz: a miss puts the note back exactly once, in any order, and
-- everything stays private.
begin;
create schema t; grant usage, create on schema t to authenticated;
create function t.login(n int) returns void language sql as $$
  select set_config('request.uid', '00000000-0000-4000-8000-' || lpad(n::text, 12, '0'), true), set_config('role', 'authenticated', true) $$;
create function t.same(what text, got anyelement, want anyelement) returns void language plpgsql as $$
  begin if got is distinct from want then raise exception '%: got %, expected %', what, got, want; end if; end $$;
insert into auth.users (id) values ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000002');
select t.login(1);
-- interval 9, ease 2.35, count 4
insert into entries (id, user_id, system, title, review_interval, ease_factor, review_count, last_reviewed, next_review)
 select ('10000000-0000-4000-8000-00000000000'||i)::uuid, auth.uid(), 'Renal', 'N'||i, 9, 2.35, 4, '2026-12-20T08:00Z', '2026-12-29T08:00Z' from generate_series(1,5) i;
create function t.st(i int) returns text language sql as $$ select concat_ws('|', review_interval, ease_factor, review_count, to_char(next_review at time zone 'UTC','DD HH24:MI'), recall_missed_at is not null)
 from entries where id=('10000000-0000-4000-8000-00000000000'||i)::uuid $$;
create function t.rate(i int, n int, at text) returns void language sql as $$ select apply_entry_ratings(jsonb_build_array(jsonb_build_object(
 'id','40000000-0000-4000-8000-0000000000'||i||n,'item_id','10000000-0000-4000-8000-00000000000'||i,'rating','good','reviewed_at',at,'log_fields','{"system":"Renal"}'::jsonb,
 'new_fields',jsonb_build_object('review_count',4+n,'last_reviewed',at,'review_interval',20+n,'ease_factor',2.35,'next_review',at::timestamptz+(20+n)*interval '1 day')))) $$;
create function t.q(i int, state text, at text, result text default 'missed', void boolean default false) returns void language sql as $$ select save_recall(jsonb_build_array(jsonb_build_object(
 'id','50000000-0000-4000-8000-00000000000'||i,'entry_id','10000000-0000-4000-8000-00000000000'||i,'question_id','60000000-0000-4000-8000-00000000000'||i,
 'question','{"note_hash":"h","kind":"gap","prompt":"p","answer":["a"],"source_line":"a line"}'::jsonb,
 'system','Renal','round','final','result',result,'voided',void,'asked_at',at,'changed_at',at,'undo', jsonb_build_object('state',state,'rating_id','40000000-0000-4000-8000-0000000000'||i||'1','rating','good',
 'reviewed_at','2027-01-02T10:00Z','before','{"review_interval":9,"ease_factor":2.35,"review_count":4}'::jsonb,'after','{"review_interval":21,"ease_factor":2.35,"review_count":5,"next_review":"2027-01-23T10:00Z"}'::jsonb,'due_tomorrow','2027-01-02T18:30Z')))) $$;
create function t.undone(i int) returns boolean language sql as $$ select undone_at is not null from review_log where id=('40000000-0000-4000-8000-0000000000'||i||'1')::uuid $$;

-- 1: miss restores exactly; retries of both change nothing
select t.rate(1,1,'2027-01-02T10:00Z'); select t.same('rated', t.st(1), '21|2.35|5|23 10:00|f');
select t.q(1,'undone','2027-01-02T10:20Z'); select t.same('miss', t.st(1), '9|2.35|4|02 18:30|t');
select t.q(1,'undone','2027-01-02T10:20Z'); select t.rate(1,1,'2027-01-02T10:00Z');
select t.same('retries', t.st(1), '9|2.35|4|02 18:30|t'); select t.same('log', t.undone(1), true);
select t.same('one log row', (select count(*) from review_log where entry_id='10000000-0000-4000-8000-000000000001'), 1::bigint);
-- keep my rating, then a late copy of the miss
select t.q(1,'kept','2027-01-02T10:25Z'); select t.q(1,'undone','2027-01-02T10:20Z'); select t.rate(1,1,'2027-01-02T10:00Z');
select t.same('kept', t.st(1), '21|2.35|5|23 10:00|f'); select t.same('log back', t.undone(1), false);
-- 2: the miss arrives before its own rating
select t.q(2,'undone','2027-01-02T10:20Z'); select t.rate(2,1,'2027-01-02T10:00Z');
select t.same('out of order', t.st(2), '9|2.35|4|02 18:30|t'); select t.same('log', t.undone(2), true);
-- 3: rated again on another device after the miss: that rating stands, in either order
select t.rate(3,1,'2027-01-02T10:00Z'); select t.rate(3,2,'2027-01-02T10:40Z'); select t.q(3,'undone','2027-01-02T10:20Z');
select t.same('newer rating stands', t.st(3), '22|2.35|6|24 10:40|f');
select t.rate(4,1,'2027-01-02T10:00Z'); select t.q(4,'undone','2027-01-02T10:20Z'); select t.rate(4,2,'2027-01-02T10:40Z'); select t.q(4,'kept','2027-01-02T10:45Z');
select t.same('keep after newer', t.st(4), '22|2.35|6|24 10:40|t');
select t.same('not first any more', (select recall_missed_at < last_reviewed from entries where id='10000000-0000-4000-8000-000000000004'), true);
-- 5: bad question
select t.rate(5,1,'2027-01-02T10:00Z'); select t.q(5,'kept','2027-01-02T10:20Z','missed',true);
select t.same('bad', t.st(5), '21|2.35|5|23 10:00|f'); select t.same('bad flag', (select bad_at is not null from recall_questions where id='60000000-0000-4000-8000-000000000005'), true);
-- a note that is gone never blocks the queue
select save_recall('[{"id":"50000000-0000-4000-8000-000000000099","entry_id":"10000000-0000-4000-8000-000000000099","round":"cold","result":"got","asked_at":"2027-01-02","changed_at":"2027-01-02"}]');
-- the place in a paused review: newest wins, and the long list is sent once
select t.same('no list yet', save_review_place('queue','s1',null,'{"idx":1}','phone','2027-01-02T10:00Z'), false);
select t.same('with list', save_review_place('queue','s1','["a","b"]','{"idx":1}','phone','2027-01-02T10:00Z'), true);
select save_review_place('queue','s1',null,'{"idx":5}','laptop','2027-01-02T10:10Z'), save_review_place('queue','s1',null,'{"idx":2}','phone','2027-01-02T10:05Z');
select t.same('newest place', (select state->>'idx'||entry_ids::text from review_places), '5["a", "b"]');
-- other person: sees nothing, changes nothing
select t.login(2);
select t.same('private q', (select count(*) from recall_questions), 0::bigint); select t.same('private a', (select count(*) from recall_attempts), 0::bigint);
select t.same('private place', (select count(*) from review_places), 0::bigint);
select t.q(1,'undone','2027-01-03T10:20Z');
do $$ begin insert into recall_questions(entry_id,note_hash,kind,prompt,answer,source_line) values ('10000000-0000-4000-8000-000000000001','h','gap','p','[]','x'); raise exception 'LEAK'; exception when insufficient_privilege then null; end $$;
select t.login(1); select t.same('untouched', t.st(1), '21|2.35|5|23 10:00|f');
set local role anon;
do $$ begin perform 1 from recall_questions; raise exception 'LEAK'; exception when insufficient_privilege then null; end $$;
do $$ begin perform save_recall('[]'); raise exception 'LEAK'; exception when insufficient_privilege then null; end $$;
reset role;
delete from auth.users where id='00000000-0000-4000-8000-000000000001';
select t.same('deleted with account', (select count(*) from recall_attempts)+(select count(*) from recall_questions)+(select count(*) from review_places), 0::bigint);
rollback;
