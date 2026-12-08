import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useStore } from '../store.jsx';
import { MENU_PAGES, SUBSYSTEMS, altsOf, menuAllowed, modulesFor, nameOf } from '../data.js';
import { ROLE_LABEL, isAdminUser } from '../components/auth.js';
import { Empty } from '../components/ui.jsx';
import Select from '../components/Select.jsx';

/*
 * Permissions – lives in Profile (Account Center) → Permissions.
 *  /profile/permissions        → all users (search, role / system filter) with a Permissions button
 *  /profile/permissions/:uid   → one user's page access per system; changes are kept as a draft until "Save Changes".
 * Super Admin / Admin always have every page, so only Users are edited here.
 */

const P = {
  search: <><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></>,
  filter: <><path d="M3 5h18l-7 8v6l-4 2v-8z" /></>,
  grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
  refresh: <><path d="M20 11a8 8 0 0 0-14.9-3.9L3 9" /><path d="M3 4v5h5" /><path d="M4 13a8 8 0 0 0 14.9 3.9L21 15" /><path d="M21 20v-5h-5" /></>,
  shield: <><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" /></>,
  phone: <><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  building: <><rect x="4" y="3" width="16" height="18" rx="1.5" /><path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1M10 21v-3h4v3" /></>,
  save: <><path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" /><path d="M7 3v5h8V3M7 21v-7h10v7" /></>,
  sidebar: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></>,
  layers: <><path d="m12 3 9 5-9 5-9-5z" /><path d="m3 13 9 5 9-5" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2 21a7 7 0 0 1 14 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M22 21a7 7 0 0 0-4-6.3" /></>,
  lock: <><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>,
  unlock: <><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 7.5-2" /></>,
  chevron: <><path d="m9 6 6 6-6 6" /></>,
  back: <><path d="m15 6-6 6 6 6" /></>,
  sales: <><path d="M12 19V5M5 12l7-7 7 7" /></>,
  purchase: <><path d="M12 5v14M5 12l7 7 7-7" /></>,
};
const I = ({ n, s = 16 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[n]}</svg>
);
const RoleBadge = ({ role }) => <span className={`badge ${role === 'superadmin' ? 'purple' : role === 'admin' ? 'blue' : 'gray'}`}>{ROLE_LABEL[role]}</span>;
const initial = (u) => u.name.trim()[0]?.toUpperCase() || '?';
const hasSystem = (u, sub) => isAdminUser(u) || Object.entries(u.perms || {}).some(([k, v]) => k.startsWith(sub + '.') && v.length);

