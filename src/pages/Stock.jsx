import React, { useState } from 'react';
import { useStore } from '../store.jsx';
import { ITEM_CATEGORIES, blankItem, itemErrors, nextSku, stockOf } from '../data.js';
import { Empty, Field, Modal, PageHead } from '../components/ui.jsx';
import ModalFooter from '../components/ModalFooter.jsx';
import { lc } from '../components/format.js';
import { ColumnPicker, Dropdown, ExportButtons, ImportMsg } from '../components/DataIO.jsx';
import { downloadCsv, parseCsv, readFileText } from '../components/csv.js';
import { readXlsxRows } from '../components/xlsx.js';
import { usePaged } from '../components/Pager.jsx';
import Select from '../components/Select.jsx';
import { RowActions, SeeMoreCell } from '../components/DataTable.jsx';
import { aiStockSheet } from '../lib/aiScan.js';

// Inventory import format. "Current Stock" = physical stock today; the product's Opening Qty is worked back
// from it (Current Stock − received + dispatched) so In Stock on this page shows exactly that number.
const IMPORT_COLS = ['SKU', 'Name', 'Size', 'Item Type', 'Unit', 'Current Stock', 'MOQ', 'Safety Stock', 'Max Level', 'Location'];
const r3 = (v) => Math.round(v * 1000) / 1000;

/**
 * Turn uploaded rows into product updates / new products for one tab ('sales' | 'purchase').
 * A row with a known SKU updates that product (blank cells keep the old value); a row with no / unknown SKU
 * but a Name adds a new product (SKU made automatically when blank). Returns { updates, added, errors }.
 */
export function planImport(rows, use, state) {
  const items = state.items || [];
  const updates = [];
  const added = [];
  const errors = [];
  const numOf = (r, col, i, errs) => {
    const v = String(r[col] ?? '').replace(/,/g, '').trim();
    if (v === '') return undefined;
    const x = Number(v);
    if (!Number.isFinite(x) || x < 0) { errs.push(`${col} must be a number ≥ 0`); return undefined; }
    return x;
  };
  rows.forEach((r, i) => {
    const errs = [];
    const sku = String(r.SKU || '').trim().toUpperCase();
    const found = sku && items.find((x) => x.code.toUpperCase() === sku);
    if (found && found.use !== use) errs.push(`${sku} is a ${found.use === 'purchase' ? 'Purchase' : 'Sales'} product – import it on that tab`);
    const cur = numOf(r, 'Current Stock', i, errs);
    const nums = { moq: numOf(r, 'MOQ', i, errs), minStock: numOf(r, 'Safety Stock', i, errs), maxStock: numOf(r, 'Max Level', i, errs) };
    const typeCell = String(r['Item Type'] || '').trim();
    const category = typeCell ? ITEM_CATEGORIES.find((c) => lc(c) === lc(typeCell)) : undefined;
    if (typeCell && !category) errs.push(`Item Type "${typeCell}" is not valid (${ITEM_CATEGORIES.join(' / ')})`);
    const unitCell = String(r.Unit || '').trim();
    const uom = unitCell ? (state.uoms || []).find((u) => lc(u.abbr) === lc(unitCell) || lc(u.name) === lc(unitCell))?.abbr : undefined;
    if (unitCell && !uom) errs.push(`Unit "${unitCell}" is not in Master → UOM`);
    if (!found && !String(r.Name || '').trim()) errs.push(sku ? `SKU ${sku} not found and no Name given to add it` : 'SKU or Name is required');

    const base = found ? { ...blankItem(), ...found } : { ...blankItem(), use, category: use === 'purchase' ? 'Raw Material' : 'Finished Goods' };
    const next = { ...base };
    ['Name', 'Size', 'Location'].forEach((col) => {
      const v = String(r[col] ?? '').trim();
      if (v) next[{ Name: 'name', Size: 'size', Location: 'location' }[col]] = v;
    });
    if (category) next.category = category;
    if (uom) next.uom = uom;
    Object.entries(nums).forEach(([k, v]) => { if (v !== undefined) next[k] = v; });
    if (!found) next.code = sku || nextSku([...items, ...added], next.category);
    if (cur !== undefined) {
      // Opening Qty that makes In Stock = Current Stock, given this product's truck movements so far.
      const moved = stockOf({ ...next, openingStock: 0 }, state.stockAdvices || state.advices, state.settings?.production).inStock;
      next.openingStock = r3(cur - moved);
    }
    const e = itemErrors(next, [...items, ...added], found?.id);
    if (!errs.length) errs.push(...Object.values(e)); // only when the row has no earlier problem, to avoid repeats
    if (errs.length) errors.push(`Row ${i + 2}${sku ? ` (${sku})` : ''}: ${errs.join(', ')}`);
    else if (found) updates.push({ id: found.id, patch: next });
    else added.push(next);
  });
  return { updates, added, errors };
}

