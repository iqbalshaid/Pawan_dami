import React, { useState } from 'react';
import Ico from '../components/Icon.jsx';
import { useStore } from '../store.jsx';
import { PARTY_LABEL, blankUom, blankVendor, impactOf, vendorErrors } from '../data.js';
import { Field, Modal, PageHead } from '../components/ui.jsx';
import { STATES, DISTRICTS } from '../lib/indiaDistricts.js';
import DataTable, { actionsColumn } from '../components/DataTable.jsx';
import ModalFooter from '../components/ModalFooter.jsx';
import Tabs from '../components/Tabs.jsx';
import ChoiceModal from '../components/ChoiceModal.jsx';
import formFields from '../components/formFields.jsx';
import { lc } from '../components/format.js';
import { downloadCsv, parseCsv, readFileText } from '../components/csv.js';
import { ExportButtons, ImportButtons, ImportMsg } from '../components/DataIO.jsx';
import { importMessage, importRows } from '../components/importRows.js';
import useSafeDelete from '../components/useSafeDelete.js';

const dash = (v) => v || '—';

/* ═══════════ UOM: Name, abbreviation, description – add, edit, delete ═══════════ */
export function UomPage() {
  const { state, addRows, updateRow } = useStore();
  const [edit, setEdit] = useState(null);
  const [msg, setMsg] = useState(null);
  const list = state.uoms || [];
  const remove = useSafeDelete('uoms', setMsg);
  const onImport = (rows) => {
    const { added, errors } = importRows(rows, list, (r, pool) => {
      const d = { name: String(r.Name || '').trim(), abbr: String(r.Abbreviation || '').trim(), description: String(r.Description || '').trim() };
      if (!d.name || !d.abbr) return 'Name and Abbreviation are required';
      if (pool.some((u) => lc(u.abbr) === lc(d.abbr))) return `${d.abbr} already exists`;
      return d;
    });
    if (added.length) addRows('uoms', added);
    setMsg(importMessage(added.length, errors, 'unit'));
  };
  return (
    <>
      <PageHead
        title="Master · UOM" sub="Units of measure used by Products (e.g. MT, Kg, Nos)."
        right={
          <>
            <ImportButtons
              format={{ filename: 'uom-format.csv', required: ['Name', 'Abbreviation'], headers: ['Name', 'Abbreviation', 'Description'], sample: [['Metric Ton', 'MT', 'Steel – 1000 kg']] }}
              onImport={onImport}
            />
            <ExportButtons title="UOM" filename="uom" rows={list} columns={[['Name', (u) => u.name], ['Abbreviation', (u) => u.abbr], ['Description', (u) => u.description]]} />
            <button className="btn primary" onClick={() => setEdit('new')}><Ico name="add" />Add Unit</button>
          </>
        }
      />
      <ImportMsg msg={msg} clear={() => setMsg(null)} />
      <div className="card">
        <DataTable
          rows={list} empty="No units."
          columns={[
            ['Name', (u) => u.name],
            ['Abbreviation', (u) => <b>{u.abbr}</b>],
            ['Description', (u) => dash(u.description)],
            actionsColumn((u) => setEdit(u.id), (u) => remove(u, `unit ${u.abbr}`)),
          ]}
        />
      </div>
      {edit && (
        <UomModal uom={edit === 'new' ? null : list.find((u) => u.id === edit)} list={list} onClose={() => setEdit(null)}
          onSave={(d, old) => (old ? updateRow('uoms', old.id, d) : addRows('uoms', [d]))} />
      )}
    </>
  );
}

