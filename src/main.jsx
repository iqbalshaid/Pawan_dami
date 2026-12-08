import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { StoreProvider } from './store.jsx';
import './styles.css';

// After a new deploy the file names of the app change; a tab opened before it asks for old files that are gone
// ("Failed to fetch dynamically imported module"). Load the new version once instead of showing an error.
window.addEventListener('vite:preloadError', (e) => {
  const last = Number(sessionStorage.getItem('reloadedForUpdate') || 0);
  if (Date.now() - last < 30000) return; // already tried just now – let the error show
  e.preventDefault();
  sessionStorage.setItem('reloadedForUpdate', String(Date.now()));
  window.location.reload();
});

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <StoreProvider>
      <App />
    </StoreProvider>
  </BrowserRouter>
);
// app is on screen – fade out the logo splash from index.html
requestAnimationFrame(() => window.hideSplash?.());
