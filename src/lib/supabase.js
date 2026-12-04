import { createClient } from '@supabase/supabase-js';

// Values come from .env (see .env.example). Without them the app shows a "not configured" screen.
const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabaseReady = !!(url && anonKey);

// The login is kept in sessionStorage, not localStorage: a page refresh keeps the user signed in, but closing the
// tab / browser throws the login away – the next visit starts at the Login page.
// (The old login saved in localStorage by earlier versions is removed once, so those users are signed out too.)
if (typeof window !== 'undefined') {
  Object.keys(window.localStorage).filter((k) => k.startsWith('sb-')).forEach((k) => window.localStorage.removeItem(k));
}
export const supabase = supabaseReady
  ? createClient(url, anonKey, { auth: { storage: typeof window !== 'undefined' ? window.sessionStorage : undefined } })
  : null;
