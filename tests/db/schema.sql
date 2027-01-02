-- tests/db/schema.sql
--
-- The live project's tables, rules and functions, without any data, for tests on
-- an empty local PostgreSQL. Never run this on Supabase. Read from production on
-- 2 January 2027; later SUPABASE_MIGRATION_*.sql files are applied on top.

-- What Supabase itself provides.
do $$ begin
  create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin
  create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin
  create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;
create schema auth; create schema storage;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, encrypted_password text, created_at timestamptz default now());
create table auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, provider text, identity_data jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create table storage.buckets (id text primary key, name text, public boolean);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema public, auth, storage to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

create sequence public.imported_review_log_id_seq;
create table public.ai_usage_daily (usage_date date default CURRENT_DATE not null, provider text not null, request_count integer default 0 not null, updated_at timestamp with time zone default now() not null);
create table public.entries (id uuid default gen_random_uuid() not null, user_id uuid not null, system text not null, title text not null, topic text default ''::text, notes text default ''::text, difficulty text default 'Medium'::text, images text[] default '{}'::text[], review_count integer default 0, last_reviewed timestamp with time zone, created_at timestamp with time zone default now(), highlights jsonb default '[]'::jsonb, pinned boolean default false, next_review timestamp with time zone, review_interval integer default 1, ease_factor double precision default 2.5, ai_sections jsonb default '{}'::jsonb, ai_generated_at timestamp with time zone, ai_model text, ai_provider text);
create table public.entry_visualizations (id uuid default gen_random_uuid() not null, entry_id uuid not null, user_id uuid not null, viz_type text not null, source_content_hash text not null, extra_context text, graph_data jsonb default '{}'::jsonb not null, ai_provider text, ai_model text, created_at timestamp with time zone default now() not null, updated_at timestamp with time zone default now() not null);
create table public.flashcard_review_log (id uuid default gen_random_uuid() not null, user_id uuid not null, card_id uuid not null, rating text not null, prev_interval_days numeric, new_interval_days numeric, time_spent_seconds numeric, reviewed_at timestamp with time zone default now() not null, undone_at timestamp with time zone);
create table public.flashcards (id uuid default gen_random_uuid() not null, user_id uuid not null, question text not null, answer text not null, created_at timestamp with time zone default now(), system text, state text default 'new'::text not null, due_at timestamp with time zone, interval_days numeric default 0 not null, ease_factor numeric default 2.5 not null, review_count integer default 0 not null, lapse_count integer default 0 not null, last_reviewed_at timestamp with time zone, source_entry_id uuid);
create table public.import_jobs (id uuid default gen_random_uuid() not null, user_id uuid not null, blob_url text not null, original_filename text, archive_bytes bigint, status text default 'pending'::text not null, media_cursor integer default 0, notes_cursor integer default 0, total_notes integer, imported_notes integer default 0, total_cards integer, imported_cards integer default 0, total_media integer, imported_media integer default 0, import_media boolean default true, preserve_hierarchy boolean default true, preserve_tags boolean default true, import_scheduling boolean default false, deck_id uuid, error_message text, error_detail jsonb, created_at timestamp with time zone default now(), updated_at timestamp with time zone default now(), completed_at timestamp with time zone);
create table public.imported_card_favorites (id uuid default gen_random_uuid() not null, user_id uuid not null, imported_card_id uuid not null, favorited_at timestamp with time zone default now() not null);
create table public.imported_cards (id uuid default gen_random_uuid() not null, user_id uuid not null, deck_id uuid not null, note_id uuid not null, anki_card_id bigint, template_ord integer default 0, state text default 'new'::text, due_at timestamp with time zone, interval_days integer default 0, ease_factor real default 2.5, review_count integer default 0, lapse_count integer default 0, last_reviewed_at timestamp with time zone, created_at timestamp with time zone default now(), updated_at timestamp with time zone default now(), flag smallint default 0 not null);
create table public.imported_decks (id uuid default gen_random_uuid() not null, user_id uuid not null, anki_deck_id bigint, parent_id uuid, full_name text not null, display_name text not null, is_root boolean default false, total_cards integer default 0, new_cards integer default 0, due_cards integer default 0, archived boolean default false, last_studied_at timestamp with time zone, created_at timestamp with time zone default now(), updated_at timestamp with time zone default now(), new_cards_per_day integer, max_reviews_per_day integer);
create table public.imported_media (id uuid default gen_random_uuid() not null, user_id uuid not null, root_deck_id uuid not null, anki_filename text not null, content_hash text not null, storage_provider text default 'r2'::text not null, storage_key text not null, content_type text, size_bytes bigint, created_at timestamp with time zone default now());
create table public.imported_models (id uuid default gen_random_uuid() not null, user_id uuid not null, root_deck_id uuid not null, anki_model_id bigint, name text, is_cloze boolean default false, field_names jsonb, templates jsonb, css text, created_at timestamp with time zone default now());
create table public.imported_notes (id uuid default gen_random_uuid() not null, user_id uuid not null, root_deck_id uuid not null, model_id uuid, anki_note_id bigint, anki_guid text, fields jsonb, tags text[], sort_field text, created_at timestamp with time zone default now());
create table public.imported_review_log (id bigint default nextval('imported_review_log_id_seq'::regclass) not null, user_id uuid not null, card_id uuid not null, rating text not null, prev_state text, prev_interval_days integer, new_interval_days integer, next_due_at timestamp with time zone, reviewed_at timestamp with time zone default now(), client_id uuid, undone_at timestamp with time zone);
create table public.practice_tests (id uuid default gen_random_uuid() not null, user_id uuid not null, exam text not null, name text not null, kind text not null, subject text, test_date date not null, out_of integer not null, score integer, created_at timestamp with time zone default now() not null);
create table public.profiles (user_id uuid not null, display_name text, avatar_path text, exam text, exam_other text, exam_date date, college text, year_of_study text, country text, target_specialty text, end_goal text, daily_goal_minutes integer, onboarded_at timestamp with time zone, created_at timestamp with time zone default now() not null, updated_at timestamp with time zone default now() not null);
create table public.review_log (id uuid default gen_random_uuid() not null, user_id uuid not null, entry_id uuid not null, system text not null, rating text not null, reviewed_at timestamp with time zone default now() not null, undone_at timestamp with time zone);
create table public.review_sessions (id uuid default gen_random_uuid() not null, user_id uuid not null, system text, card_count integer not null, target_count integer, duration_seconds integer not null, started_at timestamp with time zone not null, created_at timestamp with time zone default now());
create table public.shared_entries (token uuid default gen_random_uuid() not null, entry_id uuid not null, user_id uuid not null, snapshot jsonb not null, created_at timestamp with time zone default now() not null, updated_at timestamp with time zone default now() not null);
create table public.study_days_off (user_id uuid not null, day date not null, is_off boolean default true not null);
create table public.study_plans (id uuid default gen_random_uuid() not null, user_id uuid not null, plan_date date not null, body text not null, created_at timestamp with time zone default now() not null);
create table public.study_sessions (id uuid default gen_random_uuid() not null, user_id uuid not null, started_at timestamp with time zone not null, duration_seconds integer not null, context text, created_at timestamp with time zone default now());
create table public.study_settings (user_id uuid not null, started_on date, weekdays_off smallint[] default '{}'::smallint[] not null, skipped text[] default '{}'::text[] not null, target real default 0.75 not null, rule_on boolean default true not null, rule_days smallint default 7 not null, boost_until date, cap_day date, cap_notes integer, updated_at timestamp with time zone default now() not null);
create table public.user_systems (id uuid default gen_random_uuid() not null, user_id uuid not null, systems jsonb default '[]'::jsonb not null, updated_at timestamp with time zone default now());

