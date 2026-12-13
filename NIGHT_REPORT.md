# Night report

Overnight run: bug sweep, landing SEO, and screen redesigns. Every PR is based on `master` and none is merged.

## Merge order

1. #133 Phase 1: bug sweep. Independent; touches 3 small files.
2. #134 Phase 2: landing SEO. Independent of #133. It changes `vercel.json`, `sw.js` and the build script.
3. Phase 3 screen PRs, in this order (each is based on `master` on its own):
   - #136 3.1 Entry page (read + edit): done, redone after your feedback
   - #140 Visual Learning redesign (extra, from your feedback): done; stacked on #136
   - #137 3.2 Systems overview + System page: done
   - #138 3.3 System Review: done
   - #139 3.4 Add Entry + Quick Add: done
   - #141 3.5 Imported Decks + Favorites: done
   - #142 3.6 Global search: done
   - #143 3.7 Insights: done
   - #144 3.8 Manage systems: done
   - #145 3.9 Sign-in and onboarding: done
   - #146 Google sign-in shows MedBook's site instead of the Supabase domain (follow-up; stacked on #145, needs a Vercel env var and a Google Cloud origin, see the PR)

**Merge notes:**
- Every PR touches a separate set of files, so they can merge in any order without conflicts. The one exception is #140, which is stacked on #136 (it contains #136's commits): merge #136 first, or merge #140 alone to get both.
- Every PR was green on Vercel when opened.

