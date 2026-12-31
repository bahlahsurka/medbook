// components/visualization/networkTheme.js
//
// How a Knowledge Network looks: what each fact is about (its colour and
// icon) and the size of its disc and text. The layout and NetworkNode both
// read these, so they always agree.
import { measureNode } from './nodeMetrics';

export const HUB = {
  label: { fontSize: 16, weight: 600, lineHeight: 1.25 },
  fact: { fontSize: 12.5, weight: 400, lineHeight: 1.4 },
  gap: 6, pad: 14, ring: 10, minR: 60, maxR: 112,
};
export const TEXT = {
  label: { fontSize: 15, weight: 600, lineHeight: 1.3 },
  fact: { fontSize: 13.5, weight: 400, lineHeight: 1.45 },
  gap: 2,
};
export const DISC = { near: 20, far: 17, ring: 5 }; // radius beside the main topic / further out, and the ring around it

// White icons on these reach 3:1 or more in both themes; the icon tells the
// kinds apart without colour. Same meanings as Auto format's highlights:
// green treatment, blue test, purple risk, yellow to remember.
const KINDS = {
  flag:  { name: 'Red flag',    light: '#cf3030', dark: '#dc4b45' },
  star:  { name: 'High yield',  light: '#a07800', dark: '#b98a12' },
  test:  { name: 'Test',        light: '#0e7fa6', dark: '#1a8db8' },
  treat: { name: 'Treatment',   light: '#1d8a57', dark: '#23965f' },
  risk:  { name: 'Risk or cause', light: '#8a50b5', dark: '#9a63c4' },
  idea:  { name: 'Concept',     light: '#5a6b8a', dark: '#6d7f9f' },
  // Steps of a mechanism, and what a mind map's branch holds.
  process: { name: 'Mechanism', light: '#4a63b8', dark: '#6079cf' },
  sign:  { name: 'Clinical feature', light: '#b4602a', dark: '#c06d36' },
  effect: { name: 'Consequence', light: '#b0446c', dark: '#c25a81' },
  // Points of a flowchart.
  start: { name: 'Start',       light: '#2563eb', dark: '#3570e6' },
  ask:   { name: 'Decision',    light: '#334155', dark: '#64748b' },
  step:  { name: 'Action',      light: '#4a63b8', dark: '#6079cf' },
  done:  { name: 'Outcome',     light: '#1d8a57', dark: '#23965f' },
  number: { name: 'Number',     light: '#4a63b8', dark: '#6079cf' },
  key:   { name: 'Key point',   light: '#2563eb', dark: '#3570e6' },
};
export const kindName = (kind) => KINDS[kind]?.name || '';
export const kindColor = (kind, isDark) => (KINDS[kind] || KINDS.idea)[isDark ? 'dark' : 'light'];

const TEST = /\b(x-?rays?|radiographs?|mri|ct|cta|ctpa|ultraso\w+|doppler|ecg|ekg|abg|cbc|csf|lumbar puncture|biops\w+|cultures?|angiogra\w+|imaging|scans?|d-dimer|echocardio\w+|endoscop\w+|colonoscop\w+|spirometry|serolog\w+|smear|gram stain|urinalysis|screening|troponin)\b/i;
const TREAT = /\b(antibiotics?|antivirals?|antifungals?|surg\w+|debridement|resection|drainage|therapy|treat\w*|vaccin\w+|transfusion|intubat\w+|anticoagula\w+|thrombolysis|steroids?|corticosteroids?|dialysis|iv fluids?|heparin|\w+(?:cillin|mycin|floxacin|cycline|azole|olol|pril|sartan|statin|parin|prazole|dipine|semide|thiazide|xaban))\b/i;
const NOT_GIVEN = /\b(avoid\w*|contraindicat\w*|never|not|stop|hold|discontinu\w+|without|fail\w*|resist\w+)\b/i;
const RISK = /\b(risk factors?|risks? (?:of|for)|raises? the risk|increases? risk|caused by|causes? of|due to)\b/i;

/** What a fact is about, from its category and its own heading; 'idea' (no claim) whenever unsure. */
export function kindOf(category, label) {
  if (category === 'red_flag') return 'flag';
  if (category === 'high_yield') return 'star';
  const text = String(label || '');
  if (RISK.test(text)) return 'risk';
  const test = text.search(TEST), treat = NOT_GIVEN.test(text) ? -1 : text.search(TREAT);
  if (test < 0 && treat < 0) return 'idea';
  return treat < 0 || (test >= 0 && test < treat) ? 'test' : 'treat';
}