alter table ai_usage_daily add constraint ai_usage_daily_pkey PRIMARY KEY (usage_date, provider);
alter table entries add constraint entries_pkey PRIMARY KEY (id);
alter table entry_visualizations add constraint entry_visualizations_entry_type_unique UNIQUE (entry_id, viz_type);
alter table entry_visualizations add constraint entry_visualizations_pkey PRIMARY KEY (id);
alter table entry_visualizations add constraint entry_visualizations_source_content_hash_check CHECK ((source_content_hash <> ''::text));
alter table entry_visualizations add constraint entry_visualizations_viz_type_check CHECK ((viz_type <> ''::text));
alter table flashcard_review_log add constraint flashcard_review_log_pkey PRIMARY KEY (id);
alter table flashcards add constraint flashcards_pkey PRIMARY KEY (id);
alter table import_jobs add constraint import_jobs_pkey PRIMARY KEY (id);
alter table imported_card_favorites add constraint imported_card_favorites_pkey PRIMARY KEY (id);
alter table imported_card_favorites add constraint imported_card_favorites_user_id_imported_card_id_key UNIQUE (user_id, imported_card_id);
alter table imported_cards add constraint imported_cards_flag_check CHECK (((flag >= 0) AND (flag <= 7)));
alter table imported_cards add constraint imported_cards_pkey PRIMARY KEY (id);
alter table imported_decks add constraint imported_decks_max_reviews_per_day_check CHECK (((max_reviews_per_day IS NULL) OR (max_reviews_per_day >= 0)));
alter table imported_decks add constraint imported_decks_new_cards_per_day_check CHECK (((new_cards_per_day IS NULL) OR (new_cards_per_day >= 0)));
alter table imported_decks add constraint imported_decks_pkey PRIMARY KEY (id);
alter table imported_media add constraint imported_media_pkey PRIMARY KEY (id);
alter table imported_models add constraint imported_models_pkey PRIMARY KEY (id);
alter table imported_notes add constraint imported_notes_pkey PRIMARY KEY (id);
alter table imported_review_log add constraint imported_review_log_client_id_key UNIQUE (client_id);
alter table imported_review_log add constraint imported_review_log_pkey PRIMARY KEY (id);
alter table practice_tests add constraint practice_tests_check CHECK (((score IS NULL) OR ((score >= 0) AND (score <= out_of))));
alter table practice_tests add constraint practice_tests_exam_check CHECK (((char_length(exam) >= 1) AND (char_length(exam) <= 20)));
alter table practice_tests add constraint practice_tests_kind_check CHECK ((kind = ANY (ARRAY['NBME'::text, 'UWSA'::text, 'Free 120'::text, 'CMS'::text, 'Own'::text])));
alter table practice_tests add constraint practice_tests_name_check CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 40)));
alter table practice_tests add constraint practice_tests_out_of_check CHECK (((out_of >= 1) AND (out_of <= 999)));
alter table practice_tests add constraint practice_tests_pkey PRIMARY KEY (id);
alter table practice_tests add constraint practice_tests_subject_check CHECK ((char_length(subject) <= 40));
alter table profiles add constraint profiles_avatar_path_check CHECK ((char_length(avatar_path) <= 200));
alter table profiles add constraint profiles_college_check CHECK ((char_length(college) <= 120));
alter table profiles add constraint profiles_country_check CHECK ((char_length(country) <= 60));
alter table profiles add constraint profiles_daily_goal_minutes_check CHECK (((daily_goal_minutes >= 5) AND (daily_goal_minutes <= 1440)));
alter table profiles add constraint profiles_display_name_check CHECK ((char_length(display_name) <= 80));
alter table profiles add constraint profiles_end_goal_check CHECK ((char_length(end_goal) <= 160));
alter table profiles add constraint profiles_exam_check CHECK ((exam = ANY (ARRAY['step1'::text, 'step2ck'::text, 'step3'::text, 'neetpg'::text, 'inicet'::text, 'plab'::text, 'dental'::text, 'university'::text, 'other'::text])));
alter table profiles add constraint profiles_exam_other_check CHECK ((char_length(exam_other) <= 60));
alter table profiles add constraint profiles_pkey PRIMARY KEY (user_id);
alter table profiles add constraint profiles_target_specialty_check CHECK ((char_length(target_specialty) <= 80));
alter table profiles add constraint profiles_year_of_study_check CHECK ((char_length(year_of_study) <= 40));
alter table review_log add constraint review_log_pkey PRIMARY KEY (id);
alter table review_log add constraint review_log_rating_check CHECK ((rating = ANY (ARRAY['again'::text, 'hard'::text, 'good'::text, 'easy'::text])));
alter table review_sessions add constraint review_sessions_card_count_check CHECK ((card_count > 0));
alter table review_sessions add constraint review_sessions_duration_seconds_check CHECK ((duration_seconds >= 0));
alter table review_sessions add constraint review_sessions_pkey PRIMARY KEY (id);
alter table shared_entries add constraint shared_entries_entry_id_key UNIQUE (entry_id);
alter table shared_entries add constraint shared_entries_pkey PRIMARY KEY (token);
alter table shared_entries add constraint shared_entries_snapshot_size CHECK ((octet_length((snapshot)::text) < 4000000));
alter table study_days_off add constraint study_days_off_pkey PRIMARY KEY (user_id, day);
alter table study_plans add constraint study_plans_body_check CHECK (((char_length(btrim(body)) >= 1) AND (char_length(btrim(body)) <= 80)));
alter table study_plans add constraint study_plans_pkey PRIMARY KEY (id);
alter table study_sessions add constraint study_sessions_duration_seconds_check CHECK ((duration_seconds > 0));
alter table study_sessions add constraint study_sessions_pkey PRIMARY KEY (id);
alter table study_settings add constraint study_settings_cap_notes_check CHECK ((cap_notes >= 0));
alter table study_settings add constraint study_settings_pkey PRIMARY KEY (user_id);
alter table study_settings add constraint study_settings_rule_days_check CHECK ((rule_days = ANY (ARRAY[3, 7, 14])));
alter table study_settings add constraint study_settings_target_check CHECK (((target >= (0.3)::double precision) AND (target <= (1)::double precision)));
alter table user_systems add constraint user_systems_pkey PRIMARY KEY (id);
alter table user_systems add constraint user_systems_user_id_key UNIQUE (user_id);
alter table entries add constraint entries_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table entry_visualizations add constraint entry_visualizations_entry_id_fkey FOREIGN KEY (entry_id) REFERENCES entries(id) ON DELETE CASCADE;
alter table entry_visualizations add constraint entry_visualizations_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table flashcard_review_log add constraint flashcard_review_log_card_id_fkey FOREIGN KEY (card_id) REFERENCES flashcards(id) ON DELETE CASCADE;
alter table flashcards add constraint flashcards_source_entry_id_fkey FOREIGN KEY (source_entry_id) REFERENCES entries(id) ON DELETE SET NULL;
alter table flashcards add constraint flashcards_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table import_jobs add constraint import_jobs_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table imported_card_favorites add constraint imported_card_favorites_imported_card_id_fkey FOREIGN KEY (imported_card_id) REFERENCES imported_cards(id) ON DELETE CASCADE;
alter table imported_card_favorites add constraint imported_card_favorites_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table imported_cards add constraint imported_cards_deck_id_fkey FOREIGN KEY (deck_id) REFERENCES imported_decks(id) ON DELETE CASCADE;
alter table imported_cards add constraint imported_cards_note_id_fkey FOREIGN KEY (note_id) REFERENCES imported_notes(id) ON DELETE CASCADE;
alter table imported_cards add constraint imported_cards_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table imported_decks add constraint imported_decks_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES imported_decks(id) ON DELETE CASCADE;
alter table imported_decks add constraint imported_decks_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table imported_media add constraint imported_media_root_deck_id_fkey FOREIGN KEY (root_deck_id) REFERENCES imported_decks(id) ON DELETE CASCADE;
alter table imported_media add constraint imported_media_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table imported_models add constraint imported_models_root_deck_id_fkey FOREIGN KEY (root_deck_id) REFERENCES imported_decks(id) ON DELETE CASCADE;
alter table imported_models add constraint imported_models_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table imported_notes add constraint imported_notes_model_id_fkey FOREIGN KEY (model_id) REFERENCES imported_models(id) ON DELETE SET NULL;
alter table imported_notes add constraint imported_notes_root_deck_id_fkey FOREIGN KEY (root_deck_id) REFERENCES imported_decks(id) ON DELETE CASCADE;
alter table imported_notes add constraint imported_notes_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table imported_review_log add constraint imported_review_log_card_id_fkey FOREIGN KEY (card_id) REFERENCES imported_cards(id) ON DELETE CASCADE;
alter table imported_review_log add constraint imported_review_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table practice_tests add constraint practice_tests_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table profiles add constraint profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table review_log add constraint review_log_entry_id_fkey FOREIGN KEY (entry_id) REFERENCES entries(id) ON DELETE CASCADE;
alter table review_log add constraint review_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table review_sessions add constraint review_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table shared_entries add constraint shared_entries_entry_id_fkey FOREIGN KEY (entry_id) REFERENCES entries(id) ON DELETE CASCADE;
alter table shared_entries add constraint shared_entries_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table study_days_off add constraint study_days_off_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table study_plans add constraint study_plans_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table study_sessions add constraint study_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table study_settings add constraint study_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table user_systems add constraint user_systems_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX imported_card_favorites_user_idx ON public.imported_card_favorites USING btree (user_id, favorited_at DESC);
CREATE INDEX imported_card_favorites_imported_card_id_idx ON public.imported_card_favorites USING btree (imported_card_id);
CREATE INDEX review_sessions_user_started_idx ON public.review_sessions USING btree (user_id, started_at DESC);
CREATE INDEX entries_next_review_idx ON public.entries USING btree (user_id, next_review);
CREATE INDEX entries_ai_generated_idx ON public.entries USING btree (user_id, ai_generated_at);
CREATE INDEX import_jobs_user_status_idx ON public.import_jobs USING btree (user_id, status);
CREATE INDEX imported_models_deck_idx ON public.imported_models USING btree (root_deck_id);
CREATE INDEX imported_models_user_id_idx ON public.imported_models USING btree (user_id);
CREATE INDEX imported_decks_user_idx ON public.imported_decks USING btree (user_id);
CREATE INDEX imported_decks_parent_idx ON public.imported_decks USING btree (parent_id);
CREATE INDEX imported_notes_deck_idx ON public.imported_notes USING btree (root_deck_id);
CREATE INDEX imported_notes_guid_idx ON public.imported_notes USING btree (root_deck_id, anki_guid);
CREATE INDEX imported_notes_sortfield_idx ON public.imported_notes USING gin (to_tsvector('english'::regconfig, COALESCE(sort_field, ''::text)));
CREATE INDEX imported_notes_model_id_idx ON public.imported_notes USING btree (model_id);
CREATE INDEX imported_notes_user_id_idx ON public.imported_notes USING btree (user_id);
CREATE INDEX imported_cards_deck_state_due_idx ON public.imported_cards USING btree (deck_id, state, due_at);
CREATE INDEX imported_cards_note_idx ON public.imported_cards USING btree (note_id);
CREATE INDEX imported_cards_user_due_idx ON public.imported_cards USING btree (user_id, due_at) WHERE (state <> 'suspended'::text);
CREATE INDEX imported_cards_user_flag_idx ON public.imported_cards USING btree (user_id, flag) WHERE (flag > 0);
CREATE INDEX imported_media_lookup_idx ON public.imported_media USING btree (root_deck_id, anki_filename);
CREATE UNIQUE INDEX imported_media_dedup_idx ON public.imported_media USING btree (root_deck_id, content_hash, anki_filename);
CREATE INDEX imported_media_hash_idx ON public.imported_media USING btree (root_deck_id, content_hash);
CREATE INDEX imported_media_user_id_idx ON public.imported_media USING btree (user_id);
CREATE INDEX imported_review_log_card_idx ON public.imported_review_log USING btree (card_id, reviewed_at DESC);
CREATE INDEX imported_review_log_user_reviewed_idx ON public.imported_review_log USING btree (user_id, reviewed_at DESC);
CREATE INDEX entry_visualizations_user_idx ON public.entry_visualizations USING btree (user_id);
CREATE INDEX practice_tests_user_idx ON public.practice_tests USING btree (user_id, test_date);
CREATE INDEX flashcards_user_idx ON public.flashcards USING btree (user_id, created_at DESC);
CREATE INDEX flashcards_user_system_idx ON public.flashcards USING btree (user_id, system);
CREATE INDEX flashcards_source_entry_idx ON public.flashcards USING btree (source_entry_id);
CREATE INDEX flashcards_user_state_due_idx ON public.flashcards USING btree (user_id, state, due_at);
CREATE INDEX flashcard_review_log_user_reviewed_idx ON public.flashcard_review_log USING btree (user_id, reviewed_at DESC);
CREATE INDEX flashcard_review_log_card_idx ON public.flashcard_review_log USING btree (card_id);
CREATE INDEX review_log_user_reviewed_idx ON public.review_log USING btree (user_id, reviewed_at DESC);
CREATE INDEX review_log_user_system_idx ON public.review_log USING btree (user_id, system, reviewed_at DESC);
CREATE INDEX review_log_entry_id_idx ON public.review_log USING btree (entry_id);
CREATE INDEX study_sessions_user_started_idx ON public.study_sessions USING btree (user_id, started_at DESC);
CREATE INDEX study_plans_user_idx ON public.study_plans USING btree (user_id, plan_date);
CREATE INDEX shared_entries_user_id_idx ON public.shared_entries USING btree (user_id);

