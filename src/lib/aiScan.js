import { supabase } from './supabase.js';

// Photo reading with Claude vision, through the `scan-photo` Edge Function.
// The API key is saved by an Admin in Master → AI Photo Scan and never reaches the browser.

const call = async (body) => {
  if (!supabase) throw new Error('Supabase is not configured');
  // Deployed in Supabase under the name 'smart-action' (the code is supabase/functions/scan-photo/index.ts)
  const { data, error } = await supabase.functions.invoke('smart-action', { body });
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

/** Is an API key saved, and of which AI company? → { hasKey, provider, model } (the key itself is never returned). */
export const aiScanStatus = () => call({ action: 'status' });
/** Save a key of Anthropic (sk-ant-…), OpenAI (sk-…) or Google Gemini (AIza…); `model` blank = that company's default. */
export const aiScanSaveKey = (key, model) => call({ action: 'set_key', key, model });
export const aiScanClearKey = () => call({ action: 'clear_key' });

/** Weight (kg) on a weighbridge display / slip photo; `want` = 'gross' | 'tare' (for slips). Returns number | null. */
export const aiReadWeight = async (image, want) => (await call({ action: 'weight', image, want })).value;
/** Bilty / LR number on a Bilty photo. Returns string | null. */
export const aiReadBilty = async (image) => (await call({ action: 'bilty', image })).value;
/** A supplier bill / invoice photo or PDF → { invoiceNo ('' when not readable), items: [{ desc, size, thickness, qty }] (empty list when nothing readable) }. */
export const aiReadBill = async (image) => {
  const r = await call({ action: 'bill', image });
  return { invoiceNo: String(r.invoiceNo || ''), items: r.items || [], total: Number(r.total) || 0 };
};

/**
 * Master → PO Format: the uploaded PO (PDF / image data URL) → { html: template with {{placeholders}}, terms: the PO's
 * Terms & Conditions as [{ heading, lines }] (editable) }. Admin only.
 */
export const aiPoTemplate = async (file, sub) => {
  const r = await call({ action: 'po_template', file, sub });
  return { html: r.html, terms: Array.isArray(r.terms) ? r.terms : [] };
};

/** Master → Bill Format: uploaded tax invoice (PDF / photo) → an HTML template filled for every sales invoice. */
export const aiInvoiceTemplate = async (file) => {
  const r = await call({ action: 'invoice_template', file });
  return { html: r.html };
};

/**
 * Inventory → Update from PDF: a stock sheet (PDF / image data URL) → { rows: [{ size, type, qty, product }], adjustments: [{ name, qty }] }.
 * `kind` = 'sales' (Finished Goods, with Regular / J/L types) | 'purchase' (Raw Material). Nothing is saved by this call.
 */
export const aiStockSheet = async (file, kind) => {
  const r = await call({ action: 'stock_sheet', file, kind });
  return {
    rows: Array.isArray(r.rows) ? r.rows : [], adjustments: Array.isArray(r.adjustments) ? r.adjustments : [],
    summary: Array.isArray(r.summary) ? r.summary : [], date: r.date || '',
  };
};


/**
 * Invoice (sales) / Accounts (purchase): a bill (PDF / image data URL) → the values for the form. Nothing is saved by this call.
 * kind 'purchase' → { billNo, billDate (YYYY-MM-DD), amount, supplier }; 'sales' → { rate, gstPct, freight, ewayBill, invoiceNo, total }. A value that was not readable is null / ''.
 */
export const aiBillDetails = (file, kind) => call({ action: 'bill_details', file, kind });
