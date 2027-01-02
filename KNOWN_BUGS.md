# Known bugs

Past bugs, by area: what happened, the cause, the fix. `/fix-bug` reads this
first and adds to it. Three lines each. No names, emails or note text.

## Images

### Images vanished from an older note (August note, found December)
- What happened: two images in a note stopped loading; the files were gone from storage.
- Cause: a note saved to several systems shares its image files. Deleting one copy deleted the files without checking the others.
- Fix: deleting only marks files as trash; they go after 30 days, and only if no note, share, diagram, cover or card uses them (`imageTrash.js`, `image_paths_in_use`).

### "Upload failed: Failed to fetch" on Android (08bcda6)
- What happened: adding an image failed after switching apps to copy notes.
- Cause: on Android a picked image is only read when the upload starts, and switching apps can take that access away.
- Fix: copy the image into memory the moment it is picked, and retry a dropped connection (`imageUpload.js`).

### Every image and sound in Anki decks "unavailable" (68a90ff)
- What happened: no media loaded, on any card.
- Cause: the request to our server was sent without the sign-in token, so it was always refused.
- Fix: send the token like every other call. When *all* of something fails, check sign-in first (`importedDecks/api.js`).

## Notes editor and highlights

### Highlights disappeared after editing a note (4c8aabd)
- What happened: highlight a note, press Edit, save, and the highlights were gone.
- Cause: the editor copied the highlights once when the screen opened, and later saved that old copy.
- Fix: copy them again when editing starts. React's `useState(x)` reads `x` only the first time (`DetailView.js`).

### Highlights moved onto the wrong words (b00fd92, 83c760b, 85eae94)
- What happened: a highlight shifted by a few letters, or joined two lines.
- Cause: positions were measured in one text (shown, or untrimmed) and used in another (stored, with its ** marks).
- Fix: measure and save in the stored text only, and move highlights with the words on every change (`highlights.js`).

### Pasted sentences broke onto a new line at every link (b19bb5f)
- What happened: pasting part of a web page put each linked word on its own line.
- Cause: a partial copy has links and bold side by side with no paragraph around them, and each piece was treated as a line.
- Fix: side-by-side pieces join into one line; only real paragraphs, lists, cells and line breaks split (`bulletList.js`).

### Highlight toolbar stopped appearing on iPhone (ac398f0)
- What happened: selecting text worked but the toolbar never came back.
- Cause: iPhone ends a long press with `touchcancel`, or with nothing, and the code waited for `touchend`.
- Fix: treat `touchcancel` as the end, and show the toolbar once the selection stops changing (`selectionTracking.js`).

## Review and study

### Previous counted a card twice (3b98c20)
- What happened: going back and rating again added a second rating, so numbers and due dates were off.
- Cause: Previous only changed the card on screen; the saved rating stayed.
- Fix: Previous undoes the rating too, and every count ignores undone ratings (`undone_at`, `ratingOutbox.js`).

### A deck showed 0 due although cards were due (45c2b01)
- What happened: after rating cards, the deck list said nothing was due.
- Cause: the number was saved when a card was rated, but cards become due simply because time passes.
- Fix: count due cards at the moment of showing them. Never store a number that changes with time (`importedDecks/api.js`).

### Study time lost almost everything when switching apps (62ab383, 496ac32)
- What happened: real study time was missing from the chart.
- Cause: each short piece was rounded to whole seconds, so short ones became 0; earlier, time was only saved at the very end.
- Fix: add up milliseconds, round once, and keep the total on the device until the server confirms it (`useStudySession.js`).

## Loading and saving

### The oldest notes were missing everywhere (10ee22e)
- What happened: an account with 1,008 notes showed 1,000, also in search and export.
- Cause: the database returns at most 1,000 rows and gives no error.
- Fix: read every growing list through `fetchAllRows.js`.

### One AI result wiped another: "Key Points not saved" (d1b91b5)
- What happened: making Key Points and flashcards together kept only one of them.
- Cause: both live in the same field (`ai_sections`), and the slower one saved its old copy over the new one.
- Fix: read the field again just before saving and change only your own part (`writeAiSections`).

### The user's systems were replaced by the defaults (0b645f5)
- What happened: after a bad connection, the system list went back to the default one.
- Cause: a failed load looked like "no systems yet", and the next save wrote the defaults over the real list.
- Fix: a failed load is not an empty one: keep the last known list, retry, and block saving until it has loaded.

### The app reloaded everything and lost your place after switching apps (4425a2f)
- What happened: coming back to the app fetched all notes again and reset the screen.
- Cause: the sign-in library sends a new, identical session each time, and the loading code watched that object.
- Fix: watch the user's id, never the session object (`App.js`).

## Import

### An import stayed stuck and trying again did nothing (433bb78)
- What happened: after one failure, every retry showed the same old error.
- Cause: the import steps only ran for known states, and "failed" was not one of them, so retries did nothing and said OK.
- Fix: "failed" continues from the last finished step (`import-process.mjs`).