const BRANCH_KINDS = [
  ['flag', /\b(red flags?|emergenc\w+|urgent|when to refer|danger signs?)\b/i],
  ['effect', /\b(complication\w*|prognos\w+|outcomes?|sequelae|consequences?|progression|mortality)\b/i],
  ['treat', /\b(manag\w+|treat\w*|therap\w+|drugs?|medications?|prevention|prophylaxis|surgery)\b/i],
  ['test', /\b(diagnos\w+|investigat\w+|tests?|testing|work-?up|imaging|labs?|laborator\w+|criteria|screening|evaluation|assessment)\b/i],
  ['sign', /\b(features?|presentation|symptoms?|signs?|findings?|manifestations?|exam\w*|history)\b/i],
  ['process', /\b(mechanisms?|patho\w+|physiology|types?|stages?|phases?|classification)\b/i],
  ['risk', /\b(causes?|risks?|etiolog\w+|aetiolog\w+|exposures?|triggers?|epidemiolog\w+)\b/i],
];
/** What a mind map's branch holds, from its category and heading ("Management" is treatment). */
export function branchKindOf(category, label) {
  const own = kindOf(category, label);
  if (own === 'flag' || own === 'star') return own;
  return BRANCH_KINDS.find(([, words]) => words.test(String(label || '')))?.[0] || own;
}

export const FACT_MAX_CHARS = 170; // longer facts are cut with "…"; tapping shows the rest
export function cutFact(fact) {
  if (fact.length <= FACT_MAX_CHARS) return fact;
  return `${fact.slice(0, FACT_MAX_CHARS).replace(/\s+\S*$/, '').replace(/[,;:.]$/, '')}…`;
}

const measured = (text, spec, maxWidth) => measureNode(text, { ...spec, padX: 0, padY: 0, minWidth: 0, maxWidth });

/** Size of a fact's text (heading, and the line under it) wrapped to `maxWidth`. */
export function measureCaption(label, fact, maxWidth) {
  const a = measured(label, TEXT.label, maxWidth), b = fact ? measured(fact, TEXT.fact, maxWidth) : null;
  return { w: Math.max(a.width, b?.width || 0), h: a.height + (b ? b.height + TEXT.gap : 0) };
}

// Text beside a disc in the other types, by how much it matters.
export const LEVELS = {
  lead: { label: { fontSize: 18, weight: 600, lineHeight: 1.3 }, fact: TEXT.fact },
  head: { label: { fontSize: 16, weight: 600, lineHeight: 1.3 }, fact: TEXT.fact },
  row: TEXT,
  leaf: { label: { fontSize: 14, weight: 500, lineHeight: 1.4 }, fact: { fontSize: 13, weight: 400, lineHeight: 1.45 } },
};
export const PRE = {
  verb: { fontSize: 12.5, weight: 500, lineHeight: 1.35, padX: 0, padY: 0 },
  condition: { fontSize: 13, weight: 600, lineHeight: 1.35, padX: 9, padY: 3 },
  gap: 5,
};

/** A link written out reads like the fact above it, a little firmer. */
export const linkSpec = (spec) => ({ ...spec.fact, weight: 500 });

/**
 * Text beside a disc of radius `r`: how it got here (`pre`), heading, fact and
 * links elsewhere. `top` places it against the disc's centre: centred when
 * short, otherwise starting level with the disc and running on below.
 */
export function measureStack({ pre, preStyle, label, fact, links = [] }, level, r, maxWidth) {
  const spec = LEVELS[level];
  const a = measured(label, spec.label, maxWidth);
  const rest = [...(fact ? [measured(fact, spec.fact, maxWidth)] : []), ...links.map(s => measured(s, linkSpec(spec), maxWidth))];
  const p = pre ? measureNode(pre, { ...PRE[preStyle], minWidth: 0, maxWidth }) : null;
  const body = a.height + rest.reduce((n, m) => n + m.height + TEXT.gap, 0);
  const above = p ? p.height + PRE.gap : 0;
  return { w: Math.max(a.width, p?.width || 0, ...rest.map(m => m.width)), h: above + body, top: -Math.min(body / 2, Math.max(r - 2, 11)) - above };
}

/** Smallest circle the main topic's text fits in; the fact is left out if it would need too big a one. */
export function measureHub(label, fact) {
  const fit = (withFact) => {
    let best = null;
    for (let w = 92; w <= 184; w += 6) {
      const a = measured(label, HUB.label, w), b = withFact ? measured(fact, HUB.fact, w) : null;
      const h = a.height + (b ? b.height + HUB.gap : 0);
      const wide = Math.max(a.width, b?.width || 0);
      const r = Math.max(HUB.minR, Math.ceil(Math.hypot(wide, h) / 2) + HUB.pad);
      if (!best || r < best.r) best = { r, w };
    }
    return best;
  };
  const full = fact ? fit(true) : null;
  return full && full.r <= HUB.maxR ? { ...full, showsFact: true } : { ...fit(false), showsFact: false };
}