do $$ declare t text; begin for t in select tablename from pg_tables where schemaname = 'public' loop execute format('alter table public.%I enable row level security', t); end loop; end $$;

create policy "Users see own entries" on public.entries for SELECT to public using ((auth.uid() = user_id));
create policy "Users insert own entries" on public.entries for INSERT to public with check ((auth.uid() = user_id));
create policy "Users update own entries" on public.entries for UPDATE to public using ((auth.uid() = user_id));
create policy "Users delete own entries" on public.entries for DELETE to public using ((auth.uid() = user_id));
create policy "Users see own cards" on public.flashcards for SELECT to public using ((auth.uid() = user_id));
create policy "Users insert own cards" on public.flashcards for INSERT to public with check ((auth.uid() = user_id));
create policy "Users delete own cards" on public.flashcards for DELETE to public using ((auth.uid() = user_id));
create policy "Users manage own systems" on public.user_systems for ALL to public using ((auth.uid() = user_id));
create policy "Users see own flashcards" on public.flashcards for SELECT to public using ((auth.uid() = user_id));
create policy "Users insert own flashcards" on public.flashcards for INSERT to public with check ((auth.uid() = user_id));
create policy "Users update own flashcards" on public.flashcards for UPDATE to public using ((auth.uid() = user_id));
create policy "Users delete own flashcards" on public.flashcards for DELETE to public using ((auth.uid() = user_id));
create policy "Users see own systems" on public.user_systems for SELECT to public using ((auth.uid() = user_id));
create policy "Users insert own systems" on public.user_systems for INSERT to public with check ((auth.uid() = user_id));
create policy "Users update own systems" on public.user_systems for UPDATE to public using ((auth.uid() = user_id));
create policy "own import jobs select" on public.import_jobs for SELECT to public using ((auth.uid() = user_id));
create policy "own import jobs insert" on public.import_jobs for INSERT to public with check ((auth.uid() = user_id));
create policy "own import jobs update" on public.import_jobs for UPDATE to public using ((auth.uid() = user_id));
create policy "own import jobs delete" on public.import_jobs for DELETE to public using ((auth.uid() = user_id));
create policy "own decks select" on public.imported_decks for SELECT to public using ((auth.uid() = user_id));
create policy "own decks insert" on public.imported_decks for INSERT to public with check ((auth.uid() = user_id));
create policy "own decks update" on public.imported_decks for UPDATE to public using ((auth.uid() = user_id));
create policy "own decks delete" on public.imported_decks for DELETE to public using ((auth.uid() = user_id));
create policy "own models select" on public.imported_models for SELECT to public using ((auth.uid() = user_id));
create policy "own models insert" on public.imported_models for INSERT to public with check ((auth.uid() = user_id));
create policy "own models delete" on public.imported_models for DELETE to public using ((auth.uid() = user_id));
create policy "own notes select" on public.imported_notes for SELECT to public using ((auth.uid() = user_id));
create policy "own notes insert" on public.imported_notes for INSERT to public with check ((auth.uid() = user_id));
create policy "own notes update" on public.imported_notes for UPDATE to public using ((auth.uid() = user_id));
create policy "own notes delete" on public.imported_notes for DELETE to public using ((auth.uid() = user_id));
create policy "own cards select" on public.imported_cards for SELECT to public using ((auth.uid() = user_id));
create policy "own cards insert" on public.imported_cards for INSERT to public with check ((auth.uid() = user_id));
create policy "own cards update" on public.imported_cards for UPDATE to public using ((auth.uid() = user_id));
create policy "own cards delete" on public.imported_cards for DELETE to public using ((auth.uid() = user_id));
create policy "own media select" on public.imported_media for SELECT to public using ((auth.uid() = user_id));
create policy "own media insert" on public.imported_media for INSERT to public with check ((auth.uid() = user_id));
create policy "own media delete" on public.imported_media for DELETE to public using ((auth.uid() = user_id));
create policy "own review log select" on public.imported_review_log for SELECT to public using ((auth.uid() = user_id));
create policy "own review log insert" on public.imported_review_log for INSERT to public with check ((auth.uid() = user_id));
create policy "Users see own study sessions" on public.study_sessions for SELECT to public using ((auth.uid() = user_id));
create policy "Users insert own study sessions" on public.study_sessions for INSERT to public with check ((auth.uid() = user_id));
create policy "Users see own review log" on public.review_log for SELECT to public using ((auth.uid() = user_id));
create policy "Users insert own review log" on public.review_log for INSERT to public with check ((auth.uid() = user_id));
create policy "Users see own imported review log" on public.imported_review_log for SELECT to public using ((auth.uid() = user_id));
create policy "Users insert own imported review log" on public.imported_review_log for INSERT to public with check ((auth.uid() = user_id));
create policy "Users see own favorites" on public.imported_card_favorites for SELECT to public using ((auth.uid() = user_id));
create policy "Users insert own favorites" on public.imported_card_favorites for INSERT to public with check ((auth.uid() = user_id));
create policy "Users delete own favorites" on public.imported_card_favorites for DELETE to public using ((auth.uid() = user_id));
create policy "Users see own review sessions" on public.review_sessions for SELECT to public using ((auth.uid() = user_id));
create policy "Users insert own review sessions" on public.review_sessions for INSERT to public with check ((auth.uid() = user_id));
create policy "Users see own flashcard review log" on public.flashcard_review_log for SELECT to public using ((auth.uid() = user_id));
create policy "Users insert own flashcard review log" on public.flashcard_review_log for INSERT to public with check ((auth.uid() = user_id));
create policy "Users delete own flashcard review log" on public.flashcard_review_log for DELETE to public using ((auth.uid() = user_id));
create policy "Users update own review log" on public.review_log for UPDATE to public using ((auth.uid() = user_id));
create policy "Users update own imported review log" on public.imported_review_log for UPDATE to public using ((auth.uid() = user_id));
create policy "Users update own flashcard review log" on public.flashcard_review_log for UPDATE to public using ((auth.uid() = user_id));
create policy "Users see own visualizations" on public.entry_visualizations for SELECT to public using ((auth.uid() = user_id));
create policy "Users insert own visualizations" on public.entry_visualizations for INSERT to public with check ((auth.uid() = user_id));
create policy "Users update own visualizations" on public.entry_visualizations for UPDATE to public using ((auth.uid() = user_id));
create policy "Users delete own visualizations" on public.entry_visualizations for DELETE to public using ((auth.uid() = user_id));
create policy "Users see own shares" on public.shared_entries for SELECT to public using ((auth.uid() = user_id));
create policy "Users create own shares" on public.shared_entries for INSERT to public with check (((auth.uid() = user_id) AND (EXISTS ( SELECT 1
   FROM entries e
  WHERE ((e.id = shared_entries.entry_id) AND (e.user_id = auth.uid()))))));
