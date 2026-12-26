// components/profile/road/vars.js — useTheme() tokens as the custom properties
// road.css and the Dashboard's plan panel read.
import { mutedText } from '../fields';

export function roadVars(t, isDark) {
  return { '--bg': t.bg, '--sf': t.surface, '--s2': isDark ? t.surface2 : t.surface3, '--bd': t.border, '--tx': t.text, '--t2': t.text2, '--t3': mutedText(t),
    '--ac': t.accent, '--acT': isDark ? t.navActiveText : '#1d4ed8', '--soft': isDark ? '#4a689f' : '#8fb1f3', '--red': isDark ? '#e8504c' : t.danger,
    '--late': isDark ? '#d9b566' : '#c2570c', '--sh': t.shadowStrong, '--ov': t.overlay, '--cs': t.name };
}
