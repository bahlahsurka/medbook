import { parseAppPath, parseCardsPath, paths, pathForView, pathForStudyPointer,
  rememberReturnTo, takeReturnTo, isReturnablePath } from '../lib/appRoutes';

describe('parseAppPath', () => {
  test('top-level screens', () => {
    expect(parseAppPath('/')).toEqual({ view: 'root' });
    expect(parseAppPath('/app')).toEqual({ view: 'stats', alias: true });
    expect(parseAppPath('/dashboard')).toEqual({ view: 'stats' });
    expect(parseAppPath('/search').view).toBe('search');
    expect(parseAppPath('/review').view).toBe('review');
    expect(parseAppPath('/insights').view).toBe('insights');
    expect(parseAppPath('/owner/image-health').view).toBe('image-health');
    expect(parseAppPath('/owner/nope').view).toBe('unknown');
    expect(parseAppPath('/systems')).toEqual({ view: 'stats', explorer: true });
  });

  test('system, add entry and entry, with encoded names', () => {
    expect(parseAppPath('/system/Obstetrics%20%26%20Gynecology')).toEqual({ view: 'list', system: 'Obstetrics & Gynecology' });
    expect(parseAppPath('/system/Neurology/add')).toEqual({ view: 'add', system: 'Neurology' });
    expect(parseAppPath('/entry/abc-123')).toEqual({ view: 'detail', entryId: 'abc-123' });
  });

  test('unknown paths are flagged, not guessed', () => {
    expect(parseAppPath('/nope').view).toBe('unknown');
    expect(parseAppPath('/dashboard/extra').view).toBe('unknown');
    expect(parseAppPath('/system').view).toBe('unknown');
    expect(parseAppPath('/flashcards/what').view).toBe('unknown');
  });

  test('share links', () => {
    expect(parseAppPath('/s/tok123')).toEqual({ view: 'share', token: 'tok123' });
  });
});

describe('Flashcards sub-paths', () => {
  test('My Cards', () => {
    expect(parseCardsPath([])).toEqual({ area: 'own', screen: 'folders' });
    expect(parseCardsPath(['folder', 'Psychiatry'])).toEqual({ area: 'own', screen: 'folder', folder: { system: 'Psychiatry' } });
    expect(parseCardsPath(['folder', 'uncategorized'])).toEqual({ area: 'own', screen: 'folder', folder: { uncategorized: true } });
    expect(parseCardsPath(['study', 'all']).scope).toEqual({ kind: 'all' });
    expect(parseCardsPath(['study', 'uncategorized']).scope).toEqual({ kind: 'uncat' });
    expect(parseCardsPath(['study', 'system', 'Neurology']).scope).toEqual({ kind: 'system', system: 'Neurology' });
    expect(parseCardsPath(['stats'])).toEqual({ area: 'own', screen: 'stats' });
  });

  test('Imported decks and Favorites', () => {
    expect(parseCardsPath(['imported'])).toEqual({ area: 'imported', screen: 'decks' });
    expect(parseCardsPath(['imported', 'stats'])).toEqual({ area: 'imported', screen: 'stats' });
    expect(parseCardsPath(['decks', 'd1', 'study'])).toEqual({ area: 'imported', screen: 'study', deckId: 'd1' });
    expect(parseCardsPath(['decks', 'd1', 'browse'])).toEqual({ area: 'imported', screen: 'browse', deckId: 'd1' });
    expect(parseCardsPath(['favorites'])).toEqual({ area: 'favorites', screen: 'list' });
    expect(parseCardsPath(['favorites', 'study'])).toEqual({ area: 'favorites', screen: 'study' });
  });
});

describe('builders round-trip through the parser', () => {
  const UNCAT = '__uncategorized__';
  test.each([
    [paths.system('Obstetrics & Gynecology'), { view: 'list', system: 'Obstetrics & Gynecology' }],
    [paths.addEntry('Ethics / Law'), { view: 'add', system: 'Ethics / Law' }],
    [paths.entry('e 1'), { view: 'detail', entryId: 'e 1' }],
  ])('%s', (p, expected) => { expect(parseAppPath(p)).toEqual(expected); });

  test('flashcard builders', () => {
    expect(parseAppPath(paths.cards.folder(UNCAT, UNCAT)).cards.folder).toEqual({ uncategorized: true });
    expect(parseAppPath(paths.cards.folder('A & B', UNCAT)).cards.folder).toEqual({ system: 'A & B' });
    expect(parseAppPath(paths.cards.ownStudy({ kind: 'system', system: 'X/Y' })).cards.scope).toEqual({ kind: 'system', system: 'X/Y' });
    expect(paths.cards.favoritesStudy('c9')).toBe('/flashcards/favorites/study?card=c9');
    expect(paths.cards.area('imported')).toBe('/flashcards/imported');
  });

  test('pathForView', () => {
    expect(pathForView('stats')).toBe('/dashboard');
    expect(pathForView('cards')).toBe('/flashcards');
    expect(pathForView('list', { system: 'Neurology' })).toBe('/system/Neurology');
    expect(pathForView('add', { system: 'Neurology' })).toBe('/system/Neurology/add');
  });
});

describe('resume-study pointer → URL', () => {
  test('each area', () => {
    expect(pathForStudyPointer(null)).toBeNull();
    expect(pathForStudyPointer({ area: 'imported', mode: 'study', deckId: 'd7' })).toBe('/flashcards/decks/d7/study');
    expect(pathForStudyPointer({ area: 'favorites' })).toBe('/flashcards/favorites/study');
    expect(pathForStudyPointer({ area: 'favorites', onlyCardId: 'c1' })).toBe('/flashcards/favorites/study?card=c1');
    expect(pathForStudyPointer({ area: 'own', scopeKind: 'system', system: 'Neurology' })).toBe('/flashcards/study/system/Neurology');
    expect(pathForStudyPointer({ area: 'own', scopeKind: 'uncat' })).toBe('/flashcards/study/uncategorized');
    expect(pathForStudyPointer({ area: 'own' })).toBe('/flashcards/study/all');
  });
});

describe('return-to after sign-in', () => {
  beforeEach(() => localStorage.clear());
  test('remembers real screens only, and only once', () => {
    rememberReturnTo('/entry/e1');
    expect(takeReturnTo()).toBe('/entry/e1');
    expect(takeReturnTo()).toBeNull();
  });
  test('ignores the landing page, /app, unknown paths and share links', () => {
    ['/', '/app', '/nope', '/s/tok'].forEach(p => { rememberReturnTo(p); expect(takeReturnTo()).toBeNull(); });
    expect(isReturnablePath('/flashcards/folder/Psychiatry')).toBe(true);
  });
  test('keeps the query string', () => {
    rememberReturnTo('/flashcards/favorites/study?card=c2');
    expect(takeReturnTo()).toBe('/flashcards/favorites/study?card=c2');
  });
});
