// Supabase Edge Function: scan-photo (deployed under the name "smart-action" – src/lib/aiScan.js calls that name)
// AI reading of photos / PDFs: the weight on a weighbridge display / slip, the Bilty / LR number, the lines of a supplier
// bill, a stock sheet (Inventory → Update from PDF), and Master → PO Format (an uploaded PO turned into an HTML template).
// The API key is added by an Admin in Master → AI Photo Scan and is kept only in the `app_secrets` table (no browser can
// read it – only this function, with the service role). Works with a key of any of these AI companies – the company is
// known from how the key starts:
//   Anthropic (Claude)  sk-ant-…     OpenAI (ChatGPT)  sk-…     Google Gemini  AIza…
//
// Setup:   1) run supabase/ai_scan.sql once in the SQL editor
//          2) Edge Functions → Deploy a new function → paste this file (name it "smart-action"),
//             or: npx supabase functions deploy scan-photo --project-ref <ref> and change the name in src/lib/aiScan.js.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import { createClient } from 'jsr:@supabase/supabase-js@2';

type Provider = 'anthropic' | 'openai' | 'gemini';
const PROVIDERS: Record<Provider, { name: string; model: string }> = {
  anthropic: { name: 'Anthropic (Claude)', model: 'claude-sonnet-5-5' },
  openai: { name: 'OpenAI (ChatGPT)', model: 'gpt-4.1' },
  gemini: { name: 'Google Gemini', model: 'gemini-2.5-flash' },
};
/** Which AI company a key belongs to, from how it starts (null = not a key we know). */
const providerOf = (key: string): Provider | null =>
  /^sk-ant-[\w-]{20,}$/.test(key) ? 'anthropic'
    : /^sk-[\w-]{20,}$/.test(key) ? 'openai'
    : /^AIza[\w-]{30,}$/.test(key) ? 'gemini' : null;

const KEY_ROW = 'anthropic_api_key'; // row name kept from the first version – it holds a key of any supported company
const MODEL_ROW = 'ai_model'; // optional: a model name chosen in Master → AI Photo Scan (blank = the default above)

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const fail = (error: string, status = 400) => reply({ error }, status);
const isAdmin = (r?: string) => r === 'superadmin' || r === 'admin';

class AiError extends Error {}

/**
 * Ask the AI about one file (image or PDF) with a text prompt. Returns the reply text and whether it was cut off.
 * `mime` = image/jpeg | image/png | image/webp | image/gif | application/pdf, `b64` = the file as base64.
 */
