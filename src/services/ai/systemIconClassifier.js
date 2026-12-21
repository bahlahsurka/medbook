// services/ai/systemIconClassifier.js
//
// Prompt, schema and validator for api/classify-system-icon.mjs: given a
// study-system name, pick exactly one icon id from the fixed catalogue.
// Only the name and the ids go to the provider; nothing else of the user's.
import { ICON_CATALOGUE } from '../../lib/systemIcons/catalogue.js';

export const ICON_IDS = ICON_CATALOGUE.map(i => i.id);
export const GENERIC_ICON = 'study';
const ID_SET = new Set(ICON_IDS);

export const CLASSIFY_ICON_SCHEMA = {
  type: 'object',
  properties: { icon: { type: 'string', enum: ICON_IDS } },
  required: ['icon'],
  additionalProperties: false,
};

export const CLASSIFY_ICON_SYSTEM_INSTRUCTION = `You choose a small line icon for a subject a medical or dental student studies. You get the subject's name and a fixed list of icon ids. Answer with the ONE id that best represents the subject. If nothing fits well, answer "${GENERIC_ICON}". Return only JSON: {"icon":"<id>"}.`;

export function buildClassifyIconPrompt(name) {
  const list = ICON_CATALOGUE.map(i => `${i.id} (${i.label})`).join(', ');
  return `Subject name: ${JSON.stringify(String(name).slice(0, 80))}\n\nIcon ids: ${list}`;
}

/** Parses the model's answer; anything not in the catalogue becomes the generic icon. */
export function parseIconAnswer(raw) {
  const text = String(raw || '');
  let id = null;
  try {
    const start = text.indexOf('{'); const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) id = JSON.parse(text.slice(start, end + 1))?.icon;
  } catch { /* fall through to a bare id */ }
  if (typeof id !== 'string') id = text.trim().replace(/^["']|["']$/g, '');
  id = id.trim().toLowerCase();
  return ID_SET.has(id) ? id : GENERIC_ICON;
}