**You must do:** run `SUPABASE_MIGRATION_ADVISOR_FIXES.sql` (from #133) in the Supabase SQL editor whenever convenient. It is optional and idempotent.

## Decisions made on your behalf (from the Step 0 defaults)

- Canonical domain: `https://medbook-six.vercel.app`, kept in the same constant as the app name.
- "My Cards" means `FlashCards.js` and is left alone. Imported Decks screens are in scope.
- Earlier design rules still hold:
  - no grid views;
  - the system hero photo backdrop is unchanged;
  - the review image columns are unchanged;
  - rounded shapes, with rounded rectangles for tall tiles;
  - one rating strip;
  - visible motion.
- Screenshots live on this branch under `docs/night-run/`. This branch is for reading only and is not meant to be merged.
- Click-throughs and screenshots use a local fake backend with demo data. Bugs that only show with real data could be missed.
- Shared-entry links (`/s/:token`) are `noindex`.
- Tablet screenshots are 800×1280 (Galaxy Tab S9 FE+ portrait). Phone is 390×844 and laptop is 1440×900.

## Phase 1 — Bug sweep (done)

- **PR:** #133 https://github.com/bahlahsurka/medbook/pull/133
- **Preview:** https://medbook-kvozyotst-bahlah-s-projects.vercel.app

**Sources checked:**
- Vercel runtime errors for the last 14 days (48 error groups, all from the AI routes).
- Supabase edge, Postgres, PostgREST and auth logs, plus the security and performance advisors.
- The build, which has no warnings.
- The Jest suite.
- A scripted console-error click-through: dashboard → system → entry → review (incl. a rating) → flashcards → imported decks → imported study → insights → search, plus landing, sign-in and forgot-password. It ran at 390, 800×1280 and 1440, in light and dark, and found **0 console errors or warnings**.

**Fixed:**
1. **Key Points thrown away when one section was junk.**
   - Seen twice on 12 Dec as `Section at index N is malformed`. One of those requests ended with no AI provider serving it.
   - A stray null or string in `sections` is now dropped; real sections are still validated strictly.
   - Two new tests cover it.
2. **406 for users with no `user_systems` row.** `loadSystems` now uses `.maybeSingle()`, with the same fallback.
3. **Migration SQL written but NOT run:** `SUPABASE_MIGRATION_ADVISOR_FIXES.sql`. It pins `search_path` on the 3 rating RPCs and adds 7 missing foreign-key indexes.

**Found, not fixed:**
- **Mistral 402 "You need a subscription to access this API"** on every call since at least 1 Dec.
  - The Mistral account has no billing, so the real fallback chain is Groq → Gemini.
  - **You:** add billing to Mistral, or tell me to drop it from the chain.
  - Note: the code order is Groq → Mistral → Gemini, not the Groq → Gemini → Mistral in your brief. I left the order unchanged.
- **Gemini sometimes times out because Groq used most of the 55 s budget** on retries. About 6 requests in 14 days ended with no provider serving them.
  - The fix is to re-tune `RESERVE_AFTER_MS` in `aiRouter.js`, and with Mistral dead, giving Gemini more time would help.
  - I didn't change it blind, because it trades Groq time against Gemini time.
- **Diagram validators reject "hidden details" and dangling edges.** This is deliberate, and tests pin it.
- **Supabase advisors:**
  - 64 RLS policies call `auth.uid()` per row, and several tables have duplicate permissive policies. These are performance-only and need a larger policy migration.
  - Leaked-password protection is off; it is a dashboard toggle.
  - `get_shared_entry` is SECURITY DEFINER, which is intended for share links.
- **PostgREST "Thread killed by timeout manager" (≈170/day)** has no matching 5xx responses in the edge logs. It looks like idle-connection noise.

**Decisions made on your behalf:** none beyond the above.

## Phase 2 — Landing page SEO (done)

- **PR:** #134 https://github.com/bahlahsurka/medbook/pull/134
- **Preview:** https://medbook-96klacq4g-bahlah-s-projects.vercel.app

**What changed:**
- **Build-time pre-render.** `scripts/prerender-landing.js` renders the real LandingPage with `react-dom/server`, using CRA's Babel preset and jsdom. Both already ship with react-scripts, so there's no new dependency.
  - It writes `index.html` (the landing page) and `app.html` (the noindex shell for every other route).
  - It adds the title and description, canonical, OG and Twitter tags, and JSON-LD for WebSite and SoftwareApplication.
  - It writes `robots.txt` and `sitemap.xml`.
- **Name and domain** live in one constant, `src/lib/site.js`.
- **Why not react-snap or Puppeteer:** unmaintained, and it downloads Chromium during the Vercel build.

**Lighthouse, mobile, before → after:**
| Category | Before | After |
|---|---|---|
| Performance | 45 | 65 |
| Accessibility | 92 | 92 |
| Best Practices | 100 | 100 |
| SEO | 92 | **100** |

First Contentful Paint went from 9.1 s to 2.0 s.

**Verified:**
- Landing screenshots with JS are pixel-identical before and after; with JS off, the content now shows.
- Signed-in `/` still goes to `/dashboard`, with no flash of the landing page.
- On the preview, `/dashboard` serves the noindex shell and header.

**Risks:**
- The script depends on react-scripts' bundled Babel and jsdom.
- `index.html` grows to about 20 kB compressed, and installed PWAs fetch it on launch.
- The canonical is `medbook-six.vercel.app`.

## Phase 3 — Redesigns

**Direction for every screen:** calm, exact, quietly warm: a study desk at night. It is consistent with Dashboard, Review Queue and My Cards:
- the existing `useTheme()` tokens and one blue accent; system colours only where they mark a system;
- quiet chrome, sentence-case labels and real icons, never emoji;
- the content (notes, highlights, images) carries the richness;
- 44px touch targets on touch screens, and reading text of 16px or more.

These screens started as polish passes. After your feedback ("completely the same"), every screen was redesigned structurally instead: new layouts and hierarchy, with features and behaviour kept the same. Shared tokens in `lib/theme.js` are not changed.

### 3.1 Entry page (read + edit): done, redone after your feedback

- **PR #136:** https://github.com/bahlahsurka/medbook/pull/136
- **Preview:** https://medbook-4ccgzycom-bahlah-s-projects.vercel.app
- **Screenshots:** `docs/night-run/entry/`

**Changed (v2, structural):**
- The notes are now the page: no card, a page header, a 28–40px title, and 18px notes at a 720px measure.
- The toolbar has pills (Mark reviewed, Edit, Highlight) plus quiet icons.
- Key points and Flashcards form one "Study tools" panel. Visual learning is its own card.
- Edit mode mirrors the read view.

**Verified:** Jest 851/851, the build compiles, and there are no console errors.

**Risks:**
- On phones the order changes: Flashcards now sits above Visual learning.
- The 44px touch minimum makes chips taller on phones.

### Visual Learning redesign (extra, from your feedback): done

- **PR #140:** https://github.com/bahlahsurka/medbook/pull/140 (stacked on #136; merge #136 first)
- **Preview:** https://medbook-otjqsu11j-bahlah-s-projects.vercel.app
- **Screenshots:** `docs/night-run/visual/`

**Changed:**
- Format tabs with pictograms replace the dropdown.
- Ghost actions, icon-only on narrow phones.
- A graph-paper stage running edge to edge on phones.
- A bottom floating zoom pill that respects the iPhone safe area.
- Visual Summary uses category tags instead of full colour fills.
- Sentence-case labels.

**Verified:**
- Jest 851/851; two tests moved from the select to the tabs.
- The build compiles.
- No console errors on the entry page or in the Review Queue drawer.

### 3.2 Systems overview + System page: done, redone structurally

- **PR #137:** https://github.com/bahlahsurka/medbook/pull/137
- **Preview:** https://medbook-8a1gk5wk7-bahlah-s-projects.vercel.app
- **Screenshots:** `docs/night-run/systems/`

**Changed:**
- "All systems" is now a list panel, matching the Dashboard table. The tile grid is gone.
- System page entries form one list panel split by hairlines.
- The hero gets a reviewed-progress bar.
- Colour dots replace stripes, and controls are 44px on touch screens.

**Verified:** Jest 851/851, the build compiles, and there are no console errors.

**Risks:** keyboard arrow navigation in the overview still works but now moves down a list.

### 3.3 System Review: done, redone structurally

- **PR #138:** https://github.com/bahlahsurka/medbook/pull/138
- **Preview:** https://medbook-aewk3q8tn-bahlah-s-projects.vercel.app
- **Screenshots:** `docs/night-run/sysreview/`

**Changed:**
- On phones it is a full-screen study sheet.
- No card inside the card; the question title is 22–30px.
- The header shows the system and an "N of M" counter.
- No glow, sentence-case labels, 44px targets.

**Verified:**
- Jest 851/851; one test regex now reads "N of M".
- The build compiles.

### 3.4 Add Entry + Quick Add: done, redone structurally

- **PR #139:** https://github.com/bahlahsurka/medbook/pull/139
- **Preview:** https://medbook-5hpnbizad-bahlah-s-projects.vercel.app
- **Screenshots:** `docs/night-run/add/`

**Changed:**
- Add Entry is a writing page: no form card, a heading-size title, a properties row, 18px notes, and a sticky Save bar.
- Quick Add gets an icon instead of the ✓ glyph, 44px difficulty buttons, and 16px fields.

**Verified:** Jest 851/851, and the build compiles.

### 3.5 Imported Decks + Favorites: done

- **PR #141:** https://github.com/bahlahsurka/medbook/pull/141
- **Preview:** https://medbook-mbvji7psi-bahlah-s-projects.vercel.app
- **Screenshots:** `docs/night-run/imported/`

**Changed:**
- The deck browser is a list panel, with a due-today summary in the header.
- Browse is a list panel, with flag dots instead of stripes.
- Emoji and text glyphs become icons.
- Labels are sentence case, and targets are 44px on touch screens.

**Verified:** Jest 851/851, the build compiles, and there are no console errors.

**Decisions:** I left the Anki card renderer and the shared My Cards tabs untouched.

### 3.6 Global search: done

- **PR #142:** https://github.com/bahlahsurka/medbook/pull/142
- **Preview:** https://medbook-pmkkdnuc7-bahlah-s-projects.vercel.app
- **Screenshots:** `docs/night-run/search/`

**Changed:**
- Results are rows of one list panel.
- Query matches are highlighted in the title and in a notes snippet.
- A count line sits above the list.
- 📌 and 📷 become icons, and the list is capped at 760px.

**Verified:** Jest 851/851, the build compiles, and there are no console errors.

### 3.7 Insights: done

- **PR #143:** https://github.com/bahlahsurka/medbook/pull/143
- **Preview:** https://medbook-kwlzjcjcb-bahlah-s-projects.vercel.app
- **Screenshots:** `docs/night-run/insights/`

**Changed:**
- A stat strip with four figures, each with a comparison.
- Study time is a bar chart, with today in the accent and a "reviewed" dot per day. This replaces the separate consistency strip.
- Needs attention sits beside the chart, with a thin retention bar per system.
- Recent sessions are column-aligned.
- No uppercase labels.

**Verified:** Jest 851/851, the build compiles, and there are no console errors.

**Decision:** the retention change is now labelled "pts", because it is a point difference, not a percentage.

### 3.8 Manage systems: done

- **PR #144:** https://github.com/bahlahsurka/medbook/pull/144
- **Preview:** https://medbook-8vjzrz2od-bahlah-s-projects.vercel.app
- **Screenshots:** `docs/night-run/manage/`

**Changed:**
- A full-screen sheet on phone.
- One hairline list.
- Line-icon actions replace the tinted glyph buttons.
- Quiet sub-lines replace the pills.
- A labelled "Add a system" section with real swatch buttons.
- A right-aligned Cancel / Save changes footer.

**Verified:** Jest 851/851, the build compiles, and there are no console errors.

**Follow-up:** you asked for the Add row to be pinned again, so it now sits between the list and Cancel/Save.

### 3.9 Sign-in and onboarding: done

- **PR #145:** https://github.com/bahlahsurka/medbook/pull/145
- **Preview:** https://medbook-rhjtka5h6-bahlah-s-projects.vercel.app
- **Screenshots:** `docs/night-run/signin/`

**Changed:**
- **Sign-in:**
  - Two panes on laptops: a rendered sample entry with a highlight and the rating strip, then the form. One column on phone.
  - Sentence-case linked labels, 48px/16px inputs, and "Forgot password?" beside the label.
  - An "or" divider before Google, and real buttons for the links.
  - The pulse mark replaces the ⚕ emoji.
- **Onboarding:** line icons, a segmented progress bar and "1 of 4", and a bottom sheet on phone.

**Verified:** Jest 851/851, the build compiles, and there are no console errors. Auth handlers are untouched; I could not run a live OAuth round trip in the sandbox.
