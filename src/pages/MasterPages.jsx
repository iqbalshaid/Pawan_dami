import React, { useEffect, useState } from 'react';
import Ico from '../components/Icon.jsx';
import { useStore } from '../store.jsx';
import { PARTY_LABEL, sizeKeyOf, blankUom, blankVendor, impactOf, vendorErrors } from '../data.js';
import { Field, Modal, PageHead } from '../components/ui.jsx';
import { STATES, DISTRICTS } from '../lib/indiaDistricts.js';
import DataTable, { actionsColumn, SeeMoreCell } from '../components/DataTable.jsx';
import ModalFooter from '../components/ModalFooter.jsx';
import Tabs from '../components/Tabs.jsx';
import ChoiceModal from '../components/ChoiceModal.jsx';
import formFields from '../components/formFields.jsx';
import { lc } from '../components/format.js';
import { downloadCsv, parseCsv, readFileText } from '../components/csv.js';
import { ExportButtons, ImportButtons, ImportMsg } from '../components/DataIO.jsx';
import { importMessage, importRows } from '../components/importRows.js';
import useSafeDelete from '../components/useSafeDelete.js';
import Select from '../components/Select.jsx';
import { DESIGN_DEFAULT, SAMPLE_PO, poHtml, poPdfBlob } from '../lib/poPdf.js';
import { SAMPLE_INVOICE, TALLY_INVOICE_FORMAT_FILE, TALLY_INVOICE_TEMPLATE, invoiceHtml, isTallyInvoiceFormat } from '../lib/invoicePdf.js';
import { aiInvoiceTemplate, aiPoTemplate } from '../lib/aiScan.js';
import { OLD_RATES, OLD_DATES, groupOfSize, inchOf } from '../lib/sizeDiffHistory.js';
import TermsEditor, { cleanTerms } from '../components/TermsEditor.jsx';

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
            ['Name', (v) => <><b>{v.name}</b><div className="muted clip reveal-cell"><SeeMoreCell value={v.address} /></div></>],
            ['Contact', (v) => <>{dash(v.contactName)}{v.contacts?.length > 0 && <div className="muted">+{v.contacts.length} more</div>}</>],
            ['Mobile', (v) => dash(v.mobile)], ['GST', (v) => dash(v.gst)],
            ['Email', (v) => dash(v.email)], ['State', (v) => dash(v.state)], ['District', (v) => dash(v.district)], ['TDS', (v) => v.tds],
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
          <Select value={f.state} onChange={(e) => setF((s) => ({ ...s, state: e.target.value, district: '' }))}>
            <option value="">Select state</option>
            {[...(f.state && !STATES.includes(f.state) ? [f.state] : []), ...STATES].map((x) => <option key={x} value={x}>{x}</option>)}
          </Select>
        </Field>
        <Field label="District">
          <Select value={f.district || ''} disabled={!f.state} onChange={(e) => set('district', e.target.value)}>
            <option value="">{f.state ? 'Select district' : 'Select state first'}</option>
            {[...(f.district && !(DISTRICTS[f.state] || []).includes(f.district) ? [f.district] : []), ...(DISTRICTS[f.state] || [])].map((x) => <option key={x} value={x}>{x}</option>)}
          </Select>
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

/* ═══════════ Size Difference: size → ₹/MT difference, auto-filled on the invoice (kept in the app settings) ═══════════ */
// the date each rate came into force (a row keeps its own once edited)
const OLD_DATE = '2026-04-01';
const NEW_DATE = '2026-12-10';
const dmy = (d) => (d ? d.split('-').reverse().join('-') : '—');

