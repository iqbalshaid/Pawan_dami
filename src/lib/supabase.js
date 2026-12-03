import { createClient } from '@supabase/supabase-js';

// Values come from .env (see .env.example). Without them the app shows a "not configured" screen.
const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabaseReady = !!(url && anonKey);
export const supabase = supabaseReady ? createClient(url, anonKey) : null;
