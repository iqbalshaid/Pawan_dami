import React, { useState } from 'react';
import { useStore } from '../store.jsx';
import { ChangePassword } from './Profile.jsx';

// Eye / eye-off icon for the show-password toggle inside the password box.
const Eye = ({ off }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
    {off && <path d="M3 3l18 18" />}
  </svg>
);

/** Full-screen login. Users and their passwords are managed in Profile → Users. */
export default function Login() {
  const { login } = useStore();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const msg = await login(username, password);
    setBusy(false);
    setErr(msg);
  };

  return (
    <div className="login-wrap">
      <form className="login-card" onSubmit={submit}>
        <div className="login-brand">
          <img src="/logo.jpg" alt="Pawan Putra Tubes" className="login-logo" />
          <span>Sales &amp; Purchase</span>
        </div>
        <h2>Sign in</h2>
        <label className="field">
          <span>Mobile Number</span>
          <input autoFocus autoComplete="mobile number" value={username} onChange={(e) => { setUsername(e.target.value); setErr(''); }} />
        </label>
        <label className="field">
          <span>Password</span>
          <div className="pw-box">
            <input type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => { setPassword(e.target.value); setErr(''); }} />
            <button type="button" className="pw-eye" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} title={show ? 'Hide password' : 'Show password'}>
              <Eye off={show} />
            </button>
          </div>
        </label>
        {err && <div className="alert danger">{err}</div>}
        <button className="btn primary login-btn" disabled={busy || !username.trim() || !password}>{busy ? 'Signing in…' : 'Login'}</button>
      </form>
    </div>
  );
}

/** Shown right after login while the user still has a temporary password set by an admin. */
export function ForcePassword() {
  const { user, logout } = useStore();
  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="login-brand">
          <img src="/logo.jpg" alt="Pawan Putra Tubes" className="login-logo" />
          <span>Sales &amp; Purchase</span>
        </div>
        <h2>Set your password</h2>
        <p className="muted" style={{ margin: 0 }}>Hi <b>{user.name}</b>, your password was set by the admin. Choose your own password to continue.</p>
        <ChangePassword forced />
        <button type="button" className="btn" onClick={logout}>Logout</button>
      </div>
    </div>
  );
}

/** While the data loads after login (or while the session is being checked). */
export function LoadingScreen() {
  return (
    <div className="login-wrap">
      <div className="login-card" style={{ alignItems: 'center' }}>
        <img src="/logo.jpg" alt="Pawan Putra Tubes" className="login-logo" />
        <div className="page-loading" role="status" aria-label="Loading" style={{ minHeight: 0, padding: 0 }}><span /></div>
      </div>
    </div>
  );
}

/** .env has no Supabase keys yet. */
export function SetupNeeded() {
  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="login-brand">
          <img src="/logo.jpg" alt="Pawan Putra Tubes" className="login-logo" />
          <span>Sales &amp; Purchase</span>
        </div>
        <h2>Database not connected</h2>
        <p className="muted" style={{ margin: 0 }}>
          Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> to the <code>.env</code> file
          (copy <code>.env.example</code>), then restart the app. Setup steps are in <code>SUPABASE_SETUP.md</code>.
        </p>
      </div>
    </div>
  );
}
