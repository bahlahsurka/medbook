#!/usr/bin/env bash
# The database half of the backup. Connects with the usual PG* variables.
#   db.sh counts                          rows per table, on standard output
#   db.sh dump <file.gpg>                 full dump, compressed and encrypted
#   db.sh restore <file.gpg>              into an EMPTY database or new Supabase project
#   db.sh compare <before> <after>        the connected database against counts taken
#                                         just before and just after the dump
# The action's logs are public, so no row, count or quoted value is ever printed.
set -euo pipefail
umask 077
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
say() { echo "$*"; }
# Error lines without their details: those can hold a person's data.
scrub() { grep -E '(error|ERROR|FATAL)' "$1" | grep -vE 'CONTEXT|DETAIL' | sed -E "s/\"[^\"]*\"/\"…\"/g; s/'[^']*'/'…'/g; s/\([^)]*\)/(…)/g" | cut -c1-200 | sort | uniq -c | head -20 || true; }
quiet() { "$@" 2>"$work/err" || { scrub "$work/err"; return 1; }; }
secret() { gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 3 "$@" 3<<<"$BACKUP_PASSPHRASE"; }
sql() { psql -X -v ON_ERROR_STOP=1 -qAt "$@"; }

SCHEMAS=(--schema=public --schema=auth --schema=storage --schema=supabase_migrations)

case "${1:-}" in
  counts)
    quiet sql -F ' ' -c "select format('%I.%I', schemaname, tablename), (xpath('/row/c/text()', query_to_xml(format('select count(*) c from %I.%I', schemaname, tablename), false, true, '')))[1]
      from pg_tables where schemaname = 'public' or (schemaname, tablename) in (('auth','users'), ('auth','identities')) order by 1" ;;

  dump)
    [ "${#BACKUP_PASSPHRASE}" -ge 20 ] || { say "BACKUP_PASSPHRASE must have 20 or more characters."; exit 1; }
    quiet pg_dump --format=custom --compress=9 --no-password "${SCHEMAS[@]}" --file="$work/db.dump"
    quiet secret --symmetric --cipher-algo AES256 --s2k-digest-algo SHA512 --s2k-count 65011712 --compress-algo none --output "$2" "$work/db.dump"
    say "Database dumped and encrypted." ;;

  restore)
    used=$(quiet sql -c "select coalesce((xpath('/row/c/text()', query_to_xml('select count(*) c from auth.users', false, true, '')))[1]::text, '0')
      from pg_tables where schemaname = 'auth' and tablename = 'users'
      union all select '1' from pg_tables where schemaname = 'public' and tablename = 'entries'" | awk '{n+=$1} END{print n+0}')
    [ "$used" = 0 ] || { say "Stopped: this database already has MedBook's tables or accounts. Restore only into a new, empty project."; exit 1; }
    quiet secret --decrypt --output "$work/db.dump" "$2" || { say "Could not decrypt: is BACKUP_PASSPHRASE the one this backup was made with?"; exit 1; }
    d="$work/db.dump"
    if [ "$(quiet sql -c "select count(*) from pg_namespace where nspname = 'auth'")" = 1 ]; then
      # A new Supabase project: sign-in accounts first, then MedBook's own tables.
      for t in users identities; do quiet pg_restore --dbname="$PGDATABASE" --no-owner --data-only --exit-on-error --schema=auth --table="$t" "$d"; done
      pg_restore --list --schema=public "$d" | grep -vE ' (SCHEMA|DEFAULT ACL) ' > "$work/list"
      quiet pg_restore --dbname="$PGDATABASE" --no-owner --exit-on-error --schema=public --use-list="$work/list" "$d"
    else
      # A plain PostgreSQL, for the test. Supabase's own roles are only named here.
      for r in anon authenticated service_role authenticator dashboard_user supabase_auth_admin supabase_storage_admin supabase_admin; do
        quiet sql -c "do \$\$ begin create role $r nologin; exception when duplicate_object then null; end \$\$"
      done
      pg_restore --list "$d" | grep -vE ' (SCHEMA - public|DEFAULT ACL) ' > "$work/list"
      # Supabase's inner machinery may miss an extension here. "compare" decides.
      pg_restore --dbname="$PGDATABASE" --no-owner --no-privileges --use-list="$work/list" "$d" 2>"$work/err" || { say "Some statements were skipped:"; scrub "$work/err"; }
    fi
    say "Restored." ;;

  compare)
    "$0" counts > "$work/now"
    # People keep studying during the dump, so a count may lie between the two.
    awk 'FILENAME==ARGV[1]{a[$1]=$2;next} FILENAME==ARGV[2]{b[$1]=$2;next} {n[$1]=$2}
      END{for(t in a){if(!(t in b))continue; k++; lo=a[t]<b[t]?a[t]:b[t]; hi=a[t]>b[t]?a[t]:b[t];
        if(!(t in n)){print "Missing table: " t; bad=1} else if(n[t]+0<lo+0||n[t]+0>hi+0){print "Different number of rows: " t; bad=1}}
      if(!k){print "Nothing to compare"; bad=1} if(!bad)print "All " k " tables have the right number of rows."; exit bad}' "$2" "$3" "$work/now" ;;

  *) say "Use: db.sh counts | dump <file> | restore <file> | compare <before> <after>"; exit 2 ;;
esac
