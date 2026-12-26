import { waapi, stagger } from 'animejs';
import { prefersReducedMotion } from './motion';
import { getReduceAnimations } from './motionPrefs';

// anime.js for the whole app, through one door. Its `waapi` engine runs on
// the browser's own compositor, so movement stays smooth while React works.
// Only opacity and transform are animated, and nothing moves when the
// student (or their device) asked for less motion.
const EASE = 'cubic-bezier(.23,1,.32,1)';
const still = (targets) => !targets || prefersReducedMotion() || getReduceAnimations() || typeof Element.prototype.animate !== 'function';

/** Rises elements into place one after another (a list that just arrived). */
export function riseIn(targets, { distance = 10, duration = 320, step = 45 } = {}) {
  if (still(targets) || !targets.length) return;
  waapi.animate(targets, {
    opacity: [0, 1],
    transform: [`translateY(${distance}px)`, 'translateY(0px)'],
    duration, delay: stagger(step), ease: EASE,
  }).then(a => a.revert()); // leave no inline styles behind
}

/** One element whose content was just swapped (reading to editing, or back). */
export const settleIn = (el) => riseIn(el ? [el] : null, { distance: 4, duration: 200 });
