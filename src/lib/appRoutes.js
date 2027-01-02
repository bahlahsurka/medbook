// lib/appRoutes.js
//
// The app's URL scheme, in one place. Every screen and meaningful sub-view
// has its own path, so the browser's history (Back/Forward, the Android back
// gesture, an installed PWA's back) steps between screens instead of leaving
// the app, and a refresh or a shared link lands on the same screen.
//
//   /                         landing page (signed out); signed in → /dashboard
//   /app                      old entry point, kept as an alias of /dashboard
//   /dashboard                Dashboard
//   /search                   Global search
//   /review                   Review Queue
//   /insights                 Insights
//   /profile                  Profile
//   /systems                  Dashboard with the Systems Explorer open
//   /system/:name             a system's entries
//   /system/:name/add         Add entry, filed under that system
//   /entry/:id                one entry
//   /flashcards/...           Flashcards (see parseCardsPath below)
//   /owner/image-health       the owner's count of used and missing images
//   /owner/images             the owner's image copy page (checked on the server)
//   /s/:token                 a shared-entry link (handled by App.js)
//
// Pure functions only (no React), so they can be unit-tested directly.

export const UNCAT_SEGMENT = 'uncategorized';

const enc = (s) => encodeURIComponent(String(s));
const dec = (s) => {
  try { return decodeURIComponent(s); } catch { return s; }
};

function segments(pathname) {
  return String(pathname || '/').split('/').filter(Boolean).map(dec);
}

/**
 * pathname → { view, system?, entryId?, cards? }
 * `view` uses the app's existing view names ('stats' is the Dashboard,
 * 'list' a system's entries, 'detail' one entry, 'cards' Flashcards).
 * Unknown paths come back as { view: 'unknown' } so the caller can redirect.
 */
export function parseAppPath(pathname) {
  const seg = segments(pathname);
  if (seg.length === 0) return { view: 'root' };
  const [head, ...rest] = seg;
  switch (head) {
    case 'app':        return rest.length ? { view: 'unknown' } : { view: 'stats', alias: true };
    case 'dashboard':  return rest.length ? { view: 'unknown' } : { view: 'stats' };
    case 'search':     return rest.length ? { view: 'unknown' } : { view: 'search' };
    case 'review':     return rest.length ? { view: 'unknown' } : { view: 'review' };
    case 'insights':   return rest.length ? { view: 'unknown' } : { view: 'insights' };
    case 'profile':    return rest.length ? { view: 'unknown' } : { view: 'profile' };
    case 'systems':    return rest.length ? { view: 'unknown' } : { view: 'stats', explorer: true };
    case 'system':
      if (rest.length === 1) return { view: 'list', system: rest[0] };
      if (rest.length === 2 && rest[1] === 'add') return { view: 'add', system: rest[0] };
      return { view: 'unknown' };
    case 'entry':
      return rest.length === 1 ? { view: 'detail', entryId: rest[0] } : { view: 'unknown' };
    case 'flashcards': {
      const cards = parseCardsPath(rest);
      return cards ? { view: 'cards', cards } : { view: 'unknown' };
    }
    case 'owner':      return rest.length !== 1 ? { view: 'unknown' } : { images: { view: 'owner-images' }, 'image-health': { view: 'image-health' } }[rest[0]] || { view: 'unknown' };
    case 's':
      return rest.length === 1 ? { view: 'share', token: rest[0] } : { view: 'unknown' };
    default:
      return { view: 'unknown' };
  }
}

/**
 * Flashcards' own sub-paths (the part after /flashcards):
 *   (none)                    My Cards folders
 *   folder/:system            one My Cards folder (folder/uncategorized for none)
 *   study/all                 My Cards study, every folder
 *   study/uncategorized       My Cards study, uncategorized cards
 *   study/system/:system      My Cards study, one system
 *   stats                     My Cards stats
 *   imported                  Imported decks
 *   imported/stats            Imported decks stats
 *   decks/:id/study           study an imported deck
 *   decks/:id/browse          browse an imported deck
 *   favorites                 Favorites
 *   favorites/study           study Favorites (?card=<id> for just one card)
 */
