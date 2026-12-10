import React, { useState } from 'react';
import { useStore } from '../store.jsx';

/**
 * Details card shown under any Vendor / Customer / Transporter dropdown (Master → Vendors data).
 * `name` = the selected party's name, `type` = 'Purchase' | 'Sales' | 'Transport'. Renders nothing until a name is chosen.
 * Whoever may open Master → Vendors can add a detail that is missing (Edit beside the "—") (a detail that is already filled cannot be changed here);
 * it is saved to Master → Vendors, so every other screen shows it too.
 */
const FIELDS = [
  { key: 'contactName', label: 'Contact Person', max: 60 },
  { key: 'mobile', label: 'Mobile Number', digits: 10 },
  { key: 'gst', label: 'GST Number', max: 15, upper: true, check: (x) => x.length === 15 || 'GST number is 15 characters' },
  { key: 'email', label: 'Email', max: 80, check: (x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x) || 'Enter a valid email' },
];

export default function PartyCard({ name, type, style }) {
  const { state, canMenu, updateRow } = useStore();
  const [edit, setEdit] = useState(null); // { key, val } while a detail is being typed
  const n = String(name || '').trim().toLowerCase();
  if (!n) return null;
  const v = (state.vendors || []).find((x) => (!type || x.type === type) && x.name.trim().toLowerCase() === n);
  if (!v) return <div className="so-cust muted" style={{ display: 'block', ...style }}><b style={{ color: 'var(--text, #222)' }}>{String(name).trim()}</b><br />Not in Master – no saved details (name entered manually).</div>;
  const canEdit = canMenu('vendors');
  const address = [v.address, v.district, v.state].filter(Boolean).join(', ');

  const cell = (f, shown, wide) => {
    const filled = !!shown;
    const editing = edit?.key === f.key;
    const err = editing && edit.val.trim() && f.check && f.check(edit.val.trim()) !== true ? f.check(edit.val.trim()) : '';
    const bad = f.digits ? edit?.val.length !== f.digits && edit?.val !== '' : !!err;
    return (
      <div key={f.key} className={wide ? 'wide' : undefined}>
        <small>{f.label}</small>
        {editing ? (
          <span style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              value={edit.val} autoFocus inputMode={f.digits ? 'numeric' : undefined} maxLength={f.digits || f.max || 200}
              style={{ width: f.key === 'address' ? 340 : f.digits ? 130 : 200 }}
              onChange={(e) => setEdit({ key: f.key, val: f.digits ? e.target.value.replace(/[^0-9]/g, '') : f.upper ? e.target.value.toUpperCase() : e.target.value })}
            />
            <button type="button" className="btn sm primary" disabled={bad || !edit.val.trim()}
              onClick={() => { updateRow('vendors', v.id, { [f.key]: edit.val.trim() }); setEdit(null); }}>Save</button>
            <button type="button" className="btn sm" onClick={() => setEdit(null)}>Cancel</button>
            {err && <small style={{ color: '#c0392b' }}>{err}</small>}
          </span>
        ) : (
          <b>{shown || '—'}{canEdit && !filled && (
            <button type="button" className="btn sm" style={{ marginLeft: 6 }} title={`${filled ? 'Edit' : 'Add'} ${f.label.toLowerCase()} (saved in Master → Vendors)`}
              onClick={() => setEdit({ key: f.key, val: shown || '' })}>Edit</button>
          )}</b>
        )}
      </div>
    );
  };

  return (
    <div className="so-cust" style={{ gridColumn: '1 / -1', ...style }}>
      {FIELDS.map((f) => cell(f, v[f.key]))}
      {cell({ key: 'address', label: 'Address', max: 200 }, address, true)}
    </div>
  );
}
