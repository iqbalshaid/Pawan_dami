import React, { useEffect, useState } from 'react';
import Ico from '../components/Icon.jsx';
import { useStore } from '../store.jsx';
import { INDENT_STATUS, deptNameOf, isRejected, lineIsItem, isAdvance, linkedTo, orderProgress, orderStatus, payTermsText, poProgress, soApproved, termsText, unitOf } from '../data.js';
import { q3, AdvanceTag, baseName, Badge, Empty, Field, Modal, OrderBox, PageHead, SpecialTag, Timeline } from '../components/ui.jsx';
import MediaViewer from '../components/MediaViewer.jsx';
import { useListFilter } from '../components/ListFilter.jsx';
import Combo from '../components/Combo.jsx';
import PartyCard from '../components/PartyCard.jsx';
import { TermModal, UomModal, VendorModal } from './MasterPages.jsx';
import { companyOf, formatOf, poPdfBlob, prepareSignature, productOf, saveBlob, stdTermsOfPo, termsOfPo } from '../lib/poPdf.js';
import { printOrderDispatchReport } from '../lib/orderDispatchPdf.js';
import TermsEditor, { cleanTerms } from '../components/TermsEditor.jsx';
import { ItemModal } from './ItemMaster.jsx';
import { autoRocketColumns, parseAutoRocket } from '../lib/autorocket.js';
import DataTable from '../components/DataTable.jsx';
import ModalFooter from '../components/ModalFooter.jsx';
import Tabs from '../components/Tabs.jsx';
import { fmtDT, fmtDate, inr, nowISO } from '../components/format.js';
import { ExportButtons, ImportButtons, ImportMsg } from '../components/DataIO.jsx';
import { importMessage } from '../components/importRows.js';
import Select from '../components/Select.jsx';

// Sales → Sales Order (customer order) → Order Verification; no PO on the sales side. Purchase → Purchase Order → Create PO → Order Verification.
// When creating an advice, party / items / rate can be filled from these records.
export const OrderPage = ({ sub }) => (sub === 'purchase' ? <PurchaseOrderPage /> : <SalesOrderPage />);

/** Orders whose full quantity is completed. This is a read-only page placed below Order Verification. */
export function ClosedOrdersPage({ sub }) {
  const { state } = useStore();
  const [view, setView] = useState(null);
  const [tabKey, setTabKey] = useState('closed');
  const isSales = sub === 'sales';
  const doneOf = (order) => Number(isSales ? order.progress.dispatched : order.progress.received) || 0;
  const withProgress = state.orders
    .filter((order) => order.type === sub && !isRejected(order) && (isSales ? soApproved(order) : !!vendorOf(order)))
    .map((order) => ({ ...order, progress: isSales ? orderProgress(order, state.advices) : poProgress(order, state.advices) }));
  // Closed = the whole ordered quantity is done · Pending = only a part is done so far (its dispatch / receipt report can still be printed)
  const closedList = withProgress.filter((order) => order.progress.status === 'Completed');
  const pendingList = withProgress.filter((order) => order.progress.status !== 'Completed' && doneOf(order) > 0);
  const all = tabKey === 'pending' ? pendingList : closedList;
  const { rows, bar, reset } = useListFilter(all, ORDER_FILTER);
  const selected = view && state.orders.find((order) => order.id === view);
  const noun = isSales ? 'Dispatched' : 'Received';

  return (
    <>
      <PageHead
        title={`${isSales ? 'Sales' : 'Purchase'} · Closed Orders`}
        sub={tabKey === 'pending' ? `Orders of which only a part is ${isSales ? 'dispatched' : 'received'} so far – print the ${isSales ? 'dispatch' : 'receipt'} report of what is done (open View).` : `Orders appear here automatically once their complete ordered quantity is ${isSales ? 'invoiced / dispatched' : 'received in GRN'}.`}
      />
      <Tabs value={tabKey} onChange={(k) => { setTabKey(k); reset(); }} tabs={[{ key: 'closed', label: 'Closed', count: closedList.length }, { key: 'pending', label: 'Pending', count: pendingList.length }]} />
      <div className="card">
        {bar}
        <DataTable
          rows={rows} empty={tabKey === 'pending' ? `No ${isSales ? 'Sales' : 'Purchase'} Order is partly ${isSales ? 'dispatched' : 'received'}.` : `No closed ${isSales ? 'Sales' : 'Purchase'} Orders.`}
          columns={[
            [isSales ? 'SO No.' : 'PO No.', noCell],
            [isSales ? 'Customer' : 'Vendor', (order) => isSales ? order.party : vendorOf(order)],
            ['Material', namesText, 'clip'], ['Size', sizesText, 'clip'],
            ['Ordered Qty', (order) => order.progress.ordered],
            [noun, (order) => isSales ? order.progress.dispatched : order.progress.received],
            ['Pending', (order) => (tabKey === 'pending' ? q3(Math.max(0, Math.round(((Number(order.progress.ordered) || 0) - doneOf(order)) * 1000) / 1000)) : '0')],
            ['Status', () => (tabKey === 'pending' ? <span className="badge amber">Part {isSales ? 'dispatched' : 'received'}</span> : <span className="badge green">Completed</span>)],
            ['', (order) => <ViewBtn onClick={() => setView(order.id)} />, 'acts'],
          ]}
        />
      </div>
      {selected && (isSales
        ? <SalesOrderView o={selected} onClose={() => setView(null)} />
        : <OrderDetail o={selected} onClose={() => setView(null)} />)}
    </>
  );
}

// search / party / date filter of the order lists
const ORDER_FILTER = {
  text: (o) => [o.no, o.party, o.vendor, o.po?.no, o.po?.supplier, o.custRef, o.salesPerson, o.dept, itemsText(o)].join(' '),
  party: (o) => o.party || o.vendor || o.po?.supplier || '', date: (o) => o.date, partyLabel: 'All Parties', placeholder: 'Search order no. / party / material…',
};
const qtyOf = (o) => o.items.reduce((s, i) => s + Number(i.qty || 0), 0);
const itemsText = (o) => o.items.map((i) => `${i.desc} ${i.size}`.trim()).join(', ') || '—';
// item names and their sizes as two separate columns (same order, so row N of one matches row N of the other)
const namesText = (o) => [...new Set(o.items.map((i) => baseName(i.desc)).filter(Boolean))].join(', ') || '—';
const typesText = (o) => o.items.map((i) => i.grade || '—').join(', ') || '—';
const sizesText = (o) => o.items.map((i) => i.size || '—').join(', ') || '—';
// rate of each item, one per item (same order as Material / Size)
const ratesText = (o) => o.items.map((i) => (Number(i.rate) > 0 ? Number(i.rate).toLocaleString('en-IN') : '—')).join(', ') || '—';
const today = () => new Date().toISOString().slice(0, 10);

// Shared list cells / buttons of the order and indent tables
const noCell = (o) => <><b>{o.no}</b><div className="muted">{fmtDate(o.date)}</div>{o.by && <div className="muted">{o.by}</div>}</>;
const ViewBtn = ({ onClick }) => <button className="btn sm" onClick={onClick}><Ico name="view" />View</button>;
const ActionBtn = ({ onClick }) => <button className="btn sm primary" onClick={onClick}><Ico name="action" />Action</button>;
const EditBtn = ({ onClick }) => <button className="btn sm" onClick={onClick}><Ico name="edit" />Edit</button>;
const DeleteBtn = ({ onClick }) => <button className="btn sm danger" onClick={onClick}><Ico name="delete" />Delete</button>;

/** The single printable page for an order's date- and truck-wise dispatch / receipt. */
function DispatchReportButton({ info, state }) {
  const purchase = info.sub === 'purchase';
  const go = async () => {
    try { await printOrderDispatchReport(info, state); } catch (error) { window.alert(`Could not print the ${purchase ? 'receipt' : 'dispatch'} report: ${error?.message || error}`); }
  };
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end', margin: '0 0 10px' }}>
      <button type="button" className="btn sm" onClick={go}><Ico name="print" />Print {purchase ? 'Receipt' : 'Dispatch'} Report</button>
    </div>
  );
}

const Row = ({ k, v }) => (
  <div className="kv"><span>{k}</span><b>{v || '—'}</b></div>
);

// The J/L extra charge is no longer added on the order – it is applied in Invoice & Document Verification (by pipe feet)
const finalRate = (i) => Number(i.rate) || 0;
const emptyLine = { desc: '', size: '', grade: '', qty: '', rate: '' };
// Sales / Purchase order lines start as Regular + MT (the user can change both from the dropdowns)
const orderLine = { ...emptyLine, grade: 'Regular', uom: 'MT' };

// Party suggestions from Master: type 'Purchase' = Suppliers (PO / indent), 'Sales' = Customers (Sales Order).
const names = (state, type) => (state.vendors || []).filter((v) => v.type === type).map((v) => v.name);

/**
 * Editable item rows shared by both forms. `cols` = [key, label, type][]
 * `use` ('sales' | 'purchase') = which Master → Products (Sales / Purchase tab) are offered in the "Product" picker; picking one fills
 * name / size / grade exactly (and the price when the row has a rate), so Inventory can count the line.
 */
