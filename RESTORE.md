# Backups: setting up and restoring

Every Sunday at 01:23 UTC, GitHub copies the whole database (notes, cards, review history and sign-in accounts) and all new note images to a private Cloudflare bucket.

- The database copy is encrypted. The last 8 are kept.
- Every copy is tested straight away: it is downloaded again, restored into an empty database on GitHub's machine, and the number of rows in each table is compared.
- Images are only ever added. An image you delete in the app stays in the backup.
- Not included: imported Anki images (import the deck again), profile photos, and Supabase's own logs.

**Back up now:** GitHub → your repository → **Actions** → **Backup** → **Run workflow** → green **Run workflow** button. A green tick means the copy is stored and tested.

**If it fails,** GitHub opens an issue assigned to you and emails you. Check that GitHub → your photo → **Settings** → **Notifications** → **Participating** has **Email** ticked. GitHub also pauses weekly jobs when a repository has had no changes for 60 days. It emails you first, and one click on **Enable workflow** turns it back on.

## Setting up, once

### 1. The backup bucket (Cloudflare)
1. Cloudflare dashboard → **R2** → **Create bucket** → name it exactly `medbook-backup` → **Create**. Don't turn on public access.
2. **R2** → **Manage API tokens** → **Create API token**, twice:

| Token | Permission | Bucket |
| --- | --- | --- |
| Backup | **Object Read & Write** | only `medbook-backup` |
| App, read only | **Object Read only** | only the bucket the app uses now |

Each token shows an **Access Key ID** and a **Secret Access Key**, once. Copy them straight into GitHub (step 3).

### 2. The read-only database login (Supabase)
1. Make up a password of 30 or more letters and numbers.
2. Supabase → **SQL Editor** → **New query** → paste `SUPABASE_BACKUP_USER.sql`, put your password in place of `PUT-A-LONG-PASSWORD-HERE`, and press **Run**.

This login can read everything and change nothing.

### 3. The secrets (GitHub)
Your repository → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**. Add these nine:

| Name | Where to find it |
| --- | --- |
| `R2_ACCOUNT_ID` | Cloudflare → **R2** → **Account ID** on the right |
| `APP_R2_BUCKET` | Cloudflare → **R2** → the name of the bucket the app uses now |
| `APP_R2_ACCESS_KEY_ID` | the read-only token |
| `APP_R2_SECRET_ACCESS_KEY` | the read-only token |
| `BACKUP_R2_ACCESS_KEY_ID` | the backup token |
| `BACKUP_R2_SECRET_ACCESS_KEY` | the backup token |
| `BACKUP_DB_HOST` | Supabase → **Connect** → **Session pooler** → the part between `@` and `:5432`, ending in `pooler.supabase.com` |
| `BACKUP_DB_PASSWORD` | the password from step 2 |
| `BACKUP_PASSPHRASE` | make up another one, 30 or more characters |

**Keep `BACKUP_PASSPHRASE` somewhere outside GitHub too,** such as a password manager. GitHub never shows a secret again, and without it no backup can be opened by anyone.

Then press **Run workflow** once, as above.

## Restoring

### A few notes or cards were lost
Don't restore everything. Ask Claude: "Get these notes back from the backup of <date>", and say which ones. The live data stays as it is.

### Images are missing
`/owner/image-health` in the app shows which notes are affected.
1. Cloudflare → **R2** → **Manage API tokens** → make a token with **Object Read & Write** for the app's bucket.
2. Save it in GitHub as `RESTORE_R2_ACCESS_KEY_ID` and `RESTORE_R2_SECRET_ACCESS_KEY`.
3. **Actions** → **Restore** → **Run workflow** → **images**. It puts back only files that are missing and overwrites nothing.
4. Delete that token and both secrets.

### The whole database is gone
This fills a **new, empty** Supabase project. It refuses to run on one that already has accounts or MedBook's tables, so it can't damage the live one.
1. Supabase → **New project**. Keep its database password.
2. In GitHub, add `RESTORE_DB_HOST` (new project → **Connect** → **Session pooler**, as above), `RESTORE_DB_USER` (the same line, the part that looks like `postgres.abcdefgh`) and `RESTORE_DB_PASSWORD`.
3. **Actions** → **Restore** → **Run workflow** → **database**. Leave the file name empty for the newest copy.
4. New project → **SQL Editor** → run `SUPABASE_MIGRATION_PROFILES.sql`. It only adds what is missing, here the place for profile photos.
5. Older notes name their images by the old project's address. Run this, with the old project's ID and the image address (`REACT_APP_IMAGE_BASE_URL` in Vercel) filled in:
   ```sql
   update public.entries set images = array(
     select replace(u, 'https://OLD-PROJECT-ID.supabase.co/storage/v1/object/public/entry-images/', 'IMAGE-ADDRESS/')
     from unnest(images) with ordinality x(u, n) order by n)
   where images::text like '%supabase.co%';
   ```
6. Vercel → the project → **Settings** → **Environment Variables**: change `REACT_APP_SUPABASE_URL`, `REACT_APP_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` to the new project's values, then **Deployments** → **Redeploy**.
7. The image Worker also names the old project: add the variable `SUPABASE_URL` in Cloudflare → **Workers** → the Worker → **Settings**.
8. Set up Google sign-in again in the new project. Email passwords keep working.

Until the new address is in Vercel, the app still uses the old project, so there is no hurry between these steps.

## Testing it on a computer
`scripts/backup/test.sh` backs up a made-up database, restores it twice and compares everything. It needs a local PostgreSQL and never touches the live one.