create policy "Users update own shares" on public.shared_entries for UPDATE to public using ((auth.uid() = user_id)) with check (((auth.uid() = user_id) AND (EXISTS ( SELECT 1
   FROM entries e
  WHERE ((e.id = shared_entries.entry_id) AND (e.user_id = auth.uid()))))));
create policy "Users delete own shares" on public.shared_entries for DELETE to public using ((auth.uid() = user_id));
create policy "Users see own profile" on public.profiles for SELECT to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users insert own profile" on public.profiles for INSERT to authenticated with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users update own profile" on public.profiles for UPDATE to authenticated using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users delete own profile" on public.profiles for DELETE to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users manage own rows" on public.practice_tests for ALL to authenticated using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users manage own rows" on public.study_plans for ALL to authenticated using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users manage own rows" on public.study_days_off for ALL to authenticated using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users manage own rows" on public.study_settings for ALL to authenticated using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));

CREATE OR REPLACE FUNCTION public.apply_entry_ratings(p_items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  item jsonb;
  v_entry_id uuid;
  v_reviewed_at timestamptz;
begin
  for item in select * from jsonb_array_elements(p_items)
  loop
    v_entry_id := (item->>'item_id')::uuid;
    v_reviewed_at := (item->>'reviewed_at')::timestamptz;

    if coalesce((item->>'is_undo')::boolean, false) then
      update review_log set undone_at = now()
        where id = (item->>'undo_of')::uuid and user_id = auth.uid();
    else
      insert into review_log (id, user_id, entry_id, system, rating, reviewed_at)
      values (
        (item->>'id')::uuid, auth.uid(), v_entry_id,
        item->'log_fields'->>'system', item->>'rating', v_reviewed_at
      )
      on conflict (id) do nothing;
    end if;

    update entries
      set review_count = (item->'new_fields'->>'review_count')::int,
          last_reviewed = (item->'new_fields'->>'last_reviewed')::timestamptz,
          review_interval = (item->'new_fields'->>'review_interval')::int,
          ease_factor = (item->'new_fields'->>'ease_factor')::float8,
          next_review = (item->'new_fields'->>'next_review')::timestamptz
      where id = v_entry_id and user_id = auth.uid()
        and (last_reviewed is null or last_reviewed < v_reviewed_at);
  end loop;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.apply_imported_card_ratings(p_items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  item jsonb;
  v_card_id uuid;
  v_reviewed_at timestamptz;
begin
  for item in select * from jsonb_array_elements(p_items)
  loop
    v_card_id := (item->>'item_id')::uuid;
    v_reviewed_at := (item->>'reviewed_at')::timestamptz;

    if coalesce((item->>'is_undo')::boolean, false) then
      update imported_review_log set undone_at = now()
        where client_id = (item->>'undo_of')::uuid and user_id = auth.uid();
    else
      insert into imported_review_log
        (client_id, user_id, card_id, rating, prev_state, prev_interval_days, new_interval_days, next_due_at, reviewed_at)
      values (
        (item->>'id')::uuid, auth.uid(), v_card_id, item->>'rating',
        item->'log_fields'->>'prev_state',
        (item->'log_fields'->>'prev_interval_days')::int,
        (item->'log_fields'->>'new_interval_days')::int,
        (item->'log_fields'->>'next_due_at')::timestamptz,
        v_reviewed_at
      )
      on conflict (client_id) do nothing;
    end if;

    update imported_cards
      set state = item->'new_fields'->>'state',
          due_at = (item->'new_fields'->>'due_at')::timestamptz,
          interval_days = (item->'new_fields'->>'interval_days')::int,
          ease_factor = (item->'new_fields'->>'ease_factor')::real,
          review_count = (item->'new_fields'->>'review_count')::int,
          lapse_count = (item->'new_fields'->>'lapse_count')::int,
          last_reviewed_at = v_reviewed_at
      where id = v_card_id and user_id = auth.uid()
        and (last_reviewed_at is null or last_reviewed_at < v_reviewed_at);
  end loop;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.apply_own_card_ratings(p_items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  item jsonb;
  v_card_id uuid;
  v_reviewed_at timestamptz;
begin
  for item in select * from jsonb_array_elements(p_items)
  loop
    v_card_id := (item->>'item_id')::uuid;
    v_reviewed_at := (item->>'reviewed_at')::timestamptz;

    if coalesce((item->>'is_undo')::boolean, false) then
      update flashcard_review_log set undone_at = now()
        where id = (item->>'undo_of')::uuid and user_id = auth.uid();
    else
      insert into flashcard_review_log
        (id, user_id, card_id, rating, prev_interval_days, new_interval_days, time_spent_seconds, reviewed_at)
      values (
        (item->>'id')::uuid, auth.uid(), v_card_id, item->>'rating',
        (item->'log_fields'->>'prev_interval_days')::numeric,
        (item->'log_fields'->>'new_interval_days')::numeric,
        (item->'log_fields'->>'time_spent_seconds')::numeric,
        v_reviewed_at
      )
      on conflict (id) do nothing;
    end if;

    update flashcards
      set state = item->'new_fields'->>'state',
          due_at = (item->'new_fields'->>'due_at')::timestamptz,
          interval_days = (item->'new_fields'->>'interval_days')::numeric,
          ease_factor = (item->'new_fields'->>'ease_factor')::numeric,
          review_count = (item->'new_fields'->>'review_count')::int,
          lapse_count = (item->'new_fields'->>'lapse_count')::int,
          last_reviewed_at = v_reviewed_at
      where id = v_card_id and user_id = auth.uid()
        and (last_reviewed_at is null or last_reviewed_at < v_reviewed_at);
  end loop;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.exam_road(p_tz text DEFAULT 'UTC'::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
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
$function$
;
CREATE OR REPLACE FUNCTION public.get_shared_entry(p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r public.shared_entries;
begin
  if auth.uid() is null then
    return null;
  end if;
  select * into r from public.shared_entries where token = p_token;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'snapshot', r.snapshot,
    'isOwner', r.user_id = auth.uid(),
    'entryId', case when r.user_id = auth.uid() then r.entry_id end
  );
end;
$function$
;
CREATE OR REPLACE FUNCTION public.increment_ai_usage(p_provider text)
 RETURNS integer
 LANGUAGE sql
 SET search_path TO 'public', 'pg_temp'
AS $function$
  insert into public.ai_usage_daily (usage_date, provider, request_count, updated_at)
  values (current_date, p_provider, 1, now())
  on conflict (usage_date, provider)
  do update set request_count = ai_usage_daily.request_count + 1, updated_at = now()
  returning request_count;
$function$
;
CREATE OR REPLACE FUNCTION public.profile_activity(p_tz text DEFAULT 'UTC'::text)
 RETURNS TABLE(day date, study_seconds bigint, ratings bigint, entry_ratings bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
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
$function$
;
revoke all on function public.get_shared_entry(uuid) from public, anon;
