// System header icons: keyword map, resolution order, AI classifier
// (endpoint + client plumbing) and the catalogue's integrity.
import { createClient } from '@supabase/supabase-js';
import * as GroqService from '../services/ai/GroqService';
import handler from '../../api/classify-system-icon.mjs';
import { ICON_CATALOGUE } from '../lib/systemIcons/catalogue';
import ICON_PATHS from '../lib/systemIcons/iconPaths';
import { keywordIconFor, resolveSystemIcon, needsClassifier, GENERIC_ICON } from '../lib/systemIcons/keywords';
import { parseIconAnswer, buildClassifyIconPrompt } from '../services/ai/systemIconClassifier';
import { pendingNames, applyIcons, classifyNames } from '../lib/systemIcons/classifySystems';
import { wavesFor } from '../components/systemHeader/PatternBackdrop';
import { readableTint, contrast, hexToRgb } from '../lib/backdropColor';

jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn() }));
jest.mock('../services/ai/GroqService', () => ({ isConfigured: jest.fn(), generate: jest.fn() }));
jest.mock('../lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) } } }));

describe('catalogue', () => {
  test('has 40-70 unique ids, each with drawable paths, including the generic study icon', () => {
    const ids = ICON_CATALOGUE.map(i => i.id);
    expect(ids.length).toBeGreaterThanOrEqual(40);
    expect(ids.length).toBeLessThanOrEqual(70);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(GENERIC_ICON);
    ids.forEach(id => { expect(ICON_PATHS[id]?.length).toBeGreaterThan(0); ICON_PATHS[id].forEach(p => expect(p.d).toMatch(/^M/)); });
  });
});

describe('keyword map', () => {
  test.each([
    ['Cardiology', 'heart'], ['Neurology', 'brain'], ['Pulmonology', 'lungs'], ['Renal', 'kidney'], ['Nephrology', 'kidney'],
    ['Gastroenterology', 'stomach'], ['GI', 'stomach'], ['Hepatology', 'liver'], ['Dermatology', 'skin'], ['Ophthalmology', 'eye'],
    ['ENT', 'ear'], ['Endocrinology', 'thyroid'], ['Hematology & Oncology', 'blood-drop'], ['Rheumatology & MSK', 'bone'],
    ['Orthopaedics', 'bone'], ['Obstetrics & Gynecology', 'uterus'], ['Reproductive (Male & Female)', 'uterus'],
    ['Paediatrics', 'baby'], ['Pediatrics', 'baby'], ['Psychiatry', 'mind'], ['Infectious Disease', 'microbe'],
    ['Pharmacology', 'pill'], ['Surgery', 'scalpel'], ['Oral Pathology', 'tooth'], ['Periodontics', 'tooth-care'],
    ['Prosthodontics', 'dental-implant'], ['Endodontics', 'tooth'], ['Orthodontics', 'braces'],
    ['Biostatistics & Epidemiology', 'chart'], ['Ethics & Law', 'scales'], ['Forensic Toxicology', 'poison'],
    ['Neurosurgery', 'brain'], ['Internal Medicine', 'stethoscope'], ['CARDIOLOGY', 'heart'],
  ])('%s → %s', (name, icon) => expect(keywordIconFor(name)).toBe(icon));

  test('short keywords only match whole words', () => {
    expect(keywordIconFor('Patient Safety')).toBe(null);        // "ent" inside "patient"
    expect(keywordIconFor('Behavioral Science')).toBe('mind');   // not "oral"
    expect(keywordIconFor('Cell Biology')).toBe('cell');         // not "gi"
    expect(keywordIconFor('NBME 9')).toBe(null);
    expect(keywordIconFor('')).toBe(null);
  });
});

describe('resolveSystemIcon', () => {
  test('manual wins, then keyword, then a stored AI answer for the same name, else pending', () => {
    expect(resolveSystemIcon({ name: 'Cardiology', iconId: 'tooth', iconSource: 'manual' })).toEqual({ id: 'tooth', source: 'manual' });
    expect(resolveSystemIcon({ name: 'Cardiology', iconId: 'tooth', iconSource: 'ai', iconFor: 'Cardiology' })).toEqual({ id: 'heart', source: 'keyword' });
    expect(resolveSystemIcon({ name: 'NBME 9', iconId: 'book', iconSource: 'ai', iconFor: 'NBME 9' })).toEqual({ id: 'book', source: 'ai' });
    // Renamed since the AI answered: the old answer no longer counts.
    expect(resolveSystemIcon({ name: 'NBME 10', iconId: 'book', iconSource: 'ai', iconFor: 'NBME 9' })).toEqual({ id: GENERIC_ICON, source: 'pending' });
    expect(resolveSystemIcon({ name: 'NBME 9', iconId: 'not-an-icon', iconSource: 'ai', iconFor: 'NBME 9' }).source).toBe('pending');
    expect(needsClassifier({ name: 'Mystery', iconSource: 'manual', iconId: 'heart' })).toBe(false);
  });
});

describe('classifier answer parsing', () => {
  test('only catalogue ids get through; anything else is the generic icon', () => {
    expect(parseIconAnswer('{"icon":"heart"}')).toBe('heart');
    expect(parseIconAnswer('```json\n{"icon": "Brain"}\n```')).toBe('brain');
    expect(parseIconAnswer('"lungs"')).toBe('lungs');
    expect(parseIconAnswer('{"icon":"unicorn"}')).toBe(GENERIC_ICON);
    expect(parseIconAnswer('')).toBe(GENERIC_ICON);
  });
  test('the prompt carries only the name and the ids', () => {
    const p = buildClassifyIconPrompt('NBME 9');
    expect(p).toContain('"NBME 9"');
    ICON_CATALOGUE.forEach(i => expect(p).toContain(i.id));
  });
});

describe('api/classify-system-icon', () => {
  const call = async (body, auth = 'Bearer t') => {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
    await handler({ method: 'POST', headers: { authorization: auth }, body }, res);
    return res;
  };
  beforeEach(() => {
    createClient.mockReturnValue({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) } });
    GroqService.isConfigured.mockReturnValue(true);
  });
  test('returns the model’s catalogue id', async () => {
    GroqService.generate.mockResolvedValue('{"icon":"book"}');
    const res = await call({ name: 'NBME 9' });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ icon: 'book' });
  });
  test('an id outside the catalogue becomes the generic icon', async () => {
    GroqService.generate.mockResolvedValue('{"icon":"rocket"}');
    const res = await call({ name: 'NBME 9' });
    expect(res.json).toHaveBeenCalledWith({ icon: GENERIC_ICON });
  });
  test('rejects missing auth and empty names', async () => {
    expect((await call({ name: 'x' }, '')).status).toHaveBeenCalledWith(401);
    expect((await call({ name: '  ' })).status).toHaveBeenCalledWith(400);
  });
});