export function UomModal({ uom, list, onClose, onSave }) {
  const { state, updateRow } = useStore();
  const [f, setF] = useState(uom || blankUom());
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const dup = list.some((u) => u.id !== uom?.id && lc(u.abbr) === lc(f.abbr));
  const { input } = formFields(f, set, { abbr: dup ? 'Already used' : '' });
  const save = () => {
    const d = { name: f.name.trim(), abbr: f.abbr.trim(), description: f.description.trim() };
    // Renaming an abbreviation carries the products that use it along.
    if (uom && uom.abbr !== d.abbr) (state.items || []).filter((x) => x.uom === uom.abbr).forEach((x) => updateRow('items', x.id, { uom: d.abbr }));
    onSave(d, uom);
    onClose();
  };
  return (
    <Modal title={uom ? `Edit Unit – ${uom.abbr}` : 'Add Unit'} onClose={onClose}
      footer={<ModalFooter onClose={onClose} onSave={save} disabled={!(f.name.trim() && f.abbr.trim() && !dup)} />}>
      <div className="form-grid">
        {input('Name *', 'name', { placeholder: 'e.g. Metric Ton' })}
        {input('Abbreviation *', 'abbr', { placeholder: 'e.g. MT' })}
        {input('Description', 'description', {}, 2)}
      </div>
    </Modal>
  );
}

/* ═══════════ Departments: Name, description – add, edit, delete (picked on users and indents) ═══════════ */
export function DepartmentsPage() {
  const { state, addRows, updateRow } = useStore();
  const [edit, setEdit] = useState(null);
  const [msg, setMsg] = useState(null);
  const list = state.departments || [];
  const usersOf = (d) => (state.userDir || []).filter((u) => u.dept === d.id);
  const remove = useSafeDelete('departments', setMsg);
  const onImport = (rows) => {
    const { added, errors } = importRows(rows, list, (r, pool) => {
      const d = { name: String(r.Name || '').trim(), description: String(r.Description || '').trim() };
      if (!d.name) return 'Name is required';
      if (pool.some((x) => lc(x.name) === lc(d.name))) return `${d.name} already exists`;
      return d;
    });
    if (added.length) addRows('departments', added);
    setMsg(importMessage(added.length, errors, 'department'));
  };
  const usersCell = (d) => {
    const us = usersOf(d);
    if (!us.length) return <span className="muted">—</span>;
    return <span title={us.map((u) => u.name).join(', ')}>{us.length} – {us.slice(0, 3).map((u) => u.name.split(' (')[0]).join(', ')}{us.length > 3 ? '…' : ''}</span>;
  };
  return (
    <>
      <PageHead
        title="Master · Departments" sub="Departments a user belongs to (picked in Profile → Create User) and suggested on Purchase Indents."
        right={
          <>
            <ImportButtons
              format={{ filename: 'departments-format.csv', required: ['Name'], headers: ['Name', 'Description'], sample: [['Production', 'Tube mill lines'], ['Maintenance', '']] }}
              onImport={onImport}
            />
            <ExportButtons title="Departments" filename="departments" rows={list} columns={[['Name', (d) => d.name], ['Description', (d) => d.description], ['Users', (d) => usersOf(d).length]]} />
            <button className="btn primary" onClick={() => setEdit('new')}><Ico name="add" />Add Department</button>
          </>
        }
      />
      <ImportMsg msg={msg} clear={() => setMsg(null)} />
      <div className="card">
        <DataTable
          rows={list} empty="No departments."
          columns={[
            ['Department', (d) => <b>{d.name}</b>],
            ['Description', (d) => dash(d.description)],
            ['Users', usersCell],
            actionsColumn((d) => setEdit(d.id), (d) => remove(d, `department ${d.name}`, 'Move those users to another department first.')),
          ]}
        />
      </div>
      {edit && <DeptModal dept={edit === 'new' ? null : list.find((d) => d.id === edit)} list={list} onClose={() => setEdit(null)}
        onSave={(d, old) => (old ? updateRow('departments', old.id, d) : addRows('departments', [d]))} />}
    </>
  );
}

