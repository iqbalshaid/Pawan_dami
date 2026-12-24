import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { StoreProvider } from './store.jsx';
import './styles.css';
import './lib/fixedTables.js';

// ERP forms do not use browser <form> submit behaviour. Make Enter work like a
// data-entry key: move to the next editable field in the open form / modal.
const focusNextFieldOnEnter = (event) => {
  if (event.key !== 'Enter' || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
  const target = event.target;
  if (!(target instanceof HTMLElement) || !target.matches('input, select')) return;
  // Multiline notes keep their normal Enter/new-line behaviour. Checkboxes, radio
  // buttons and files have their own native action and must not be advanced.
  if (target.matches('textarea, [data-enter-next="off"], input[type="hidden"], input[type="checkbox"], input[type="radio"], input[type="file"], input[type="button"], input[type="submit"], input[type="reset"]')) return;
  const scope = target.closest('.action-box, .modal-body, form, .card, .main') || document.body;
  const fields = [...scope.querySelectorAll('input, select')].filter((field) => (
    !field.disabled && !field.readOnly && field.tabIndex >= 0 && field.offsetParent !== null
      && !field.matches('input[type="hidden"], input[type="checkbox"], input[type="radio"], input[type="file"], input[type="button"], input[type="submit"], input[type="reset"], [data-enter-next="off"]')
  ));
  const current = fields.indexOf(target);
  const next = current >= 0 ? fields.slice(current + 1).find(Boolean) : null;
  if (!next) return;
  event.preventDefault();
  next.focus();
  next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
};

document.addEventListener('keydown', focusNextFieldOnEnter);
if (import.meta.hot) import.meta.hot.dispose(() => document.removeEventListener('keydown', focusNextFieldOnEnter));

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