const TONE = { OK: 'green', 'Low stock': 'amber', 'Out of stock': 'red', 'Purchase needed': 'red' };
const n = (v) => Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const inr0 = (v) => '₹ ' + Math.round(Number(v) || 0).toLocaleString('en-IN');

/** Where the stock sits against the product's Max Level: Excess > 100 %, Normal 67–100 %, Medium 33–67 %, Low < 33 %. */
export const BANDS = [
  { key: 'excess', label: 'Excess Stock', hint: 'Above 100% of max', tone: 'purple' },
  { key: 'normal', label: 'Normal Stock', hint: '67–100% of max', tone: 'green' },
  { key: 'medium', label: 'Medium Stock', hint: '33–67% of max', tone: 'amber' },
  { key: 'low', label: 'Low Stock', hint: 'Below 33% of max', tone: 'red' },
];
export const bandOf = (inStock, max) => {
  const m = Number(max) || 0;
  if (m <= 0) return '';
  const p = (inStock / m) * 100;
  return p > 100 ? 'excess' : p >= 67 ? 'normal' : p >= 33 ? 'medium' : 'low';
};

/**
 * Inventory System → Raw Material Data (kind 'purchase') and Finished Good Data (kind 'sales').
 * Stock of every active product from Master → Products, worked out from opening qty + purchase GRNs − sales Gate-Outs.
 * Raw materials = the products we buy (reorder / MOQ / suppliers), finished goods = the products we sell.
 */