// Purchase gauge-difference sheet supplied on 09-12-2026.  A separate key is
// deliberately used so purchase rates never overwrite the sales rate master.
const PURCHASE_NEW_DATE = '2026-12-09';
const PURCHASE_SIZE_DIFF_SEED = [
  ['32 OD & 25 X 25', '98-100X1.20', 3600, 4100],
  ['32 OD & 25 X 25', '98-100X1.65', 2900, 3400],
  ['32 OD & 25 X 25', '98-100X2.00', 2900, 3400],
  ['32 OD & 25 X 25', '98-100X2.20', 2900, 3400],
  ['32 OD & 25 X 25', '98-100X2.50', 2900, 3400],
  ['32 OD & 25 X 25', '98-100X2.90', 2900, 3400],
  ['41 OD / 41 X 21 / 31 X 31', '128-130X1.20', 3300, 4100],
  ['41 OD / 41 X 21 / 31 X 31', '128-130X1.60', 2600, 3400],
  ['41 OD / 41 X 21 / 31 X 31', '128-130X2.00', 2600, 3400],
  ['41 OD / 41 X 21 / 31 X 31', '128-130X2.20', 2600, 3400],
  ['41 OD / 41 X 21 / 31 X 31', '128-130X2.50', 2600, 3400],
  ['41 OD / 41 X 21 / 31 X 31', '128-130X3.00', 2600, 3400],
  ['48 OD / 50 X 25 / 38 X 38', '148-150X1.20', 3100, 3600],
  ['48 OD / 50 X 25 / 38 X 38', '148-150X1.60', 2400, 2900],
  ['48 OD / 50 X 25 / 38 X 38', '148-150X1.90', 2400, 2900],
  ['48 OD / 50 X 25 / 38 X 38', '148-150X2.00', 2400, 2900],
  ['48 OD / 50 X 25 / 38 X 38', '148-150X2.20', 2400, 2900],
  ['48 OD / 50 X 25 / 38 X 38', '148-150X2.50', 2400, 2900],
  ['48 OD / 50 X 25 / 38 X 38', '148-150X3.00', 2400, 2900],
  ['60 OD / 56 X 37 / 47 X 47 / 68 X 25', '184-186X1.20', 3100, 3600],
  ['60 OD / 56 X 37 / 47 X 47 / 68 X 25', '184-186X1.60', 2400, 2900],
  ['60 OD / 56 X 37 / 47 X 47 / 68 X 25', '184-186X2.00', 2400, 2900],
  ['60 OD / 56 X 37 / 47 X 47 / 68 X 25', '184-186X2.20', 2400, 2900],
  ['60 OD / 56 X 37 / 47 X 47 / 68 X 25', '184-186X2.50', 2400, 2900],
  ['60 OD / 56 X 37 / 47 X 47 / 68 X 25', '184-186X3.00', 2400, 2900],
  ['76 OD / 62 X 62 / 80 X 40', '234-236X1.40', 2700, 4200],
  ['76 OD / 62 X 62 / 80 X 40', '234-236X1.60', 3500, 3400],
  ['76 OD / 62 X 62 / 80 X 40', '234-236X2.00', 2600, 3400],
  ['76 OD / 62 X 62 / 80 X 40', '234-236X2.20', 2600, 3400],
  ['76 OD / 62 X 62 / 80 X 40', '234-236X2.50', 2600, 3400],
  ['76 OD / 62 X 62 / 80 X 40', '234-236X2.80', 2600, 3400],
  ['76 OD / 62 X 62 / 80 X 40', '234-236X3.00', 2600, 3400],
  ['88 OD / 100 X 50 / 72 X 72', '274-276X1.60', 3500, 3400],
  ['88 OD / 100 X 50 / 72 X 72', '274-276X2.00', 2700, 3300],
  ['88 OD / 100 X 50 / 72 X 72', '274-276X2.20', 2700, 3300],
  ['88 OD / 100 X 50 / 72 X 72', '274-276X2.50', 2700, 3300],
  ['88 OD / 100 X 50 / 72 X 72', '274-276X3.00', 2700, 3300],
  ['88 OD / 100 X 50 / 72 X 72', '274-276X3.20', 2700, 3300],
  ['114 OD / 91 X 91 / 122 X 61', '356-358X2.00', 2700, 2700],
  ['114 OD / 91 X 91 / 122 X 61', '356-358X2.50', 2700, 2700],
  ['114 OD / 91 X 91 / 122 X 61', '356-358X3.00', 2700, 2700],
  ['25 OD / 19 X 19', '75-78X1.20', 3900, 4900],
  ['25 OD / 19 X 19', '75-78X1.60', 3200, 4200],
  ['25 OD / 19 X 19', '75-78X2.00', 3200, 4200],
  ['98-100', '198-200X1.20', 3100, 3600],
  ['98-100', '198-200X1.60', 2400, 2900],
  ['98-100', '198-200X2.00', 2400, 2900],
  ['98-100', '198-200X2.20', 2400, 2900],
  ['98-100', '198-200X3.00', 2400, 2900],
  ['98-100', '198-200X2.50', 2400, 2900],
].map(([group, size, old, next], i) => ({
  id: `purchase-size-diff-${i + 1}`, group, size, old, new: next, oldDate: OLD_DATE, newDate: PURCHASE_NEW_DATE,
}));

// Purchase loading is common for all suppliers. Insurance is the only charge
// that varies by supplier, so it is kept as a per-MT party master.
const PURCHASE_CHARGES_SEED = {
  loadingPerMt: 285,
  insuranceByParty: [
    ['CHANDRAHASNI ISPAT (P) LTD.', 15],
    ['M R ENTERPRISES (BHILAI)', 15],
    ['SINGHAL STEEL & POWER PVT LTD', 10],
    ['SATYAM STEEL (STRIPS)', 0],
    ['AGARSEN RE-ROLLERS PVT. LTD.', 10],
    ['B.S. SPONGE PVT.LTD.', 10],
    ['OM SWAROOP ISPAT PVT LTD', 10],
    ['BLACKROCK STEEL AND POWER PVT LTD', 10],
    ['MAHABIR METALLICS', 10],
    ['ANJANI WIRES PRIVATE LIMITED', 0],
    ['VINAY AGRAWAL', 15],
    ['MAA MANGLA ISPAT PVT LTD', 10],
    ['S.S. STEELS & POWER PRIVATE LIMITED', 15],
    ['SHRI LAXMI NARAYAN REAL ISPAT PRIVATE LIMITED', 10],
    ['VISHV GURU ISPAT PRIVATE LIMITED', 15],
    ['MIGHTYSTEELFLOW INDUSTRIES PVT LTD', 10],
    ['DV CONSTRUCTION AND SUPPLIERS', 15],
    ['RUDRANSH CEMENT AND STEEL', 15],
    ['SINGHAL ENTERPRISES PVT LTD', 10],
    ['ISKCON STRIPS PVT LTD', 10],
    ['HINDUSTAN STRUCTURAL PIPES LIMITED', 0],
  ].map(([party, insurancePerMt], i) => ({ id: `purchase-insurance-${i + 1}`, party, insurancePerMt })),
};

const sizeKeyOfRaw = (s) => String(s).toUpperCase().replace(/[×*]/g, 'X').replace(/\s/g, '');

