import React, { useState } from 'react';
import { Link, NavLink, Navigate, useParams } from 'react-router-dom';
import { useStore } from '../store.jsx';
import { MENU_PAGES } from '../data.js';
import Ico from '../components/Icon.jsx';
import { Empty, Field, Modal, fmtDT } from '../components/ui.jsx';
import ModalFooter from '../components/ModalFooter.jsx';
import { MIN_PW, ROLE_LABEL, canManage, isAdminUser, isSuperAdmin, rolesFor } from '../components/auth.js';
import { PermissionUsers, UserPermissions } from './Permissions.jsx';
import CreateUser from './CreateUser.jsx';
import Select from '../components/Select.jsx';


// Small line icons used on this page.
const P = {
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  userPlus: <><circle cx="9" cy="8" r="4" /><path d="M1 21a8 8 0 0 1 16 0" /><path d="M19 8v6M16 11h6" /></>,
  shield: <><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" /></>,
  shieldCheck: <><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" /><path d="m9 12 2 2 4-4" /></>,
  shieldOff: <><path d="M12 3 4 6v6c0 5 3.5 8 8 9 2-.5 3.8-1.3 5.2-2.6M20 15V6l-8-3-3.2 1.2" /><path d="M3 3l18 18" /></>,
  lock: <><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>,
  key: <><circle cx="8" cy="15" r="4" /><path d="m11 12 9-9M17 6l3 3" /></>,
  grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
  activity: <><path d="M3 12h4l3-8 4 16 3-8h4" /></>,
  edit: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></>,
  trash: <><path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15M10 11v6M14 11v6" /></>,
  refresh: <><path d="M20 11a8 8 0 0 0-14.9-3.9L3 9" /><path d="M3 4v5h5" /><path d="M4 13a8 8 0 0 0 14.9 3.9L21 15" /><path d="M21 20v-5h-5" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></>,
  chevron: <><path d="m9 6 6 6-6 6" /></>,
};
const I = ({ n, s = 18 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[n]}</svg>
);

