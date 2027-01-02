-- Two people sharing: what a link holds, adding it, adding it twice, an
-- interrupted save, the sender changing and deleting things meanwhile, undo,
-- turned-off and expired links, reports, limits, and what a browser can reach.
-- (The images themselves are copied by the server: src/__tests__/sharing.test.js)
create function u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000000000'||n)::uuid $$;
create function ok(name text, c boolean) returns void language plpgsql as $$ begin if c is not true then raise exception 'sharing: %', name; end if; end $$;
create function fails(name text, q text, want text) returns void language plpgsql as $$ declare msg text := 'no error';
begin begin execute q; exception when others then msg := sqlerrm; end; if strpos(msg, want) = 0 then raise exception 'sharing: % [%]', name, msg; end if; end $$;
-- A link with every note of the system ticked.
create function mk(p uuid, kind text, sys text, cards uuid[], with_cards boolean) returns jsonb language sql as $$
  select share_create(p, kind, sys, (select coalesce(array_agg(id), '{}') from entries where user_id = p and system = sys), cards, with_cards) $$;
insert into auth.users (id) select u(n) from generate_series(1, 5) n;
insert into profiles (user_id, display_name) values (u(1), ' Asha '), (u(4), 'dr@example.com');
create function run_save(p uuid, t uuid, lim int, rounds int, skip boolean default false) returns jsonb language plpgsql as $$
declare b jsonb; r jsonb; begin for k in 1..rounds loop b:=share_save_next(p,t,lim); exit when b='[]';
 select share_save_batch(p,t,(select jsonb_agg(jsonb_build_object('id',x->'id','images',(select coalesce(jsonb_agg(m->'to'),'[]') from jsonb_array_elements(x->'images') m where not skip))) from jsonb_array_elements(b) x),'https://img.test','[{"name":"Surgery","color":"#dc2626","custom":false},{"name":"Cardiology","color":"#dc2626","custom":false}]') into r; end loop; return share_progress(p,t); end $$;
insert into user_systems(user_id,systems) values (u(1),'[{"name":"Cardiology","color":"#123456"}]'),(u(2),'[{"name":"Neuro","color":"#1"},{"name":" cardio  LOGY","color":"#2"},{"name":"  CARDIOLOGY ","color":"#3","iconId":"x"}]');
insert into entries(id,user_id,system,title,notes,images,highlights,pinned,review_count,next_review,last_reviewed,ai_sections,created_at)
 select ('20000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,u(1),'Cardiology','E'||n,'<script>'||n, case when n%3=0 then array[
 'https://nddl.supabase.co/storage/v1/object/public/entry-images/'||u(1)||'/a'||n||'.png','https://img.test/'||u(1)||'/b'||n||'.jpg','https://nddl.supabase.co/storage/v1/object/public/entry-images/'||u(1)||'/c'||n||'.webp'] else '{}' end,
 '[{"start":0,"end":2,"color":"yellow"}]',true,5,now(),now(),'{"keyPoints":{"a":1},"flashcards":[{"front":"q"}],"redFlags":[1]}',now()-n*interval '1 hour' from generate_series(1,300) n;
