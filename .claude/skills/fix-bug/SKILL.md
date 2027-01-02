---
name: fix-bug
description: >
  Fixes one MedBook bug properly the first time, with little reading and the
  smallest change. Use when the user types /fix-bug followed by what is wrong,
  for example "/fix-bug images don't open on phone".
argument-hint: "<what is wrong, in one line>"
---

# Fix one bug

The user is not a coder: write to them in plain words. Keep usage low: read
little, run little, say little. The bug: $ARGUMENTS

**Before anything else**
- Several bugs listed? Sort them by seriousness (lost notes, images or review
  progress, then can't use the app, then wrong numbers, then looks). Show the
  order in one line, do the first, leave the rest for later runs.
- Could it lose notes, images or review progress? Say so first. Never touch
  live data: no writes, no deletes, no test rows.

## Steps, in this order

1. **Known already?** Read all of `KNOWN_BUGS.md` before any search. If this bug or a similar one is
   there, start from that cause and check whether the same mistake is back.
2. **Missing a key detail?** Ask at most 2 short questions, together, once.
   Ask only what changes where you look (which screen, which device, always or
   sometimes). Otherwise start.
3. **Find the code.** Search for the words on the screen, the button label or
   the error text. Open only the files the bug points to, and only the part you
   need. Never read the whole codebase. Check `git log -3 -- <file>` when the
   bug is new: a recent change is the likeliest cause.
4. **Reproduce it.** Write the smallest test that fails for the user's reason,
   in `src/__tests__/` (database rules: `tests/db/`). Run it and see it fail.
   If a test can't show it (real phone, live service), say why in one line and
   name what you used instead.
5. **Tell the user the cause, then fix.** This is a visible message, not a
   thought, and the final report does not replace it. Once the test has failed,
   write `Cause: ...` in one or two plain sentences, as a fact the test showed.
   Only after that line may a tool call change app code. It must explain
   everything they saw; if it doesn't, keep looking. Don't wait for a reply.
6. **Fix it** with the smallest change, in the shared code when several screens
   use it. No clean-up, redesign, renaming or extra features. Same look.
7. **Same mistake elsewhere?** Search for the pattern. Fix an identical, safe
   copy; list the risky ones instead of changing them.
8. **Test.** The new test and the related ones first. Once, at the end, the
   full set and a build (commands below).
9. **Check only what the fix could affect:** secrets in the change; phone and
   tablet size; dark mode; offline.
10. **Write it down.** Add to `KNOWN_BUGS.md`, under its area, a heading and
    exactly 3 lines: What happened, Cause, Fix. Already there? Update it.
11. **Report** (shape below).

## Limits

- **Two attempts.** An attempt is a fix that did not make the failing test
  pass, or broke another one. After the second, undo your changes and stop.
  Report what you ruled out and what you need from the user. Never keep
  guessing.
- One bug per run. Other bugs you notice go in the report, unfixed.
- Never merge, deploy or run SQL on production. If SQL is needed, write the
  file and give click-by-click steps.
- Never print, log or commit a secret or a user's notes. The repository is
  public. No secret may have a name starting with `REACT_APP_`.
- Never weaken or delete a test to make it pass.
- Work on a branch. Push it, and open a pull request only if the user asked.

## Commands

```
export REACT_APP_SUPABASE_URL=https://example.supabase.co REACT_APP_SUPABASE_ANON_KEY=test CI=true
npx react-scripts test --watchAll=false --colors=false <word in the test file name>
npx react-scripts test --watchAll=false --colors=false --maxWorkers=3   # all, about a minute
npm run build
tests/db/test.sh      # only when SQL changed; needs a local Postgres
```

Run the last full test and the build at the same time. For long output, add
`2>&1 | grep -E "^(FAIL|Tests:)|●"` and read only the failures.

## Report

Six short parts, no code:

- **Cause:** one or two sentences.
- **What changed:** what the user will notice. Then the files, in one line.
- **Test it in under a minute:** numbered taps, and what they should see.
- **Undo it:** the exact click, such as "Revert" on the merged pull request.
- **Not fixed:** the same mistake elsewhere, or other bugs seen. Skip if none.
- **Not checked:** anything you could not test, such as a real iPhone.
