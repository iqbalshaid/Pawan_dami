// Supabase Edge Function: scan-photo
// Reads numbers from photos with Claude vision: the weight on a weighbridge display / slip, and the
// Bilty / LR number on a Bilty photo. The Anthropic API key is added by an Admin in Master → AI Photo Scan
// and is kept only in the `app_secrets` table (no browser can read it – only this function, with the service role).
//
// Setup:   1) run supabase/ai_scan.sql once in the SQL editor
//          2) Edge Functions → Deploy a new function → paste this file. It is deployed under the name "smart-action"
//             (src/lib/aiScan.js calls that name) – or: npx supabase functions deploy scan-photo --project-ref <ref>
//             and then change the name in src/lib/aiScan.js to "scan-photo".
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const MODEL = 'claude-sonnet-5-5';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const fail = (error: string, status = 400) => reply({ error }, status);
const isAdmin = (r?: string) => r === 'superadmin' || r === 'admin';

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
    const getKey = async () => (await admin.from('app_secrets').select('value').eq('name', 'anthropic_api_key').maybeSingle()).data?.value as string | undefined;

    // ── Master → AI Photo Scan: is a key saved? (the key itself is never sent back) ──
    if (body.action === 'status') return reply({ hasKey: !!(await getKey()) });

    if (body.action === 'set_key' || body.action === 'clear_key') {
      if (!isAdmin(me.role)) return fail('Only a Super Admin / Admin can change the API key', 403);
      if (body.action === 'clear_key') {
        await admin.from('app_secrets').delete().eq('name', 'anthropic_api_key');
        return reply({ ok: true, hasKey: false });
      }
      const value = String(body.key || '').trim();
      if (!/^sk-ant-[\w-]{20,}$/.test(value)) return fail('This does not look like an Anthropic API key (starts with sk-ant-)');
      const { error } = await admin.from('app_secrets').upsert({ name: 'anthropic_api_key', value, updated_at: new Date().toISOString() });
      if (error) return fail(error.message, 500);
      return reply({ ok: true, hasKey: true });
    }

    // ── Master → PO Format: turn an uploaded PO (PDF / photo) into an HTML template with {{placeholders}} ──
    // Called once per upload; every PO afterwards is filled from the saved template in the browser (no AI call).
    if (body.action === 'po_template') {
      if (!isAdmin(me.role)) return fail('Only a Super Admin / Admin can change the PO format', 403);
      const pk = await getKey();
      if (!pk) return fail('NO_KEY', 409);
      const f = /^data:(application\/pdf|image\/(?:jpeg|png|webp|gif));base64,(.+)$/s.exec(String(body.file || ''));
      if (!f) return fail('Send the PO format as a PDF or an image (jpeg / png / webp)');
      if (f[2].length > 7_000_000) return fail('File is too big – keep it under 5 MB');
      const block = f[1] === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f[2] } }
        : { type: 'image', source: { type: 'base64', media_type: f[1], data: f[2] } };
      const kind = 'Purchase Order (sent to a supplier)'; // only Purchase has a PO
      const prompt = [
        `This is a sample ${kind} of a company. Recreate its LAYOUT and STYLE as one HTML template that our software fills for every new order.`,
        '',
        'Rules:',
        '- Output ONLY the HTML: one <style> element followed by the body markup. No <script>, no event handlers, no external fonts, images or links.',
        '- Page: A4 portrait. Put everything in one wrapper div of exactly 794px width (box-sizing:border-box; padding about 32px), white background, font-family Arial, Helvetica, sans-serif.',
        '- Copy the look closely: section order, boxes, borders, table columns, headings, colours, font sizes, alignment.',
        '- Replace EVERY piece of order-specific or company-specific data with these placeholders (double curly braces). Never keep the sample\'s real names, numbers, addresses, items or amounts.',
        '  Company: {{company_name}} {{company_address}} {{company_gstin}} {{company_pan}} {{company_email}} {{company_whatsapp}}',
        '  Logo: <img src="{{logo}}" style="max-height:70px;max-width:200px"> where the sample has a logo.',
        '  Document: {{title}} (e.g. PURCHASE ORDER) {{po_no}} {{po_date}} {{order_no}} {{order_date}} {{delivery_date}} {{freight_terms}} {{payment_terms}} {{department}} {{customer_ref}}',
        '  Party (supplier / customer): {{party_name}} {{party_address}} {{party_gstin}} {{party_phone}} {{party_email}} {{party_contact}}',
        '  Addresses: {{bill_to}} {{ship_to}}',
        '  Item rows: repeat ONE table row between {{#items}} and {{/items}}, e.g. <tbody>{{#items}}<tr><td>{{sn}}</td>...</tr>{{/items}}</tbody>. Row fields: {{sn}} {{product}} {{size}} {{hsn}} {{qty}} {{unit}} {{rate}} {{gst_pct}} {{amount}}',
        '  Totals: {{subtotal}} {{cgst}} {{sgst}} {{igst}} {{tax_total}} {{round_off}} {{grand_total}} {{amount_words}} {{total_qty}}',
        '  Put the CGST and SGST rows inside {{#intra_state}}...{{/intra_state}} and the IGST row inside {{#inter_state}}...{{/inter_state}}.',
        "  Terms & conditions: these are the company's own standard terms – copy the sample's terms text EXACTLY as fixed text (do not turn them into placeholders). Right after the last one, add {{#terms}}<div>• {{term}}</div>{{/terms}} (styled like the terms) for extra terms added on one PO only.",
        '  Signatures: {{prepared_by}} {{approved_by}}',
        '- Keep the fixed wording of the sample that is not data (labels like "GSTIN:", "Terms & Conditions", footer notes).',
        '- A field of the sample that is not in the list above: keep its label and leave the value empty.',
      ].join('\n');
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': pk, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: MODEL, max_tokens: 16000, messages: [{ role: 'user', content: [block, { type: 'text', text: prompt }] }] }),
      });
      if (res.status === 401) return fail('The saved API key was rejected by Anthropic – add a valid key in Master → AI Photo Scan', 502);
      if (!res.ok) return fail(`AI request failed (${res.status})`, 502);
      const out = await res.json();
      const raw = (out?.content || []).filter((c: { type: string }) => c.type === 'text').map((c: { text: string }) => c.text).join('');
      const fenced = /```(?:html)?\s*([\s\S]*?)```/.exec(raw);
      const html = (fenced ? fenced[1] : raw).trim();
      if (!/{{\s*po_no\s*}}/.test(html) || !/{{#items}}/.test(html)) return fail('The AI could not make a template from this file – try a clearer PDF / photo of the PO');
      if (out?.stop_reason === 'max_tokens') return fail('The format is too long for one template – try a simpler PO (one page)');
      return reply({ html });
    }

    // ── read a photo ──
    const key = await getKey();
    if (!key) return fail('NO_KEY', 409);
    const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/s.exec(String(body.image || ''));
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
      prompt = 'This is a photo of a supplier bill / tax invoice for steel material (coils, strips, tubes, pipes). '
        + 'List every material line: the item name, its size (e.g. 40x40 or 50 NB or width), its thickness in mm, and the quantity (number only, as printed). '
        + 'Reply with ONLY a JSON object: {"items":[{"desc":"<item name>","size":"<size or empty>","thickness":"<mm or empty>","qty":<number>}]}. Use an empty list if you cannot read any line clearly.';
    } else return fail('Unknown action');

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: body.action === 'bill' ? 1500 : 100,
        messages: [{ role: 'user', content: [
          { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } },
          { type: 'text', text: prompt },
        ] }],
      }),
    });
    if (res.status === 401) return fail('The saved API key was rejected by Anthropic – add a valid key in Master → AI Photo Scan', 502);
    if (!res.ok) return fail(`Vision request failed (${res.status})`, 502);
    const out = await res.json();
    const text = String(out?.content?.[0]?.text || '');
    if (body.action === 'bill') {
      try {
        const j = JSON.parse(/{[sS]*}/.exec(text)?.[0] || '{}');
        const items = (Array.isArray(j.items) ? j.items : []).slice(0, 30).map((i: Record<string, unknown>) => ({
          desc: String(i.desc || '').trim().slice(0, 80), size: String(i.size || '').trim().slice(0, 40),
          thickness: String(i.thickness || '').trim().slice(0, 20), qty: Number(i.qty) > 0 ? Number(i.qty) : 0,
        })).filter((i: { desc: string }) => i.desc);
        return reply({ items });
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
    return fail(String((e as Error)?.message || e), 500);
  }
});
