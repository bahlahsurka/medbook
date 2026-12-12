import React from 'react';
import ReactDOM from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import App from './App';
import './styles/motion.css';
import { BackStackProvider } from './lib/backStack';
import { ThemeProvider } from './lib/theme';
import { initInstallPrompt } from './lib/installPrompt';
import { installBrokenImageFallback } from './lib/brokenImages';

// Remember the browser's install offer for the landing page's Install button.
initInstallPrompt();

// A missing entry image shows a quiet placeholder, not a broken-image icon.
installBrokenImageFallback();

// Client-side routing (React Router's data router): every screen has its own
// URL so Back/Forward move between screens instead of leaving the app. One
// catch-all route: App.js reads the path itself (see lib/appRoutes.js), which
// keeps the app a single page with one shell. The data router (rather than
// <BrowserRouter>) is what provides useBlocker, used to keep the "discard
// unsaved changes?" prompt when Back would leave an entry mid-edit.
// BackStackProvider: Back closes overlays first (lib/backStack.js).
const router = createBrowserRouter([{ path: '*', element: <BackStackProvider><App /></BackStackProvider> }], {
  future: {
    v7_relativeSplatPath: true,
    v7_fetcherPersist: true,
    v7_normalizeFormMethod: true,
    v7_partialHydration: true,
    v7_skipActionErrorRevalidation: true,
  },
});

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <ThemeProvider>
      <RouterProvider router={router} future={{ v7_startTransition: true }} />
    </ThemeProvider>
  </React.StrictMode>
);