insert into entry_visualizations(entry_id,user_id,viz_type,source_content_hash,graph_data) select id,user_id,'mind_map','h','{"nodes":[1]}' from entries where system='Cardiology' and title like 'E1%';
insert into flashcards(user_id,question,answer,system,source_entry_id,state,review_count,due_at) select u(1),'Q'||n,'A','Cardiology',('20000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'review',9,now() from generate_series(1,200) n;
insert into entries(user_id,system,title) values(u(2),'  CARDIOLOGY ','E1');
set role service_role;
select mk(u(1),'system','Cardiology',null,true) as c \gset
select (:'c'::jsonb->>'token') as t \gset
select ok('counts 300/200/300', :'c'::jsonb @> '{"entries":300,"cards":200,"images":300}');
select ok('preview signed out: name, samples in order, no private data', share_preview(:'t',null) @> '{"state":"ok","senderName":"Asha","isOwner":false,"samples":["E1","E2","E3","E4","E5"]}' and share_preview(:'t',null)::text !~* 'email|review|00000000-0000');
select ok('no review data in items', not exists(select 1 from shared_items where payload::text ~ 'review|pinned|redFlags'));
select fails('own link', format('select share_save_begin(u(1),%L)',:'t'),'SHARE_OWN');
select fails('unknown link', 'select share_save_begin(u(2),gen_random_uuid())','SHARE_UNAVAILABLE');
-- interrupted save
select share_save_begin(u(2),:'t') as b \gset
select ok('planned 500', :'b'::jsonb @> '{"total":500,"done":0,"new":500}');
select ok('interrupted at 75', run_save(u(2),:'t',25,3)->>'done' = '75');
select ok('begin again plans nothing', share_save_begin(u(2),:'t') @> '{"total":500,"done":75,"new":0}');
-- same batch from two tabs
select share_save_next(u(2),:'t',10) as nx \gset
select share_save_batch(u(2),:'t',(select jsonb_agg(jsonb_build_object('id',x->'id','images',(select coalesce(jsonb_agg(m->'to'),'[]') from jsonb_array_elements(x->'images') m))) from jsonb_array_elements(:'nx') x),'https://img.test','[]') as x1 \gset
select share_save_batch(u(2),:'t',(select jsonb_agg(jsonb_build_object('id',x->'id','images','[]'::jsonb)) from jsonb_array_elements(:'nx') x),'https://img.test','[]') as x2 \gset
select ok('repeated batch changes nothing', :'x1'::jsonb = :'x2'::jsonb and (:'x2'::jsonb->>'done')='85');
-- sender edits and deletes meanwhile
delete from entries where user_id=u(1) and title in ('E200','E201'); update entries set notes='changed' where user_id=u(1) and title='E202';
select ok('images still protected after the sender deleted the note', (select count(*) from image_paths_in_use(array[u(1)||'/a201.png',u(1)||'/c201.webp']))=2);
select ok('finished 500, 300 images, 0 lost', run_save(u(2),:'t',25,50) @> '{"total":500,"done":500,"entries":300,"cards":200,"images":300,"lostImages":0}');
select ok('joined the existing system, exact spelling, none created', (select count(*)=500 from (select system from entries where user_id=u(2) and title like 'E%' and id in (select id from share_save_items) union all select system from flashcards where user_id=u(2)) z where system='  CARDIOLOGY ') and (select jsonb_array_length(systems)=3 from user_systems where user_id=u(2)));
select ok('own same-titled entry untouched', (select count(*)=301 from entries where user_id=u(2)));
select ok('review fields reset, unpinned', not exists(select 1 from entries where user_id=u(2) and (pinned or review_count<>0 or next_review is not null or last_reviewed is not null)) and not exists(select 1 from flashcards where user_id=u(2) and (state<>'new' or review_count<>0 or due_at is not null)));
select ok('order kept', (select string_agg(title,',' order by created_at desc) from (select * from entries where user_id=u(2) and id in (select id from share_save_items) order by created_at desc limit 5) z)='E1,E2,E3,E4,E5');
select ok('every card points at the receiver''s matching entry', (select count(*)=200 from flashcards f join entries e on e.id=f.source_entry_id and e.user_id=u(2) and 'Q'||substr(e.title,2)=f.question where f.user_id=u(2)));
select ok('images: own folder, unique, sender''s order', (select count(distinct i)=300 and bool_and(i like 'https://img.test/'||u(2)||'/%') from entries e,unnest(images) i where user_id=u(2)) and not exists(
 select 1 from share_save_items s join entries e on e.id=s.id, jsonb_array_elements(s.images) with ordinality a(m,n) where e.user_id=u(2) and (e.images[n]<>'https://img.test/'||(m->>'to') or split_part(m->>'from','/',2) <> (array['a','b','c'])[n]||substr(e.title,2)||(array['.png','.jpg','.webp'])[n])));
select ok('diagrams 111, highlights, key points', (select count(*)=111 from entry_visualizations where user_id=u(2)) and not exists(select 1 from entries where user_id=u(2) and id in (select id from share_save_items) and (highlights='[]' or ai_sections->'keyPoints' is null)));
select ok('snapshot kept what the sender later changed', (select notes='<script>202' from entries where user_id=u(2) and title='E202'));
-- same share twice, then a second link with the same notes
select ok('same share twice: nothing new', share_save_begin(u(2),:'t')->>'new'='0');
insert into entries(user_id,system,title) values(u(1),'Cardiology','NEW');
select mk(u(1),'system','Cardiology',null,true)->>'token' as t2 \gset
select ok('later link adds only the new entry', share_save_begin(u(2),:'t2')->>'new'='1');
-- undo
update entries set notes=notes||'!' where user_id=u(2) and title='E10'; update entries set pinned=true where user_id=u(2) and title='E250';
update flashcards set review_count=1 where user_id=u(2) and question='Q20'; update entry_visualizations set graph_data='{"nodes":[2]}' where user_id=u(2) and entry_id=(select id from entries where user_id=u(2) and title='E11' limit 1);
insert into flashcards(user_id,question,answer,source_entry_id) select u(2),'mine','a',id from entries where user_id=u(2) and title='E30';
delete from entries where user_id=u(2) and title='E299';
select share_undo(u(2),:'t') as un \gset
select ok('undo: 294 entries, 199 cards, 6 kept', :'un'::jsonb @> '{"entries":294,"cards":199,"kept":6}');
select ok('undo kept exactly the touched ones', (select string_agg(title,',' order by title) from entries where user_id=u(2) and id in (select id from share_save_items))='E10,E11,E20,E250,E30' and exists(select 1 from entries where user_id=u(2) and title='E1' ) and exists(select 1 from flashcards where question='mine'));
select ok('undo returns only its own images', (select bool_and(v like u(2)||'/%') and count(*)=297 from jsonb_array_elements_text(:'un'::jsonb->'images') v));
select ok('undo leaves the sender alone', (select count(*)=299 from entries where user_id=u(1) and system='Cardiology'));
select ok('can add again after undo', share_save_begin(u(2),:'t')->>'new'='494');
-- system absent, user with no saved systems
select share_save_begin(u(3),:'t') as z \gset
select run_save(u(3),:'t',200,9)->>'done' as d3 \gset
select ok('new user: joins the default Cardiology', :'d3'='500' and (select jsonb_array_length(systems)=2 from user_systems where user_id=u(3)));
insert into entries(user_id,system,title) values(u(1),'My  Weird  System','W'); 
select mk(u(1),'system','My  Weird  System',null,false)->>'token' as t3 \gset
select share_save_begin(u(3),:'t3') as z \gset
select run_save(u(3),:'t3',9,9) as z \gset
select ok('absent system created once, defaults kept', (select systems->2->>'name'='My Weird System' and jsonb_array_length(systems)=3 from user_systems where user_id=u(3)));
select share_undo(u(3),:'t3') as z \gset
select ok('undo removes the empty system it made', (select jsonb_array_length(systems)=2 from user_systems where user_id=u(3)));
-- hostile sender: someone else's image
insert into entries(user_id,system,title,images) values(u(4),'Evil','X',array['https://img.test/'||u(1)||'/a3.png','https://evil.test/x.png','https://img.test/'||u(4)||'/ok.png']);
select mk(u(4),'system','Evil',null,true)->>'token' as t4 \gset
select share_save_begin(u(3),:'t4') as z \gset
select ok('foreign images never copied', (select images->0->>'from' is null and images->1->>'from' is null and images->2->>'from'=u(4)||'/ok.png' from share_save_items where user_id=u(3) and saved_at is null));
select run_save(u(3),:'t4',9,9) as z \gset
select ok('they count as lost', (select cardinality(images)=1 from entries where user_id=u(3) and system='Evil'));
-- cards
select mk(u(1),'cards',null,array(select id from flashcards where user_id=u(1) order by question limit 3)||array(select id from flashcards where user_id=u(2) limit 3),true) as c5 \gset
select ok('selected cards: only the sender''s own', :'c5'::jsonb @> '{"entries":0,"cards":3}');
select fails('empty', $$select mk(u(1),'system','Nope',null,true)$$,'SHARE_EMPTY');
select ok('deck only', mk(u(1),'cards','Cardiology',null,true) @> '{"entries":0,"cards":200,"images":0}');
-- turned off / expired mid-save
select share_save_begin(u(4),:'t') as z \gset
select run_save(u(4),:'t',25,2) as z \gset
select share_turn_off(u(2),:'t') as z \gset
select ok('only the owner can turn it off', share_preview(:'t',null)->>'state'='ok');
select ok('turn off returns images', jsonb_array_length(share_turn_off(u(1),:'t'))=300);
select ok('off', share_preview(:'t',null)='{"state":"off"}');
select fails('save stops when turned off', format('select share_save_next(u(4),%L,5)',:'t'),'SHARE_UNAVAILABLE');
select ok('undo still works afterwards', share_undo(u(4),:'t') @> '{"entries":50}');
select ok('receiver keeps everything', (select count(*)>=300 from entries where user_id=u(3)));
update shared_entries set expires_at=now()-interval '1s' where token=:'t2';
select ok('expired', share_preview(:'t2',null)='{"state":"expired"}');
select fails('expired save', format('select share_save_begin(u(5),%L)',:'t2'),'SHARE_UNAVAILABLE');
select share_turn_off(u(1),null) as z \gset
select ok('expired content erased', not exists(select 1 from shared_items where token=:'t2'));
-- reports
select share_report(u(2),:'t3','other','x'); select share_report(u(2),:'t3','other','x'); select share_report(u(3),:'t3','other','x');
select ok('two reporters: still on', share_preview(:'t3',null)->>'state'='ok');
select share_report(u(4),:'t3','offensive',null);
select ok('three reporters: off', share_preview(:'t3',null)->>'state'='off');
-- unticked notes stay home, and so do the cards made from them
select share_create(u(1),'system','Cardiology',array(select id from entries where user_id=u(1) and title in ('E1','E2')) || array(select id from entries where user_id=u(2) limit 2),null,true) as c6 \gset
select ok('only ticked notes of the sender, their cards and the card without a note', :'c6'::jsonb @> '{"entries":2,"cards":3,"images":0}');
select fails('system without a list', $$select share_create(u(1),'system','Cardiology',null,null,true)$$,'SHARE_BAD_REQUEST');
select ok('an email is never the name', (select bool_and(sender_name is null) from shared_entries where user_id=u(4)));
-- limits
select fails('21st link in a day', $q$do $x$ begin for i in 1..21 loop perform mk(u(1),'cards','Cardiology',null,true); end loop; end $x$ $q$,'SHARE_LIMIT');
-- browsers
reset role; set role authenticated; set request.uid='00000000-0000-4000-8000-000000000002';
select ok('sees no one else''s links', (select count(*)=0 from shared_entries));
select fails('read items','select * from shared_items','permission denied');
select fails('call functions',$$select share_save_begin(u(2),gen_random_uuid())$$,'permission denied');
select fails('call preview',$$select share_preview(gen_random_uuid(),null)$$,'permission denied');
select fails('extend a link',$$update shared_entries set expires_at='2099-01-01' where true$$,'permission denied');
select fails('delete a link',$$delete from shared_entries where true$$,'permission denied');
insert into entries(id,user_id,system,title) values('30000000-0000-4000-8000-000000000001',u(2),'S','Solo');
insert into shared_entries(entry_id,user_id,snapshot) values('30000000-0000-4000-8000-000000000001',u(2),'{"title":"Solo","system":"S","images":[]}') returning token as t6 \gset
select ok('today''s single-entry share still works', (select entry_count=1 and title='Solo' and expires_at>now()+interval '29 days' from shared_entries where token=:'t6'));
update shared_entries set snapshot='{"title":"Solo2","system":"S"}', updated_at=now() where token=:'t6';
set request.uid='00000000-0000-4000-8000-000000000003';
select ok('and opens for others', get_shared_entry(:'t6')->'snapshot'->>'title'='Solo2');
reset role; set role service_role;
select share_save_begin(u(3),:'t6') as z \gset
select ok('single entry saves the new way', run_save(u(3),:'t6',5,2)->>'done'='1');
reset role; delete from auth.users where id=u(3);
select ok('account deletion clears saves', not exists(select 1 from share_saves where user_id=u(3)));
set role anon; select fails('signed-out table read','select * from shared_entries','permission denied');
