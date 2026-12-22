// components/nav/navItems.js — the app's main destinations (view ids
// are App.js's own; behaviour is unchanged). `short` is the rail label.
import { IconSearch, IconRepeat, IconCards, IconChart, IconTrendUp, IconUser } from '../../lib/icons';

export const NAV_ITEMS = [
  { id: 'search', label: 'Global Search', short: 'Search', Icon: IconSearch },
  { id: 'review', label: 'Review Queue', short: 'Review', Icon: IconRepeat },
  { id: 'cards', label: 'Flashcards', short: 'Cards', Icon: IconCards },
  { id: 'stats', label: 'Dashboard', short: 'Dashboard', Icon: IconChart },
  { id: 'insights', label: 'Insights', short: 'Insights', Icon: IconTrendUp },
  { id: 'profile', label: 'Profile', short: 'Profile', Icon: IconUser },
];
