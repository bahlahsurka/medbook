// components/landing/gsap.js
//
// The landing page's one motion engine: GSAP with ScrollTrigger (scroll
// choreography, pinning) and Flip (tiles rearranging). Imported only by the
// landing page, which App.js loads lazily, so none of this reaches the
// signed-in app's bundle. The dist/ builds are used so Jest (which doesn't
// transform node_modules) can load them too.
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/dist/ScrollTrigger';
import { Flip } from 'gsap/dist/Flip';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(ScrollTrigger, Flip, useGSAP);

// The scroll-driven "cinematic" treatment (pinned scenes, scrubbed
// timelines) runs only on laptop-and-up screens for visitors who haven't
// asked for reduced motion; everyone else gets the same content, composed
// statically, with at most simple entrance reveals.
export const CINEMATIC = '(min-width: 1024px) and (prefers-reduced-motion: no-preference)';
export const GENTLE = '(max-width: 1023.98px) and (prefers-reduced-motion: no-preference)';
export const MOTION_OK = '(prefers-reduced-motion: no-preference)';

export { gsap, ScrollTrigger, Flip, useGSAP };
