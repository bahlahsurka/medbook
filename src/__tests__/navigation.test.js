import { navLayoutFor, NAV } from '../lib/navLayout';
import { systemStatus, progressPct, matchesFilter, filterCounts, systemMatches, sortSystems,
  recentSystems, totalDue, monogram, compactCount } from '../lib/navSystems';

describe('navLayoutFor — presentation follows the real width', () => {
  test('phones: no rail, drawer leaves a strip of content to tap away', () => {
    const l = navLayoutFor(390);
    expect(l).toMatchObject({ mode: 'phone', rail: false, railWidth: 0, push: false, explorerFull: true });
    expect(l.panelWidth).toBe(350);
    expect(navLayoutFor(300).panelWidth).toBe(260); // never narrower than 260
  });
  test('tablets / narrow laptops: rail + overlay panel', () => {
    for (const w of [640, 800, 1024, 1239]) {
      expect(navLayoutFor(w)).toMatchObject({ mode: 'overlay', rail: true, railWidth: NAV.railWidth, push: false });
    }
  });
  test('wide screens: the panel pushes content, which keeps a comfortable width', () => {
    const l = navLayoutFor(1240);
    expect(l).toMatchObject({ mode: 'push', push: true });
    expect(1240 - l.railWidth - l.panelWidth).toBeGreaterThanOrEqual(840);
  });
  test('explorer never wider than the space beside the rail, capped on huge screens', () => {
    expect(navLayoutFor(800).explorerWidth).toBe(800 - NAV.railWidth - 40);
    expect(navLayoutFor(2560).explorerWidth).toBe(NAV.explorerMax);
  });
});

const sys = (name, count, reviewedCount, dueCount = 0, lastStudied = null) => ({ name, count, reviewedCount, dueCount, lastStudied });

describe('system status — same definitions as the Dashboard register', () => {
  test('statuses', () => {
    expect(systemStatus(sys('A', 0, 0))).toBe('empty');
    expect(systemStatus(sys('A', 10, 0))).toBe('not-started');
    expect(systemStatus(sys('A', 10, 4))).toBe('in-progress');
    expect(systemStatus(sys('A', 10, 10))).toBe('completed');
  });
  test('progress percent', () => {
    expect(progressPct(sys('A', 0, 0))).toBe(0);
    expect(progressPct(sys('A', 72, 59))).toBe(82);
  });
});

describe('filters and counts', () => {
  const stats = [sys('Psychiatry', 72, 59, 58), sys('Surgery', 3, 3, 1), sys('Genetics', 0, 0), sys('Anatomy', 5, 0, 0)];
  test('matchesFilter', () => {
    expect(stats.filter(s => matchesFilter(s, 'due')).map(s => s.name)).toEqual(['Psychiatry', 'Surgery']);
    expect(stats.filter(s => matchesFilter(s, 'completed')).map(s => s.name)).toEqual(['Surgery']);
    expect(stats.filter(s => matchesFilter(s, 'all'))).toHaveLength(4);
  });
  test('filterCounts', () => {
    expect(filterCounts(stats)).toEqual({ all: 4, due: 2, 'in-progress': 1, 'not-started': 1, completed: 1, empty: 1 });
  });
});

describe('system search', () => {
  test('substring and word-prefix matches', () => {
    expect(systemMatches('Obstetrics & Gynecology', 'gyn')).toBe(true);
    expect(systemMatches('Obstetrics & Gynecology', 'ob gyn')).toBe(true);
    expect(systemMatches('Obstetrics & Gynecology', 'obstetrics and')).toBe(true);
    expect(systemMatches('Infectious Disease', 'INFECT')).toBe(true);
    expect(systemMatches('Infectious Disease', 'cardio')).toBe(false);
    expect(systemMatches('Anything', '   ')).toBe(true);
  });
});