function ItemTable({ items, cols, onChange, use, hideAdd, nameOnly, onlyProduct, typeCol, materialOnly = false }) {
  const { state } = useStore();
  const setItem = (i, k, v) => onChange(items.map((it, x) => (x === i ? { ...it, [k]: v } : it)));
  const uoms = state.uoms || [];
  // onlyProduct = offer just that one product name (Sales Order: MS PIPE)
  const products = (state.items || []).filter((x) => x.active && x.use === use && (!onlyProduct || String(x.name).toLowerCase().split(' ').join('') === onlyProduct));
  const hasRate = cols.some(([k]) => k === 'rate');
  const pick = (i, id) => {
    const m = products.find((x) => x.id === id);
    if (m) onChange(items.map((it, x) => (x === i ? { ...it, desc: m.name, size: m.size, grade: typeCol ? (it.grade || m.grade || 'Regular') : m.grade, uom: typeCol ? (it.uom || 'MT') : m.uom, ...(hasRate && !it.rate && m.rate ? { rate: m.rate } : {}) } : it)));
  };
  // A direct Purchase Order only chooses the material. Width / thickness are selected
  // later on its Unloading Advice, so strip a trailing range from its picker label.
  const materialName = (name) => String(name || '').trim()
    .replace(/\s+\d+\s*-\s*\d+(?:\s*[x*]\s*\d+(?:\.\d+)?)?$/i, '');
  const displayName = (m) => (materialOnly ? materialName(m.name) : m.name);
  // The product list shows each name once; the Size list then offers only the sizes of the chosen product.
  const productNames = [...new Set(products.map(displayName))];
  const variantsOf = (name) => products.filter((m) => displayName(m) === name);
  // Keep the compact product label, but let its picker find the product from
  // any of its sizes as well (for example, searching 50*25).
  const productSearchText = (name) => [name, ...variantsOf(name).map((m) => m.size)].filter(Boolean).join(' ');
  // a row without Type / Unit (new row, or an older order) starts as Regular and MT
  useEffect(() => {
    if (typeCol && items.some((it) => !it.grade || !it.uom)) onChange(items.map((it) => ({ ...it, grade: it.grade || 'Regular', uom: it.uom || 'MT' })));
    else if (use === 'purchase' && items.some((it) => !it.uom)) onChange(items.map((it) => ({ ...it, uom: it.uom || 'MT' })));
  }, [typeCol, use, items]); // eslint-disable-line react-hooks/exhaustive-deps
  const defaultUom = (it) => products.find((m) => lineIsItem(it, m))?.uom || products.find((m) => m.name === it.desc)?.uom || '';
  const pickName = (i, name) => {
    const v = variantsOf(name);
    if (v.length === 1 && !nameOnly) return pick(i, v[0].id);
    onChange(items.map((it, x) => (x === i ? { ...it, desc: name, size: '', grade: typeCol ? (it.grade || 'Regular') : '', uom: typeCol || use === 'purchase' ? (it.uom || 'MT') : (v[0]?.uom || it.uom) } : it)));
    return undefined; // nameOnly (Sales Order): just the product – the size and type are chosen on the Loading Advice
  };
  return (
    <>
      <table className="tbl mini">
        <thead><tr><th style={typeCol ? { width: '28%' } : undefined}>Product *</th>{cols.map(([k, label]) => <th key={k} style={typeCol ? { width: '15%' } : undefined}>{label}</th>)}{typeCol && <th style={{ width: '16%' }}>Type *</th>}{typeCol && <th>Final Rate (₹/MT)</th>}{use === 'sales' && !nameOnly && <th>Type</th>}<th style={typeCol ? { width: '12%', minWidth: 110 } : undefined}>Unit</th><th /></tr></thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={i}>
              <td>
                <Select
                  value={productNames.includes(it.desc) ? it.desc : ''}
                  onChange={(e) => pickName(i, e.target.value)}
                >
                  <option value="">{products.length ? '— Pick product —' : '— No products —'}</option>
                  {productNames.map((n) => <option key={n} value={n} data-search={productSearchText(n)}>{n}</option>)}
                </Select>
              </td>
              {cols.map(([k, , type]) => {
                const v = k === 'size' ? variantsOf(it.desc) : [];
                if (v.length > 0) {
                  return (
                    <td key={k}>
                      <Select value={v.find((m) => lineIsItem(it, m))?.id || ''} onChange={(e) => pick(i, e.target.value)}>
                        <option value="">— Pick size —</option>
                        {v.map((m) => <option key={m.id} value={m.id}>{[m.size, m.grade].filter(Boolean).join(' · ') || '—'}</option>)}
                      </Select>
                    </td>
                  );
                }
                return <td key={k}><input type={type || 'text'} value={it[k]} onChange={(e) => setItem(i, k, e.target.value)} /></td>;
              })}
              {typeCol && (
                <td>
                  <Select value={it.grade || 'Regular'} onChange={(e) => setItem(i, 'grade', e.target.value)}>
                    <option value="">— Type —</option>
                    <option value="Regular">Regular</option>
                    <option value="J/L">J/L</option>
                  </Select>
                </td>
              )}
              {typeCol && <td><b>{Number(it.rate) > 0 ? finalRate(it).toLocaleString('en-IN') : '—'}</b></td>}
              {use === 'sales' && !nameOnly && <td><b>{it.grade || '—'}</b></td>}
              <td>
                {(() => {
                  // Product UOM is the initial selection; the user may choose any unit maintained in Master → UOM.
                  const value = it.uom || (typeCol || use === 'purchase' ? 'MT' : defaultUom(it));
                  const isLegacyUom = value && !uoms.some((u) => u.abbr === value);
                  return (
                    <Select value={value} onChange={(e) => setItem(i, 'uom', e.target.value)}>
                      <option value="">— Select unit —</option>
                      {isLegacyUom && <option value={value}>{value}</option>}
                      {uoms.map((u) => <option key={u.id || u.abbr} value={u.abbr}>{u.abbr}</option>)}
                    </Select>
                  );
                })()}
              </td>
              <td>{items.length > 1 && <button className="icon-btn" onClick={() => onChange(items.filter((_, x) => x !== i))}>✕</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {products.length === 0 && (
        <div className="alert warn">
          No {use === 'sales' ? 'Sales' : 'Purchase'} products yet. Add one in <b>Master → Products ({use === 'sales' ? 'Sales' : 'Purchase'} tab)</b> – products added under the other tab are not listed here.
        </div>
      )}
      {!hideAdd && <button className="btn sm" onClick={() => onChange([...items, { ...emptyLine }])}><Ico name="add" />Add item</button>}
    </>
  );
}

// ─────────────────────────────── CSV import helpers ───────────────────────────────
// Dates may be typed as 2026-11-18, 18-11-2026 or 18/11/2026. Returns 'YYYY-MM-DD', '' when blank, null when not a date.
export const toIsoDate = (v) => {
  const t = String(v || '').trim();
  if (!t) return '';
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
};
const numCell = (v) => { const t = String(v ?? '').replace(/,/g, '').trim(); return t === '' ? '' : Number(t); };

/**
 * Group CSV rows into orders by `refCol`. `head(r)` builds the order fields from its first row,
 * `line(r)` one item line; each returns { data, errors }. Returns { orders, errors } (an order with any error is skipped).
 */
function groupImport(rows, refCol, head, line) {
  const groups = new Map();
  rows.forEach((r, i) => {
    const ref = String(r[refCol] || '').trim() || `#${i + 2}`;
    if (!groups.has(ref)) groups.set(ref, []);
    groups.get(ref).push({ r, rowNo: i + 2 });
  });
  const orders = [];
  const errors = [];
  groups.forEach((list, ref) => {
    const h = head(list[0].r);
    const errs = [...h.errors];
    const items = list.map(({ r, rowNo }) => {
      const l = line(r);
      l.errors.forEach((e) => errs.push(`row ${rowNo}: ${e}`));
      return l.data;
    });
    if (errs.length) errors.push(`${refCol} ${ref} – ${errs.join(', ')}`);
    else orders.push({ ...h.data, items });
  });
  return { orders, errors };
}
const lineErrors = (r) => {
  const e = [];
  if (!String(r.Item || '').trim()) e.push('Item is required');
  const q = numCell(r['Qty']);
  if (!(q > 0)) e.push('Qty must be more than 0');
  return e;
};

const SO_FORMAT = {
  filename: 'sales-orders-format.csv',
  required: ['Order Ref', 'Customer', 'Item', 'Qty'],
  // the same fields as the Create Sales Order form. Order Ref only ties the item lines of one order together (same number = same order).
  headers: ['Order Ref', 'Date', 'Customer', 'Customer PO / Ref', 'PO Value with GST', 'Sales Person', 'Delivery Date', 'Transport Type (EX/FOR)', 'Item', 'Size', 'Qty', 'Rate'],
  sample: [
    ['1', '18-11-2026', 'Shree Steel Traders', 'PO-7781', '1250000', 'Ramesh', '25-11-2026', 'EX', 'MS Square Tube', '40x40x2.0 mm', '10', '61500'],
    ['1', '', '', '', '', '', '', '', 'MS Round Tube', '50 NB', '5', '61500'],
  ],
};
const INDENT_FORMAT = {
  filename: 'purchase-indents-format.csv',
  required: ['Indent Ref', 'Department', 'Required By', 'Item', 'Qty'],
  headers: ['Indent Ref', 'Date', 'Department', 'Required By', 'Priority (Normal/Urgent)', 'Purpose', 'Item', 'Size', 'Unit', 'Qty'],
  sample: [
    ['1', '18-11-2026', 'Production', '25-11-2026', 'Normal', 'Tube mill – next week plan', 'HR Coil', '2.5 mm x 1250 mm', 'MT', '50'],
    ['1', '', '', '', '', '', 'MS Packing Strap', '32 mm', 'Nos', '1'],
  ],
};

// ─────────────────────────────── Sales Order ───────────────────────────────

const ORDER_TONE = { Open: 'gray', 'Partly Planned': 'amber', 'Fully Planned': 'blue', 'Partly Dispatched': 'purple', Completed: 'green' };
// Until approved, a Sales Order shows its approval state; after that, its dispatch progress.
const SO_APPROVAL = { pending: ['Pending Approval', 'amber'], rejected: ['Rejected', 'gray'] };
const soStatus = (o, p) => (isRejected(o) ? ['Rejected', 'red'] : SO_APPROVAL[o.status]) || [p.status, ORDER_TONE[p.status]];
const SoBadge = ({ o, p }) => { const [label, tone] = soStatus(o, p); return <span className={`badge ${tone}`}>{label}</span>; };

// Rejected by the Super Admin in Order Verification: the order disappears from every other page and waits here
// (the creator still sees it, marked Rejected, in the Order list) until the Super Admin approves it again.
function RejectNote({ o }) {
  if (!isRejected(o)) return null;
  const r = o.rejection || {};
  return (
    <div className="alert warn">
      <b>Rejected</b>{r.by ? <> by <b>{r.by}</b> · {fmtDT(r.time)}</> : null}{r.reason ? <> – “{r.reason}”</> : null}
      <div className="muted">Talk to the Super Admin. The order shows in the other pages again only after the Super Admin approves it.</div>
    </div>
  );
}
const RejectedBanner = ({ rows }) => {
  const n = rows.filter(isRejected).length;
  return n ? <div className="alert warn"><b>{n} order{n > 1 ? 's' : ''} rejected by the Super Admin</b> – open the order to see the reason. Discuss with the Super Admin; it comes back everywhere once approved again.</div> : null;
};
function RemarkField({ o, remark, setRemark }) {
  if (o.verified && !isRejected(o)) return null;
  return (
    <div className="form-grid">
      <Field label={isRejected(o) ? 'Remark (optional)' : 'Remark (optional to Verify, required to Reject)'} span={2}>
        <input value={remark} onChange={(e) => setRemark(e.target.value)} placeholder={isRejected(o) ? 'e.g. Discussed with sales – approved' : 'e.g. Rate and quantity checked / reason for rejection'} />
      </Field>
    </div>
  );
}
function DecisionFooter({ o, remark, onClose }) {
  const { updateOrder, user } = useStore();
  const done = (patch) => { updateOrder(o.id, patch); onClose(); };
  const who = () => ({ by: user.name, time: nowISO() });
  if (isRejected(o)) {
    return <button className="btn primary" onClick={() => done({ rejection: null, status: o.status === 'rejected' ? 'approved' : o.status, verified: { ...who(), remark: remark.trim() || 'Approved after rejection' } })}><Ico name="approve" />Approve Again</button>;
  }
  if (o.verified) return null;
  return (
    <>
      <button className="btn danger" disabled={!remark.trim()} title={remark.trim() ? '' : 'Write the reason in Remark first'} onClick={() => done({ rejection: { ...who(), reason: remark.trim() }, verified: null })}>Reject Order</button>
      <button className="btn primary" onClick={() => done({ verified: { ...who(), remark: remark.trim() } })}><Ico name="approve" />Verify Order</button>
    </>
  );
}

// An order whose first Loading / Unloading Advice is made is verified by that – it moves from "To Verify" to "Verified" on its own.
export const autoVerifyPatch = () => ({ verified: { by: 'Auto', time: nowISO(), remark: 'Auto – first advice made' } });
function useAutoVerify(sub) {
  const { state, updateOrder } = useStore();
  useEffect(() => {
    state.orders.filter((o) => o.type === sub && !o.verified && !isRejected(o)).forEach((o) => {
      const ref = sub === 'purchase' ? (o.po?.no || o.no) : o.no;
      if (state.advices.some((x) => x.type === sub && x.adviceDone && !x.arrivalRejected && linkedTo(x, ref))) updateOrder(o.id, autoVerifyPatch());
    });
  }, [state.orders, state.advices, sub]); // eslint-disable-line react-hooks/exhaustive-deps
}

export const OrderApprovalPage = ({ sub }) => (sub === 'purchase' ? <PurchaseVerifyPage /> : <SalesVerifyPage />);

function SalesVerifyPage() {
  const { state, can } = useStore();
  useAutoVerify('sales');
  const tabs = [
    { key: 'pending', label: 'To Verify', match: (o) => !o.verified && !isRejected(o) },
    { key: 'done', label: 'Verified', match: (o) => !!o.verified && !isRejected(o) },
    { key: 'rejected', label: 'Rejected', match: isRejected },
  ];
  const [tabKey, setTabKey] = useState('pending');
  const [view, setView] = useState(null); // { id, act }
  const tab = tabs.find((t) => t.key === tabKey);
  const all = state.orders.filter((o) => o.type === 'sales');
  const { rows, bar, reset } = useListFilter(all.filter(tab.match), ORDER_FILTER);
  const canAct = tabKey !== 'done' && can('sales', 'orderapproval', 'action');
  const sel = view && state.orders.find((o) => o.id === view.id);

  return (
    <>
      <PageHead
        title="Sales · Order Verification"
        sub="The owner looks at each new Sales Order and verifies it. There is no approval step – a Loading Advice can be made as soon as the order is created."
        right={
          <ExportButtons
            title={`Order Verification – ${tab.label}`} filename={`order-verification-${tab.key}`} rows={rows}
            columns={[
              ['SO No.', (o) => o.no], ['Date', (o) => fmtDate(o.date)], ['Customer', (o) => o.party], ['Material', namesText], ['Type', typesText], ['Rate (₹/MT)', ratesText], ['Qty', qtyOf],
              ['Payment Terms', (o) => payTermsText(o)], ['Special Party', (o) => (o.special ? 'Yes' : 'No')],
              ['Created By', (o) => o.by], ['Verified', (o) => (o.verified ? `${o.verified.by} · ${fmtDT(o.verified.time)}` : 'Not yet')],
            ]}
          />
        }
      />
      <Tabs value={tabKey} onChange={(k) => { setTabKey(k); reset(); }} tabs={tabs.map((t) => ({ ...t, count: all.filter(t.match).length }))} />
      <div className="card">
        {bar}
        <DataTable
          rows={rows} empty="No orders found."
          columns={[
            ['SO No.', noCell],
            ['Customer', (o) => <>{o.party}<SpecialTag on={o.special} remark={o.remarks} /></>],
            ['Material', namesText, 'clip'],
            ['Type', typesText, 'clip'],
            ['Rate (₹/MT)', ratesText, 'clip'],
            ['Payment Terms', (o) => payTermsText(o) || '—'],
            ['Qty', (o) => q3(qtyOf(o))], ['Dispatched', (o) => q3(orderStatus(o, state.advices).done)], ['Pending', (o) => q3(orderStatus(o, state.advices).pending)],
            ['Created By', (o) => o.by],
            ['Verified', (o) => (isRejected(o) ? <span className="badge red">Rejected</span> : o.verified ? <span className="badge green">Verified</span> : <span className="badge amber">To verify</span>)],
            ['', (o) => (
              <>
                <ViewBtn onClick={() => setView({ id: o.id, act: false })} />{' '}
                {canAct && <ActionBtn onClick={() => setView({ id: o.id, act: true })} />}
              </>
            ), 'acts'],
          ]}
        />
      </div>
      {sel && <SalesOrderView o={sel} approve={view.act} hidePay onClose={() => setView(null)} />}
    </>
  );
}

// A Sales Order / Indent can be corrected until it is approved (or after a rejection, to resubmit).
const canEditOrder = (o) => (o.type === 'sales' ? !o.closed : o.status === 'pending' || o.status === 'rejected');

function SalesOrderPage() {
  const { state, can, user, createOrders, deleteRow } = useStore();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const editOrder = editing && state.orders.find((o) => o.id === editing);
  const [msg, setMsg] = useState(null);
  const [view, setView] = useState(null);
  const [q, setQ] = useState('');
  const [fCust, setFCust] = useState('');
  const [fNo, setFNo] = useState('');
  const [fFrom, setFFrom] = useState('');
  const [fTo, setFTo] = useState('');
  const allSales = state.orders.filter((o) => o.type === 'sales');
  const rows = allSales.filter((o) =>
    (!q || [o.no, o.party, o.custRef, o.salesPerson, itemsText(o)].join(' ').toLowerCase().includes(q.toLowerCase()))
    && (!fCust || o.party === fCust) && (!fNo || String(o.no) === fNo)
    && (!fFrom || String(o.date || '').slice(0, 10) >= fFrom) && (!fTo || String(o.date || '').slice(0, 10) <= fTo)
  );
  const sel = view && state.orders.find((o) => o.id === view);
  const prog = rows.map((o) => ({ o, p: orderProgress(o, state.advices) }));
  const live = prog.filter(({ o }) => !isRejected(o));
  const mt = (n) => Number(n.toFixed(3)).toLocaleString('en-IN');
  const kpis = [
    ['Total Orders', rows.length, 'blue', 'order'],
    ['Total Qty', mt(live.reduce((t, x) => t + x.p.ordered, 0)), 'blue', 'stock'],
    ['Total Dispatch', mt(live.reduce((t, x) => t + x.p.dispatched, 0)), 'green', 'gateout'],
    ['Total Cancel', rows.filter(isRejected).length, 'red', 'delete'],
    ['Total Delivered', prog.filter((x) => x.p.status === 'Completed' && !isRejected(x.o)).length, 'green', 'clearance'],
    // orders without qty (AutoRocket) cannot have a pending qty – they are left out here
    ['Pending Delivery', mt(live.filter((x) => !x.p.openQty && x.p.status !== 'Completed').reduce((t, x) => t + Math.max(0, x.p.ordered - x.p.dispatched), 0)), 'amber', 'loading'],
  ];
  const custOpts = [...new Set(allSales.map((o) => o.party).filter(Boolean))].sort();

  return (
    <>
      <RejectedBanner rows={allSales} />
      <PageHead
        title="Sales · Order"
        sub="Enter the customer order here. When creating a Loading Advice, select this Sales Order to fill in party, items and rate automatically."
        right={
          <>
            {can('sales', 'order', 'create') && (
              <>
                <ImportButtons format={SO_FORMAT} sources={[
                  { key: 'own', label: 'Our Sales Order format', hint: 'The file made from Import → Download Format (with Item, Size, Qty, Rate).', required: SO_FORMAT.required },
                  {
                    key: 'autorocket', label: 'AutoRocket – Lead To Order (Order Received)',
                    hint: 'Excel (.xlsx) or CSV export of AutoRocket → Lead To Order (Leads or Order Received). Only “Order Received” leads are imported. Lead No, company, contact, phone, sales person, products and notes are filled; anything not in the file shows “—”.',
                    required: [],
                    detect: (headers) => Object.keys(autoRocketColumns(headers)).length >= 2,
                    // what will be imported, in the same columns as the Sales Order table
                    preview: (rows, fileName) => {
                      const { orders, errors, skipped, notReceived, cols } = parseAutoRocket(rows, state.orders, user.name);
                      const dash = <span className="muted">—</span>;
                      return (
                        <>
                          <p className="muted" style={{ marginTop: 0 }}>
                            {fileName}: <b>{orders.length}</b> order(s) will be created (they go to Order Approval)
                            {notReceived.length > 0 && <> · {notReceived.length} lead(s) left out (status not “Order Received”)</>}
                            {skipped.length > 0 && <> · {skipped.length} already imported</>}
                            {errors.length > 0 && <> · <span className="tone-amber">{errors.length} with no customer name</span></>}
                          </p>
                          {!cols.company && <div className="alert warn">No Company / Customer column in this file – nothing can be imported.</div>}
                          {orders.length > 0 && (
                            <div style={{ overflowX: 'auto' }}>
                              <table className="tbl mini">
                                <thead><tr><th>SO No.</th><th>Customer</th><th>Material</th><th>Size</th><th>Order Qty</th><th>Advice Qty</th><th>Dispatched</th><th>Delivery By</th><th>Status</th></tr></thead>
                                <tbody>
                                  {orders.map((o) => (
                                    <tr key={o.enquiryNo || o.party}>
                                      <td><span className="muted">New</span><div><span className="src-tag">AutoRocket{o.enquiryNo ? ` · ${o.enquiryNo}` : ''}</span></div></td>
                                      <td>{o.party}</td>
                                      <td>{o.items.length ? o.items.map((i) => i.desc).join(', ') : dash}</td>
                                      <td>{o.items.some((i) => i.size) ? o.items.map((i) => i.size || '—').join(', ') : dash}</td>
                                      <td>{o.items.length ? o.items.reduce((s, i) => s + i.qty, 0) : dash}</td>
                                      <td>0</td><td>0</td>
                                      <td>{o.deliveryDate ? fmtDate(o.deliveryDate) : dash}</td>
                                      <td><span className="badge amber">Pending Approval</span></td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </>
                      );
                    },
                    onImport: (rows) => {
                      const { orders, errors, skipped, notReceived, cols } = parseAutoRocket(rows, state.orders, user.name);
                      if (!Object.keys(cols).length || !cols.company) {
                        const heads = Object.keys(rows[0] || {}).filter(Boolean);
                        setMsg({
                          tone: 'warn',
                          text: `${cols.company ? '' : 'No company / customer column found. '}AutoRocket columns expected: Enquiry No, PO Number, Sales Person Name, Company Details, Quotation No, Quotation Value, Closed On. `
                            + `Columns in this file: ${heads.length ? heads.slice(0, 20).join(', ') : '(none)'}${heads.length > 20 ? '…' : ''}. Send this message to get these column names added.`,
                        });
                        return;
                      }
                      if (orders.length) createOrders('sales', orders);
                      const parts = [
                        `${orders.length} Sales Order(s) imported from AutoRocket – they are in Order Approval.`,
                        notReceived.length && `${notReceived.length} lead(s) left out – status is not “Order Received”.`,
                        skipped.length && `${skipped.length} skipped (already imported): ${skipped.slice(0, 5).join(', ')}${skipped.length > 5 ? '…' : ''}.`,
                        errors.length && `${errors.length} not imported: ${errors.slice(0, 3).join('; ')}${errors.length > 3 ? '…' : ''}.`,
                        `Columns read: ${Object.values(cols).join(', ')}.`,
                      ].filter(Boolean);
                      setMsg({ tone: errors.length ? 'warn' : 'ok', text: parts.join(' ') });
                    },
                  },
                ]} onImport={(rows) => {
                  const { orders, errors } = groupImport(rows, 'Order Ref', (r) => {
                    const e = [];
                    const date = toIsoDate(r.Date);
                    const delivery = toIsoDate(r['Delivery Date']);
                    if (date === null) e.push('Date is not a valid date');
                    if (delivery === null) e.push('Delivery Date is not a valid date');
                    if (!String(r.Customer || '').trim()) e.push('Customer is required');
                    const ft = String(r['Transport Type (EX/FOR)'] || '').trim().toLowerCase();
                    if (ft && !['ex', 'for'].includes(ft)) e.push('Transport Type must be EX or FOR');
                    const party = String(r.Customer || '').trim();
                    return {
                      errors: e,
                      data: {
                        date: date || today(), party, acName: '', custRef: String(r['Customer PO / Ref'] || '').trim(), poValue: Number(numCell(r['PO Value with GST'])) || 0,
                        salesPerson: String(r['Sales Person'] || '').trim() || user.name,
                        billingInfo: { party, address: '', gst: '' },
                        shipTo: '', freightTerms: ft || 'for', deliveryDate: delivery || '',
                        paymentTerms: '', remarks: '', by: user.name, status: 'pending',
                      },
                    };
                  }, (r) => ({
                    errors: lineErrors(r),
                    data: { desc: String(r.Item || '').trim(), size: String(r.Size || '').trim(), grade: '', qty: Number(numCell(r['Qty'])) || 0, rate: Number(numCell(r.Rate)) || 0 },
                  }));
                  if (orders.length) createOrders('sales', orders);
                  setMsg(importMessage(orders.length, errors, 'Sales Order'));
                }} />
              </>
            )}
            <ExportButtons
              title="Sales Orders" filename="sales-orders" rows={rows}
              columns={[
                ['SO No.', (o) => o.no], ['Date', (o) => fmtDate(o.date)], ['Customer', (o) => o.party], ['Material', namesText], ['Size', sizesText], ['Rate (₹/MT)', ratesText],
                ['Order Qty', (o) => orderProgress(o, state.advices).ordered], ['Advice Qty', (o) => orderProgress(o, state.advices).planned],
                ['Dispatched', (o) => orderProgress(o, state.advices).dispatched], ['Delivery Date', (o) => fmtDate(o.deliveryDate)],
                ['Customer PO / Ref', (o) => o.custRef], ['Sales Person', (o) => o.salesPerson], ['Status', (o) => soStatus(o, orderProgress(o, state.advices))[0]],
                ['Source', (o) => (o.source === 'autorocket' ? 'AutoRocket' : 'Manual / CSV')], ['Enquiry No', (o) => o.enquiryNo || ''], ['Quotation No', (o) => o.quotationNo || ''],
              ]}
            />
            {can('sales', 'order', 'create') && <button className="btn primary" onClick={() => setCreating(true)}><Ico name="add" />Add New Order</button>}
          </>
        }
      />
      <ImportMsg msg={msg} clear={() => setMsg(null)} />
      <div className="inv-kpis so-kpis">
        {kpis.map(([label, value, tone, icon]) => (
          <div key={label} className={`inv-kpi ${tone}`}>
            <div><span>{label}</span><b>{value}</b></div>
            <i><Ico name={icon} /></i>
          </div>
        ))}
      </div>
      <div className="card">
        <div className="toolbar so-filters">
          <input placeholder="Search by SO number, PO ref, customer, item…" value={q} onChange={(e) => setQ(e.target.value)} />
          <Select value={fCust} onChange={(e) => setFCust(e.target.value)}><option value="">All Customers</option>{custOpts.map((c) => <option key={c} value={c}>{c}</option>)}</Select>
          <Select value={fNo} onChange={(e) => setFNo(e.target.value)}><option value="">All Order Nos</option>{allSales.map((o) => <option key={o.id} value={String(o.no)}>{o.no}</option>)}</Select>
          <label className="lf-date"><span>From</span><input type="date" value={fFrom} onChange={(e) => setFFrom(e.target.value)} /></label>
          <label className="lf-date"><span>To</span><input type="date" value={fTo} onChange={(e) => setFTo(e.target.value)} /></label>
        </div>
        <DataTable
          rows={rows.map((o) => ({ ...o, p: orderProgress(o, state.advices) }))} empty="No Sales Orders found."
          columns={[
            ['SO No.', (o) => <>{noCell(o)}{o.source === 'autorocket' && <span className="src-tag" title="Imported from AutoRocket">AutoRocket{o.enquiryNo ? ` · ${o.enquiryNo}` : ''}</span>}</>],
            ['Customer', (o) => <>{o.party}<SpecialTag on={o.special} remark={o.remarks} /></>],
            ['Material', namesText, 'clip'],
            ['Type', typesText, 'clip'],
            ['Rate (₹/MT)', ratesText, 'clip'],
            ['Payment Terms', (o) => payTermsText(o) || '—'],
            ['Order Qty', (o) => (o.p.openQty ? '—' : `${o.p.ordered}`)],
            ['Advice Qty', (o) => `${o.p.planned}`],
            ['Dispatched', (o) => `${o.p.dispatched}`],
            ['Pending', (o) => `${Math.max(0, Math.round((o.p.ordered - o.p.dispatched) * 100) / 100)}`],
            ['Delivery By', (o) => fmtDate(o.deliveryDate) || '—'],
            ['Status', (o) => <SoBadge o={o} p={o.p} />],
            ['', (o) => (
              <>
                <ViewBtn onClick={() => setView(o.id)} />
                {/* Edit + Delete (Delete only while no Loading Advice is made on the order) */}
                {canEditOrder(o) && can('sales', 'order', 'create') && <EditBtn onClick={() => setEditing(o.id)} />}
                {!o.p.planned && !o.closed && can('sales', 'order', 'action')
                  && <DeleteBtn onClick={() => { if (window.confirm(`Delete Sales Order ${o.no}? This cannot be undone.`)) deleteRow('orders', o.id); }} />}
              </>
            ), 'acts'],
          ]}
        />
      </div>
      {sel && <SalesOrderView o={sel} onClose={() => setView(null)} />}
      {creating && <SalesOrderForm onClose={() => setCreating(false)} />}
      {editOrder && <SalesOrderForm order={editOrder} onClose={() => setEditing(null)} />}
    </>
  );
}

/** `approve` = show Approve / Reject (Order Approval page, pending order). */
function SalesOrderView({ o, onClose, approve, hidePay }) {
  const { state, updateOrder, user, can } = useStore();
  const [remark, setRemark] = useState('');
  const [closing, setClosing] = useState(false); // "Close Order" reason box open
  const [closeNote, setCloseNote] = useState('');
  const canClose = !approve && soApproved(o) && can('sales', 'order', 'create');
  const p = orderProgress(o, state.advices);
  const orderInfo = orderStatus(o, state.advices);
  const approving = approve && (!o.verified || isRejected(o)); // "approve" mode = the owner's Verify / Reject buttons
  return (
    <Modal title={`${o.no} – Sales Order`} wide onClose={onClose}
      footer={approving ? (
        <DecisionFooter o={o} remark={remark} onClose={onClose} />
      ) : canClose ? (
        o.closed
          ? <button className="btn" onClick={() => { updateOrder(o.id, { closed: null }); onClose(); }}>Reopen Order</button>
          : closing
            ? <><button className="btn" onClick={() => setClosing(false)}>Cancel</button>
                <button className="btn primary" onClick={() => { updateOrder(o.id, { closed: { by: user.name, time: nowISO(), note: closeNote.trim() } }); onClose(); }}><Ico name="approve" />Confirm – Close Order</button></>
            : <button className="btn" onClick={() => setClosing(true)}><Ico name="approve" />Close Order</button>
      ) : null}>
      <RejectNote o={o} />
      <OrderBox info={orderInfo} />
      <DispatchReportButton info={orderInfo} state={state} />
      <div className="grid2">
        <Row k="Order Date" v={fmtDate(o.date)} />
        <Row k="Customer" v={<>{o.party}<SpecialTag on={o.special} remark={o.remarks} /></>} />
        <Row k="Customer PO / Ref" v={o.custRef} />
        {o.poFile && <Row k="PO File" v={<a href={o.poFile.data} download={o.poFile.name}>{o.poFile.name}</a>} />}
        <Row k="Sales Person" v={o.salesPerson} />
        <Row k="Billing Party" v={o.billingInfo.party} />
        <Row k="GST No." v={o.billingInfo.gst} />
        <Row k="Billing Address" v={o.billingInfo.address} />
        <Row k="Ship To / Destination" v={o.shipTo} />
        <Row k="Freight Terms" v={termsText('sales', o.freightTerms)} />
        <Row k="Delivery By" v={fmtDate(o.deliveryDate)} />
        <Row k="Payment Terms" v={payTermsText(o)} />
        {o.special && <Row k="Special Party" v={<SpecialTag on remark={o.remarks} />} />}
        <Row k="Created By" v={o.by} />
      </div>
      {o.verified && <div className="alert ok">Verified by <b>{o.verified.by}</b> · {fmtDT(o.verified.time)}{o.verified.remark ? ` – “${o.verified.remark}”` : ''}</div>}
      {o.source === 'autorocket' && (
        <>
          <h4>From AutoRocket – Lead To Order</h4>
          <div className="grid2">
            <Row k="Lead / Enquiry No" v={o.enquiryNo} />
            <Row k="Quotation No" v={o.quotationNo} />
            <Row k="Order received on" v={fmtDate(o.date)} />
            <Row k="Contact Person" v={o.contact?.name} />
            <Row k="Phone" v={o.contact?.phone} />
            <Row k="Lead Type" v={o.leadType} />
            <Row k="Lead Source" v={o.leadSource} />
          </div>
        </>
      )}
      {o.closed && (
        <div className="alert ok">Order closed by <b>{o.closed.by}</b> · {fmtDT(o.closed.time)}{o.closed.note ? ` – “${o.closed.note}”` : ''}</div>
      )}
      {closing && !o.closed && (
        <div className="action-box">
          <b>Close this order?</b>
          <p className="muted" style={{ margin: '4px 0 8px' }}>It will show as Completed and stop waiting in Loading Advice Pending. Trucks already on the way are not affected. It can be reopened later.</p>
          <Field label="Reason / note (optional)"><input value={closeNote} onChange={(e) => setCloseNote(e.target.value)} placeholder="e.g. Customer order fully dispatched" autoFocus /></Field>
        </div>
      )}
      <h4>Items</h4>
      {o.items.length === 0 ? (
        <div className="alert info">
          No material on this order{o.source === 'autorocket' ? ' – AutoRocket does not send it' : ''}. Items and qty are entered on each Loading Advice
          {p.planned > 0 && <> · so far <b>{p.planned}</b> planned, <b>{p.dispatched}</b> dispatched</>}. Close the order when the customer's order is complete.
        </div>
      ) : (
        <table className="tbl mini">
          <thead><tr><th>Item</th><th>Size</th><th>Unit</th><th>Qty</th><th>Rate (₹/MT)</th></tr></thead>
          <tbody>
            {o.items.map((i, x) => (
              <tr key={x}><td>{baseName(i.desc)}</td><td>{i.size}</td><td>{i.uom || unitOf(state.items, i)}</td><td>{q3(i.qty)}</td><td>{Number(i.rate) > 0 ? Number(i.rate).toLocaleString('en-IN') : '—'}</td></tr>
            ))}
            <tr><td colSpan={3}><b>Total</b></td><td><b>{q3(qtyOf(o))}</b></td><td /></tr>
          </tbody>
        </table>
      )}
      {o.remarks && <div className="notes"><p><b>Remarks:</b> {o.remarks}</p></div>}
      {o.approval && (
        <div className={`alert ${o.status === 'rejected' ? 'warn' : 'ok'}`}>
          {o.status === 'rejected' ? 'Rejected' : 'Approved'} by <b>{o.approval.by}</b> · {fmtDT(o.approval.time)}{o.approval.remark ? ` – “${o.approval.remark}”` : ''}
        </div>
      )}
      {approving && <RemarkField o={o} remark={remark} setRemark={setRemark} />}
      <h4>Advices against this order</h4>
      {p.advices.length === 0 ? <Empty text="No Loading Advice created yet." /> : (
        <table className="tbl mini">
          <thead>{hidePay
            ? <tr><th>Advice</th><th>Truck</th><th>Where it is now</th><th>Invoice</th><th>Rate (₹/MT)</th><th>Invoice Total</th></tr>
            : <tr><th>Advice</th><th>Truck</th><th>Plan</th><th>Gate-Out</th></tr>}</thead>
          <tbody>
            {p.advices.map((a) => (
              hidePay ? (
                <tr key={a.id}>
                  <td>{a.no}</td><td>{a.transport.vehicle}</td><td><Badge a={a} /></td>
                  <td>{a.billing?.invoiceNo || <span className="muted">Not billed yet</span>}</td>
                  <td>{a.billing ? Number(a.billing.rate || 0).toLocaleString('en-IN') : '—'}</td>
                  <td>{a.billing ? inr(a.billing.total) : '—'}</td>
                </tr>
              ) : <tr key={a.id}><td>{a.no}</td><td>{a.transport.vehicle}</td><td>{a.items.reduce((s, i) => s + Number(i.planQty || 0), 0)}</td><td>{a.gateOut ? fmtDT(a.gateOut.time) : 'Pending'}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      {hidePay && p.advices.some((a) => a.items.some((i) => i.desc)) && (
        <>
          <h4>Product, size and type chosen on the advices</h4>
          <table className="tbl mini">
            <thead><tr><th>Advice</th><th>Product</th><th>Size</th><th>Type</th><th>Planned</th></tr></thead>
            <tbody>
              {p.advices.flatMap((a) => a.items.filter((i) => i.desc).map((i, x) => (
                <tr key={a.id + x}><td>{a.no}</td><td>{baseName(i.desc)}</td><td>{i.size || '—'}</td><td>{i.grade || '—'}</td><td>{i.planQty || '—'}</td></tr>
              )))}
            </tbody>
          </table>
        </>
      )}
      {hidePay && p.advices.map((a) => <div key={a.id}><h4>{a.no} – stage by stage</h4><Timeline a={a} renderPhoto={(value, path) => <MediaViewer value={value} advice={a} path={path} title="Slip photo" thumbnail style={{ maxHeight: 70 }} />} /></div>)}
    </Modal>
  );
}

/** `order` given = edit that order (allowed while pending / rejected; saving sends it back for approval). */
function SalesOrderForm({ onClose, order }) {
  const { createOrder, updateOrder, requestVendor, user, state } = useStore();
  // a new line starts with MS PIPE (when it is in Master → Products); the size and type are chosen later, on the Loading Advice
  const msPipe = (state.items || []).find((x) => x.active && x.use === 'sales' && String(x.name).toLowerCase().split(' ').join('') === 'mspipe');
  const newLine = () => ({ ...orderLine, desc: msPipe?.name || '' });
  const [f, setF] = useState(() => order
    ? {
        date: order.date || today(), party: order.party || '', acName: order.acName || '', custRef: order.custRef || '', salesPerson: order.salesPerson || '',
        billingInfo: { party: '', address: '', gst: '', ...order.billingInfo }, shipTo: order.shipTo || '',
        items: order.items.map((i) => ({ ...orderLine, ...i, grade: i.grade || 'Regular', uom: i.uom || 'MT', qty: String(i.qty ?? ''), rate: String(i.baseRate ?? i.rate ?? '') })),
        freightTerms: order.freightTerms || 'for', deliveryDate: order.deliveryDate || '', paymentTerms: order.paymentTerms || '', payTerms: order.payTerms || '', payDays: String(order.payDays ?? ''), advanceAmt: String(order.advanceAmt ?? (order.payTerms === 'advance' ? String(order.paymentTerms || '').replace(/[^0-9]/g, '') : '')), special: !!order.special, remarks: order.remarks || '',
        poValue: String(order.poValue ?? ''), poFile: order.poFile || null,
      }
    : {
        date: today(), party: '', acName: '', custRef: '', salesPerson: user.name,
        billingInfo: { party: '', address: '', gst: '' }, shipTo: '',
        items: [newLine()], freightTerms: 'for', deliveryDate: '', paymentTerms: '', payTerms: '', payDays: '', advanceAmt: '', special: false, remarks: '', poValue: '', poFile: null,
      });
  const [addingCust, setAddingCust] = useState(false);
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const nest = (k, v) => setF((s) => ({ ...s, billingInfo: { ...s.billingInfo, [k]: v } }));
  // picking a customer from Master → Vendors fills the billing / delivery details it already has (never over what was typed)
  const pickCustomer = (name) => setF((s) => {
    const v = (state.vendors || []).find((x) => x.type === 'Sales' && x.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (!v) return { ...s, party: name };
    return { ...s, party: name, shipTo: s.shipTo || v.address || '', billingInfo: { ...s.billingInfo, gst: s.billingInfo.gst || v.gst || '', address: s.billingInfo.address || v.address || '' } };
  });
  const valid = f.party && f.date && f.payTerms && (f.payTerms !== 'custom' || Number(f.payDays) > 0) && (f.payTerms !== 'advance' || Number(f.advanceAmt) > 0) && f.items.every((i) => i.desc && i.grade && Number(i.qty) > 0 && Number(i.rate) > 0);

  const save = () => {
    const data = {
      ...f, poValue: Number(f.poValue) || 0, payDays: f.payTerms === 'custom' ? Number(f.payDays) || 0 : '', advanceAmt: f.payTerms === 'advance' ? Number(f.advanceAmt) || 0 : '',
      paymentTerms: payTermsText({ payTerms: f.payTerms, payDays: f.payDays, advanceAmt: f.advanceAmt, paymentTerms: f.payTerms || !(order && !order.payTerms) ? '' : f.paymentTerms }),
      billingInfo: { ...f.billingInfo, party: f.billingInfo.party || f.party },
      items: f.items.map((i) => ({ ...i, qty: Number(i.qty) || 0, baseRate: Number(i.rate) || 0, rate: finalRate(i) })),
    };
    if (order) updateOrder(order.id, { ...data, editedBy: user.name, editedAt: new Date().toISOString() });
    else createOrder('sales', { ...data, by: user.name, status: 'approved', verified: null }); // no approval step – the owner verifies it afterwards
    requestVendor('Sales', data.party, 'sales');
    onClose();
  };
  const I = (label, value, onChange, props = {}, span = 1) => (
    <Field label={label} span={span}>{props.options ? <Combo value={value} onChange={onChange} {...props} /> : <input value={value} onChange={(e) => onChange(e.target.value)} {...props} />}</Field>
  );

  const Step = ({ n, title, right }) => (
    <div className="so-step"><span className={`so-n n${n}`}>{n}</span><h4>{title}</h4>{right}</div>
  );
  const custNames = names(state, 'Sales');
  const people = [...new Set([user.name, ...(state.users || []).map((u) => u.name)].filter(Boolean))];

  return (
    <Modal className="so-modal" title={order ? `Edit Sales Order – ${order.no}` : 'Create New Order'} wide onClose={onClose}
      sub={order ? 'Change the order details and save.' : 'Fill in the details to create a new sales order. The SO number is generated on save. Next: Order Verification.'}
      footer={<ModalFooter onClose={onClose} onSave={save} disabled={!valid} label={order ? 'Save Changes' : 'Save Sales Order'} />}>
      <Step n={1} title="Order Details" />
      <div className="form-grid g3">
        {I('Order Date *', f.date, (v) => set('date', v), { type: 'date' })}
        <Field label="Customer *">
          <div className="so-withplus">
            <Combo value={f.party} onChange={pickCustomer} options={custNames} placeholder="Select customer" />
            <button type="button" className="so-plus" title="Add a new customer" onClick={() => setAddingCust(true)}><Ico name="add" /></button>
          </div>
        </Field>
        <PartyCard name={f.party} type="Sales" />
        {I('Sales Person', f.salesPerson, (v) => set('salesPerson', v), { options: people })}
        {I('Customer Requested Delivery Date', f.deliveryDate, (v) => set('deliveryDate', v), { type: 'date' })}
        <Field label="Transport Type">
          <Select value={f.freightTerms} onChange={(e) => set('freightTerms', e.target.value)}>
            <option value="ex">{termsText('sales', 'ex')}</option>
            <option value="for">{termsText('sales', 'for')}</option>
          </Select>
        </Field>
        <Field label="Payment Terms *">
          <Select value={f.payTerms} onChange={(e) => set('payTerms', e.target.value)}>
            <option value="">{!f.payTerms && f.paymentTerms ? f.paymentTerms + ' (old)' : '— Select —'}</option>
            <option value="advance">Advance Payment</option>
            <option value="7">7 Days</option>
            <option value="15">15 Days</option>
            <option value="custom">Custom (enter days)</option>
          </Select>
        </Field>
        {f.payTerms === 'custom' && <Field label="Number of days *"><input type="number" min="1" value={f.payDays} onChange={(e) => set('payDays', e.target.value)} placeholder="e.g. 30" /></Field>}
        {f.payTerms === 'advance' && <Field label="Advance Amount (₹) *"><input type="number" min="1" value={f.advanceAmt} onChange={(e) => set('advanceAmt', e.target.value)} placeholder="e.g. 500000" /></Field>}
        <Field label="Special Party">
          <div style={{ display: 'flex', gap: 22 }}>
            <label className="special-chk"><input type="checkbox" checked={f.special} onChange={() => set('special', true)} /> <b>Yes</b></label>
            <label className="special-chk"><input type="checkbox" checked={!f.special} onChange={() => set('special', false)} /> <b>No</b></label>
          </div>
        </Field>
        <Field label={f.special ? 'Remark (shown with the special-party mark)' : 'Remark'} span={2}><input value={f.remarks} onChange={(e) => set('remarks', e.target.value)} placeholder="Any note about this order / party" /></Field>
      </div>

      <Step n={2} title="Order Items *" right={<button type="button" className="so-add" onClick={() => set('items', [...f.items, newLine()])}><Ico name="add" />Add Item</button>} />
      <ItemTable
        use="sales" hideAdd nameOnly typeCol onlyProduct="mspipe"
        items={f.items}
        onChange={(v) => set('items', v)}
        cols={[['qty', 'Qty *', 'number'], ['rate', 'Rate (₹/MT) *', 'number']]}
      />

      {addingCust && <VendorModal type="Sales" vendor={null} onSaved={(d) => pickCustomer(d.name)} onClose={() => setAddingCust(false)} />}
    </Modal>
  );
}

// ─────────────────────────────── Purchase Indent ───────────────────────────────

const PRIORITIES = ['Normal', 'Urgent'];

function IndentStatus({ o }) {
  const st = INDENT_STATUS[o.status];
  return <span className={`badge ${st.tone}`}>{st.label}</span>;
}

// Purchase paperwork is three pages, one step each (like the truck flow):
//   Purchase Indent (create + list) → Indent Approval → Purchase Order
export const IndentPage = () => (
  <IndentQueue
    title="Purchase Indent" create
    subtitle="The department raises its material request (indent) here. It then moves to Indent Approval, followed by Purchase Order."
  />
);
export const IndentApprovalPage = () => (
  <IndentQueue
    title="Indent Approval" step="indentapproval"
    subtitle="Approve or reject new indents."
    tabs={[
      { key: 'pending', label: 'Pending Approval', statuses: ['pending'], pending: true },
      { key: 'done', label: 'History', statuses: ['approved', 'po', 'rejected'] },
    ]}
  />
);
// Create PO is Purchase only (the Sales menu has no Create PO page).
export const PoPage = () => <CreatePoQueue />;

// ─────────────────────────────── Purchase Order (no indent) ───────────────────────────────
const fyOf = () => { const d = new Date(), y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; return `${String(y).slice(-2)}-${String(y + 1).slice(-2)}`; };
// next PO number: <prefix>/<financial year>/<running no.>, e.g. PO/26-27/0001
const nextPoNo = (orders, prefix) => {
  const head = `${prefix}/${fyOf()}/`;
  const used = orders.map((o) => String(o.po?.no || '')).filter((n) => n.startsWith(head)).map((n) => Number(n.slice(head.length)) || 0);
  return `${head}${String(Math.max(0, ...used) + 1).padStart(4, '0')}`;
};
const vendorOf = (o) => o.po?.supplier || o.vendor || '';

/** PO details: vendor card and items. `verify` = show the owner's Verify button. */
function PoDetail({ o, verify, onClose, title }) {
  const { state } = useStore();
  const [remark, setRemark] = useState('');
  const advices = state.advices.filter((a) => a.type === 'purchase' && o.po?.no && linkedTo(a, o.po.no));
  const orderInfo = orderStatus(o, state.advices);
  return (
    <Modal title={title || `${o.po.no} – Purchase Order`} wide onClose={onClose}
      footer={verify ? <DecisionFooter o={o} remark={remark} onClose={onClose} /> : null}>
      <RejectNote o={o} />
      <OrderBox info={orderInfo} />
      <DispatchReportButton info={orderInfo} state={state} />
      <PartyCard name={o.po.supplier} type="Purchase" style={{ marginBottom: 10 }} />
      <div className="grid2">
        <Row k="PO No." v={o.po.no} /><Row k="Vendor" v={o.po.supplier} />
        <Row k="Date" v={fmtDate(o.date)} /><Row k="Freight Terms" v={termsText('purchase', o.po.freightTerms)} />
        <Row k="Payment Terms" v={isAdvance(o) ? payTermsText(o) || 'Advance Payment' : ''} />
        <Row k="Created By" v={o.po.by || o.by} />
        <Row k="Verified" v={o.verified ? `${o.verified.by} · ${fmtDT(o.verified.time)}${o.verified.remark ? ` – ${o.verified.remark}` : ''}` : 'Not yet'} />
      </div>
      <h4>Items</h4>
      <table className="tbl mini">
        <thead><tr><th>Item</th><th>Unit</th><th>Qty</th><th>Rate (₹/MT)</th></tr></thead>
        <tbody>
          {o.items.map((i, x) => <tr key={x}><td>{baseName(i.desc)}</td><td>{i.uom || unitOf(state.items, i)}</td><td>{q3(i.qty)}</td><td>{Number(i.rate) > 0 ? Number(i.rate).toLocaleString('en-IN') : '—'}</td></tr>)}
          <tr><td colSpan={2}><b>Total</b></td><td><b>{q3(qtyOf(o))}</b></td><td /></tr>
        </tbody>
      </table>
      <h4>Where this order is now</h4>
      {advices.length === 0 ? <Empty text="No Unloading Advice made yet." /> : (
        <table className="tbl mini">
          <thead><tr><th>Advice</th><th>Truck</th><th>Where it is now</th><th>Bill (Accounts)</th><th>Bill Amount</th><th>Payment</th></tr></thead>
          <tbody>
            {advices.map((a) => (
              <tr key={a.id}>
                <td>{a.no}</td><td>{a.transport.vehicle}</td><td><Badge a={a} /></td>
                <td>{a.accounts?.billNo || <span className="muted">Not entered yet</span>}</td>
                <td>{a.accounts ? inr(a.accounts.amount) : '—'}</td>
                <td>{a.accounts ? a.accounts.status : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {advices.map((a) => <div key={a.id}><h4>{a.no} – stage by stage</h4><Timeline a={a} renderPhoto={(value, path) => <MediaViewer value={value} advice={a} path={path} title="Slip photo" thumbnail style={{ maxHeight: 70 }} />} /></div>)}
      {verify && <RemarkField o={o} remark={remark} setRemark={setRemark} />}
    </Modal>
  );
}

function PurchaseOrderForm({ onClose }) {
  const { state, createOrder, requestVendor, user } = useStore();
  const [f, setF] = useState({ date: today(), vendor: '', freightTerms: 'for', advance: false, advanceAmt: '', items: [{ ...emptyLine, uom: 'MT' }] });
  const valid = f.date && f.vendor.trim() && f.items.every((i) => i.desc && Number(i.qty) > 0 && Number(i.rate) > 0) && (!f.advance || Number(f.advanceAmt) > 0);
  const save = () => {
    const items = f.items.map((i) => ({ ...i, qty: Number(i.qty) || 0, rate: Number(i.rate) || 0 }));
    createOrder('purchase', {
      date: f.date, dept: 'Purchase', requiredBy: '', priority: 'Normal', purpose: '', by: user.name, items, status: 'approved', verified: null,
      vendor: f.vendor.trim(), freightTerms: f.freightTerms,
      payTerms: f.advance ? 'advance' : '', advanceAmt: f.advance ? Number(f.advanceAmt) || 0 : '', paymentTerms: f.advance ? payTermsText({ payTerms: 'advance', advanceAmt: f.advanceAmt }) : '',
    });
    requestVendor('Purchase', f.vendor, 'purchase');
    onClose();
  };
  return (
    <Modal title="Create Purchase Order" wide onClose={onClose} footer={<ModalFooter onClose={onClose} onSave={save} disabled={!valid} label="Save Order" />}>
      <p className="muted">After saving, make the PO in <b>Create PO</b>.</p>
      <div className="form-grid">
        <Field label="Vendor *" hint="Pick from Master → Vendors (Purchase)"><Combo options={names(state, 'Purchase')} value={f.vendor} onChange={(v) => setF({ ...f, vendor: v })} placeholder="Select vendor" /></Field>
        <Field label="Purchase Order Date *"><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Freight Terms (EX / FOR)">
          <Select value={f.freightTerms} onChange={(e) => setF({ ...f, freightTerms: e.target.value })}>
            <option value="ex">{termsText('purchase', 'ex')}</option>
            <option value="for">{termsText('purchase', 'for')}</option>
          </Select>
        </Field>
        <Field label="Advance Payment?">
          <div style={{ display: 'flex', gap: 22 }}>
            <label className="special-chk"><input type="checkbox" checked={f.advance} onChange={() => setF({ ...f, advance: true })} /> <b>Yes</b></label>
            <label className="special-chk"><input type="checkbox" checked={!f.advance} onChange={() => setF({ ...f, advance: false, advanceAmt: '' })} /> <b>No</b></label>
          </div>
        </Field>
        {f.advance && <Field label="Advance Amount (₹) *"><input type="number" min="1" value={f.advanceAmt} onChange={(e) => setF({ ...f, advanceAmt: e.target.value })} placeholder="e.g. 500000" /></Field>}
        <PartyCard name={f.vendor} type="Purchase" />
      </div>
      <h4>Material</h4>
      <ItemTable nameOnly materialOnly use="purchase" items={f.items} onChange={(v) => setF({ ...f, items: v })} cols={[['qty', 'Qty *', 'number'], ['rate', 'Rate (₹/MT) *', 'number']]} />
    </Modal>
  );
}

export function PurchaseOrderPage() {
  const { state, can } = useStore();
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState(null);
  const allPo = state.orders.filter((o) => o.type === 'purchase' && vendorOf(o));
  const { rows, bar } = useListFilter(allPo, ORDER_FILTER);
  const sel = view && state.orders.find((o) => o.id === view);
  return (
    <>
      <RejectedBanner rows={allPo} />
      <PageHead
        title="Purchase · Purchase Order" sub="Enter the order for a vendor here. Then make its PO in Create PO (sent to the vendor), and the owner verifies the order."
        right={can('purchase', 'order', 'create') && <button className="btn primary" onClick={() => setCreating(true)}><Ico name="add" />Create Purchase Order</button>}
      />
      <div className="card">
        {bar}
        <DataTable
          rows={rows} empty="No Purchase Order yet."
          columns={[
            ['Order No.', noCell],
            ['Vendor', vendorOf], ['Size', sizesText, 'clip'],
            ['Material', namesText, 'clip'], ['Rate (₹/MT)', ratesText, 'clip'], ['Payment Terms', (o) => (isAdvance(o) ? <AdvanceTag on /> : '—')], ['Qty', (o) => q3(qtyOf(o))], ['Received', (o) => q3(orderStatus(o, state.advices).done)], ['Pending', (o) => q3(orderStatus(o, state.advices).pending)],
            ['PO No.', (o) => o.po?.no || <span className="muted">Not made</span>],
            ['Verified', (o) => (isRejected(o) ? <span className="badge red">Rejected</span> : o.verified ? <span className="badge green">Verified</span> : <span className="badge amber">To verify</span>)],
            ['', (o) => <ViewBtn onClick={() => setView(o.id)} />, 'acts'],
          ]}
        />
      </div>
      {creating && <PurchaseOrderForm onClose={() => setCreating(false)} />}
      {sel && <OrderDetail o={sel} onClose={() => setView(null)} />}
    </>
  );
}

/** A Purchase Order (before / after its PO is made) – read-only. */
function OrderDetail({ o, onClose, verify }) {
  const { state } = useStore();
  const [remark, setRemark] = useState('');
  const orderInfo = orderStatus(o, state.advices);
  return o.po ? <PoDetail o={o} verify={verify} onClose={onClose} /> : (
    <Modal title={`${o.no || 'Purchase Order'} – ${vendorOf(o)}`} wide onClose={onClose} footer={verify ? <DecisionFooter o={o} remark={remark} onClose={onClose} /> : null}>
      <RejectNote o={o} />
      <OrderBox info={orderInfo} />
      <DispatchReportButton info={orderInfo} state={state} />
      <PartyCard name={vendorOf(o)} type="Purchase" style={{ marginBottom: 10 }} />
      <div className="grid2"><Row k="Date" v={fmtDate(o.date)} /><Row k="Freight Terms" v={termsText('purchase', o.freightTerms)} /><Row k="Payment Terms" v={isAdvance(o) ? payTermsText(o) || 'Advance Payment' : ''} /><Row k="Created By" v={o.by} /><Row k="PO" v="Not made yet – see Create PO" /></div>
      <h4>Items</h4>
      <table className="tbl mini">
        <thead><tr><th>Item</th><th>Unit</th><th>Qty</th><th>Rate (₹/MT)</th></tr></thead>
        <tbody>{o.items.map((i, x) => <tr key={x}><td>{baseName(i.desc)}</td><td>{i.uom || unitOf(state.items, i)}</td><td>{q3(i.qty)}</td><td>{Number(i.rate) > 0 ? Number(i.rate).toLocaleString('en-IN') : '—'}</td></tr>)}</tbody>
      </table>
      {verify && <RemarkField o={o} remark={remark} setRemark={setRemark} />}
    </Modal>
  );
}

function PurchaseVerifyPage() {
  const { state, can } = useStore();
  useAutoVerify('purchase');
  const [tabKey, setTabKey] = useState('pending');
  const [view, setView] = useState(null);
  const all = state.orders.filter((o) => o.type === 'purchase' && vendorOf(o));
  const tabs = [
    { key: 'pending', label: 'To Verify', match: (o) => !o.verified && !isRejected(o) },
    { key: 'done', label: 'Verified', match: (o) => !!o.verified && !isRejected(o) },
    { key: 'rejected', label: 'Rejected', match: isRejected },
  ];
  const tab = tabs.find((t) => t.key === tabKey);
  const { rows, bar, reset } = useListFilter(all.filter(tab.match), ORDER_FILTER);
  const sel = view && state.orders.find((o) => o.id === view.id);
  const canAct = tabKey !== 'done' && can('purchase', 'orderapproval', 'action');
  return (
    <>
      <PageHead title="Purchase · Order Verification" sub="The owner / Super Admin checks each Purchase Order and verifies or rejects it. A rejected order is hidden everywhere else and waits in the Rejected tab until it is approved again." />
      <Tabs value={tabKey} onChange={(k) => { setTabKey(k); reset(); }} tabs={tabs.map((t) => ({ ...t, count: all.filter(t.match).length }))} />
      <div className="card">
        {bar}
        <DataTable
          rows={rows} empty="No orders found."
          columns={[
            ['Order No.', noCell], ['PO No.', (o) => o.po?.no || <span className="muted">Not made</span>],
            ['Vendor', vendorOf], ['Size', sizesText, 'clip'],
            ['Material', namesText, 'clip'], ['Rate (₹/MT)', ratesText, 'clip'], ['Payment Terms', (o) => (isAdvance(o) ? <AdvanceTag on /> : '—')], ['Qty', (o) => q3(qtyOf(o))], ['Received', (o) => q3(orderStatus(o, state.advices).done)], ['Pending', (o) => q3(orderStatus(o, state.advices).pending)],
            ['Created By', (o) => o.po?.by || o.by],
            ['', (o) => (<><ViewBtn onClick={() => setView({ id: o.id, verify: false })} />{' '}{canAct && <ActionBtn onClick={() => setView({ id: o.id, verify: true })} />}</>), 'acts'],
          ]}
        />
      </div>
      {sel && <OrderDetail o={sel} verify={view.verify} onClose={() => setView(null)} />}
    </>
  );
}


// ─────────────────────────────── Create PO (Purchase only – Sales has no PO) ───────────────────────────────
// PO Pending → (Generate PO, Save) → PO Created. (Sending the PO on WhatsApp / Email is kept in the whatsapp-email branch.)
const poSent = (o) => !!o.po && (!!o.po.sentAt || o.status === 'po'); // old indent POs were already in use

function CreatePoQueue() {
  const { state, can, updateOrder, user } = useStore();
  const sub = 'purchase';
  const [tabKey, setTabKey] = useState('pending');
  const [view, setView] = useState(null);
  const [preview, setPreview] = useState(null); // order id whose PO PDF is open
  const [form, setForm] = useState(null); // order id whose Generate / Edit PO form is open
  const [draft, setDraft] = useState(null); // unsaved PO from the form, shown in the preview
  const partyOf = vendorOf;
  const vtype = 'Purchase';
  const all = state.orders.filter((o) => o.type === sub && !isRejected(o) && vendorOf(o));
  const tabs = [
    { key: 'pending', label: 'PO Pending', match: (o) => !poSent(o) }, // not generated yet, or generated and not sent yet
    { key: 'done', label: 'PO Created', match: (o) => poSent(o) },
  ];
  const tab = tabs.find((t) => t.key === tabKey);
  const { rows, bar, reset } = useListFilter(all.filter(tab.match), ORDER_FILTER);
  const sel = view && state.orders.find((o) => o.id === view);
  const pv = preview && state.orders.find((o) => o.id === preview);
  const fo = form && state.orders.find((o) => o.id === form);
  const canAct = can(sub, 'po', 'action');
  // Generate PO opens the form (filled from the order); Save creates the PO ("PO Created") – the PDF is downloaded / printed from the PO PDF button
  const savePo = (o, patch) => {
    // the PO carries the email / mobile of the user who made it (their profile) – printed on the PDF
    const po = { ...patch.po, by: patch.po.by || user.name, byEmail: patch.po.byEmail || user.email || '', byMobile: patch.po.byMobile || user.mobile || '' };
    updateOrder(o.id, { ...patch, status: 'po', po: { ...po, sentAt: po.sentAt || nowISO(), sentBy: po.sentBy || user.name } });
  };
  const cols = [
    ['Size', sizesText, 'clip'],
    ['Order No.', noCell], ['PO No.', (o) => o.po?.no || <span className="muted">—</span>], ['Vendor', partyOf],
    ['Material', namesText, 'clip'], ['Rate (₹/MT)', ratesText, 'clip'], ['Qty', (o) => q3(qtyOf(o))], ['Received', (o) => q3(orderStatus(o, state.advices).done)], ['Pending', (o) => q3(orderStatus(o, state.advices).pending)],
    ...(tabKey === 'done' ? [['PO Date', (o) => (o.po?.sentAt ? fmtDT(o.po.sentAt) : fmtDate(o.po?.date) || '—')]] : []),
    ['', (o) => (
      <>
        <ViewBtn onClick={() => setView(o.id)} />{' '}
        {canAct && !o.po && <button className="btn sm primary" onClick={() => setForm(o.id)}><Ico name="action" />Generate PO</button>}
        {canAct && o.po && <button className="btn sm" onClick={() => setForm(o.id)}><Ico name="edit" />Edit PO</button>}
        {o.po && <button className="btn sm" onClick={() => setPreview(o.id)}><Ico name="pdf" />PO PDF</button>}{' '}
      </>
    ), 'acts'],
  ];
  return (
    <>
      <PageHead
        title="Purchase · Create PO"
        sub="Generate the PO of an order. Saving the PO creates it – download or print the PDF from the PO PDF button."
      />
      <Tabs value={tabKey} onChange={(k) => { setTabKey(k); reset(); }} tabs={tabs.map((t) => ({ ...t, count: all.filter(t.match).length }))} />
      <div className="card">{bar}<DataTable rows={rows} empty="No orders found." columns={cols} /></div>
      {sel && (
        <Modal title={`${sel.no || 'Order'} – ${partyOf(sel)}${sel.po ? ` · PO ${sel.po.no}` : ''}`} wide onClose={() => setView(null)}
          footer={canAct && !sel.po ? <button className="btn primary" onClick={() => { setView(null); setForm(sel.id); }}><Ico name="action" />Generate PO</button> : null}>
          <PartyCard name={partyOf(sel)} type={vtype} style={{ marginBottom: 10 }} />
          <table className="tbl mini">
            <thead><tr><th>Item</th><th>Unit</th><th>Qty</th></tr></thead>
            <tbody>{sel.items.map((i, x) => <tr key={x}><td>{baseName(i.desc)}</td><td>{i.uom || unitOf(state.items, i)}</td><td>{q3(i.qty)}</td></tr>)}</tbody>
          </table>
        </Modal>
      )}
      {fo && <PoForm o={fo} onClose={() => setForm(null)} onSave={(patch) => savePo(fo, patch)} onPreview={setDraft} />}
      {draft && <PoPreview o={draft} onClose={() => setDraft(null)} />}
      {pv?.po && <PoPreview o={pv} canEdit={canAct} onClose={() => setPreview(null)} />}
    </>
  );
}

/** A titled section of the PO form (icon, title, small line, optional button on the right). */
const Sec = ({ icon, title, sub: s, right, children }) => (
  <div className="po-sec">
    <div className="po-sec-head">
      <span className="po-sec-ic"><Ico name={icon} /></span>
      <div><b>{title}</b>{s && <small>{s}</small>}</div>
      {right && <div className="po-sec-right">{right}</div>}
    </div>
    {children}
  </div>
);

/**
 * Generate PO / Edit PO form. Everything is filled from the order (party details from Master → Vendors, terms from
 * the PO format, rate / GST from Master → Products) and can be changed before saving.
 * onSave(patch) – patch = { items, po } plus the order fields it changes.
 */
function PoForm({ o, onClose, onSave, onPreview }) {
  const { state, requestVendor, user } = useStore();
  const who = 'Supplier';
  const vtype = 'Purchase';
  const vendors = (state.vendors || []).filter((v) => v.type === vtype);
  const findV = (n) => vendors.find((v) => v.name.trim().toLowerCase() === String(n || '').trim().toLowerCase());
  const addrOf = (v) => (v ? [v.address, v.district, v.state].filter(Boolean).join(', ') : '');
  // the last PO made – our GSTIN / PAN are taken from it for a new PO
  const lastPo = (state.orders || []).filter((x) => x.id !== o.id && x.po?.ourGstin !== undefined)
    .sort((a, b) => String(b.po.time || '').localeCompare(String(a.po.time || '')))[0]?.po;
  const init = () => {
    const p = o.po || {};
    const party = p.supplier || vendorOf(o) || '';
    const v = findV(party);
    const co = companyOf(state.settings);
    const pick = (k, auto) => (p[k] !== undefined && p[k] !== null ? p[k] : auto || '');
    return {
      no: p.no || nextPoNo(state.orders || [], 'PO'),
      date: p.date || String(p.time || '').slice(0, 10) || today(),
      supplier: party,
      address: pick('address', addrOf(v)),
      gstin: pick('gstin', v?.gst),
      email: pick('email', v?.email),
      phone: pick('phone', v?.mobile),
      indentNo: pick('indentNo', o.no),
      indentDate: pick('indentDate', String(o.date || '').slice(0, 10)),
      department: pick('department', deptNameOf(state.departments, user?.dept) || deptNameOf(state.departments, o.dept)), // the department of the logged-in user
      contact: pick('contact', [user?.name, user?.mobile].filter(Boolean).join(' - ')),
      deliveryDate: pick('deliveryDate', o.deliveryDate || o.requiredBy),
      ourGstin: pick('ourGstin', lastPo?.ourGstin ?? co.gstin),
      ourPan: pick('ourPan', lastPo?.ourPan ?? co.pan),
      billTo: pick('billTo', co.address),
      shipTo: pick('shipTo', co.address),
      terms: Array.isArray(p.terms) ? p.terms : [], // extra terms of this PO only
      stdTerms: stdTermsOfPo(o, state.settings).map((g) => ({ heading: g.heading || '', lines: [...(g.lines || [])] })), // the format's terms, editable for this PO
      items: o.items.map((i) => {
        const m = productOf(state.items, i);
        return { ...i, rate: i.rate || (o.items.length === 1 && p.rate) || m?.rate || '', gstPct: i.gstPct ?? m?.gstPct ?? '', hsn: '', disc: '' };
      }),
    };
  };
  const [f, setF] = useState(init);
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  // Contact (our side): the users of the department picked above, as "Name - mobile"
  const people = [...new Map([...(state.userDir || []), ...(state.users || [])].filter((u) => u?.id).map((u) => [u.id, u])).values()];
  const deptId = (state.departments || []).find((d) => d.name === f.department)?.id;
  const contactOf = (u) => [u.name || u.username, u.mobile].filter(Boolean).join(' - ');
  const contacts = f.department
    ? [...new Set(people.filter((u) => u.active !== false && (u.dept === deptId || u.dept === f.department)).map(contactOf).filter(Boolean))].sort((a, b) => a.localeCompare(b))
    : [];
  const setItem = (x, k, v) => setF((s) => ({ ...s, items: s.items.map((i, n) => (n === x ? { ...i, [k]: v } : i)) }));
  const setTerm = (x, v) => setF((s) => ({ ...s, terms: s.terms.map((t, n) => (n === x ? v : t)) }));
  // a new supplier / customer brings their address, GSTIN and email
  const pickParty = (name) => {
    const v = findV(name);
    setF((s) => ({ ...s, supplier: name, ...(v ? { address: addrOf(v), gstin: v.gst || '', email: v.email || '', phone: v.mobile || '' } : {}) }));
  };
  // the uploaded PO format prints its Terms & Conditions from data (they can be changed per PO); the built-in one has none
  const fmt = formatOf(state.settings, 'purchase');
  const hasStdTerms = !!fmt?.html?.includes('{{#term_groups}}');
  const fmtTerms = cleanTerms(fmt?.terms);
  const dupNo = (state.orders || []).some((x) => x.id !== o.id && x.po?.no && x.po.no.trim().toLowerCase() === f.no.trim().toLowerCase());
  const badEmail = f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim());
  const badGst = f.ourGstin.trim() && f.ourGstin.trim().length !== 15;
  const badPan = f.ourPan.trim() && f.ourPan.trim().length !== 10;
  // why Preview / Save / Send are off – shown above the buttons
  const problems = [
    !f.no.trim() && 'Enter the PO Number',
    dupNo && `PO Number “${f.no.trim()}” is already used on another PO – change it`,
    !f.date && 'Enter the PO Date',
    !f.supplier.trim() && `Select the ${who} Name`,
    badEmail && `${who} Email is not valid`,
    badGst && `Our GSTIN must be 15 characters (now ${f.ourGstin.trim().length})`,
    badPan && `Our PAN No. must be 10 characters (now ${f.ourPan.trim().length})`,
    ...f.items.map((i, x) => !(Number(i.qty) > 0) && `Item ${x + 1} (${i.desc || 'item'}): enter a quantity more than 0`),
  ].filter(Boolean);
  const valid = problems.length === 0;
  const lineAmt = (i) => (Number(i.qty) || 0) * (Number(i.rate) || 0) * (1 - Math.min(100, Number(i.disc) || 0) / 100);
  const amount = f.items.reduce((s, i) => s + lineAmt(i), 0);
  const tax = f.items.reduce((s, i) => s + (lineAmt(i) * (Number(i.gstPct) || 0)) / 100, 0);
  // what changes on the PO changes on the order too (vendor, delivery date, qty / rate)
  const orderFields = () => ({ vendor: f.supplier.trim(), deliveryDate: f.deliveryDate, ...(o.requiredBy !== undefined ? { requiredBy: f.deliveryDate } : {}) });
  const patch = () => {
    const p = o.po || {};
    return {
      ...orderFields(),
      items: f.items.map((i) => ({ ...i, qty: Number(i.qty) || 0, rate: Number(i.rate) || 0, gstPct: i.gstPct === '' ? '' : Number(i.gstPct) || 0, hsn: String(i.hsn || '').trim(), disc: Number(i.disc) || 0 })),
      po: {
        ...p, no: f.no.trim(), date: f.date, supplier: f.supplier.trim(), address: f.address.trim(), gstin: f.gstin.trim().toUpperCase(), email: f.email.trim(),
        deliveryDate: f.deliveryDate, billTo: f.billTo.trim(), shipTo: f.shipTo.trim(),
        ourGstin: f.ourGstin.trim().toUpperCase(), ourPan: f.ourPan.trim().toUpperCase(),
        phone: f.phone.trim(), indentNo: f.indentNo.trim(), indentDate: f.indentDate, department: f.department.trim(),
        contact: f.contact.trim(),
        terms: f.terms.map((t) => t.trim()).filter(Boolean), rate: Number(f.items[0]?.rate) || 0,
        // keep this PO's own copy of the standard terms only when they differ from the format (else the format's are used)
        stdTerms: hasStdTerms && (Array.isArray(p.stdTerms) || JSON.stringify(cleanTerms(f.stdTerms)) !== JSON.stringify(fmtTerms)) ? cleanTerms(f.stdTerms) : undefined,
        freightTerms: p.freightTerms || o.freightTerms || 'for', acName: p.acName || '', by: p.by || undefined, time: p.time || nowISO(),
      },
    };
  };
  return (
    <Modal title={o.po ? `Edit PO – ${o.po.no}` : `Generate PO – ${o.no || 'Order'}`} wide className="po-form" onClose={onClose}
      footer={<>
        {!valid && (
          <div className="alert warn po-problems" role="status">
            <b>To Preview / Save / Send, fix:</b>
            <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul>
          </div>
        )}
        <button className="btn" onClick={() => setF(init())} title="Fill everything again from the order"><Ico name="sync" />Reset</button>
        <span style={{ flex: 1 }} />
        <button className="btn" disabled={!valid} onClick={() => onPreview({ ...o, ...patch() })}><Ico name="print" />Preview</button>
        <button className="btn primary" disabled={!valid} onClick={() => { const next = patch(); onSave(next); requestVendor('Purchase', next.po.supplier, 'purchase'); onClose(); }}><Ico name="action" />Save PO</button>
      </>}>
      {o.po?.sentAt && (
        <div className="alert info">This PO was already created on {fmtDT(o.po.sentAt)}. Saving changes the PO <b>and the order</b>.</div>
      )}
      <Sec icon="pdf" title={`PO & ${who.toLowerCase()}`} sub={`PO number, ${who.toLowerCase()} and delivery date`}>
        <div className="po-grid4">
          <Field label="PO Number *" hint={dupNo ? 'This PO number is already used' : ''}><input value={f.no} onChange={(e) => set('no', e.target.value)} /></Field>
          <Field label="PO Date *"><input type="date" value={f.date} onChange={(e) => set('date', e.target.value)} /></Field>
          <Field label={`${who} Name *`}><Combo options={vendors.map((v) => v.name)} value={f.supplier} onChange={pickParty} placeholder={`Select ${who.toLowerCase()}`} /></Field>
          <Field label={`${who} Address`}><input value={f.address} onChange={(e) => set('address', e.target.value)} placeholder={`Enter ${who.toLowerCase()} address`} /></Field>
          <Field label="GSTIN"><input value={f.gstin} maxLength={15} onChange={(e) => set('gstin', e.target.value)} placeholder="Enter GSTIN" /></Field>
          <Field label={`${who} Email`} hint={badEmail ? 'Enter a valid email' : ''}><input type="email" value={f.email} onChange={(e) => set('email', e.target.value)} placeholder={`Enter ${who.toLowerCase()} email`} /></Field>
          <Field label={`${who} Mobile`}><input value={f.phone} onChange={(e) => set('phone', e.target.value)} placeholder="Enter mobile number" /></Field>
          <Field label="Delivery Date"><input type="date" value={f.deliveryDate} onChange={(e) => set('deliveryDate', e.target.value)} /></Field>
        </div>
      </Sec>
      <Sec icon="order" title="Other PO details" sub="Printed where your PO format has them – fill or change as needed">
        <div className="po-grid4">
          <Field label="IND No. (Indent)"><input value={f.indentNo} onChange={(e) => set('indentNo', e.target.value)} /></Field>
          <Field label="IND Date"><input type="date" value={f.indentDate} onChange={(e) => set('indentDate', e.target.value)} /></Field>
          <Field label="Department" hint="Taken from your profile"><input value={f.department} readOnly /></Field>
          <Field label="Contact (our side)" hint={!f.department ? 'Select the Department first' : contacts.length ? '' : 'No user in this department'}>
            <Select value={f.contact} onChange={(e) => set('contact', e.target.value)}>
              <option value="">Select contact</option>
              {f.contact && !contacts.includes(f.contact) && <option value={f.contact}>{f.contact}</option>}
              {contacts.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </Field>
        </div>
      </Sec>
      <Sec icon="vendors" title="Commercial details & addresses" sub="Our GSTIN / PAN, billing and shipping address">
        <div className="po-grid3">
          <div className="po-box">
            <b>Our Commercial Details</b>
            <Field label="Our GSTIN" hint={badGst ? 'GSTIN must be 15 characters' : ''}><input maxLength={15} value={f.ourGstin} onChange={(e) => set('ourGstin', e.target.value)} placeholder="Enter our GSTIN" /></Field>
            <Field label="Our PAN No." hint={badPan ? 'PAN must be 10 characters' : ''}><input maxLength={10} value={f.ourPan} onChange={(e) => set('ourPan', e.target.value)} placeholder="Enter our PAN" /></Field>
          </div>
          <div className="po-box"><b>Billing Address</b><textarea rows={3} value={f.billTo} onChange={(e) => set('billTo', e.target.value)} /></div>
          <div className="po-box"><b>Shipping Address</b><textarea rows={3} value={f.shipTo} onChange={(e) => set('shipTo', e.target.value)} /></div>
        </div>
      </Sec>
      <Sec icon="products" title="Items" sub="Qty from the order, rate and GST % from Master → Products – a change here changes the order too">
        <table className="tbl mini">
          <thead><tr><th>#</th><th>Product</th><th>Qty</th><th>Unit</th><th>Rate (₹/MT)</th><th>GST %</th><th>Amount</th></tr></thead>
          <tbody>
            {f.items.map((i, x) => (
              <tr key={x}>
                <td>{x + 1}</td><td><b>{baseName(i.desc)}</b></td>
                <td><input type="number" min="0" style={{ width: 90 }} value={i.qty} onChange={(e) => setItem(x, 'qty', e.target.value)} /></td>
                <td>{i.uom || unitOf(state.items, i) || '—'}</td>
                <td><input type="number" min="0" style={{ width: 110 }} value={i.rate} onChange={(e) => setItem(x, 'rate', e.target.value)} /></td>
                <td><input type="number" min="0" style={{ width: 70 }} value={i.gstPct} onChange={(e) => setItem(x, 'gstPct', e.target.value)} /></td>
                <td>{inr(lineAmt(i))}</td>
              </tr>
            ))}
            {amount > 0 && <tr><td colSpan={6}><b>Total (with GST {inr(tax)})</b></td><td><b>{inr(amount + tax)}</b></td></tr>}
          </tbody>
        </table>
      </Sec>
      {hasStdTerms && (
        <Sec icon="terms" title="Terms & Conditions" sub="From your PO format (Master → PO Format) – a change here is for this PO only"
          right={JSON.stringify(cleanTerms(f.stdTerms)) !== JSON.stringify(fmtTerms) && <button className="btn sm" onClick={() => set('stdTerms', fmtTerms)}><Ico name="sync" />Use the format's terms</button>}>
          <TermsEditor value={f.stdTerms} onChange={(v) => set('stdTerms', v)} />
        </Sec>
      )}
      <Sec icon="terms" title="Extra Terms & Conditions" sub={hasStdTerms ? 'More terms for this PO only, printed after the terms above' : "Your PO format's own terms print automatically – add extra terms for this PO only"}
        right={<button className="btn sm" onClick={() => set('terms', [...f.terms, ''])}><Ico name="add" />Add Term</button>}>
        {f.terms.length === 0 && <p className="muted">No extra terms. The terms of your PO format (Master → PO Format) are printed as they are; press “Add Term” to add one for this PO.</p>}
        {f.terms.map((t, x) => (
          <div className="po-term" key={x}>
            <span>{x + 1}.</span>
            <input value={t} autoFocus={!t} onChange={(e) => setTerm(x, e.target.value)} placeholder="e.g. Taxes & Duties: GST @ 18% EXTRA" />
            <button className="icon-btn" title="Remove" onClick={() => set('terms', f.terms.filter((_, n) => n !== x))}>✕</button>
          </div>
        ))}
      </Sec>
    </Modal>
  );
}

/**
 * PO Preview: the PDF exactly as it is sent, with Download / Print / Send, and the PO's Terms & Conditions.
 * Until the PO is sent, extra terms can be added ("Add Term") or removed for this PO only; the PO format's own terms always print.
 */
function PoPreview({ o, canEdit, onClose }) {
  const { state, updateOrder } = useStore();
  const [url, setUrl] = useState(null);
  const [err, setErr] = useState('');
  const [adding, setAdding] = useState(false);
  const frame = React.useRef(null);
  const terms = termsOfPo(o, state.settings);
  const setTerms = (next) => updateOrder(o.id, { po: { ...o.po, terms: next } });
  // the signature printed on this PO (an image the user uploads here)
  const signRef = React.useRef(null);
  const setSign = (signature) => updateOrder(o.id, { po: { ...o.po, signature } });
  const pickSign = async (file) => {
    if (!file) return;
    try { setSign(await prepareSignature(file)); setErr(''); } catch (e) { setErr(`Signature not added: ${e.message}`); }
  };
  React.useEffect(() => {
    let live = true, made;
    poPdfBlob(o, state).then(({ blob }) => { if (!live) return; made = URL.createObjectURL(blob); setUrl(made); setErr(''); })
      .catch((e) => live && setErr(/dynamically imported module|Importing a module script failed|Loading chunk/i.test(e.message)
        ? 'The app was updated – press F5 (reload the page) once, then open the preview again.'
        : `Could not make the PDF: ${e.message}`));
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o, state.settings, state.vendors, state.items]);
  const download = async () => { const { blob, filename } = await poPdfBlob(o, state); saveBlob(blob, filename); };
  return (
    <Modal title={`PO Preview – ${o.po.no}`} wide className="po-preview" onClose={onClose}
      footer={<>
        <button className="btn" onClick={download}><Ico name="export" />Download</button>
        <button className="btn" disabled={!url} onClick={() => frame.current?.contentWindow?.print()}><Ico name="print" />Print</button>
      </>}>
      {err && <div className="alert danger">{err}</div>}
      <div className="po-terms">
        <div className="po-terms-head">
          <b>Extra Terms &amp; Conditions on this PO</b>
          {canEdit && <button className="btn sm" onClick={() => setAdding(true)}><Ico name="add" />Add Term</button>}
        </div>
        {terms.length === 0
          ? <p className="muted">None – only the terms of your PO format are printed{canEdit ? '. Press “Add Term” to add one for this PO.' : '.'}</p>
          : (
            <ol>
              {terms.map((t, i) => (
                <li key={i}>{t}{canEdit && <button className="icon-btn" title="Remove from this PO" onClick={() => setTerms(terms.filter((_, x) => x !== i))}>✕</button>}</li>
              ))}
            </ol>
          )}
      </div>
      <div className="po-terms">
        <div className="po-terms-head">
          <b>Signature on this PO</b>
          {canEdit && (
            <span style={{ display: 'inline-flex', gap: 6 }}>
              <input ref={signRef} type="file" accept="image/*" hidden onChange={(e) => { pickSign(e.target.files?.[0]); e.target.value = ''; }} />
              <button className="btn sm" onClick={() => signRef.current?.click()}><Ico name="add" />{o.po?.signature ? 'Change signature' : 'Upload signature'}</button>
              {o.po?.signature && <button className="btn sm danger" onClick={() => setSign('')}>Remove</button>}
            </span>
          )}
        </div>
        {o.po?.signature
          ? <img src={o.po.signature} alt="Signature" style={{ maxHeight: 56, maxWidth: 220, background: '#fff', border: '1px solid var(--line)', borderRadius: 6, padding: 4 }} />
          : <p className="muted">No signature{canEdit ? '. Press “Upload signature” – a photo or scan of the signature on white paper.' : '.'}</p>}
      </div>
      {url ? <iframe ref={frame} className="po-frame" src={`${url}#toolbar=0&navpanes=0`} title="PO PDF" /> : !err && <div className="page-loading" role="status" aria-label="Loading"><span /></div>}
      {adding && <TermModal title="Add Term – this PO only" onClose={() => setAdding(false)} onSave={(text) => setTerms([...terms, text])} />}
    </Modal>
  );
}

function IndentQueue({ title, subtitle, create, step, tabs }) {
  const { state, can, user, createOrders, deleteRow } = useStore();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const editOrder = editing && state.orders.find((o) => o.id === editing);
  const [msg, setMsg] = useState(null);
  const [view, setView] = useState(null); // { id, act }
  const [tabKey, setTabKey] = useState(tabs?.[0].key);
  const all = state.orders.filter((o) => o.type === 'purchase');
  const tab = tabs?.find((t) => t.key === tabKey);
  const inTab = (t, o) => t.statuses.includes(o.status) && (!t.filter || t.filter(o));
  const { rows, bar, reset } = useListFilter(tab ? all.filter((o) => inTab(tab, o)) : all, ORDER_FILTER);
  const canAct = step && tab?.pending && can('purchase', step, 'action');
  const sel = view && state.orders.find((o) => o.id === view.id);

  return (
    <>
      <PageHead
        title={`Purchase · ${title}`}
        sub={subtitle}
        right={
          <>
            {create && can('purchase', 'indent', 'create') && (
              <>
                <ImportButtons format={INDENT_FORMAT} onImport={(rows) => {
                  const { orders, errors } = groupImport(rows, 'Indent Ref', (r) => {
                    const e = [];
                    const date = toIsoDate(r.Date);
                    const req = toIsoDate(r['Required By']);
                    if (date === null) e.push('Date is not a valid date');
                    if (!req) e.push('Required By must be a date');
                    if (!String(r.Department || '').trim()) e.push('Department is required');
                    const pr = String(r['Priority (Normal/Urgent)'] || '').trim().toLowerCase();
                    return {
                      errors: e,
                      data: {
                        date: date || today(), dept: String(r.Department || '').trim(), requiredBy: req || '', priority: pr === 'urgent' ? 'Urgent' : 'Normal',
                        purpose: String(r.Purpose || '').trim(), by: user.name, status: 'pending',
                      },
                    };
                  }, (r) => ({
                    errors: lineErrors(r),
                    data: { desc: String(r.Item || '').trim(), size: String(r.Size || '').trim(), uom: String(r.Unit || '').trim(), qty: Number(numCell(r['Qty'])) || 0 },
                  }));
                  if (orders.length) createOrders('purchase', orders);
                  setMsg(importMessage(orders.length, errors, 'Indent'));
                }} />
              </>
            )}
            <ExportButtons
              title={`${title}${tab ? ` – ${tab.label}` : ''}`} filename={`purchase-${step || 'indent'}${tab ? `-${tab.key}` : ''}`} rows={rows}
              columns={[
                ['Indent No.', (o) => o.no], ['Date', (o) => fmtDate(o.date)], ['Department', (o) => o.dept], ['Indented By', (o) => o.by],
                ['Material', namesText], ['Size', sizesText], ['Qty', qtyOf], ['Required By', (o) => fmtDate(o.requiredBy)], ['Priority', (o) => o.priority],
                ['PO No.', (o) => o.po?.no], ['Vendor', (o) => o.po?.supplier || o.approval?.vendor], ['Status', (o) => INDENT_STATUS[o.status].label],
              ]}
            />
            {create && can('purchase', 'indent', 'create') && <button className="btn primary" onClick={() => setCreating(true)}><Ico name="add" />Create Indent</button>}
          </>
        }
      />
      <ImportMsg msg={msg} clear={() => setMsg(null)} />
      {tabs && <Tabs value={tabKey} onChange={(k) => { setTabKey(k); reset(); }} tabs={tabs.map((t) => ({ ...t, count: all.filter((o) => inTab(t, o)).length }))} />}
      <div className="card">
        {bar}
        <DataTable
          rows={rows} empty="No indents found."
          columns={[
            ['Indent No.', noCell],
            ['Department', (o) => o.dept],
            ['Indented By', (o) => o.by],
            ['Material', namesText, 'clip'],
            ['Size', sizesText, 'clip'],
            ['Qty', (o) => q3(qtyOf(o))],
            ['Required By', (o) => fmtDate(o.requiredBy)],
            ['Priority', (o) => (o.priority === 'Urgent' ? <span className="badge amber">Urgent</span> : 'Normal')],
            ['PO No.', (o) => o.po?.no || <span className="muted">—</span>],
            ['Status', (o) => <IndentStatus o={o} />],
            // PO tracking at a glance: received / ordered and the PO's progress
            ['Received', (o) => {
              if (!o.po) return <span className="muted">—</span>;
              const p = poProgress(o, state.advices);
              return <><b>{p.received}</b> / {p.ordered}<div><span className={`badge ${PO_TONE[p.status] || 'gray'}`}>{p.status}</span></div></>;
            }],
            ['', (o) => (
              <>
                <ViewBtn onClick={() => setView({ id: o.id, act: null })} />{' '}
                {canAct && <ActionBtn onClick={() => setView({ id: o.id, act: step })} />}
                {/* no Edit – an indent that was raised wrong is deleted (until its PO is made) and raised again */}
                {create && !o.po && o.status !== 'po' && can('purchase', 'order', 'action')
                  && <DeleteBtn onClick={() => { if (window.confirm(`Delete Indent ${o.no}? This cannot be undone.`)) deleteRow('orders', o.id); }} />}
              </>
            ), 'acts'],
          ]}
        />
      </div>
      {sel && (view.act === 'indentapproval' && sel.status === 'pending'
        ? <IndentReview o={sel} onClose={() => setView(null)} />
        : <IndentView o={sel} act={view.act} onClose={() => setView(null)} />)}
      {creating && <IndentForm onClose={() => setCreating(false)} />}
      {editOrder && <IndentForm order={editOrder} onClose={() => setEditing(null)} />}
    </>
  );
}

const VENDOR_TYPES_PO = ['Regular', 'Three Party'];

/**
 * Indent Approval → "Group Review": one card per item of the indent, each with a tick box and an Approved Qty.
 * Only ticked items get the decision; unticked ones stay Pending – they are moved into a new pending indent,
 * so this indent carries just the decided items (and its approved qty is what the PO is made for).
 */
function IndentReview({ o, onClose }) {
  const { state, updateOrder, createOrders, requestVendor, user } = useStore();
  const products = (state.items || []).filter((x) => x.use === 'purchase');
  const [rows, setRows] = useState(() => o.items.map((i) => ({ on: true, approvedQty: String(i.qty ?? '') })));
  const [decision, setDecision] = useState('approve');
  const [vendorType, setVendorType] = useState('Regular');
  const [vendor, setVendor] = useState('');
  const [remark, setRemark] = useState('');
  const setRow = (x, patch) => setRows((s) => s.map((r, n) => (n === x ? { ...r, ...patch } : r)));
  const picked = rows.filter((r) => r.on).length;
  const approve = decision === 'approve';
  const qtyOk = rows.every((r) => !r.on || !approve || Number(r.approvedQty) > 0);
  const valid = picked > 0 && qtyOk && (!approve || vendor.trim());
  const letter = (x) => (o.items.length > 1 ? `-${String.fromCharCode(65 + (x % 26))}` : '-A');
  const unitOfLine = (i) => i.uom || unitOf(state.items, i) || '';

  const submit = () => {
    const status = approve ? 'approved' : 'rejected';
    const decided = o.items.flatMap((i, x) => {
      if (!rows[x].on) return [];
      if (!approve) return [i];
      const q = Number(rows[x].approvedQty) || 0;
      return [{ ...i, qty: q, ...(q !== Number(i.qty) ? { indentQty: i.qty } : {}) }];
    });
    const left = o.items.filter((_, x) => !rows[x].on);
    updateOrder(o.id, {
      status, items: decided,
      approval: { by: user.name, time: nowISO(), remark: remark.trim(), ...(approve ? { vendor: vendor.trim(), vendorType } : {}) },
    });
    if (approve) requestVendor('Purchase', vendor, 'purchase');
    // unticked items stay Pending as their own indent
    if (left.length) {
      const { id, no, approval, ...rest } = o;
      createOrders('purchase', [{ ...rest, items: left, status: 'pending', splitFrom: o.no }]);
    }
    onClose();
  };

  const label = !picked ? 'Submit'
    : `Submit (${approve ? 'Approve' : 'Reject'} ${picked === rows.length ? 'All' : `${picked} of ${rows.length}`})`;

  return (
    <Modal className="rv-modal" onClose={onClose} title={`Group Review — ${o.no || 'Indent'}`}
      sub={`${o.items.length} item${o.items.length > 1 ? 's' : ''} in this indent group. Uncheck an item to leave it Pending — only checked items are submitted.`}
      footer={(
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className={`btn ${approve ? 'primary' : 'danger'}`} disabled={!valid} onClick={submit}>{label}</button>
        </>
      )}>
      {o.items.map((i, x) => {
        const r = rows[x];
        const cat = products.find((m) => lineIsItem(i, m))?.category;
        return (
          <div className={`rv-item${r.on ? '' : ' off'}`} key={x}>
            <div className="rv-top">
              <label className="rv-check">
                <input type="checkbox" checked={r.on} onChange={(e) => setRow(x, { on: e.target.checked })} />
                <b>{o.no || 'IN'}{letter(x)}</b>
              </label>
              <span className="muted">{i.desc}{i.size ? ` ${i.size}` : ''} · {unitOfLine(i) || '—'}</span>
            </div>
            <div className="rv-facts">
              <div><small>Type</small><b>{cat || '—'}</b></div>
              <div><small>Priority</small><b className={o.priority === 'Urgent' ? 'tone-amber' : ''}>{o.priority || '—'}</b></div>
              <div><small>Department</small><b>{o.dept || '—'}</b></div>
              <div><small>Stock</small><b>{i.factoryStock ?? '—'}</b></div>
              <div><small>Notes</small><b>{o.purpose || '-'}</b></div>
              <div><small>Required</small><b>{fmtDate(o.requiredBy) || '—'}</b></div>
            </div>
            {approve && (
              <label className="field rv-qty">
                <span>Approved Qty <em>(total: {i.qty} {unitOfLine(i)})</em></span>
                <input type="number" min="0" step="0.001" value={r.approvedQty} disabled={!r.on} onChange={(e) => setRow(x, { approvedQty: e.target.value })} />
              </label>
            )}
          </div>
        );
      })}

      <div className="form-grid">
        <Field label="Decision">
          <Select value={decision} onChange={(e) => setDecision(e.target.value)}>
            <option value="approve">Approve</option>
            <option value="reject">Reject</option>
          </Select>
        </Field>
        {approve && (
          <Field label="Vendor Type">
            <Select value={vendorType} onChange={(e) => setVendorType(e.target.value)}>
              {VENDOR_TYPES_PO.map((v) => <option key={v}>{v}</option>)}
            </Select>
          </Field>
        )}
        {approve && (
          <Field label="Vendor *" span={2} hint="Pick from Master → Vendors (Purchase) – the PO opens with this vendor">
            <Combo options={names(state, 'Purchase')} value={vendor} onChange={setVendor} placeholder="Select vendor" />
          </Field>
        )}
        {approve && vendor && <div style={{ gridColumn: 'span 2' }}><PartyCard name={vendor} type="Purchase" /></div>}
        <Field label="Remarks (optional)" span={2}>
          <textarea rows={3} value={remark} placeholder="Add remarks..." onChange={(e) => setRemark(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

const PO_TONE = { Open: 'gray', 'Partly Planned': 'blue', 'Fully Planned': 'indigo', 'Partly Received': 'amber', Completed: 'green' };
const pct = (n, d) => (d > 0 ? Math.min(100, Math.round((n / d) * 100)) : 0);

/** PO tracking: ordered → planned on trucks → received (GRN), and where every truck of this PO is right now. */
function PoTracking({ o }) {
  const { state } = useStore();
  const p = poProgress(o, state.advices);
  const left = Math.max(0, Math.round((p.ordered - p.received) * 100) / 100);
  const recvOf = (a) => (a.grn ? Number(a.grn.netQty ?? a.grn.invoiceQty ?? 0) : null);
  return (
    <>
      <h4>PO Tracking <span className={`badge ${PO_TONE[p.status] || 'gray'}`} style={{ marginLeft: 8 }}>{p.status}</span></h4>
      <div className="po-track">
        <div><small>Ordered</small><b>{p.ordered}</b></div>
        <div><small>Planned on trucks</small><b>{p.planned}</b><div className="pbar"><i className="tone-blue" style={{ width: `${pct(p.planned, p.ordered)}%` }} /></div></div>
        <div><small>Received (GRN)</small><b>{p.received}</b><div className="pbar"><i className="tone-green" style={{ width: `${pct(p.received, p.ordered)}%` }} /></div></div>
        <div><small>Pending to receive</small><b className={left > 0 ? 'tone-amber' : 'tone-green'}>{left}</b><em>{pct(p.received, p.ordered)}% received</em></div>
      </div>
      <h4>Trucks against this PO ({p.advices.length})</h4>
      {p.advices.length === 0 ? <Empty text="No Unloading Advice created against this PO yet." /> : (
        <table className="tbl mini">
          <thead><tr><th>Advice</th><th>Truck</th><th>Planned</th><th>Unloaded</th><th>GRN / Received</th><th>Where now</th><th>Gate-Out</th></tr></thead>
          <tbody>
            {p.advices.map((a) => (
              <tr key={a.id}>
                <td><b>{a.no}</b><div className="muted">{fmtDT(a.date)}</div></td>
                <td>{a.transport?.vehicle || '—'}</td>
                <td>{a.items.reduce((s, i) => s + Number(i.planQty || 0), 0)}</td>
                <td>{a.loading?.end ? a.items.reduce((s, i) => s + Number(i.loadQty ?? i.planQty ?? 0), 0) : <span className="muted">—</span>}</td>
                <td>{a.grn ? <><b>{recvOf(a)}</b><div className="muted">{a.grn.grnNo} · {a.grn.quality}</div></> : <span className="muted">Not yet</span>}</td>
                <td><Badge a={a} /></td>
                <td>{a.gateOut ? fmtDT(a.gateOut.time) : <span className="muted">Pending</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

/** `act` = 'indentapproval' (approve / reject) | 'po' (create PO) | null (read-only). */
function IndentView({ o, act, onClose }) {
  const { state, updateOrder, requestVendor, user } = useStore();
  const approving = act === 'indentapproval' && o.status === 'pending';
  const makingPo = act === 'po' && o.status === 'approved';
  const [remark, setRemark] = useState('');
  const [po, setPo] = useState({ no: '', supplier: '', acName: '', rate: '', freightTerms: 'for' });
  const [decision, setDecision] = useState('');
  const [vendor, setVendor] = useState('');
  const decide = () => {
    const status = decision === 'approve' ? 'approved' : 'rejected';
    updateOrder(o.id, { status, approval: { by: user.name, time: nowISO(), remark, ...(status === 'approved' ? { vendor } : {}) } });
    if (status === 'approved') requestVendor('Purchase', vendor, 'purchase');
    onClose();
  };
  const savePo = () => { updateOrder(o.id, { status: 'po', po: { ...po, rate: Number(po.rate) || 0, by: user.name, time: nowISO() } }); requestVendor('Purchase', po.supplier, 'purchase'); onClose(); };
  // PO opens with the vendor chosen at approval
  React.useEffect(() => { if (makingPo && o.approval?.vendor) setPo((p) => (p.supplier ? p : { ...p, supplier: o.approval.vendor })); }, [makingPo, o.approval?.vendor]);
  const VendorCard = ({ name }) => <PartyCard name={name} type="Purchase" style={{ marginBottom: 10 }} />;

  return (
    <Modal title={`${o.no} – Purchase Indent`} wide onClose={onClose}
      footer={approving ? (
        <button className="btn primary" disabled={!decision || (decision === 'approve' && !vendor)} onClick={decide}><Ico name="approve" />Submit</button>
      ) : makingPo ? (
        <button className="btn primary" disabled={!po.no || !po.supplier} onClick={savePo}>Save PO</button>
      ) : null}>
      <div className="grid2">
        <Row k="Indent Date" v={fmtDate(o.date)} />
        <Row k="Status" v={INDENT_STATUS[o.status].label} />
        <Row k="Department" v={o.dept} />
        <Row k="Indented By" v={o.by} />
        <Row k="Required By" v={fmtDate(o.requiredBy)} />
        <Row k="Priority" v={o.priority} />
        <Row k="Purpose / Use" v={o.purpose} />
        {o.approval?.vendorType && <Row k="Vendor Type" v={o.approval.vendorType} />}
        {o.splitFrom && <Row k="Split from" v={`${o.splitFrom} (left pending at review)`} />}
      </div>
      <h4>Items</h4>
      <table className="tbl mini">
        <thead><tr><th>Item</th><th>Size</th><th>Unit</th><th>Qty</th><th>Factory Stock</th></tr></thead>
        <tbody>{o.items.map((i, x) => <tr key={x}><td>{baseName(i.desc)}</td><td>{i.size}</td><td>{i.uom || unitOf(state.items, i)}</td><td>{q3(i.qty)}{i.indentQty != null && <span className="muted"> (indent {q3(i.indentQty)})</span>}</td><td>{i.factoryStock ?? '—'}</td></tr>)}</tbody>
      </table>

      {o.approval && (
        <div className={`alert ${o.status === 'rejected' ? 'warn' : 'ok'}`}>
          {o.status === 'rejected' ? 'Rejected' : 'Approved'} by <b>{o.approval.by}</b> · {fmtDT(o.approval.time)}{o.approval.remark ? ` – “${o.approval.remark}”` : ''}
        </div>
      )}
      {o.po && (
        <>
          <h4>Purchase Order</h4>
          <VendorCard name={o.po.supplier} />
          <div className="grid2">
            <Row k="PO No." v={o.po.no} />
            <Row k="Supplier" v={o.po.supplier} />
            <Row k="Freight Terms" v={termsText('purchase', o.po.freightTerms)} />
            <Row k="PO By" v={`${o.po.by} · ${fmtDT(o.po.time)}`} />
          </div>
          <PoTracking o={o} />
        </>
      )}

      {approving && (
        <>
          <div className="form-grid">
            <Field label="Approve / Reject *">
              <Select value={decision} onChange={(e) => setDecision(e.target.value)}>
                <option value="">— Select —</option>
                <option value="approve">Approve</option>
                <option value="reject">Reject</option>
              </Select>
            </Field>
            {decision === 'approve' && (
              <Field label="Vendor *" hint="Pick from Master → Vendors (Purchase)">
                <Combo options={names(state, 'Purchase')} value={vendor} onChange={setVendor} />
              </Field>
            )}
            <Field label="Approval / rejection remark" span={2}><input value={remark} onChange={(e) => setRemark(e.target.value)} /></Field>
          </div>
          {decision === 'approve' && vendor && <VendorCard name={vendor} />}
        </>
      )}
      {makingPo && (
        <>
          <h4>Create PO</h4>
          {po.supplier && <VendorCard name={po.supplier} />}
          <div className="form-grid">
            <Field label="PO No. *"><input value={po.no} placeholder="PO/26/060" onChange={(e) => setPo({ ...po, no: e.target.value.toUpperCase() })} /></Field>
            <Field label="Vendor *" hint="Pick from Master → Vendors (Purchase) or type a name">
              <Combo options={names(state, 'Purchase')} value={po.supplier} placeholder={o.approval?.vendor || ''} onChange={(v) => setPo({ ...po, supplier: v })} />
            </Field>
            <Field label="A/c Name"><input value={po.acName} onChange={(e) => setPo({ ...po, acName: e.target.value })} /></Field>
            <Field label="Rate (₹/MT)"><input type="number" value={po.rate} onChange={(e) => setPo({ ...po, rate: e.target.value })} /></Field>
            <Field label="Freight Terms (EX / FOR)">
              <Select value={po.freightTerms} onChange={(e) => setPo({ ...po, freightTerms: e.target.value })}>
                <option value="ex">{termsText('purchase', 'ex')}</option>
                <option value="for">{termsText('purchase', 'for')}</option>
              </Select>
            </Field>
          </div>
        </>
      )}
    </Modal>
  );
}

// Indent form icons (line icons in the same style as Icon.jsx)
const svg = (d) => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{d}</svg>;
const IND_IC = {
  doc: svg(<><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /><path d="M9 13h6M9 17h6" /></>),
  user: svg(<><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>),
  layers: svg(<><path d="m12 3 9 5-9 5-9-5z" /><path d="m3 13 9 5 9-5" /></>),
  note: svg(<><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></>),
  check: svg(<><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>),
};
// defined outside the form, so typing in a field never remounts it (keeps the focus)
const Lab = ({ text, onPlus, plusTitle }) => (
  <span className="ind-lab">{text} <i>*</i>{onPlus && <button type="button" className="ind-plus" title={plusTitle} onClick={onPlus}><Ico name="add" /></button>}</span>
);
const Card = ({ icon, title, sub, right, children }) => (
  <section className="ind-card">
    <div className="ind-card-head">
      <span className="ind-ic">{icon}</span>
      <div><h4>{title}</h4><p>{sub}</p></div>
      {right}
    </div>
    {children}
  </section>
);
const blankRow = { cat: '', desc: '', size: '', grade: '', uom: '', qty: '', priority: '', requiredBy: '', factoryStock: '' };

/**
 * Purchase Indent form: common details once, then one card per material.
 * Create → every material row becomes its own indent ("Generate N Indents"), each with its own priority and required date.
 * `order` given = edit that one indent (allowed while pending / rejected; saving sends it back for approval) – its
 * priority / required date are indent-level, so they sit in Common details and the rows hold only the materials.
 */
function IndentForm({ onClose, order }) {
  const { createOrders, updateOrder, addRows, user, state } = useStore();
  const editing = !!order;
  const products = (state.items || []).filter((x) => x.active && x.use === 'purchase');
  const cats = [...new Set(products.map((p) => p.category).filter(Boolean))];
  const people = [...new Set([user.name, ...(state.users || []).map((u) => u.name)].filter(Boolean))];
  const prodOf = (r) => products.find((m) => lineIsItem(r, m));

  const [f, setF] = useState(() => ({
    by: order?.by || user.name, dept: order?.dept || '', date: order?.date || today(), purpose: order?.purpose || '',
    priority: order?.priority || 'Normal', requiredBy: order?.requiredBy || '',
    rows: order
      ? order.items.map((i) => ({ ...blankRow, ...i, cat: products.find((m) => lineIsItem(i, m))?.category || '', qty: String(i.qty ?? ''), factoryStock: String(i.factoryStock ?? '') }))
      : [{ ...blankRow }],
  }));
  const [addProd, setAddProd] = useState(null); // row index the "+" (new product) was clicked on
  const [addUom, setAddUom] = useState(null);
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const setRow = (x, patch) => setF((s) => ({ ...s, rows: s.rows.map((r, n) => (n === x ? { ...r, ...patch } : r)) }));
  const pickProduct = (x, id) => {
    const m = products.find((p) => p.id === id);
    setRow(x, m ? { desc: m.name, size: m.size, grade: m.grade, uom: m.uom || '' } : { desc: '', size: '', grade: '' });
  };
  const addRow = () => setF((s) => ({ ...s, rows: [...s.rows, { ...blankRow }] }));

  const rowOk = (r) => r.desc && Number(r.qty) > 0 && r.uom && r.factoryStock !== '' && Number(r.factoryStock) >= 0
    && (editing || (r.priority && r.requiredBy));
  const valid = f.by && f.rows.length > 0 && f.rows.every(rowOk) && (!editing || f.requiredBy);
  const n = f.rows.length;

  const save = () => {
    const line = ({ cat, priority, requiredBy, ...r }) => ({ ...r, qty: Number(r.qty) || 0, factoryStock: Number(r.factoryStock) || 0 });
    // every indent (Normal or Urgent) goes for approval
    const flow = { status: 'pending', approval: undefined, urgent: undefined };
    const head = { by: f.by, dept: f.dept, date: f.date, purpose: f.purpose.trim() };
    if (editing) {
      updateOrder(order.id, { ...head, priority: f.priority, requiredBy: f.requiredBy, items: f.rows.map(line), ...flow, editedBy: user.name, editedAt: new Date().toISOString() });
    } else {
      createOrders('purchase', f.rows.map((r) => ({ ...head, priority: r.priority, requiredBy: r.requiredBy, items: [line(r)], ...flow })));
    }
    onClose();
  };

  return (
    <>
    <Modal className="ind-modal" wide onClose={onClose} icon={IND_IC.doc}
      title={editing ? `Edit Indent – ${order.no}` : 'Indent'}
      sub={editing ? 'After saving, the indent goes for approval again.' : 'Fill shared details once, then add one or more material rows'}
      footer={(
        <div className="ind-foot">
          <span>{editing ? `${n} material row${n > 1 ? 's' : ''} in this indent` : `${n} material row${n > 1 ? 's' : ''} ready to submit`}</span>
          <button className="btn primary ind-go" disabled={!valid} onClick={save}>
            {IND_IC.check}{editing ? 'Save Changes' : `Generate ${n} Indent${n > 1 ? 's' : ''}`}
          </button>
        </div>
      )}>
      <Card icon={IND_IC.user} title="Common details" sub="Shared by every material row below">
        <div className="ind-grid">
          <div className="field">
            <Lab text="Generated By" />
            <Select value={f.by} onChange={(e) => set('by', e.target.value)}>
              <option value="">Select generator</option>
              {people.map((p) => <option key={p}>{p}</option>)}
            </Select>
          </div>
          {editing && (
            <>
              <div className="field">
                <Lab text="Priority" />
                <Select value={f.priority} onChange={(e) => set('priority', e.target.value)}>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</Select>
              </div>
              <div className="field">
                <Lab text="Expected Requirement Date" />
                <input type="date" value={f.requiredBy} onChange={(e) => set('requiredBy', e.target.value)} />
              </div>
            </>
          )}
        </div>
      </Card>

      <Card
        icon={IND_IC.layers} sub="One row per material you need"
        title={<>Material rows <span className="ind-count">{n}</span></>}
        right={<button type="button" className="ind-addbtn" onClick={addRow}><Ico name="add" />Add Row</button>}
      >
        {products.length === 0 && (
          <div className="alert warn">No Purchase products yet. Add one with the <b>+</b> next to Material Name, or in <b>Master → Products (Purchase tab)</b>.</div>
        )}
        {f.rows.map((r, x) => {
          const list = products.filter((p) => !r.cat || p.category === r.cat);
          const cur = prodOf(r);
          return (
            <div className="ind-row" key={x}>
              <div className="ind-row-top">
                <span className="ind-tag">Row {x + 1}</span>
                {n > 1 && <button type="button" className="ind-del" onClick={() => set('rows', f.rows.filter((_, k) => k !== x))}>✕ Remove</button>}
              </div>
              <div className="ind-grid">
                <div className="field">
                  <Lab text="Type Of Material" />
                  <Select value={r.cat} onChange={(e) => setRow(x, { cat: e.target.value, ...(cur && cur.category !== e.target.value ? { desc: '', size: '', grade: '' } : {}) })}>
                    <option value="">Select type</option>
                    {cats.map((c) => <option key={c}>{c}</option>)}
                  </Select>
                </div>
                <div className="field">
                  <Lab text="Material Name" onPlus={() => setAddProd(x)} plusTitle="Add a new product (Master → Products)" />
                  <Select value={cur?.id || ''} disabled={!r.cat && !cur} onChange={(e) => pickProduct(x, e.target.value)}>
                    <option value="">{!r.cat && !cur ? 'Select type of material first' : 'Select material'}</option>
                    {!cur && r.desc && <option value="" disabled>{r.desc} {r.size}</option>}
                    {list.map((m) => <option key={m.id} value={m.id}>{m.name}{m.size ? ` – ${m.size}` : ''}</option>)}
                  </Select>
                </div>
                {!editing && (
                  <>
                    <div className="field">
                      <Lab text="Priority" />
                      <Select value={r.priority} onChange={(e) => setRow(x, { priority: e.target.value })}>
                        <option value="">Select priority</option>
                        {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
                      </Select>
                    </div>
                    <div className="field">
                      <Lab text="Expected Requirement Date" />
                      <input type="date" value={r.requiredBy} min={today()} onChange={(e) => setRow(x, { requiredBy: e.target.value })} />
                    </div>
                  </>
                )}
                <div className="field">
                  <Lab text="Quantity" />
                  <input type="number" min="0" step="0.001" value={r.qty} placeholder="Enter quantity" onChange={(e) => setRow(x, { qty: e.target.value })} />
                </div>
                <div className="field">
                  <Lab text="UOM" onPlus={() => setAddUom(x)} plusTitle="Add a new unit (Master → UOM)" />
                  <Select value={r.uom} onChange={(e) => setRow(x, { uom: e.target.value })}>
                    <option value="">Select UOM</option>
                    {r.uom && !(state.uoms || []).some((u) => u.abbr === r.uom) && <option value={r.uom}>{r.uom}</option>}
                    {(state.uoms || []).map((u) => <option key={u.abbr} value={u.abbr}>{u.abbr}</option>)}
                  </Select>
                </div>
                <div className="field">
                  <Lab text="Current Stock As Per Factory" />
                  <input type="number" min="0" step="0.001" value={r.factoryStock} placeholder="Enter current stock" onChange={(e) => setRow(x, { factoryStock: e.target.value })} />
                </div>
              </div>
            </div>
          );
        })}
        <button type="button" className="ind-addline" onClick={addRow}><Ico name="add" />Add Another Indent Row</button>
      </Card>

      <Card icon={IND_IC.note} title="Notes" sub="Anything the purchase team should know (optional)">
        <textarea className="ind-notes" rows={4} value={f.purpose} placeholder="Additional notes or requirements" onChange={(e) => set('purpose', e.target.value)} />
      </Card>
    </Modal>
    {addProd !== null && (
      <ItemModal use="purchase" item={null} onClose={() => setAddProd(null)}
        onSaved={(d) => setRow(addProd, { cat: d.category, desc: d.name, size: d.size, grade: d.grade, uom: d.uom || '' })} />
    )}
    {addUom !== null && (
      <UomModal uom={null} list={state.uoms || []} onClose={() => setAddUom(null)}
        onSave={(d) => { addRows('uoms', [d]); setRow(addUom, { uom: d.abbr }); }} />
    )}
    </>
  );
}