const initial = (u) => u.name.trim()[0]?.toUpperCase() || '?';
const fmtDay = (t) => (t ? new Date(t).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const fmtTime = (t) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${String(h % 12 || 12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};
const RoleBadge = ({ role }) => <span className={`badge ${role === 'superadmin' ? 'purple' : role === 'admin' ? 'blue' : 'gray'}`}>{ROLE_LABEL[role]}</span>;

/**
 * Account Center (Profile). Sections in the left menu:
 *  My Profile · Security (password) · Create User + Permissions (Super Admin / Admin only).
 * Super Admin adds / changes Super Admins, Admins and Users; Admin adds / changes Users only.
 */
// children = a Master page (Products, Vendors…): it opens on the right of the same Account Center menu.
export default function Profile({ children }) {
  const params = useParams();
  const section = children ? '' : params.section || 'me';
  const uid = params.uid;
  const { user, state, canMenu, logout } = useStore();
  const admin = isAdminUser(user);
  const masterPages = MENU_PAGES.filter((m) => m.group === 'Master' && canMenu(m.key));
  const SECTIONS = [
    { key: 'me', icon: 'user', label: 'My Profile', sub: 'Identity and account details' },
    { key: 'security', icon: 'shield', label: 'Security', sub: 'Password and sign-in' },
    ...(admin ? [
      { key: 'users', icon: 'userPlus', label: 'Create User', sub: 'Add and manage users' },
      { key: 'permissions', icon: 'lock', label: 'Permissions', sub: 'Systems and page access' },
    ] : []),
  ];
  if (!children && !SECTIONS.some((x) => x.key === section) || (uid && section !== 'permissions')) return <Navigate to="/profile" replace />;
  const cur = SECTIONS.find((x) => x.key === section) || SECTIONS[0];

  return (
    <div className="acc">
      <aside className="acc-side">
        <div className="acc-title">
          <span className="acc-ic"><I n="grid" /></span>
          <div><b>Account Center</b><small>Profile administration</small></div>
        </div>
        <div className="acc-me">
          <span className="avatar lg">{initial(user)}</span>
          <div>
            <b>{user.name}</b>
            <small>{user.email || `@${user.username}`}</small>
          </div>
        </div>
        <div className="acc-tags"><RoleBadge role={user.role} />{admin && <span className="badge gray">{state.users.length} users</span>}</div>
        <nav className="acc-nav">
          {SECTIONS.map((x) => (
            <NavLink key={x.key} to={x.key === 'me' ? '/profile' : `/profile/${x.key}`} end className={x.key === section ? 'on' : ''}>
              <span className="acc-ic sm"><I n={x.icon} s={16} /></span>
              <span className="acc-txt"><b>{x.label}</b><small>{x.sub}</small></span>
              {x.key === section && <I n="chevron" s={16} />}
            </NavLink>
          ))}
        </nav>
        {masterPages.length > 0 && (
          <nav className="acc-nav acc-master">
            <div className="acc-grp">Master</div>
            {masterPages.map((m) => (
              <NavLink key={m.key} to={m.path}>
                <span className="acc-ic sm"><Ico name={m.icon} /></span>
                <span className="acc-txt"><b>{m.label}</b></span>
              </NavLink>
            ))}
          </nav>
        )}
        <button className="btn acc-logout" onClick={logout}>Logout</button>
      </aside>

      <section className="acc-main">
        {children}
        {!children && <div className="acc-head">
          <span className="acc-ic"><I n={cur.icon} /></span>
          <div><h1>{cur.label}</h1><p>{cur.sub}</p></div>
        </div>}
        {section === 'me' && <MyProfile />}
        {section === 'security' && <Security />}
        {section === 'users' && <Users />}
        {section === 'permissions' && (uid ? <UserPermissions key={uid} uid={uid} /> : <PermissionUsers />)}
      </section>
    </div>
  );
}

/* ═══════════ My Profile ═══════════ */
function MyProfile() {
  const { user, updateUser, deptName } = useStore();
  const [f, setF] = useState({ name: user.name, email: user.email || '', mobile: user.mobile || '' });
  const [saved, setSaved] = useState(false);
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setSaved(false); };
  const dirty = f.name.trim() !== user.name || f.email.trim() !== (user.email || '') || f.mobile.trim() !== (user.mobile || '');
  return (
    <div className="card">
      <div className="form-grid">
        <Field label="Full name *"><input value={f.name} onChange={set('name')} /></Field>
        <Field label="Username"><input value={user.username} disabled /></Field>
        <Field label="Email"><input type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="Mobile"><input value={f.mobile} onChange={set('mobile')} /></Field>
        <Field label="Role"><input value={ROLE_LABEL[user.role]} disabled /></Field>
        <Field label="Department"><input value={deptName(user.dept) || '—'} disabled /></Field>
        <Field label="Shift"><input value={user.shift?.name ? `${user.shift.name}${user.shift.from ? ` · ${fmtTime(user.shift.from)} – ${fmtTime(user.shift.to)}` : ''}` : '—'} disabled /></Field>
        <Field label="Joined"><input value={fmtDay(user.createdAt)} disabled /></Field>
      </div>
      {saved && <div className="alert ok">Profile saved.</div>}
      <button className="btn primary" disabled={!f.name.trim() || !dirty} onClick={() => { updateUser(user.id, { name: f.name.trim(), email: f.email.trim(), mobile: f.mobile.trim() }); setSaved(true); }}>Save Profile</button>
    </div>
  );
}

/* ═══════════ Security ═══════════ */
export function ChangePassword({ onDone, forced, wide }) {
  const { changeOwnPassword } = useStore();
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState({ cur: '', next: '', again: '' });
  const [msg, setMsg] = useState(null);
  const setP = (k) => (e) => { setPw({ ...pw, [k]: e.target.value }); setMsg(null); };
  const ok = pw.cur && pw.next.length >= MIN_PW && pw.next === pw.again && pw.next !== pw.cur;
  const change = async () => {
    setBusy(true);
    const err = await changeOwnPassword(pw.cur, pw.next);
    setBusy(false);
    if (err) return setMsg({ bad: true, t: forced && err.startsWith('Current') ? 'Temporary password is wrong.' : err });
    setPw({ cur: '', next: '', again: '' });
    setMsg({ bad: false, t: 'Password changed.' });
    onDone?.();
  };
  return (
    <>
      <div className={`form-grid ${wide ? 'pw-grid' : ''}`} style={wide ? undefined : { gridTemplateColumns: '1fr' }}>
        <Field label={forced ? 'Temporary password (given by admin)' : 'Current password'}><input type="password" value={pw.cur} onChange={setP('cur')} /></Field>
        <Field label="New password" hint={pw.next && pw.next === pw.cur ? 'Must be different from the current one' : `At least ${MIN_PW} characters`}><input type="password" value={pw.next} onChange={setP('next')} /></Field>
        <Field label="Confirm new password" hint={pw.again && pw.again !== pw.next ? 'Does not match' : ''}><input type="password" value={pw.again} onChange={setP('again')} /></Field>
      </div>
      {msg && <div className={`alert ${msg.bad ? 'danger' : 'ok'}`}>{msg.t}</div>}
      <button className="btn primary" disabled={!ok || busy} onClick={change}>{busy ? 'Saving…' : forced ? 'Set My Password' : 'Change Password'}</button>
    </>
  );
}

function Security() {
  return (
    <div className="card">
      <h3 style={{ marginBottom: 10 }}>Change Password</h3>
      <ChangePassword />
    </div>
  );
}

/* ═══════════ Create User / User Management ═══════════ */
function Users() {
  const { state, user, updateUser, deptName } = useStore();
  const [edit, setEdit] = useState(null); // null | 'new' | user id
  const [resetFor, setResetFor] = useState(null);
  const [delFor, setDelFor] = useState(null);
  const [actFor, setActFor] = useState(null);
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [showOff, setShowOff] = useState(false);
  const [spin, setSpin] = useState(0);
  const inactive = state.users.filter((u) => u.active === false).length;
  const order = { superadmin: 0, admin: 1, user: 2 };
  const rows = state.users
    .filter((u) => showOff || u.active !== false)
    .filter((u) => !role || u.role === role)
    .filter((u) => !q || [u.name, u.username, u.email, u.mobile, ROLE_LABEL[u.role], deptName(u.dept), u.shift?.name].join(' ').toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => order[a.role] - order[b.role] || a.name.localeCompare(b.name));
  const find = (id) => state.users.find((u) => u.id === id);

  if (edit === 'new') return <CreateUser onClose={() => setEdit(null)} />;

  return (
    <>
      <div className="card acc-card">
        <span className="acc-ic"><I n="userPlus" /></span>
        <div style={{ flex: 1 }}>
          <h3>Create User <span className="badge green">Ready</span></h3>
          <p className="muted">
            {isSuperAdmin(user) ? 'Create Super Admin, Admin or User accounts' : 'Create User accounts'} with department, shift and a temporary password. The user sets their own password at first login.
          </p>
        </div>
        <button className="btn primary" onClick={() => setEdit('new')}><I n="userPlus" s={16} />Add New User</button>
      </div>

      <div className="card acc-card wrap">
        <span className="acc-ic"><I n="shieldCheck" /></span>
        <div style={{ flex: 1, minWidth: 180 }}>
          <h3>User Management <span className="badge gray">{role ? ROLE_LABEL[role] : 'All roles'}</span></h3>
          <p className="muted">{state.users.length} users{inactive && !showOff ? ` · ${inactive} inactive hidden` : ''}</p>
        </div>
        <div className="acc-tools">
          <div className="search-box"><I n="search" s={16} /><input placeholder="Search users…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">All Roles</option>
            {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <button className={`btn ${showOff ? 'on' : ''}`} onClick={() => setShowOff(!showOff)}><I n="shieldOff" s={16} />{showOff ? 'Hide' : 'Show'} Inactive ({inactive})</button>
          <button className="btn" title="Refresh" onClick={() => { setQ(''); setRole(''); setSpin((n) => n + 1); }}><span key={spin} className="spin-once"><I n="refresh" s={16} /></span></button>
        </div>
      </div>

      <div className="card">
        {rows.length === 0 ? <Empty text="No users found." /> : (
          <table className="tbl users-tbl">
            <thead><tr><th>Action</th><th>User</th><th>Department</th><th>Shift</th><th>Password</th><th>Role</th><th>Joined</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((u) => {
                const can = canManage(user, u);
                const off = u.active === false;
                return (
                  <tr key={u.id} className={off ? 'row-off' : ''}>
                    <td className="icon-acts">
                      <button className="i-btn" title="Activity" onClick={() => setActFor(u.id)}><I n="activity" /></button>
                      <button className="i-btn" title={can ? 'Edit' : 'Only a higher role can edit this user'} disabled={!can} onClick={() => setEdit(u.id)}><I n="edit" /></button>
                      <button className="i-btn" title={can ? 'Reset password' : ''} disabled={!can} onClick={() => setResetFor(u.id)}><I n="key" /></button>
                      <button className={`i-btn ${off ? 'ok' : ''}`} title={can ? (off ? 'Activate' : 'Deactivate') : ''} disabled={!can} onClick={() => updateUser(u.id, { active: off })}><I n={off ? 'shieldCheck' : 'shieldOff'} /></button>
                      <button className="i-btn danger" title={can ? 'Delete' : ''} disabled={!can} onClick={() => setDelFor(u.id)}><I n="trash" /></button>
                    </td>
                    <td>
                      <div className="u-cell">
                        <span className="avatar">{initial(u)}</span>
                        <div>
                          <b>{u.name}</b>{u.id === user.id && <span className="muted"> (you)</span>}
                          <small>@{u.username}</small>
                          {u.email && <small>{u.email}</small>}
                          {u.mobile && <small>{u.mobile}</small>}
                        </div>
                      </div>
                    </td>
                    <td>{deptName(u.dept) || '—'}</td>
                    <td>{u.shift?.name ? <><b>{u.shift.name}</b>{u.shift.from && <small className="block muted">{fmtTime(u.shift.from)} – {fmtTime(u.shift.to)}</small>}</> : '—'}</td>
                    <td>{u.mustChange ? <span className="badge amber" title="Set by admin – user must change it at next login">Temp Password</span> : <span className="badge green">Set</span>}</td>
                    <td><RoleBadge role={u.role} /></td>
                    <td>{fmtDay(u.createdAt)}</td>
                    <td>{off ? <span className="badge red">Inactive</span> : <span className="badge green">Active</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {edit && <UserModal target={edit === 'new' ? null : find(edit)} onClose={() => setEdit(null)} />}
      {resetFor && find(resetFor) && <ResetModal target={find(resetFor)} onClose={() => setResetFor(null)} />}
      {delFor && find(delFor) && <DeleteModal target={find(delFor)} onClose={() => setDelFor(null)} />}
      {actFor && find(actFor) && <ActivityModal target={find(actFor)} onClose={() => setActFor(null)} />}
    </>
  );
}

function UserModal({ target, onClose }) {
  const { state, user, addUser, updateUser } = useStore();
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const roles = rolesFor(user);
  const [f, setF] = useState({
    name: target?.name || '', username: target?.username || '', email: target?.email || '', mobile: target?.mobile || '',
    password: '', again: '', role: target?.role || 'user', dept: target?.dept || state.departments?.[0]?.id || '',
    shiftName: target?.shift?.name || '', shiftFrom: target?.shift?.from || '', shiftTo: target?.shift?.to || '',
  });
  const set = (k) => (e) => setF({ ...f, [k]: k === 'username' ? e.target.value.toLowerCase().replace(/\s/g, '') : e.target.value });
  const taken = state.users.some((u) => u.id !== target?.id && (u.username || '').toLowerCase() === f.username.trim());
  const lastSuper = target?.role === 'superadmin' && state.users.filter((u) => u.role === 'superadmin' && u.active !== false).length <= 1;
  const ok = f.name.trim() && f.username.trim() && !taken && (target || (f.password.length >= MIN_PW && f.password === f.again));
  const save = async () => {
    const data = {
      name: f.name.trim(), username: f.username.trim(), email: f.email.trim(), mobile: f.mobile.trim(), role: f.role, dept: f.dept,
      shift: f.shiftName.trim() ? { name: f.shiftName.trim(), from: f.shiftFrom, to: f.shiftTo } : null,
    };
    if (target) { updateUser(target.id, data); return onClose(); }
    setBusy(true);
    const e = await addUser({ ...data, password: f.password });
    setBusy(false);
    if (e) return setErr(e);
    onClose();
  };

  return (
    <Modal title={target ? `Edit User – ${target.name}` : 'Add New User'} wide onClose={onClose}
      footer={<ModalFooter onClose={onClose} onSave={save} disabled={!ok || busy} label={busy ? 'Creating…' : target ? 'Save Changes' : 'Create User'} />}>
      {err && <div className="alert danger">{err}</div>}
      <h4>1. Basic Details</h4>
      <div className="form-grid">
        <Field label="Full name *"><input autoFocus value={f.name} onChange={set('name')} placeholder="e.g. Sunil Verma" /></Field>
        <Field label="Username *" hint={taken ? 'This username is already taken' : 'Used to log in – lowercase, no spaces'}><input value={f.username} onChange={set('username')} /></Field>
        <Field label="Email"><input type="email" value={f.email} onChange={set('email')} placeholder="name@company.com" /></Field>
        <Field label="Mobile"><input value={f.mobile} onChange={set('mobile')} placeholder="98XXXXXXXX" /></Field>
      </div>
      <h4>2. Role & Department</h4>
      <div className="form-grid">
        <Field label="Role *" hint={lastSuper ? 'The only Super Admin – role cannot be changed' : f.role === 'user' ? 'Gets only the pages ticked in Permissions' : 'Gets access to every page'}>
          <Select value={f.role} onChange={set('role')} disabled={lastSuper || roles.length === 1}>
            {(roles.includes(f.role) ? roles : [f.role, ...roles]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </Select>
        </Field>
        <Field label="Department">
          <Select value={f.dept} onChange={set('dept')}>
            {!f.dept && <option value="">— Select department —</option>}
            {(state.departments || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            {f.dept && !(state.departments || []).some((d) => d.id === f.dept) && <option value={f.dept}>{f.dept}</option>}
          </Select>
        </Field>
      </div>
      <h4>3. Shift</h4>
      <div className="form-grid" style={{ gridTemplateColumns: '2fr 1fr 1fr' }}>
        <Field label="Shift name"><input value={f.shiftName} onChange={set('shiftName')} placeholder="Morning / Night / General" /></Field>
        <Field label="From"><input type="time" value={f.shiftFrom} onChange={set('shiftFrom')} disabled={!f.shiftName.trim()} /></Field>
        <Field label="To"><input type="time" value={f.shiftTo} onChange={set('shiftTo')} disabled={!f.shiftName.trim()} /></Field>
      </div>
      {!target && (
        <>
          <h4>4. Temporary Password</h4>
          <div className="form-grid">
            <Field label="Password *" hint={`At least ${MIN_PW} characters`}><input type="password" value={f.password} onChange={set('password')} /></Field>
            <Field label="Confirm password *" hint={f.again && f.again !== f.password ? 'Does not match' : ''}><input type="password" value={f.again} onChange={set('again')} /></Field>
          </div>
          <div className="alert info">
            The user logs in with this password once and must then set their own.
            {f.role === 'user' && <> After creating, tick this user's pages in <b>Permissions</b>.</>}
          </div>
        </>
      )}
    </Modal>
  );
}

function ResetModal({ target, onClose }) {
  const { resetPassword } = useStore();
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const e = await resetPassword(target.id, pw);
    setBusy(false);
    if (e) return setErr(e);
    onClose();
  };
  return (
    <Modal title={`Reset Password – ${target.name}`} onClose={onClose}
      footer={<ModalFooter onClose={onClose} onSave={go} disabled={busy || pw.length < MIN_PW || pw !== again} label={busy ? 'Saving…' : 'Set Temporary Password'} />}>
      {err && <div className="alert danger">{err}</div>}
      <div className="form-grid">
        <Field label="Temporary password" hint={`At least ${MIN_PW} characters`}><input type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        <Field label="Confirm password" hint={again && again !== pw ? 'Does not match' : ''}><input type="password" value={again} onChange={(e) => setAgain(e.target.value)} /></Field>
      </div>
      <p className="muted">Tell the user this password. They must set their own at the next login.</p>
    </Modal>
  );
}

function DeleteModal({ target, onClose }) {
  const { state, deleteUser } = useStore();
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); const e = await deleteUser(target.id); setBusy(false); if (e) return setErr(e); onClose(); };
  const lastSuper = target.role === 'superadmin' && state.users.filter((u) => u.role === 'superadmin').length <= 1;
  return (
    <Modal title={`Delete User – ${target.name}`} onClose={onClose}
      footer={<ModalFooter onClose={onClose} onSave={go} danger disabled={lastSuper || busy} label={busy ? 'Deleting…' : 'Delete User'} />}>
      {err && <div className="alert danger">{err}</div>}
      {lastSuper
        ? <div className="alert danger">This is the only Super Admin and cannot be deleted.</div>
        : <>
            <div className="alert warn">This removes <b>{target.name}</b> (@{target.username}) permanently. They can no longer log in. Their name stays on the records they already made.</div>
            <p className="muted">To stop access for a while instead, use <b>Deactivate</b> – it can be undone.</p>
          </>}
    </Modal>
  );
}

// What this user has done: their sign-in info plus the truck steps recorded under their name.
const STEPS = [
  ['gateIn', 'Gate-In verification'], ['tare', 'First weighment'], ['loading', 'Loading / unloading'], ['final', 'Final weighment'],
  ['invoiceAdjustment', 'Invoice quantity adjustment'], ['billing', 'Invoice & document verification'], ['grn', 'Material receipt (GRN)'], ['accounts', 'Accounts & Finance'], ['dispatch', 'Gate pass'], ['gateOut', 'Gate-Out'],
];
function ActivityModal({ target, onClose }) {
  const { state } = useStore();
  const acts = state.advices
    .flatMap((a) => STEPS.filter(([k]) => a[k] && (a[k].by === target.name || a[k].endBy === target.name)).map(([k, label]) => ({ time: a[k].end || a[k].time, text: `${label} – ${a.no} (${a.transport?.vehicle || ''})` })))
    .filter((x) => x.time)
    .sort((x, y) => new Date(y.time) - new Date(x.time))
    .slice(0, 12);
  return (
    <Modal title={`Activity – ${target.name}`} onClose={onClose}>
      <table className="kvt"><tbody>
        <tr><th>Created</th><td>{target.createdAt ? `${fmtDT(target.createdAt)}${target.createdBy ? ` · by ${target.createdBy}` : ''}` : 'Demo user'}</td></tr>
        <tr><th>Last login</th><td>{target.lastLogin ? fmtDT(target.lastLogin) : 'Never'}</td></tr>
        <tr><th>Password changed</th><td>{target.pwChangedAt ? fmtDT(target.pwChangedAt) : '—'}{target.mustChange ? ' (temporary – not changed by user yet)' : ''}</td></tr>
        <tr><th>Status</th><td>{target.active === false ? 'Inactive' : 'Active'}</td></tr>
      </tbody></table>
      <h4>Recent work</h4>
      {acts.length === 0 ? <Empty text="No truck steps recorded by this user." /> : (
        <table className="tbl mini">
          <tbody>{acts.map((x, i) => <tr key={i}><td className="muted" style={{ whiteSpace: 'nowrap' }}>{fmtDT(x.time)}</td><td>{x.text}</td></tr>)}</tbody>
        </table>
      )}
      {isAdminUser(target) ? null : <p className="muted" style={{ marginTop: 10 }}><Link to={`/profile/permissions/${target.id}`}>Open this user's Permissions →</Link></p>}
    </Modal>
  );
}