export function parseCardsPath(rest) {
  const r = rest || [];
  const n = r.length;
  if (n === 0) return { area: 'own', screen: 'folders' };
  switch (r[0]) {
    case 'folder':
      if (n !== 2) return null;
      return { area: 'own', screen: 'folder', folder: r[1] === UNCAT_SEGMENT ? { uncategorized: true } : { system: r[1] } };
    case 'study':
      if (n === 2 && r[1] === 'all') return { area: 'own', screen: 'study', scope: { kind: 'all' } };
      if (n === 2 && r[1] === UNCAT_SEGMENT) return { area: 'own', screen: 'study', scope: { kind: 'uncat' } };
      if (n === 3 && r[1] === 'system') return { area: 'own', screen: 'study', scope: { kind: 'system', system: r[2] } };
      return null;
    case 'stats':
      return n === 1 ? { area: 'own', screen: 'stats' } : null;
    case 'imported':
      if (n === 1) return { area: 'imported', screen: 'decks' };
      if (n === 2 && r[1] === 'stats') return { area: 'imported', screen: 'stats' };
      return null;
    case 'decks':
      if (n === 3 && (r[2] === 'study' || r[2] === 'browse')) return { area: 'imported', screen: r[2], deckId: r[1] };
      return null;
    case 'favorites':
      if (n === 1) return { area: 'favorites', screen: 'list' };
      if (n === 2 && r[1] === 'study') return { area: 'favorites', screen: 'study' };
      return null;
    default:
      return null;
  }
}

// ── Builders ────────────────────────────────────────────────────────────────

export const paths = {
  dashboard: () => '/dashboard',
  search: () => '/search',
  review: () => '/review',
  insights: () => '/insights',
  profile: () => '/profile',
  systems: () => '/systems',
  system: (name) => `/system/${enc(name)}`,
  addEntry: (name) => `/system/${enc(name)}/add`,
  entry: (id) => `/entry/${enc(id)}`,
  cards: {
    home: () => '/flashcards',
    folder: (key, uncatKey) => `/flashcards/folder/${key === uncatKey ? UNCAT_SEGMENT : enc(key)}`,
    ownStudy: (scope) => (scope.kind === 'all' ? '/flashcards/study/all'
      : scope.kind === 'uncat' ? `/flashcards/study/${UNCAT_SEGMENT}`
        : `/flashcards/study/system/${enc(scope.system)}`),
    ownStats: () => '/flashcards/stats',
    imported: () => '/flashcards/imported',
    importedStats: () => '/flashcards/imported/stats',
    deckStudy: (id) => `/flashcards/decks/${enc(id)}/study`,
    deckBrowse: (id) => `/flashcards/decks/${enc(id)}/browse`,
    favorites: () => '/flashcards/favorites',
    favoritesStudy: (cardId) => `/flashcards/favorites/study${cardId ? `?card=${enc(cardId)}` : ''}`,
    area: (area) => (area === 'imported' ? '/flashcards/imported' : area === 'favorites' ? '/flashcards/favorites' : '/flashcards'),
  },
};

/** The top-level destination for each of the app's main views. */
export function pathForView(view, { system } = {}) {
  switch (view) {
    case 'stats': return paths.dashboard();
    case 'search': return paths.search();
    case 'review': return paths.review();
    case 'insights': return paths.insights();
    case 'profile': return paths.profile();
    case 'cards': return paths.cards.home();
    case 'list': return system ? paths.system(system) : paths.dashboard();
    case 'add': return system ? paths.addEntry(system) : paths.dashboard();
    default: return paths.dashboard();
  }
}

/** The saved "resume study" pointer (studySessionStore) as a Flashcards URL. */
export function pathForStudyPointer(p) {
  if (!p) return null;
  if (p.area === 'imported' && p.mode === 'study' && p.deckId) return paths.cards.deckStudy(p.deckId);
  if (p.area === 'favorites') return paths.cards.favoritesStudy(p.onlyCardId);
  if (p.area === 'own') {
    const kind = p.scopeKind || 'all';
    if (kind === 'system' && !p.system) return paths.cards.ownStudy({ kind: 'all' });
    return paths.cards.ownStudy({ kind, system: p.system });
  }
  return null;
}

// Where a signed-out deep link should land after sign-in (Google sign-in
// and the password-reset email both return to the site root, so the path
// the visitor actually asked for is remembered across that round trip).
const RETURN_KEY = 'mb.returnTo';

export function isReturnablePath(pathname) {
  const v = parseAppPath(pathname).view;
  return v !== 'root' && v !== 'unknown' && v !== 'share' && !parseAppPath(pathname).alias;
}

export function rememberReturnTo(pathAndSearch) {
  try {
    const path = String(pathAndSearch || '');
    if (isReturnablePath(path.split('?')[0])) localStorage.setItem(RETURN_KEY, path);
  } catch { /* storage unavailable */ }
}

export function takeReturnTo() {
  try {
    const v = localStorage.getItem(RETURN_KEY);
    localStorage.removeItem(RETURN_KEY);
    return v && isReturnablePath(v.split('?')[0]) ? v : null;
  } catch { return null; }
}
