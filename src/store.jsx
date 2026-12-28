import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_TAT, MODULES, SUBSYSTEMS, cleanPageSizes, deptNameOf, menuAllowed, normalizeAdvice, orderCounts, pendingFrom } from './data.js';
import { isAdminUser } from './components/auth.js';
import { supabase } from './lib/supabase.js';
import { containsLazyMedia, matchesExceptLazyMedia } from './lib/lazyMedia.js';

/*
 * Data comes from Supabase page by page (see supabase/schema.sql):
 *   page_data(page, sub)  – only what the open page needs; money left out on pages that do not show it
 *   sidebar_counts()      – the pending-work badges (numbers only)
 *   my_access()           – this user's page access (own + as Alternative User)
 *   profiles              – a User reads only their own row; Super Admin / Admin read all (user management)
 * Writes send only the changed fields (merge_record / insert_record / delete_record / set_settings),
 * so a page never overwrites fields it was not given. Other users' changes arrive as a bare
 * "something changed" signal (change_log) – the open page then asks page_data again.
 */

export const COLLECTIONS = ['advices', 'orders', 'items', 'uoms', 'vendors', 'paymentTerms', 'groupHeads', 'departments'];
// `vendorRequests` is not a normal master collection: a typed, unknown party is
// kept as a small pending request until the owner accepts or dismisses it.
const PAGE_KEYS = [...COLLECTIONS, 'vendorRequests', 'stockAdvices', 'userDir', 'arrivalTabCounts', 'arrivalTab'];
// Badge numbers the database does not give, worked out from a page's own data (no extra request when that page is open).
const extraFrom = (page, data, prev = {}) => {
  const out = { purchase: { ...(prev?.purchase || {}) }, sales: { ...(prev?.sales || {}) } };
  if (page === 'po') { out.purchase.inventory = (data.advices || []).filter((a) => a.type === 'purchase' && a.arrival && !a.adviceDone && !a.arrivalRejected).length; Object.assign(out.purchase, orderCounts(data.orders, 'purchase')); }
  if (page === 'order') { out.sales.inventory = (data.advices || []).filter((a) => a.type === 'sales' && a.arrival && !a.adviceDone && !a.arrivalRejected).length; Object.assign(out.sales, orderCounts(data.orders, 'sales')); }
  if (page === 'grn') out.purchase.accounts = (data.advices || []).filter((a) => a.type === 'purchase' && a.grn && !a.accounts && ['CLEARED', 'OUT'].includes(a.stage)).length;
  return out;
};
/**
 * Screens that load the data of another screen in databases without supabase/fix_page_access.sql (those answer without
 * `pageV2`, or refuse the new page name): the old page name to ask for instead. With the fix each screen opens with
 * its own permission; without it, it needs the permission of the screen named here (as before).
 */
