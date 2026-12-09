import React, { useState } from 'react';
import { useStore } from '../store.jsx';

/**
 * Details card shown under any Vendor / Customer / Transporter dropdown (Master → Vendors data).
 * `name` = the selected party's name, `type` = 'Purchase' | 'Sales' | 'Transport'. Renders nothing until a name is chosen.
 */
export default function PartyCard({ name, type, style }) {
  const { state, canMenu, updateRow } = useStore();
  const [mob, setMob] = useState(null); // null = not editing, else the number being typed
  const n = String(name || '').trim().toLowerCase();
  if (!n) return null;
  const v = (state.vendors || []).find((x) => (!type || x.type === type) && x.name.trim().toLowerCase() === n);
  if (!v) return <div className="so-cust muted" style={{ display: 'block', ...style }}><b style={{ color: 'var(--text, #222)' }}>{String(name).trim()}</b><br />Not in Master – no saved details (name entered manually).</div>;
  return (
    <div className="so-cust" style={{ gridColumn: '1 / -1', ...style }}>
      {[['Contact Person', v.contactName], ['Mobile Number', v.mobile], ['GST Number', v.gst], ['Email', v.email]].map(([k, x]) => (
        k === 'Mobile Number' && canMenu('vendors') ? (
          <div key={k}>
            <small>{k}</small>
            {mob === null ? (
              <b>{x || '—'} <button type="button" className="btn sm" style={{ marginLeft: 6 }} title="Edit mobile number (saved in Master → Vendors)" onClick={() => setMob(x || '')}>Edit</button></b>
            ) : (
              <span style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <input value={mob} inputMode="numeric" maxLength={10} autoFocus style={{ width: 130 }} onChange={(e) => setMob(e.target.value.replace(/[^0-9]/g, ''))} />
                <button type="button" className="btn sm primary" disabled={mob !== '' && mob.length !== 10} onClick={() => { updateRow('vendors', v.id, { mobile: mob }); setMob(null); }}>Save</button>
                <button type="button" className="btn sm" onClick={() => setMob(null)}>Cancel</button>
              </span>
            )}
          </div>
        ) : <div key={k}><small>{k}</small><b>{x || '—'}</b></div>
      ))}
      <div className="wide"><small>Address</small><b>{[v.address, v.district, v.state].filter(Boolean).join(', ') || '—'}</b></div>
    </div>
  );
}
