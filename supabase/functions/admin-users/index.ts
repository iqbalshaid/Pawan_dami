// Supabase Edge Function: admin-users
// Creates users, resets passwords and deletes users – things the browser cannot do itself
// because they need the service-role key. Only an active Super Admin / Admin may call it.
//
// Deploy:  Supabase Dashboard → Edge Functions → Deploy a new function → name "admin-users" → paste this file
//     or:  npx supabase functions deploy admin-users --project-ref <your-project-ref>
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const fail = (error: string, status = 400) => reply({ error }, status);

const isAdmin = (r?: string) => r === 'superadmin' || r === 'admin';
// Super Admin manages everyone; Admin manages only Users; nobody manages themselves here.
const canManage = (caller: { id: string; role: string }, target: { id: string; role: string }) =>
  caller.id !== target.id && (caller.role === 'superadmin' || (caller.role === 'admin' && target.role === 'user'));

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

    // ── who is calling? ──
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: who, error: whoErr } = await admin.auth.getUser(token);
    if (whoErr || !who?.user) return fail('Not logged in', 401);
    const { data: me } = await admin.from('profiles').select('id, role, active, data').eq('id', who.user.id).single();
    if (!me?.active || !isAdmin(me.role)) return fail('Only a Super Admin / Admin can manage users', 403);

    const body = await req.json();
    const now = new Date().toISOString();

    // ── create a user (password is temporary – they must change it at first login) ──
    if (body.action === 'create') {
      const username = String(body.username || '').trim().toLowerCase();
      const role = String(body.role || 'user');
      if (!username || !/^[a-z0-9._-]+$/.test(username)) return fail('Username: lowercase letters, numbers, . _ - only');
      if (String(body.password || '').length < 6) return fail('Password must be at least 6 characters');
      if (!['superadmin', 'admin', 'user'].includes(role)) return fail('Wrong role');
      if (me.role !== 'superadmin' && role !== 'user') return fail('An Admin can only create Users', 403);
      const { data: taken } = await admin.from('profiles').select('id').eq('username', username).maybeSingle();
      if (taken) return fail('This username is already taken');

      const realEmail = String(body.data?.email || '').trim();
      // Supabase Auth needs an email; a user without one gets an internal address (login is by username).
      const authEmail = realEmail || `${username}@users.pawanputra.local`;
      const { data: made, error: mkErr } = await admin.auth.admin.createUser({ email: authEmail, password: body.password, email_confirm: true });
      if (mkErr || !made?.user) return fail(mkErr?.message || 'Could not create the login');

      const { error: pErr } = await admin.from('profiles').insert({
        id: made.user.id, username, role, active: true, perms: body.perms || {}, alt: {},
        data: { ...(body.data || {}), email: realEmail, mustChange: true, createdAt: now, createdBy: me.data?.name || '' },
      });
      if (pErr) {
        await admin.auth.admin.deleteUser(made.user.id); // roll back the half-made user
        return fail(pErr.message);
      }
      return reply({ ok: true, id: made.user.id });
    }

    // ── actions on an existing user ──
    const { data: target } = await admin.from('profiles').select('id, role, data').eq('id', body.id).single();
    if (!target) return fail('User not found', 404);
    if (!canManage(me, target)) return fail('You cannot change this user', 403);

    if (body.action === 'set_password') {
      if (String(body.password || '').length < 6) return fail('Password must be at least 6 characters');
      const { error } = await admin.auth.admin.updateUserById(target.id, { password: body.password });
      if (error) return fail(error.message);
      await admin.from('profiles').update({ data: { ...target.data, mustChange: true, pwChangedAt: now } }).eq('id', target.id);
      return reply({ ok: true });
    }

    if (body.action === 'delete') {
      if (target.role === 'superadmin') {
        const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'superadmin');
        if ((count || 0) <= 1) return fail('The only Super Admin cannot be deleted');
      }
      const { error } = await admin.auth.admin.deleteUser(target.id); // profile row goes with it (on delete cascade)
      if (error) return fail(error.message);
      return reply({ ok: true });
    }

    return fail('Unknown action');
  } catch (e) {
    return fail(String((e as Error)?.message || e), 500);
  }
});
