// components/visualization/diagramContext.js
//
// Where an inline diagram sits. On the entry page (the default) a one-finger
// drag on a touch screen scrolls the PAGE past the diagram; inside a
// dedicated viewer like the Review Queue drawer there is nothing to scroll
// past, so one finger pans the diagram itself. Kept in its own tiny module
// so the drawer can set it without pulling the diagram code into the main
// bundle.
import { createContext } from 'react';

export const DiagramScrollContext = createContext({ pageScroll: true });
