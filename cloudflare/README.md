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
   `MedBook images: ready (version 3)`.
   On a small screen the **Add binding** button can sit below the edge of the
   box: zoom the page out. The example code shown there isn't needed.

To update it later, repeat steps 2 and 4. The binding stays.

The address also says how long storage took to answer. Under about 100 ms is
fine; several hundred means the bucket is far from the user.

Don't turn on the bucket's own public access (r2.dev or a custom domain): that
would also expose imported deck media.

Imported deck images (version 3) go through the same Worker, but only to the
signed-in person who owns the deck. The app keeps up to 500 of them on the
device. If the Worker is older, or down, they load from the signed links the
server makes, as before.

## Roll back

1. Vercel → Settings → Environment Variables → delete `REACT_APP_IMAGE_BASE_URL`.
2. Deployments → latest production deployment → ⋯ → **Redeploy**.

Images saved in Supabase then load from Supabase again. Images uploaded while
this was on stay in R2 and keep working, so **keep the Worker running**.
Nothing in the database has to change either way.

## Good to know

- Entries keep the address each image was saved with. `src/lib/imageUrl.js`
  works out the R2 address from it when an image is shown, and tries the saved
  Supabase address once if R2 fails.
- Free limits: 100,000 Worker requests a day, 10 GB stored, 10 million reads a
  month. Past the daily limit images fall back to Supabase until midnight UTC.
- Images uploaded by an old, still open version of the app go to Supabase and
  show by the fallback. Press **Start** on `/owner/images` to copy them over.
