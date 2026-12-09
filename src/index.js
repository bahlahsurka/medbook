import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ThemeProvider } from './lib/theme';
import { initInstallPrompt } from './lib/installPrompt';
import { installBrokenImageFallback } from './lib/brokenImages';

// Remember the browser's install offer for the landing page's Install button.
initInstallPrompt();

// A missing entry image shows a quiet placeholder, not a broken-image icon.
installBrokenImageFallback();

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </React.StrictMode>
);
