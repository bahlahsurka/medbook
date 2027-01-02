// lib/recall/text.js — reading a note and comparing answers, without AI.
// Used by the browser (fill-the-gap questions, marking offline) and by the
// server (checking that an AI question really comes from the note).
import { splitRich, wordsOf } from '../highlights.js';

export const MIN_NOTE_CHARS = 40; // the same floor Key Points uses: below this there is nothing to ask

/** The note's words, without formatting marks. */
export const plainNote = (notes) => wordsOf(splitRich(String(notes || '')));
export const hasEnoughText = (notes) => plainNote(notes).replace(/https?:\/\/\S+/g, '').trim().length >= MIN_NOTE_CHARS;

/** Sentences and bullet lines, each an exact piece of the note. */
export function noteLines(plain) {
  return String(plain || '').replace(/([.!?])\s+(?=[A-Z0-9])/g, '$1\n').split(/\n+/)
    .map(s => s.replace(/^[\s•\-*#>]+/, '').trim())
    .filter(s => s.length >= 12);
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** `line` exactly as it stands in the note (only spacing and capitals may differ), or null. */
export function findInNote(plain, line) {
  const words = String(line || '').trim().replace(/^["'“”‘’=•\-\s]+|["“”=\s]+$/g, '').split(/\s+/).filter(Boolean);
  if (!words.length || words.join('').length < 3) return null;
  const quotes = (w) => escape(w).replace(/['‘’]/g, "['‘’]").replace(/["“”]/g, '["“”]').replace(/[-–—]/g, '[-–—]');
  const m = new RegExp(words.map(quotes).join('\\s+'), 'i').exec(plain);
  return m ? m[0] : null;
}

// ── Comparing words ──────────────────────────────────────────────────────
const STOP = new Set(('the a an and or of to in on for with is are was were be been this that it as by at from has have had but if than then into '
  + 'their its also can will such these those which who what when due very usually often typically commonly most more may patient patients').split(' '));
const PHRASES = {
  bp: 'blood pressure', hr: 'heart rate', rr: 'respiratory rate', wbc: 'white cell', rbc: 'red cell', hb: 'hemoglobin', hgb: 'hemoglobin', plt: 'platelet',
  mi: 'myocardial infarction', af: 'atrial fibrillation', afib: 'atrial fibrillation', chf: 'heart failure', hf: 'heart failure', ckd: 'chronic kidney disease',
  aki: 'acute kidney injury', copd: 'chronic obstructive pulmonary disease', tb: 'tuberculosis', uti: 'urinary tract infection', pe: 'pulmonary embolism',
  dvt: 'deep vein thrombosis', dm: 'diabetes mellitus', t1dm: 'type 1 diabetes mellitus', t2dm: 'type 2 diabetes mellitus', dka: 'diabetic ketoacidosis',
  iv: 'intravenous', im: 'intramuscular', po: 'oral', sc: 'subcutaneous', cxr: 'chest xray', ecg: 'electrocardiogram', ekg: 'electrocardiogram',
  tte: 'transthoracic echocardiogram', echo: 'echocardiogram', csf: 'cerebrospinal fluid', lp: 'lumbar puncture', sob: 'dyspnea', abx: 'antibiotic',
  tx: 'treatment', rx: 'treatment', dx: 'diagnosis', hx: 'history', fhx: 'family history', sx: 'symptom', gfr: 'glomerular filtration rate',
  pcos: 'polycystic ovary syndrome', gerd: 'gastroesophageal reflux disease', ibd: 'inflammatory bowel disease', sle: 'systemic lupus erythematosus',
  ra: 'rheumatoid arthritis', oa: 'osteoarthritis', nsaid: 'nonsteroidal antiinflammatory drug', ocp: 'oral contraceptive pill', cabg: 'coronary bypass',
  hypokalemia: 'low potassium', hyperkalemia: 'high potassium', hyponatremia: 'low sodium', hypernatremia: 'high sodium', hypocalcemia: 'low calcium',
  hypercalcemia: 'high calcium', hypoglycemia: 'low glucose', hyperglycemia: 'high glucose', hypomagnesemia: 'low magnesium', hypophosphatemia: 'low phosphate',
  hyperphosphatemia: 'high phosphate', hypertension: 'high blood pressure', htn: 'high blood pressure', hypotension: 'low blood pressure',
  tachycardia: 'high heart rate', bradycardia: 'low heart rate', leukocytosis: 'high white cell', leukopenia: 'low white cell', thrombocytopenia: 'low platelet',
  anemia: 'low hemoglobin', hypoalbuminemia: 'low albumin', hyperuricemia: 'high uric acid', hypoxia: 'low oxygen', hypoxemia: 'low oxygen',
};
const SAME = {};
'raised elevated increased increase higher elevation rise rises increases'.split(' ').forEach(w => { SAME[w] = 'high'; });
'reduced decreased decrease lower suppressed diminished reduction decreases'.split(' ').forEach(w => { SAME[w] = 'low'; });
'shortness breathlessness dyspnoea'.split(' ').forEach(w => { SAME[w] = 'dyspnea'; });
Object.assign(SAME, { sugar: 'glucose', renal: 'kidney', hepatic: 'liver', cardiac: 'heart', k: 'potassium', na: 'sodium', leucocyte: 'white', leukocyte: 'white',
  first: '1', second: '2', third: '3', one: '1', two: '2', three: '3', four: '4', five: '5' });

// British and American spelling end up the same on both sides.
const spell = (w) => w.replace(/ae|oe/g, 'e').replace(/our$/, 'or').replace(/ours$/, 'ors').replace(/is(e|ed|es|ing|ation)$/, 'iz$1')
  .replace(/ys(e|ed|es|ing)$/, 'yz$1').replace(/([bt])re$/, '$1er').replace(/ph/g, 'f').replace(/ll/g, 'l');
const singular = (w) => (w.length > 4 && /[^sui]s$/.test(w) ? w.slice(0, -1) : w);
const lookup = (w) => { const s = w.replace(/ae|oe/g, 'e'); return PHRASES[s] || PHRASES[singular(s)] || SAME[s] || SAME[w] || null; };

/** The words that matter, in one common form. */
export function words(text) {
  const raw = String(text || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/↑/g, ' high ').replace(/↓/g, ' low ').replace(/\bk\+/g, ' potassium ').replace(/\bna\+/g, ' sodium ').replace(/\bca(2\+|\+\+)/g, ' calcium ')
    .replace(/x-ray/g, 'xray').replace(/(\d),(?=\d{3}\b)/g, '$1').match(/\d+(?:\.\d+)?|[a-z][a-z0-9]*/g) || [];
  return raw.flatMap(w => (lookup(w) || w).split(' ')).filter(w => !STOP.has(w)).map(w => singular(spell(w)));
}

function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = null, prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (before && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1); // swapped letters
    }
    before = prev; prev = row;
  }
  return prev[b.length];
}
// Words that look like a slip of each other but mean something else.
const OPPOSITE = [['hypo', 'hyper'], ['inter', 'intra'], ['abd', 'add'], ['aff', 'eff'], ['infra', 'supra'], ['pre', 'pro'], ['endo', 'exo'], ['macro', 'micro']];
const opposite = (a, b) => OPPOSITE.some(([x, y]) => (a.startsWith(x) && b.startsWith(y)) || (a.startsWith(y) && b.startsWith(x)));
/** The same word, allowing a slip of the keyboard. Numbers must be exact. */
export function sameWord(a, b) {
  if (a === b) return true;
  if (/\d/.test(a + b) || Math.min(a.length, b.length) < 6 || opposite(a, b)) return false;
  return distance(a, b, 2) <= (Math.min(a.length, b.length) >= 9 ? 2 : 1);
}

