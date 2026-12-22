// lib/starterSystems.js — a suggested first list of systems for a NEW user's
// exam. Only a starting point: onboarding shows it for editing before
// anything is saved, and it is never applied to an existing list.
import { DEFAULT_SYSTEMS, cacheSystems } from './systems';
import { supabase } from './supabase';

const PALETTE = ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#0f766e', '#92400e', '#4338ca'];
const known = new Map(DEFAULT_SYSTEMS.map(s => [s.name, s]));
const make = (names) => names.map((name, i) => known.get(name) || { name, color: PALETTE[i % PALETTE.length], custom: true });

const STEP_1 = ['Anatomy', 'Biochemistry', 'Physiology', 'Pathology', 'Pharmacology', 'Microbiology', 'Immunology', 'Behavioral Science',
  'Cardiology', 'Pulmonology', 'Gastroenterology', 'Nephrology', 'Neurology', 'Endocrinology', 'Hematology & Oncology',
  'Musculoskeletal', 'Dermatology', 'Reproductive (Male & Female)', 'Psychiatry', 'Biostatistics & Epidemiology', 'Ethics & Law'];
const INDIA_PG = ['Anatomy', 'Physiology', 'Biochemistry', 'Pathology', 'Pharmacology', 'Microbiology', 'Forensic Medicine',
  'Community Medicine', 'Internal Medicine', 'Surgery', 'Obstetrics & Gynecology', 'Pediatrics', 'Ophthalmology', 'ENT',
  'Orthopedics', 'Dermatology', 'Psychiatry', 'Radiology', 'Anesthesiology'];
const DENTAL = ['Dental Anatomy', 'Dental Materials', 'Oral Pathology', 'Oral Medicine & Radiology', 'Oral Surgery', 'Periodontics',
  'Prosthodontics', 'Endodontics', 'Orthodontics', 'Pediatric Dentistry', 'Public Health Dentistry', 'Anatomy', 'Biochemistry',
  'Pharmacology', 'Microbiology'];
const CLINICAL = DEFAULT_SYSTEMS.map(s => s.name).filter(n => !['Anatomy', 'Biochemistry'].includes(n));

const BY_EXAM = { step1: STEP_1, step2ck: CLINICAL, step3: CLINICAL, plab: CLINICAL, neetpg: INDIA_PG, inicet: INDIA_PG, dental: DENTAL };

export const suggestedSystems = (exam) => (BY_EXAM[exam] ? make(BY_EXAM[exam]) : DEFAULT_SYSTEMS);

/**
 * Saves a new user's first list. INSERT, never upsert: if the account already
 * has a list, the database refuses and the existing one is left untouched.
 * Resolves to the saved list, or null when there already was one.
 */
export async function createFirstSystems(userId, systems) {
  const { error } = await supabase.from('user_systems').insert({ user_id: userId, systems });
  if (error?.code === '23505') return null;
  if (error) throw new Error("Couldn't save your systems. Check your connection and try again.");
  cacheSystems(userId, systems);
  return systems;
}
