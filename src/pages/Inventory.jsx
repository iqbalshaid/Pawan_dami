import PartyCard from '../components/PartyCard.jsx';
import React, { useState } from 'react';
import Ico from '../components/Icon.jsx';
import { useStore } from '../store.jsx';
import { actOf, labelsFor, lineIsItem, pendingFrom, sourcesFor, termsText } from '../data.js';
import { AdviceSummary, Badge, Empty, Field, Modal, PageHead, Timeline, biltyOf, biltyPending, fmtDT, materialNames, materialSizes, plannedTotal, statusText } from '../components/ui.jsx';
import { ExportButtons } from '../components/DataIO.jsx';
import ModalFooter from '../components/ModalFooter.jsx';
import Tabs from '../components/Tabs.jsx';
import Combo from '../components/Combo.jsx';
import { usePaged } from '../components/Pager.jsx';

const emptyItem = { desc: '', size: '', grade: '', reqQty: '', planQty: '' };
// Purpose is fixed by the subsystem: a Sales truck only comes for Loading, a Purchase truck only for Unloading.
const purposeOf = (sub) => (sub === 'purchase' ? 'unloading' : 'loading');
// Sales advices are Ex-Works only; Purchase can be EX or FOR (default FOR – supplier delivers).
const TERMS = { sales: ['ex'], purchase: ['ex', 'for'] };
const blank = (sub) => ({
  purpose: purposeOf(sub),
  party: '', acName: '', orderRef: '', rate: '', reqQty: '',
  billingInfo: { party: '', address: '', gst: '', instr: '' },
  transport: { name: '', vehicle: '' },
  items: [{ ...emptyItem }],
  remarks: { special: '', customer: '', packing: '', handling: '' },
  freight: '',
  freightTerms: sub === 'purchase' ? 'for' : 'ex',
});