function DeptModal({ dept, list, onClose, onSave }) {
  const [f, setF] = useState({ name: dept?.name || '', description: dept?.description || '' });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const dup = list.some((d) => d.id !== dept?.id && lc(d.name) === lc(f.name));
  const { input } = formFields(f, set, { name: dup ? 'Already exists' : 'Renaming updates every user in this department' });
  const save = () => { onSave({ name: f.name.trim(), description: f.description.trim() }, dept); onClose(); };
  return (
    <Modal title={dept ? `Edit Department – ${dept.name}` : 'Add Department'} onClose={onClose}
      footer={<ModalFooter onClose={onClose} onSave={save} disabled={!f.name.trim() || dup} />}>
      <div className="form-grid">
        {input('Department name *', 'name', { autoFocus: true, placeholder: 'e.g. Production' }, 2)}
        {input('Description', 'description', {}, 2)}
      </div>
    </Modal>
  );
}

/* ═══════════ Customers (Sales) / Suppliers (Purchase) – doc "Vendors":
   Name, Address, Mobile, Contact, GST, PAN, email, state, TDS, contact persons ═══════════ */
const VENDOR_CSV = [
  ['Name', 'name'], ['Address', 'address'], ['Mobile', 'mobile'], ['Contact Name', 'contactName'],
  ['GST', 'gst'], ['Email', 'email'], ['State', 'state'], ['District', 'district'], ['TDS', 'tds'],
];

/** Master → Vendors: Customers (type 'Sales') and Suppliers (type 'Purchase') as tabs. */
export function VendorsPage() {
  const { state, addRows } = useStore();
  const [type, setType] = useState('Sales');
  const label = PARTY_LABEL[type];
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);
  const [picking, setPicking] = useState(false); // popup: Customer or Supplier?
  const [newType, setNewType] = useState('Sales');
  const [msg, setMsg] = useState(null);
  const list = state.vendors || [];
  const rows = list
    .filter((v) => v.type === type)
    .filter((v) => !q || [v.name, v.contactName, v.mobile, v.gst, v.state, v.district].join(' ').toLowerCase().includes(q.toLowerCase()));
  const remove = useSafeDelete('vendors', setMsg);

  const importCsv = async (file) => {
    const { added, errors } = importRows(parseCsv(await readFileText(file)), list, (r, pool) => {
      const f = blankVendor(type);
      VENDOR_CSV.forEach(([h, k]) => { if (r[h]) f[k] = r[h]; });
      f.tds = lc(f.tds) === 'yes' ? 'Yes' : 'No';
      f.gst = f.gst.toUpperCase();
      const e = vendorErrors(f);
      if (pool.some((v) => v.type === type && lc(v.name) === lc(f.name))) e.name = 'Name already exists';
      return Object.keys(e).length ? Object.values(e).join(', ') : f;
    });
    if (added.length) addRows('vendors', added);
    setMsg(importMessage(added.length, errors, label.toLowerCase()));
  };

  return (
    <>
      <PageHead
        title="Master · Vendors"
        sub={type === 'Sales'
          ? 'Sales vendors (customers) – picked as the party on Sales Orders and Loading Advices.'
          : type === 'Purchase' ? 'Purchase vendors (suppliers) – linked to Purchase Products and picked as the PO / Unloading Advice supplier.' : 'Transport vendors (transporters) we hire for trucks.'}
        right={
          <>
            <ImportButtons
              format={{ filename: `${label.toLowerCase()}-vendors-format.csv`, headers: VENDOR_CSV.map((c) => c[0]), required: [VENDOR_CSV[0][0]], sample: [['ABC Steels', 'Urla, Raipur', '9876543210', 'Ramesh', '22ABCDE1234F1Z5', 'abc@example.com', 'Chhattisgarh', 'Raipur', 'No']] }}
              onFile={importCsv}
            />
            <ExportButtons
              title={`${label} Vendors`} filename={`${label.toLowerCase()}-vendors`} rows={rows}
              columns={[
                ...VENDOR_CSV.map(([h, k]) => [h, (v) => v[k]]),
                ['Contact Persons', (v) => (v.contacts || []).map((c) => [c.name, c.mobile].filter(Boolean).join(' ')).join('; ')],
              ]}
            />
            <button className="btn primary" onClick={() => setPicking(true)}><Ico name="add" />Add Vendor</button>
          </>
        }
      />
      <ImportMsg msg={msg} clear={() => setMsg(null)} />
      <Tabs
        value={type} onChange={(k) => { setType(k); setMsg(null); }}
        tabs={[['Sales', 'Sales'], ['Purchase', 'Purchase'], ['Transport', 'Transport']].map(([k, l]) => ({ key: k, label: l, count: list.filter((v) => v.type === k).length }))}
      />
      <div className="card">
        <div className="toolbar"><input placeholder="Search name / contact / mobile / GST / state…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <DataTable
          rows={rows} empty={`No ${label.toLowerCase()} vendors.`}
          columns={[
            ['Name', (v) => <><b>{v.name}</b><div className="muted clip">{v.address}</div></>],
            ['Contact', (v) => <>{dash(v.contactName)}{v.contacts?.length > 0 && <div className="muted">+{v.contacts.length} more</div>}</>],
            ['Mobile', (v) => dash(v.mobile)], ['GST', (v) => dash(v.gst)],
            ['Email', (v) => dash(v.email)], ['State', (v) => dash(v.state)], ['District', (v) => dash(v.district)], ['TDS', (v) => v.tds],
            type === 'Purchase' && ['Products', (v) => dash((state.items || []).filter((x) => x.vendorIds?.includes(v.id)).length)],
            actionsColumn((v) => setEdit(v.id), (v) => remove(v, `${label.toLowerCase()} ${v.name}`)),
          ]}
        />
      </div>
      {picking && (
        <ChoiceModal
          title="Add Vendor" question="Which type of vendor?" onClose={() => setPicking(false)}
          options={[['Sales', 'Sales', ''], ['Purchase', 'Purchase', ''], ['Transport', 'Transport', '']]}
          onPick={(t) => { setPicking(false); setNewType(t); setEdit('new'); }}
        />
      )}
      {edit && <VendorModal type={edit === 'new' ? newType : list.find((v) => v.id === edit)?.type} vendor={edit === 'new' ? null : list.find((v) => v.id === edit)} onClose={() => setEdit(null)} />}
    </>
  );
}

