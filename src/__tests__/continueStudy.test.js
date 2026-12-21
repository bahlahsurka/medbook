import { saveActiveStudy, clearActiveStudy, saveSession, loadResumableStudy, dismissResumableStudy, deckKeyForPointer, loadSession } from '../lib/importedDecks/studySessionStore';

beforeEach(() => localStorage.clear());
const sess = (idx, n = 10) => ({ sessionId: 's', deckId: 'd', cardIds: Array.from({ length: n }, (_, i) => `c${i}`), idx, status: 'active' });

test('deck keys match each study screen', () => {
  expect(deckKeyForPointer({ area: 'own', scopeKind: 'all' })).toBe('__owncards__:all');
  expect(deckKeyForPointer({ area: 'own', scopeKind: 'system', system: 'Psychiatry' })).toBe('__owncards__:sys:Psychiatry');
  expect(deckKeyForPointer({ area: 'own', scopeKind: 'uncat' })).toBe('__owncards__:uncat');
  expect(deckKeyForPointer({ area: 'imported', mode: 'study', deckId: 'deck1' })).toBe('deck1');
  expect(deckKeyForPointer({ area: 'favorites' })).toBe('__favorites__');
  expect(deckKeyForPointer({ area: 'favorites', onlyCardId: 'x' })).toBe('__favorites__:x');
});

test('an exited, part-way session is offered to continue', () => {
  saveActiveStudy('u', { area: 'own', scopeKind: 'system', system: 'Psychiatry' });
  saveSession('u', '__owncards__:sys:Psychiatry', sess(6, 45));
  clearActiveStudy('u'); // "Exit session"
  expect(loadResumableStudy('u')).toMatchObject({ name: 'Psychiatry', idx: 6, total: 45, pointer: { area: 'own' } });
});

test('nothing offered without progress, when finished, or for another user', () => {
  saveActiveStudy('u', { area: 'imported', mode: 'study', deckId: 'd1', displayName: 'Anki' });
  saveSession('u', 'd1', sess(0));
  expect(loadResumableStudy('u')).toBeNull();
  saveSession('u', 'd1', sess(10));
  expect(loadResumableStudy('u')).toBeNull();
  saveSession('u', 'd1', sess(3));
  expect(loadResumableStudy('u')).toMatchObject({ name: 'Anki', idx: 3 });
  expect(loadResumableStudy('other')).toBeNull();
});

test('dismiss forgets the saved place too', () => {
  saveActiveStudy('u', { area: 'favorites' });
  saveSession('u', '__favorites__', sess(2));
  dismissResumableStudy('u');
  expect(loadResumableStudy('u')).toBeNull();
  expect(loadSession('u', '__favorites__')).toBeNull();
});
