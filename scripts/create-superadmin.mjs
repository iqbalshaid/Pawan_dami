// Creates (or updates) the Super Admin login in Supabase.
//
//   1. Fill the SUPERADMIN_* values in .env (see .env.example)
//   2. Run:  npm run create-superadmin
//
// Running it again with a new SUPERADMIN_PASSWORD resets that password.
// Needs SUPABASE_SERVICE_ROLE_KEY – keep it only in .env (never in the app / git).
import { createClient } from '@supabase/supabase-js';
import { MODULES, SUBSYSTEMS } from '../src/data.js';

const env = process.env;
const SUPERADMIN = {
  username: (env.SUPERADMIN_USERNAME || 'admin').trim().toLowerCase(),
  name: env.SUPERADMIN_NAME || 'Super Admin',
  email: (env.SUPERADMIN_EMAIL || '').trim(),
  mobile: env.SUPERADMIN_MOBILE || '',
  password: env.SUPERADMIN_PASSWORD || '',
};

const url = env.VITE_SUPABASE_URL || env.SUPABASE_URL;
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
const stop = (msg) => { console.error('✖ ' + msg); process.exit(1); };
if (!url || !serviceKey) stop('Set VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env');
if (SUPERADMIN.password.length < 6) stop('Set SUPERADMIN_PASSWORD (at least 6 characters) in .env');
if (!/^[a-z0-9._-]+$/.test(SUPERADMIN.username)) stop('SUPERADMIN_USERNAME: lowercase letters, numbers, . _ - only');

const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
// Super Admin gets every page of every subsystem.
const allPerms = Object.fromEntries(MODULES.flatMap((m) => SUBSYSTEMS.filter((s) => !m.only || m.only === s.key).map((s) => [`${s.key}.${m.key}`, m.actions.slice()])));
const authEmail = SUPERADMIN.email || `${SUPERADMIN.username}@users.pawanputra.local`;

// Is there already a login with this username / email?
const { data: existing, error: findErr } = await db.from('profiles').select('id, data').eq('username', SUPERADMIN.username).maybeSingle();
if (findErr) stop(`Cannot read profiles – did you run supabase/schema.sql? (${findErr.message})`);

let id = existing?.id;
if (!id) {
  const { data: made, error } = await db.auth.admin.createUser({ email: authEmail, password: SUPERADMIN.password, email_confirm: true });
  if (error) {
    // the auth user may exist without a profile (e.g. an earlier run stopped half-way)
    const { data: list } = await db.auth.admin.listUsers({ perPage: 1000 });
    id = list?.users?.find((u) => u.email?.toLowerCase() === authEmail.toLowerCase())?.id;
    if (!id) stop(error.message);
  } else id = made.user.id;
}
const { error: pwErr } = await db.auth.admin.updateUserById(id, { email: authEmail, password: SUPERADMIN.password, email_confirm: true });
if (pwErr) stop(pwErr.message);

const now = new Date().toISOString();
const { error: upErr } = await db.from('profiles').upsert({
  id, username: SUPERADMIN.username, role: 'superadmin', active: true, perms: allPerms, alt: {},
  data: {
    ...(existing?.data || {}), name: SUPERADMIN.name, email: SUPERADMIN.email, mobile: SUPERADMIN.mobile, dept: existing?.data?.dept || '',
    mustChange: false, pwChangedAt: now, createdAt: existing?.data?.createdAt || now, createdBy: existing?.data?.createdBy || 'setup script',
  },
});
if (upErr) stop(upErr.message);

console.log(`✔ Super Admin ready – log in with username "${SUPERADMIN.username}" and the password from .env`);
