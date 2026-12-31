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

const measured = (text, spec, maxWidth) => measureNode(text, { ...spec, padX: 0, padY: 0, minWidth: 0, maxWidth });

/** Size of a fact's text (heading, and the line under it) wrapped to `maxWidth`. */
export function measureCaption(label, fact, maxWidth) {
  const a = measured(label, TEXT.label, maxWidth), b = fact ? measured(fact, TEXT.fact, maxWidth) : null;
  return { w: Math.max(a.width, b?.width || 0), h: a.height + (b ? b.height + TEXT.gap : 0) };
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