export function InventoryPage({ sub }) {
  const { state, can } = useStore();
  const L = labelsFor(sub);
  const [editing, setEditing] = useState(null);
  const [view, setView] = useState(null);
  const [q, setQ] = useState('');
  const [tab, setTab] = useState('pending');
  const [acting, setActing] = useState(null); // pending order (source) the Action form is open for
  const [manual, setManual] = useState(false);
  const [peek, setPeek] = useState(null); // pending order shown in View
  const pending = pendingFrom(sub, state.orders || [], state.advices).filter((x) => !q || [x.ref, x.party, x.o.no].join(' ').toLowerCase().includes(q.toLowerCase()));
  const rows = state.advices.filter((a) => a.type === sub).filter((a) =>
    !q || [a.no, a.party, a.transport.vehicle, a.transport.name].join(' ').toLowerCase().includes(q.toLowerCase())
  );
  const sel = view && state.advices.find((a) => a.id === view);
  const { shown, pager } = usePaged(tab === 'pending' ? pending : rows);

  return (
    <>
      <PageHead
        title={`${sub === 'sales' ? 'Sales' : 'Purchase'} · ${L.advice}`}
        sub={sub === 'purchase' ? `Purchase Orders wait here – press Action to make the ${L.advice}. The supplier's Bilty (LR) is recorded at Gate-In.` : `Approved Sales Orders wait here – press Action to make the ${L.advice}.`}
        right={
          <>
            {can(sub, 'inventory', 'create') && <button className="btn primary" onClick={() => setManual(true)}><Ico name="add" />Create Manual Advice</button>}
            <ExportButtons
              title={`${sub === 'sales' ? 'Sales' : 'Purchase'} ${L.advice}`} filename={`${sub}-advices`} rows={rows}
              columns={[
                ['Advice', (a) => a.no], ['Date', (a) => fmtDT(a.date)], [L.party, (a) => a.party], ['Order Ref', (a) => a.orderRef], ['Material', materialNames], ['Size', materialSizes],
                ['Plan Qty', plannedTotal], ['Truck', (a) => a.transport.vehicle], ['Transporter', (a) => a.transport.name],
                ...(sub === 'purchase' ? [['Bilty / LR', (a) => biltyOf(a) || biltyPending(a)]] : []), ['Status', statusText],
              ]}
            />
          </>
        }
      />
      <Tabs value={tab} onChange={setTab} tabs={[
        { key: 'pending', label: `${L.advice} Pending`, count: pendingFrom(sub, state.orders || [], state.advices).length },
        { key: 'advices', label: `${L.advice}s Created`, count: state.advices.filter((a) => a.type === sub).length },
      ]} />
      <div className="card">
        <div className="toolbar"><input placeholder="Search advice / party / truck / transporter…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {tab === 'pending' ? (pending.length === 0 ? <Empty text={sub === 'purchase' ? 'No Purchase Order is waiting for an advice.' : 'No approved Sales Order is waiting for an advice.'} /> : (
          <table className="tbl">
            <thead><tr><th>Action</th><th>{sub === 'purchase' ? 'PO' : 'Sales Order'}</th><th>{L.party}</th><th>Material</th><th>Order Qty</th><th>Left to Plan</th></tr></thead>
            <tbody>
              {shown.map((x) => (
                <tr key={x.ref}>
                  <td className="acts">
                    <button className="btn sm" onClick={() => setPeek(x)}><Ico name="view" />View</button>
                    <button className="btn primary sm" disabled={!can(sub, 'inventory', 'create')} title={can(sub, 'inventory', 'create') ? '' : 'You do not have permission for this step'} onClick={() => setActing(x)}><Ico name="action" />Action</button>
                  </td>
                  <td>
                    <b>{x.ref}</b>{sub === 'purchase' && <div className="muted">Indent {x.o.no}</div>}
                    {x.o.source === 'autorocket' && <div><span className="src-tag">AutoRocket{x.o.enquiryNo ? ` · ${x.o.enquiryNo}` : ''}</span></div>}
                  </td>
                  <td>{x.party}</td>
                  <td className="clip">{x.openQty ? <span className="muted">— (add at advice)</span> : x.items.map((i) => i.desc).join(', ')}</td>
                  <td>{x.openQty ? '—' : x.total}</td>
                  <td>{x.openQty ? <span className="muted">Open{x.advicesDone ? ` · ${x.advicesDone} advice(s) made` : ''}</span> : <b>{x.left}</b>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )) : rows.length === 0 ? <Empty text="No records found." /> : (
          <table className="tbl">
            <thead><tr><th>Action</th><th>Advice</th><th>{L.party}</th><th>Material</th><th>Size</th><th>Plan Qty</th><th>Truck</th><th>Transporter</th>{sub === 'purchase' && <th>Bilty / LR</th>}<th>Status</th></tr></thead>
            <tbody>
              {shown.map((a) => (
                <tr key={a.id}>
                  <td className="acts">
                    <button className="btn sm" onClick={() => setView(a.id)}><Ico name="view" />View</button>
                    {canEditAdvice(a) && can(sub, 'inventory', 'create') && <button className="btn sm" onClick={() => setEditing(a.id)}><Ico name="edit" />Edit</button>}
                  </td>
                  <td><b>{a.no}</b><div className="muted">{fmtDT(a.date)}</div></td>
                  <td>{a.party}</td>
                  <td className="clip">{materialNames(a)}</td><td className="clip">{materialSizes(a)}</td>
                  <td>{plannedTotal(a)}</td>
                  <td><span className="truck sm">{a.transport.vehicle}</span></td>
                  <td>{a.transport.name}</td>
                  {sub === 'purchase' && <td>{biltyOf(a) || <span className="muted">{biltyPending(a)}</span>}</td>}
                  <td><Badge a={a} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {pager}
      </div>

      {sel && (
        <Modal title={`${sel.no} – Details`} wide onClose={() => setView(null)}>
          <AdviceSummary a={sel} />
          <h4>Progress</h4>
          <Timeline a={sel} />
        </Modal>
      )}
      {peek && (
        <Modal title={`${peek.ref} – Details`} wide onClose={() => setPeek(null)}>
          <div className="kv"><span>{L.party}</span><b>{peek.party}</b></div>
          <div className="kv"><span>{sub === 'purchase' ? 'Purchase Order' : 'Sales Order'}</span><b>{peek.ref}</b></div>
          {sub === 'purchase' && <div className="kv"><span>Indent</span><b>{peek.o.no}</b></div>}
          {peek.o.source === 'autorocket' && (
            <>
              <div className="kv"><span>Enquiry No (AutoRocket)</span><b>{peek.o.enquiryNo || '—'}</b></div>
              <div className="kv"><span>Quotation</span><b>{[peek.o.quotationNo, peek.o.quotationValue ? `₹ ${Number(peek.o.quotationValue).toLocaleString('en-IN')}` : ''].filter(Boolean).join(' · ') || '—'}</b></div>
            </>
          )}
          <h4>Items</h4>
          {peek.openQty ? (
            <div className="alert info">This order came from AutoRocket without material. Press <b>Action</b> and enter the items and qty for this truck. The order stays here for more trucks until it is closed (Sales Order → View → Close Order).</div>
          ) : (
            <table className="tbl mini">
              <thead><tr><th>Product</th><th>Size</th><th>Ordered</th><th>Left to plan</th></tr></thead>
              <tbody>{peek.items.map((i, n) => <tr key={n}><td>{i.desc}</td><td>{i.size}</td><td>{i.qty}</td><td>{i.left}</td></tr>)}</tbody>
            </table>
          )}
          {can(sub, 'inventory', 'create') && <div style={{ marginTop: 12 }}><button className="btn primary" onClick={() => { setActing(peek); setPeek(null); }}><Ico name="action" />Action</button></div>}
        </Modal>
      )}
      {acting && <CreateModal sub={sub} source={acting} onClose={() => setActing(null)} />}
      {manual && <CreateModal sub={sub} manual onClose={() => setManual(false)} />}
      {editing && state.advices.find((a) => a.id === editing && canEditAdvice(a)) && (
        <CreateModal sub={sub} advice={state.advices.find((a) => a.id === editing)} onClose={() => setEditing(null)} />
      )}
    </>
  );
}

// Fields an advice takes over from the chosen Sales Order / PO.
const fromOrder = (sub, o, f) => {
  // a Sales Order without material (AutoRocket import) starts with one empty row – items are entered here
  const items = o.items.length
    ? o.items.map((i) => ({ desc: i.desc, size: i.size, grade: i.grade, reqQty: i.qty, planQty: i.qty, ...(sub === 'purchase' && o.po?.rate ? { rate: o.po.rate } : {}) }))
    : [{ ...emptyItem }];
  const reqQty = o.items.reduce((s, i) => s + Number(i.qty || 0), 0) || '';
  if (sub === 'purchase') {
    return { ...f, orderRef: o.po.no, party: o.po.supplier, acName: o.po.acName || '', rate: o.po.rate || '', reqQty, items, freightTerms: o.po.freightTerms || f.freightTerms };
  }
  return {
    ...f, orderRef: o.no, party: o.party, acName: o.acName || '', rate: o.items[0]?.rate || '', reqQty, items,
    freightTerms: 'ex', // Sales advice is always Ex-Works, whatever the Sales Order says
    billingInfo: { ...f.billingInfo, party: o.billingInfo?.party || o.party, address: o.billingInfo?.address || '', gst: o.billingInfo?.gst || '' },
    remarks: { ...f.remarks, customer: o.remarks || f.remarks.customer },
  };
};

// Advice can be corrected until Loading / Unloading is recorded – after that the actual items are fixed.
export const canEditAdvice = (a) => ['CREATED', 'GATED_IN', 'TARE_DONE'].includes(a.stage) && !a.loading?.end;
const str = (v) => (v == null ? '' : String(v));
const fromAdvice = (sub, a) => {
  const b = blank(sub);
  return {
    ...b, purpose: a.purpose || b.purpose, party: str(a.party), acName: str(a.acName), orderRef: str(a.orderRef), rate: str(a.rate), reqQty: str(a.reqQty),
    billingInfo: { ...b.billingInfo, ...a.billingInfo }, transport: { ...b.transport, ...a.transport },
    items: a.items.map((i) => ({ ...i, reqQty: str(i.reqQty), planQty: str(i.planQty), rate: str(i.rate) })),
    vendorInfo: a.vendorInfo,
    remarks: { ...b.remarks, ...a.remarks }, freight: str(a.freight), freightTerms: a.freightTerms || b.freightTerms,
  };
};

/** `advice` given = edit that advice (number, stage and history stay as they are). */
function CreateModal({ sub, onClose, advice, source, manual = false }) {
  const { createAdvice, updateAdvice, state, user } = useStore();
  const L = labelsFor(sub);
  const [f, setF] = useState(() => {
    if (advice) return fromAdvice(sub, advice);
    if (!source) return blank(sub);
    // new advice from a pending order: only what is still left to plan
    const o = { ...source.o, items: source.items.filter((i) => i.left > 0).map((i) => ({ ...i, qty: i.left })) };
    return fromOrder(sub, o, blank(sub));
  });
  const act = L.act; // Sales = Loading, Purchase = Unloading
  // does the freight cost sit with us? (Sales FOR / Purchase EX)
  const weBear = sub === 'purchase' ? f.freightTerms === 'ex' : f.freightTerms === 'for';
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const nest = (g, k, v) => setF((s) => ({ ...s, [g]: { ...s[g], [k]: v } }));
  // Item Master items this subsystem deals in – picking one fills name / size / grade exactly, so stock adds up.
  const master = (state.items || []).filter((x) => x.active && x.use === sub);
  const pickItem = (i, id) => {
    const m = master.find((x) => x.id === id);
    if (m) setF((s) => ({ ...s, items: s.items.map((it, x) => (x === i ? { ...it, desc: m.name, size: m.size, grade: m.grade } : it)) }));
  };
  const setItem = (i, k, v) => setF((s) => ({ ...s, items: s.items.map((it, x) => (x === i ? { ...it, [k]: v } : it)) }));
  const buy = sub === 'purchase';
  const vendorList = (state.vendors || []).filter((v) => v.type === (buy ? 'Purchase' : 'Sales'));
  const transList = (state.vendors || []).filter((v) => v.type === 'Transport');
  // Purchase: picking a vendor fills its saved details; only contact person and mobile stay editable
  const pickVendor = (name) => setF((s) => {
    const v = vendorList.find((x) => x.name === name);
    if (!buy) return { ...s, party: name };
    return { ...s, party: name, vendorInfo: v ? { contact: v.contactName || '', mobile: v.mobile || '', email: v.email || '', address: v.address || '', gst: v.gst || '' } : s.vendorInfo };
  });
  const pickTransporter = (name) => setF((s) => {
    const v = transList.find((x) => x.name === name);
    return { ...s, transport: { ...s.transport, name, ...(v ? { contact: v.contactName || '', mobile: v.mobile || '', address: v.address || '' } : {}) } };
  });
  const valid = f.party && (!source || f.orderRef) && f.transport.vehicle && f.transport.name && f.items.every((i) => i.desc && i.planQty);

  const save = () => {
    const data = {
      ...f, manual: advice ? advice.manual : manual, rate: Number(f.rate) || 0, reqQty: Number(f.reqQty) || 0,
      // freight amount applies only when the freight cost is on our side
      freight: weBear ? Number(f.freight) || 0 : 0,
      items: f.items.map((i) => ({ ...i, reqQty: Number(i.reqQty) || 0, planQty: Number(i.planQty) || 0, ...(i.rate !== undefined ? { rate: Number(i.rate) || 0 } : {}) })),
    };
    if (advice) {
      updateAdvice(advice.id, { ...data, edits: [...(advice.edits || []), { by: user.name, time: new Date().toISOString() }] });
      return onClose();
    }
    createAdvice(sub, data) && onClose();
  };

  const I = (label, value, onChange, props = {}, span = 1) => (
    <Field label={label} span={span}>{props.options ? <Combo value={value} onChange={onChange} {...props} /> : <input value={value} onChange={(e) => onChange(e.target.value)} {...props} />}</Field>
  );

  return (
    <Modal title={advice ? `Edit ${L.advice} – ${advice.no}` : `Create ${manual ? 'Manual ' : ''}${L.advice}${source ? ` – ${source.ref}` : ''}`} wide onClose={onClose}
      footer={<ModalFooter onClose={onClose} onSave={save} disabled={!valid} label={advice ? 'Save Changes' : 'Create Advice'} />}>
      <h4>1. {L.party} Details</h4>
      <div className="form-grid">
        {I(`${L.party} / Party Name *`, f.party, pickVendor, { options: vendorList.map((v) => v.name) })}
        <PartyCard name={f.party} type={buy ? 'Purchase' : 'Sales'} />
        {I('A/c Name', f.acName, (v) => set('acName', v))}
        {I(`Order / Sales Order Ref${source ? ' *' : ' (optional)'}`, f.orderRef, (v) => set('orderRef', v), { readOnly: !!(source || advice?.orderRef) })}
        {I('Rate (₹)', f.rate, (v) => set('rate', v), { type: 'number' })}
        {I('Required Quantity', f.reqQty, (v) => set('reqQty', v), { type: 'number' })}
      </div>

      <h4>2. Transport Details</h4>
      <div className="form-grid">
        {I('Transporter Name *', f.transport.name, pickTransporter, { options: transList.map((v) => v.name) })}
        <PartyCard name={f.transport.name} type="Transport" />
        {I('Vehicle Number *', f.transport.vehicle, (v) => nest('transport', 'vehicle', v.toUpperCase()), { placeholder: 'CG04 AB 1234' })}
        <Field label="Freight Terms (EX / FOR) *" hint={weBear ? 'Freight is on our side – enter the amount below' : 'Freight is paid by the other party – amount is not added to the invoice / Bilty'}>
          <select value={f.freightTerms} onChange={(e) => set('freightTerms', e.target.value)} disabled={TERMS[sub].length === 1}>
            {TERMS[sub].map((t) => <option key={t} value={t}>{termsText(sub, t)}</option>)}
          </select>
        </Field>
        {weBear
          ? I('Freight (₹)', f.freight, (v) => set('freight', v), { type: 'number' })
          : <Field label="Freight (₹)"><input value="Paid by the other party – not required" disabled /></Field>}
      </div>

      <h4>3. Item-wise {act} Details</h4>
      <table className="tbl mini">
        <thead><tr><th>Product *</th><th>Size</th><th>Required</th><th>Planned *</th>{buy && <><th>Rate (₹)</th><th>Amount (₹)</th></>}<th /></tr></thead>
        <tbody>
          {f.items.map((it, i) => (
            <tr key={i}>
              <td>
                <select value={master.find((m) => lineIsItem(it, m))?.id || ''} onChange={(e) => pickItem(i, e.target.value)}>
                  <option value="">{master.length ? '— Pick product —' : '— No products —'}</option>
                  {master.map((m) => <option key={m.id} value={m.id}>{m.code} – {m.name} {m.size}</option>)}
                </select>
              </td>
              {['size', 'reqQty', 'planQty'].map((k) => (
                <td key={k}><input type={k.endsWith('Qty') ? 'number' : 'text'} value={it[k]} onChange={(e) => setItem(i, k, e.target.value)} /></td>
              ))}
              {buy && (
                <>
                  <td><input type="number" value={it.rate ?? ''} onChange={(e) => setItem(i, 'rate', e.target.value)} /></td>
                  <td>{(Number(it.planQty || 0) * Number(it.rate || 0)).toLocaleString('en-IN')}</td>
                </>
              )}
              <td>{f.items.length > 1 && <button className="icon-btn" onClick={() => set('items', f.items.filter((_, x) => x !== i))}>✕</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {master.length === 0 && (
        <div className="alert warn">
          No {sub === 'sales' ? 'Sales' : 'Purchase'} products yet. Add one in <b>Master → Products ({sub === 'sales' ? 'Sales' : 'Purchase'} tab)</b> – products added under the other tab are not listed here.
        </div>
      )}
      <button className="btn sm" onClick={() => set('items', [...f.items, { ...emptyItem }])}><Ico name="add" />Add item</button>

    </Modal>
  );
}