/* ═══════════ All users ═══════════ */
export function PermissionUsers() {
  const { state, deptName } = useStore();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [sys, setSys] = useState('');
  const [spin, setSpin] = useState(0);
  const order = { superadmin: 0, admin: 1, user: 2 };
  const rows = state.users
    .filter((u) => !role || u.role === role)
    .filter((u) => !sys || hasSystem(u, sys))
    .filter((u) => !q || [u.name, u.username, u.mobile, u.email, deptName(u.dept)].join(' ').toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => order[a.role] - order[b.role] || a.name.localeCompare(b.name));

  return (
    <>
      <div className="perm-tools">
        <div className="search-box grow"><I n="search" /><input placeholder="Search user" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <label className="sel-ic"><I n="filter" />
          <Select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">All Roles</option>
            {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </label>
        <label className="sel-ic"><I n="grid" />
          <Select value={sys} onChange={(e) => setSys(e.target.value)}>
            <option value="">All Systems</option>
            {SUBSYSTEMS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </Select>
        </label>
        <button className="btn primary" title="Clear filters and reload" onClick={() => { setQ(''); setRole(''); setSys(''); setSpin((n) => n + 1); }}>
          <span key={spin} className="spin-once"><I n="refresh" /></span>Resync
        </button>
      </div>

      <h3 className="perm-count">All users <span className="muted">({rows.length})</span></h3>
      {rows.length === 0 ? <Empty text="No users found." /> : rows.map((u) => (
        <div key={u.id} className={`perm-ucard ${u.active === false ? 'off' : ''}`}>
          <span className="avatar lg">{initial(u)}</span>
          <div className="perm-uinfo">
            <div className="perm-uname"><b>{u.name}</b><RoleBadge role={u.role} />{u.active === false && <span className="badge red">Inactive</span>}</div>
            <div className="perm-umeta">
              {u.mobile && <span><I n="phone" s={14} />{u.mobile}</span>}
              {u.dept && <span className="chip"><I n="building" s={13} />{deptName(u.dept)}</span>}
            </div>
          </div>
          {isAdminUser(u)
            ? <span className="badge green" title="Super Admin / Admin always have every page">Full access</span>
            : <button className="btn primary" onClick={() => navigate(`/profile/permissions/${u.id}`)}><I n="shield" />Permissions</button>}
        </div>
      ))}
    </>
  );
}

/* ═══════════ One user ═══════════ */
const levelOf = (perms) => (!perms?.includes('view') ? 'None' : perms.includes('action') ? 'Action' : perms.includes('create') ? 'Create' : 'View');

export function UserPermissions({ uid }) {
  const { state, updateUser, deptName } = useStore();
  const target = state.users.find((u) => u.id === uid);
  const [perms, setPerms] = useState(() => structuredClone(target?.perms || {}));
  const [alt, setAlt] = useState(() => structuredClone(target?.alt || {}));
  const [tab, setTab] = useState('modules');
  const [open, setOpen] = useState({});
  const [saved, setSaved] = useState(false);
  const dirty = useMemo(() => target && (JSON.stringify(perms) !== JSON.stringify(target.perms || {}) || JSON.stringify(alt) !== JSON.stringify(target.alt || {})), [perms, alt, target]);

  if (!target) return <><BackLink /><Empty text="User not found." /></>;
  if (isAdminUser(target)) return <><BackLink /><div className="alert info"><b>{target.name}</b> is {ROLE_LABEL[target.role]} – they always have access to every page.</div></>;

  const others = state.users.filter((u) => u.id !== target.id && !isAdminUser(u) && u.active !== false);
  const totalPages = SUBSYSTEMS.reduce((n, s) => n + modulesFor(s.key).length, 0);
  // sidebar pages outside Sales / Purchase (Dashboard, Inventory, Master …) – judged on the draft perms
  const menuOn = (m) => menuAllowed({ role: 'user', perms }, m.key);
  const setMenu = (pages, on) => change(() => setPerms((p) => ({ ...p, ...Object.fromEntries(pages.map((m) => [`menu.${m.key}`, on ? ['view'] : []])) })));
  const change = (fn) => { setSaved(false); fn(); };
  const toggle = (key, a, on) => change(() => setPerms((p) => {
    let list = new Set(p[key] || []);
    on ? list.add(a) : list.delete(a);
    if (on && a !== 'view') list.add('view'); // create / action need view
    if (!on && a === 'view') list = new Set();
    return { ...p, [key]: [...list] };
  }));
  const setAll = (keys, on) => change(() => setPerms((p) => ({ ...p, ...Object.fromEntries(keys.map(({ key, actions }) => [key, on ? actions.slice() : []])) })));
  const setAltFor = (key, ids) => change(() => setAlt((x) => { const n = { ...x }; if (ids.length) n[key] = ids; else delete n[key]; return n; }));
  const save = () => { updateUser(target.id, { perms, alt }); setSaved(true); };

  return (
    <>
      <BackLink />
      <div className="card perm-head">
        <span className="avatar lg">{initial(target)}</span>
        <div className="perm-uinfo">
          <div className="perm-uname"><b>{target.name}</b><RoleBadge role={target.role} /></div>
          <div className="muted" style={{ fontSize: 13 }}>Access for <b>{deptName(target.dept) || 'User'}</b> only.</div>
          <div className="perm-umeta">
            {target.email && <span><I n="mail" s={14} />{target.email}</span>}
            {target.mobile && <span><I n="phone" s={14} />{target.mobile}</span>}
            <span>@{target.username}</span>
          </div>
        </div>
        <button className="btn primary" disabled={!dirty} onClick={save}><I n="save" />Save Changes</button>
      </div>
      {dirty && <div className="alert warn">You have unsaved changes – click <b>Save Changes</b>.</div>}
      {saved && !dirty && <div className="alert ok">Permissions saved for {target.name}.</div>}

      <div className="pill-tabs">
        <button className={tab === 'modules' ? 'on' : ''} onClick={() => setTab('modules')}><I n="layers" />System Modules ({totalPages})</button>
        <button className={tab === 'menu' ? 'on' : ''} onClick={() => setTab('menu')}><I n="sidebar" />Sidebar Menu Access ({MENU_PAGES.filter((m) => menuOn(m)).length}/{MENU_PAGES.length})</button>
        <button className={tab === 'alt' ? 'on' : ''} onClick={() => setTab('alt')}><I n="users" />Alternative Users</button>
      </div>

      {tab === 'menu' && ['Main', 'Master'].map((g) => {
        const pages = MENU_PAGES.filter((m) => m.group === g);
        const seen = pages.filter(menuOn).length;
        const [stText, stCls] = seen === 0 ? ['No Access', 'none'] : seen === pages.length ? ['Full Access', 'full'] : ['Partial Access', 'partial'];
        return (
          <div className="perm-sys" key={g}>
            <div className="perm-sys-head" style={{ cursor: 'default' }}>
              <span className="perm-sys-ic"><I n={g === 'Main' ? 'sidebar' : 'grid'} s={18} /></span>
              <div className="perm-sys-t"><b>{g === 'Main' ? 'Main Menu' : 'Master'}</b><small>{seen} of {pages.length} pages in sidebar</small></div>
              <span className={`pstatus ${stCls}`}>{stText}</span>
              <button className="btn sm danger" disabled={seen === 0} onClick={() => setMenu(pages, false)}><I n="lock" s={14} />Revoke</button>
              <button className="btn sm" disabled={seen === pages.length} onClick={() => setMenu(pages, true)}><I n="unlock" s={14} />Grant</button>
            </div>
            <table className="tbl perm-tbl">
              <thead><tr><th>Page</th><th className="c">Show in sidebar</th></tr></thead>
              <tbody>
                {pages.map((m) => (
                  <tr key={m.key}>
                    <td>{m.label}{m.on && <span className="muted" style={{ fontSize: 12, marginLeft: 8 }}>(on by default)</span>}</td>
                    <td className="c"><input type="checkbox" checked={menuOn(m)} onChange={(e) => setMenu([m], e.target.checked)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}

      {tab !== 'menu' && SUBSYSTEMS.map((s) => {
        const mods = modulesFor(s.key);
        const keys = mods.map((m) => ({ key: `${s.key}.${m.key}`, actions: m.actions }));
        const seen = mods.filter((m) => perms[`${s.key}.${m.key}`]?.includes('view')).length;
        const full = keys.every(({ key, actions }) => actions.every((a) => perms[key]?.includes(a)));
        const [stText, stCls] = seen === 0 ? ['No Access', 'none'] : full ? ['Full Access', 'full'] : ['Partial Access', 'partial'];
        const isOpen = !!open[s.key];
        return (
          <div className="perm-sys" key={s.key}>
            <div className="perm-sys-head" onClick={() => setOpen({ ...open, [s.key]: !isOpen })}>
              <span className={`perm-chev ${isOpen ? 'open' : ''}`}><I n="chevron" /></span>
              <span className="perm-sys-ic"><I n={s.key} s={18} /></span>
              <div className="perm-sys-t"><b>{s.label}</b><small>{seen} of {mods.length} pages visible</small></div>
              <span className={`pstatus ${stCls}`}>{stText}</span>
              {tab === 'modules' && (
                <>
                  <button className="btn sm danger" disabled={seen === 0} onClick={(e) => { e.stopPropagation(); setAll(keys, false); }}><I n="lock" s={14} />Revoke</button>
                  <button className="btn sm" disabled={full} onClick={(e) => { e.stopPropagation(); setAll(keys, true); }}><I n="unlock" s={14} />Grant</button>
                </>
              )}
            </div>
            {isOpen && (
              <table className="tbl perm-tbl">
                <thead>
                  {tab === 'modules'
                    ? <tr><th>Page</th><th className="c">View</th><th className="c">Create</th><th className="c">Action</th></tr>
                    : <tr><th>Page</th><th>Alternative users (can do this page's work when {target.name.split(' (')[0]} is away)</th></tr>}
                </thead>
                <tbody>
                  {mods.map((m) => {
                    const key = `${s.key}.${m.key}`;
                    const pp = perms[key] || [];
                    const lvl = levelOf(pp);
                    return (
                      <tr key={m.key}>
                        <td>
                          {nameOf(s.key, m.key)}
                          <span className={`lvl ${lvl.toLowerCase()}`}>{lvl}</span>
                        </td>
                        {tab === 'modules'
                          ? ['view', 'create', 'action'].map((a) => (
                              <td key={a} className="c">
                                {m.actions.includes(a)
                                  ? <input type="checkbox" checked={pp.includes(a)} onChange={(e) => toggle(key, a, e.target.checked)} />
                                  : <span className="muted">–</span>}
                              </td>
                            ))
                          : <td><AltPicker value={altsOf({ alt }, key)} options={others} disabled={lvl === 'None'} onChange={(ids) => setAltFor(key, ids)} /></td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        );
      })}
    </>
  );
}

const BackLink = () => <Link to="/profile/permissions" className="back-link"><I n="back" />All users</Link>;

/** Multi-select of alternative users – a button showing the choice that opens a checklist inline. */
function AltPicker({ value, options, disabled, onChange }) {
  const [open, setOpen] = useState(false);
  const names = options.filter((o) => value.includes(o.id)).map((o) => o.name.split(' (')[0]);
  const toggle = (id) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  return (
    <div className="alt-pick">
      <button type="button" className={`alt-btn ${names.length ? 'has' : ''}`} disabled={disabled} title={disabled ? 'Give this page first' : ''} onClick={() => setOpen(!open)}>
        <span>{names.length ? names.join(', ') : '— None —'}</span>
        <i>{open ? '▴' : '▾'}</i>
      </button>
      {open && !disabled && (
        <div className="alt-list">
          {options.map((o) => (
            <label key={o.id}>
              <input type="checkbox" checked={value.includes(o.id)} onChange={() => toggle(o.id)} /> {o.name}
            </label>
          ))}
          {value.length > 0 && <button type="button" className="btn sm ghost" onClick={() => onChange([])}>Clear all</button>}
        </div>
      )}
    </div>
  );
}
