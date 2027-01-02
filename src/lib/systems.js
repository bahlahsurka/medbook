import { supabase } from './supabase';
import { DEFAULT_SYSTEMS } from './defaultSystems';

export { DEFAULT_SYSTEMS };

const cacheKey = (userId) => `medbook_systems_${userId}`;

export function cachedSystems(userId) {
  try {
    const v = JSON.parse(localStorage.getItem(cacheKey(userId)) || 'null');
    return Array.isArray(v) && v.length ? v : null;
  } catch { return null; }
}

export function cacheSystems(userId, systems) {
  try { localStorage.setItem(cacheKey(userId), JSON.stringify(systems)); } catch {}
}

// Loads the user's systems. A user with no saved row gets the defaults.
// A failed request THROWS instead of quietly returning the defaults: the
// old fallback let a flaky mobile connection show the default list, and the
// next save from Manage systems then overwrote the user's real list with it
// (their custom systems vanished and had to be added again).
export async function loadSystems(userId) {
  const { data, error } = await supabase
    .from('user_systems')
    .select('systems')
    .eq('user_id', userId)
    .maybeSingle(); // a new user has no row yet: no 406
  if (error) throw new Error(error.message || 'Could not load systems');
  const systems = data?.systems?.length ? data.systems : DEFAULT_SYSTEMS;
  cacheSystems(userId, systems);
  return systems;
}

// Save systems to Supabase (upsert)
export async function saveSystems(userId, systems) {
  const { error } = await supabase
    .from('user_systems')
    .upsert({ user_id: userId, systems, updated_at: new Date().toISOString() },
             { onConflict: 'user_id' });
  if (error) throw new Error(error.message);
  cacheSystems(userId, systems);
}
