import React, { useState } from 'react';
import Ico from '../components/Icon.jsx';
import { useStore } from '../store.jsx';
import { ITEM_CATEGORIES, blankItem, impactOf, itemErrors, nextSku } from '../data.js';
import { Field, Modal, PageHead, baseName } from '../components/ui.jsx';
import { UomModal } from './MasterPages.jsx';
import ChoiceModal from '../components/ChoiceModal.jsx';
import DataTable, { actionsColumn } from '../components/DataTable.jsx';
import ModalFooter from '../components/ModalFooter.jsx';
import Tabs from '../components/Tabs.jsx';
import formFields from '../components/formFields.jsx';
import { lc } from '../components/format.js';
import { ExportButtons, ImportButtons, ImportMsg } from '../components/DataIO.jsx';
import { importMessage, importRows } from '../components/importRows.js';
import { downloadCsv, parseCsv, readFileText } from '../components/csv.js';
import useSafeDelete from '../components/useSafeDelete.js';
import Select from '../components/Select.jsx';

// CSV columns for Products import / template (header → field).
const CSV_COLS = [
  ['Name', 'name'], ['SKU', 'code'], ['Unit', 'uom'], ['Price', 'rate'], ['Item/Service', 'kind'], ['Item Type', 'category'],
  ['Group Head', 'groupHead'], ['Opening Qty', 'openingStock'], ['MOQ', 'moq'], ['Safety Stock', 'minStock'], ['Max Level', 'maxStock'],
  ['Size', 'size'], ['Type', 'grade'], ['HSN', 'hsn'], ['GST %', 'gstPct'], ['Location', 'location'],
];
// Sales products start as Finished Goods, Purchase products as Raw Material.
const newItem = (use) => ({ ...blankItem(), use, category: use === 'purchase' ? 'Raw Material' : 'Finished Goods' });
// Product Type choices (shown as a dropdown)
const PRODUCT_TYPES = ['Regular', 'J/L'];
const TypeSelect = ({ value, onChange }) => (
  <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Type">
    <option value="">— No type —</option>
    {PRODUCT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
    {value && !PRODUCT_TYPES.includes(value) && <option value={value}>{value}</option>}
  </Select>
);
const num = (v) => (v === '' || v == null ? '' : Number(v));

/** Master → Products: Sales products (what we sell) and Purchase products (what we buy) as tabs, with reorder levels. */
export default function ItemMaster() {
  const { state, updateRow, addRows } = useStore();
  const [q, setQ] = useState('');
  const [use, setUse] = useState('sales'); // tab: 'sales' | 'purchase'
  const [type, setType] = useState(''); // Item Type filter ('' = all)
  const purchase = use === 'purchase';
  const csvCols = purchase ? CSV_COLS.filter((c) => c[0] !== 'Type') : CSV_COLS; // Raw Material has no Type
  const [edit, setEdit] = useState(null); // null | 'new' | item id
  const [picking, setPicking] = useState(false); // popup: Sales or Purchase?
  const [newUse, setNewUse] = useState(''); // its answer, used by the Add form
  const [heads, setHeads] = useState(false);
  const [msg, setMsg] = useState(null); // { tone, text } after import / blocked delete

  const items = state.items || [];
  const headName = (id) => state.groupHeads?.find((g) => g.id === id)?.name;
  const rows = items
    .filter((x) => x.use === use)
    .filter((x) => !type || x.category === type)
    .filter((x) => !q || [x.code, x.name, x.size, x.grade, x.category, x.hsn, headName(x.groupHead)].join(' ').toLowerCase().includes(q.toLowerCase()));

  const remove = useSafeDelete('items', setMsg);

  const importCsv = async (file) => {
    const { added, errors } = importRows(parseCsv(await readFileText(file)), items, (r, pool) => {
      const f = newItem(use);
      csvCols.forEach(([h, k]) => { if (r[h] != null && r[h] !== '') f[k] = r[h]; });
      if (f.grade) f.grade = PRODUCT_TYPES.find((t) => lc(t) === lc(f.grade)) || f.grade;
      f.kind = lc(f.kind).startsWith('serv') ? 'service' : 'item';
      f.category = ITEM_CATEGORIES.find((c) => lc(c) === lc(f.category)) || 'Other';
      f.groupHead = state.groupHeads?.find((g) => lc(g.name) === lc(f.groupHead))?.id || '';
      f.uom = state.uoms?.find((u) => lc(u.abbr) === lc(f.uom) || lc(u.name) === lc(f.uom))?.abbr || f.uom;
      ['rate', 'openingStock', 'moq', 'minStock', 'maxStock'].forEach((k) => (f[k] = num(f[k])));
      f.gstPct = Number(f.gstPct) || 0;
      if (!String(f.code).trim()) f.code = nextSku(pool, f.category);
      f.code = String(f.code).trim().toUpperCase();
      const e = itemErrors(f, pool, null);
      return Object.keys(e).length ? Object.values(e).join(', ') : f;
    });
    if (added.length) addRows('items', added);
    setMsg(importMessage(added.length, errors, 'product'));
  };

  return (
    <>
      <PageHead
        title="Master · Products"
        sub={`${purchase ? 'Products we buy (raw material, packing…).' : 'Products we sell.'} SKU is made automatically when left blank (e.g. ${purchase ? 'RM-0001' : 'FG-0001'}). Opening Qty, MOQ, Safety Stock and Max Level drive the Inventory page. Name + size must match what is written on ${purchase ? 'indents / unloading advices' : 'sales orders / loading advices'}.`}
        right={
          <>
            <button className="btn" onClick={() => setHeads(true)}><Ico name="group" />Group Heads</button>
            <ImportButtons
              format={{ filename: `${use}-products-format.csv`, headers: csvCols.map((c) => c[0]), required: ['Name'], sample: purchase
                ? [['HR Coil', '', 'MT', '52000', 'Item', 'Raw Material', 'HR Coil', '150', '25', '300', '600', '2.5 mm x 1250 mm', '7208', '18', 'RM Bay 1']]
                // same size, two types = two rows (Type: Regular or J/L)
                : [['MS Pipe 48OD', '', 'MT', '61500', 'Item', 'Finished Goods', 'MS Pipes', '50', '', '15', '80', '1.20', 'Regular', '7306', '18', 'FG Yard A'],
                   ['MS Pipe 48OD', '', 'MT', '61500', 'Item', 'Finished Goods', 'MS Pipes', '50', '', '15', '80', '1.20', 'J/L', '7306', '18', 'FG Yard A']] }}
              onFile={importCsv}
            />
            <ExportButtons
              title={`Products – ${purchase ? 'Purchase' : 'Sales'}`} filename={`products-${use}`} rows={rows}
              columns={[
                ['SKU', (x) => x.code], ['Name', (x) => x.name], ['Size', (x) => x.size], ...(purchase ? [] : [['Type', (x) => x.grade]]), ['Item Type', (x) => x.category],
                ['Group Head', (x) => headName(x.groupHead) || ''], ['Unit', (x) => x.uom], ['Price', (x) => x.rate], ['HSN', (x) => x.hsn], ['GST %', (x) => x.gstPct],
                ['Opening Qty', (x) => x.openingStock], ['MOQ', (x) => x.moq], ['Safety Stock', (x) => x.minStock], ['Max Level', (x) => x.maxStock],
                ['Location', (x) => x.location], ['Active', (x) => (x.active ? 'Yes' : 'No')],
              ]}
            />
            <button className="btn primary" onClick={() => setPicking(true)}><Ico name="add" />Add Product</button>
          </>
        }
      />
      <ImportMsg msg={msg} clear={() => setMsg(null)} />
      <Tabs
        value={use} onChange={(k) => { setUse(k); setType(''); setMsg(null); }}
        tabs={[['sales', 'Sales Products'], ['purchase', 'Purchase Products']].map(([k, l]) => ({ key: k, label: l, count: items.filter((x) => x.use === k).length }))}
      />
      <div className="card">
        <div className="toolbar" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input placeholder="Search SKU / name / size / group head / HSN…" value={q} onChange={(e) => setQ(e.target.value)} />
          {/* Item Type filter – each type shows how many products of this tab it has */}
          <Select value={type} onChange={(e) => setType(e.target.value)} style={{ maxWidth: 240 }} aria-label="Item Type">
            <option value="">All Item Types</option>
            {ITEM_CATEGORIES.map((c) => {
              const n = items.filter((x) => x.use === use && x.category === c).length;
              return <option key={c} value={c}>{c} ({n})</option>;
            })}
          </Select>
        </div>
        <DataTable
          rows={rows} empty="No products." rowStyle={(x) => (x.active ? undefined : { opacity: 0.5 })}
          columns={[
            ['SKU', (x) => <><b>{x.code}</b>{x.kind === 'service' && <div className="muted">Service</div>}</>],
            ['Name', (x) => baseName(x.name)],
            ['Size', (x) => x.size || '—'],
            !purchase && ['Type', (x) => x.grade || '—'],
            ['Item Type', (x) => x.category],
            ['Group Head', (x) => headName(x.groupHead) || '—'],
            ['Unit', (x) => x.uom],
            ['Price (₹)', (x) => (x.rate ? Number(x.rate).toLocaleString('en-IN') : '—')],
            ['Opening Qty', (x) => x.openingStock || 0],
            ['MOQ', (x) => x.moq || '—'], ['Safety Stock', (x) => x.minStock || '—'], ['Max Level', (x) => x.maxStock || '—'],
            ['Active', (x) => <input type="checkbox" checked={!!x.active} onChange={(e) => updateRow('items', x.id, { active: e.target.checked })} />],
            actionsColumn((x) => setEdit(x.id), (x) => remove(x, `product ${x.code} – ${x.name}`, 'Make it inactive instead.')),
          ]}
        />
      </div>
      {picking && (
        <ChoiceModal
          title="Add Product" question="This product is for…" onClose={() => setPicking(false)}
          options={[['sales', 'Sales'], ['purchase', 'Purchase']]}
          onPick={(u) => { setPicking(false); setNewUse(u); setEdit('new'); }}
        />
      )}
      {edit && <ItemModal use={edit === 'new' ? newUse : items.find((x) => x.id === edit)?.use} item={edit === 'new' ? null : items.find((x) => x.id === edit)} onClose={() => setEdit(null)} />}
      {heads && <GroupHeadsModal onClose={() => setHeads(false)} />}
    </>
  );
}

// `use` = 'sales' | 'purchase' – chosen in the popup before this form opened (or the saved product's own list)
// `onSaved(data)` – optional, e.g. the Indent form picks the product it just added.
export function ItemModal({ use, item, onClose, onSaved }) {
  const { state, addRows, updateRow } = useStore();
  const items = state.items || [];
  const purchase = use === 'purchase';
  const [f, setF] = useState(item ? { ...blankItem(), ...item } : newItem(use));
  const [addUom, setAddUom] = useState(false);
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const err = itemErrors(f, items, item?.id);
  const autoSku = nextSku(items, f.category);
  // New product: one name can have many sizes (and a type such as Regular / J/L) – one product row is saved per size
  const [sizes, setSizes] = useState([{ size: '', grade: '' }]);
  const setSize = (i, k, v) => setSizes((s) => s.map((r, x) => (x === i ? { ...r, [k]: v } : r)));
  const save = () => {
    const base = {
      ...f, use, name: f.name.trim(),
      gstPct: Number(f.gstPct) || 0, rate: num(f.rate), openingStock: num(f.openingStock), moq: num(f.moq), minStock: num(f.minStock), maxStock: num(f.maxStock),
    };
    if (item) {
      const data = { ...base, code: (f.code.trim() || autoSku).toUpperCase(), size: f.size.trim(), grade: f.grade.trim() };
      updateRow('items', item.id, data);
      onSaved?.(data);
    } else {
      const lines = sizes.map((r) => ({ size: r.size.trim(), grade: purchase ? '' : r.grade.trim() })).filter((r) => r.size || r.grade);
      const made = [];
      (lines.length ? lines : [{ size: '', grade: '' }]).forEach((r, i) => {
        const code = (i === 0 && f.code.trim()) ? f.code.trim().toUpperCase() : nextSku([...items, ...made], f.category);
        made.push({ ...base, ...r, code });
      });
      addRows('items', made);
      onSaved?.(made[0]);
    }
    onClose();
  };
  const { input: I, select: S } = formFields(f, set, err);
  return (
    <>
    <Modal title={item ? `Edit ${purchase ? 'Purchase' : 'Sales'} Product – ${item.code}` : `Add ${purchase ? 'Purchase' : 'Sales'} Product`} wide onClose={onClose}
      footer={<ModalFooter onClose={onClose} onSave={save} disabled={!use || Object.keys(err).length > 0} label="Save Product" />}>
      <h4>1. Product Details</h4>
      <div className="form-grid">
        {I('Name * (2–100 characters)', 'name', { placeholder: 'e.g. MS Square Tube', maxLength: 100 })}
        {S('Item / Service', 'kind', [['item', 'Item'], ['service', 'Service']])}
        {S('Item Type', 'category', ITEM_CATEGORIES.map((c) => [c, c]))}
        {item && I('Size / Specification', 'size', { placeholder: 'e.g. 40x40x2.0 mm' })}
        {item && !purchase && <Field label="Type"><TypeSelect value={f.grade} onChange={(v) => set('grade', v)} /></Field>}
      </div>
      {!item && (
        <>
          <h4>Sizes of this product</h4>
          <p className="muted" style={{ marginTop: 0 }}>Add every size of this product (e.g. MS Pipe 48OD: 1.20 Regular, 1.20 J/L, 1.60 Regular…). On orders, the user picks the product and then only these sizes are offered.</p>
          <table className="tbl mini">
            <thead><tr><th>Size / Specification</th>{!purchase && <th>Type (optional)</th>}<th /></tr></thead>
            <tbody>
              {sizes.map((r, i) => (
                <tr key={i}>
                  <td><input value={r.size} onChange={(e) => setSize(i, 'size', e.target.value)} placeholder="e.g. 1.20" /></td>
                  {!purchase && <td><TypeSelect value={r.grade} onChange={(v) => setSize(i, 'grade', v)} /></td>}
                  <td>{sizes.length > 1 && <button type="button" className="icon-btn" onClick={() => setSizes((s) => s.filter((_, x) => x !== i))}>✕</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="btn sm" onClick={() => setSizes((s) => [...s, { size: s[s.length - 1]?.size || '', grade: s[s.length - 1]?.grade || '' }])}><Ico name="add" />Add size</button>
        </>
      )}
      <h4>2. Unit, Price & Tax</h4>
      <div className="form-grid">
        <Field label="Unit *" hint={err.uom || 'Units come from Master → UOM'}>
          <div style={{ display: 'flex', gap: 8 }}>
            <Select style={{ flex: 1 }} value={f.uom} onChange={(e) => set('uom', e.target.value)}>
              {(state.uoms || []).map((u) => <option key={u.abbr} value={u.abbr}>{u.abbr}</option>)}
            </Select>
            <button type="button" className="btn sm" title="Add a new unit (Master → UOM)" onClick={() => setAddUom(true)}><Ico name="add" /></button>
          </div>
        </Field>
        {I(`Price (₹ / ${f.uom})`, 'rate', { type: 'number', min: 0 })}
        {I('HSN Code', 'hsn')}
        {I('GST %', 'gstPct', { type: 'number', min: 0 })}
      </div>
      <h4>3. Stock & Reorder Levels</h4>
      <div className="form-grid">
        {I(`Opening Qty (${f.uom})`, 'openingStock', { type: 'number', min: 0, step: '0.001' })}
        {I(`MOQ – minimum order qty (${f.uom})`, 'moq', { type: 'number', min: 0, step: '0.001' })}
        {I(`Safety Stock – reorder level (${f.uom})`, 'minStock', { type: 'number', min: 0, step: '0.001' })}
        {I(`Max Level (${f.uom})`, 'maxStock', { type: 'number', min: 0, step: '0.001' })}
        {I('Store / Yard Location', 'location', { placeholder: 'e.g. FG Yard A' })}
        <Field label="Active">
          <Select value={f.active ? 'yes' : 'no'} onChange={(e) => set('active', e.target.value === 'yes')}>
            <option value="yes">Yes</option>
            <option value="no">No</option>
          </Select>
        </Field>
      </div>
    </Modal>
    {addUom && <UomModal uom={null} list={state.uoms || []} onClose={() => setAddUom(false)} onSave={(d) => { addRows('uoms', [d]); set('uom', d.abbr); }} />}
    </>
  );
}

/** Product group heads – add / delete (delete is blocked while a product uses it). */
function GroupHeadsModal({ onClose }) {
  const { state, addRows } = useStore();
  const [name, setName] = useState('');
  const [msg, setMsg] = useState(null);
  const list = state.groupHeads || [];
  const dup = list.some((g) => lc(g.name) === lc(name));
  const remove = useSafeDelete('groupHeads', setMsg);
  return (
    <Modal title="Product Group Heads" onClose={onClose} footer={<button className="btn" onClick={onClose}>Close</button>}>
      <div className="form-grid">
        <Field label="New Group Head" hint={dup ? 'Already exists' : ''}><input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. MS Pipes" /></Field>
        <Field label="&nbsp;"><button className="btn primary" disabled={!name.trim() || dup} onClick={() => { addRows('groupHeads', [{ name: name.trim() }]); setName(''); }}><Ico name="add" />Add</button></Field>
      </div>
      <ImportMsg msg={msg} clear={() => setMsg(null)} />
      <DataTable
        mini rows={list}
        columns={[
          ['Group Head', (g) => g.name],
          ['Products', (g) => impactOf('groupHeads', g, state)[0] || '—'],
          actionsColumn(null, (g) => remove(g, `"${g.name}"`)),
        ]}
      />
    </Modal>
  );
}
