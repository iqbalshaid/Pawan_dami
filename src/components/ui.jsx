import React, { useState } from 'react';
import { STAGES, actOf, commonUnit, isMulti, labelsFor, minText, orderInfo, orderInfos, orderRefText, stageLabel, termsOf, termsText, unitOf } from '../data.js';
import { useStore } from '../store.jsx';

import { fmtDT, fmtDate, inr } from './format.js';

export { fmtDT }; // lives in format.js; still importable from here
export const toLocalInput = (iso) => {
  const d = iso ? new Date(iso) : new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
// Purchase: supplier's bilty arrives with the truck and is recorded at Gate-In.
export const biltyOf = (a) => (a.type === 'purchase' ? a.gateIn?.biltyNo || (a.gateIn?.biltyPhoto ? 'Photo uploaded' : '') : '') || '';
export const biltyPending = (a) => (a.type === 'purchase' ? 'Issued at Gate-In' : '');
export const kg =(n) => (n || n === 0 ? Number(n).toLocaleString('en-IN') + ' kg' : '—');
// Net weight is known when both weights carry a number (typed, or read from the slip photo).
export const netOf = (a) =>
  typeof a.final?.weight === 'number' && typeof a.tare?.weight === 'number' ? Math.abs(a.final.weight - a.tare.weight) : null;
export const netText = (a) => (netOf(a) != null ? kg(netOf(a)) : 'See slip photo');
// A weighment shows its number whenever one is stored (typed, or read from the slip photo).
export const wtLabel = (r) => (!r ? '—' : typeof r.weight === 'number' ? kg(r.weight) : r.method === 'photo' ? 'In slip photo' : kg(r.weight));
const wtText = wtLabel;
/** A quantity always with 3 digits after the dot: 5.14 → 5.140, 1.232 → 1.232 (display only). */
export const q3 = (v) => {
  if (v === '' || v == null) return v;
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) : v;
};
export const plannedTotal = (a) => a.items.reduce((s, i) => s + Number(i.planQty || 0), 0);
// What actually went on / came off the truck: `loadQty` is set at Loading/Unloading end (edited items,
// extra items added there have planQty 0). Before that it is the plan.
export const hasLoadQty = (a) => a.items.some((i) => i.loadQty != null);
export const loadedTotal = (a) => Math.round(a.items.reduce((s, i) => s + Number(i.loadQty ?? i.planQty ?? 0), 0) * 1000) / 1000;
// Material and Size as two separate table columns (row N of one matches row N of the other)
/** Product name without its size: "MS Strip 198-200" → "MS Strip", "MS Pipe 96 X 48" → "MS Pipe" (the size has its own column). */
export const baseName = (desc) => {
  const d = String(desc || '').trim();
  return d.replace(/\s*[([].*$/, '').replace(/\s+\d.*$/, '').trim() || d;
};
/** Who made this advice: the Loading / Unloading Advice maker, else whoever recorded its arrival / created it. */
export const adviceMaker = (a) => a.adviceBy || a.createdBy || a.arrival?.by || '';
export const materialNames = (a) => [...new Set(a.items.map((i) => baseName(i.desc)).filter(Boolean))].join(', ') || '—';
export const materialSizes = (a) => a.items.map((i) => i.size || '—').join(', ') || '—';
/** Material once, then its sizes: "MS Pipe - 50X50X1.60, 38X38X1.60" (a second material gets its own group, "MS Strip - 148X2.00"). */
export const materialText = (a) => {
  const groups = new Map();
  (a.items || []).forEach((i) => {
    const name = baseName(i.desc) || String(i.desc || '').trim();
    if (!name) return;
    if (!groups.has(name)) groups.set(name, []);
    const size = String(i.size || '').trim();
    if (size && !groups.get(name).includes(size)) groups.get(name).push(size);
  });
  return groups.size ? [...groups].map(([name, sizes]) => (sizes.length ? `${name} - ${sizes.join(', ')}` : name)).join(' | ') : '—';
};

// TARE_DONE's label depends on this specific truck's purpose (loading vs unloading),
// not the subsystem, so Badge takes the whole advice rather than just stage+type.
/** The status words a Badge shows – also used for CSV / PDF exports. */
export const statusText = (a) => (a.stage === 'TARE_DONE' ? actOf(a) : stageLabel(a.stage, a.type));

export function Badge({ a }) {
  const s = STAGES[a.stage];
  return <span className={`badge ${s.tone}`}>{statusText(a)}</span>;
}

// `icon` (optional) = a node shown in a tinted box before the title
export function Modal({ title, sub, icon, onClose, children, wide, footer, className = '' }) {
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''} ${className}`}>
        <div className={`modal-head${sub ? ' has-sub' : ''}`}>
          {icon && <span className="modal-ic">{icon}</span>}
          <div style={icon ? { flex: 1 } : undefined}><h3>{title}</h3>{sub && <p className="modal-sub">{sub}</p>}</div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children, span = 1, hint }) {
  return (
    <label className="field" style={{ gridColumn: `span ${span}` }}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Empty({ text }) {
  return <div className="empty">{text}</div>;
}

export function PageHead({ title, sub, right }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      <div>{right}</div>
    </div>
  );
}

/** Photo upload OR manual entry – value is a dataURL string ('' when none) */
/**
 * Picked image → small JPEG data URL (longest side 1280 px). A phone photo is 3–5 MB; saved as it is, it would travel with
 * every page the record is on and make the whole system slow. After this it is about 100–250 KB. Other files: read as they are.
 */
export const fileToDataUrl = (file, max = 1280, quality = 0.72) =>
  new Promise((ok, fail) => {
    const read = () => { // the file as it is (non-images, or an image the browser could not decode)
      const r = new FileReader();
      r.onerror = () => fail(new Error('Could not read the file'));
      r.onload = () => ok(String(r.result));
      r.readAsDataURL(file);
    };
    if (!file.type.startsWith('image/')) return read();
    // decode from an object URL (a 12 MP phone photo is not copied into memory as text first – that failed on phones / tablets)
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => {
      URL.revokeObjectURL(url);
      // e.g. an iPhone HEIC photo the browser cannot open: a small file is kept as it is, a big one is refused
      if (file.size <= 1.5 * 1024 * 1024) read(); else fail(new Error('This photo format cannot be used – take the photo with the camera button or choose a JPEG / PNG'));
    };
    img.onload = () => {
      try {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        ok(c.toDataURL('image/jpeg', quality));
      } catch (e) { fail(e); } finally { URL.revokeObjectURL(url); }
    };
    img.src = url;
  });

/**
 * Photo field: "Take photo" opens the camera, "Choose photo" opens the gallery / files (a single input with capture= opens ONLY the camera
 * on a phone and does nothing useful on many tablets). A photo that cannot be read shows a message instead of failing silently.
 */
// phone / tablet (touch screen) = has a camera to take a photo with; a desktop only chooses a file
const hasTouch = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

export function PhotoInput({ value, onChange, max, quality, pdf }) {
  const [err, setErr] = useState('');
  const touch = hasTouch();
  const pick = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = ''; // the same photo can be picked again
    if (!f) return;
    setErr('');
    if (f.type === 'application/pdf' && f.size > 5 * 1024 * 1024) return setErr('The PDF is too big – keep it under 5 MB');
    try {
      onChange(await fileToDataUrl(f, max, quality)); // a bigger max / quality for a printed bill the AI has to read
    } catch (x) {
      setErr(x?.message || 'Could not use this photo – try another one');
    }
  };
  return (
    <div className="photo">
      {value ? (
        <div className="photo-prev">
          {value.startsWith('data:application/pdf')
            ? <a href={value} target="_blank" rel="noreferrer">📄 PDF attached – open</a>
            : <img src={value} alt="slip" />}
          <button type="button" className="btn ghost sm" onClick={() => onChange('')}>Remove</button>
        </div>
      ) : (
        <div className="photo-pick" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {touch && (
            <label className="btn sm" style={{ cursor: 'pointer' }}>
              📷 Take photo
              <input type="file" accept="image/*" capture="environment" onChange={pick} style={{ display: 'none' }} />
            </label>
          )}
          <label className="btn sm" style={{ cursor: 'pointer' }}>
            {pdf ? '🖼 Choose photo / PDF' : '🖼 Choose photo'}
            <input type="file" accept={pdf ? 'image/*,application/pdf' : 'image/*'} onChange={pick} style={{ display: 'none' }} />
          </label>
        </div>
      )}
      {err && <small style={{ color: '#c0392b', display: 'block', marginTop: 4 }}>{err}</small>}
    </div>
  );
}

const Row = ({ k, v }) => (
  <div className="kv">
    <span>{k}</span>
    <b>{v || '—'}</b>
  </div>
);

/** Rate (₹/MT) of an advice: its own rate, the rate on its items, or – for an arrived truck – the rate on its order. 0 when unknown. */
export const rateOfAdvice = (a, state) =>
  Number(a.rate) || Number(a.items.find((i) => Number(i.rate) > 0)?.rate) || Number(orderInfo(state.orders, state.advices, a)?.rate) || 0;
export const rateText = (r) => (Number(r) > 0 ? Number(r).toLocaleString('en-IN') : '—');
/** A truck can serve multiple orders, so label every displayed rate with its own order. */
export const orderRateText = (a, state) => {
  const infos = orderInfos(state.orders, state.advices, a);
  if (infos.length) return infos.map((info) => `${info.ref}: ${rateText(info.rate)}`).join(' / ');
  const rates = [...new Set((a.items || []).map((i) => Number(i.rate)).filter((r) => r > 0))];
  return rates.length ? rates.map(rateText).join(' / ') : rateText(rateOfAdvice(a, state));
};

/** Pink "★ Special Party" marker – shown next to the party name wherever it appears. */
export const SpecialTag = ({ on, remark }) => (on ? <span className="badge special" title={remark || 'Special party'}>★ Special Party</span> : null);
/** Teal "Advance Payment" marker. */
export const AdvanceTag = ({ on }) => (on ? <span className="badge advance">Advance Payment</span> : null);

/** Advance money entered in the estimate (per advance order) – it is taken off the bill's To receive / To pay. */
export const advanceLinesOf = (x) => x.billing?.advanceLines || x.estimate?.advanceLines || x.accounts?.estimate?.advanceLines || [];
export const advanceOf = (x) => Math.round((Number(x.billing?.advance ?? x.estimate?.advance ?? x.accounts?.estimate?.advance ?? 0) || 0) * 100) / 100;

/** The order of a truck / order record: ordered, dispatched (Sales) or received (Purchase) so far, still pending and the rate. */
export function OrderBox({ info, showRate = true }) {
  const { state } = useStore();
  if (!info) return null;
  const buy = info.sub === 'purchase';
  const unit = unitOf(state.items, info.o.items[0]) || 'MT';
  const verb = buy ? 'received' : 'dispatched';
  // advance of this order and how much of it the bills (estimates) have already taken
  const advTotal = info.advance ? Number(info.o.advanceAmt) || 0 : 0;
  const advUsed = info.advance ? Math.round(state.advices.filter((x) => x.type === info.sub).reduce((t, x) => t + advanceLinesOf(x).filter((l) => l.ref === info.ref).reduce((s, l) => s + (Number(l.amount) || 0), 0), 0) * 100) / 100 : 0;
  return (
    <div className="order-box">
      <h4>Order Details</h4>
      <div className="alert info" style={{ marginBottom: 8 }}>
        <b>{info.party}</b><SpecialTag on={info.special} remark={info.specialRemark} /><AdvanceTag on={info.advance} /> ordered <b>{q3(info.ordered)} {unit}</b> on <b>{fmtDate(info.date)}</b> ({info.ref}) – <b>{q3(info.done)} {unit}</b> {verb} so far, <b>{q3(info.pending)} {unit}</b> pending.
      </div>
      <div className="grid2">
        <Row k={buy ? 'PO No.' : 'Sales Order'} v={info.ref} />
        <Row k="Order Date" v={fmtDate(info.date)} />
        <Row k="Ordered Qty" v={`${q3(info.ordered)} ${unit}`} />
        <Row k={buy ? 'Received so far' : 'Dispatched so far'} v={`${q3(info.done)} ${unit}`} />
        <Row k="Pending Qty" v={`${q3(info.pending)} ${unit}`} />
        {!buy && <Row k="Payment Terms" v={info.payText} />}
        {buy && info.advance && <Row k="Payment Terms" v={info.payText || 'Advance Payment'} />}
        {info.special && <Row k="Special Party" v={`Yes${info.specialRemark ? ' – ' + info.specialRemark : ''}`} />}
        {showRate && <Row k="Rate (₹/MT)" v={info.rate > 0 ? rateText(info.rate) : ''} />}
        {info.advance && advTotal > 0 && <>
          <Row k="Advance payment" v={inr(advTotal)} />
          <Row k="Advance adjusted in bills" v={inr(advUsed)} />
          <Row k="Advance left" v={inr(Math.max(0, advTotal - advUsed))} />
        </>}
      </div>
      <h4>Inward wise</h4>
      {info.lines.length === 0 ? <div className="muted">Nothing {verb} yet – the whole {q3(info.ordered)} {unit} is pending.</div> : (
        <table className="tbl mini">
          <thead><tr><th>Date</th><th>Advice</th><th>Truck</th>{!buy && <th>Type</th>}<th>{buy ? 'Received' : 'Dispatched'}</th><th>Pending</th></tr></thead>
          <tbody>
            {info.lines.map((l, i) => <tr key={i}><td>{fmtDate(l.date)}</td><td>{l.no}</td><td>{l.vehicle || '—'}</td>{!buy && <td>{l.type || '—'}</td>}<td><b>{q3(l.qty)} {unit}</b></td><td>{q3(l.pendingAfter)} {unit}</td></tr>)}
            <tr><td colSpan={buy ? 3 : 4}><b>Total</b></td><td><b>{q3(info.done)} {unit}</b></td><td><b>{q3(info.pending)} {unit}</b></td></tr>
          </tbody>
        </table>
      )}
    </div>
  );
}

/** Read-only detail of an advice – used inside all modals. `rate` = show the rate, `orderBox` = show its order (ordered / dispatched / pending). */
export function AdviceSummary({ a, compact, hideItems, minimal, rate, orderBox, weights, noPay }) {
  const L = labelsFor(a.type);
  const act = actOf(a);
  const total = plannedTotal(a);
  const { state } = useStore();
  const u = (i) => unitOf(state.items, i);
  const tu = commonUnit(state.items, a.items); // unit for totals when every item shares one
  const advRate = rate ? rateOfAdvice(a, state) : 0;
  const allInfos = orderInfos(state.orders, state.advices, a);
  const infos = orderBox ? allInfos : [];
  // payment terms / special party: from the order(s) when this page has them, else what the advice saved
  const special = allInfos.some((x) => x.special) || !!a.special;
  const specialRemark = allInfos.find((x) => x.special)?.specialRemark || a.specialRemark || '';
  // Keep the term saved on the advice as a fallback: older linked orders can
  // lack this field even though the truck's advice has the right value.
  const payList = [...new Set([
    ...allInfos.map((x) => (x.sub === 'purchase' ? (x.advance ? x.payText || 'Advance Payment' : '') : x.payText)).filter(Boolean),
    ...(a.payTerms ? [a.payTerms] : []),
  ])];
  const payText = payList.join(' / ');
  const advance = allInfos.some((x) => x.advance) || /advance/i.test(a.payTerms || '');
  const multi = isMulti(a); // one truck, several orders of the party – every line has its own order and rate
  return (
    <div className="summary">
      <div className="sum-top">
        <div>
          <div className="muted">{L.advice}</div>
          <div className="big">{a.no}</div>
        </div>
        <div className="truck">{a.transport.vehicle || '—'}</div>
        <Badge a={a} />
      </div>
      {(special || advance) && <div style={{ margin: '6px 0' }}><SpecialTag on={special} remark={specialRemark} /><AdvanceTag on={advance} />{special && specialRemark && <span className="muted"> {specialRemark}</span>}</div>}

      {minimal ? <div className="grid2"><Row k={L.party} v={a.party} /><Row k="Order Ref" v={orderRefText(a)} />{rate && a.billAmount > 0 && <Row k="Bill Amount (₹)" v={Number(a.billAmount).toLocaleString('en-IN')} />}{payText && !noPay && <Row k="Payment Terms" v={payText} />}</div> : <div className="grid2">
        <Row k={L.party} v={a.party} />
        <Row k="Order Ref" v={orderRefText(a)} />
        <Row k="Transporter" v={a.transport.name} />
        {a.type === 'purchase' && <Row k="Bilty / LR" v={a.gateIn?.biltyNo || (a.gateIn?.biltyPhoto ? 'Photo uploaded at Gate-In' : 'Recorded at Gate-In')} />}
        {!noPay && <Row k="Payment Terms" v={payText || 'Not set'} />}
        {rate && a.billAmount > 0 && <Row k="Bill Amount (₹)" v={Number(a.billAmount).toLocaleString('en-IN')} />}
        <Row k="Required Qty" v={a.reqQty ? `${q3(a.reqQty)} ${tu}`.trim() : ''} />
        <Row k={`Planned ${act} Qty`} v={total ? `${q3(total)} ${tu}`.trim() : ''} />
        <Row k="Freight Terms" v={`${termsText(a.type, termsOf(a))}`} />
        <Row k="Billing Party" v={a.billingInfo?.party || a.party} />
        <Row k="GST No." v={a.billingInfo?.gst} />
      </div>}

      {weights && (a.tare || a.final) && (
        <>
          <h4>Weighment</h4>
          <div className="grid2">
            <Row k={`First Weighment (${a.type === 'purchase' ? 'loaded vehicle' : 'empty vehicle'})`} v={a.tare ? wtLabel(a.tare) : 'Not done'} />
            <Row k={`Final Weighment (${a.type === 'purchase' ? 'empty vehicle' : 'loaded vehicle'})`} v={a.final ? wtLabel(a.final) : 'Not done'} />
            <Row k="Net Weight" v={a.tare && a.final ? netText(a) : 'Not done'} />
          </div>
        </>
      )}

      {a.adviceLate && <div className="alert warn">Advice was made late{a.adviceLate.lateMin ? ` by ${minText(a.adviceLate.lateMin)}` : ''} – reason: “{a.adviceLate.reason}”</div>}
      {infos.map((info) => <OrderBox key={info.ref} info={info} />)}

      {!hideItems && <>
      <h4>Material to {act === 'Loading' ? 'load' : 'unload'}</h4>
      <table className="tbl mini">
        <thead><tr>{multi && <th>Order</th>}<th>Item</th><th>Size</th><th>Unit</th><th>Plan</th>{hasLoadQty(a) && <th>{act === 'Loading' ? 'Loaded' : 'Unloaded'}</th>}{rate && <th>Rate (₹/MT)</th>}</tr></thead>
        <tbody>
          {a.items.map((i, x) => (
            <tr key={x}>
              {multi && <td>{i.orderRef || a.orderRef}</td>}
              <td>{baseName(i.desc)}{i.extra && <span className="badge amber" style={{ marginLeft: 6 }}>Extra</span>}</td><td>{i.size}</td><td>{u(i)}</td><td>{q3(i.planQty)}</td>
              {hasLoadQty(a) && <td className={Number(i.loadQty) !== Number(i.planQty) ? 'tone-amber' : ''}><b>{q3(i.loadQty ?? i.planQty)}</b></td>}
              {rate && <td>{rateText(i.rate || advRate)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      </>}

      {!compact && (
        <>
          {Object.values(a.remarks || {}).some(Boolean) && (
            <div className="notes">
              {a.remarks.special && <p><b>Special size/remarks:</b> {a.remarks.special}</p>}
              {a.remarks.customer && <p><b>Customer requirement:</b> {a.remarks.customer}</p>}
              {a.remarks.packing && <p><b>Packing/bundling:</b> {a.remarks.packing}</p>}
              {a.remarks.handling && <p><b>Handling:</b> {a.remarks.handling}</p>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Step history */
export function Timeline({ a, renderPhoto }) {
  const act = actOf(a);
  const net = netOf(a);
  const steps = [
    { t: `Advice (${a.no}) created`, time: a.date, by: '', done: true },
    { t: `Verification – Gate-In${a.type === 'purchase' && a.gateIn?.biltyNo ? ` · Bilty ${a.gateIn.biltyNo}` : ''}`, time: a.gateIn?.time, by: a.gateIn?.by, done: !!a.gateIn },
    { t: `First Weighment (${a.type === 'purchase' ? 'loaded vehicle' : 'empty vehicle'}) – ${wtText(a.tare)}`, time: a.tare?.time, by: a.tare?.by, note: a.tare?.remark, img: a.tare?.photo, path: ['tare', 'photo'], done: !!a.tare },
    { t: `${act}${a.loading?.end ? ` – ${loadedTotal(a)}` : ''}`, time: a.loading?.end, by: a.loading?.endBy || a.loading?.by, note: a.loading?.changeNote || '', img: a.loading?.photo, path: ['loading', 'photo'], done: !!a.loading?.end },
    { t: `Final Weighment (${a.type === 'purchase' ? 'empty vehicle' : 'loaded vehicle'}) – ${wtText(a.final)}${net != null ? ` · Net ${kg(net)}` : ''}`, time: a.final?.time, by: a.final?.by, note: a.final?.remark, img: a.final?.photo, path: ['final', 'photo'], done: !!a.final },
    ...(a.type === 'purchase'
      ? [
          { t: `Invoice Quantity Adjustment${a.invoiceAdjustment ? ` · ${q3(a.invoiceAdjustment.qty)} MT` : ''}`, time: a.invoiceAdjustment?.time, by: a.invoiceAdjustment?.by, note: a.invoiceAdjustment?.remark, done: !!a.invoiceAdjustment },
          { t: `Material Receipt (GRN)${a.grn ? ` ${a.grn.grnNo} · ${a.grn.quality}` : ''}`, time: a.grn?.time, by: a.grn?.by, note: a.grn?.remark, done: !!a.grn },
          { t: 'Gate-Out (empty vehicle)', time: a.gateOut?.time, by: a.gateOut?.by, done: !!a.gateOut },
        ]
      : [
          { t: `Invoice Quantity Adjustment${a.invoiceAdjustment ? ` · ${q3(a.invoiceAdjustment.qty)} MT` : ''}`, time: a.invoiceAdjustment?.time, by: a.invoiceAdjustment?.by, note: a.invoiceAdjustment?.remark, done: !!a.invoiceAdjustment },
          { t: `Invoice & Document Verification${a.billing ? ` · Invoice ${a.billing.invoiceNo} · E-Way ${a.billing.ewayBill}` : ''}`, time: a.docVerify?.time || a.billing?.time, by: a.docVerify?.by || a.billing?.by, note: a.docVerify?.remark || a.billing?.remark, done: !!a.billing && !!a.docVerify },
          { t: `Gate Pass${a.dispatch?.gatePassNo ? ` · ${a.dispatch.gatePassNo}` : ''}`, time: a.dispatch?.time, by: a.dispatch?.by, done: !!a.dispatch?.gatePassNo },
          { t: 'Gate-Out (Vehicle Released)', time: a.gateOut?.time, by: a.gateOut?.by, done: !!a.gateOut },
        ]),
  ];
  const [zoom, setZoom] = useState(null);
  return (
    <>
      <ol className="timeline">
        {steps.map((s, i) => (
          <li key={i} className={s.done ? 'done' : ''}>
            <div className="dot" />
            <div>
              <b>{s.t}</b>
              <div className="muted">{s.done ? `${fmtDT(s.time)}${s.by ? ' · ' + s.by : ''}` : 'Pending'}</div>
              {s.note && <div className={`note${s.red ? ' red' : ''}`}>“{s.note}”</div>}
              {s.img && (renderPhoto ? renderPhoto(s.img, s.path) : <img className="thumb" src={s.img} alt="slip" onClick={() => setZoom(s.img)} />)}
            </div>
          </li>
        ))}
      </ol>
      {zoom && (
        <Modal title="Weighment slip" onClose={() => setZoom(null)}>
          <img src={zoom} alt="slip" style={{ maxWidth: '100%' }} />
        </Modal>
      )}
    </>
  );
}