const DIRECTION = ['high', 'low'];
const NEGATION = ['no', 'not', 'without', 'never', 'avoid', 'except', 'unless'];
/** 'all', 'some' or 'none' of the phrase is in the answer. 'some' also means: not safe to say. */
export function compare(answerWords, phrase, knownWords) {
  const want = [...new Set(words(phrase))];
  if (!want.length || !answerWords.length) return 'none';
  // A word that stands in the note itself is that word, not a slip of another.
  const hit = (w) => answerWords.some(a => a === w || (sameWord(a, w) && !(knownWords && knownWords.has(a))));
  const found = want.filter(hit).length;
  if (!found) return 'none';
  if (found < want.length) return 'some';
  const clash = (list) => list.some(w => answerWords.includes(w) !== want.includes(w));
  if (want.some(w => DIRECTION.includes(w)) && (clash(DIRECTION) || DIRECTION.every(d => want.includes(d)))) return 'some';
  return clash(NEGATION) ? 'some' : 'all';
}

export const scoreOf = (points) => {
  const got = points.filter(Boolean).length;
  return got === points.length ? 'got' : got * 2 >= points.length ? 'partly' : 'missed';
};

/**
 * Marks an answer on the device.
 * { sure: true, result, points } when it's certain; { sure: false, points }
 * (null = can't tell) when the AI, or the student, has to decide.
 */
