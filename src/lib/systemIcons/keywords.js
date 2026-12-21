// lib/systemIcons/keywords.js
//
// Which catalogue icon a system gets, worked out instantly from its name.
// System names are the user's own (any subject, renamed any time), so this
// is a best guess from keywords; names it can't place go to the AI
// classifier (api/classify-system-icon.mjs) once, and the answer is stored
// on the system together with the name it was computed for.
//
// Rules run in order and the first match wins, so the specific ones come
// first ("Neurosurgery" is the brain, not a scalpel; "Forensic Toxicology"
// is poison, not the scales).
//   stems: matched anywhere in the lower-cased name ("cardio" in "Cardiology")
//   words: matched as whole words only, for short names that would
//          otherwise hit inside other words ("ENT" vs "patient", "oral" vs
//          "behavioral", "GI" vs "biology")
import { ICON_CATALOGUE } from './catalogue.js';

export const GENERIC_ICON = 'study';
export const ICON_IDS = ICON_CATALOGUE.map(i => i.id);
const ICON_SET = new Set(ICON_IDS);
export const isIconId = (id) => typeof id === 'string' && ICON_SET.has(id);

const RULES = [
  // Dental first: "oral", "ortho…" and "patho…" mean something else elsewhere.
  { icon: 'braces', stems: ['orthodont'] },
  { icon: 'dental-implant', stems: ['prosthodont', 'implantolog', 'dental implant'] },
  { icon: 'tooth-care', stems: ['periodont', 'dental hyg', 'preventive dent'] },
  { icon: 'skull', stems: ['maxillofac'] },
  { icon: 'tooth', stems: ['dental', 'dentist', 'endodont', 'odont', 'pedodont'], words: ['oral', 'tooth', 'teeth', 'dentistry', 'gums'] },
  { icon: 'mouth', words: ['mouth'] },
  // Medicine.
  { icon: 'poison', stems: ['toxicolog', 'poison', 'overdose'], words: ['tox'] },
  { icon: 'heart', stems: ['cardio', 'cardiac', 'heart', 'coronary'] },
  { icon: 'brain', stems: ['neuro', 'brain'] },
  { icon: 'mind', stems: ['psych', 'mental', 'behavio'] },
  { icon: 'lungs', stems: ['pulm', 'respir', 'lung', 'thorac'], words: ['chest'] },
  { icon: 'bladder', stems: ['urolog', 'urinary'] },
  { icon: 'kidney', stems: ['renal', 'nephro', 'kidney'] },
  { icon: 'liver', stems: ['hepat', 'liver'] },
  { icon: 'pancreas', stems: ['pancrea'] },
  { icon: 'intestine', stems: ['colorectal', 'bowel', 'intestin'] },
  { icon: 'stomach', stems: ['gastro', 'digest'], words: ['gi'] },
  { icon: 'skin', stems: ['derm', 'skin'] },
  { icon: 'eye', stems: ['ophthal', 'optom', 'vision'], words: ['eye', 'eyes'] },
  { icon: 'ear', stems: ['otolaryng', 'otorhin', 'audiol'], words: ['ent', 'ear', 'ears'] },
  { icon: 'thyroid', stems: ['endocrin', 'thyroid', 'diabet', 'hormon'] },
  { icon: 'blood-drop', stems: ['haem', 'hemat', 'hemo', 'blood', 'transfus', 'oncol', 'cancer'], words: ['onc', 'heme'] },
  { icon: 'joint', stems: ['joint'] },
  { icon: 'spine', stems: ['spine', 'spinal'] },
  { icon: 'bone', stems: ['ortho', 'musculo', 'rheum', 'bone', 'fractur', 'sports med'], words: ['msk'] },
  { icon: 'uterus', stems: ['obgyn', 'ob/gyn', 'obstet', 'gyn', 'reproduct', 'uter', 'fertil', 'matern'], words: ['og', 'o&g'] },
  { icon: 'baby', stems: ['paed', 'pediat', 'neonat', 'child'] },
  { icon: 'elderly', stems: ['geriat', 'elder', 'ageing', 'aging'] },
  { icon: 'virus', stems: ['virol', 'virus'] },
  { icon: 'microbe', stems: ['infect', 'microbio', 'bacter', 'parasit'], words: ['id'] },
  { icon: 'antibody', stems: ['immun', 'allerg'] },
  { icon: 'syringe', stems: ['anaesth', 'anesth', 'vaccin'] },
  { icon: 'pill', stems: ['pharm', 'drug', 'therapeut'] },
  { icon: 'heartbeat', stems: ['critical care', 'intensive care', 'resusc'], words: ['icu'] },
  { icon: 'ambulance', stems: ['emergency', 'trauma', 'prehospital'], words: ['ed', 'er', 'em', 'a&e'] },
  { icon: 'xray', stems: ['radiol', 'imaging'] },
  { icon: 'scalpel', stems: ['surg'] },
  { icon: 'microscope', stems: ['patholog', 'histol', 'cytol'] },
  { icon: 'dna', stems: ['genet', 'genom', 'molecular'] },
  { icon: 'enzyme', stems: ['biochem', 'metabol'] },
  { icon: 'cell', stems: ['cell biol', 'embryol'] },
  { icon: 'skeleton', stems: ['anatom'] },
  { icon: 'body', stems: ['physiol'] },
  { icon: 'chart', stems: ['biostat', 'statist', 'epidem'] },
  { icon: 'globe', stems: ['public health', 'global health', 'community', 'preventive'] },
  { icon: 'scales', stems: ['ethic', 'forensic', 'legal', 'jurisprud'], words: ['law'] },
  { icon: 'stethoscope', stems: ['internal med', 'family med', 'general pract', 'primary care'], words: ['gp', 'medicine'] },
];

/** The catalogue id the keyword rules give this name, or null. */
export function keywordIconFor(name) {
  const lower = String(name || '').toLowerCase();
  if (!lower.trim()) return null;
  const words = new Set(lower.split(/[^a-z0-9&/]+/).filter(Boolean));
  for (const rule of RULES) {
    if (rule.stems?.some(s => lower.includes(s))) return rule.icon;
    if (rule.words?.some(w => words.has(w))) return rule.icon;
  }
  return null;
}

/**
 * The icon to draw for a system, and where it came from:
 *   manual  — chosen in Edit cover (never overwritten)
 *   keyword — the rules above
 *   ai      — the classifier's stored answer for this exact name
 *   pending — no answer yet (or it failed): the generic study icon for now
 */
export function resolveSystemIcon(system) {
  if (!system) return { id: GENERIC_ICON, source: 'pending' };
  if (system.iconSource === 'manual' && isIconId(system.iconId)) return { id: system.iconId, source: 'manual' };
  const kw = keywordIconFor(system.name);
  if (kw) return { id: kw, source: 'keyword' };
  if (system.iconSource === 'ai' && isIconId(system.iconId) && system.iconFor === system.name) {
    return { id: system.iconId, source: 'ai' };
  }
  return { id: GENERIC_ICON, source: 'pending' };
}

/** Systems that still need the AI classifier (no keyword, no current answer). */
export const needsClassifier = (system) => resolveSystemIcon(system).source === 'pending';
