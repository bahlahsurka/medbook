-- Supabase advisor fixes (written by the overnight bug sweep, NOT yet run).
-- Safe to run more than once. Run it in the Supabase SQL editor when convenient.

-- 1. Security advisor "function_search_path_mutable": pin search_path on the
--    three rating RPCs (all SECURITY INVOKER; tables they use live in public).
alter function public.apply_entry_ratings(p_items jsonb)         set search_path = public;
alter function public.apply_imported_card_ratings(p_items jsonb) set search_path = public;
alter function public.apply_own_card_ratings(p_items jsonb)      set search_path = public;

-- 2. Performance advisor "unindexed_foreign_keys": cover the 7 foreign keys.
create index if not exists imported_card_favorites_imported_card_id_idx on public.imported_card_favorites (imported_card_id);
create index if not exists imported_media_user_id_idx  on public.imported_media  (user_id);
create index if not exists imported_models_user_id_idx on public.imported_models (user_id);
create index if not exists imported_notes_model_id_idx on public.imported_notes  (model_id);
create index if not exists imported_notes_user_id_idx  on public.imported_notes  (user_id);
create index if not exists review_log_entry_id_idx     on public.review_log      (entry_id);
create index if not exists shared_entries_user_id_idx  on public.shared_entries  (user_id);
