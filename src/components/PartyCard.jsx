import React, { useState } from 'react';
import { useStore } from '../store.jsx';
import { Field, Modal } from './ui.jsx';
import ModalFooter from './ModalFooter.jsx';

/**
 * Details card shown under any Vendor / Customer / Transporter dropdown (Master → Vendors data).
 * `name` = the selected party's name, `type` = 'Purchase' | 'Sales' | 'Transport'. Renders nothing until a name is chosen.
 * Only where `editable` is given (the Loading / Unloading Advice form), whoever may open Master → Vendors gets ONE "Edit details" button: it opens a small form with just the details shown here
 * (contact person, mobile, GST, email, address); it is saved to Master → Vendors, so every other screen shows it too.
 */
const FIELDS = [
  { key: 'contactName', label: 'Contact Person' },
  { key: 'mobile', label: 'Mobile Number' },
  { key: 'gst', label: 'GST Number' },
  { key: 'email', label: 'Email' },
];

function EditModal({ v, onClose }) {
  const { updateRow } = useStore();
  const [f, setF] = useState({ contactName: v.contactName || '', mobile: v.mobile || '', gst: v.gst || '', email: v.email || '', address: v.address || '' });
  const set = (k, x) => setF((s) => ({ ...s, [k]: x }));
  const err = {
    mobile: f.mobile && f.mobile.length !== 10 ? 'Mobile number is 10 digits' : '',
    gst: f.gst && f.gst.length !== 15 ? 'GST number is 15 characters' : '',
    email: f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email) ? 'Enter a valid email' : '',
  };
  const bad = Object.values(err).some(Boolean);
  const save = () => {
    updateRow('vendors', v.id, { contactName: f.contactName.trim(), mobile: f.mobile, gst: f.gst.trim().toUpperCase(), email: f.email.trim(), address: f.address.trim() });
    onClose();
  };
  return (
    <Modal title={`Edit details – ${v.name}`} onClose={onClose} footer={<ModalFooter onClose={onClose} onSave={save} disabled={bad} label="Save" />}>
      <div className="form-grid">
        <Field label="Contact Person"><input value={f.contactName} maxLength={60} onChange={(e) => set('contactName', e.target.value)} /></Field>
        <Field label="Mobile Number" hint={err.mobile}><input inputMode="numeric" value={f.mobile} onChange={(e) => set('mobile', e.target.value.replace(/\D/g, '').slice(0, 10))} /></Field>
        <Field label="GST Number" hint={err.gst}><input value={f.gst} maxLength={15} onChange={(e) => set('gst', e.target.value.toUpperCase())} /></Field>
        <Field label="Email" hint={err.email}><input value={f.email} maxLength={80} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="Address" span={2}><input value={f.address} maxLength={200} onChange={(e) => set('address', e.target.value)} /></Field>
      </div>
      <small className="muted">Saved in Master → Vendors, so every screen shows the new details.</small>
    </Modal>
  );
}

export default function PartyCard({ name, type, style, editable = false }) {
  const { state, canMenu } = useStore();
  const [editing, setEditing] = useState(false);
  const n = String(name || '').trim().toLowerCase();
  if (!n) return null;
  const v = (state.vendors || []).find((x) => (!type || x.type === type) && x.name.trim().toLowerCase() === n);
  if (!v) return <div className="so-cust muted" style={{ display: 'block', ...style }}><b style={{ color: 'var(--text, #222)' }}>{String(name).trim()}</b><br />Not in Master – no saved details (name entered manually).</div>;
  const address = [v.address, v.district, v.state].filter(Boolean).join(', ');

  return (
    <div className="so-cust" style={{ gridColumn: '1 / -1', ...style }}>
      {FIELDS.map((f) => <div key={f.key}><small>{f.label}</small><b>{v[f.key] || '—'}</b></div>)}
      <div className="wide"><small>Address</small><b>{address || '—'}</b></div>
      {editable && canMenu('vendors') && (
        <div className="wide" style={{ textAlign: 'right' }}>
          <button type="button" className="btn sm" onClick={() => setEditing(true)}>Edit details</button>
        </div>
      )}
      {editing && <EditModal v={v} onClose={() => setEditing(false)} />}
    </div>
  );
}
