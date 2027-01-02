-- SUPABASE_MIGRATION_IMAGE_TRASH.sql
--
-- Deleting a note no longer deletes its images. They are marked as trash here
-- and removed after 30 days, and only if nothing uses them by then.
-- Until this has run, the app simply keeps every image.
--
-- Safe to run more than once. It deletes no data and no images.
begin;

create table if not exists public.image_trash (
  path       text primary key,  -- <user id>/<file name>, the same in Supabase and R2
  user_id    uuid not null references auth.users(id) on delete cascade,
  trashed_at timestamptz not null default now()
);
create index if not exists image_trash_user on public.image_trash (user_id, trashed_at);

-- No policies on purpose: only the server can read or write it.
alter table public.image_trash enable row level security;
revoke all on public.image_trash from anon, authenticated;

-- Of these images, the ones anything still uses, for ANY user: notes (images,
-- text and AI sections), shared copies, saved diagrams, system covers and cards.
create or replace function public.image_paths_in_use(p_paths text[])
returns setof text language sql stable security definer set search_path = '' as $$
  select p from unnest(p_paths) p
  where exists (select 1 from public.entries e
      where strpos(array_to_string(e.images, ' '), p) > 0
         or strpos(coalesce(e.notes, ''), p) > 0 or strpos(coalesce(e.ai_sections::text, ''), p) > 0)
    or exists (select 1 from public.shared_entries s where strpos(s.snapshot::text, p) > 0)
    or exists (select 1 from public.entry_visualizations v where strpos(v.graph_data::text, p) > 0)
    or exists (select 1 from public.user_systems u where strpos(u.systems::text, p) > 0)
    or exists (select 1 from public.flashcards f where strpos(coalesce(f.question, '') || ' ' || coalesce(f.answer, ''), p) > 0)
$$;
revoke all on function public.image_paths_in_use(text[]) from public, anon, authenticated;
grant execute on function public.image_paths_in_use(text[]) to service_role;

-- Phones and tabs still running a version from before 23 December 2026 delete
-- image files directly, without checking other notes. Nothing in today's app
-- needs this permission.
drop policy if exists "User image delete" on storage.objects;

commit;
notify pgrst, 'reload schema';