export function SizeDiffPage() {
  const { state, saveSettings } = useStore();
  const [type, setType] = useState('sales');
  const [edit, setEdit] = useState(null);
  const purchase = type === 'purchase';
  const settingKey = purchase ? 'purchaseSizeDiff' : 'sizeDiff';
  // The purchase sheet appears immediately for every company; it becomes part of
  // the company's settings as soon as a row is added, edited or removed.
  const all = state.settings?.[settingKey] ?? (purchase ? PURCHASE_SIZE_DIFF_SEED : []);
  const [q, setQ] = useState('');
  const [grp, setGrp] = useState('');
  const groupOf = (r) => r.group || groupOfSize(r.size);   // 48ODX1.40 → 48OD, 60X40X2.80 → 60X40
  const groups = [...new Set(all.map(groupOf))];
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const inRange = (d) => (!from || d >= from) && (!to || d <= to);
  const oldOn = (r) => r.oldDate || OLD_DATE;
  const newOn = (r) => r.newDate || NEW_DATE;
  // every rate of a size by date: the 2023 sheet rates, the saved history, then Old and New
  const timeline = (r) => {
    const m = {};
    const legacy = OLD_RATES[sizeKeyOfRaw(r.size)];
    if (legacy) OLD_DATES.forEach((d, i) => { if (legacy[i] != null) m[d] = legacy[i]; });
    (r.hist || []).forEach((x) => { m[x.date] = x.rate; });
    if (r.old != null) m[oldOn(r)] = Number(r.old) || 0;
    if (r.new != null) m[newOn(r)] = Number(r.new) || 0;
    return m;
  };
  const dates = [...new Set(all.flatMap((r) => Object.keys(timeline(r))))].sort().reverse().filter(inRange);
  const slash = (d) => d.split('-').reverse().join('/');
  // with a date filter only the rates that came into force inside that period are listed
  const list = all.filter((r) => (!grp || groupOf(r) === grp) && sizeKeyOf(`${r.group || ''} ${r.size}`).includes(sizeKeyOf(q)) && ((!from && !to) || Object.keys(timeline(r)).some(inRange)));
  const [showHist, setShowHist] = useState(null);
  const [sheet, setSheet] = useState(false);
  // Changing the New rate moves the current New rate to Old (with its date) and the rate before that into the history;
  // the new rate starts today.
  const save = (data, old) => {
    let next = data;
    if (old && Number(data.new) !== Number(old.new || 0) && Number(data.old) === Number(old.old || 0)) {
      const t = new Date(); const today = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
      next = { ...data, old: Number(old.new) || 0, oldDate: newOn(old), newDate: today, hist: [...(old.hist || []), { date: oldOn(old), rate: Number(old.old) || 0 }] };
    }
    saveSettings({ [settingKey]: old ? all.map((r) => (r.id === old.id ? { ...r, ...next } : r)) : [...all, { id: `${purchase ? 'psd' : 'sd'}${Date.now()}`, ...next }] });
  };
  const remove = (r) => { if (confirm(`Delete the difference of ${r.size}?`)) saveSettings({ [settingKey]: all.filter((x) => x.id !== r.id) }); };
  const switchType = (next) => { setType(next); setEdit(null); setShowHist(null); setGrp(''); setQ(''); setFrom(''); setTo(''); setSheet(false); };
  return (
    <>
      <PageHead
        title={`Master · ${purchase ? 'Purchase Gauge Difference' : 'Sales Size Difference'}`} sub={purchase ? 'Purchase gauge difference (₹/MT) by material size group and thickness. Old and New rates are kept separately from Sales.' : 'Difference (₹/MT) of each size – Old and New rate sheet. Invoice & Document Verification fills it from the item size and the chosen Diff. Type; the user can still change it there.'}
        right={<>{!purchase && <button className={`btn${sheet ? ' primary' : ''}`} onClick={() => setSheet((v) => !v)}>{sheet ? 'Back to list' : 'Rate Sheet'}</button>}<button className="btn primary" onClick={() => setEdit('new')}><Ico name="add" />Add Size</button></>}
      />
      <div className="card">
        <Tabs value={type} onChange={switchType} tabs={[{ key: 'sales', label: 'Sales', count: state.settings?.sizeDiff?.length || 0 }, { key: 'purchase', label: 'Purchase', count: state.settings?.purchaseSizeDiff?.length ?? PURCHASE_SIZE_DIFF_SEED.length }]} />
        <div className="toolbar" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
          <input style={{ maxWidth: 260 }} placeholder={purchase ? 'Search size…' : 'Search size…'} value={q} onChange={(e) => setQ(e.target.value)} />
          {!purchase && <><Select style={{ maxWidth: 200 }} value={grp} onChange={(e) => setGrp(e.target.value)}>
            <option value="">All sizes</option>
            {groups.map((g) => <option key={g} value={g}>{g}</option>)}
          </Select>
          <label className="muted" style={{ alignSelf: 'center' }}>From</label>
          <input type="date" style={{ maxWidth: 160 }} value={from} onChange={(e) => setFrom(e.target.value)} />
          <label className="muted" style={{ alignSelf: 'center' }}>To</label>
          <input type="date" style={{ maxWidth: 160 }} value={to} onChange={(e) => setTo(e.target.value)} />
          {(from || to) && <button className="btn" onClick={() => { setFrom(''); setTo(''); }}>Clear dates</button>}</>}
          <span className="muted" style={{ alignSelf: 'center' }}>{list.length} of {all.length}</span>
        </div>
        <DataTable
          rows={list} empty="No sizes found."
          columns={purchase ? [
            ['Sizes & Thickness', (r) => <button type="button" title="Edit difference" onClick={() => setEdit(r.id)} style={{ background: 'none', border: 0, padding: 0, font: 'inherit', fontWeight: 700, cursor: 'pointer', color: 'inherit', textDecoration: 'underline dotted' }}>{r.size}</button>],
            ['Old (₹/MT)', (r) => <b>{Number(r.old || 0).toLocaleString('en-IN')}</b>],
            ['New (₹/MT)', (r) => <b>{Number(r.new || 0).toLocaleString('en-IN')}</b>],
            actionsColumn((r) => setEdit(r.id), remove),
          ] : sheet ? [
            ['S.No.', (r) => all.indexOf(r) + 1],
            ['Inch', (r) => <b>{inchOf(r.size)}</b>], ['Size', (r) => <b>{r.size}</b>],
            ...dates.map((d) => [<span key={d}>{slash(d)}<div className="muted">Rate Diff.</div></span>, (r) => { const v = timeline(r)[d]; return v == null ? <span className="muted">—</span> : Number(v).toLocaleString('en-IN'); }]),
            actionsColumn((r) => setEdit(r.id), remove),
          ] : [
            ['Size', (r) => <button type="button" title="Rate history" onClick={() => setShowHist(r.id)} style={{ background: 'none', border: 0, padding: 0, font: 'inherit', fontWeight: 700, cursor: 'pointer', color: 'inherit', textDecoration: 'underline dotted' }}>{r.size}</button>],
            ['Old (₹/MT)', (r) => ((from || to) && !inRange(oldOn(r)) ? <span className="muted">—</span> : <>{Number(r.old || 0).toLocaleString('en-IN')}<div className="muted">from {dmy(oldOn(r))}</div></>)],
            ['New (₹/MT)', (r) => ((from || to) && !inRange(newOn(r)) ? <span className="muted">—</span> : <>{Number(r.new || 0).toLocaleString('en-IN')}<div className="muted">from {dmy(newOn(r))}</div></>)],
            actionsColumn((r) => setEdit(r.id), remove),
          ]}
        />
      </div>
      {purchase && <PurchaseChargesMaster />}
      {showHist && (() => {
        const r = all.find((x) => x.id === showHist);
        if (!r) return null;
        const tl = timeline(r);
        const rows = Object.keys(tl).sort().reverse().map((date) => ({ date, rate: tl[date] }));
        return (
          <Modal title={`Rate history – ${purchase ? `${groupOf(r)} / ` : ''}${r.size}`} onClose={() => setShowHist(null)}>
            <table className="tbl mini">
              <thead><tr><th>From date</th><th>To</th><th>Difference (₹/MT)</th></tr></thead>
              <tbody>{rows.map((x, i) => <tr key={i}><td><b>{dmy(x.date)}</b></td><td>{i === 0 ? <span className="muted">now</span> : dmy(rows[i - 1].date)}</td><td>{Number(x.rate || 0).toLocaleString('en-IN')}{i === 0 && <span className="badge green" style={{ marginLeft: 8 }}>Current</span>}</td></tr>)}</tbody>
            </table>
          </Modal>
        );
      })()}
      {edit && <SizeDiffModal purchase={purchase} row={edit === 'new' ? null : all.find((r) => r.id === edit)} list={all} onClose={() => setEdit(null)} onSave={save} />}
    </>
  );
}

