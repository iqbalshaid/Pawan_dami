import PartyCard from '../components/PartyCard.jsx';
import React, { useEffect, useState } from 'react';
import Ico from '../components/Icon.jsx';
import { useStore } from '../store.jsx';
import { actOf, isMulti, labelsFor, lineIsItem, minText, orderInfo, orderInfos, orderRefText, pendingFrom, sourcesFor, stepTat, tatRuleFor, tatStatusText, termsText } from '../data.js';
import { PrintSlipButton } from '../components/PrintSlipButton.jsx';
import { q3, AdvanceTag, AdviceSummary, Badge, adviceMaker, baseName, SpecialTag, Empty, Field, Modal, OrderBox, PageHead, biltyOf, biltyPending, fmtDT, materialNames, materialSizes, orderRateText, plannedTotal, rateText, statusText } from '../components/ui.jsx';
import { ExportButtons } from '../components/DataIO.jsx';
import ModalFooter from '../components/ModalFooter.jsx';
import AdviceDetail from '../components/AdviceDetail.jsx';
import Tabs from '../components/Tabs.jsx';
import Combo from '../components/Combo.jsx';
import { usePaged } from '../components/Pager.jsx';
import { useListFilter } from '../components/ListFilter.jsx';
import { fmtDate, fmtWeekDT } from '../components/format.js';
import Select from '../components/Select.jsx';
import { SeeMoreCell } from '../components/DataTable.jsx';

