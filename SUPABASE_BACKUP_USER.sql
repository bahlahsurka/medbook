-- SUPABASE_BACKUP_USER.sql
--
-- A database login for the weekly backup. It can read everything, including
-- sign-in accounts, and change nothing.
--
-- Before you run it, put your own long password (letters and numbers, 30 or
-- more) between the quotes below. Save the same password in GitHub as
-- BACKUP_DB_PASSWORD. Don't save this file with the password in it.
-- Run it again with a new password to replace a lost one.
do $$
declare new_password text := 'PUT-A-LONG-PASSWORD-HERE';
begin
  if length(new_password) < 30 or new_password like 'PUT-A-%' then
    raise exception 'First replace PUT-A-LONG-PASSWORD-HERE with your own password of 30 or more characters.';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'backup_reader') then
    create role backup_reader login bypassrls connection limit 5;
  end if;
  execute format('alter role backup_reader password %L', new_password);
end $$;
grant pg_read_all_data to backup_reader;
alter role backup_reader set default_transaction_read_only = on;
