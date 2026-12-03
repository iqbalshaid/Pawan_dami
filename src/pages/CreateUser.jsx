import React, { useEffect, useState } from 'react';
import { useStore } from '../store.jsx';
import { MENU_PAGES, SUBSYSTEMS, modulesFor, nameOf } from '../data.js';
import { MIN_PW, ROLE_LABEL, isAdminUser, rolesFor } from '../components/auth.js';

/*
 * Profile → Create User (Add New User).
 * One page: basic details, role, login password (generated), system access, sidebar menu access.
 * Permissions and Alternative Users (the "Backup Assignee") are saved together with the new user.
 */

const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ROLE_HINT = {
  user: 'Users get only the pages ticked below.',
  admin: 'Admins get every page and can add or change Users.',
  superadmin: 'Super Admins get every page and can also add or change Admins.',
};

const Chevron = ({ open }) => (
  <svg className={`cu-chev ${open ? 'open' : ''}`} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
);

const Lbl = ({ children, req }) => <label className="cu-lbl">{children}{req && <b className="cu-req"> *</b>}</label>;

export default function CreateUser({ onClose }) {
  const { state, user, addUser, addRows, saveSettings } = useStore();
  const roles = rolesFor(user);
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null); // { name, username, password } once created
  const [copied, setCopied] = useState(false);
  const [userEdited, setUserEdited] = useState(false);
  const [f, setF] = useState({
    name: '', username: '', email: '', mobile: '', blood: '', dept: '', shift: '', weekOff: [], backup: '',
    role: roles.includes('user') ? 'user' : roles[0],
  });
  const [perms, setPerms] = useState(() => Object.fromEntries(MENU_PAGES.map((m) => [`menu.${m.key}`, m.on ? ['view'] : []])));
  const [open, setOpen] = useState({});
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));

  // ── department / shift "+" ──
  const departments = state.departments || [];
  const [newDept, setNewDept] = useState(null); // null = closed, string = typing
  const [pendingDept, setPendingDept] = useState('');
  useEffect(() => {
    if (!pendingDept) return;
    const d = departments.find((x) => x.name === pendingDept);
    if (d) { set('dept', d.id); setPendingDept(''); }
  }, [departments, pendingDept]);
  const addDept = () => {
    const name = (newDept || '').trim();
    if (!name) return;
    const same = departments.find((d) => d.name.toLowerCase() === name.toLowerCase());
    if (same) set('dept', same.id);
    else { addRows('departments', [{ name, description: '' }]); setPendingDept(name); }
    setNewDept(null);
  };
  // shifts are a Master (Master → Company Shifts, saved in the app settings), so a new one added here stays for everybody
  const shifts = state.settings?.shifts || [];
  const [newShift, setNewShift] = useState(null); // null = closed
  const addShift = () => {
    if (!newShift?.name.trim() || !newShift.from || !newShift.to) return;
    const name = newShift.name.trim();
    const same = shifts.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (same) set('shift', same.id);
    else {
      const s = { id: `sh${Date.now()}`, name, from: newShift.from, to: newShift.to };
      saveSettings({ shifts: [...shifts, s] });
      set('shift', s.id);
    }
    setNewShift(null);
  };
  const fmtShift = (s) => `${s.name}${s.from && s.to ? ` (${s.from} – ${s.to})` : ''}`;

  // ── role / permissions ──
  const full = isAdminUser({ role: f.role });
  const setPerm = (key, a, on, actions) => setPerms((p) => {
    let list = new Set(p[key] || []);
    on ? list.add(a) : list.delete(a);
    if (on && a !== 'view') list.add('view'); // create / action need view
    if (!on && a === 'view') list = new Set();
    return { ...p, [key]: [...list] };
  });
  const setAll = (keys, on) => setPerms((p) => ({ ...p, ...Object.fromEntries(keys.map(({ key, actions }) => [key, on ? actions.slice() : []])) }));
  const menuOn = (m) => perms[`menu.${m.key}`]?.includes('view');
  const setMenu = (pages, on) => setPerms((p) => ({ ...p, ...Object.fromEntries(pages.map((m) => [`menu.${m.key}`, on ? ['view'] : []])) }));
  const menuCount = MENU_PAGES.filter(menuOn).length;
  const sysCount = SUBSYSTEMS.reduce((n, s) => n + modulesFor(s.key).length, 0);

  // ── checks ──
  const username = f.username.trim();
  const taken = state.users.some((u) => (u.username || '').toLowerCase() === username);
  const phoneOk = /^\d{10}$/.test(f.mobile.trim());
  const emailOk = !f.email.trim() || /^\S+@\S+\.\S+$/.test(f.email.trim());
  const pwOk = pw.length >= MIN_PW && pw === again;
  const ok = f.name.trim() && username && !taken && phoneOk && emailOk && pwOk;
  const backups = state.users.filter((u) => u.active !== false && !isAdminUser(u));

  const save = async () => {
    setErr('');
    setBusy(true);
    const shift = shifts.find((s) => s.id === f.shift);
    // the backup assignee covers every page this user is given (Alternative User)
    const alt = !full && f.backup
      ? Object.fromEntries(Object.entries(perms).filter(([k, v]) => !k.startsWith('menu.') && v.includes('view')).map(([k]) => [k, [f.backup]]))
      : {};
    const e = await addUser({
      name: f.name.trim(), username, email: f.email.trim(), mobile: f.mobile.trim(), role: f.role, dept: f.dept,
      bloodGroup: f.blood, weekOff: f.weekOff, shift: shift || null,
      password: pw, perms, alt,
    });
    setBusy(false);
    if (e) return setErr(e);
    setDone({ name: f.name.trim(), username, password: pw });
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(`Username: ${done.username}\nPassword: ${done.password}`); setCopied(true); } catch { /* ignore */ }
  };

  if (done) {
    return (
      <div className="card cu-card">
        <h3>User created ✓</h3>
        <p className="muted"><b>{done.name}</b> can log in now. Share the username and the password you set with them. They must set their own password at first login.</p>
        <div className="cu-cred">
          <div><span>Username</span><b>{done.username}</b></div>
          <div><span>Password</span><b>{done.password}</b></div>
        </div>
        <div className="cu-actions">
          <button className="btn" onClick={copy}>{copied ? 'Copied ✓' : 'Copy username & password'}</button>
          <button className="btn primary" onClick={onClose}>Done</button>
        </div>
      </div>
    );
  }

  return (
    <div className="card cu-card">
      <div className="cu-top">
        <h3>Add New User</h3>
        <button className="btn" onClick={onClose}>← Back to users</button>
      </div>
      {err && <div className="alert danger">{err}</div>}

      <div className="cu-grid">
        <div>
          <Lbl req>Full Name</Lbl>
          <input className="cu-in" autoFocus placeholder="Enter full name" value={f.name}
            onChange={(e) => { set('name', e.target.value); if (!userEdited) set('username', e.target.value.toLowerCase().replace(/[^a-z0-9._-]+/g, '')); }} />
        </div>
        <div>
          <Lbl>Email Address</Lbl>
          <input className="cu-in" type="email" placeholder="name@company.com" value={f.email} onChange={(e) => set('email', e.target.value)} />
          {!emailOk && <small className="cu-err">Enter a valid email</small>}
        </div>
        <div>
          <Lbl req>Username</Lbl>
          <input className="cu-in" placeholder="Used to log in" value={f.username}
            onChange={(e) => { setUserEdited(true); set('username', e.target.value.toLowerCase().replace(/\s/g, '')); }} />
          <small className={taken ? 'cu-err' : 'cu-hint'}>{taken ? 'This username is already taken' : 'Lowercase, no spaces'}</small>
        </div>
        <div>
          <Lbl req>Phone Number</Lbl>
          <input className="cu-in" inputMode="numeric" maxLength={10} placeholder="10-digit phone number" value={f.mobile}
            onChange={(e) => set('mobile', e.target.value.replace(/\D/g, ''))} />
        </div>
        <div>
          <Lbl>Blood Group</Lbl>
          <select className="cu-in" value={f.blood} onChange={(e) => set('blood', e.target.value)}>
            <option value="">Select blood group</option>
            {BLOOD.map((b) => <option key={b}>{b}</option>)}
          </select>
        </div>
        <div />
        <div>
          <Lbl>Department</Lbl>
          <div className="cu-with-add">
            <select className="cu-in" value={f.dept} onChange={(e) => set('dept', e.target.value)}>
              <option value="">Select department</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <button type="button" className="cu-plus" title="Add department" onClick={() => setNewDept(newDept === null ? '' : null)}>+</button>
          </div>
          {newDept !== null && (
            <div className="cu-inline">
              <input className="cu-in" autoFocus placeholder="New department name" value={newDept} onChange={(e) => setNewDept(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addDept())} />
              <button type="button" className="btn primary" onClick={addDept}>Add</button>
            </div>
          )}
        </div>
        <div>
          <Lbl>Company Shift</Lbl>
          <div className="cu-with-add">
            <select className="cu-in" value={f.shift} onChange={(e) => set('shift', e.target.value)}>
              <option value="">Select shift</option>
              {shifts.map((s) => <option key={s.id} value={s.id}>{fmtShift(s)}</option>)}
            </select>
            <button type="button" className="cu-plus" title="Add shift" onClick={() => setNewShift(newShift ? null : { name: '', from: '', to: '' })}>+</button>
          </div>
          {newShift && (
            <div className="cu-inline">
              <input className="cu-in" autoFocus placeholder="Morning / Night / General" value={newShift.name} onChange={(e) => setNewShift({ ...newShift, name: e.target.value })} />
              <input className="cu-in" type="time" value={newShift.from} onChange={(e) => setNewShift({ ...newShift, from: e.target.value })} />
              <input className="cu-in" type="time" value={newShift.to} onChange={(e) => setNewShift({ ...newShift, to: e.target.value })} />
              <button type="button" className="btn primary" onClick={addShift} disabled={!newShift.name.trim() || !newShift.from || !newShift.to}>Add</button>
            </div>
          )}
        </div>
      </div>

      <div className="cu-sec">
        <Lbl>Weekend Off</Lbl>
        <div className="cu-days">
          {DAYS.map((d) => (
            <label key={d}><input type="checkbox" checked={f.weekOff.includes(d)} onChange={(e) => set('weekOff', e.target.checked ? [...f.weekOff, d] : f.weekOff.filter((x) => x !== d))} />{d}</label>
          ))}
        </div>
      </div>

      {!full && (
        <div className="cu-sec" style={{ maxWidth: 'calc(50% - 8px)' }}>
          <Lbl>Backup Assignee</Lbl>
          <select className="cu-in" value={f.backup} onChange={(e) => set('backup', e.target.value)}>
            <option value="">None</option>
            {backups.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <small className="cu-hint">Covers this user's pages as the Alternative User while they are away.</small>
        </div>
      )}

      <div className="cu-note">
        <b>Login Password</b>
        <p>Set the password this user will log in with. They must change it to their own at first login.</p>
        <div className="cu-grid" style={{ margin: '12px 0 0' }}>
          <div>
            <Lbl req>Password</Lbl>
            <div className="cu-with-add">
              <input className="cu-in" type={showPw ? 'text' : 'password'} autoComplete="new-password" placeholder={`At least ${MIN_PW} characters`} value={pw} onChange={(e) => setPw(e.target.value)} />
              <button type="button" className="cu-plus" title={showPw ? 'Hide password' : 'Show password'} onClick={() => setShowPw(!showPw)}>{showPw ? '🙈' : '👁'}</button>
            </div>
            {pw && pw.length < MIN_PW && <small className="cu-err">At least {MIN_PW} characters</small>}
          </div>
          <div>
            <Lbl req>Confirm Password</Lbl>
            <input className="cu-in" type={showPw ? 'text' : 'password'} autoComplete="new-password" placeholder="Type the password again" value={again} onChange={(e) => setAgain(e.target.value)} />
            {again && again !== pw && <small className="cu-err">Does not match</small>}
          </div>
        </div>
      </div>

      <div className="cu-sec">
        <Lbl req>Select Role</Lbl>
        <div className="cu-pills">
          {roles.map((r) => (
            <button type="button" key={r} className={`cu-pill ${f.role === r ? 'on' : ''}`} onClick={() => set('role', r)}><i />{ROLE_LABEL[r]}</button>
          ))}
        </div>
        <small className="cu-hint">{ROLE_HINT[f.role]}</small>
      </div>

      {full ? (
        <div className="alert info">{ROLE_LABEL[f.role]} always has every page and the whole sidebar, so there is nothing to tick here.</div>
      ) : (
        <>
          <div className="cu-sec">
            <div className="cu-row"><h4>System Access Permissions</h4><span className="cu-hint">{SUBSYSTEMS.length} systems · {sysCount} pages</span></div>
            <p className="cu-hint">Open a system to choose what this user can do on each page. Use "All" or "None" for quick selection.</p>
            {SUBSYSTEMS.map((s) => {
              const mods = modulesFor(s.key);
              const keys = mods.map((m) => ({ key: `${s.key}.${m.key}`, actions: m.actions }));
              const seen = keys.filter(({ key }) => perms[key]?.includes('view')).length;
              const isOpen = !!open[s.key];
              return (
                <div className="cu-sys" key={s.key}>
                  <div className="cu-sys-head" onClick={() => setOpen({ ...open, [s.key]: !isOpen })}>
                    <Chevron open={isOpen} />
                    <b>{s.label}</b><span className="cu-count">{seen}/{mods.length}</span>
                    <span className="grow" />
                    <button type="button" className="cu-link" onClick={(e) => { e.stopPropagation(); setAll(keys, true); }}>All</button>
                    <button type="button" className="cu-link none" onClick={(e) => { e.stopPropagation(); setAll(keys, false); }}>None</button>
                  </div>
                  {isOpen && (
                    <table className="tbl perm-tbl">
                      <thead><tr><th>Page</th><th className="c">View</th><th className="c">Create</th><th className="c">Action</th></tr></thead>
                      <tbody>
                        {mods.map((m) => {
                          const key = `${s.key}.${m.key}`;
                          const pp = perms[key] || [];
                          return (
                            <tr key={m.key}>
                              <td>{nameOf(s.key, m.key)}</td>
                              {['view', 'create', 'action'].map((a) => (
                                <td key={a} className="c">
                                  {m.actions.includes(a)
                                    ? <input type="checkbox" checked={pp.includes(a)} onChange={(e) => setPerm(key, a, e.target.checked, m.actions)} />
                                    : <span className="muted">–</span>}
                                </td>
                              ))}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              );
            })}
          </div>

          <div className="cu-sec">
            <div className="cu-row">
              <div>
                <h4>Sidebar Menu Access</h4>
                <span className="cu-hint">Select which menu items this user can see ({menuCount} of {MENU_PAGES.length} selected)</span>
              </div>
              <span className="cu-row-r">
                <button type="button" className="cu-link" onClick={() => setMenu(MENU_PAGES, true)}>Select All</button>
                <i className="cu-sep" />
                <button type="button" className="cu-link gray" onClick={() => setMenu(MENU_PAGES, false)}>Clear All</button>
              </span>
            </div>
            {[['Main', 'MAIN NAVIGATION'], ['Master', 'MASTER']].map(([g, title]) => (
              <div key={g}>
                <div className="cu-grp">{title}</div>
                <div className="cu-chips">
                  {MENU_PAGES.filter((m) => m.group === g).map((m) => (
                    <button type="button" key={m.key} className={`cu-chip ${menuOn(m) ? 'on' : ''}`} onClick={() => setMenu([m], !menuOn(m))}>
                      <i>{menuOn(m) ? '✓' : ''}</i>{m.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="cu-actions">
        <button className="btn" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn primary" onClick={save} disabled={!ok || busy}>{busy ? 'Creating…' : 'Create User'}</button>
      </div>
    </div>
  );
}