const legacyPage = (page, sub) => ({
  arrival: sub === 'purchase' ? 'po' : 'order',
  advice: sub === 'purchase' ? 'po' : 'order',
  order: sub === 'purchase' ? 'po' : null,
  orderapproval: sub === 'purchase' ? 'po' : null,
}[page] || null);
/** The badge counts a page's data carries are those of this older page name. */
const countsPage = (page, sub) => (page === 'advice' ? (sub === 'purchase' ? 'po' : 'order') : page === 'accounts' ? 'grn' : page);
const mergeCounts = (base, extra = {}) => ({ ...base, ...Object.fromEntries(Object.keys(extra).map((k) => [k, { ...(base[k] || {}), ...extra[k] }])) });
const EMPTY_PAGE = () => Object.fromEntries(PAGE_KEYS.map((c) => [c, ['stockAdvices', 'userDir', 'arrivalTabCounts', 'arrivalTab'].includes(c) ? null : []]));
const EMPTY = () => ({
  users: [], myAccess: {}, counts: {}, settings: { tat: DEFAULT_TAT }, currentUserId: null, ...EMPTY_PAGE(),
});
const allPermsNow = () => Object.fromEntries(MODULES.flatMap((m) => SUBSYSTEMS.filter((s) => !m.only || m.only === s.key).map((s) => [`${s.key}.${m.key}`, m.actions.slice()])));
const newId = (prefix) => `${prefix}${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
const withTat = (v) => ({ ...(v || {}), tat: { ...DEFAULT_TAT, ...(v?.tat || {}) } });
// JSON drops `undefined`; send null instead so the database removes that field
const toPatch = (patch) => Object.fromEntries(Object.entries(patch).filter(([k]) => k !== 'id').map(([k, v]) => [k, v === undefined ? null : v]));

// Older databases keep using the original RPC until the optional SQL is applied.
let lightPageAvailable = true;
let arrivalTabsAvailable = true;
let badgeDataAvailable = true;
const missingRpc = (error) => error?.code === 'PGRST202' || error?.code === '42883';
async function requestPageData(page, sub, arrivalTab = null) {
  if (page === 'arrival' && arrivalTab && arrivalTabsAvailable) {
    const result = await supabase.rpc('arrival_tab_data', { p_sub: sub, p_tab: arrivalTab });
    if (!missingRpc(result.error)) return result;
    arrivalTabsAvailable = false;
  }
  if (lightPageAvailable) {
    const result = await supabase.rpc('page_data_light', { p_page: page, p_sub: sub });
    if (!missingRpc(result.error)) return result;
    lightPageAvailable = false;
  }
  return supabase.rpc('page_data', { p_page: page, p_sub: sub });
}
async function requestBadgeData(page, sub) {
  if (badgeDataAvailable) {
    const result = await supabase.rpc('page_badge_data', { p_page: page, p_sub: sub });
    if (!missingRpc(result.error)) return result;
    badgeDataAvailable = false;
  }
  return requestPageData(page, sub);
}

// profile row ⇄ user object used by the pages
const rowToUser = (r) => ({ ...(r.data || {}), id: r.id, username: r.username, role: r.role, active: r.active, perms: r.perms || {}, alt: r.alt || {} });
const userToRow = ({ id, username, role, active, perms, alt, ...data }) => ({ username, role, active, perms, alt, data });

const ADMIN_FN = 'smart-service';
/** Calls the admin-users Edge Function → { err: error text ('' = ok), data } */
async function invokeAdmin(body) {
  // Deployed in Supabase under the name 'smart-service' (the code is supabase/functions/admin-users/index.ts)
  const { data, error } = await supabase.functions.invoke(ADMIN_FN, { body });
  if (error) {
    try { return { err: (await error.context.json()).error || error.message }; } catch { return { err: error.message || 'Request failed' }; }
  }
  return { err: data?.error || '', data };
}
/** Error text from the admin-users Edge Function ('' = ok). */
const callAdmin = async (body) => (await invokeAdmin(body)).err;

const Ctx = createContext(null);

export function StoreProvider({ children }) {
  const [state, setState] = useState(EMPTY);
  const [status, setStatus] = useState('loading'); // session: loading | ready
  const [page, setPage] = useState({ key: null, ready: false }); // data of the open page
  const [syncError, setSyncError] = useState('');
  const loadedFor = useRef(null);
  const sessionFlight = useRef(null);
  const sessionEpoch = useRef(0);
  const extraFor = useRef(false);
  const pageReq = useRef({ key: null, page: null, sub: null, n: 0 });
  const pageFlight = useRef(null);

  // ── session: own profile (all profiles for admins), access, badge counts ──
  const loadSession = useCallback(async (uid) => {
    if (sessionFlight.current?.uid === uid) return sessionFlight.current.promise;
    const epoch = sessionEpoch.current;
    const run = async () => {
    // one round trip: a normal user can read only their own profile row, an admin reads every row (database rule)
    const [profiles, access, counts] = await Promise.all([
      supabase.from('profiles').select('*'),
      supabase.rpc('my_access'),
      supabase.rpc('sidebar_counts'),
    ]);
    if (epoch !== sessionEpoch.current) return;
    const rows = profiles.data || [];
    const me = rows.find((r) => r.id === uid);
    if (profiles.error || !me) { if (profiles.error) setSyncError(`Could not load your profile: ${profiles.error.message}`); return; }
    const all = { data: isAdminUser(me) ? rows : [me] };
    loadedFor.current = uid;
    setState((s) => ({
      ...s, currentUserId: uid, users: (all.data || [me]).map(rowToUser), myAccess: access.data || {}, counts: mergeCounts(counts.data || {}, s.extraCounts), baseCounts: counts.data || {},
    }));
    // Orders waiting for an advice / trucks waiting for the supplier bill are not in sidebar_counts. Read once, a few
    // seconds after login, so it never competes with what the screen is loading (page visits keep it up to date).
    if (!extraFor.current) { extraFor.current = true; setTimeout(() => extraCounts(), 6000); }
    };
    const promise = run();
    sessionFlight.current = { uid, promise };
    try { return await promise; }
    finally { if (sessionFlight.current?.promise === promise) sessionFlight.current = null; }
  }, []);

  const extraCounts = useCallback(async () => {
    try {
      // a user without Create PO / Sales Order / GRN access gets the same counts from the Advice / Accounts screens
      for (const [pg, sub, alt] of [['po', 'purchase', 'advice'], ['order', 'sales', 'advice'], ['grn', 'purchase', 'accounts']]) {
        let { data } = await requestBadgeData(pg, sub);
        if (!data) ({ data } = await requestBadgeData(alt, sub));
        if (data) setState((s) => { const extra = extraFrom(pg, data, s.extraCounts); return { ...s, extraCounts: extra, counts: mergeCounts(s.baseCounts || {}, extra) }; });
      }
    } catch { /* badge only */ }
  }, []);

  const clear = useCallback(() => {
    sessionEpoch.current += 1;
    sessionFlight.current = null;
    extraFor.current = false;
    loadedFor.current = null;
    pageReq.current = { key: null, page: null, sub: null, n: pageReq.current.n + 1 };
    pageFlight.current = null;
    setState(EMPTY());
    setPage({ key: null, ready: false });
    setStatus('ready');
  }, []);

  useEffect(() => {
    if (!supabase) { setStatus('ready'); return undefined; }
    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session) await loadSession(data.session.user.id);
      setStatus('ready');
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session) clear();
      // deferred: Supabase advises against awaiting other Supabase calls inside this callback
      else if (event === 'SIGNED_IN' && loadedFor.current !== session.user.id) {
        setTimeout(async () => { setStatus('loading'); await loadSession(session.user.id); setStatus('ready'); }, 0);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [loadSession, clear]);

  // ── page data ──
  /** Ask page_data for one page. quiet = refresh in the background (keep showing the current data). */
  const loadPage = useCallback(async (pageName, sub = null, quiet = false, requestedTab = null) => {
    const key = `${pageName}|${sub || ''}`;
    const arrivalTab = pageName === 'arrival' ? (requestedTab || (pageReq.current.key === key && pageReq.current.arrivalTab) || 'arrived') : null;
    const flightKey = `${key}|${arrivalTab || ''}`;
    if (!quiet && pageFlight.current?.key === flightKey && pageReq.current.key === key) return pageFlight.current.promise;
    const run = async () => {
    const n = pageReq.current.n + 1;
    pageReq.current = { key, page: pageName, sub, n, arrivalTab };
    if (!quiet) setPage({ key, ready: false });
    // Pending vendor names are a separate page-authorized call. Sales Billing
    // sees Sales requests; Purchase Accounts sees Purchase/Transport requests.
    const vendorRequestSource = pageName === 'billing' ? 'sales' : pageName === 'accounts' ? 'purchase' : null;
    const vendorRequestLoad = vendorRequestSource
      ? supabase.rpc('pending_vendor_requests', { p_source: vendorRequestSource })
      : null;
    const productionLoad = pageName === 'production' ? supabase.rpc('production_planning_data') : null;
    let { data, error } = await requestPageData(pageName === 'production' ? 'profile' : pageName, sub, arrivalTab);
    const vendorRequestResult = vendorRequestLoad ? await vendorRequestLoad : null;
    const productionResult = productionLoad ? await productionLoad : null;
    const legacy = legacyPage(pageName, sub);
    if (legacy && (error || !data?.pageV2) && pageReq.current.n === n) {
      // database not updated yet: ask for the old page; keep the first answer if only that one worked
      const old = await requestPageData(legacy, sub);
      if (!old.error || error) {
        ({ data, error } = old);
        if (!old.error) pageReq.current.detailPage = legacy;
      }
    }
    if (pageReq.current.n !== n) return null; // superseded by a newer request
    if (error) setSyncError(`Could not load this page: ${error.message}`);
    else {
      const pageData = cleanPageSizes(data.advices ? { ...data, advices: data.advices.map(normalizeAdvice) } : data);
      if (vendorRequestLoad) pageData.vendorRequests = vendorRequestResult?.error ? [] : (vendorRequestResult?.data || []);
      if (productionResult?.error) setSyncError(`Could not load Mill Plan: ${productionResult.error.message}`);
      else if (productionResult?.data) Object.assign(pageData, productionResult.data);
      setState((s) => ({
        ...s, ...EMPTY_PAGE(),
        ...Object.fromEntries(PAGE_KEYS.filter((k) => pageData[k] !== undefined).map((k) => [k, pageData[k]])),
        settings: withTat(pageData.settings),
        ...(['po', 'order', 'grn'].includes(countsPage(pageName, sub)) ? (() => { const extra = extraFrom(countsPage(pageName, sub), pageData, s.extraCounts); return { extraCounts: extra, counts: mergeCounts(s.baseCounts || {}, extra) }; })() : {}),
      }));
    }
    setPage({ key, ready: true });
    return !error;
    };
    const promise = run();
    const flight = { key: flightKey, promise };
    pageFlight.current = flight;
    try { return await promise; }
    finally { if (pageFlight.current === flight) pageFlight.current = null; }
  }, []);

  /** Re-read everything the open screen shows (after another user's change, or a refused save). */
  const refresh = useCallback(async () => {
    const uid = loadedFor.current;
    if (!uid) return;
    const { page: pg, sub } = pageReq.current;
    await Promise.all([loadSession(uid), pg ? loadPage(pg, sub, true) : null]);
  }, [loadSession, loadPage]);

  // ── live: other users' changes arrive as a bare signal (no data); refresh shortly after ──
  useEffect(() => {
    if (!supabase || !state.currentUserId) return undefined;
    let timer;
    const ch = supabase
      .channel('changes')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'change_log' }, () => {
        clearTimeout(timer);
        timer = setTimeout(refresh, 600);
      })
      .subscribe();
    return () => { clearTimeout(timer); supabase.removeChannel(ch); };
  }, [state.currentUserId, refresh]);

  /** Run a write; on error show it and reload what is really saved. Returns the result, or null. */
  const write = useCallback(async (call) => {
    const { data, error } = await call;
    if (error) {
      setSyncError(`Not saved: ${error.message}`);
      refresh();
      return null;
    }
    return data ?? true;
  }, [refresh]);

  // Logged-in user (null = show the login page). A deactivated / deleted user is signed out.
  const user = state.users.find((u) => u.id === state.currentUserId && u.active !== false) || null;
  useEffect(() => {
    if (supabase && status === 'ready' && state.currentUserId && !user) supabase.auth.signOut();
  }, [status, state.currentUserId, user]);

  const can = useCallback(
    (sub, module, action = 'view') => {
      if (isAdminUser(user)) return true;
      // Existing users with the former Sales document/security permissions retain
      // access to the corresponding combined step.
      // Gate Pass is a new step: whoever could do Invoice or Gate-Out before keeps access.
      const keys = module === 'adjustment' ? (sub === 'sales' ? ['adjustment', 'billing', 'docverify'] : ['adjustment', 'grn'])
        : sub === 'sales' && module === 'billing' ? ['billing', 'docverify']
        : sub === 'sales' && module === 'gatepass' ? ['gatepass', 'billing', 'docverify']
        : sub === 'sales' && module === 'gateout' ? ['gateout', 'clearance']
        : module === 'arrival' ? ['arrival', 'gatein']
        : sub === 'purchase' && module === 'orderapproval' ? ['orderapproval', 'indentapproval']
        : sub === 'purchase' && module === 'order' ? ['order', 'indent'] : [module]; // Vehicle Arrival: whoever could do Gate-In keeps access
      return keys.some((key) => state.myAccess?.[`${sub}.${key}`]?.includes(action));
    },
    [user, state.myAccess]
  );
  const canAny = useCallback(
    (sub) => isAdminUser(user) || Object.entries(state.myAccess || {}).some(([k, v]) => k.startsWith(sub + '.') && v.length),
    [user, state.myAccess]
  );

  const api = useMemo(() => {
    const patchList = (key, id, patch) => setState((s) => ({ ...s, [key]: (s[key] || []).map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
    const merge = (key, id, patch) => {
      if (containsLazyMedia(patch)) {
        setSyncError('Not saved: a photo or document is still loading. Reopen the record and try again.');
        return Promise.resolve(null);
      }
      patchList(key, id, patch);
      return write(supabase.rpc('merge_record', { p_collection: key, p_id: id, p_patch: toPatch(patch) }));
    };
    // add locally at once, then let the database store it (and give an advice / order its number)
    const insert = async (key, rec) => {
      setState((s) => ({ ...s, [key]: [rec, ...(s[key] || [])] }));
      const { id, ...data } = rec;
      const res = await write(supabase.rpc('insert_record', { p_collection: key, p_id: id, p_data: data }));
      if (res?.no) patchList(key, id, { no: res.no });
      return res;
    };
    const patchUser = (id, fn) => {
      const cur = state.users.find((u) => u.id === id);
      if (!cur) return;
      const next = fn(cur);
      setState((s) => ({ ...s, users: s.users.map((u) => (u.id === id ? next : u)) }));
      write(supabase.from('profiles').update(userToRow(next)).eq('id', id));
    };

    return {
      state,
      user,
      status,
      page,
      loadPage,
      // Fetch the same page-authorized record with its original photos/documents.
      fetchAdviceDetail: async (id) => {
        const { page: pageName, detailPage, sub } = pageReq.current;
        if (!pageName) throw new Error('This page is no longer open.');
        const { data, error } = await supabase.rpc('page_advice', { p_page: detailPage || (pageName === 'production' ? 'profile' : pageName), p_sub: sub, p_id: id });
        if (error) throw new Error(error.message);
        if (!data) throw new Error('This record is no longer available on this page.');
        return cleanPageSizes({ advices: [normalizeAdvice(data)] }).advices[0];
      },
      fetchArrivalContext: async (sub) => {
        const { data, error } = await requestPageData('arrival', sub);
        if (error || !data?.advices) throw new Error(error?.message || 'Could not load order context.');
        return cleanPageSizes({ advices: data.advices.map(normalizeAdvice) }).advices;
      },
      fetchAdviceMedia: async (advice, path) => {
        const { page: pageName, detailPage, sub } = pageReq.current;
        if (!pageName) throw new Error('This page is no longer open.');
        if (!advice?.id || !Array.isArray(path) || path.length < 2) throw new Error('Invalid attachment.');
        const page = detailPage || (pageName === 'production' ? 'profile' : pageName);
        const guardPath = path[0] === 'reweighs' ? path.slice(0, 2) : path.slice(0, 1);
        const guard = guardPath.reduce((obj, key) => obj?.[key], advice);
        if (!guard || typeof guard !== 'object') throw new Error('This attachment is no longer available.');
        const { data, error } = await supabase.rpc('page_advice_media_checked', { p_page: page, p_sub: sub, p_id: advice.id, p_path: path, p_guard_path: guardPath, p_guard: guard });
        if (missingRpc(error)) {
          const fallback = await supabase.rpc('page_advice', { p_page: page, p_sub: sub, p_id: advice.id });
          if (fallback.error) throw new Error(fallback.error.message);
          const currentGuard = guardPath.reduce((obj, key) => obj?.[key], fallback.data);
          if (!matchesExceptLazyMedia(guard, currentGuard)) throw new Error('This record changed. Refresh the page before opening the attachment.');
          const value = path.reduce((obj, key) => obj?.[key], fallback.data);
          if (typeof value !== 'string' || !value.startsWith('data:')) throw new Error('This attachment is no longer available.');
          return value;
        }
        if (error) throw new Error(error.message);
        if (!data) throw new Error('This attachment is no longer available.');
        return data;
      },
      syncError,
      clearSyncError: () => setSyncError(''),
      can,
      canAny,
      canMenu: (key) => menuAllowed(user, key),

      // ── login ──
      /** Username (or email) + password. Returns an error message, or '' on success. */
      login: async (username, password) => {
        const name = username.trim();
        // the e-mail lookup and the lock check do not depend on each other – ask both at once
        const [look, lock] = await Promise.all([
          name.includes('@') ? Promise.resolve({ data: name }) : supabase.rpc('login_email', { p_username: name }),
          supabase.rpc('login_check', { p_login: name }),
        ]);
        if (look.error) return `Login failed: ${look.error.message}`;
        const email = look.data;
        if (!email) return 'Wrong username or password.';
        // 4 wrong passwords → locked for 15 minutes (see login_failed in schema.sql)
        const lockMsg = (until) => {
          const min = Math.max(1, Math.ceil((new Date(until) - Date.now()) / 60000));
          return `Too many wrong attempts. This user is locked – try again in ${min} minute${min > 1 ? 's' : ''}.`;
        };
        if (lock.data) return lockMsg(lock.data);
        const { data: auth, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) {
          if (/banned/i.test(error.message)) return lockMsg(Date.now() + 15 * 60000);
          if (error.message !== 'Invalid login credentials') return error.message;
          const { data: f } = await supabase.rpc('login_failed', { p_login: name });
          if (f?.locked_until) return lockMsg(f.locked_until);
          return f?.left ? `Wrong username or password. ${f.left} attempt${f.left > 1 ? 's' : ''} left.` : 'Wrong username or password.';
        }
        const [, { data: me }] = await Promise.all([
          supabase.rpc('login_succeeded'),
          supabase.from('profiles').select('active, data').eq('id', auth.user.id).maybeSingle(),
        ]);
        if (!me?.active) {
          await supabase.auth.signOut();
          return me ? 'This user is deactivated. Contact the admin.' : 'This login has no user profile. Contact the admin.';
        }
        // last-login time is only a record – do not make the user wait for it
        supabase.from('profiles').update({ data: { ...me.data, lastLogin: new Date().toISOString() } }).eq('id', auth.user.id).then(() => {}, () => {});
        return '';
      },
      // Always ends this browser's session: ask Supabase to sign out (local scope, max 3 s), then wipe the saved
      // session from the browser ourselves – so even if signOut hangs or fails, a reload cannot log the user back in.
      logout: async () => {
        try {
          await Promise.race([supabase.auth.signOut({ scope: 'local' }), new Promise((r) => setTimeout(r, 3000))]);
        } catch { /* ignore */ }
        try {
          [localStorage, sessionStorage].forEach((st) => Object.keys(st).filter((k) => k.startsWith('sb-')).forEach((k) => st.removeItem(k)));
        } catch { /* ignore */ }
        clear();
        window.location.replace('/'); // fresh start: nothing from the old session can come back
      },
      /** Own password: checks the current one first. Returns an error message, or ''. */
      changeOwnPassword: async (current, next) => {
        const { data } = await supabase.auth.getUser();
        const check = await supabase.auth.signInWithPassword({ email: data?.user?.email, password: current });
        if (check.error) return 'Current password is wrong.';
        const { error } = await supabase.auth.updateUser({ password: next });
        if (error) return error.message;
        patchUser(user.id, (u) => ({ ...u, mustChange: false, pwChangedAt: new Date().toISOString() }));
        return '';
      },

      // ── user management (Edge Function – needs the service role). Each returns an error message, or ''. ──
      // The password given here is temporary: the user must set their own at first login.
      addUser: async ({ password, username, role, perms, alt, ...data }) => {
        const admin = isAdminUser({ role });
        const { err, data: made } = await invokeAdmin({ action: 'create', username, password, role, data, perms: admin ? allPermsNow() : (perms || {}) });
        // the Edge Function does not take Alternative Users; save them on the new profile right away
        if (!err && !admin && made?.id && alt && Object.keys(alt).length) await write(supabase.from('profiles').update({ alt }).eq('id', made.id));
        if (!err) await refresh();
        return err;
      },
      resetPassword: async (id, password) => {
        const err = await callAdmin({ action: 'set_password', id, password });
        if (!err) refresh();
        return err;
      },
      deleteUser: async (id) => {
        const err = await callAdmin({ action: 'delete', id });
        if (!err) await refresh(); // the list is up to date before the dialog closes
        return err;
      },
      updateUser: (id, patch) =>
        patchUser(id, (u) => {
          const next = { ...u, ...patch };
          if (isAdminUser(next) && !isAdminUser(u)) next.perms = allPermsNow(); // promoted → full access
          return next;
        }),

      // ── records ──
      // The number (SLS-0001, SO/26/001 …) is given by the database and filled in when it arrives.
      createAdvice: (type, data) => {
        const rec = { ...data, id: newId('a'), type, no: '', stage: 'CREATED', date: new Date().toISOString(), createdBy: user?.name || '' };
        insert('advices', rec);
        return rec;
      },
      // Sales Order (type 'sales') or Purchase Indent (type 'purchase').
      createOrder: (type, data) => { insert('orders', { ...data, id: newId('o'), type, no: '' }); },
      // Many orders at once (CSV import): one after the other, so the numbers stay in order.
      createOrders: async (type, list) => {
        for (const data of list) await insert('orders', { ...data, id: newId('o'), type, no: '' });
      },
      updateOrder: (id, patch) => merge('orders', id, patch),
      updateAdvice: (id, patch) => merge('advices', id, patch),
      /** Queue an unknown Sales / Purchase / Transport name for the owner. The
       * current document is still saved, so work never stops for a new party. */
      requestVendor: async (type, name, source) => {
        const clean = String(name || '').trim();
        if (!clean || (state.vendors || []).some((v) => v.type === type && String(v.name || '').trim().toLowerCase() === clean.toLowerCase())) return null;
        const route = source === 'sales' || source === 'purchase' ? source : type === 'Sales' ? 'sales' : 'purchase';
        return write(supabase.rpc('create_vendor_request', { p_type: type, p_name: clean, p_source: route }));
      },
      /** Owner review: add the requested name to Master → Vendors, or dismiss it. */
      reviewVendorRequest: async (id, approve) => {
        const res = await write(supabase.rpc('review_vendor_request', { p_id: id, p_approve: approve }));
        if (res) setState((s) => ({ ...s, vendorRequests: (s.vendorRequests || []).filter((r) => r.id !== id) }));
        return res;
      },
      // Masters (key = 'items' | 'uoms' | 'vendors' | 'paymentTerms' | 'groupHeads' | 'departments').
      addRows: async (key, rows) => {
        for (const r of rows) await insert(key, { ...r, id: r.id || newId(key.slice(0, 2)) });
      },
      updateRow: (key, id, patch) => merge(key, id, patch),
      deleteRow: (key, id) => {
        setState((s) => ({ ...s, [key]: (s[key] || []).filter((x) => x.id !== id) }));
        write(supabase.rpc('delete_record', { p_collection: key, p_id: id }));
      },
      deptName: (id) => deptNameOf(state.departments, id),
      // Master → TAT Settings: patch one subsystem's TAT, e.g. setTat('sales', { exitMin: 60 })
      setTat: (sub, patch) => {
        const next = { ...state.settings, tat: { ...state.settings?.tat, [sub]: { ...state.settings?.tat?.[sub], ...patch } } };
        setState((s) => ({ ...s, settings: next }));
        write(supabase.rpc('set_settings', { p_value: next }));
      },
      // Master → TAT Settings: other settings keys, e.g. saveSettings({ calendar }) or saveSettings({ tatRules })
      saveSettings: (patch) => {
        const next = { ...state.settings, ...patch };
        setState((s) => ({ ...s, settings: next }));
        write(supabase.rpc('set_settings', { p_value: next }));
      },
      /** Mill Plan is stored separately so a production user cannot overwrite unrelated settings. */
      saveProduction: (production) => {
        setState((s) => ({ ...s, settings: { ...s.settings, production } }));
        write(supabase.rpc('save_production_plan', { p_value: production }));
      },
      /** People who may do a step (Incharge dropdown) – id + name only. */
      fetchIncharges: async (key) => {
        const { data } = await supabase.rpc('incharges', { p_key: key });
        return data || [];
      },
    };
  }, [state, user, status, page, loadPage, syncError, can, canAny, write, refresh]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export const useStore = () => useContext(Ctx);
