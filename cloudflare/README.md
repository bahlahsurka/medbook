# Entry images on R2

New entry images are saved in the private R2 bucket, and all entry images are
shown from there. Both go through a small Cloudflare Worker
(`entry-images-worker.js`), which runs in the city nearest the user. If saving
through it fails, MedBook's own server saves the image instead. One setting
turns this on:

| Setting (Vercel) | Value |
|---|---|
| `REACT_APP_IMAGE_BASE_URL` | the Worker's address, e.g. `https://medbook-images.<account>.workers.dev` |

It takes effect at the next deployment. Without it the app shows and saves
images in Supabase, as before.

## Set up the Worker (once)

1. Cloudflare dashboard → **Workers & Pages** → **Create application** →
   the "Hello World" starter → name it `medbook-images` → **Deploy**.
2. **Edit code**: replace everything with `entry-images-worker.js` → **Deploy**.
3. The Worker's **Bindings** → **Add binding** → **R2 bucket**. Variable name
   `MEDIA`, bucket: the one in Vercel's `R2_BUCKET_NAME` → **Deploy**.
4. Open the Worker's address. It should say
   `MedBook images: ready (version 2)`.
   On a small screen the **Add binding** button can sit below the edge of the
   box: zoom the page out. The example code shown there isn't needed.

To update it later, repeat steps 2 and 4. The binding stays.

The address also says how long storage took to answer. Under about 100 ms is
fine; several hundred means the bucket is far from the user.

Don't turn on the bucket's own public access (r2.dev or a custom domain): that
would also expose imported deck media.

## Roll back

1. Vercel → Settings → Environment Variables → delete `REACT_APP_IMAGE_BASE_URL`.
2. Deployments → latest production deployment → ⋯ → **Redeploy**.

Images saved in Supabase then load from Supabase again. Images uploaded while
this was on keep their R2 address and keep working, so **keep the Worker running**.
Nothing in the database has to change either way.

## Good to know

- Entries keep the address each image was saved with. `src/lib/imageUrl.js`
  works out the R2 address from it when an image is shown, and tries the saved
  Supabase address once if R2 fails.
- Free limits: 100,000 Worker requests a day, 10 GB stored, 10 million reads a
  month. Past the daily limit images fall back to Supabase until midnight UTC.
- **Nightly backup:** once a day (19:00 to 20:00 UTC) photos missing on one side
  are added from the other, so R2 and Supabase both hold every photo. It only
  adds, never overwrites or deletes. It needs `CRON_SECRET` in Vercel (any 30 or
  so random letters and numbers) and stops at 900 MB, because Supabase's free
  plan holds 1 GB. Results: Vercel → Logs, search `nightly-backup`.
- Images uploaded by an old, still open version of the app go to Supabase and
  show by the fallback until the next backup.