export default function StockPage({ kind = 'purchase' }) {
  const { state, addRows, updateRow, canMenu, refresh, user, deptName, saveSettings } = useStore();
  const purchase = kind === 'purchase';
  const noun = purchase ? 'Raw Materials' : 'Finished Goods';
  const [msg, setMsg] = useState(null); // { tone, text } after an import
  // stock updates: Super Admin, or a user from the Accounts & Finance department
  const canImport = user?.role === 'superadmin' || /account/i.test(deptName(user?.dept) || '');
  const [q, setQ] = useState('');
  const [band, setBand] = useState('');
  const [colsOpen, setColsOpen] = useState(false);
  const [hidden, setHidden] = useState([]); // column labels switched off in "Columns"
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState('table'); // 'table' | 'summary' (Stock Summary like the Excel sheet)
  const [editing, setEditing] = useState(null); // product being edited (id)
  const [pdf, setPdf] = useState(null); // Update from PDF: null | { reading: true } | { error } | { rows, adjustments } (preview)
  const pdfRef = React.useRef(null);
  const parseCsvRows = (text) => text.replace(/^\ufeff/, '').split(/\r?\n/).map((l) => l.split(','));
  const readStockFile = async (file) => {
    if (!file) return;
    const sheet = /\.(xlsx|csv)$/i.test(file.name); // Excel / CSV: its cells are sent to the AI as text
    if (/\.xls$/i.test(file.name)) return setPdf({ error: 'Old Excel (.xls) files cannot be read. Open it in Excel and save as .xlsx.' });
    if (!sheet && !/^(application\/pdf|image\/(jpeg|png|webp|gif))$/.test(file.type)) return setPdf({ error: 'Choose a PDF, a photo (jpeg / png / webp) or an Excel (.xlsx) file.' });
    if (file.size > 5 * 1024 * 1024) return setPdf({ error: 'The file is too big – keep it under 5 MB (upload fewer pages).' });
    setPdf({ reading: true });
    try {
      let url;
      if (sheet) {
        const rows = /\.xlsx$/i.test(file.name) ? await readXlsxRows(file) : parseCsvRows(await readFileText(file));
        const text = rows.map((r) => r.map((c) => String(c ?? '').replace(/[\t\r\n]+/g, ' ').trim()).join('\t')).filter((l) => l.replace(/\t/g, '')).join('\n');
        if (!text) return setPdf({ error: 'The file has no rows.' });
        url = `data:text/plain;base64,${btoa(unescape(encodeURIComponent(text)))}`;
      } else {
        url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read the file')); r.readAsDataURL(file); });
      }
      setPdf({ ...(await aiStockSheet(url, kind)), file: file.name });
    } catch (e) {
      setPdf({ error: e.noKey ? 'AI is not set up. An Admin must add the API key in Master → AI Photo Scan first.' : e.message });
    }
  };
  // every truck's quantities (no party / price) – sent with the Inventory page data (stock_lines)
  const moves = state.stockAdvices || [];
  const stock = (x) => stockOf(x, moves, state.settings?.production);
  const headName = (id) => state.groupHeads?.find((g) => g.id === id)?.name;
  const mine = (state.items || [])
    .filter((x) => x.active && x.kind !== 'service' && x.use === kind)
    .map((x) => ({ ...x, s: stock(x), band: bandOf(stock(x).inStock, x.maxStock) }));
  const rows = mine
    .filter((x) => !band || x.band === band)
    .filter((x) => !q || [x.code, x.name, x.size, x.grade].join(' ').toLowerCase().includes(q.toLowerCase()));
  const { shown, pager } = usePaged(rows);
  const totalValue = mine.reduce((t, x) => t + Math.max(0, x.s.inStock) * (Number(x.rate) || 0), 0);

  // every column once: [label, cell, optional sort-free export value]
  const ALL = [
    // Action = the first column, like every other table (Edit icon); shown / hidden in "Columns", never exported
    ...(canImport ? [['Action', (x) => <RowActions onEdit={() => setEditing(x.id)} />, null]] : []),
    ['SKU', (x) => <b>{x.code}</b>, (x) => x.code],
    ['Item Name', (x) => <><SeeMoreCell value={x.name} /><div className="muted">{headName(x.groupHead) || ''}</div></>, (x) => x.name],
    ['Size', (x) => x.size || '—', (x) => x.size],
    ...(purchase ? [] : [['Type', (x) => x.grade || '—', (x) => x.grade]]),
    ['Unit', (x) => x.uom, (x) => x.uom],
    ['Opening Qty', (x) => n(x.openingStock), (x) => x.openingStock || 0],
    purchase ? ['Received (GRN)', (x) => n(x.s.received), (x) => x.s.received] : ['Dispatched', (x) => n(x.s.dispatched), (x) => x.s.dispatched],
    purchase ? ['In Transit', (x) => n(x.s.incoming), (x) => x.s.incoming] : ['Reserved (on advices)', (x) => n(x.s.reserved), (x) => x.s.reserved],
    ...(purchase ? [['Used in Mill', (x) => n(x.s.productionUsed), (x) => x.s.productionUsed]] : [['Mill Output', (x) => n(x.s.productionMade), (x) => x.s.productionMade]]),
    ['In Stock', (x) => <b>{n(x.s.inStock)}</b>, (x) => x.s.inStock],
    ['Available', (x) => <span className={x.s.available <= 0 ? 'tone-red' : ''}><b>{n(x.s.available)}</b></span>, (x) => x.s.available],
    ['Safety Stock', (x) => (x.minStock ? n(x.minStock) : '—'), (x) => x.minStock || ''],
    ['MOQ', (x) => (x.moq ? n(x.moq) : '—'), (x) => x.moq || ''],
    ['Max Level', (x) => (x.maxStock ? n(x.maxStock) : '—'), (x) => x.maxStock || ''],
    ...(purchase ? [
      ['Suggested Purchase', (x) => (x.s.toBuy ? <b>{n(x.s.toBuy)} {x.uom}</b> : '—'), (x) => x.s.toBuy || ''],
    ] : []),
    ['Stock Value', (x) => inr0(Math.max(0, x.s.inStock) * (Number(x.rate) || 0)), (x) => Math.round(Math.max(0, x.s.inStock) * (Number(x.rate) || 0))],
    ['Band', (x) => (x.band ? <span className={`badge ${BANDS.find((b) => b.key === x.band).tone}`}>{BANDS.find((b) => b.key === x.band).label.replace(' Stock', '')}</span> : <span className="muted">No max level</span>), (x) => BANDS.find((b) => b.key === x.band)?.label || ''],
    ['Status', (x) => <span className={`badge ${TONE[x.s.status]}`}>{x.s.status}</span>, (x) => x.s.status],
  ];
  const cols = ALL.filter((c) => !hidden.includes(c[0]));

  // Format = every product of this list with today's stock, ready to edit and upload back.
  const downloadFormat = () => {
    const all = (state.items || []).filter((x) => x.use === kind && x.kind !== 'service');
    const data = all.map((x) => [x.code, x.name, x.size, x.category, x.uom, stock(x).inStock, x.moq ?? '', x.minStock ?? '', x.maxStock ?? '', x.location || '']);
    downloadCsv(`inventory-import-${kind}.csv`, IMPORT_COLS, data);
  };

  const importFile = async (file) => {
    const csv = parseCsv(await readFileText(file));
    const missing = ['SKU', 'Current Stock'].filter((c) => csv.length && !(c in csv[0]));
    if (!csv.length || missing.length) {
      return setMsg({ tone: 'danger', text: csv.length ? `Wrong format – column(s) missing: ${missing.join(', ')}. Use Import → Download Format.` : 'The file has no rows.' });
    }
    const { updates, added, errors } = planImport(csv, kind, { ...state, stockAdvices: moves });
    const what = `${updates.length} product(s) will be updated, ${added.length} new product(s) added${errors.length ? `, ${errors.length} row(s) skipped` : ''}.`;
    if (!updates.length && !added.length) return setMsg({ tone: 'danger', text: `Nothing imported. ${errors.slice(0, 5).join(' · ')}` });
    if (!confirm(`Import into ${noun}?\n\n${what}\n\nCurrent Stock replaces the stock shown here.`)) return;
    updates.forEach((u) => updateRow('items', u.id, u.patch));
    if (added.length) addRows('items', added);
    setMsg({
      tone: errors.length ? 'warn' : 'ok',
      text: `Imported: ${updates.length} updated, ${added.length} added.${errors.length ? ` Skipped – ${errors.slice(0, 5).join(' · ')}${errors.length > 5 ? ' …' : ''}` : ''}`,
    });
  };

  // Stock is worked out live from the trucks; this re-reads the latest trucks and checks the numbers again.
  const recalc = async () => {
    setBusy(true);
    try { await refresh(); setMsg({ tone: 'ok', text: `Stock recalculated from ${moves.length} truck record(s). ${mine.length} ${noun.toLowerCase()} verified.` }); }
    finally { setBusy(false); }
  };

  return (
    <>
      <PageHead
        title={`${noun} Management`}
        sub={`Detailed table view. Stock = Opening Qty + ${purchase ? 'received (GRN done)' : 'purchase received'} − sales dispatched (Gate-Out done). Products and reorder levels are set in Master → Products.`}
      />
      <ImportMsg msg={msg} clear={() => setMsg(null)} />

      <div className="inv-bands">
        <button type="button" className={`inv-band blue ${band === '' ? 'on' : ''}`} onClick={() => setBand('')}><b>{mine.length}</b><span>Total SKUs</span></button>
        {BANDS.map((b) => (
          <button type="button" key={b.key} className={`inv-band ${b.tone} ${band === b.key ? 'on' : ''}`} onClick={() => setBand(band === b.key ? '' : b.key)}>
            <b>{mine.filter((x) => x.band === b.key).length}</b><span>{b.label} <em>· {b.hint}</em></span>
          </button>
        ))}
      </div>

      <div className="card">
        <div className="inv-tools">
          <input placeholder="Search SKU or item…" value={q} onChange={(e) => setQ(e.target.value)} />
          <Select value={band} onChange={(e) => setBand(e.target.value)}>
            <option value="">All Bands</option>
            {BANDS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
          </Select>
          <ExportButtons title={`Inventory – ${noun}`} filename={`inventory-${kind}`} rows={rows} columns={ALL.filter((c) => c[2]).map((c) => [c[0], c[2]])} />
          {canImport && (
            <>
              <input ref={pdfRef} type="file" accept="application/pdf,image/*,.xlsx,.csv" hidden onChange={(e) => { readStockFile(e.target.files?.[0]); e.target.value = ''; }} />
              <Dropdown label="Update stock" icon="import" items={[
                { label: 'From Excel', icon: 'upload', hint: 'Upload the stock sheet (.xlsx / CSV); the AI reads it and you confirm the update', onClick: () => pdfRef.current?.click() },
                { label: 'From PDF / photo', icon: 'upload', hint: 'Upload the stock sheet (PDF / photo); the AI reads it and you confirm the update', onClick: () => pdfRef.current?.click() },
              ]} />
            </>
          )}
          <div className="seg" style={{ display: 'inline-flex' }}>
            <button type="button" className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button>
            <button type="button" className={view === 'summary' ? 'on' : ''} onClick={() => setView('summary')}>Stock Summary</button>
          </div>
          {view === 'table' && <button type="button" className="btn" onClick={() => setColsOpen(true)}>Columns ({cols.length}/{ALL.length})</button>}
          <button type="button" className="btn" disabled={busy} onClick={recalc}>{busy ? 'Recalculating…' : 'Recalculate & Verify'}</button>
        </div>
        <div className="inv-total"><span>Stock Total</span><b>{inr0(totalValue)}</b></div>
        <SheetExtras sheet={state.settings?.stockSheet?.[kind]} />
        {view === 'summary' && rows.length > 0 ? <StockSummary rows={rows} headName={headName} noun={noun} /> : rows.length === 0 ? <Empty text={`No ${noun.toLowerCase()} found. Add ${purchase ? 'purchase' : 'sales'} products in Master → Products.`} /> : (
          <div className="tbl-scroll"><table className="tbl">
            <thead><tr>{cols.map((c) => <th key={c[0]}>{c[0]}</th>)}</tr></thead>
            <tbody>
              {shown.map((x) => <tr key={x.id}>{cols.map((c) => {
                const value = c[1](x);
                const limit = /^size$/i.test(c[0]) ? 18 : 38;
                const canExpand = (typeof value === 'string' || typeof value === 'number') && String(value).length > limit;
                return <td key={c[0]} className={canExpand ? 'clip reveal-cell' : ''}>{canExpand ? <SeeMoreCell value={value} limit={limit} /> : value}</td>;
              })}</tr>)}
            </tbody>
          </table></div>
        )}
        {view === 'table' && pager}
      </div>
      {pdf && (
        <StockPdfModal
          pdf={pdf} items={mine} noun={noun} typed={!purchase} moves={moves} production={state.settings?.production} onClose={() => setPdf(null)}
          onApply={(list, extra) => {
            list.forEach((u) => updateRow('items', u.id, { openingStock: u.openingStock }));
            if (extra) saveSettings({ stockSheet: { ...state.settings?.stockSheet, [kind]: { ...extra, at: new Date().toISOString(), by: user?.name || '' } } });
            setPdf(null);
            setMsg({ tone: 'ok', text: `Stock updated from the sheet: ${list.length} product(s)${extra ? ' and the loose stocks / summary of the sheet saved' : ''}.` });
          }}
        />
      )}
      {editing && (() => {
        const x = mine.find((m) => m.id === editing);
        return x ? <StockEditModal item={x} moves={moves} production={state.settings?.production} onClose={() => setEditing(null)} onSave={(patch) => { updateRow('items', x.id, patch); setEditing(null); setMsg({ tone: 'ok', text: `${x.code} – ${x.name} updated.` }); }} /> : null;
      })()}
      {colsOpen && (
        <ColumnPicker title="Columns – show / hide" initial={cols.map((c) => c[0])} hint="Tick the columns to show in the table below."
          columns={ALL.map((c) => c[0])} confirmLabel="Apply"
          onConfirm={(keep) => { setHidden(ALL.map((c) => c[0]).filter((l) => !keep.includes(l))); setColsOpen(false); }} onClose={() => setColsOpen(false)} />
      )}
    </>
  );
}

/** Edit one product's stock figures from the Inventory page: Current Stock (the Opening Qty is worked back from it), price, levels, location. */
function StockEditModal({ item, moves, production, onClose, onSave }) {
  const cur = stockOf(item, moves, production).inStock;
  const [f, setF] = useState({ cur: r3(cur), rate: item.rate ?? '', moq: item.moq ?? '', minStock: item.minStock ?? '', maxStock: item.maxStock ?? '', location: item.location || '' });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const numOk = (v) => v === '' || (Number.isFinite(Number(v)) && Number(v) >= 0);
  const bad = !['rate', 'moq', 'minStock', 'maxStock'].every((k) => numOk(f[k])) || f.cur === '' || !Number.isFinite(Number(f.cur))
    || (Number(f.maxStock) && Number(f.minStock) > Number(f.maxStock));
  const save = () => {
    const moved = stockOf({ ...item, openingStock: 0 }, moves, production).inStock;
    const num = (v) => (v === '' ? '' : Number(v));
    onSave({ openingStock: r3(Number(f.cur) - moved), rate: num(f.rate), moq: num(f.moq), minStock: num(f.minStock), maxStock: num(f.maxStock), location: f.location.trim() });
  };
  const inp = (label, k, props = {}, hint) => <Field label={label} hint={hint}><input type="number" min="0" step="0.001" value={f[k]} onChange={(e) => set(k, e.target.value)} {...props} /></Field>;
  return (
    <Modal title={`Edit – ${item.code} · ${item.name}${item.size ? ' ' + item.size : ''}`} onClose={onClose} footer={<ModalFooter onClose={onClose} onSave={save} disabled={bad} label="Save" />}>
      <div className="form-grid">
        {inp(`Current Stock (${item.uom})`, 'cur', { min: undefined }, 'The stock you have now; Opening Qty is adjusted to match (trucks already counted stay as they are).')}
        {inp(`Price (₹ / ${item.uom})`, 'rate')}
        {inp(`Safety Stock (${item.uom})`, 'minStock')}
        {inp(`MOQ (${item.uom})`, 'moq')}
        {inp(`Max Level (${item.uom})`, 'maxStock', {}, Number(f.maxStock) && Number(f.minStock) > Number(f.maxStock) ? 'Max level must be more than safety stock' : '')}
        <Field label="Store / Yard Location"><input value={f.location} onChange={(e) => set('location', e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

/** Stock Summary – like the Excel stock sheet: Group → Product → Size, one column per Type (Regular / J/L), TOTAL at the bottom. Qty = In Stock. */
function StockSummary({ rows: all, headName, noun }) {
  // Finished Goods have a Type (Regular / J/L): a product without a type has no place in the sheet, so it is left out (no "No type" column)
  const rows = all.some((x) => x.grade) ? all.filter((x) => x.grade) : all;
  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' }).replace(/ /g, '-');
  const hasType = rows.some((x) => x.grade);
  const types = [...new Set(rows.map((x) => x.grade || ''))].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a === 'Regular' ? -1 : b === 'Regular' ? 1 : a.localeCompare(b))); // Regular first, like the sheet
  const label = (t) => (t === '' ? (hasType ? 'No type' : 'Stock') : t);
  const map = new Map();
  rows.forEach((x) => {
    const k = [headName(x.groupHead) || '—', x.name, x.size || '—'].join(' | ');
    const e = map.get(k) || { head: headName(x.groupHead) || '—', name: x.name, size: x.size || '—', by: {} };
    e.by[x.grade || ''] = (e.by[x.grade || ''] || 0) + (x.s.inStock || 0);
    map.set(k, e);
  });
  const nat = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
  const list = [...map.values()].sort((a, b) => nat(a.head, b.head) || nat(a.name, b.name) || nat(a.size, b.size));
  // how many rows from i share the same Group (head) / Product (name inside the same group)
  const rowSpan = (key, i) => {
    let n = 1;
    while (i + n < list.length && list[i + n].head === list[i].head && (key === 'head' || list[i + n].name === list[i].name)) n += 1;
    return n;
  };
  const num = (v) => (v ? Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 3 }) : '-');
  const tot = (t) => list.reduce((a, e) => a + (e.by[t] || 0), 0);
  const rowTot = (e) => types.reduce((a, t) => a + (e.by[t] || 0), 0);
  const cell = { border: '1px solid #222', padding: '4px 10px' };
  const csv = () => downloadCsv('stock-summary.csv', ['Group', 'Product', 'Size', ...types.map(label), 'Total'], [
    ...list.map((e) => [e.head, e.name, e.size, ...types.map((t) => e.by[t] || ''), rowTot(e) || '']),
    ['TOTAL', '', '', ...types.map((t) => tot(t) || ''), types.reduce((a, t) => a + tot(t), 0) || ''],
  ]);
  return (
    <div style={{ overflowX: 'auto', margin: '12px 0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <b>{noun} – Stock Summary (MT)</b>
        <span><b>Date {today}</b> <button type="button" className="btn sm" style={{ marginLeft: 8 }} onClick={csv}>Download CSV</button> <button type="button" className="btn sm" onClick={() => window.print()}>Print</button></span>
      </div>
      <table style={{ borderCollapse: 'collapse', width: '100%', border: '2px solid #222', fontSize: 14 }}>
        <thead>
          <tr style={{ background: '#f3e3e3' }}>
            <th style={cell}>Group</th><th style={cell}>Product</th><th style={cell}>Size / Thickness</th>
            {types.map((t) => <th key={t} style={{ ...cell, textAlign: 'right' }}>{label(t)}</th>)}
            {types.length > 1 && <th style={{ ...cell, textAlign: 'right' }}>Total</th>}
          </tr>
        </thead>
        <tbody>
          {list.map((e, i) => {
            const hs = rowSpan('head', i); const ns = rowSpan('name', i);
            const isFirstHead = i === 0 || list[i - 1].head !== e.head;
            const isFirstName = i === 0 || list[i - 1].name !== e.name || list[i - 1].head !== e.head;
            return (
              <tr key={i}>
                {isFirstHead && <td rowSpan={hs} style={{ ...cell, fontWeight: 700, textAlign: 'center', background: '#f2f2f2' }}>{e.head}</td>}
                {isFirstName && <td rowSpan={ns} style={{ ...cell, fontWeight: 700, textAlign: 'center', background: '#f2f2f2' }}>{e.name}</td>}
                <td style={cell}>{e.size}</td>
                {types.map((t) => <td key={t} style={{ ...cell, textAlign: 'right', fontWeight: 600 }}>{num(e.by[t])}</td>)}
                {types.length > 1 && <td style={{ ...cell, textAlign: 'right', fontWeight: 700 }}>{num(rowTot(e))}</td>}
              </tr>
            );
          })}
          <tr style={{ background: '#f2f2f2', fontWeight: 700 }}>
            <td style={{ ...cell, textAlign: 'right' }} colSpan={3}>TOTAL</td>
            {types.map((t) => <td key={t} style={{ ...cell, textAlign: 'right' }}>{num(tot(t))}</td>)}
            {types.length > 1 && <td style={{ ...cell, textAlign: 'right' }}>{num(types.reduce((a, t) => a + tot(t), 0))}</td>}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/**
 * Update from PDF – preview of what the AI read from a stock sheet. The rows are matched with the products of this list by size
 * (and type, for Finished Goods); the user ticks what to update. Opening Qty is worked back so In Stock equals the sheet's quantity.
 */
const nz = (s) => String(s || '').toUpperCase().replace(/\s+/g, '').replace(/[×*]/g, 'X');
function StockPdfModal({ pdf, items, noun, typed, moves, production, onClose, onApply }) {
  const [zero, setZero] = useState(true); // sheet "-" / 0 → set the stock to 0
  const [off, setOff] = useState([]); // ids the user un-ticked
  const [keepExtra, setKeepExtra] = useState(true); // also save the sheet's Loose Stocks + bottom summary
  const plan = React.useMemo(() => {
    if (!pdf.rows) return null;
    const hit = new Map(); const missing = []; const unclear = [];
    pdf.rows.forEach((r) => {
      let c = items.filter((x) => nz(x.size) === nz(r.size) && (!typed || !r.type || (x.grade || '') === r.type));
      if (c.length > 1 && r.product) { const by = c.filter((x) => nz(x.name).includes(nz(r.product))); if (by.length) c = by; }
      if (!c.length) missing.push(r);
      else if (c.length > 1) unclear.push(r);
      else hit.set(c[0].id, { item: c[0], qty: r3(Number(r.qty) || 0), row: r });
    });
    const rows = [...hit.values()].map((h) => ({ ...h, cur: r3(stockOf(h.item, moves, production).inStock) }));
    return { rows, missing, unclear };
  }, [pdf, items, typed, moves, production]);

  if (pdf.reading || pdf.error) {
    return (
      <Modal title="Update from PDF" onClose={onClose} footer={<button className="btn" onClick={onClose}>Close</button>}>
        {pdf.reading ? <p>Reading the sheet with AI… this can take up to a minute. Please wait.</p> : <div className="alert danger">{pdf.error}</div>}
      </Modal>
    );
  }
  const usable = plan.rows.filter((h) => zero || h.qty !== 0);
  const changes = usable.filter((h) => Math.abs(h.cur - h.qty) > 0.0005);
  const picked = changes.filter((h) => !off.includes(h.item.id));
  const hasExtra = (pdf.adjustments || []).length > 0 || (pdf.summary || []).length > 0;
  const apply = () => onApply(picked.map((h) => ({
    id: h.item.id, openingStock: r3(h.qty - stockOf({ ...h.item, openingStock: 0 }, moves, production).inStock),
  })), hasExtra && keepExtra ? { date: pdf.date || '', loose: pdf.adjustments || [], summary: pdf.summary || [], file: pdf.file || '' } : null);
  const label = (x) => [x.name, x.size, x.grade].filter(Boolean).join(' · ');
  return (
    <Modal title={`Update ${noun} from PDF`} sub={pdf.file} wide onClose={onClose}
      footer={<ModalFooter onClose={onClose} onSave={apply} disabled={!picked.length && !(hasExtra && keepExtra)} label={`Update ${picked.length} product(s)${hasExtra && keepExtra ? ' + sheet summary' : ''}`} />}>
      <div className="alert info">
        AI read <b>{pdf.rows.length}</b> line(s): <b>{plan.rows.length}</b> matched with your products, <b>{changes.length}</b> with a different stock.
        {plan.missing.length > 0 && <> <b>{plan.missing.length}</b> not found in Master → Products (skipped).</>}
        {plan.unclear.length > 0 && <> <b>{plan.unclear.length}</b> match more than one product (skipped).</>}
        {' '}Check the numbers against your sheet before updating – the AI can misread.
      </div>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '8px 0' }}>
        <input type="checkbox" checked={zero} onChange={(e) => setZero(e.target.checked)} />
        Lines with “-” (no stock) set the stock to 0
      </label>
      {changes.length === 0 ? <p className="muted">Nothing to change – the stock of the matched products is already the same as the sheet.</p> : (
        <div className="tbl-scroll" style={{ maxHeight: '45vh', overflowY: 'auto' }}>
          <table className="tbl mini">
            <thead><tr><th><input type="checkbox" checked={!off.length} onChange={(e) => setOff(e.target.checked ? [] : changes.map((h) => h.item.id))} /></th><th>Product</th><th style={{ textAlign: 'right' }}>Now</th><th style={{ textAlign: 'right' }}>Sheet</th></tr></thead>
            <tbody>
              {changes.map((h) => (
                <tr key={h.item.id}>
                  <td><input type="checkbox" checked={!off.includes(h.item.id)} onChange={(e) => setOff((o) => (e.target.checked ? o.filter((i) => i !== h.item.id) : [...o, h.item.id]))} /></td>
                  <td>{label(h.item)}</td>
                  <td style={{ textAlign: 'right' }}>{n(h.cur)}</td>
                  <td style={{ textAlign: 'right' }}><b>{n(h.qty)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {plan.missing.length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary>Not found in Master ({plan.missing.length}) – add these products first (Master → Products), then upload again</summary>
          <div className="muted" style={{ maxHeight: 120, overflowY: 'auto', fontSize: 13 }}>{plan.missing.map((r) => [r.product, r.size, r.type, n(r.qty)].filter(Boolean).join(' · ')).join('  |  ')}</div>
        </details>
      )}
      {hasExtra && (
        <div style={{ marginTop: 10 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={keepExtra} onChange={(e) => setKeepExtra(e.target.checked)} />
            Also save the Loose Stocks and the summary of the sheet (shown in Inventory)
          </label>
          <p className="muted" style={{ fontSize: 13, margin: '4px 0 0' }}>
            {(pdf.adjustments || []).length > 0 && <>Loose stocks: {pdf.adjustments.map((a) => `${a.name} ${n(a.qty)}`).join(', ')}. </>}
            {(pdf.summary || []).length > 0 && <>Summary: {pdf.summary.map((a) => `${a.name} ${n(a.qty)}`).join(', ')}.</>}
          </p>
        </div>
      )}
    </Modal>
  );
}

/** Loose Stocks (Mix / Joint / Repair Pipe, Scrap & Wastage) and the bottom summary (MS Pipe, MS Strip, Pending, Stock In Hand) of the last stock sheet that was uploaded. */
function SheetExtras({ sheet }) {
  if (!sheet || (!(sheet.loose || []).length && !(sheet.summary || []).length)) return null;
  const when = sheet.date ? new Date(sheet.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
  const box = { border: '1px solid #d8dee8', borderRadius: 8, padding: '8px 12px', minWidth: 260 };
  const row = (a, bold) => <div key={a.name} style={{ display: 'flex', justifyContent: 'space-between', gap: 24, padding: '2px 0', fontWeight: bold ? 700 : 400 }}><span>{a.name}</span><span>{a.qty ? n(a.qty) : '-'}</span></div>;
  return (
    <div style={{ margin: '12px 0' }}>
      <div className="muted" style={{ fontSize: 13, marginBottom: 6 }}>As per the stock sheet{when ? ` of ${when}` : ''} – saved when it was uploaded (not worked out live)</div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        {(sheet.loose || []).length > 0 && <div style={box}><b>Loose Stocks / Scrap (MT)</b>{sheet.loose.map((a) => row(a))}</div>}
        {(sheet.summary || []).length > 0 && <div style={box}><b>Sheet Summary (MT)</b>{sheet.summary.map((a) => row(a, /in hand/i.test(a.name)))}</div>}
      </div>
    </div>
  );
}