const emptyItem = { desc: '', size: '', grade: '', feet: '', reqQty: '', planQty: '' };
// Purpose is fixed by the subsystem: a Sales truck only comes for Loading, a Purchase truck only for Unloading.
const purposeOf = (sub) => (sub === 'purchase' ? 'unloading' : 'loading');
// Sales advices are Ex-Works only; Purchase can be EX or FOR (default FOR – supplier delivers).
const TERMS = { sales: ['ex'], purchase: ['ex', 'for'] };
const blank = (sub) => ({
  purpose: purposeOf(sub),
  party: '', acName: '', orderRef: '', rate: '', reqQty: '',
  billingInfo: { party: '', address: '', gst: '', instr: '' }, vendorInfo: { contact: '', mobile: '', email: '', address: '', gst: '' },
  transport: { name: '', vehicle: '', driver: '', mobile: '' },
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
  const [tab, setTab] = useState('pending');
  const [finishing, setFinishing] = useState(null); // arrived vehicle the advice is being made for
  const [acting, setActing] = useState(null); // pending order (source) the Action form is open for
  const [peek, setPeek] = useState(null); // pending order shown in View
  const arrivedAll = state.advices.filter((a) => a.type === sub && a.arrival && !a.adviceDone && !a.arrivalRejected);
  const rowsAll = state.advices.filter((a) => a.type === sub && !a.arrivalRejected && !(a.arrival && !a.adviceDone));
  // search / party / date filter of the open tab
  const { rows: listed, bar, reset } = useListFilter(tab === 'pending' ? arrivedAll : rowsAll, {
    text: (a) => [a.no, a.party, a.orderRef, a.transport?.vehicle, a.transport?.name, a.transport?.driver, materialNames(a), a.arrival?.biltyNo].join(' '),
    party: (a) => a.party, date: (a) => a.arrival?.time || a.date, partyLabel: `All ${L.party}s`, placeholder: 'Search advice / party / order / truck / transporter…',
  });
  const arrived = tab === 'pending' ? listed : arrivedAll;
  const rows = tab === 'pending' ? rowsAll : listed;
  // a TAT rule on the Advice page (Master → TAT Settings): time from the vehicle's arrival to its advice – red when late
  const hasTat = !!tatRuleFor(state.settings, sub, 'inventory');
  const tatOf = (a) => stepTat(a, state.settings, 'inventory');
  const sel = view && state.advices.find((a) => a.id === view);
  const { shown, pager } = usePaged(listed);

  return (
    <>
      <PageHead
        title={`${sub === 'sales' ? 'Sales' : 'Purchase'} · ${L.advice}`}
        sub={`Vehicles that have arrived wait here – press Action to make the ${L.advice}.`}
        right={
          <>
            <ExportButtons
              title={`${sub === 'sales' ? 'Sales' : 'Purchase'} ${L.advice}`} filename={`${sub}-advices`} rows={rows}
              columns={[
                ['Advice', (a) => a.no], ['Date', (a) => fmtDT(a.date)], [L.party, (a) => a.party], ['Order Ref', (a) => orderRefText(a)], ['Material', materialNames], ['Size', materialSizes], ['Order Rate (₹/MT)', (a) => orderRateText(a, state)],
                ['Plan Qty', plannedTotal], ['Truck', (a) => a.transport.vehicle], ['Transporter', (a) => a.transport.name],
                ...(sub === 'purchase' ? [['Bilty / LR', (a) => biltyOf(a) || biltyPending(a)]] : []), ['Status', statusText],
              ]}
            />
          </>
        }
      />
      <Tabs value={tab} onChange={(k) => { setTab(k); reset(); }} tabs={[
        { key: 'pending', label: `${L.advice} Pending`, count: state.advices.filter((a) => a.type === sub && a.arrival && !a.adviceDone && !a.arrivalRejected).length },
        { key: 'advices', label: `${L.advice}s Created`, count: rowsAll.length },
      ]} />
      <div className="card">
        {bar}
        {tab === 'pending' ? (arrived.length === 0 ? <Empty text="No arrived vehicle is waiting for an advice. Record the arrival in Vehicle Arrival first." /> : (
          <div className="tbl-scroll"><table className="tbl">
            <thead><tr><th>Action</th><th>Arrived</th><th>Truck</th><th>{sub === 'purchase' ? 'Vendor' : 'Party'}</th><th>Transporter</th><th>Order</th>{sub === 'purchase' && <th>Bilty / LR</th>}{sub === 'purchase' && <><th>Material (from bill)</th><th>Size</th></>}<th>Order Rate (₹/MT)</th>{hasTat && <th>TAT</th>}</tr></thead>
            <tbody>
              {shown.map((a) => (
                <tr key={a.id}>
                  <td className="acts"><button className="btn primary sm" disabled={!can(sub, 'inventory', 'create')} title={can(sub, 'inventory', 'create') ? '' : 'You do not have permission for this step'} onClick={() => setFinishing(a.id)}><Ico name="action" />Action</button></td>
                  <td>{fmtDT(a.arrival.time)}<div className="muted">{a.arrival.by}</div></td>
                  <td><span className="truck sm">{a.transport.vehicle}</span></td>
                  <td>{a.party || '—'}<SpecialTag on={a.special} remark={a.specialRemark} /><AdvanceTag on={/advance/i.test(a.payTerms || '')} /></td><td>{a.transport.name}</td>
                  <td>{orderRefText(a) || '—'}</td>
                  {sub === 'purchase' && <td>{a.arrival.biltyNo || '—'}</td>}
                  {sub === 'purchase' && <td className="clip reveal-cell"><SeeMoreCell value={materialNames(a) || '—'} /></td>}
                  {sub === 'purchase' && <td className="clip reveal-cell"><SeeMoreCell value={materialSizes(a) || '—'} limit={18} /></td>}
                  <td>{orderRateText(a, state)}</td>
                  {hasTat && <td>{tatOf(a)?.late ? <span className="badge red">{tatStatusText(tatOf(a), fmtWeekDT)}</span> : tatStatusText(tatOf(a), fmtWeekDT)}</td>}
                </tr>
              ))}
            </tbody>
          </table></div>
        )) : rows.length === 0 ? <Empty text="No records found." /> : (
          <div className="tbl-scroll"><table className="tbl">
            <thead><tr><th>Action</th><th>Advice</th><th>{L.party}</th><th>Material</th><th>Size</th><th>Order Rate (₹/MT)</th><th>Plan Qty</th><th>Truck</th><th>Transporter</th>{sub === 'purchase' && <th>Bilty / LR</th>}<th>Status</th></tr></thead>
            <tbody>
              {shown.map((a) => (
                <tr key={a.id}>
                  <td className="acts">
                    <button className="btn sm" onClick={() => setView(a.id)}><Ico name="view" />View</button>
                    {canEditAdvice(a) && can(sub, 'inventory', 'create') && <button className="btn sm" onClick={() => setEditing(a.id)}><Ico name="edit" />Edit</button>}
                  </td>
                  <td><b>{a.no}</b><div className="muted">{fmtDT(a.date)}</div>{adviceMaker(a) && <div className="muted">{adviceMaker(a)}</div>}</td>
                  <td>{a.party}<SpecialTag on={a.special} remark={a.specialRemark} /><AdvanceTag on={/advance/i.test(a.payTerms || '')} /></td>
                  <td className="clip reveal-cell"><SeeMoreCell value={materialNames(a)} /></td><td className="clip reveal-cell"><SeeMoreCell value={materialSizes(a)} limit={18} /></td>
                  <td>{orderRateText(a, state)}</td>
                  <td>{plannedTotal(a)}</td>
                  <td><span className="truck sm">{a.transport.vehicle}</span></td>
                  <td>{a.transport.name}</td>
                  {sub === 'purchase' && <td>{biltyOf(a) || <span className="muted">{biltyPending(a)}</span>}</td>}
                  <td><Badge a={a} /></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        {pager}
      </div>

      {sel && (
        <Modal title={`${sel.no} – Details`} wide onClose={() => setView(null)}>
          <div style={{ textAlign: 'right', marginBottom: 6 }}><PrintSlipButton a={sel} title={sel.type === 'purchase' ? 'Unloading Advice' : 'Loading Advice'} rate /></div>
          <AdviceSummary a={sel} rate orderBox />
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
              <div className="kv"><span>Quotation</span><b>{peek.o.quotationNo || '—'}</b></div>
            </>
          )}
          <h4>Items</h4>
          {peek.openQty ? (
            <div className="alert info">This order came from AutoRocket without material. Press <b>Action</b> and enter the items and qty for this truck. The order stays here for more trucks until it is closed (Sales Order → View → Close Order).</div>
          ) : (
            <table className="tbl mini">
              <thead><tr><th>Product</th><th>Size</th><th>Ordered</th><th>Left to plan</th><th>Rate (₹/MT)</th></tr></thead>
              <tbody>{peek.items.map((i, n) => <tr key={n}><td>{baseName(i.desc)}</td><td>{i.size}</td><td>{q3(i.qty)}</td><td>{q3(i.left)}</td><td>{rateText(i.rate)}</td></tr>)}</tbody>
            </table>
          )}
          {can(sub, 'inventory', 'create') && <div style={{ marginTop: 12 }}><button className="btn primary" onClick={() => { setActing(peek); setPeek(null); }}><Ico name="action" />Action</button></div>}
        </Modal>
      )}
      {finishing && state.advices.find((x) => x.id === finishing) && (
        <AdviceDetail advice={state.advices.find((x) => x.id === finishing)} onCancel={() => setFinishing(null)}>
          {(advice) => <CreateModal sub={sub} finish advice={advice} onClose={() => setFinishing(null)} />}
        </AdviceDetail>
      )}
      {acting && <CreateModal sub={sub} source={acting} onClose={() => setActing(null)} />}
      {editing && state.advices.find((a) => a.id === editing && canEditAdvice(a)) && (
        <AdviceDetail advice={state.advices.find((a) => a.id === editing)} onCancel={() => setEditing(null)}>
          {(advice) => <CreateModal sub={sub} advice={advice} onClose={() => setEditing(null)} />}
        </AdviceDetail>
      )}
    </>
  );
}

// Fields an advice takes over from the chosen Sales Order / PO.
const fromOrder = (sub, o, f) => {
  // a Sales Order without material (AutoRocket import) starts with one empty row – items are entered here
  // Sales: the rows start empty – the user picks each product / size / type loaded on this truck (the order has only the product and its qty)
  const items = o.items.length && sub === 'purchase'
    ? o.items.map((i) => ({ desc: i.desc, size: i.size, grade: i.grade, reqQty: i.qty, planQty: i.qty, ...(sub === 'purchase' && o.po?.rate ? { rate: o.po.rate } : {}) }))
    : [{ ...emptyItem }];
  const reqQty = o.items.reduce((s, i) => s + Number(i.qty || 0), 0) || '';
  if (sub === 'purchase') {
    return { ...f, orderRef: o.po?.no || o.no, party: o.vendor || o.po?.supplier || '', acName: o.po?.acName || '', rate: o.po?.rate || '', reqQty, items, freightTerms: o.po?.freightTerms || o.freightTerms || f.freightTerms };
  }
  return {
    ...f, orderRef: o.no, party: o.party, acName: o.acName || '', rate: o.items[0]?.rate || '', reqQty, items,
    freightTerms: 'ex', // Sales advice is always Ex-Works, whatever the Sales Order says
    billingInfo: { ...f.billingInfo, party: o.billingInfo?.party || o.party, address: o.billingInfo?.address || '', gst: o.billingInfo?.gst || '' },
    remarks: { ...f.remarks, customer: o.remarks || f.remarks.customer },
  };
};

// Advice can be corrected until Loading / Unloading is recorded – after that the actual items are fixed.
// An advice stays editable until its estimate / invoice is made (Invoice & Document Verification)
export const canEditAdvice = (a) => !a.estimate && !a.billing;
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
// the numbers of a size text: "98-100X1.20" -> [98, 100, 1.2], "148 × 150" -> [148, 150]
const sizeNums = (t) => (String(t || '').match(/\d+(?:\.\d+)?/g) || []).map(Number);
/**
 * The Master → Products item a bill line is: its size (+ thickness) has the same numbers as the product's size, e.g. a bill line
 * "148 × 150", thickness 1.60 is the product with size "148-150X1.60". Returns the product, or undefined when none / not sure.
 */
const matchByBill = (items, line) => {
  const n = sizeNums(line.size);
  const th = Number(line.thickness);
  if (th > 0 && n[n.length - 1] !== th) n.push(th);
  if (n.length < 2) return undefined;
  const hit = items.filter((m) => { const k = sizeNums(m.size); return k.length === n.length && k.every((v, i) => v === n[i]); });
  if (hit.length <= 1) return hit[0];
  const word = String(line.desc || '').toLowerCase().replace(/[^a-z]/g, '').slice(0, 4);
  return hit.find((m) => word && String(m.name).toLowerCase().replace(/[^a-z]/g, '').includes(word)) || hit[0];
};
const sameParty = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

export function CreateModal({ sub, onClose, advice, source, manual = false, finish = false }) {
  const { createAdvice, updateAdvice, updateOrder, state, user } = useStore();
  const L = labelsFor(sub);
  const [f, setF] = useState(() => {
    if (advice) {
      const base = fromAdvice(sub, advice);
      // an arrived truck: its order is taken from the Order Ref, or – when the party of the truck has exactly one open order – picked automatically.
      // A Sales truck's items to load come from that Sales Order.
      if (finish) {
        const open = pendingFrom(sub, state.orders || [], state.advices);
        const mine = advice.party ? open.filter((x) => sameParty(x.party, advice.party)) : [];
        const src = open.find((x) => x.ref === advice.orderRef) || (mine.length === 1 ? mine[0] : null);
        const hasItems = advice.items.some((i) => i.desc);
        if (src && (!hasItems || !advice.orderRef)) {
          const filled = fromOrder(sub, { ...src.o, items: src.items.filter((i) => i.left > 0).map((i) => ({ ...i, qty: i.left })) }, base);
          return { ...filled, transport: base.transport, items: hasItems ? base.items : filled.items };
        }
      }
      // Purchase: a line read from the supplier bill is matched with its Master product (name + size), so the Product dropdown is already filled
      if (finish && sub === 'purchase') {
        const list = (state.items || []).filter((x) => x.active && x.use === sub);
        base.items = base.items.map((it) => {
          if (!it.desc || list.some((m) => lineIsItem(it, m))) return it;
          const m = matchByBill(list, it);
          return m ? { ...it, desc: m.name, size: m.size, grade: m.grade || '' } : it;
        });
      }
      return base;
    }
    if (!source) return blank(sub);
    // new advice from a pending order: only what is still left to plan
    const o = { ...source.o, items: source.items.filter((i) => i.left > 0).map((i) => ({ ...i, qty: i.left })) };
    return fromOrder(sub, o, blank(sub));
  });
  const act = L.act; // Sales = Loading, Purchase = Unloading
  // Advice for an arrived truck made later than the TAT (Master → TAT Settings → Advice): the reason for the delay is required
  const tat = finish ? stepTat(advice, state.settings, 'inventory') : null;
  const late = !!tat?.late;
  const [lateReason, setLateReason] = useState('');
  // the arrival can be rejected instead – the truck then does not go to Gate In and leaves the Advice Pending list
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [orderNotice, setOrderNotice] = useState(null);
  const rejectArrival = () => {
    updateAdvice(advice.id, { arrivalRejected: { by: user.name, time: new Date().toISOString(), reason: rejectReason.trim() } });
    onClose();
  };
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
  // Sales: the Product list has each item with its size in the name (e.g. "MS Pipe 96 X 48 · 2.00"); the Type (Regular / J/L) is a separate dropdown
  const sizeKey = (name, size) => String(name) + '|' + String(size);
  // the product name already holds its width x height ("MS Pipe 96 X 48") and the size repeats it with the thickness ("96X48X3.00") – show the size only once
  const itemLabel = (m) => {
    const t = String(m.name).trim().split(' ');
    while (t.length > 1 && /^[0-9.xX*-]+$/.test(t[t.length - 1])) t.pop();
    return [t.join(' '), m.size].filter(Boolean).join(' ');
  };
  const salesItems = [...new Map(master.map((m) => [sizeKey(m.name, m.size), m])).values()];
  const pickSalesItem = (i, key) => {
    const hit = master.filter((m) => sizeKey(m.name, m.size) === key);
    if (!hit.length) return;
    const types = [...new Set(hit.map((m) => m.grade).filter(Boolean))];
    // Keep the first selected Type for every later item row. The user can
    // still explicitly change a row's Type from its own dropdown.
    setF((s) => ({ ...s, items: s.items.map((it, x) => (x === i ? { ...it, desc: hit[0].name, size: hit[0].size, grade: it.grade || types[0] || 'Regular' } : it)) }));
  };
  const setItem = (i, k, v) => setF((s) => ({ ...s, items: s.items.map((it, x) => (x === i ? { ...it, [k]: v } : it)) }));
  // Data entry is usually for one material type at a time. New rows inherit the
  // first row's selected Type (Regular / J/L); it can still be changed per row.
  const addItem = (copy) => setF((s) => {
    const firstType = s.items[0]?.grade || '';
    return {
      ...s,
      items: [...s.items, copy
        ? { ...emptyItem, desc: copy.desc, size: copy.size, grade: copy.grade || firstType }
        : { ...emptyItem, grade: firstType }],
    };
  });
  const buy = sub === 'purchase';
  // qty of that product on the order this advice is for
  const orderedOf = () => (pickedOrder || source)?.total || 0; // the qty on the order (the order has just the product and its qty)
  // advice for an arrived vehicle: pick the order here – it fills the party (and, for Sales, the items to load)
  const forOrders = finish || (!!advice && isMulti(advice)); // the order(s) are picked on this form
  const advicesExcl = advice ? state.advices.filter((x) => x.id !== advice.id) : state.advices; // what is left on an order, not counting this truck itself
  const allOrderSources = forOrders ? pendingFrom(sub, state.orders || [], advicesExcl) : [];
  // the party is already known from Vehicle Arrival: list only that party's open orders (all of them when it has none)
  const arrivedParty = forOrders ? advice?.party : '';
  const partyOrders = arrivedParty ? allOrderSources.filter((x) => sameParty(x.party, arrivedParty)) : [];
  const orderSources = partyOrders.length ? partyOrders : allOrderSources;
  // A party with SEVERAL open orders: this one truck can take material of each of them – every item line gets its own order (oldest first)
  const multiMode = forOrders && partyOrders.length > 1;
  const orderQ = [...partyOrders].sort((x, y) => String(x.o.date || '').localeCompare(String(y.o.date || '')));
  const round3 = (n) => Math.round(n * 1000) / 1000;
  const pickedOrder = orderSources.find((x) => x.ref === f.orderRef);
  const qtyOrders = orderQ.length ? orderQ : (source ? [source] : []);
  const clean = (v) => String(v || '').trim().toLowerCase();
  // Purchase orders normally have exact product + size rows. Sales orders may only
  // have a product, so an empty order-size means every size of that product is valid.
  const orderAllowsItem = (order, item) => {
    if (!item?.desc || !order?.o?.items?.length) return true;
    const itemName = clean(baseName(item.desc));
    const itemSize = clean(item.size);
    return order.o.items.some((line) => {
      const sameProduct = clean(baseName(line.desc)) === itemName;
      const orderSize = clean(line.size);
      return sameProduct && (!orderSize || !itemSize || orderSize === itemSize);
    });
  };
  const rowRef = (item) => item.orderRef || (!multiMode ? (f.orderRef || source?.ref || '') : '');
  const sourceFor = (ref) => qtyOrders.find((o) => o.ref === ref);
  // The party has no other open order to take the rest: this order may go up to 1 MT over what is left. With several orders it must be split.
  const EXTRA_LIMIT = qtyOrders.length <= 1 ? 1 : 0;
  const usedOn = (ref, items = f.items) => items
    .filter((item) => rowRef(item) === ref)
    .reduce((total, item) => total + (Number(item.planQty) || 0), 0);
  const remainingForRow = (index, items = f.items) => {
    const item = items[index];
    const order = sourceFor(rowRef(item));
    if (!order) return null;
    const alreadyOnOtherRows = usedOn(order.ref, items) - (Number(item.planQty) || 0);
    return round3(Math.max(0, Number(order.left || 0) + EXTRA_LIMIT - alreadyOnOtherRows));
  };
  const allocationOver = qtyOrders.some((order) => usedOn(order.ref) > Number(order.left || 0) + EXTRA_LIMIT + 0.0001);
  const rateOfSrc = (src, item) => {
    const line = item && src?.o?.items?.find((x) => orderAllowsItem({ o: { items: [x] } }, item) && Number(x.rate) > 0);
    return Number(line?.rate) || Number(src?.o?.items?.find((x) => Number(x.rate) > 0)?.rate) || Number(src?.o?.po?.rate) || 0;
  };
  const setPlanQty = (index, value) => {
    const item = f.items[index];
    const order = sourceFor(rowRef(item));
    const maxForThisRow = remainingForRow(index);
    const entered = Number(value) || 0;
    setItem(index, 'planQty', value);
    if (!order || maxForThisRow == null || entered <= maxForThisRow + 0.0001) return;
    const extra = round3(entered - maxForThisRow);
    const nextOrders = qtyOrders
      .filter((candidate) => candidate.ref !== order.ref && orderAllowsItem(candidate, item) && round3(candidate.left - usedOn(candidate.ref)) > 0)
      .map((candidate) => candidate.ref);
    setOrderNotice({
      row: index,
      message: EXTRA_LIMIT
        ? `${order.ref} allows at most ${maxForThisRow} MT for this truck (pending ${round3(maxForThisRow - EXTRA_LIMIT)} MT + ${EXTRA_LIMIT} MT extra, as this party has no other order). ${extra} MT is more than that.`
        : `${order.ref} has only ${maxForThisRow} MT left for this truck. ${extra} MT is extra. Add the same item in a new row and select ${nextOrders.length ? nextOrders.join(' / ') : 'another order with this item and size'}.`,
    });
  };
  useEffect(() => {
    if (!orderNotice) return undefined;
    const timer = window.setTimeout(() => setOrderNotice(null), 10000);
    return () => window.clearTimeout(timer);
  }, [orderNotice]);
  useEffect(() => {
    if (!multiMode || !f.items.some((i) => !orderQ.some((o) => o.ref === i.orderRef))) return;
    const first = (orderQ.find((o) => o.left > 0) || orderQ[0]).ref;
    setF((s) => ({ ...s, items: s.items.map((i) => (orderQ.some((o) => o.ref === i.orderRef) ? i : { ...i, orderRef: first })) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [multiMode, f.items.length]);
  const pickOrderRef = (ref) => setF((s) => {
    const src = orderSources.find((x) => x.ref === ref);
    if (!src) return { ...s, orderRef: '' };
    const filled = fromOrder(sub, { ...src.o, items: src.items.filter((i) => i.left > 0).map((i) => ({ ...i, qty: i.left })) }, s);
    const keepItems = s.items.some((i) => i.desc);
    return { ...filled, transport: s.transport, items: keepItems ? s.items : filled.items };
  });
  const vendorList = (state.vendors || []).filter((v) => v.type === (buy ? 'Purchase' : 'Sales'));
  const transporterList = (state.vendors || []).filter((v) => v.type === 'Transport');
  const sameMasterName = (left, right) => String(left || '').trim().toLowerCase() === String(right || '').trim().toLowerCase();
  const partyMaster = vendorList.find((v) => sameMasterName(v.name, f.party));
  const transporterMaster = transporterList.find((v) => sameMasterName(v.name, f.transport?.name));
  const blankPartyInfo = { contact: '', mobile: '', email: '', address: '', gst: '' };
  const setTransport = (key, value) => setF((s) => ({ ...s, transport: { ...s.transport, [key]: value } }));
  const setVendorInfo = (key, value) => setF((s) => ({ ...s, vendorInfo: { ...blankPartyInfo, ...(s.vendorInfo || {}), [key]: value } }));
  // Selecting a Master party only reads its details. A party outside Master can
  // carry temporary contact details on this advice until the owner adds it.
  const pickVendor = (name) => setF((s) => {
    const v = vendorList.find((x) => sameMasterName(x.name, name));
    return { ...s, party: name, vendorInfo: v ? { contact: v.contactName || '', mobile: v.mobile || '', email: v.email || '', address: v.address || '', gst: v.gst || '' } : blankPartyInfo };
  });
  const valid = f.party && f.transport?.name && f.transport?.vehicle && f.transport?.driver && (!source || f.orderRef) && (!multiMode || f.items.every((i) => i.orderRef)) && f.items.every((i) => i.desc && i.planQty && (buy || i.grade)) && !allocationOver && (!late || lateReason.trim()); // Sales: the Type is needed so the stock of the right type goes down

  const save = () => {
    const data = {
      ...f, manual: advice ? advice.manual : manual, rate: Number(f.rate) || 0, reqQty: Number(f.reqQty) || 0,
      // freight amount applies only when the freight cost is on our side
      freight: weBear ? Number(f.freight) || 0 : 0,
      items: f.items.map((i) => ({ ...i, feet: buy ? undefined : (Number(i.feet) || 0), reqQty: Number(i.reqQty) || 0, planQty: Number(i.planQty) || 0, ...(i.rate !== undefined ? { rate: Number(i.rate) || 0 } : {}) })),
    };
    if (multiMode) {
      // every line carries its order and that order's rate; the advice's own order ref / rate are those of the first line
      const distinct = [...new Set(data.items.map((i) => i.orderRef).filter(Boolean))];
      data.items = data.items.map((i) => {
        const rate = rateOfSrc(orderQ.find((o) => o.ref === i.orderRef), i) || Number(i.rate) || 0;
        const { orderRef, ...rest } = i;
        return { ...rest, ...(distinct.length > 1 ? { orderRef } : {}), ...(rate ? { rate } : {}) };
      });
      data.orderRef = distinct[0] || data.orderRef;
      data.rate = Number(data.items[0]?.rate) || data.rate;
      data.reqQty = round3(distinct.reduce((t, ref) => t + (Number(orderQ.find((o) => o.ref === ref)?.left) || 0), 0));
    }
    // keep the order's payment terms / special-party mark on the advice (pages that do not get the orders still show it)
    const oi = orderInfos(state.orders, state.advices, { type: sub, orderRef: data.orderRef, items: data.items });
    if (oi.length) {
      data.payTerms = [...new Set(oi.map((x) => (sub === 'purchase' ? (x.advance ? x.payText || 'Advance Payment' : '') : x.payText)).filter(Boolean))].join(' / ');
      data.special = oi.some((x) => x.special);
      data.specialRemark = oi.find((x) => x.special)?.specialRemark || '';
    }
    if (advice && finish) {
      // the order's first advice verifies it: it moves to Order Verification → Verified
      oi.forEach((x) => { if (x.o && !x.o.verified && !x.o.rejection) updateOrder(x.o.id, { verified: { by: 'Auto', time: new Date().toISOString(), remark: 'Auto – first advice made' } }); });
      updateAdvice(advice.id, { ...data, adviceDone: true, adviceBy: user.name, adviceTime: new Date().toISOString(), ...(late ? { adviceLate: { reason: lateReason.trim(), lateMin: tat.lateMin } } : {}) });
      return onClose();
    }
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
    <Modal title={finish ? `Create ${L.advice} – ${advice.transport.vehicle}` : advice ? `Edit ${L.advice} – ${advice.no}` : `Create ${manual ? 'Manual ' : ''}${L.advice}${source ? ` – ${source.ref}` : ''}`} wide onClose={onClose}
      footer={rejecting
        ? <><button className="btn" onClick={() => setRejecting(false)}>Back</button><button className="btn danger" onClick={rejectArrival}>Reject Arrival</button></>
        : <>{finish && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={() => setRejecting(true)}>Reject Arrival</button>}<ModalFooter onClose={onClose} onSave={save} disabled={!valid} label={advice && !finish ? 'Save Changes' : 'Create Advice'} /></>}>
      {rejecting && (
        <div className="action-box">
          <b>Reject this vehicle's arrival?</b>
          <p className="muted" style={{ margin: '4px 0 8px' }}>No advice is made, the vehicle does not go to Gate In and it will not come inside. It moves to <b>Vehicle Arrival → Rejected</b>.</p>
          <Field label="Reason for rejection (optional)"><textarea rows={2} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="e.g. Wrong material / order already completed / vehicle not allowed" autoFocus /></Field>
        </div>
      )}
      {!rejecting && late && (
        <div className="action-box">
          <div className="alert warn">This advice is late – the TAT was <b>{tat.rule.value} {tat.rule.unit}</b> after arrival and it is late by <b>{minText(tat.lateMin)}</b>.</div>
          <Field label="Reason for the delay *"><textarea rows={2} value={lateReason} onChange={(e) => setLateReason(e.target.value)} placeholder="Why was the advice not made in time?" /></Field>
        </div>
      )}

      {transporterMaster && (
        <>
          <h4>Transporter Details</h4>
          <PartyCard name={f.transport.name} type="Transport" style={{ marginBottom: 12 }} />
        </>
      )}
      {finish && !multiMode && (
        <div className="form-grid">
          {orderSources.length === 1 && f.orderRef === orderSources[0].ref
            // the party has just one open order and it is already picked: nothing to choose, so no dropdown
            ? <Field label={buy ? 'Purchase Order' : 'Sales Order'} hint="The only open order of this party – picked automatically"><input value={orderSources[0].label} readOnly /></Field>
            : (
              <Field label={buy ? 'Purchase Order' : 'Sales Order'} hint="Pick the order this vehicle is for">
                <Select value={f.orderRef} onChange={(e) => pickOrderRef(e.target.value)}>
                  <option value="">— Select order —</option>
                  {orderSources.map((x) => <option key={x.ref} value={x.ref}>{x.label}</option>)}
                </Select>
              </Field>
            )}
        </div>
      )}
      {multiMode && (
        <>
          <h4>Open orders of {arrivedParty}</h4>
          <p className="muted" style={{ margin: '0 0 6px' }}>This party has {orderQ.length} orders pending. One truck can take material of each: pick the order of every line below (the oldest order first). Qty above an order's pending can be moved to the next order.</p>
          <table className="tbl mini">
            <thead><tr><th>Order</th><th>Date</th><th>Rate (₹/MT)</th><th>Ordered</th><th>Pending</th><th>On this truck</th><th>After this truck</th></tr></thead>
            <tbody>
              {orderQ.map((o) => {
                const here = round3(usedOn(o.ref)); const after = round3(o.left - here);
                return (
                  <tr key={o.ref}>
                    <td><b>{o.ref}</b></td><td>{fmtDate(o.o.date)}</td><td>{rateOfSrc(o) ? rateOfSrc(o).toLocaleString('en-IN') : '—'}</td>
                    <td>{o.total}</td><td><b>{o.left}</b></td><td>{here || '—'}</td><td className={after < 0 ? 'tone-red' : ''}><b>{after}</b>{after < 0 && ' – more than pending'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {[...new Set(f.items.map((i) => i.orderRef).filter(Boolean))].map((ref) => <OrderBox key={ref} info={orderInfo(state.orders, state.advices, { type: sub, orderRef: ref })} />)}
        </>
      )}
      {finish && !multiMode && f.orderRef && <OrderBox info={orderInfo(state.orders, state.advices, { type: sub, orderRef: f.orderRef })} />}
      {finish && !multiMode && pickedOrder && (
        <>
          <h4>Order Items</h4>
          <div className="grid2">
            {buy && <div className="kv"><span>PO No.</span><b>{pickedOrder.ref}</b></div>}
            <div className="kv"><span>Order Date</span><b>{fmtDate(pickedOrder.o.date)}</b></div>
            {pickedOrder.o.deliveryDate && <div className="kv"><span>Delivery By</span><b>{fmtDate(pickedOrder.o.deliveryDate)}</b></div>}
            {pickedOrder.o.custRef && <div className="kv"><span>Customer PO / Ref</span><b>{pickedOrder.o.custRef}</b></div>}
          </div>
          <table className="tbl mini">
            <thead><tr><th>Item</th>{buy ? <th>Size</th> : <th>Type</th>}<th>Ordered</th><th>Left to plan</th></tr></thead>
            <tbody>{pickedOrder.items.map((i, x) => <tr key={x}><td>{baseName(i.desc)}</td>{buy ? <td>{i.size}</td> : <td>{i.grade || "Regular"}</td>}<td>{q3(i.qty)}</td><td><b>{q3(i.left)}</b></td></tr>)}</tbody>
          </table>
        </>
      )}
      <h4>1. {L.party} Details</h4>
      <div className="form-grid">
        {finish && arrivedParty && sameParty(f.party, arrivedParty)
          ? <Field label={`${L.party} / Party Name`} hint="Taken from Vehicle Arrival"><input value={f.party} readOnly /></Field>
          : partyMaster
            ? <Field label={`${L.party} / Party Name`} hint="Saved in Master – details cannot be edited here"><div style={{ display: 'flex', gap: 6 }}><input value={f.party} readOnly /><button type="button" className="btn sm" onClick={() => setF((s) => ({ ...s, party: '', vendorInfo: blankPartyInfo }))}>Change</button></div></Field>
            : I(`${L.party} / Party Name *`, f.party, pickVendor, { options: vendorList.map((v) => v.name) })}
        {partyMaster ? <PartyCard name={f.party} type={buy ? 'Purchase' : 'Sales'} /> : f.party.trim() && <>
          <Field label="Contact person"><input value={f.vendorInfo?.contact || ''} onChange={(e) => setVendorInfo('contact', e.target.value)} /></Field>
          <Field label="Mobile number"><input inputMode="numeric" value={f.vendorInfo?.mobile || ''} onChange={(e) => setVendorInfo('mobile', e.target.value.replace(/\D/g, '').slice(0, 10))} /></Field>
          <Field label="GST number"><input value={f.vendorInfo?.gst || ''} onChange={(e) => setVendorInfo('gst', e.target.value.toUpperCase())} /></Field>
          <Field label="Email"><input value={f.vendorInfo?.email || ''} onChange={(e) => setVendorInfo('email', e.target.value)} /></Field>
          <Field label="Address" span={2}><input value={f.vendorInfo?.address || ''} onChange={(e) => setVendorInfo('address', e.target.value)} /></Field>
        </>}
      </div>

      <h4>2. Transport Details</h4>
      <div className="form-grid">
        {transporterMaster
          ? <Field label="Transporter" hint="Saved in Master – only vehicle and driver can be changed here"><div style={{ display: 'flex', gap: 6 }}><input value={f.transport.name} readOnly /><button type="button" className="btn sm" onClick={() => setF((s) => ({ ...s, transport: { ...s.transport, name: '', vehicle: '', driver: '', mobile: '' } }))}>Change</button></div></Field>
          : <Field label="Transporter name *"><Combo value={f.transport.name} onChange={(value) => setTransport('name', value)} options={transporterList.map((v) => v.name)} placeholder="Select or enter transporter" /></Field>}
        <Field label="Vehicle number *"><input value={f.transport.vehicle} onChange={(e) => setTransport('vehicle', e.target.value.toUpperCase())} placeholder="CG04 AB 1234" /></Field>
        <Field label="Driver name *"><input value={f.transport.driver} onChange={(e) => setTransport('driver', e.target.value)} /></Field>
        {!transporterMaster && <Field label="Driver mobile"><input inputMode="numeric" value={f.transport.mobile} onChange={(e) => setTransport('mobile', e.target.value.replace(/\D/g, '').slice(0, 10))} /></Field>}
      </div>

      <h4>3. Freight</h4>
      <div className="form-grid">
        <Field label="Freight Terms (EX / FOR) *" hint={weBear ? 'Freight is on our side' : 'Freight is paid by the other party'}>
          <Select value={f.freightTerms} onChange={(e) => set('freightTerms', e.target.value)} disabled={TERMS[sub].length === 1}>
            {TERMS[sub].map((t) => <option key={t} value={t}>{termsText(sub, t)}</option>)}
          </Select>
        </Field>
      </div>

      {orderNotice && (
        <div className="alert warn" role="alert" style={{ position: 'sticky', top: 8, zIndex: 3, boxShadow: '0 8px 22px rgba(110,75,0,.16)' }}>
          <b>Order quantity limit:</b> {orderNotice.message}
          {f.items[orderNotice.row] && <button type="button" className="btn sm" style={{ marginLeft: 10 }} onClick={() => { addItem(f.items[orderNotice.row]); setOrderNotice(null); }}>+ Add same item</button>}
          <button type="button" className="icon-btn" title="Close" style={{ float: 'right' }} onClick={() => setOrderNotice(null)}>×</button>
        </div>
      )}
      <h4>4. Item-wise {act} Details</h4>
      <table className="tbl mini">
        <thead><tr>{multiMode && <th>Order *</th>}<th>Product *</th>{!buy && <th>Type *</th>}{!buy && <th>Pipe Feet</th>}{!buy && !multiMode && <th>Qty</th>}<th>Planned *</th>{buy && <th>Thickness</th>}<th /></tr></thead>
        <tbody>
          {f.items.map((it, i) => (
            <tr key={i}>
              {multiMode && (
                <td>
                  <Select value={it.orderRef || ''} onChange={(e) => setItem(i, 'orderRef', e.target.value)}>
                    {orderQ.filter((o) => o.ref === it.orderRef || orderAllowsItem(o, it)).map((o) => <option key={o.ref} value={o.ref}>{o.ref} · pending {o.left}</option>)}
                  </Select>
                </td>
              )}
              {buy ? (
                <td>
                  <Select value={master.find((m) => lineIsItem(it, m))?.id || ''} onChange={(e) => pickItem(i, e.target.value)}>
                    <option value="">{master.length ? '— Pick product —' : '— No products —'}</option>
                    {master.map((m) => <option key={m.id} value={m.id}>{itemLabel(m)}</option>)}
                  </Select>
                </td>
              ) : (
                <>
                  {/* Sales: the item (with its size) and its Type – the stock of that item + type goes down when it is loaded */}
                  <td>
                    <Select value={salesItems.some((m) => sizeKey(m.name, m.size) === sizeKey(it.desc, it.size)) ? sizeKey(it.desc, it.size) : ''} onChange={(e) => pickSalesItem(i, e.target.value)}>
                      <option value="">{master.length ? '— Pick product —' : '— No products —'}</option>
                      {salesItems.map((m) => <option key={m.id} value={sizeKey(m.name, m.size)}>{itemLabel(m)}</option>)}
                    </Select>
                  </td>
                  <td>
                    <Select value={it.grade || ''} onChange={(e) => setItem(i, 'grade', e.target.value)}>
                      <option value="">— Type —</option>
                      <option value="Regular">Regular</option>
                      <option value="J/L">J/L</option>
                    </Select>
                  </td>
                  <td><input type="number" min="0" step="0.01" value={it.feet ?? ''} onChange={(e) => setItem(i, 'feet', e.target.value)} placeholder="Feet" style={{ width: 80 }} /></td>
                  {!multiMode && <td><b>{orderedOf(it) || '—'}</b></td>}
                </>
              )}
              {['planQty'].map((k) => (
                <td key={k}>
                  <input type={k.endsWith('Qty') ? 'number' : 'text'} value={it[k]} onChange={(e) => setPlanQty(i, e.target.value)} />
                </td>
              ))}
              {buy && (
                <>
                  <td><input value={it.thickness ?? ''} onChange={(e) => setItem(i, 'thickness', e.target.value)} style={{ width: 70 }} /></td>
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
      {!buy && !multiMode && (pickedOrder || source) && (() => {
        const ord = pickedOrder || source;
        const here = f.items.reduce((t, i) => t + (Number(i.planQty) || 0), 0);
        const before = Math.round((Number(ord.total || 0) - Number(ord.left || 0)) * 1000) / 1000;
        const left = Math.round((Number(ord.left || 0) - here) * 1000) / 1000;
        const overLimit = left < -EXTRA_LIMIT - 0.0001;
        return (
          <div className={`alert ${overLimit ? 'warn' : 'info'}`}>
            Order qty <b>{ord.total}</b> · planned on earlier advices <b>{before}</b> · planned on this truck <b>{Math.round(here * 1000) / 1000}</b> · left after this truck <b>{left}</b>
            {left < 0 && !overLimit && ` – ${-left} MT extra (up to ${EXTRA_LIMIT} MT extra is allowed as this party has no other order)`}
            {overLimit && (EXTRA_LIMIT ? ` – only up to ${EXTRA_LIMIT} MT extra is allowed` : ' – this truck plans more than the order')}
          </div>
        );
      })()}
      <button className="btn sm" onClick={addItem}><Ico name="add" />Add item</button>

    </Modal>
  );
}