export function markLocally(question, answer) {
  const given = words(answer);
  if (!given.length) return { sure: true, result: 'missed', points: question.answer.points?.map(() => false) };
  const known = new Set(words(question.source_line));
  if (question.kind === 'facts') {
    const points = question.answer.points.map(p => {
      const seen = [p.text, ...(p.accept || [])].map(x => compare(given, x, known));
      return seen.includes('all') ? true : null;
    });
    return points.every(Boolean) ? { sure: true, result: 'got', points } : { sure: false, points };
  }
  const right = [question.answer.text, ...(question.answer.accept || [])].some(x => compare(given, x, known) === 'all');
  return right ? { sure: true, result: 'got' } : { sure: false };
}

// ── Fill-the-gap questions made on the device ────────────────────────────
const DULL = new Set(('patient patients treatment management diagnosis disease syndrome condition include includes including present presents presentation '
  + 'common commonly cause causes caused usually often because should would could after before during through within without between increase increased '
  + 'decrease decreased associated first second about there where other another which while normal abnormal important management option answer correct '
  + 'incorrect question explanation symptoms symptom clinical features feature history years months weeks hours therapy further testing '
  + 'results result found shows typical typically likely unlikely indicated example therefore however severe acute chronic '
  // Ordinary words: a blank here tests the sentence, not the medicine.
  + 'possible recommended characteristic characterized characteristics candidates candidate operation occurs occur occurring occurred multiple single several '
  + 'suitable appropriate adequate available necessary required requires require additional similar different difference various certain particular specific '
  + 'general generally frequent frequently usual mostly mainly especially commonly rarely related includes involved involves involving develop develops '
  + 'developed developing continue continued receive received given used using used helpful useful unclear known called consists consist based result resulting '
  + 'leads leading causing caused followed following prior early later younger older elderly adults women children people infants individual individuals '
  + 'factor factors finding findings examination evaluation approach method effect effects affect affects affected function number amount level levels higher lower '
  + 'greater strongly virtually nearly almost although since until unless whether despite contrast addition further example examples performed presence absence '
  + 'initial initially primary secondary condition conditions disorder disorders problem medication medications medicine agent agents drugs choice preferred best '
  + 'remain remains reserved physical these those their there which where being having makes making helps allow allows prevent prevents suggest suggests suggestive consistent').split(' '));
const title = (entry) => new Set(words(entry.title));

/** Up to `max` questions: highlighted lines first, then lines the Key Points use, then the rest. */
export function makeGaps(entry, max = 4) {
  const notes = String(entry.notes || ''), plain = plainNote(notes);
  if (!hasEnoughText(notes)) return [];
  const lines = noteLines(plain).filter(l => l.length <= 320 && !/\?$/.test(l));
  const inTitle = title(entry);
  const marked = (Array.isArray(entry.highlights) ? entry.highlights : []).map(h => plainNote(notes.slice(h?.start, h?.end)).trim()).filter(Boolean);
  const key = (entry.ai_sections?.keyPoints?.content?.sections || []).flatMap(s => s?.bullets || []).map(b => new Set(words(b?.text))).filter(s => s.size);
  const score = (line) => {
    if (marked.some(m => line.includes(m) || (m.length > 20 && m.includes(line)))) return 3;
    const w = [...new Set(words(line))];
    return key.some(k => w.filter(x => k.has(x)).length >= Math.max(3, w.length * 0.5)) ? 2 : 1;
  };
  const pick = (line) => {
    const inMark = marked.filter(m => line.includes(m)).join(' ');
    const once = [...line.matchAll(/[\p{L}][\p{L}'’-]{4,}/gu)].map(m => m[0]).filter(w => !DULL.has(w.toLowerCase())
      && !words(w).some(x => inTitle.has(x)) && words(w).length
      && !/ly$/i.test(w)
      // once only, counting its plural and close relatives, or the rest of the line gives it away
      && line.toLowerCase().split(/[^\p{L}]+/u).filter(x => x.slice(0, 7) === w.toLowerCase().slice(0, 7)).length === 1);
    const worth = (w) => w.length + (inMark.includes(w) ? 20 : 0) + (/(?:itis|osis|emia|aemia|pathy|ectomy|oma|ine|ol|ide|cillin|mycin|pril|sartan|statin|azole)$/i.test(w) ? 6 : 0);
    return once.sort((a, b) => worth(b) - worth(a))[0];
  };
  const out = [], used = new Set();
  for (const line of lines.map((l, i) => [l, score(l), i]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map(x => x[0])) {
    const word = pick(line);
    const stem = word?.toLowerCase().slice(0, 7);
    if (!word || used.has(stem)) continue;
    used.add(stem);
    out.push({ kind: 'gap', prompt: line.replace(word, '____'), options: [], answer: { text: word, accept: [] }, source_line: line });
    if (out.length === max) break;
  }
  return out;
}
