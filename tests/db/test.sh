#!/usr/bin/env bash
# The database rules on an empty local PostgreSQL (reached through PG*, as a
# superuser): who sees what, ratings, and the My Profile numbers.
set -euo pipefail
cd "$(dirname "$0")/../.."
trap 'dropdb --if-exists mb_rules 2>/dev/null' EXIT
dropdb --if-exists mb_rules 2>/dev/null; createdb mb_rules
export PGDATABASE=mb_rules PGOPTIONS='-c client_min_messages=warning'
run() { psql -qX -v ON_ERROR_STOP=1 "$@" >/dev/null; }
run -f tests/db/schema.sql
# Changes that come after the schema was read, twice: they must be safe to repeat.
for f in SUPABASE_MIGRATION_IMAGE_TRASH.sql SUPABASE_MIGRATION_SHARING.sql SUPABASE_MIGRATION_RECALL_QUIZ.sql; do run -f "$f"; run -f "$f"; done
for t in tests/db/*.test.sql; do run -f "$t"; echo "passed: $t"; done