// type = 'Sales' (Customer) | 'Purchase' (Supplier), chosen in the popup before this form opened
export function VendorModal({ type, vendor, onClose, onSaved }) {
  const { state, addRows, updateRow } = useStore();
  const label = PARTY_LABEL[type] || 'Vendor';
  const transport = type === 'Transport';
  const who = transport ? 'Transporter' : 'Vendor'; // wording for this kind of party
  const [f, setF] = useState(vendor ? { ...blankVendor(vendor.type), ...vendor } : blankVendor(type));
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const err = vendorErrors(f);
  if ((state.vendors || []).some((v) => v.id !== vendor?.id && v.type === type && lc(v.name) === lc(f.name))) err.name = `A ${transport ? 'transporter' : `${label.toLowerCase()} vendor`} with this name already exists`;
  const { input, select } = formFields(f, set, err);
  const setContact = (i, k, v) => set('contacts', f.contacts.map((c, x) => (x === i ? { ...c, [k]: v } : c)));
  const save = () => {
    const d = { ...f, type, name: f.name.trim(), gst: f.gst.trim().toUpperCase(), contacts: f.contacts.filter((c) => c.name.trim()) };
    vendor ? updateRow('vendors', vendor.id, d) : addRows('vendors', [d]);
    onSaved?.(d);
    onClose();
  };
  return (
    <Modal title={vendor ? `Edit ${who}${transport ? '' : ` (${label})`} – ${vendor.name}` : `Add ${who}${transport ? '' : ` (${label})`}`} wide onClose={onClose}
      footer={<ModalFooter onClose={onClose} onSave={save} disabled={Object.keys(err).length > 0} label={`Save ${who}`} />}>
      <div className="form-grid">
        {input(`${who} Name *`, 'name')}
        {input('Address', 'address', {}, 2)}
        {input('Mobile (10 digits)', 'mobile', { inputMode: 'numeric', maxLength: 10 })}
        {input('Contact Name', 'contactName')}
        {input('GST (15 characters)', 'gst', { maxLength: 15 })}
        {input('Email', 'email', { type: 'email' })}
        <Field label="State">
          <select value={f.state} onChange={(e) => setF((s) => ({ ...s, state: e.target.value, district: '' }))}>
            <option value="">Select state</option>
            {[...(f.state && !STATES.includes(f.state) ? [f.state] : []), ...STATES].map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </Field>
        <Field label="District">
          <select value={f.district || ''} disabled={!f.state} onChange={(e) => set('district', e.target.value)}>
            <option value="">{f.state ? 'Select district' : 'Select state first'}</option>
            {[...(f.district && !(DISTRICTS[f.state] || []).includes(f.district) ? [f.district] : []), ...(DISTRICTS[f.state] || [])].map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </Field>
        {select('TDS', 'tds', [['No', 'No'], ['Yes', 'Yes']])}
      </div>
      <h4>Contact Persons</h4>
      {f.contacts.length > 0 && (
        <DataTable
          mini rows={f.contacts.map((c, i) => ({ ...c, i }))}
          columns={[
            ...[['name', 'Name *'], ['designation', 'Designation'], ['mobile', 'Mobile'], ['email', 'Email']].map(([k, h]) => [h, (c) => <input value={c[k]} onChange={(e) => setContact(c.i, k, e.target.value)} />]),
            ['', (c) => <button className="icon-btn" onClick={() => set('contacts', f.contacts.filter((_, x) => x !== c.i))}>✕</button>],
          ]}
        />
      )}
      <button className="btn sm" onClick={() => set('contacts', [...f.contacts, { name: '', designation: '', mobile: '', email: '' }])}><Ico name="add" />Add contact person</button>
    </Modal>
  );
}

/* ═══════════ Payment Terms: Value (text) – add and delete only (no edit) ═══════════ */
export function PaymentTermsPage() {
  const { state, addRows, deleteRow } = useStore();
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState(null);
  const list = state.paymentTerms || [];
  const usedBy = (p) => (state.orders || []).filter((o) => lc(o.paymentTerms) === lc(p.value)).length;
  const onImport = (rows) => {
    const { added, errors } = importRows(rows, list, (r, pool) => {
      const v = String(r.Value || '').trim();
      if (!v) return 'Value is blank';
      if (pool.some((p) => lc(p.value) === lc(v))) return `"${v}" already exists`;
      return { value: v };
    });
    if (added.length) addRows('paymentTerms', added);
    setMsg(importMessage(added.length, errors, 'payment term'));
  };
  return (
    <>
      <PageHead
        title="Master · Payment Terms" sub="Commercial terms and credit days, picked on the Sales Order. Terms can only be added or deleted (no edit)."
        right={
          <>
            <ImportButtons
              format={{ filename: 'payment-terms-format.csv', required: ['Value'], headers: ['Value'], sample: [['60 days credit'], ['50% advance, 50% on delivery']] }}
              onImport={onImport}
            />
            <ExportButtons title="Payment Terms" filename="payment-terms" rows={list} columns={[['Value', (p) => p.value], ['Used on Sales Orders', usedBy]]} />
            <button className="btn primary" onClick={() => setAdding(true)}><Ico name="add" />Add Payment Term</button>
          </>
        }
      />
      <ImportMsg msg={msg} clear={() => setMsg(null)} />
      <div className="card">
        <DataTable
          rows={list} empty="No payment terms."
          columns={[
            ['Value', (p) => <b>{p.value}</b>],
            ['Used on Sales Orders', (p) => dash(usedBy(p))],
            actionsColumn(null, (p) => confirm(`Delete payment term "${p.value}"? Orders already saved keep their text.`) && deleteRow('paymentTerms', p.id)),
          ]}
        />
      </div>
      {adding && <PaymentTermModal list={list} onClose={() => setAdding(false)} onSave={(v) => addRows('paymentTerms', [{ value: v }])} />}
    </>
  );
}

function PaymentTermModal({ list, onClose, onSave }) {
  const [value, setValue] = useState('');
  const dup = list.some((p) => lc(p.value) === lc(value));
  const save = () => { onSave(value.trim()); onClose(); };
  return (
    <Modal title="Add Payment Term" onClose={onClose}
      footer={<ModalFooter onClose={onClose} onSave={save} disabled={!value.trim() || dup} />}>
      <div className="form-grid">
        <Field label="Payment Term *" hint={dup ? 'Already exists' : ''} span={2}>
          <input value={value} autoFocus onChange={(e) => setValue(e.target.value)} placeholder="e.g. 60 days credit" />
        </Field>
      </div>
    </Modal>
  );
}

/* ═══════════ Company Shifts: Name, from, to – add, edit, delete. Kept in the app settings (settings.shifts);
   a user keeps a copy ({ id, name, from, to }) that is updated when the shift is edited here. ═══════════ */
const fmtShiftTime = (t) => {
  if (!t) return '—';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

export function ShiftsPage() {
  const { state, saveSettings, updateUser } = useStore();
  const [edit, setEdit] = useState(null);
  const list = state.settings?.shifts || [];
  const usersOf = (s) => state.users.filter((u) => u.shift?.id === s.id);
  const save = (data, old) => {
    if (!old) return saveSettings({ shifts: [...list, { id: `sh${Date.now()}`, ...data }] });
    saveSettings({ shifts: list.map((s) => (s.id === old.id ? { ...s, ...data } : s)) });
    usersOf(old).forEach((u) => updateUser(u.id, { shift: { id: old.id, ...data } })); // users on this shift follow the change
  };
  const remove = (s) => {
    const us = usersOf(s);
    if (us.length) return alert(`Cannot delete ${s.name}: used by ${us.map((u) => u.name).join(', ')}. Move them to another shift first.`);
    if (confirm(`Delete shift ${s.name}?`)) saveSettings({ shifts: list.filter((x) => x.id !== s.id) });
  };
  return (
    <>
      <PageHead
        title="Master · Company Shifts" sub="Working shifts a user is put on (picked in Profile → Create User)."
        right={<button className="btn primary" onClick={() => setEdit('new')}><Ico name="add" />Add Shift</button>}
      />
      <div className="card">
        <DataTable
          rows={list} empty="No shifts yet."
          columns={[
            ['Shift', (s) => <b>{s.name}</b>],
            ['From', (s) => fmtShiftTime(s.from)],
            ['To', (s) => fmtShiftTime(s.to)],
            ['Users', (s) => { const us = usersOf(s); return us.length ? `${us.length} – ${us.slice(0, 3).map((u) => u.name.split(' (')[0]).join(', ')}${us.length > 3 ? '…' : ''}` : <span className="muted">—</span>; }],
            actionsColumn((s) => setEdit(s.id), remove),
          ]}
        />
      </div>
      {edit && <ShiftModal shift={edit === 'new' ? null : list.find((s) => s.id === edit)} list={list} onClose={() => setEdit(null)} onSave={save} />}
    </>
  );
}

export function ShiftModal({ shift, list, onClose, onSave }) {
  const [f, setF] = useState({ name: shift?.name || '', from: shift?.from || '', to: shift?.to || '' });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const dup = list.some((s) => s.id !== shift?.id && lc(s.name) === lc(f.name));
  const { input } = formFields(f, set, { name: dup ? 'Already exists' : '' });
  const save = () => { onSave({ name: f.name.trim(), from: f.from, to: f.to }, shift); onClose(); };
  return (
    <Modal title={shift ? `Edit Shift – ${shift.name}` : 'Add Shift'} onClose={onClose}
      footer={<ModalFooter onClose={onClose} onSave={save} disabled={!f.name.trim() || !f.from || !f.to || dup} />}>
      <div className="form-grid">
        {input('Shift name *', 'name', { autoFocus: true, placeholder: 'Morning / Night / General' }, 2)}
        {input('From *', 'from', { type: 'time' })}
        {input('To *', 'to', { type: 'time' })}
      </div>
    </Modal>
  );
}