describe('client plumbing', () => {
  beforeEach(() => localStorage.clear());
  const systems = [
    { name: 'Cardiology', color: '#dc2626' },
    { name: 'NBME 9', color: '#2563eb' },
    { name: 'NBME 10', color: '#dc2626', iconId: 'chart', iconSource: 'ai', iconFor: 'NBME 10' },
    { name: 'Mystery', color: '#111111', iconId: 'heart', iconSource: 'manual' },
  ];
  test('only names without a keyword, stored answer or manual choice are pending', () => {
    expect(pendingNames(systems)).toEqual(['NBME 9']);
  });
  test('answers are stored with the name they were computed for; failures retry later', async () => {
    const fetchImpl = jest.fn(async (_u, { body }) => (JSON.parse(body).name === 'NBME 9'
      ? { ok: true, json: async () => ({ icon: 'study' }) } : { ok: false }));
    const answers = await classifyNames(['NBME 9', 'Odd one'], { fetchImpl, now: 1000 });
    expect(answers).toEqual({ 'NBME 9': 'study' });
    expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBe('Bearer tok');
    const next = applyIcons(systems, answers);
    expect(next[1]).toEqual({ name: 'NBME 9', color: '#2563eb', iconId: 'study', iconFor: 'NBME 9', iconSource: 'ai' });
    expect(next[3]).toBe(systems[3]); // manual choice untouched
    expect(pendingNames([{ name: 'Odd one' }], 1000 + 60_000)).toEqual([]);            // just failed
    expect(pendingNames([{ name: 'Odd one' }], 1000 + 31 * 60_000)).toEqual(['Odd one']); // retried later
  });
});

describe('pattern + colour', () => {
  test('the pattern is seeded by the name: stable per name, different across names', () => {
    expect(wavesFor('Psychiatry')).toEqual(wavesFor('Psychiatry'));
    expect(wavesFor('Psychiatry').w).not.toEqual(wavesFor('Cardiology').w);
    wavesFor('Anything at all').n.forEach(n => expect(Number.isInteger(n) && n !== 0).toBe(true)); // seamless loop
  });
  test('tints always reach 3:1 against the page in both themes', () => {
    for (const c of ['#402525', '#374151', '#ca8a04', '#ffffff', '#000000', 'bad']) {
      expect(contrast(hexToRgb(readableTint(c, '#0d0f13', true)), hexToRgb('#0d0f13'))).toBeGreaterThanOrEqual(3);
      expect(contrast(hexToRgb(readableTint(c, '#e8eaed', false)), hexToRgb('#e8eaed'))).toBeGreaterThanOrEqual(3);
    }
  });
});