function PurchaseChargesMaster() {
  const { state, saveSettings } = useStore();
  const charges = state.settings?.purchaseCharges ?? PURCHASE_CHARGES_SEED;
  const rows = charges.insuranceByParty || [];
  const [loading, setLoading] = useState(String(charges.loadingPerMt ?? PURCHASE_CHARGES_SEED.loadingPerMt));
  const [edit, setEdit] = useState(null);
  useEffect(() => setLoading(String(charges.loadingPerMt ?? PURCHASE_CHARGES_SEED.loadingPerMt)), [charges.loadingPerMt]);
  const saveCharges = (next) => saveSettings({ purchaseCharges: next });
  const saveLoading = () => {
    const value = Number(loading);
    if (value < 0 || !Number.isFinite(value)) return;
    saveCharges({ ...charges, loadingPerMt: value, insuranceByParty: rows });
  };
  const saveParty = (data, old) => {
    const insuranceByParty = old
      ? rows.map((r) => (r.id === old.id ? { ...r, ...data } : r))
      : [...rows, { id: `purchase-insurance-${Date.now()}`, ...data }];
    saveCharges({ ...charges, loadingPerMt: Number(charges.loadingPerMt ?? PURCHASE_CHARGES_SEED.loadingPerMt), insuranceByParty });
  };
  const removeParty = (row) => {
    if (confirm(`Remove insurance rate for ${row.party}?`)) {
      saveCharges({ ...charges, loadingPerMt: Number(charges.loadingPerMt ?? PURCHASE_CHARGES_SEED.loadingPerMt), insuranceByParty: rows.filter((r) => r.id !== row.id) });
    }
  };
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <PageHead
        title="Purchase Charges" sub="Loading is the common purchase charge. Insurance is separately maintained for each supplier per MT."
        right={<button className="btn primary" onClick={() => setEdit('new')}><Ico name="add" />Add Supplier</button>}
      />
      <div className="toolbar" style={{ display: 'flex', alignItems: 'end', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
        <Field label="Default loading (₹/MT)">
          <input type="number" min="0" step="0.01" value={loading} onChange={(e) => setLoading(e.target.value)} />
        </Field>
        <button className="btn" onClick={saveLoading} disabled={!loading.trim()}>Save loading</button>
        <span className="muted" style={{ paddingBottom: 9 }}>Current purchase-master default: ₹{Number(charges.loadingPerMt ?? PURCHASE_CHARGES_SEED.loadingPerMt).toLocaleString('en-IN')} per MT.</span>
      </div>
      <DataTable
        rows={rows} empty="No supplier insurance rates."
        columns={[
          ['Supplier', (r) => <b>{r.party}</b>],
          ['Loading (₹/MT)', () => Number(charges.loadingPerMt ?? PURCHASE_CHARGES_SEED.loadingPerMt).toLocaleString('en-IN')],
          ['Insurance difference (₹/MT)', (r) => Number(r.insurancePerMt) > 0 ? Number(r.insurancePerMt).toLocaleString('en-IN') : <span className="muted">No charge</span>],
          actionsColumn((r) => setEdit(r.id), removeParty),
        ]}
      />
      {edit && <PurchaseInsuranceModal row={edit === 'new' ? null : rows.find((r) => r.id === edit)} list={rows} onClose={() => setEdit(null)} onSave={saveParty} />}
    </div>
  );
}

function PurchaseInsuranceModal({ row, list, onClose, onSave }) {
  const [f, setF] = useState({ party: row?.party || '', insurancePerMt: row?.insurancePerMt != null ? String(row.insurancePerMt) : '' });
  const dup = list.some((r) => r.id !== row?.id && lc(r.party) === lc(f.party));
  const save = () => { onSave({ party: f.party.trim(), insurancePerMt: Number(f.insurancePerMt) || 0 }, row); onClose(); };
  return (
    <Modal title={row ? `Edit insurance – ${row.party}` : 'Add supplier insurance'} onClose={onClose}
      footer={<ModalFooter onClose={onClose} onSave={save} disabled={!f.party.trim() || f.insurancePerMt === '' || dup} />}>
      <div className="form-grid">
        <Field label="Supplier *" hint={dup ? 'This supplier is already added' : ''} span={2}>
          <input autoFocus value={f.party} onChange={(e) => setF((s) => ({ ...s, party: e.target.value }))} placeholder="Supplier name" />
        </Field>
        <Field label="Insurance difference (₹/MT) *" span={2}>
          <input type="number" min="0" step="0.01" value={f.insurancePerMt} onChange={(e) => setF((s) => ({ ...s, insurancePerMt: e.target.value }))} placeholder="0 for no charge" />
        </Field>
      </div>
    </Modal>
  );
}

export function SizeDiffModal({ purchase = false, row, list, onClose, onSave }) {
  const [f, setF] = useState({ group: row?.group || '', size: row?.size || '', old: row?.old != null ? String(row.old) : '', new: row?.new != null ? String(row.new) : '', oldDate: row?.oldDate || OLD_DATE, newDate: row?.newDate || (purchase ? PURCHASE_NEW_DATE : NEW_DATE) });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const dup = list.some((r) => r.id !== row?.id && sizeKeyOf(r.size) === sizeKeyOf(f.size));
  const { input } = formFields(f, set, { size: dup ? 'Already exists' : '' });
  const save = () => { onSave({ size: f.size.trim(), old: Number(f.old) || 0, new: Number(f.new) || 0, oldDate: f.oldDate, newDate: f.newDate }, row); onClose(); };
  return (
    <Modal title={row ? `Edit ${purchase ? 'Thickness' : 'Size'} – ${row.size}` : `Add ${purchase ? 'Thickness' : 'Size'}`} onClose={onClose}
      footer={<ModalFooter onClose={onClose} onSave={save} disabled={(!f.size.trim() || (f.old === '' && f.new === '') || dup)} />}>
      <div className="form-grid">
        {input(purchase ? 'Sizes & Thickness *' : 'Size *', 'size', { autoFocus: true, placeholder: purchase ? '98-100X1.20' : '60X40X2.80' }, 2)}
        {purchase ? <>{input('Old Difference (₹/MT)', 'old', { type: 'number', step: '0.01' })}{input('New Difference (₹/MT)', 'new', { type: 'number', step: '0.01' })}</> : <>{input('Old Difference (₹/MT)', 'old', { type: 'number', step: '0.01' })}{input('Old applies from', 'oldDate', { type: 'date' })}{input('New Difference (₹/MT)', 'new', { type: 'number', step: '0.01' })}{input('New applies from', 'newDate', { type: 'date' })}</>}
      </div>
    </Modal>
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

/** Add one extra term on a PO ("Add Term", for that PO only). */
export function TermModal({ term, label, onClose, onSave, title }) {
  const [text, setText] = useState(term?.text || '');
  const save = () => { onSave(text.trim().replace(/\s+/g, ' '), term); onClose(); };
  return (
    <Modal title={title || (term ? `Edit Term – ${label}` : `Add Term – ${label}`)} onClose={onClose}
      footer={<ModalFooter onClose={onClose} onSave={save} disabled={!text.trim()} />}>
      <div className="form-grid">
        <Field label="Term / Condition *" span={2}>
          <textarea rows={3} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Goods once sold cannot be returned" />
        </Field>
      </div>
    </Modal>
  );
}

const readDataUrl = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read the file')); r.readAsDataURL(file); });

/* ═══════════ Bill Format: an uploaded sales tax invoice becomes the format used by Print Invoice. ═══════════ */
export function BillFormatPage() {
  const { state, saveSettings, user } = useStore();
  const cur = state.settings?.invoiceFormat?.html ? state.settings.invoiceFormat : null;
  const company = state.settings?.company || {};
  const [draft, setDraft] = useState(null); // { html, file, src } – made by AI, not saved yet
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [preview, setPreview] = useState('');
  const [bank, setBank] = useState(() => ({
    holder: company.bankHolder || '', name: company.bankName || '', account: company.bankAccount || '', branch: company.bankBranch || '', ifsc: company.bankIfsc || '',
  }));
  const html = draft?.html || (isTallyInvoiceFormat(cur) ? TALLY_INVOICE_TEMPLATE : cur?.html) || '';

  // Settings arrive after the page first mounts, so also copy saved company
  // details into these fields when the settings refresh.
  useEffect(() => {
    setBank({ holder: company.bankHolder || '', name: company.bankName || '', account: company.bankAccount || '', branch: company.bankBranch || '', ifsc: company.bankIfsc || '' });
  }, [company.bankHolder, company.bankName, company.bankAccount, company.bankBranch, company.bankIfsc]);

  useEffect(() => {
    if (!html) { setPreview(''); return undefined; }
    let live = true;
    const timer = setTimeout(() => {
      invoiceHtml(SAMPLE_INVOICE, state, html).then((doc) => { if (live) setPreview(doc); }).catch((e) => { if (live) setErr(e.message); });
    }, 200);
    return () => { live = false; clearTimeout(timer); };
  }, [html, state]);

  const upload = async (file) => {
    if (!file) return;
    setErr('');
    if (file.size > 5 * 1024 * 1024) return setErr('File is too big – keep it under 5 MB.');
    if (!/^(application\/pdf|image\/(jpeg|png|webp))$/.test(file.type)) return setErr('Upload a PDF, JPG, PNG or WEBP of your tax invoice.');
    setBusy(true);
    try {
      const src = await readDataUrl(file);
      const made = await aiInvoiceTemplate(src);
      setDraft({ ...made, file: file.name, src });
    } catch (e) {
      setErr(e.noKey ? 'No API key saved. Add the AI API key in Master → AI Photo Scan first.' : e.message);
    } finally { setBusy(false); }
  };
  const save = () => {
    if (!draft) return;
    // Settings are loaded on every page, so retain the original only when it is small enough.
    const source = draft.src && draft.src.length <= 1_000_000 ? draft.src : '';
    saveSettings({ invoiceFormat: { html: draft.html, file: draft.file, ...(draft.kind ? { kind: draft.kind } : {}), source, time: new Date().toISOString(), by: user.name } });
    setDraft(null);
  };
  const remove = () => confirm('Remove your bill format? New invoices will use the built-in tax invoice format again.') && saveSettings({ invoiceFormat: null });
  // A measured template is more reliable than asking vision AI to infer the many
  // tiny cells of a traditional Tally invoice from a photographed page.
  const useTallyStyle = () => {
    setErr('');
    setDraft({ html: TALLY_INVOICE_TEMPLATE, file: TALLY_INVOICE_FORMAT_FILE, kind: 'tally' });
  };
  const setBankField = (key) => (e) => setBank((s) => ({ ...s, [key]: e.target.value }));
  const bankChanged = bank.holder !== (company.bankHolder || '') || bank.name !== (company.bankName || '') || bank.account !== (company.bankAccount || '')
    || bank.branch !== (company.bankBranch || '') || bank.ifsc !== (company.bankIfsc || '');
  const saveBank = () => saveSettings({
    company: {
      ...company,
      bankHolder: bank.holder.trim(), bankName: bank.name.trim(), bankAccount: bank.account.trim(), bankBranch: bank.branch.trim(), bankIfsc: bank.ifsc.trim().toUpperCase(),
    },
  });

  return (
    <>
      <PageHead title="Master · Bill Format" sub="Upload a sample sales tax invoice (PDF or photo). AI copies its layout once; every new printed invoice then uses this format. Without an upload, the built-in tax invoice is used." />
      <div className="card">
        <div className="toolbar" style={{ alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            {draft ? <><b>New bill format from “{draft.file}”</b> – check the sample preview, then save.</>
              : cur ? <><b>Your bill format is in use</b>{cur.file ? ` (from “${cur.file}”)` : ''}<div className="muted">Saved by {cur.by || '—'} · {cur.time ? new Date(cur.time).toLocaleString('en-IN') : ''}</div></>
              : <><b>Built-in tax invoice format</b> is in use.</>}
          </div>
          {draft ? (
            <>
              <button className="btn" onClick={() => setDraft(null)}>Discard</button>
              <label className={`btn${busy ? ' disabled' : ''}`}><Ico name="sync" />Try another file<input type="file" hidden accept=".pdf,image/*" disabled={busy} onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} /></label>
              <button className="btn primary" onClick={save}><Ico name="approve" />Save this format</button>
            </>
          ) : (
            <>
              {cur && <button className="btn" onClick={remove}><Ico name="delete" />Use built-in format</button>}
              <button className="btn" disabled={busy} onClick={useTallyStyle}>Use Tally-style format</button>
              <label className={`btn primary${busy ? ' disabled' : ''}`}><Ico name="upload" />{busy ? 'AI is reading your bill…' : 'Upload bill format'}
                <input type="file" hidden accept=".pdf,image/*" disabled={busy} onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} />
              </label>
            </>
          )}
        </div>
        {busy && <div className="alert info">Reading the bill and making the template – this can take up to a minute.</div>}
        {err && <div className="alert danger">{err}</div>}
        <div className="card" style={{ marginTop: 16, marginBottom: 16 }}>
          <div className="card-title"><h3>Company bank details</h3><span className="muted">Saved once for your company and printed on every sales tax invoice.</span></div>
          <div className="form-grid">
            <Field label="Account holder / beneficiary name"><input value={bank.holder} onChange={setBankField('holder')} placeholder="e.g. Pawan Putra Tubes" /></Field>
            <Field label="Bank name"><input value={bank.name} onChange={setBankField('name')} placeholder="e.g. HDFC Bank" /></Field>
            <Field label="Account number"><input value={bank.account} onChange={setBankField('account')} inputMode="numeric" placeholder="Enter company account number" /></Field>
            <Field label="IFSC code"><input value={bank.ifsc} onChange={setBankField('ifsc')} maxLength={11} placeholder="e.g. HDFC0000769" /></Field>
            <Field label="Branch"><input value={bank.branch} onChange={setBankField('branch')} placeholder="e.g. GE Road, Raipur" /></Field>
          </div>
          <button className="btn primary" style={{ marginTop: 12 }} disabled={!bankChanged} onClick={saveBank}>Save company bank details</button>
        </div>
        <div className="alert info" style={{ marginTop: 12 }}><b>Item description:</b> while making each sales invoice, the billing user chooses either <b>Full item with size</b> (e.g. <b>MS Pipe 20 × 20 × 2.00</b>) or <b>Product name only</b> (e.g. <b>MS Pipe</b>).</div>
        {html && (
          <div style={{ marginTop: 16 }}>
            <div className="card-title"><h3>Sample invoice preview</h3><span className="muted">Your saved bill data will replace these sample values when printing.</span></div>
            {preview ? <iframe className="po-frame" sandbox="" srcDoc={preview} title="Bill format preview" /> : <div className="page-loading"><span /></div>}
          </div>
        )}
      </div>
    </>
  );
}

/* ═══════════ PO Format: upload your own Purchase PO (PDF or photo). The AI turns it once into a template
   (settings.poFormat = { purchase: { html, file, time, by } }); every PO is then filled into it.
   Our GSTIN / PAN and every other PO detail are filled in the Generate PO form. ═══════════ */
export function PoFormatPage() {
  const { state, saveSettings, user } = useStore();
  const sub = 'purchase';
  const all = state.settings?.poFormat || {};
  const cur = all[sub]?.html ? all[sub] : null;
  const [draft, setDraft] = useState(null); // { html, terms, file } – made by AI, not saved yet
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [view, setView] = useState({ html: '', pdf: '' }); // preview: filled template, or the built-in PDF
  const html = draft?.html || cur?.html || '';
  // the format's standard Terms & Conditions, edited here (saved with the format)
  const savedTerms = Array.isArray(cur?.terms) ? cur.terms : [];
  const [terms, setTerms] = useState(savedTerms);
  useEffect(() => { if (!draft) setTerms(savedTerms); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [cur?.time, draft]);
  const termsChanged = JSON.stringify(cleanTerms(terms)) !== JSON.stringify(cleanTerms(savedTerms));
  // an older format has its terms written into the template – it cannot show edited terms
  const termsInTemplate = html.includes('{{#term_groups}}');
  // "Change text on the format": [{ from, to }], saved with the format
  const savedFixes = Array.isArray(cur?.fixes) ? cur.fixes : [];
  const [fixes, setFixes] = useState(savedFixes);
  useEffect(() => { if (!draft) setFixes(savedFixes); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [cur?.time, draft]);
  const cleanFixes = (l) => l.map((x) => ({ from: x.from.trim(), to: x.to.trim() })).filter((x) => x.from);
  const fixesChanged = JSON.stringify(cleanFixes(fixes)) !== JSON.stringify(cleanFixes(savedFixes));
  const setFix = (i, k, v) => setFixes((l) => l.map((x, n) => (n === i ? { ...x, [k]: v } : x)));
  // "Logo and header" panel (settings.poDesign) – changes show in the preview at once, kept with "Save"
  const savedDesign = { ...DESIGN_DEFAULT, ...(state.settings?.poDesign || {}) };
  const [design, setDesign] = useState(savedDesign);
  const setD = (k, v) => setDesign((d) => ({ ...d, [k]: v }));
  const designChanged = JSON.stringify(design) !== JSON.stringify(savedDesign);
  const [tab, setTab] = useState('ours'); // preview tab: 'ours' (sample data) | 'theirs' (the uploaded file)
  const source = draft?.src || cur?.source || ''; // the uploaded PO file as a data URL
  const [sourceUrl, setSourceUrl] = useState('');
  useEffect(() => {
    if (!source.startsWith('data:application/pdf')) { setSourceUrl(source); return undefined; }
    // a PDF data URL does not open inside a frame in every browser – show it from a blob URL
    let url = '';
    fetch(source).then((r) => r.blob()).then((b) => { url = URL.createObjectURL(b); setSourceUrl(url); }).catch(() => setSourceUrl(''));
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [source]);

  useEffect(() => {
    let live = true, url;
    const t = setTimeout(() => (async () => {
      const sample = SAMPLE_PO(sub, state.settings);
      if (html) {
        const st = { ...state, settings: { ...state.settings, poDesign: design, poFormat: { ...all, [sub]: { ...(cur || {}), html, terms: cleanTerms(terms), fixes: cleanFixes(fixes) } } } };
        const h = await poHtml(sample, st, html);
        if (live) setView({ html: h, pdf: '' });
        return;
      }
      // no own format → show the built-in one
      const { blob } = await poPdfBlob(sample, { ...state, settings: { ...state.settings, poDesign: design, poFormat: {} } });
      url = URL.createObjectURL(blob);
      if (live) setView({ html: '', pdf: url });
    })().catch((e) => live && setErr(e.message)), 300);
    return () => { live = false; clearTimeout(t); if (url) URL.revokeObjectURL(url); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html, sub, state.settings, terms, design, fixes]);

  const uploadLogo = async (file) => {
    if (!file) return;
    setErr('');
    if (!/^image\/(jpeg|png)$/.test(file.type)) return setErr('Upload the logo as a JPG or PNG.');
    if (file.size > 300 * 1024) return setErr('Logo is too big – keep it under 300 KB.');
    setD('logo', await readDataUrl(file));
  };
  const saveDesign = () => saveSettings({ poDesign: design });

  const upload = async (file) => {
    if (!file) return;
    setErr('');
    if (file.size > 5 * 1024 * 1024) return setErr('File is too big – keep it under 5 MB.');
    if (!/^(application\/pdf|image\/(jpeg|png|webp))$/.test(file.type)) return setErr('Upload a PDF, JPG or PNG of your PO.');
    setBusy(true);
    try {
      const src = await readDataUrl(file);
      const r = await aiPoTemplate(src, sub);
      setDraft({ ...r, file: file.name, src });
      setTerms(r.terms);
      setTab('ours');
    } catch (e) {
      setErr(e.noKey ? 'No API key saved. Add the AI API key in Master → AI Photo Scan first.' : e.message);
    } finally { setBusy(false); }
  };
  // the uploaded file is kept for "Your uploaded PO" only when small (settings are loaded on every page)
  const save = () => {
    const keep = draft.src && draft.src.length <= 1_000_000 ? draft.src : '';
    saveSettings({ poFormat: { ...all, [sub]: { html: draft.html, terms: cleanTerms(terms), fixes: cleanFixes(fixes), file: draft.file, source: keep, time: new Date().toISOString(), by: user.name } } });
    setDraft(null);
  };
  const saveFixes = () => saveSettings({ poFormat: { ...all, [sub]: { ...cur, fixes: cleanFixes(fixes), time: new Date().toISOString(), by: user.name } } });
  const saveTerms = () => saveSettings({ poFormat: { ...all, [sub]: { ...cur, terms: cleanTerms(terms), time: new Date().toISOString(), by: user.name } } });
  const remove = () => confirm(`Remove your ${sub} PO format? POs will use the built-in format again.`) && saveSettings({ poFormat: { ...all, [sub]: null } });
  const label = 'Purchase';
  return (
    <>
      <PageHead
        title="Master · PO Format"
        sub="Upload your own Purchase PO (PDF or photo). AI copies its layout once; every PO is then made in that format with the order's data. Without an upload the built-in format is used."
      />
      <div className="card">
        <div className="toolbar" style={{ alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            {draft ? <><b>New format from “{draft.file}”</b> – check the preview below, then save.</>
              : cur ? <><b>Your {label} format</b> is in use{cur.file ? ` (from “${cur.file}”)` : ''}<div className="muted">Saved by {cur.by || '—'} · {cur.time ? new Date(cur.time).toLocaleString('en-IN') : ''}</div></>
              : <><b>Built-in format</b> in use for {label} POs.</>}
          </div>
          {draft ? (
            <>
              <button className="btn" onClick={() => setDraft(null)}>Discard</button>
              <label className={`btn${busy ? ' disabled' : ''}`}><Ico name="sync" />Try another file<input type="file" hidden accept=".pdf,image/*" disabled={busy} onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} /></label>
              <button className="btn primary" onClick={save}><Ico name="approve" />Save this format</button>
            </>
          ) : (
            <>
              {cur && <button className="btn" onClick={remove}><Ico name="delete" />Use built-in format</button>}
              <label className={`btn primary${busy ? ' disabled' : ''}`}><Ico name="upload" />{busy ? 'AI is reading your PO…' : `Upload ${label} PO format`}
                <input type="file" hidden accept=".pdf,image/*" disabled={busy} onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} />
              </label>
            </>
          )}
        </div>
        {busy && <div className="alert info">Reading your PO and making the template – this can take up to a minute.</div>}
        {err && <div className="alert danger">{err}</div>}
        {html && (
          <div className="po-sec" style={{ margin: '12px 0' }}>
            <div className="toolbar" style={{ alignItems: 'center', gap: 10 }}>
              <div style={{ flex: 1 }}>
                <b>Terms &amp; Conditions</b>
                <div className="muted">Printed on every PO. Change, add or remove terms here; on each PO they can also be changed for that PO only.</div>
              </div>
              {!draft && termsInTemplate && (
                <>
                  {termsChanged && <button className="btn" onClick={() => setTerms(savedTerms)}>Undo changes</button>}
                  <button className="btn primary" disabled={!termsChanged} onClick={saveTerms}><Ico name="approve" />Save Terms</button>
                </>
              )}
            </div>
            {termsInTemplate
              ? <TermsEditor value={terms} onChange={setTerms} />
              : <div className="alert warn">This format was made by an older version and has its terms written into it, so they cannot be edited. Upload the PO file again (“{draft ? 'Try another file' : `Upload ${label} PO format`}”) to get editable terms.</div>}
          </div>
        )}
        {html && (
          <div className="po-sec" style={{ margin: '12px 0' }}>
            <div className="toolbar" style={{ alignItems: 'center', gap: 10 }}>
              <div style={{ flex: 1 }}>
                <b>Change text on the format</b>
                <div className="muted">Wrong words on the PO? Type the text exactly as the preview shows it and what it should be, e.g. “Stores.Pawan Putra Tubes and Power” → “Purchase – Pawan Putra Tubes”.</div>
              </div>
              {!draft && (
                <>
                  {fixesChanged && <button className="btn" onClick={() => setFixes(savedFixes)}>Undo changes</button>}
                  <button className="btn primary" disabled={!fixesChanged} onClick={saveFixes}><Ico name="approve" />Save Changes</button>
                </>
              )}
            </div>
            {fixes.map((x, i) => (
              <div className="po-term" key={i}>
                <input value={x.from} autoFocus={!x.from} onChange={(e) => setFix(i, 'from', e.target.value)} placeholder="Text on the PO now" />
                <span style={{ width: 'auto' }}>→</span>
                <input value={x.to} onChange={(e) => setFix(i, 'to', e.target.value)} placeholder="Change to (blank = remove)" />
                <button className="icon-btn" title="Remove" onClick={() => setFixes((l) => l.filter((_, n) => n !== i))}>✕</button>
              </div>
            ))}
            <button className="btn sm" onClick={() => setFixes((l) => [...l, { from: '', to: '' }])}><Ico name="add" />Add Change</button>
          </div>
        )}
        <div className="po-fmt-grid">
          <div>
            <div className="po-fmt-tabs">
              <button className={tab === 'ours' ? 'on' : ''} onClick={() => setTab('ours')}>Our format (sample data)</button>
              {source && <button className={tab === 'theirs' ? 'on' : ''} onClick={() => setTab('theirs')}>Your uploaded PO</button>}
            </div>
            {tab === 'theirs' && source
              ? (source.startsWith('data:image/')
                ? <div className="po-frame po-source"><img src={source} alt="Your uploaded PO" /></div>
                : sourceUrl ? <iframe className="po-frame" src={sourceUrl} title="Your uploaded PO" /> : <div className="page-loading"><span /></div>)
              : view.html
                ? <iframe className="po-frame" sandbox="" srcDoc={view.html} title="PO format preview" />
                : view.pdf ? <iframe className="po-frame" src={view.pdf} title="Built-in PO format" /> : <div className="page-loading"><span /></div>}
          </div>
          <div className="po-design">
            <div className="po-terms-head">
              <b>Logo and header</b>
              <button className="btn primary sm" disabled={!designChanged} onClick={saveDesign}><Ico name="approve" />Save</button>
            </div>
            <p className="muted">Your logo is printed at the top of every PO. Size, position and the move sliders change where it sits on your uploaded format.</p>
            <div className="po-logo-row">
              <img src={design.logo || '/logo.jpg'} alt="Logo" />
              <div>
                <label className="btn sm"><Ico name="upload" />{design.logo ? 'Change logo' : 'Upload logo'}
                  <input type="file" hidden accept="image/png,image/jpeg" onChange={(e) => { uploadLogo(e.target.files[0]); e.target.value = ''; }} />
                </label>
                {design.logo && <button className="btn sm" onClick={() => setD('logo', '')}>Use default</button>}
              </div>
            </div>
            <div className="po-slider">
              <div><span>Size (height)</span><span className="muted">{design.logoH ? `${design.logoH} px` : 'As designed'}</span></div>
              <input type="range" min="0" max="160" step="2" value={design.logoH} disabled={!html} onChange={(e) => setD('logoH', Number(e.target.value))} />
            </div>
            <div className="po-slider"><span>Logo position</span></div>
            <div className="po-pos">
              {[['', 'As designed'], ['left', 'Left'], ['center', 'Center'], ['right', 'Right']].map(([v, l]) => (
                <button key={l} className={`btn sm${design.logoPos === v ? ' primary' : ''}`} disabled={!html} onClick={() => setD('logoPos', v)}>{l}</button>
              ))}
            </div>
            <div className="po-slider">
              <div><span>Move left / right</span><span className="muted">{design.dx} mm</span></div>
              <input type="range" min="-60" max="60" value={design.dx} disabled={!html} onChange={(e) => setD('dx', Number(e.target.value))} />
            </div>
            <div className="po-slider">
              <div><span>Move up / down</span><span className="muted">{design.dy} mm</span></div>
              <input type="range" min="-30" max="30" value={design.dy} disabled={!html} onChange={(e) => setD('dy', Number(e.target.value))} />
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {designChanged && <button className="btn sm" onClick={() => setDesign(savedDesign)}>Undo changes</button>}
              <button className="btn sm" onClick={() => setDesign({ ...DESIGN_DEFAULT, logo: design.logo })}>Reset position</button>
            </div>
            {!html && <small className="muted">Size, position and move work on an uploaded format; the built-in format only uses the logo.</small>}
          </div>
        </div>
      </div>
    </>
  );
}
