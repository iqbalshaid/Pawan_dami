import { supabase } from './supabase.js';

// Photo reading with Claude vision, through the `scan-photo` Edge Function.
// The API key is saved by an Admin in Master → AI Photo Scan and never reaches the browser.

const call = async (body) => {
  if (!supabase) throw new Error('Supabase is not configured');
  const { data, error } = await supabase.functions.invoke('scan-photo', { body });
  if (error) {
    // the function answers { error } with a 4xx / 5xx – pull its message out
    let msg = error.message;
    try { msg = (await error.context.json())?.error || msg; } catch { /* keep message */ }
    const e = new Error(msg);
    e.noKey = msg === 'NO_KEY';
    throw e;
  }
  return data;
};

/** Is an API key saved? */
export const aiScanStatus = async () => !!(await call({ action: 'status' })).hasKey;
export const aiScanSaveKey = (key) => call({ action: 'set_key', key });
export const aiScanClearKey = () => call({ action: 'clear_key' });

/** Weight (kg) on a weighbridge display / slip photo; `want` = 'gross' | 'tare' (for slips). Returns number | null. */
export const aiReadWeight = async (image, want) => (await call({ action: 'weight', image, want })).value;
/** Bilty / LR number on a Bilty photo. Returns string | null. */
export const aiReadBilty = async (image) => (await call({ action: 'bilty', image })).value;
