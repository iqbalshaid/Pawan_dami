// Supabase Edge Function: scan-photo
// Reads numbers from photos with Claude vision: the weight on a weighbridge display / slip, and the
// Bilty / LR number on a Bilty photo. The Anthropic API key is added by an Admin in Master → AI Photo Scan
// and is kept only in the `app_secrets` table (no browser can read it – only this function, with the service role).
//
// Setup:   1) run supabase/ai_scan.sql once in the SQL editor
//          2) Edge Functions → Deploy a new function → name "scan-photo" → paste this file
//             or: npx supabase functions deploy scan-photo --project-ref <your-project-ref>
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
    } else return fail('Unknown action');

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 100,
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