describe('sorting', () => {
  const d = (h) => new Date(Date.UTC(2026, 0, 1, h));
  const list = [sys('Psychiatry', 72, 59, 58, d(5)), sys('Cardiology', 71, 40, 63, d(1)), sys('Anatomy', 5, 0, 0), sys('Biostat', 28, 5, 63, d(9))];
  test('your order is untouched', () => {
    expect(sortSystems(list, 'yours').map(s => s.name)).toEqual(['Psychiatry', 'Cardiology', 'Anatomy', 'Biostat']);
  });
  test('most due, ties keep your order', () => {
    expect(sortSystems(list, 'due').map(s => s.name)).toEqual(['Cardiology', 'Biostat', 'Psychiatry', 'Anatomy']);
  });
  test('recently studied, never-studied last', () => {
    expect(sortSystems(list, 'recent').map(s => s.name)).toEqual(['Biostat', 'Psychiatry', 'Cardiology', 'Anatomy']);
  });
  test('A–Z', () => {
    expect(sortSystems(list, 'az').map(s => s.name)).toEqual(['Anatomy', 'Biostat', 'Cardiology', 'Psychiatry']);
  });
  test('does not mutate the input', () => {
    sortSystems(list, 'az');
    expect(list[0].name).toBe('Psychiatry');
  });
  test('recentSystems + totalDue', () => {
    expect(recentSystems(list, 2).map(s => s.name)).toEqual(['Biostat', 'Psychiatry']);
    expect(totalDue(list)).toBe(184);
  });
});

describe('monograms and counts', () => {
  test('monogram', () => {
    expect(monogram('Obstetrics & Gynecology')).toBe('OG');
    expect(monogram('Psychiatry')).toBe('Ps');
    expect(monogram('Reproductive (Male & Female)')).toBe('RM');
    expect(monogram('Ethics & Law')).toBe('EL');
    expect(monogram('')).toBe('?');
  });
  test('compactCount', () => {
    expect(compactCount(0)).toBe('0');
    expect(compactCount(58)).toBe('58');
    expect(compactCount(742)).toBe('99+');
  });
});

// ── Component smoke test: every placement renders its controls ─────────────
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import AppNavigation from '../components/nav/AppNavigation';

function renderNav(width, extra = {}) {
  const el = document.createElement('div'); document.body.appendChild(el);
  const root = createRoot(el);
  const entries = { Psychiatry: [{ id: 1, review_count: 1, last_reviewed: '2026-12-01T00:00:00Z', next_review: '2026-01-01T00:00:00Z' }], Anatomy: [] };
  const userSystems = [{ name: 'Psychiatry', color: '#7c3aed' }, { name: 'Anatomy', color: '#78350f' }];
  const calls = [];
  act(() => {
    root.render(<AppNavigation layout={navLayoutFor(width)} viewportHeight={900} navOpen={!!extra.open} setNavOpen={v => calls.push(['open', v])}
      pinned={false} setPinned={() => {}} entries={entries} userSystems={userSystems} activeSystem="Psychiatry" view="stats"
      onNavigateView={v => calls.push(['view', v])} onOpenSystem={s => calls.push(['system', s])}
      onExport={() => {}} onImport={() => {}} onManageSystems={() => {}} onLogout={() => {}} user={{ email: 'student@example.com' }} />);
  });
  return { el, calls, cleanup: () => { act(() => root.unmount()); el.remove(); } };
}

describe('AppNavigation', () => {
  beforeAll(() => { global.IS_REACT_ACT_ENVIRONMENT = true; });
  test('wide screen: rail with destinations, recent monogram and due badge', () => {
    const { el, calls, cleanup } = renderNav(1440);
    expect(el.querySelector('[aria-label="Open navigation"]')).toBeTruthy();
    expect(el.querySelector('[aria-label="Review Queue, 1 due"]')).toBeTruthy();
    expect(el.querySelector('[aria-label="Psychiatry, 1 due"]').textContent).toContain('Ps');
    act(() => { el.querySelector('[aria-label="Insights"]').click(); });
    act(() => { el.querySelector('[aria-label="Psychiatry, 1 due"]').click(); });
    expect(calls).toEqual([['view', 'insights'], ['system', 'Psychiatry']]);
    cleanup();
  });
  test('phone: no rail; the open drawer lists systems', () => {
    const { cleanup } = renderNav(390, { open: true });
    expect(document.querySelector('[aria-label="Browse systems"]')).toBeNull();
    expect(document.getElementById('mb-nav-panel')).toBeTruthy();
    expect(document.getElementById('mb-nav-panel').textContent).toContain('Psychiatry');
    cleanup();
  });
});
