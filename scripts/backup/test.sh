#!/usr/bin/env bash
# Backs up a made-up database, restores it twice (into an empty PostgreSQL and
# into what a new Supabase project looks like) and compares. Needs a local
# server reachable through PG*, as a superuser. Never touches production.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=scripts/backup/db.sh; tmp=$(mktemp -d); export BACKUP_PASSPHRASE=only-for-this-test-0123456789
names=(bk_source bk_plain bk_supabase)
clean() { for n in "${names[@]}"; do dropdb --if-exists "$n" 2>/dev/null; done; }
trap 'clean; rm -rf "$tmp"' EXIT
fail() { echo "FAILED: $1"; exit 1; }
clean; for n in "${names[@]}"; do createdb "$n"; done
psql -qX -v ON_ERROR_STOP=1 bk_source -f tests/db/schema.sql
psql -qX -v ON_ERROR_STOP=1 bk_source <<'S'
insert into auth.users (id, email) select ('00000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'person' || i || '@example.com' from generate_series(1, 3) i;
insert into auth.identities (user_id, provider) select id, 'email' from auth.users;
insert into entries (user_id, system, title, notes, images) select u.id, 'Renal', 'Note ' || i, E'Tab\tquote '' é 🫀\nline', array['https://x/a.png', 'https://x/b.png'] from auth.users u, generate_series(1, 500) i;
insert into flashcards (user_id, question, answer, source_entry_id) select user_id, title, 'A', id from entries;
insert into shared_entries (entry_id, user_id, snapshot) select id, user_id, '{"title":"x"}' from entries limit 5;
S
export PGDATABASE=bk_source
$db counts > "$tmp/before"; $db dump "$tmp/a.gpg"; cp "$tmp/before" "$tmp/after"
grep -q 'person1@example.com' "$tmp/a.gpg" && fail 'the dump is readable'
BACKUP_PASSPHRASE=the-wrong-passphrase-0123456789 PGDATABASE=bk_plain $db restore "$tmp/a.gpg" && fail 'a wrong passphrase was accepted'
$db restore "$tmp/a.gpg" && fail 'it restored over a database in use'
PGDATABASE=bk_plain $db restore "$tmp/a.gpg"; PGDATABASE=bk_plain $db compare "$tmp/before" "$tmp/after"
# What a new Supabase project already has: auth and storage, no MedBook tables.
pg_dump -s -n auth -n storage bk_source | grep -v '^CREATE POLICY' | psql -qX -v ON_ERROR_STOP=1 bk_supabase >/dev/null
PGDATABASE=bk_supabase $db restore "$tmp/a.gpg"; PGDATABASE=bk_supabase $db compare "$tmp/before" "$tmp/after"
sum="select md5(string_agg(e::text, '|' order by id)) from entries e"
for n in bk_plain bk_supabase; do [ "$(psql -qAtX bk_source -c "$sum")" = "$(psql -qAtX "$n" -c "$sum")" ] || fail "the notes differ in $n"; done
[ "$(psql -qAtX bk_supabase -c "select count(*) from pg_policies where schemaname='public'")" = "$(psql -qAtX bk_source -c "select count(*) from pg_policies where schemaname='public'")" ] || fail 'access rules were lost'
psql -qX bk_plain -c 'delete from entries where title = '"'Note 7'"
PGDATABASE=bk_plain $db compare "$tmp/before" "$tmp/after" && fail 'missing notes were not noticed'
# The read-only login, exactly as the SQL file makes it.
sed 's/:= .PUT-A-LONG-PASSWORD-HERE./:= '"'0123456789012345678901234567890'"'/' SUPABASE_BACKUP_USER.sql | psql -qX -v ON_ERROR_STOP=1 bk_source
PGPASSWORD=0123456789012345678901234567890 PGUSER=backup_reader $db dump "$tmp/b.gpg"
PGPASSWORD=0123456789012345678901234567890 psql -qX bk_source -U backup_reader -c 'set default_transaction_read_only = off; delete from entries' 2>/dev/null && fail 'the backup login can delete'
psql -qX bk_source -c 'drop owned by backup_reader; drop role backup_reader'
echo "Backup and restore: all checks passed."