async function askAi(key: string, model: string, mime: string, b64: string, prompt: string, maxTokens: number) {
  const p = providerOf(key)!;
  // an Excel / CSV sheet arrives as plain text (tab separated): it goes into the prompt, there is no file to attach
  const asText = mime === 'text/plain';
  if (asText) prompt = `The sheet, cells separated by tabs, one row per line:\n${new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))}\n\n${prompt}`;
  const rejected = () => { throw new AiError(`The saved API key was rejected by ${PROVIDERS[p].name} – add a valid key in Master → AI Photo Scan`); };
  const failed = async (res: Response) => {
    let why = '';
    try { const j = await res.json(); why = j?.error?.message || j?.message || ''; } catch { /* no body */ }
    throw new AiError(`AI request failed (${PROVIDERS[p].name}, ${res.status})${why ? `: ${String(why).slice(0, 200)}` : ''}`);
  };

  if (p === 'anthropic') {
    const file = mime === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: mime, data: b64 } }
      : { type: 'image', source: { type: 'base64', media_type: mime, data: b64 } };
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model, max_tokens: maxTokens, messages: [{ role: 'user', content: [...(asText ? [] : [file]), { type: 'text', text: prompt }] }] }),
    });
    if (res.status === 401 || res.status === 403) rejected();
    if (!res.ok) await failed(res);
    const out = await res.json();
    const text = (out?.content || []).filter((c: { type: string }) => c.type === 'text').map((c: { text: string }) => c.text).join('');
    return { text, cut: out?.stop_reason === 'max_tokens' };
  }

  if (p === 'openai') {
    const url = `data:${mime};base64,${b64}`;
    const file = mime === 'application/pdf'
      ? { type: 'file', file: { filename: 'document.pdf', file_data: url } }
      : { type: 'image_url', image_url: { url } };
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model, max_completion_tokens: maxTokens, messages: [{ role: 'user', content: [...(asText ? [] : [file]), { type: 'text', text: prompt }] }] }),
    });
    if (res.status === 401 || res.status === 403) rejected();
    if (!res.ok) await failed(res);
    const out = await res.json();
    const choice = out?.choices?.[0];
    return { text: String(choice?.message?.content || ''), cut: choice?.finish_reason === 'length' };
  }

  // Google Gemini – thinking models spend part of the output budget on thinking, so give them room
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [...(asText ? [] : [{ inline_data: { mime_type: mime, data: b64 } }]), { text: prompt }] }],
      generationConfig: { maxOutputTokens: maxTokens + 4000 },
    }),
  });
  if (res.status === 401 || res.status === 403) rejected();
  if (res.status === 400) {
    const j = await res.clone().json().catch(() => null);
    if (/API_KEY_INVALID|API key not valid/i.test(JSON.stringify(j || ''))) rejected();
  }
  if (!res.ok) await failed(res);
  const out = await res.json();
  const cand = out?.candidates?.[0];
  const text = (cand?.content?.parts || []).map((x: { text?: string }) => x.text || '').join('');
  return { text, cut: cand?.finishReason === 'MAX_TOKENS' };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: who, error: whoErr } = await admin.auth.getUser(token);
    if (whoErr || !who?.user) return fail('Not logged in', 401);
    const { data: me } = await admin.from('profiles').select('role, active').eq('id', who.user.id).single();
    if (!me?.active) return fail('Not allowed', 403);

    const body = await req.json();
    const secret = async (name: string) => (await admin.from('app_secrets').select('value').eq('name', name).maybeSingle()).data?.value as string | undefined;
    const getKey = () => secret(KEY_ROW);
    const modelFor = async (key: string) => (await secret(MODEL_ROW)) || PROVIDERS[providerOf(key)!].model;

    // ── Master → AI Photo Scan: is a key saved, of which company? (the key itself is never sent back) ──
    if (body.action === 'status') {
      const key = await getKey();
      const p = key ? providerOf(key) : null;
      return reply({ hasKey: !!key, provider: p ? PROVIDERS[p].name : null, model: key && p ? await modelFor(key) : null });
    }

    if (body.action === 'set_key' || body.action === 'clear_key') {
      if (!isAdmin(me.role)) return fail('Only a Super Admin / Admin can change the API key', 403);
      if (body.action === 'clear_key') {
        await admin.from('app_secrets').delete().in('name', [KEY_ROW, MODEL_ROW]);
        return reply({ ok: true, hasKey: false });
      }
      const value = String(body.key || '').trim();
      const p = providerOf(value);
      if (!p) return fail('This key is not recognised. Use a key of Anthropic (starts with sk-ant-), OpenAI (starts with sk-) or Google Gemini (starts with AIza).');
      const model = String(body.model || '').trim();
      if (model && !/^[\w.:\/-]{2,80}$/.test(model)) return fail('The model name has characters that are not allowed');
      const now = new Date().toISOString();
      const { error } = await admin.from('app_secrets').upsert({ name: KEY_ROW, value, updated_at: now });
      if (error) return fail(error.message, 500);
      if (model) await admin.from('app_secrets').upsert({ name: MODEL_ROW, value: model, updated_at: now });
      else await admin.from('app_secrets').delete().eq('name', MODEL_ROW);
      return reply({ ok: true, hasKey: true, provider: PROVIDERS[p].name, model: model || PROVIDERS[p].model });
    }

    const key = await getKey();
    if (!key || !providerOf(key)) return fail('NO_KEY', 409);
    const model = await modelFor(key);

    // ── Master → PO Format: turn an uploaded PO (PDF / photo) into an HTML template with {{placeholders}} ──
    // Called once per upload; every PO afterwards is filled from the saved template in the browser (no AI call).
    if (body.action === 'po_template') {
      if (!isAdmin(me.role)) return fail('Only a Super Admin / Admin can change the PO format', 403);
      const f = /^data:(application\/pdf|image\/(?:jpeg|png|webp|gif));base64,(.+)$/s.exec(String(body.file || ''));
      if (!f) return fail('Send the PO format as a PDF or an image (jpeg / png / webp)');
      if (f[2].length > 7_000_000) return fail('File is too big – keep it under 5 MB');
      const kind = 'Purchase Order (sent to a supplier)'; // only Purchase has a PO
      const prompt = [
        `This is a sample ${kind} of a company. Recreate its LAYOUT and STYLE as one HTML template that our software fills for every new order.`,
        '',
        'Your goal is a FAITHFUL COPY: printed side by side, the filled template and the sample must look the same. Study the sample carefully before writing.',
        '',
        'Output exactly two fenced blocks and nothing else:',
        '1) ```html … ``` – the template: one <style> element followed by the body markup. No <script>, no event handlers, no external fonts, images or links.',
        '2) ```json … ``` – the terms & conditions of the sample as data: {"terms":[{"heading":"<heading as printed>","lines":["<term 1 text without its number>","<term 2>"]}]}. One object per terms heading (e.g. "Commercial T & C", "General T & C"); a list without a heading gets heading "". Copy the wording exactly. Use {"terms":[]} if the sample has no terms.',
        '',
        'Layout rules:',
        '- Page: A4 portrait. Everything inside one wrapper div of exactly 794px width (box-sizing:border-box; padding 24px to 32px), white background, font-family Arial, Helvetica, sans-serif, base font-size 12px to 13px.',
        '- Rebuild the structure exactly. Where the sample is a bordered box split into cells (header band, 2 or 3 columns side by side, item grid, totals box), build it with <table style="width:100%;border-collapse:collapse"> and the same rows, columns, colspans and relative column widths.',
        '- LINES: draw EVERY line the sample shows – the outer box, the line under the title band, the vertical lines between the side-by-side columns, every cell border of the item table and of the totals box – with border:1px solid #000 on those cells. Do not draw lines the sample does not have. Missing lines are the most common mistake: check every box of the sample.',
        '- Write a label and its value the way the sample does: when the sample prints "PO No.: PORLM/25-26/01966" on one line, write "PO No.: {{po_no}}" in the SAME cell (one line per field, stacked in one cell for the whole column). Do NOT put labels and values in separate columns of an inner table unless the sample has them in separate columns.',
        '- Same alignment as the sample: e.g. a logo on the left with the company name and address centred beside it; centred title band; right-aligned amounts.',
        '- Same typography: which texts are bold, underlined, larger; letter-spacing of spaced titles (e.g. "P U R C H A S E  O R D E R" → letter-spacing:6px on PURCHASE ORDER).',
        '- Item table: the SAME columns in the SAME order and with the same header texts as the sample, even if a column has no data here (leave its cell empty).',
        '- Totals box in the same place and size as the sample (e.g. amount in words on the left, subtotal / tax / total rows on the right).',
        '- Keep the fixed wording of the sample that is not data (labels like "GSTIN:", "Supplier:", "Billing & Delivery Address:", footer notes, signature labels).',
        '',
        "Data: replace EVERY piece of order-specific or company-specific data with these placeholders (double curly braces). Never keep the sample's real names, numbers, addresses, phone numbers, items or amounts.",
        '  Company (ours, the buyer): {{company_name}} {{company_address}} {{company_gstin}} {{company_pan}} {{company_email}} {{company_phone}} (company phone / mobile / WhatsApp, also in footers); our contact person with phone (e.g. after "Contact:"): {{our_contact}}',
        "  The sample company's name appears in many places (header, contact, signatures, footer), sometimes with a team in front (e.g. \"Stores.ABC Steel and Power\") or split over two lines: replace the WHOLE name every time with {{company_name}} – never keep a part of it (like \"and Power\" or \"Pvt. Ltd\"). A team / department written before it in signature blocks (\"Stores.\", \"Purchase Dept.\") becomes {{sign_team}} (the department chosen on our PO), keeping the separator of the sample, e.g. \"Stores.ABC Steel and Power\" → \"{{sign_team}}.{{company_name}}\".",
        '  Logo: <img src="{{logo}}" style="max-height:80px;max-width:200px"> in the place of the sample logo.',
        '  Document: {{title}} (PURCHASE ORDER) {{po_no}} {{po_date}} {{order_no}} {{order_date}} {{indent_no}} {{indent_date}} {{rfq_no}} {{quotation_no}} {{quotation_date}} {{delivery_date}} {{freight_terms}} {{payment_terms}} {{department}} {{customer_ref}}',
        '  Supplier: {{party_name}} {{party_address}} {{party_gstin}} {{party_phone}} {{party_email}} {{party_contact}}',
        '  Our billing / delivery address: {{bill_to}} {{ship_to}} (when the sample has one combined "Billing & Delivery Address", use {{bill_to}}).',
        '  Item rows: repeat ONE table row between {{#items}} and {{/items}}, e.g. <tbody>{{#items}}<tr><td>{{sn}}</td>...</tr>{{/items}}</tbody>. Row fields: {{sn}} {{product}} {{size}} {{hsn}} {{qty}} {{unit}} {{rate}} {{disc}} {{cgst_pct}} {{sgst_pct}} {{igst_pct}} {{gst_pct}} {{net_rate}} {{amount}}',
        '  Totals: {{subtotal}} {{cgst}} {{sgst}} {{igst}} {{tax_total}} {{round_off}} {{grand_total}} {{amount_words}} {{total_qty}}',
        '  Put the CGST and SGST total rows inside {{#intra_state}}...{{/intra_state}} and an IGST row inside {{#inter_state}}...{{/inter_state}}.',
        '  Terms & conditions: do NOT write the terms text in the HTML. In the place of the terms, styled exactly like the sample (heading style, numbering, font size), write:',
        '    {{#term_groups}}<div class="tc-h">{{heading}}</div>{{#lines}}<div class="tc">{{n}}. {{text}}</div>{{/lines}}{{/term_groups}}{{#terms}}<div class="tc">• {{term}}</div>{{/terms}}',
        '    (term_groups = the terms from your json block, editable later; terms = extra terms added on one PO).',
        '  Signatures: {{prepared_by}} {{approved_by}}',
        '- A field of the sample that has no placeholder above: keep its label and leave the value empty.',
      ].join('\n');
      const { text: raw, cut } = await askAi(key, model, f[1], f[2], prompt, 16000);
      if (cut) return fail('The format is too long for one template – try a simpler PO (one page)');
      const jsonBlock = /```json\s*([\s\S]*?)```/.exec(raw);
      const htmlBlock = /```(?:html)?\s*(<[\s\S]*?)```/.exec(raw.replace(jsonBlock?.[0] || '', ''));
      const html = (htmlBlock ? htmlBlock[1] : raw.replace(jsonBlock?.[0] || '', '')).trim();
      if (!/{{\s*po_no\s*}}/.test(html) || !/{{#items}}/.test(html)) return fail('The AI could not make a template from this file – try a clearer PDF / photo of the PO');
      let terms: { heading: string; lines: string[] }[] = [];
      try {
        const j = JSON.parse(jsonBlock?.[1] || '{}');
        terms = (Array.isArray(j.terms) ? j.terms : []).slice(0, 10).map((g: { heading?: unknown; lines?: unknown }) => ({
          heading: String(g.heading || '').trim().slice(0, 120),
          lines: (Array.isArray(g.lines) ? g.lines : []).slice(0, 40).map((t: unknown) => String(t).trim().replace(/^\d+[.)]\s*/, '').slice(0, 500)).filter(Boolean),
        })).filter((g: { heading: string; lines: string[] }) => g.heading || g.lines.length);
      } catch { /* no terms block – the template may hold them as fixed text */ }
      return reply({ html, terms });
    }

    // ── Master → Bill Format: turn an uploaded sales tax invoice into a reusable HTML template. ──
    // Called only when the format changes; every invoice afterwards is made locally from the saved template.
    if (body.action === 'invoice_template') {
      if (!isAdmin(me.role)) return fail('Only a Super Admin / Admin can change the bill format', 403);
      const f = /^data:(application\/pdf|image\/(?:jpeg|png|webp|gif));base64,(.+)$/s.exec(String(body.file || ''));
      if (!f) return fail('Send the bill format as a PDF or an image (jpeg / png / webp)');
      if (f[2].length > 7_000_000) return fail('File is too big – keep it under 5 MB');
      const prompt = [
        'This is a sample Indian sales tax invoice. Recreate its LAYOUT and STYLE as one reusable HTML template that our software fills for every new invoice.',
        'Your goal is a FAITHFUL PRINT COPY, not a generic invoice. Printed side by side, its grid, blank areas, section heights and text placement must visibly match the sample.',
        'Output exactly one fenced ```html ... ``` block and nothing else. Use one <style> element followed by body markup. No script, event handlers, external fonts, images, or links.',
        'Page rules: exactly one A4 portrait wrapper of 794px width, white background, Arial/Helvetica font and 24px to 32px padding. Use box-sizing:border-box. Never use CSS grid for the invoice boxes: use HTML tables with width:100%;border-collapse:collapse;table-layout:fixed.',
        'Border rules: inspect every line in the sample. Draw every visible outer border, every horizontal rule, every vertical divider and every cell border with border:1px solid #000. Do not merge cells that are separated in the sample. Match colspans, rowspans and relative column widths exactly.',
        'Structure rules: copy the title band, seller / consignee / buyer blocks, invoice-detail matrix, goods grid, large blank goods area, charges, total row, amount-in-words band, HSN tax summary, tax-in-words band, declaration, bank details, signature and footer. Give the goods table a min-height / filler row so a one-item invoice preserves the sample\'s large blank area instead of collapsing.',
        'Keep labels and their values in the SAME cell when that is how the sample prints them. Match bold, italics, alignment, font size and line breaks. Fixed wording stays exactly as shown; all data values become placeholders.',
        'Company: {{company_name}} {{company_address}} {{company_gstin}} {{company_pan}} {{company_email}} {{company_phone}} {{company_state}} {{company_state_code}}. Logo: <img src="{{logo}}" style="max-height:80px;max-width:200px">.',
        'Customer / delivery: {{buyer_name}} {{buyer_address}} {{buyer_gstin}} {{buyer_state}} {{buyer_state_code}} {{consignee_name}} {{consignee_address}}.',
        'Invoice / transport: {{invoice_no}} {{invoice_date}} {{delivery_note}} {{delivery_note_date}} {{order_no}} {{order_date}} {{customer_ref}} {{eway_bill}} {{gate_pass_no}} {{lr_no}} {{vehicle_no}} {{transporter}} {{destination}} {{payment_terms}} {{freight_terms}}.',
        'Items: repeat exactly one goods row using {{#items}}...{{/items}}. Fields available: {{sn}} {{product}} {{size}} {{description}} {{hsn}} {{qty}} {{unit}} {{rate}} {{amount}}. Use {{description}} where the sample has one Description of Goods column.',
        'Totals: {{total_qty}} {{item_unit}} {{taxable}} {{freight}} {{other}} {{cgst}} {{sgst}} {{igst}} {{tax_total}} {{grand_total}} {{amount_words}} {{tax_words}} {{tax_hsn}} {{cgst_pct}} {{sgst_pct}} {{igst_pct}}.',
        'Charge rows: use {{#charges}}<tr>...{{label}}...{{rate}}...{{per}}...{{amount}}...</tr>{{/charges}} exactly where the sample puts them. Put CGST and SGST rows inside {{#intra_state}}...{{/intra_state}}. Put the IGST row inside {{#inter_state}}...{{/inter_state}}.',
        'Bank / footer: {{bank_holder}} {{bank_name}} {{bank_account}} {{bank_branch_ifsc}} {{jurisdiction}}. Do not retain names, GSTINs, addresses, numbers, item names or rates from the sample. If a sample field has no matching placeholder, keep its label and leave its value blank.',
      ].join('\n');
      const { text: raw, cut } = await askAi(key, model, f[1], f[2], prompt, 16000);
      if (cut) return fail('The format is too long for one template – try a simpler one-page bill');
      const block = /```(?:html)?\s*([\s\S]*?)```/.exec(raw);
      const html = (block ? block[1] : raw).trim();
      if (!/{{\s*invoice_no\s*}}/.test(html) || !/{{#items}}/.test(html)) return fail('The AI could not make a bill template from this file – try a clearer PDF or photo');
      return reply({ html });
    }

    // ── Inventory: a stock sheet (PDF / photo) → the stock of each size, for a preview in the app ──
    // Nothing is saved here. The app matches the rows with Master → Products and the user confirms the update.
    if (body.action === 'stock_sheet') {
      const f = /^data:(application\/pdf|text\/plain|image\/(?:jpeg|png|webp|gif));base64,(.+)$/s.exec(String(body.file || ''));
      if (!f) return fail('Send the stock sheet as a PDF, an image (jpeg / png / webp) or an Excel sheet');
      if (f[2].length > 7_000_000) return fail('File is too big – keep it under 5 MB');
      const typed = body.kind === 'sales';
      const prompt = [
        'This is a stock summary sheet of a steel tube company (MT = metric tonnes). Read the stock of every size line.',
        'Reply with ONLY one JSON object, no other text:',
        '{"rows":[{"size":"<size / thickness text exactly as printed, e.g. 25X25X2.00>","type":"<type>","qty":<number>,"product":"<the group / shape label of the block, e.g. 25 X 25, or empty>"}],"adjustments":[{"name":"<text>","qty":<number>}],"summary":[{"name":"<label as printed>","qty":<number>}],"date":"<the date of the sheet as YYYY-MM-DD, or empty>"}',
        'Rules:',
        '- One row per size line AND per quantity column of that line.',
        typed
          ? '- The sheet has separate columns per type, e.g. "Pipe Regular" and "Pipe Joint Less". Read each value by the COLUMN it sits in in the picture (never by the order of text). type = "Regular" for the Regular column and "J/L" for the Joint Less column. Give both columns of a size as two rows.'
          : '- The sheet has no type columns: type is always "". Use the "Qty" (MT) column; ignore "Pcs" (pieces).',
        '- qty = the number in MT. A dash "-" or an empty cell means no stock: qty 0. Keep decimals as printed.',
        '- Copy the size text exactly, including any quote characters (e.g. 50X50X1.60").',
        '- Skip the TOTAL / Grand Total row of the size table. The block of totals at the bottom (e.g. MS Pipe, MS Strip, MS Scrap, MS Strip Pending, MS Pipe Pending, MS Scrap Pending, Stock In Hand) goes to "summary", one entry per line, name exactly as printed.',
        '- Extra lines that are not a size (e.g. Loose Stocks: Mix Pipe, Joint Pipe, Repair Pipe, Scrap & Wastage, Defective Coil) go to "adjustments", not to "rows".',
      ].join('\n');
      const { text, cut } = await askAi(key, model, f[1], f[2], prompt, 16000);
      if (cut) return fail('The sheet is too long for one reading – upload fewer pages');
      let j: { rows?: unknown; adjustments?: unknown; summary?: unknown; date?: unknown } = {};
      try { j = JSON.parse(/\{[\s\S]*\}/.exec(text)?.[0] || '{}'); } catch { return fail('The AI answer could not be understood – try a clearer PDF / photo'); }
      const rows = (Array.isArray(j.rows) ? j.rows : []).slice(0, 800).map((r: Record<string, unknown>) => ({
        size: String(r.size || '').trim().slice(0, 60),
        type: typed ? (/joint|j\s*\/?\s*l/i.test(String(r.type)) ? 'J/L' : /reg/i.test(String(r.type)) ? 'Regular' : '') : '',
        qty: Number.isFinite(Number(r.qty)) ? Math.round(Number(r.qty) * 1000) / 1000 : 0,
        product: String(r.product || '').trim().slice(0, 60),
      })).filter((r: { size: string }) => r.size);
      const adjustments = (Array.isArray(j.adjustments) ? j.adjustments : []).slice(0, 30).map((a: Record<string, unknown>) => ({
        name: String(a.name || '').trim().slice(0, 60), qty: Number.isFinite(Number(a.qty)) ? Number(a.qty) : 0,
      })).filter((a: { name: string }) => a.name);
      const summary = (Array.isArray(j.summary) ? j.summary : []).slice(0, 30).map((a: Record<string, unknown>) => ({
        name: String(a.name || '').trim().slice(0, 60), qty: Number.isFinite(Number(String(a.qty ?? '').replace(/,/g, ''))) ? Number(String(a.qty ?? '').replace(/,/g, '')) : 0,
      })).filter((a: { name: string }) => a.name);
      return reply({ rows, adjustments, summary, date: /^\d{4}-\d{2}-\d{2}$/.test(String(j.date || '')) ? String(j.date) : '' });
    }

    // ── Accounts (purchase) / Invoice (sales): a bill (PDF / photo) → the values for the form. Nothing is saved by this call. ──
    if (body.action === 'bill_details') {
      const f = /^data:(application\/pdf|image\/(?:jpeg|png|webp|gif));base64,(.+)$/s.exec(String(body.file || ''));
      if (!f) return fail('Send the bill as a PDF or an image (jpeg / png / webp)');
      if (f[2].length > 7_000_000) return fail('File is too big – keep it under 5 MB');
      const sales = body.kind === 'sales';
      const prompt = sales
        ? 'This is a tax invoice / e-way bill of a steel tube company. Reply with ONLY one JSON object, no other text: '
          + '{"rate":<basic rate per tonne / unit as a number or null>,"gstPct":<GST percent as a number, e.g. 18, or null>,"freight":<freight / transport charge in rupees or null>,'
          + '"ewayBill":"<E-Way Bill number, digits only, or empty>","invoiceNo":"<invoice number as printed or empty>","total":<invoice grand total in rupees or null>}'
        : 'This is a supplier bill / tax invoice. Reply with ONLY one JSON object, no other text: '
          + '{"billNo":"<bill / invoice number exactly as printed>","billDate":"<bill date as YYYY-MM-DD>","amount":<the final GRAND TOTAL payable in rupees, a number>,"supplier":"<supplier name or empty>"}. '
          + 'Use null / empty when a value cannot be read clearly. Never guess.';
      const { text } = await askAi(key, model, f[1], f[2], prompt, 600);
      let j: Record<string, unknown> = {};
      try { j = JSON.parse(/\{[\s\S]*\}/.exec(text)?.[0] || '{}'); } catch { return fail('The AI answer could not be understood – try a clearer PDF / photo'); }
      const num = (v: unknown) => (v !== null && v !== '' && Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v) * 100) / 100 : null);
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(j.billDate || '')) ? String(j.billDate) : '';
      return reply(sales
        ? { rate: num(j.rate), gstPct: num(j.gstPct), freight: num(j.freight), ewayBill: String(j.ewayBill || '').replace(/\D/g, '').slice(0, 20), invoiceNo: String(j.invoiceNo || '').trim().slice(0, 40), total: num(j.total) }
        : { billNo: String(j.billNo || '').trim().slice(0, 40), billDate: date, amount: num(j.amount), supplier: String(j.supplier || '').trim().slice(0, 80) });
    }

    // ── read a photo ──
    const m = /^data:(image\/(?:jpeg|png|webp|gif)|application\/pdf);base64,(.+)$/s.exec(String(body.image || ''));
    if (!m) return fail('Send the photo as a base64 data URL (jpeg / png / webp)');

    let prompt: string;
    if (body.action === 'weight') {
      const hint = body.want === 'gross' ? 'If it is a slip with Gross / Tare / Net, return the GROSS weight.'
        : body.want === 'tare' ? 'If it is a slip with Gross / Tare / Net, return the TARE weight.' : '';
      prompt = 'This is a photo of a weighbridge: either the digital display of a weighing indicator (7-segment LCD, e.g. Mettler Toledo) or a printed weighment slip. '
        + 'Read the weight in kilograms. Ignore clock times, dates, phone UI, brand names and other text; use only the weighing value. '
        + `${hint} Reply with ONLY a JSON object: {"value": <integer kg, or null if you cannot read it clearly>}.`;
    } else if (body.action === 'bilty') {
      prompt = 'This is a photo of a transport Bilty / LR (lorry receipt / consignment note). '
        + 'Find the number written beside "Bilty No.", "LR No." or "Consignment Note No." and return it exactly as printed. '
        + 'Reply with ONLY a JSON object: {"value": "<number>" or null if you cannot find it clearly}.';
    } else if (body.action === 'bill') {
      prompt = 'This is a photo of a supplier bill / tax invoice for steel material (coils, strips, tubes, pipes). The photo may be rotated or upside down – read it anyway, turning it in your mind. '
        + 'Read the printed digits carefully, character by character; never guess a number. '
        + 'invoiceNo = the number printed beside "Invoice No." (NOT the e-Way Bill No., IRN, Ack No., PO / order no. or a date). Copy it exactly as printed, e.g. 1914/2026-27. '
        + 'Then list every material line: desc = ONLY the plain item name, e.g. "MS STRIPS" – leave out everything in brackets and anything after the name, such as "(FG)", grade, party / brand names, "MM", pieces; '
        + 'size = ONLY the dimensions together with the thickness, joined with X, in the form 274-276X2.20 (for the description "148 - 150 x 1.60 MM - 13 Pcs" the size is 148-150X1.60); nothing before or after it – no "MM", no pieces / "Pcs" count, no item name; '
        + 'qty = the quantity of that line in the Quantity column (number only, as printed, e.g. 35.060 for 35.060 MT); rate = the number in the Rate column of that line, the price per MT (number only, no commas, e.g. 46300 for "46,300.00"; NOT the Amount, NOT the tax rate %). '
        + 'Reply with ONLY a JSON object: {"invoiceNo":"<invoice number or empty>","items":[{"desc":"<item name>","size":"<size or empty>","qty":<number>,"rate":<number>}],"total":<the invoice GRAND TOTAL payable (the big "Total Amount" at the bottom, after tax), number only, no commas, or null>}. Use an empty items list if you cannot read any line clearly.';
    } else return fail('Unknown action');

    const { text } = await askAi(key, model, m[1], m[2], prompt, body.action === 'bill' ? 1500 : 100);
    if (body.action === 'bill') {
      try {
        const j = JSON.parse(/\{[\s\S]*\}/.exec(text)?.[0] || '{}');
        const items = (Array.isArray(j.items) ? j.items : []).slice(0, 30).map((i: Record<string, unknown>) => ({
          desc: String(i.desc || '').trim().slice(0, 80), size: String(i.size || '').trim().slice(0, 40),
          thickness: String(i.thickness || '').trim().slice(0, 20), qty: Number(i.qty) > 0 ? Number(i.qty) : 0,
          rate: Number(String(i.rate ?? '').replace(/,/g, '')) > 0 ? Number(String(i.rate).replace(/,/g, '')) : 0,
        })).filter((i: { desc: string }) => i.desc);
        const total = Number(String(j.total ?? '').replace(/,/g, ''));
        return reply({ items, invoiceNo: String(j.invoiceNo || '').trim().slice(0, 40), total: total > 0 ? Math.round(total * 100) / 100 : 0 });
      } catch { return reply({ items: [] }); }
    }
    if (body.action === 'weight') {
      const num = /"value"\s*:\s*(\d+(?:\.\d+)?)/.exec(text)?.[1];
      const w = num ? Math.round(Number(num)) : 0;
      return reply({ value: w > 0 && w <= 500000 ? w : null });
    }
    const s = /"value"\s*:\s*"([^"]{1,40})"/.exec(text)?.[1];
    return reply({ value: s ? s.trim().toUpperCase() : null });
  } catch (e) {
    if (e instanceof AiError) return fail(e.message, 502);
    return fail(String((e as Error)?.message || e), 500);
  }
});
