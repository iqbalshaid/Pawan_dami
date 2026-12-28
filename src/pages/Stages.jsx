import React, { useEffect, useRef, useState } from 'react';
import { createWorker } from 'tesseract.js';
import { aiReadBill, aiReadBilty, aiReadWeight } from '../lib/aiScan.js';
import { downloadGatePass } from '../lib/gatePassPdf.js';
import { downloadInvoice } from '../lib/invoicePdf.js';
import { downloadEstimate } from '../lib/estimatePdf.js';
import Ico from '../components/Icon.jsx';
import StagePage from '../components/StagePage.jsx';
import PartyCard from '../components/PartyCard.jsx';
import Combo from '../components/Combo.jsx';
import Tabs from '../components/Tabs.jsx';
import { useListFilter } from '../components/ListFilter.jsx';
import { AdvanceTag, Badge, SpecialTag, Empty, Modal, PageHead, fileToDataUrl } from '../components/ui.jsx';
import { q3, advanceOf, advanceLinesOf, baseName, Field, PhotoInput, materialText, materialNames, materialSizes, kg, loadedTotal, netOf, netText, orderRateText, plannedTotal, wtLabel } from '../components/ui.jsx';
import AdviceDetail from '../components/AdviceDetail.jsx';
import MediaViewer from '../components/MediaViewer.jsx';
import { containsLazyMedia, matchesExceptLazyMedia } from '../lib/lazyMedia.js';
import History from '../components/History.jsx';
import { doneBy, fmtDT, fmtDate, inr, nowISO } from '../components/format.js';
import { useStore } from '../store.jsx';
import { hsnOfName, sizeDiffOn, actOf, afterStage, commonUnit, isMulti, lineIsItem, linesFor, orderInfo, orderInfos, orderRefText, refsOf, unitOf, exitTat, labelsFor, minText, openOrders, termsOf, termsText, isAdvance } from '../data.js';
import { PURCHASE_SIZE_DIFF_SEED, purchaseChargesFor, purchaseSizeDiffOn } from '../lib/purchaseRateMaster.js';
import Select from '../components/Select.jsx';
import { SeeMoreCell } from '../components/DataTable.jsx';
import VendorRequests from '../components/VendorRequests.jsx';
import { usePaged } from '../components/Pager.jsx';
import { printPartyRegister } from '../lib/partyRegister.js';
import { printTransportRegister, sumOf, tDate, tMoney, tQty, transportRowsOf } from '../lib/transportRegister.js';

// Sales truck comes empty and leaves loaded; Purchase truck comes loaded and leaves empty.
// Either way net material = difference of the two weighments.
const weightName = (sub, which) =>
  sub === 'purchase'
    ? which === 'first' ? 'First Weighment – Loaded vehicle' : 'Final Weight – Empty vehicle'
    : which === 'first' ? 'First Weighment – Empty vehicle (tare)' : 'Final Weight – Loaded vehicle';

/** Incharge is always the logged-in user (no dropdown). */
function useIncharge() {
  const { user } = useStore();
  return [user.name, null];
}

function Checks({ items, state, setState }) {
  return (
    <div className="checks">
      {items.map((c) => (
        <label key={c}>
          <input type="checkbox" checked={!!state[c]} onChange={(e) => setState({ ...state, [c]: e.target.checked })} />
          {c}
        </label>
      ))}
    </div>
  );
}

/* ═══════════ 2. Verification (Security checking & vehicle entry) ═══════════ */

// Things commonly carried in the vehicle – one tap adds a row; anything else can be typed in.
const COMMON_BELONGINGS = ['Mobile Phone', 'Tarpaulin', 'Rope', 'Tool Kit', 'Spare Tyre', 'Jack', 'Wooden Blocks / Patla', 'Chain', 'Bag / Personal Luggage', 'Cash'];
const blankBelonging = { item: '', qty: '1', remark: '' };

// Extract the number written beside "Bilty No." / "LR No." from OCR text.
const biltyNumberFromText = (text) => {
  const plain = String(text || '').replace(/\s+/g, ' ').trim();
  const match = plain.match(/\b(?:bilty|bilti|bilty|lr|l\.?\s*r\.?)\s*(?:no\.?|number)?\s*[:#.-]*\s*([A-Z0-9][A-Z0-9/-]{1,})\b/i);
  return match?.[1]?.toUpperCase() || '';
};

/** Editable list of belongings taken inside the plant with the vehicle (Gate-In). */
function BelongingsInput({ rows, setRows }) {
  const setRow = (i, k, v) => setRows(rows.map((r, x) => (x === i ? { ...r, [k]: v } : r)));
  const add = (item = '') => setRows([...rows, { ...blankBelonging, item }]);
  return (
    <>
      <h4>Vehicle Belongings (taken inside with the truck)</h4>
      <p className="muted">List what comes in with the vehicle, so the same can be checked at Gate-Out. Leave empty if nothing.</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
        {COMMON_BELONGINGS.filter((x) => !rows.some((r) => r.item === x)).map((x) => (
          <button key={x} type="button" className="btn sm" onClick={() => add(x)}>+ {x}</button>
        ))}
      </div>
      {rows.length > 0 && (
        <table className="tbl mini">
          <thead><tr><th>Item *</th><th>Qty</th><th>Remark (make / colour / ID)</th><th /></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td><input value={r.item} placeholder="Item name" onChange={(e) => setRow(i, 'item', e.target.value)} /></td>
                <td><input type="number" min="1" value={r.qty} onChange={(e) => setRow(i, 'qty', e.target.value)} style={{ width: 70 }} /></td>
                <td><input value={r.remark} onChange={(e) => setRow(i, 'remark', e.target.value)} /></td>
                <td><button type="button" className="icon-btn" onClick={() => setRows(rows.filter((_, x) => x !== i))}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button type="button" className="btn sm" onClick={() => add()}><Ico name="add" />Add other item</button>
    </>
  );
}

/**
 * Gate-Out: one tick box per belonging recorded at Gate-In – the gate-keeper ticks each item the driver
 * is taking back out (same item, same qty). `checked` = { [rowIndex]: true }.
 */
function BelongingsCheck({ a, checked, setChecked }) {
  const rows = a.gateIn?.belongings || [];
  if (!rows.length) return <p className="muted">No belongings recorded at Gate-In.</p>;
  const all = rows.every((_, i) => checked[i]);
  return (
    <>
      <p className="muted">Tick each item the driver is taking out – it must be the same item and qty recorded at Gate-In.</p>
      <table className="tbl mini">
        <thead>
          <tr>
            <th style={{ width: 40 }}>
              <input type="checkbox" title="Tick all" checked={all} onChange={(e) => setChecked(Object.fromEntries(rows.map((_, i) => [i, e.target.checked])))} />
            </th>
            <th>Item</th><th>Qty</th><th>Remark</th><th>Going out</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={checked[i] ? '' : 'tone-amber'} style={{ cursor: 'pointer' }} onClick={() => setChecked({ ...checked, [i]: !checked[i] })}>
              <td><input type="checkbox" checked={!!checked[i]} onChange={() => {}} /></td>
              <td>{r.item}</td><td>{r.qty}</td><td>{r.remark || '—'}</td>
              <td>{checked[i] ? <span className="badge green">✔ Same item</span> : <span className="muted">Not checked</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!all && <small className="muted">{rows.filter((_, i) => !checked[i]).length} item(s) not checked yet – Gate-Out completes after every item is ticked.</small>}
    </>
  );
}

/** Read-only table of the belongings recorded at Gate-In. */
function BelongingsTable({ a }) {
  const rows = a.gateIn?.belongings || [];
  if (!rows.length) return <p className="muted">No belongings recorded at Gate-In.</p>;
  return (
    <table className="tbl mini">
      <thead><tr><th>Item</th><th>Qty</th><th>Remark</th></tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}><td>{r.item}</td><td>{r.qty}</td><td>{r.remark || '—'}</td></tr>)}</tbody>
    </table>
  );
}

function GateInForm({ a, sub, done, edit }) {
  const { updateAdvice } = useStore();
  const [who, whoField] = useIncharge(sub, 'gatein');
  const g0 = edit ? a.gateIn : null; // edit: Gate-In as recorded (possible until the First Weighment is done)
  const transporterName = a.transport.name || ''; // comes from the advice – not asked again here
  const [driver, setDriver] = useState({ name: a.transport.driver || '', mobile: a.transport.mobile || '' });
  const [belongings, setBelongings] = useState((g0?.belongings || []).map((r) => ({ item: r.item || '', qty: String(r.qty || 1), remark: r.remark || '' })));
  const belongingsOk = belongings.every((r) => r.item.trim());
  // The Gate-In incharge captures the Bilty / LR either by uploading its proof photo
  // or by entering its number manually. These fields are saved in Supabase with Gate-In.
  const [doc, setDoc] = useState({ biltyNo: g0?.biltyNo || '', biltyPhoto: g0?.biltyPhoto || '', invoiceNo: g0?.invoiceNo || '', invoicePhoto: g0?.invoicePhoto || '', ewayBill: g0?.ewayBill || '', ewayPhoto: g0?.ewayPhoto || '' });
  const [biltyMethod, setBiltyMethod] = useState(g0?.biltyMethod || 'photo'); // 'photo' | 'manual'
  const [ocr, setOcr] = useState({ reading: false, error: '' });
  const purchase = a.type === 'purchase';
  const arr = a.arrival; // arrival step already recorded transporter, driver, Bilty and bill
  const manualBilty = biltyMethod === 'manual';
  const biltyReady = manualBilty ? doc.biltyNo.trim() : !!doc.biltyPhoto && doc.biltyNo.trim();
  const ok = (arr || (driver.name.trim() && biltyReady)) && belongingsOk;
  const set = (k) => (e) => setDoc({ ...doc, [k]: e.target.value });
  const readBiltyPhoto = async (photo) => {
    if (!photo) {
      setDoc((d) => ({ ...d, biltyPhoto: '', biltyNo: '' }));
      setOcr({ reading: false, error: '' });
      return;
    }
    setDoc((d) => ({ ...d, biltyPhoto: photo, biltyNo: '' }));
    setOcr({ reading: true, error: '' });
    // AI photo scan first (when an API key is added in Master → AI Photo Scan), then the basic reader
    try {
      const n = await aiReadBilty(photo);
      if (n) { setDoc((d) => ({ ...d, biltyNo: n })); setOcr({ reading: false, error: '' }); return; }
    } catch { /* no key / AI error – use the basic reader */ }
    let worker;
    try {
      worker = await createWorker('eng');
      const result = await worker.recognize(photo, {}, { rotateAuto: true });
      const biltyNo = biltyNumberFromText(result.data.text);
      if (!biltyNo) throw new Error('Bilty / LR number was not found in this photo.');
      setDoc((d) => ({ ...d, biltyNo }));
      setOcr({ reading: false, error: '' });
    } catch (err) {
      setOcr({ reading: false, error: err?.message || 'Could not read the Bilty / LR photo.' });
    } finally {
      if (worker) await worker.terminate();
    }
  };
  const save = () => {
    const d = arr ? {
      biltyMethod: arr.biltyPhoto ? 'photo' : 'manual', biltyNo: arr.biltyNo || '', biltyPhoto: arr.biltyPhoto || '',
      ...(purchase ? { invoiceNo: arr.billNo || '', invoicePhoto: arr.billPhoto || '', ewayBill: '', ewayPhoto: '' } : {}),
    } : {
      biltyMethod, biltyNo: doc.biltyNo.trim().toUpperCase(), biltyPhoto: manualBilty ? '' : doc.biltyPhoto,
      ...(purchase ? { invoiceNo: doc.invoiceNo.trim(), invoicePhoto: doc.invoicePhoto, ewayBill: doc.ewayBill.trim(), ewayPhoto: doc.ewayPhoto } : {}),
    };
    const list = belongings.map((r) => ({ item: r.item.trim(), qty: Number(r.qty) || 1, remark: r.remark.trim() }));
    updateAdvice(a.id, {
      ...(edit ? {} : { stage: 'GATED_IN' }),
      transport: arr ? a.transport : { ...a.transport, name: transporterName.trim(), driver: driver.name.trim(), mobile: driver.mobile.trim() },
      gateIn: { ...(g0 || {}), time: g0?.time || nowISO(), by: g0?.by || who, ...d, belongings: list, ...(edit ? { editedAt: nowISO(), editedBy: who } : {}) },
    });
    done();
  };
  return (
    <>
      {arr ? (
        <>
          <h4>Arrival Details</h4>
          <div className="grid2">
            <div className="kv"><span>Driver Name</span><b>{a.transport.driver || '—'}</b></div>
            <div className="kv"><span>Driver Mobile</span><b>{a.transport.mobile || '—'}</b></div>
            {purchase && <div className="kv"><span>Bilty / LR</span><b>{arr.biltyNo || '—'}</b></div>}
          </div>
        </>
      ) : (
        <>
      <h4>Transport & Bilty / LR</h4>
      <div className="form-grid">
        <Field label="Driver Name *"><input value={driver.name} onChange={(e) => setDriver({ ...driver, name: e.target.value })} /></Field>
        <Field label="Driver Mobile Number"><input inputMode="tel" value={driver.mobile} onChange={(e) => setDriver({ ...driver, mobile: e.target.value })} /></Field>
      </div>
      <div className="seg">
        <button type="button" className={!manualBilty ? 'on' : ''} onClick={() => setBiltyMethod('photo')}>📷 Photo upload</button>
        <button type="button" className={manualBilty ? 'on' : ''} onClick={() => setBiltyMethod('manual')}>✍ Manually</button>
      </div>
      <div className="form-grid">
        {manualBilty
          ? <Field label="Bilty / LR No. *" span={2}><input value={doc.biltyNo} onChange={set('biltyNo')} placeholder="Enter Bilty / LR number" /></Field>
          : <>
            <Field label="Bilty / LR Photo *" span={2}>
              <PhotoInput value={doc.biltyPhoto} onChange={readBiltyPhoto} />
              {ocr.reading && <small role="status">Reading Bilty / LR number from the photo…</small>}
              {!ocr.reading && doc.biltyNo && <div className="alert ok">Bilty / LR No. detected: <b>{doc.biltyNo}</b></div>}
              {!ocr.reading && ocr.error && <div className="alert warn">{ocr.error} Select <b>Manually</b> to enter it yourself.</div>}
            </Field>
          </>}
      </div>
      {purchase && (
        <>
          <h4>Supplier Invoice Details</h4>
          <div className="form-grid">
            <Field label="Supplier Invoice No."><input value={doc.invoiceNo} onChange={set('invoiceNo')} /></Field>
            <Field label="Invoice file"><PhotoInput value={doc.invoicePhoto} onChange={(v) => setDoc((d) => ({ ...d, invoicePhoto: v }))} /></Field>
            <Field label="E-Way Bill No."><input value={doc.ewayBill} onChange={set('ewayBill')} /></Field>
            <Field label="E-Way Bill file"><PhotoInput value={doc.ewayPhoto} onChange={(v) => setDoc((d) => ({ ...d, ewayPhoto: v }))} /></Field>
          </div>
        </>
      )}
        </>
      )}
      <BelongingsInput rows={belongings} setRows={setBelongings} />
      {whoField}
      <button className="btn primary" disabled={!ok} onClick={save}>{edit ? 'Save Changes' : 'Save Gate-In'}</button>
    </>
  );
}

/** Read-only record once Gate-In is done – kept visible on every later stage. */
function GateInHistory({ a }) {
  return (
    <History
      rec={a.gateIn} notDone="Gate-In is not done for this truck yet." title="Gate-In History"
      rows={(g) => [
        ['Gate-In Time', doneBy(g.time, g.by)],
        ['Transporter', a.transport.name || '—'],
        ['Driver', [a.transport.driver, a.transport.mobile].filter(Boolean).join(' · ') || '—'],
        ...(a.type === 'purchase' ? [['Bilty / LR', g.biltyMethod === 'photo' || (!g.biltyNo && g.biltyPhoto) ? `Photo uploaded · ${g.biltyNo || 'number not entered'}` : g.biltyNo || '—'], ['Supplier Invoice No.', g.invoiceNo || '—'], ['E-Way Bill No.', g.ewayBill || '—']] : []),
      ]}
    >
      <h4>Vehicle Belongings</h4>
      <BelongingsTable a={a} />
      {a.gateIn?.biltyPhoto && (
        <>
          <h4>Bilty / LR photo</h4>
          <MediaViewer value={a.gateIn.biltyPhoto} advice={a} path={['gateIn', 'biltyPhoto']} title="Bilty / LR" thumbnail style={{ maxWidth: 280, borderRadius: 6, border: '1px solid #e3e8ef' }} />
        </>
      )}
    </History>
  );
}

/* ═══════════ 1. Vehicle Arrival – the driver reaches the gate with the transport details ═══════════ */
const blankArrival = { orderRef: '', party: '', transporter: '', vehicle: '', driver: '', mobile: '', biltyNo: '', biltyPhoto: '', billNo: '', billPhoto: '', billAmount: '' };

function ArrivalForm({ sub, advice, onClose, orderAdvices, orderContextReady = true, orderContextError = '', retryOrderContext }) {
  const { state, createAdvice, updateAdvice, requestVendor, user } = useStore();
  const buy = sub === 'purchase';
  const blankBillItem = () => ({ desc: buy ? 'MS Strips' : '', size: '', qty: '', rate: '' });
  const arr0 = advice?.arrival; // edit: the arrival as recorded (possible until the Loading / Unloading Advice is made)
  const [f, setF] = useState(advice ? {
    orderRef: advice.orderRef || '', party: advice.party || '', transporter: advice.transport?.name || '', vehicle: advice.transport?.vehicle || '', driver: advice.transport?.driver || '',
    mobile: advice.transport?.mobile || '', biltyNo: arr0?.biltyNo || '', biltyPhoto: arr0?.biltyPhoto || '', billNo: arr0?.billNo || '', billPhoto: arr0?.billPhoto || '',
    billAmount: advice.billAmount > 0 ? String(advice.billAmount) : '',
  } : blankArrival);
  const [items, setItems] = useState(advice && buy && advice.items?.length
    ? advice.items.map((i) => ({ desc: i.desc || '', size: i.size || '', qty: i.reqQty ? String(i.reqQty) : '', rate: i.rate > 0 ? String(i.rate) : '' }))
    : [{ desc: '', size: '', qty: '', rate: '' }]); // rate: read from the bill / the order – kept in the background, not shown
  const [scan, setScan] = useState({ bilty: false, bill: false, msg: '' });
  const [biltyMethod, setBiltyMethod] = useState(advice && !arr0?.biltyPhoto ? 'manual' : 'photo'); // 'photo' | 'manual'
  const manualBilty = biltyMethod === 'manual';
  const [billMethod, setBillMethod] = useState(advice && !arr0?.billPhoto ? 'manual' : 'photo'); // supplier bill: 'photo' | 'manual'
  const manualBill = billMethod === 'manual';
  // A manually entered purchase bill starts with the normal material.  Bill
  // photo scanning is left untouched and can replace it with scanned items.
  useEffect(() => {
    if (buy && manualBill && items.length === 1 && !items[0].desc && !items[0].size && !items[0].qty) setItems([blankBillItem()]);
  }, [buy, manualBill]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const transporters = (state.vendors || []).filter((v) => v.type === 'Transport');
  // Product Master sizes plus the complete Purchase Difference sheet: every
  // purchase thickness can be searched and selected on a manual supplier bill.
  const purchaseSizeOptions = [...new Set([
    ...(state.items || []).filter((item) => item.use === 'purchase').map((item) => item.size),
    ...((state.settings?.purchaseSizeDiff ?? PURCHASE_SIZE_DIFF_SEED).map((row) => row.size)),
  ].filter(Boolean))].sort((x, y) => String(x).localeCompare(String(y), undefined, { numeric: true }));
  const pickTransporter = (name) => set('transporter', name);
  // the vehicle comes for an order: only orders not yet fully dispatched (Sales) / received (Purchase) are listed – the party is the order's party
  const orders = openOrders(sub, state.orders || [], orderAdvices || state.advices);
  // The open-order parties are first so choosing one can link its order. Keep
  // matching master vendors as suggestions too, but do not require a selection:
  // a truck can arrive before the vendor has been added to Master.
  const partyType = buy ? 'Purchase' : 'Sales';
  const parties = [...new Set([...(advice?.party ? [advice.party] : []), ...orders.map((x) => x.party)])];
  const partyOptions = [...new Set([
    ...parties,
    ...(state.vendors || []).filter((v) => v.type === partyType).map((v) => v.name),
  ].filter(Boolean))];
  const partyOrders = orders.filter((x) => x.party === f.party);
  const info = partyOrders[0];
  const pickParty = (name) => {
    const mine = orders.filter((y) => y.party === name);
    setF((s) => ({ ...s, party: name, orderRef: mine.length === 1 ? mine[0].ref : '' }));
    const rate = mine.find((y) => y.rate > 0)?.rate;
    if (rate) setItems((l) => l.map((it) => (Number(it.rate) > 0 ? it : { ...it, rate: String(rate) })));
  };
  const readBilty = async (photo) => {
    setF((s) => ({ ...s, biltyPhoto: photo, biltyNo: photo ? s.biltyNo : '' }));
    if (!photo) return;
    setScan((x) => ({ ...x, bilty: true, msg: '' }));
    try { const n = await aiReadBilty(photo); if (n) setF((s) => ({ ...s, biltyNo: n })); } catch { /* type it by hand */ }
    setScan((x) => ({ ...x, bilty: false }));
  };
  const readBill = async (photo) => {
    setF((s) => ({ ...s, billPhoto: photo }));
    if (!photo) return;
    setScan((x) => ({ ...x, bill: true, msg: '' }));
    try {
      const { items: list, invoiceNo, total } = await aiReadBill(photo);
      if (invoiceNo) setF((s) => ({ ...s, billNo: s.billNo || invoiceNo }));
      if (total > 0) setF((s) => ({ ...s, billAmount: String(total) }));
      if (list.length) {
        setItems(list.map((i) => ({ desc: i.desc, size: i.size, qty: i.qty ? String(i.qty) : '', rate: i.rate > 0 ? String(i.rate) : info?.rate > 0 ? String(info.rate) : '' })));
        setScan((x) => ({ ...x, bill: false, msg: `${list.length} item(s)${invoiceNo ? ' and the invoice no.' : ''}${total > 0 ? ' and the bill total' : ''} read from the bill – check them below.` }));
        return;
      }
      setScan((x) => ({ ...x, bill: false, msg: 'No items could be read from the bill – enter them below.' }));
    } catch (e) {
      setScan((x) => ({ ...x, bill: false, msg: e.noKey ? 'AI scan is not set up (Master → AI Photo Scan) – enter the items below.' : `Could not read the bill (${e.message}) – enter the items below.` }));
    }
  };
  const setItem = (i, k, v) => setItems((l) => l.map((it, x) => (x === i ? { ...it, [k]: v } : it)));
  const goodItems = items.filter((i) => i.desc.trim());
  const ok = f.party.trim() && f.transporter.trim() && f.vehicle.trim() && f.driver.trim() && (!buy || (f.biltyNo.trim() && (manualBilty || f.biltyPhoto) && (manualBill ? f.billNo.trim() : f.billPhoto) && goodItems.length > 0 && goodItems.every((i) => Number(i.qty) > 0)));
  // what is still missing – shown beside Save Arrival, so it is clear why the button is off
  const missing = [
    !f.party.trim() && (buy ? 'Vendor' : 'Party'), !f.transporter.trim() && 'Transporter name', !f.vehicle.trim() && 'Vehicle number', !f.driver.trim() && 'Driver name',
    ...(buy ? [
      !manualBilty && !f.biltyPhoto && 'Bilty / LR photo', !f.biltyNo.trim() && 'Bilty / LR number', (manualBill ? !f.billNo.trim() && 'Bill / Invoice number' : !f.billPhoto && 'Supplier bill photo'),
      goodItems.length === 0 ? 'At least one item on the bill' : !goodItems.every((i) => Number(i.qty) > 0) && 'Qty of every item',
    ] : []),
  ].filter(Boolean);
  const save = () => {
    if (!orderContextReady) return;
    const advItems = buy
      ? goodItems.map((i) => ({ desc: i.desc.trim(), size: i.size.trim(), thickness: '', grade: '', reqQty: Number(i.qty), planQty: Number(i.qty), rate: Number(i.rate) || Number(info?.rate) || 0 }))
      : [{ desc: '', size: '', grade: '', reqQty: 0, planQty: 0 }];
    const v = transporters.find((t) => t.name === f.transporter);
    if (advice) {
      updateAdvice(advice.id, {
        party: f.party.trim(), orderRef: f.orderRef,
        transport: { ...(advice.transport || {}), name: f.transporter.trim(), vehicle: f.vehicle.trim().toUpperCase(), driver: f.driver.trim(), mobile: f.mobile.trim(), ...(v ? { contact: v.contactName || '' } : {}) },
        payTerms: [...new Set(partyOrders.map((x) => (buy ? (x.advance ? x.payText || 'Advance Payment' : '') : x.payText)).filter(Boolean))].join(' / '),
        special: partyOrders.some((x) => x.special), specialRemark: partyOrders.find((x) => x.special)?.specialRemark || '',
        ...(buy ? { items: advItems, rate: advItems[0]?.rate || '', billAmount: Number(f.billAmount) > 0 ? Number(f.billAmount) : 0 } : {}),
        arrival: { ...arr0, biltyNo: f.biltyNo.trim().toUpperCase(), biltyPhoto: manualBilty ? '' : f.biltyPhoto, billNo: f.billNo.trim(), billPhoto: manualBill ? '' : f.billPhoto, editedAt: nowISO(), editedBy: user.name },
      });
      requestVendor(partyType, f.party, sub);
      requestVendor('Transport', f.transporter, sub);
      onClose();
      return;
    }
    createAdvice(sub, {
      purpose: buy ? 'unloading' : 'loading', party: f.party.trim(), acName: '', orderRef: f.orderRef, rate: buy ? advItems[0]?.rate || '' : '', ...(buy && Number(f.billAmount) > 0 ? { billAmount: Number(f.billAmount) } : {}), reqQty: 0,
      billingInfo: { party: '', address: '', gst: '', instr: '' },
      transport: { name: f.transporter.trim(), vehicle: f.vehicle.trim().toUpperCase(), driver: f.driver.trim(), mobile: f.mobile.trim(), ...(v ? { contact: v.contactName || '' } : {}) },
      items: advItems, remarks: { special: '', customer: '', packing: '', handling: '' }, freight: 0, freightTerms: buy ? 'for' : 'ex',
      manual: true, adviceDone: false,
      payTerms: [...new Set(partyOrders.map((x) => (buy ? (x.advance ? x.payText || 'Advance Payment' : '') : x.payText)).filter(Boolean))].join(' / '), special: partyOrders.some((x) => x.special), specialRemark: partyOrders.find((x) => x.special)?.specialRemark || '',
      arrival: { time: nowISO(), by: user.name, biltyNo: f.biltyNo.trim().toUpperCase(), biltyPhoto: manualBilty ? '' : f.biltyPhoto, billNo: f.billNo.trim(), billPhoto: manualBill ? '' : f.billPhoto },
    });
    requestVendor(partyType, f.party, sub);
    requestVendor('Transport', f.transporter, sub);
    onClose();
  };
  return (
    <Modal title={advice ? `Edit Vehicle Arrival – ${advice.transport?.vehicle || ''}` : `Record Vehicle Arrival – ${buy ? 'Purchase' : 'Sales'}`} wide onClose={onClose}
      footer={<>{!orderContextReady ? <small className="muted" style={{ marginRight: 'auto' }}>{orderContextError || 'Refreshing order availability…'} {orderContextError && <button type="button" className="btn sm" onClick={retryOrderContext}>Retry</button>}</small> : missing.length > 0 && <small className="muted" style={{ marginRight: 'auto' }}>Still needed: {missing.join(' · ')}</small>}<button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!ok || !orderContextReady} onClick={save}>{advice ? 'Save Changes' : 'Save Arrival'}</button></>}>
      <h4>Order</h4>
      <div className="form-grid">
        <Field label={buy ? 'Vendor *' : 'Party *'} span={2} hint="Choose an open-order party, a Master vendor, or type a new name. A new name is sent to the owner for review when saved.">
          <Combo value={f.party} onChange={pickParty} options={partyOptions} placeholder={buy ? 'Select or enter vendor' : 'Select or enter party'} />
        </Field>
      </div>
      {partyOrders.length > 0 && (
        <div className="alert info" style={{ marginBottom: 8 }}>
          <SpecialTag on={partyOrders.some((x) => x.special)} remark={partyOrders.find((x) => x.special)?.specialRemark} /><AdvanceTag on={partyOrders.some((x) => x.advance)} />
          {' '}Payment terms: <b>{[...new Set(partyOrders.map((x) => (buy ? (x.advance ? x.payText || 'Advance Payment' : '') : x.payText)).filter(Boolean))].join(' / ') || '—'}</b>
        </div>
      )}
      <h4>Transport Details</h4>
      <div className="form-grid">
        <Field label="Transporter Name *"><Combo value={f.transporter} onChange={pickTransporter} options={transporters.map((t) => t.name)} placeholder="Select transporter" /></Field>
        <Field label="Vehicle Number *"><input value={f.vehicle} onChange={(e) => set('vehicle', e.target.value.toUpperCase())} placeholder="CG04 AB 1234" /></Field>
        <Field label="Driver Name *"><input value={f.driver} onChange={(e) => set('driver', e.target.value)} /></Field>
        <Field label="Driver Mobile"><input inputMode="tel" value={f.mobile} onChange={(e) => set('mobile', e.target.value.replace(/\D/g, '').slice(0, 10))} /></Field>
      </div>
      {buy && (
        <>
          <h4>Bilty / LR</h4>
          <div className="seg">
            <button type="button" className={!manualBilty ? 'on' : ''} onClick={() => setBiltyMethod('photo')}>📷 Photo upload</button>
            <button type="button" className={manualBilty ? 'on' : ''} onClick={() => setBiltyMethod('manual')}>✍ Manually</button>
          </div>
          <div className="form-grid">
            {!manualBilty && (
              <Field label="Bilty / LR photo *">
                <PhotoInput value={f.biltyPhoto} onChange={readBilty} />
                {scan.bilty && <small role="status">Reading Bilty number…</small>}
              </Field>
            )}
            <Field label="Bilty / LR No. *" hint={manualBilty ? 'Enter the number written on the Bilty' : 'Read from the photo – correct it if needed'}><input value={f.biltyNo} onChange={(e) => set('biltyNo', e.target.value.toUpperCase())} /></Field>
          </div>
          <h4>Supplier Bill</h4>
          <div className="seg">
            <button type="button" className={!manualBill ? 'on' : ''} onClick={() => setBillMethod('photo')}>📷 Photo upload</button>
            <button type="button" className={manualBill ? 'on' : ''} onClick={() => setBillMethod('manual')}>✍ Manually</button>
          </div>
          <div className="form-grid">
            {!manualBill && (
              <Field label="Supplier bill photo / PDF *">
                <PhotoInput value={f.billPhoto} onChange={readBill} max={1800} quality={0.82} pdf />
                {scan.bill && <small role="status">Reading items from the bill…</small>}
              </Field>
            )}
            <Field label={manualBill ? 'Bill / Invoice No. *' : 'Bill / Invoice No.'} hint={manualBill ? 'Enter the number written on the bill' : undefined}><input value={f.billNo} onChange={(e) => set('billNo', e.target.value)} /></Field>
          </div>
          {scan.msg && <div className="alert info">{scan.msg}</div>}
          <h4>Items on the Bill</h4>
          <table className="tbl mini">
            <thead><tr><th>Item *</th><th>Size</th><th>Qty *</th><th /></tr></thead>
            <tbody>
              {items.map((it, i) => (
                <tr key={i}>
                  <td><input value={it.desc} onChange={(e) => setItem(i, 'desc', e.target.value)} /></td>
                  <td><Combo value={it.size} onChange={(value) => setItem(i, 'size', value)} options={purchaseSizeOptions} maxOptions={200} placeholder="Search / select size" /></td>
                  <td><input type="number" value={it.qty} onChange={(e) => setItem(i, 'qty', e.target.value)} /></td>
                  <td>{items.length > 1 && <button className="icon-btn" onClick={() => setItems((l) => l.filter((_, x) => x !== i))}>✕</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="btn sm" onClick={() => setItems((l) => [...l, blankBillItem()])}><Ico name="add" />Add item</button>
          <div className="form-grid" style={{ marginTop: 12 }}>
            <Field label="Bill Total Amount (₹)" hint={f.billAmount ? 'Read from the bill – correct it if needed. Shown on the Advice, Accounts and Invoice pages (not on the others)' : 'Not read from the bill – type the grand total of the bill (optional)'}>
              <input type="number" min="0" step="0.01" value={f.billAmount} onChange={(e) => set('billAmount', e.target.value)} />
            </Field>
          </div>
        </>
      )}
      {!buy && <p className="muted">The material to load is taken from the Sales Order when the Loading Advice is made next.</p>}
    </Modal>
  );
}

// Order availability depends on all linked trucks, not only the visible tab.
// Load the complete lightweight context only when the arrival form is opened.
function ArrivalFormWithContext({ sub, advice, onClose }) {
  const { state, fetchArrivalContext } = useStore();
  const optimized = !!state.arrivalTabCounts;
  const fetchRef = useRef(fetchArrivalContext);
  fetchRef.current = fetchArrivalContext;
  const [context, setContext] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!optimized) return undefined;
    let cancelled = false;
    const snapshot = state.advices;
    setError('');
    fetchRef.current(sub).then((data) => { if (!cancelled) setContext({ data, snapshot }); })
      .catch((err) => { if (!cancelled) setError(err.message || 'Could not load order context.'); });
    return () => { cancelled = true; };
  }, [sub, optimized, state.advices, attempt]);
  if (optimized && !context) return (
    <div className="alert" role="status">
      {error || 'Loading order availability…'}
      {error && <button type="button" className="btn sm" onClick={() => setAttempt((n) => n + 1)}>Retry</button>}
      <button type="button" className="btn sm" onClick={onClose}>Close</button>
    </div>
  );
  return <ArrivalForm sub={sub} advice={advice} onClose={onClose} orderAdvices={optimized ? context.data : undefined}
    orderContextReady={!optimized || (!!context && context.snapshot === state.advices && !error)}
    orderContextError={error} retryOrderContext={() => setAttempt((n) => n + 1)} />;
}

// Edit shows only while the Loading / Unloading Advice is not made; once the advice exists the arrival is locked.
const canEditArrival = (a) => !!a.arrival && !a.adviceDone && !a.arrivalRejected && a.stage === 'CREATED';

export function ArrivalPage({ sub }) {
  const { state, can, loadPage } = useStore();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null); // advice id being corrected
  const [tab, setTab] = useState('arrived'); // 'arrived' | 'history' | 'rejected' (arrival rejected on the Advice page – the vehicle does not come in)
  const [tabLoading, setTabLoading] = useState(false);
  const [tabError, setTabError] = useState('');
  const tabRequest = useRef(0);
  useEffect(() => () => { tabRequest.current += 1; }, []);
  useEffect(() => { if (state.arrivalTab === tab) setTabError(''); }, [state.arrivalTab, tab]);
  const mine = state.advices.filter((a) => a.type === sub && a.arrival);
  const rejected = mine.filter((a) => a.arrivalRejected);
  // a truck whose advice is made leaves "Arrived" and waits in "History"
  const live = mine.filter((a) => !a.arrivalRejected);
  const arrivedList = live.filter((a) => !a.adviceDone);
  const historyList = live.filter((a) => !!a.adviceDone);
  const { rows, bar, reset } = useListFilter(tab === 'rejected' ? rejected : tab === 'history' ? historyList : arrivedList, {
    text: (a) => [a.transport?.vehicle, a.party, a.orderRef, a.transport?.name, a.transport?.driver, a.transport?.mobile, a.arrival?.biltyNo, a.no].join(' '),
    party: (a) => a.party, date: (a) => a.arrival?.time, partyLabel: sub === 'purchase' ? 'All Vendors' : 'All Parties', placeholder: 'Search truck / party / order / transporter / driver…',
  });
  const { shown, pager } = usePaged(rows);
  const waitingForTab = !!state.arrivalTabCounts && state.arrivalTab !== tab;
  const chooseTab = async (next, force = false) => {
    if (next === tab && !force) return;
    setTab(next);
    reset();
    if (!state.arrivalTabCounts) return; // older database: all records are already present
    const request = ++tabRequest.current;
    setTabLoading(true);
    setTabError('');
    try {
      const ok = await loadPage('arrival', sub, true, next);
      if (ok === false && request === tabRequest.current) setTabError('Could not load this tab. Please retry.');
    } catch {
      if (request === tabRequest.current) setTabError('Could not load this tab. Please retry.');
    } finally {
      if (request === tabRequest.current) setTabLoading(false);
    }
  };
  return (
    <>
      <PageHead
        title={`${sub === 'sales' ? 'Sales' : 'Purchase'} · Vehicle Arrival`}
        sub={sub === 'purchase'
          ? 'The driver reaches the gate: the gate incharge enters the transport details, the Bilty / LR photo and the supplier bill. The items are read from the bill. The Unloading Advice is made next, from the Unloading Advice page.'
          : 'The driver reaches the gate: the gate incharge enters the transport details. The Loading Advice is made next, from the Loading Advice page.'}
        right={can(sub, 'arrival', 'action') && <button className="btn primary" onClick={() => setAdding(true)}><Ico name="add" />Record Arrival</button>}
      />
      <Tabs value={tab} onChange={chooseTab} tabs={[
        { key: 'arrived', label: 'Arrived', count: state.arrivalTabCounts?.arrived ?? arrivedList.length },
        { key: 'history', label: 'History' },
        { key: 'rejected', label: 'Rejected Arrival', count: state.arrivalTabCounts?.rejected ?? rejected.length },
      ]} />
      <div className="card">
        {bar}
        {tabError ? <div className="alert danger" role="alert">{tabError} <button type="button" className="btn sm" onClick={() => chooseTab(tab, true)}>Retry</button></div>
          : (tabLoading || waitingForTab) ? <div className="page-loading" role="status" aria-label="Loading"><span /></div>
          : rows.length === 0 ? <Empty text={tab === 'rejected' ? 'No arrival has been rejected.' : tab === 'history' ? 'No vehicle has an advice yet.' : 'No vehicle is waiting for an advice.'} /> : (
          <div className="tbl-scroll"><table className="tbl">
            <thead><tr>{tab === 'arrived' && <th>Action</th>}<th>Arrived</th><th>Truck</th><th>{sub === 'purchase' ? 'Vendor' : 'Party'}</th><th>Order</th><th>Transporter</th><th>Driver</th><th>Mobile</th>{sub === 'purchase' && <><th>Bilty / LR</th><th>Material</th><th>Size</th></>}{tab === 'rejected' ? <><th>Rejected</th><th>Reason</th></> : <><th>Advice</th><th>Status</th></>}</tr></thead>
            <tbody>
              {shown.map((a) => (
                <tr key={a.id}>
                  {tab === 'arrived' && <td className="acts">{canEditArrival(a) && can(sub, 'arrival', 'action') && <button className="btn sm" onClick={() => setEditing(a.id)}><Ico name="edit" />Edit</button>}</td>}
                  <td>{fmtDT(a.arrival.time)}<div className="muted">{a.arrival.by}</div></td>
                  <td><span className="truck sm">{a.transport.vehicle}</span></td>
                  <td>{a.party || '—'}<SpecialTag on={a.special} remark={a.specialRemark} /><AdvanceTag on={/advance/i.test(a.payTerms || '')} /></td>
                  <td>{orderRefText(a) || '—'}</td>
                  <td>{a.transport.name}</td><td>{a.transport.driver}</td><td>{a.transport.mobile || '—'}</td>
                  {sub === 'purchase' && <td>{a.arrival.biltyNo || '—'}</td>}
                  {sub === 'purchase' && <><td className="clip reveal-cell"><SeeMoreCell value={materialNames(a) || '—'} /></td><td className="clip reveal-cell"><SeeMoreCell value={materialSizes(a) || '—'} limit={18} /></td></>}
                  {tab === 'rejected' ? (
                    <><td>{fmtDT(a.arrivalRejected.time)}<div className="muted">{a.arrivalRejected.by}</div></td><td>{a.arrivalRejected.reason || '—'}</td></>
                  ) : (
                    <><td>{a.arrival && !a.adviceDone ? <span className="badge amber">Advice pending</span> : <b>{a.no}</b>}</td>
                    <td><Badge a={a} /></td></>
                  )}
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        {!tabLoading && !waitingForTab && !tabError && pager}
      </div>
      {adding && <ArrivalFormWithContext sub={sub} onClose={() => setAdding(false)} />}
      {editing && state.advices.find((a) => a.id === editing && canEditArrival(a)) && (
        <AdviceDetail advice={state.advices.find((a) => a.id === editing)} onCancel={() => setEditing(null)}>
          {(advice) => <ArrivalFormWithContext sub={sub} advice={advice} onClose={() => setEditing(null)} />}
        </AdviceDetail>
      )}
    </>
  );
}

export function VerificationPage({ sub }) {
  const gateInCols = [
    { label: 'Transporter', value: (a) => a.transport.name || '—' },
    { label: 'Plan Qty', value: (a) => plannedTotal(a) || '—' },
  ];
  return (
    <StagePage
      sub={sub} module="gatein" title="Gate In" subtitle="After the Loading / Unloading Advice is made, the gate incharge lets the vehicle in (Gate In)."
      tabs={[
        { key: 'in', label: 'Gate In Pending', stages: ['CREATED'], filter: (a) => !a.arrival || !!a.adviceDone, title: 'Security Checking & Vehicle Entry', Form: GateInForm, cols: gateInCols },
        { key: 'history', label: 'History', stages: afterStage('CREATED'), title: 'Gate-In History', Form: GateInHistory, readOnly: true, cols: gateInCols, Edit: GateInForm, editable: (a) => a.stage === 'GATED_IN' && !!a.gateIn },
      ]}
    />
  );
}

// Read the weight (kg) printed on a weighbridge slip from its OCR text.
// `want` = the label to prefer ('gross' | 'tare') – e.g. an empty truck's slip is its tare.
const slipWeightFromText = (text, want) => {
  const plain = String(text || '')
    .replace(/\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/g, ' ') // dates
    .replace(/\d{1,2}:\d{2}(?::\d{2})?/g, ' ') // times
    .replace(/[Oo](?=\d)|(?<=\d)[Oo]/g, '0')
    .replace(/\s+/g, ' ');
  const num = '(\\d{1,3}(?:,\\d{3})+|\\d{3,6})(?:\\.\\d+)?';
  const grab = (re) => {
    const m = plain.match(re);
    const n = m ? Number(m[1].replace(/,/g, '')) : 0;
    return n >= 100 && n <= 500000 ? n : 0;
  };
  const labelled = grab(new RegExp(`${want}[^\\d]{0,25}${num}`, 'i'));
  if (labelled) return labelled;
  const withUnit = grab(new RegExp(`${num}\\s*(?:kgs?|kg\\.)`, 'i'));
  if (withUnit) return withUnit;
  const all = [...plain.matchAll(new RegExp(num, 'g'))].map((m) => Number(m[1].replace(/,/g, ''))).filter((n) => n >= 100 && n <= 500000);
  return all.length ? Math.max(...all) : 0;
};

/** Slip photo → weight. `onPhoto` runs OCR and fills `w`; the incharge can always correct the number. */
function useSlipWeight(want, init) {
  const [w, setW] = useState(init?.w || '');
  const [photo, setPhoto] = useState(init?.photo || '');
  const [ocr, setOcr] = useState({ reading: false, error: '' });
  const onPhoto = async (p) => {
    setPhoto(p);
    setW('');
    if (!p) { setOcr({ reading: false, error: '' }); return; }
    setOcr({ reading: true, error: '' });
    // 1) AI photo scan (when an API key is added in Master → AI Photo Scan) – reads display photos too
    let aiNote = '';
    try {
      const n = await aiReadWeight(p, want);
      if (n) { setW(String(n)); setOcr({ reading: false, error: '' }); return; }
    } catch (err) {
      if (!err.noKey) aiNote = `AI scan: ${err.message}. `;
    }
    // 2) basic reader – printed slips only
    let worker;
    try {
      worker = await createWorker('eng');
      const result = await worker.recognize(p, {}, { rotateAuto: true });
      const n = slipWeightFromText(result.data.text, want);
      if (!n) throw new Error('Weight could not be read from this photo – please type it below.');
      setW(String(n));
      setOcr({ reading: false, error: '' });
    } catch (err) {
      setOcr({ reading: false, error: aiNote + (err?.message || 'Could not read the slip photo – please type the weight below.') });
    } finally {
      if (worker) await worker.terminate();
    }
  };
  return { w, setW, photo, onPhoto, ocr };
}

/** Weight read from the photo – shown to the incharge, who confirms / corrects it before saving. */
function SlipWeightField({ s }) {
  if (!s.photo) return null;
  return (
    <>
      {s.ocr.reading && <small role="status">Reading weight from the slip photo…</small>}
      {!s.ocr.reading && s.w && <div className="alert ok">Weight detected from slip: <b>{kg(Number(s.w))}</b> – correct it below if it is wrong.</div>}
      {!s.ocr.reading && s.ocr.error && <div className="alert warn">{s.ocr.error}</div>}
      <div className="form-grid">
        <Field label="Weight on slip (kg) *"><input type="number" value={s.w} onChange={(e) => s.setW(e.target.value)} placeholder="Weight from slip" /></Field>
      </div>
    </>
  );
}

/* ═══════════ 3 & 5. First Weighment / Final Weighment ═══════════ */
function WeightForm({ a, sub, done, mode, edit }) {
  const { updateAdvice } = useStore();
  const first = mode === 'first';
  const r0 = edit ? (first ? a.tare : a.final) : null; // edit: the weighment as recorded (possible until the next step is done)
  const [who, whoField] = useIncharge(sub, first ? 'weighin' : 'weighout');
  const [method, setMethod] = useState(r0?.method || 'photo'); // 'photo' | 'manual'
  const [mw, setMw] = useState(r0 && r0.method === 'manual' ? String(r0.weight ?? '') : '');
  const slip = useSlipWeight(first === (a.type === 'purchase') ? 'gross' : 'tare', r0 && r0.method !== 'manual' ? { w: String(r0.weight ?? ''), photo: r0.photo || '' } : null);
  const [remark, setRemark] = useState(r0?.remark || '');
  const manual = method === 'manual';
  const w = manual ? mw : slip.w;
  const photo = slip.photo;
  const tare = a.tare?.weight;
  const net = !first && w && typeof tare === 'number' ? Math.abs(Number(w) - tare) : null;
  const planned = loadedTotal(a) * 1000; // compare with what was actually loaded (edited at Loading end)
  const valid = manual ? Number(mw) > 0 : !!photo && Number(slip.w) > 0 && !slip.ocr.reading;
  // Final weighment: show a discrepancy popup when the weighed quantity differs
  // from the advice. The reason is useful context, but is never required to save.
  const adviceKg = plannedTotal(a) * 1000;
  const diffKg = !first && net != null && adviceKg > 0 && Math.abs(net - adviceKg) > adviceKg * 0.005 ? Math.round(net - adviceKg) : 0; // + more, − less
  const extraKg = Math.abs(diffKg);
  const less = diffKg < 0;
  const [askExtra, setAskExtra] = useState(false);
  const [extraRemark, setExtraRemark] = useState('');
  const submit = (extra = '') => {
    const stamp = { time: r0?.time || nowISO(), by: r0?.by || who, ...(edit ? { editedAt: nowISO(), editedBy: who } : {}) };
    const rec = manual
      ? { weight: Number(mw), photo: '', remark: remark.trim(), method, ...stamp }
      : { weight: Number(slip.w), photo, remark: '', method, ...stamp };
    if (extraKg > 0) rec.extra = { kg: extraKg, less, adviceKg, loadingRemark: a.loading?.changeNote || '', remark: extra.trim() };
    updateAdvice(a.id, first ? { ...(edit ? {} : { stage: 'TARE_DONE' }), tare: rec } : { ...(edit ? {} : { stage: 'ADJUSTMENT' }), final: rec });
    done();
  };
  return (
    <>
      <h4>{weightName(a.type, first ? 'first' : 'final')}</h4>
      {whoField}
      {!first && (
        <div className="muted">
          {weightName(a.type, 'first')}: <b>{wtLabel(a.tare)}</b>
          {a.tare?.photo && <a href={a.tare.photo} target="_blank" rel="noreferrer" style={{ display: 'block', marginTop: 6 }}><img src={a.tare.photo} alt="First weighment slip" style={{ maxWidth: 220, borderRadius: 6, border: '1px solid #e3e8ef' }} /></a>}
        </div>
      )}

      <div className="seg">
        <button type="button" className={!manual ? 'on' : ''} onClick={() => setMethod('photo')}>📷 Photo upload</button>
        <button type="button" className={manual ? 'on' : ''} onClick={() => setMethod('manual')}>✍ Manually</button>
      </div>

      {manual ? (
        <div className="form-grid">
          <Field label="Weight (kg) *"><input type="number" value={mw} onChange={(e) => setMw(e.target.value)} placeholder="Manual weight" /></Field>
          <Field label="Remark (reason for manual entry)"><input value={remark} onChange={(e) => setRemark(e.target.value)} /></Field>
        </div>
      ) : (
        <>
          <div className="form-grid">
            <Field label={`${first ? 'First Weighment' : 'Final Weighment'} slip photo *`} span={2}><PhotoInput value={photo} onChange={slip.onPhoto} /></Field>
          </div>
          <SlipWeightField s={slip} />
        </>
      )}

      {net != null && (
        <div className={`alert ${planned && Math.abs(net - planned) > planned * 0.02 ? 'warn' : 'ok'}`}>
          {a.type === 'purchase' ? `Difference ${kg(Math.max(Number(tare), Number(w)))} − ${kg(Math.min(Number(tare), Number(w)))} = Material received` : 'Net weight'}: <b>{kg(net)}</b> {planned ? `· ${a.type === 'purchase' ? 'Ordered' : 'Planned'} ${kg(planned)}` : ''}
        </div>
      )}
      <button className="btn primary" disabled={!valid} onClick={() => (extraKg > 0 ? setAskExtra(true) : submit())}>
        {edit ? 'Save Changes' : 'Save'}
      </button>
      {askExtra && (
        <Modal title={less ? 'Less material' : 'Extra material'} onClose={() => setAskExtra(false)}
          footer={<><button className="btn" onClick={() => setAskExtra(false)}>Cancel</button><button className="btn primary" onClick={() => submit(extraRemark)}>Save Final Weighment</button></>}>
          <div className="alert warn">
            Advice <b>{kg(adviceKg)}</b> · Net weight <b>{kg(net)}</b> · <b>{kg(extraKg)} {less ? 'less' : 'more'}</b> than the advice.
          </div>
          <h4>Remark of {actOf(a).toLowerCase()} {a.loading?.endBy || a.loading?.by ? `(${a.loading.endBy || a.loading.by})` : ''}</h4>
          <div className="kv"><b>{a.loading?.changeNote || 'No remark was written at loading.'}</b></div>
          <Field label={`Your remark (optional) – why was ${less ? 'less' : 'extra'} material ${a.type === 'purchase' ? 'received' : 'loaded'}?`}>
            <textarea rows={3} value={extraRemark} onChange={(e) => setExtraRemark(e.target.value)} placeholder={less ? 'Reason for the less weight' : 'Reason for the extra weight'} />
          </Field>
        </Modal>
      )}
    </>
  );
}

/** Read-only record of a weighing – kept visible on every later stage. */
function WeightHistory({ a, mode }) {
  const { state } = useStore();
  const r = mode === 'first' ? a.tare : a.final;
  const unit = commonUnit(state.items, a.items);
  return (
    <History
      rec={r} notDone={`This ${mode === 'first' ? 'first weighment' : 'final weighment'} is not done yet.`} title={`${weightName(a.type, mode)} – History`}
      rows={(w) => [
        ['Method', w.method === 'photo' ? 'Slip photo' : 'Manual entry'],
        ...(mode === 'final' ? [
          [a.type === 'purchase' ? 'Ordered / advice qty' : 'Advice qty', `${plannedTotal(a)} ${unit}`.trim()],
          ...(a.loading?.end && loadedTotal(a) !== plannedTotal(a) ? [[a.type === 'purchase' ? 'Unloaded qty' : 'Loaded qty', `${loadedTotal(a)} ${unit}`.trim()]] : []),
        ] : []),
        ...(mode === 'final' ? [[`${weightName(a.type, 'first')}`, a.tare ? wtLabel(a.tare) : 'Not done'], ...(a.tare ? [['First weighment time', doneBy(a.tare.time, a.tare.by)], ...(a.tare.remark ? [['First weighment remark', a.tare.remark]] : [])] : [])] : []),
        [mode === 'final' ? weightName(a.type, 'final') : 'Weight', typeof w.weight === 'number' ? kg(w.weight) : 'In slip photo (see below)'],
        ['Time', doneBy(w.time, w.by)],
        w.remark && ['Remark', w.remark],
        mode === 'final' && netOf(a) != null && ['Net Weight', netText(a)],
        w.extra && [w.extra.less ? 'Less than advice' : 'Extra over advice', kg(w.extra.kg)],
        w.extra && ['Loading remark', w.extra.loadingRemark || '—'],
        w.extra && [`Weighment remark (why ${w.extra.less ? 'less' : 'extra'})`, w.extra.remark],
      ]}
    >
      {r?.photo && <MediaViewer value={r.photo} advice={a} path={[mode === 'first' ? 'tare' : 'final', 'photo']} title={`${mode === 'first' ? 'First weighment' : 'Final weighment'} slip`} thumbnail style={{ maxWidth: 260, marginTop: 10, borderRadius: 6, border: '1px solid #e3e8ef' }} />}
      {mode === 'final' && a.tare?.photo && <div><h4>{weightName(a.type, 'first')} slip</h4><MediaViewer value={a.tare.photo} advice={a} path={['tare', 'photo']} title="First weighment slip" thumbnail style={{ maxWidth: 260, borderRadius: 6, border: '1px solid #e3e8ef' }} /></div>}
      {mode === 'final' && <ReweighList a={a} />}
    </History>
  );
}

export function WeighmentPage({ sub }) {
  return (
    <StagePage
      sub={sub} module="weighin" minimalSummary title="First Weighment"
      subtitle={`${weightName(sub, 'first')} – Weighbridge. Upload the slip photo or enter the weight manually.`}
      tabs={[
        { key: 'first', label: 'First Weighment Pending', stages: ['GATED_IN'], title: 'First Weighment & Yard Movement', Form: (p) => <WeightForm {...p} mode="first" /> },
        { key: 'history', label: 'History', stages: afterStage('GATED_IN'), title: 'First Weighment History', Form: (p) => <WeightHistory {...p} mode="first" />, readOnly: true, Edit: (p) => <WeightForm {...p} mode="first" />, editable: (a) => a.stage === 'TARE_DONE' && !!a.tare },
      ]}
    />
  );
}

/* ── Re-Weighment: truck stayed inside longer than the exit TAT after its final weighment ── */
function ReweighForm({ a, sub, done }) {
  const { updateAdvice, state } = useStore();
  const [who, whoField] = useIncharge(sub, 'weighout');
  const [method, setMethod] = useState('photo');
  const [mw, setMw] = useState('');
  const slip = useSlipWeight(a.type === 'purchase' ? 'tare' : 'gross');
  const photo = slip.photo;
  const [remark, setRemark] = useState('');
  const manual = method === 'manual';
  const w = manual ? mw : slip.w;
  const t = exitTat(a, state.settings);
  const prev = a.reweighs?.at(-1) || a.final; // the weighment the TAT ran from
  const diff = w && typeof prev?.weight === 'number' ? Number(w) - prev.weight : null;
  const valid = manual ? Number(mw) > 0 : !!photo && Number(slip.w) > 0 && !slip.ocr.reading;
  const submit = () => {
    const rec = { weight: Number(w), photo: manual ? '' : photo, remark: remark.trim(), method, time: nowISO(), by: who, lateMin: t?.overMin || 0 };
    updateAdvice(a.id, { reweighs: [...(a.reweighs || []), rec] });
    done();
  };
  return (
    <>
      {t?.late && (
        <div className="alert danger">
          Exit TAT crossed: <b>{minText(t.elapsedMin)}</b> since last weighment ({fmtDT(t.from)}) – limit {minText(t.limitMin)}, late by <b>{minText(t.overMin)}</b>. Weigh the truck again.
        </div>
      )}
      <div className="muted">
        {weightName(a.type, 'first')}: <b>{wtLabel(a.tare)}</b>
        {a.tare?.photo && <a href={a.tare.photo} target="_blank" rel="noreferrer" style={{ display: 'block', marginTop: 6 }}><img src={a.tare.photo} alt="First weighment slip" style={{ maxWidth: 220, borderRadius: 6, border: '1px solid #e3e8ef' }} /></a>}
      </div>
      <div className="muted" style={{ marginTop: 6 }}>
        {weightName(a.type, 'final')}: <b>{wtLabel(a.final)}</b>
        {a.final?.photo && <a href={a.final.photo} target="_blank" rel="noreferrer" style={{ display: 'block', marginTop: 6 }}><img src={a.final.photo} alt="Final weighment slip" style={{ maxWidth: 220, borderRadius: 6, border: '1px solid #e3e8ef' }} /></a>}
      </div>
      {a.reweighs?.length > 0 && <div className="muted" style={{ marginTop: 6 }}>Last weighment: <b>{wtLabel(prev)}</b></div>}
      {whoField}
      <div className="seg">
        <button type="button" className={!manual ? 'on' : ''} onClick={() => setMethod('photo')}>📷 Photo upload</button>
        <button type="button" className={manual ? 'on' : ''} onClick={() => setMethod('manual')}>✍ Manually</button>
      </div>
      <div className="form-grid">
        {manual
          ? <Field label="Re-Weight (kg) *"><input type="number" value={mw} onChange={(e) => setMw(e.target.value)} /></Field>
          : <Field label="Re-Weighment slip photo *"><PhotoInput value={photo} onChange={slip.onPhoto} /></Field>}
        <Field label={manual ? 'Remark (reason for delay / manual entry)' : 'Remark (reason for delay)'}><input value={remark} onChange={(e) => setRemark(e.target.value)} /></Field>
      </div>
      {!manual && <SlipWeightField s={slip} />}
      {diff != null && (
        <div className={`alert ${diff ? 'warn' : 'ok'}`}>
          Difference from last weighment: <b>{diff > 0 ? '+' : ''}{kg(diff)}</b>{diff ? ' – check the truck before Gate-Out' : ' – weight matches'}
        </div>
      )}
      <button className="btn primary" disabled={!valid} onClick={submit}>Save Re-Weighment</button>
    </>
  );
}

/** Re-weighments done on this truck (list). */
function ReweighList({ a }) {
  if (!a.reweighs?.length) return null;
  return (
    <>
      <h4>Re-Weighments (exit TAT crossed)</h4>
      <table className="tbl mini">
        <thead><tr><th>#</th><th>Time</th><th>Weight</th><th>Late by</th><th>Remark</th></tr></thead>
        <tbody>
          {a.reweighs.map((r, i) => (
            <tr key={i}>
              <td>{i + 1}</td><td>{doneBy(r.time, r.by)}</td>
              <td>{kg(r.weight)}{r.photo && <> · <MediaViewer value={r.photo} advice={a} path={['reweighs', String(i), 'photo']} title="Re-weighment slip" label="Slip photo" /></>}</td>
              <td>{minText(r.lateMin || 0)}</td><td>{r.remark || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export function FinalWeighmentPage({ sub }) {
  const { state } = useStore();
  const late = (a) => !!exitTat(a, state.settings)?.late;
  return (
    <StagePage
      sub={sub} module="weighout" minimalSummary title="Final Weighment"
      subtitle={`${sub === 'purchase' ? 'After unloading' : 'After loading'}: ${weightName(sub, 'final')} – Weighbridge. Difference of the two weights = net material.`}
      tabs={[
        { key: 'final', label: 'Final Weighment Pending', stages: ['LOADED'], title: 'Final Weighment', Form: (p) => <WeightForm {...p} mode="final" />, View: (p) => <WeightHistory {...p} mode="first" /> },
        {
          key: 'reweigh', label: 'Re-Weighment (TAT late)', stages: ['GATEPASS', 'CLEARED'], filter: late, title: 'Re-Weighment', Form: ReweighForm, View: (p) => <WeightHistory {...p} mode="final" />,
          cols: [{ label: 'Delay', value: (a) => minText(exitTat(a, state.settings)?.overMin || 0), danger: () => true }],
        },
        { key: 'history', label: 'History', stages: afterStage('LOADED'), title: 'Final Weighment History', Form: (p) => <WeightHistory {...p} mode="final" />, readOnly: true, Edit: (p) => <WeightForm {...p} mode="final" />, editable: (a) => a.stage === 'ADJUSTMENT' && !!a.final && !a.reweighs?.length },
      ]}
    />
  );
}

/* ═══════════ 4. Loading / Unloading ═══════════ */
// One-step form (no start / end timing): the supervisor records exactly which items went
// on the truck (Loading) or came off it (Unloading). Rows start from the advice; quantities
// can be changed, and any other item can be added – picked from Item Master or typed.
function LoadForm({ a, sub, done, edit }) {
  const { updateAdvice, state } = useStore();
  const [who, whoField] = useIncharge(sub, 'loading');
  const act = actOf(a); // this truck's actual purpose – Loading or Unloading
  const verb = act === 'Loading' ? 'loaded' : 'unloaded';
  const master = (state.items || []).filter((x) => x.active && (!x.use || x.use === a.type));
  // Every row's item can be changed (a different item went on / came off than the advice said).
  // Advice rows remember their original item in `orig`; on save a swapped row is split into
  // the advice item with 0 qty + an "Extra" row for what was actually handled.
  const [items, setItems] = useState(() => a.items.map((i) => ({
    ...i, loadQty: String(i.loadQty ?? i.planQty ?? ''), ...(i.extra ? {} : { orig: { desc: i.desc, size: i.size, grade: i.grade } }),
  })));
  const swapped = (i) => !i.extra && i.orig && ['desc', 'size', 'grade'].some((k) => String(i[k] || '').trim() !== String(i.orig[k] || '').trim());
  const [changeNote, setChangeNote] = useState(edit ? a.loading?.changeNote || '' : '');
  const [unloadPhoto, setUnloadPhoto] = useState(edit ? a.loading?.photo || '' : '');
  const [handledBy, setHandledBy] = useState(edit ? a.loading?.handledBy || '' : '');
  const handledByLabel = act === 'Loading' ? 'Loaded by' : 'Unloaded by';
  const setItem = (x, k, v) => setItems((s) => s.map((it, n) => (n === x ? { ...it, [k]: v } : it)));
  // Item → Size → Grade dropdowns from Item Master. Changing the item picks its first size / grade,
  // changing the size picks its first grade, so the row always stays a valid Item Master combination.
  const nm = (v) => String(v || '').trim().toLowerCase();
  const uniq = (l) => [...new Set(l.filter(Boolean))];
  // The Item list shows only the product name ("MS Pipe"); the size picks the exact Item Master product behind it.
  const sameName = (m, v) => nm(baseName(m.name)) === nm(baseName(v));
  const namesAll = uniq(master.map((m) => baseName(m.name)));
  // every size of the product; when this Sales / Purchase list has only one, the same product of the other list is offered too
  const poolOf = (v) => { const own = master.filter((m) => sameName(m, v)); return own.length > 1 ? own : (state.items || []).filter((m) => m.active && sameName(m, v)); };
  const sizesOf = (i) => uniq(poolOf(i.desc).map((m) => m.size));
  const gradesOf = (i) => uniq(poolOf(i.desc).filter((m) => nm(m.size) === nm(i.size)).map((m) => m.grade));
  const pick = (x, k, v) => setItems((s) => s.map((it, n) => {
    if (n !== x) return it;
    const r = { ...it, [k]: v };
    if (k === 'desc') {
      const m = master.find((x) => sameName(x, v));
      if (m) { r.desc = m.name; r.size = m.size || ''; r.grade = m.grade || ''; } else { r.size = sizesOf(r)[0] || ''; r.grade = gradesOf(r)[0] || ''; }
    }
    if (k === 'size') {
      const m = poolOf(r.desc).find((x) => nm(x.size) === nm(v));
      if (m) r.desc = m.name;
      r.grade = gradesOf(r)[0] || '';
    }
    return r;
  }));
  // one dropdown cell; the row's current value stays listed even if it is not in Item Master
  const Pick = ({ x, k, opts, ph }) => {
    const v = (k === 'desc' ? baseName(items[x][k]) : items[x][k]) || '';
    const all = v && !opts.some((o) => nm(o) === nm(v)) ? [v, ...opts] : opts;
    return (
      <Select value={all.find((o) => nm(o) === nm(v)) || ''} onChange={(e) => pick(x, k, e.target.value)} style={{ width: '100%' }}>
        {!v && <option value="">{ph}</option>}
        {all.map((o) => <option key={o} value={o}>{o}</option>)}
      </Select>
    );
  };
  const changed = items.some((i) => i.extra || swapped(i) || Number(i.loadQty) !== Number(i.planQty));
  const itemsOk = items.every((i) => i.desc.trim() && i.loadQty !== '' && Number(i.loadQty) >= 0) && items.some((i) => Number(i.loadQty) > 0);
  const total = items.reduce((s, i) => s + (Number(i.loadQty) || 0), 0);
  const totalUnit = commonUnit(state.items, items); // shown only when every row uses the same unit

  return (
    <>
      <div className="alert info">1st weight: {wtLabel(a.tare)} · Advice total <b>{q3(plannedTotal(a))} {commonUnit(state.items, a.items)}</b></div>
      {whoField}
      <h4>Items {verb}</h4>
      <p className="muted">Enter the quantity actually {verb} for each advice item (0 if it was not {verb}). Choose the Size from the list. If a different item was {verb}, use "+ Add item" for it.</p>
      <table className="tbl mini">
        <thead><tr><th>Item</th><th>Size</th>{a.type !== 'purchase' && <th>Type</th>}{a.type !== 'purchase' && <th>Feet</th>}<th>Advice</th><th>{act === 'Loading' ? 'Loaded' : 'Unloaded'} *</th><th /></tr></thead>
        <tbody>
          {items.map((i, x) => {
            const diff = i.extra || swapped(i) || Number(i.loadQty) !== Number(i.planQty);
            return (
              <tr key={x}>
                <td>
                  {/* the advice item is fixed – only its size is chosen (every size of that product); an extra row picks its own item */}
                  {!i.extra && i.desc
                    ? <b>{baseName(i.desc)}</b>
                    : master.length > 0
                      ? <Pick x={x} k="desc" opts={namesAll} ph="— Select item * —" />
                      : <input value={i.desc} placeholder="Item *" onChange={(e) => setItem(x, 'desc', e.target.value)} />}
                  {swapped(i) && (
                    <div className="muted" style={{ fontSize: 12, marginTop: 3 }}>
                      Advice: {baseName(i.orig.desc)} {i.orig.size} {i.orig.grade}{' '}
                      <button className="btn sm" style={{ padding: '0 6px' }} onClick={() => setItems((s) => s.map((it, n) => (n === x ? { ...it, ...it.orig } : it)))}>Undo</button>
                    </div>
                  )}
                </td>
                <td>{master.length > 0 ? <Pick x={x} k="size" opts={sizesOf(i)} ph="— Size —" /> : <input value={i.size} onChange={(e) => setItem(x, 'size', e.target.value)} />}</td>
                {a.type !== 'purchase' && <td>{i.grade || 'Regular'}</td>}
                {a.type !== 'purchase' && <td>{Number(i.feet) > 0 ? `${i.feet} ft` : '—'}</td>}
                <td>{i.extra ? <span className="badge amber">Extra</span> : <>{q3(i.planQty)} {unitOf(state.items, i.orig || i)}{swapped(i) && <span className="badge amber" style={{ marginLeft: 6 }}>Changed</span>}</>}</td>
                <td className={diff ? 'tone-amber' : ''}>
                  <input type="number" step="0.01" min="0" value={i.loadQty} onChange={(e) => setItem(x, 'loadQty', e.target.value)} style={{ width: 90 }} /> <b>{unitOf(state.items, i)}</b>
                </td>
                <td>{i.extra && <button className="icon-btn" title="Remove" onClick={() => setItems((s) => s.filter((_, n) => n !== x))}>✕</button>}</td>
              </tr>
            );
          })}
          <tr><td colSpan={a.type !== 'purchase' ? 5 : 3}><b>Total</b></td><td>{plannedTotal(a)} {totalUnit}</td><td><b>{Math.round(total * 1000) / 1000} {totalUnit}</b></td><td /></tr>
        </tbody>
      </table>
      <button className="btn sm" onClick={() => setItems((s) => [...s, { desc: '', size: '', grade: '', reqQty: 0, planQty: 0, loadQty: '', extra: true }])}>
        + Add item
      </button>
      {/* photo of the truck being loaded / unloaded – for both Sales and Purchase trucks */}
      <div className="form-grid">
        <Field label={`${act} photo (optional)`} span={2} hint={`Photo of the truck during ${act.toLowerCase()} – camera opens on mobile`}>
          <PhotoInput value={unloadPhoto} onChange={setUnloadPhoto} />
        </Field>
        <Field label={`${handledByLabel} (optional)`} span={2}>
          <input value={handledBy} placeholder={`Enter name of the person who ${verb} the material`} onChange={(e) => setHandledBy(e.target.value)} />
        </Field>
      </div>
      {changed && (
        <div className="form-grid">
          <Field label="Reason for change from advice (optional)" span={2}>
            <input value={changeNote} placeholder="e.g. Party asked for 2 MT extra by phone / stock was low" onChange={(e) => setChangeNote(e.target.value)} />
          </Field>
        </div>
      )}

      <button className="btn primary" disabled={!itemsOk} onClick={() => {
        const note = changed ? changeNote.trim() : '';
        const saved = items.flatMap(({ orig, ...i }) => {
          const row = { ...i, desc: i.desc.trim(), loadQty: Number(i.loadQty) || 0 };
          if (!swapped({ ...i, orig })) return [row];
          // advice item was not handled – a different item was
          return [{ ...row, ...orig, loadQty: 0 }, { ...row, reqQty: 0, planQty: 0, extra: true }];
        });
        updateAdvice(a.id, edit
          ? { items: saved, loading: { ...a.loading, changeNote: note, photo: unloadPhoto, handledBy: handledBy.trim(), editedBy: who, editedAt: nowISO() } }
          : { stage: 'LOADED', items: saved, loading: { end: nowISO(), by: who, endBy: who, changeNote: note, photo: unloadPhoto, handledBy: handledBy.trim() } });
        done();
      }}>
        {edit ? 'Save Changes' : `Save ${act}`}
      </button>
    </>
  );
}

/** A photo that opens big in a window when clicked (a browser does not open a saved photo from a plain link). */
function PhotoButton({ advice, title }) {
  const src = advice.loading?.photo;
  if (!src) return null;
  return <MediaViewer value={src} advice={advice} path={['loading', 'photo']} title={title} label="Photo" />;
}
/** Read-only record once loading/unloading is saved – kept visible on every later stage. */
function LoadingHistory({ a }) {
  const act = actOf(a);
  return (
    <History
      rec={a.loading?.end && a.loading} notDone={`${act} is not complete for this truck yet.`} title={`${act} History`}
      rows={(l) => [
        ['Recorded', doneBy(l.end, l.handledBy || l.endBy || l.by)],
        ['Qty', `Advice ${plannedTotal(a)} → ${act === 'Loading' ? 'Loaded' : 'Unloaded'} ${loadedTotal(a)}`],
        l.changeNote && ['Item change', <span className="tone-amber">{l.changeNote}</span>],
        l.editedAt && ['Last edited', doneBy(l.editedAt, l.editedBy)],
      ]}
    >
      <AdviceVsActual a={a} />
      {a.loading?.photo && (
        <div style={{ marginTop: 10 }}>
          <h4>{act} photo</h4>
          <MediaViewer value={a.loading.photo} advice={a} path={['loading', 'photo']} title={`${act} photo`} thumbnail style={{ maxWidth: 280, borderRadius: 6, border: '1px solid #e3e8ef' }} />
        </div>
      )}
    </History>
  );
}

export function LoadingPage({ sub }) {
  const L = labelsFor(sub);
  return (
    <StagePage
      sub={sub} module="loading" title={L.act} subtitle={`${L.act} Supervisor – record which items were ${L.act === 'Loading' ? 'loaded on' : 'unloaded from'} the truck.`}
      tabs={[
        { key: 'pending', label: `${L.act} Pending`, stages: ['TARE_DONE'], title: `Record ${L.act}`, Form: LoadForm },
        {
          key: 'history', label: 'History', stages: afterStage('TARE_DONE'),
          title: `${L.act} History`, Form: LoadingHistory, readOnly: true,
          Edit: LoadForm, editable: (a) => ['LOADED', 'ADJUSTMENT', 'FINAL_DONE'].includes(a.stage),
          cols: [{ label: 'Qty', value: (a) => `${plannedTotal(a)} → ${loadedTotal(a)}` }],
          rowActions: (a) => <PhotoButton advice={a} title={`${actOf(a)} photo`} />,
        },
      ]}
    />
  );
}

/**
 * Side-by-side check: on the left what the Advice asked for, on the right what the
 * loading / unloading supervisor actually put on (or took off) the truck.
 * Shown to Invoice & Document Verification (sales) and Material Receipt (purchase).
 */
function AdviceVsActual({ a }) {
  const { state } = useStore();
  const unit = (i) => unitOf(state.items, i);
  const act = actOf(a);
  const done = act === 'Loading' ? 'Loaded' : 'Unloaded';
  const planned = a.items.filter((i) => !i.extra);
  const actual = a.items.filter((i) => Number(i.loadQty ?? i.planQty ?? 0) > 0 || i.extra);
  const qtyOf = (i) => Number(i.loadQty ?? i.planQty ?? 0);
  const mismatch = a.items.some((i) => i.extra || qtyOf(i) !== Number(i.planQty || 0));
  const r3 = (v) => Math.round(v * 1000) / 1000;
  return (
    <>
      <h4>Advice vs Actual {act}{a.no ? ` · ${a.no}` : ''}</h4>
      {mismatch
        ? <div className="alert warn">Actual {act.toLowerCase()} differs from the advice{a.loading?.changeNote ? <> – <b>{a.loading.changeNote}</b></> : ''}</div>
        : <div className="alert ok">Actual {act.toLowerCase()} matches the advice.</div>}
      <div className="side-by-side">
        <div className="sbs-col">
          <div className="sbs-head">Advice (planned){a.no ? <span className="muted"> · {a.no}</span> : null}</div>
          <table className="tbl mini">
            <thead><tr><th>Item</th><th>Size</th>{a.type !== 'purchase' && <th>Type</th>}{a.type !== 'purchase' && <th>Feet</th>}<th>Unit</th><th>Qty</th></tr></thead>
            <tbody>
              {planned.map((i, x) => (
                <tr key={x}><td>{baseName(i.desc)}</td><td>{i.size}</td>{a.type !== 'purchase' && <td>{i.grade || 'Regular'}</td>}{a.type !== 'purchase' && <td>{Number(i.feet) > 0 ? i.feet : '—'}</td>}<td>{unit(i)}</td><td>{q3(i.planQty)}</td></tr>
              ))}
              <tr><td colSpan={a.type !== 'purchase' ? 5 : 3}><b>Total</b></td><td><b>{q3(r3(plannedTotal(a)))}</b></td></tr>
            </tbody>
          </table>
        </div>
        <div className="sbs-col">
          <div className="sbs-head">{done} by supervisor{a.loading?.handledBy || a.loading?.endBy || a.loading?.by ? <span className="muted"> · {a.loading.handledBy || a.loading.endBy || a.loading.by}</span> : null}</div>
          {!a.loading?.end && <div className="alert">{act} not recorded yet.</div>}
          <table className="tbl mini">
            <thead><tr><th>Item</th><th>Size</th>{a.type !== 'purchase' && <th>Type</th>}{a.type !== 'purchase' && <th>Feet</th>}<th>Unit</th><th>Qty</th></tr></thead>
            <tbody>
              {actual.map((i, x) => {
                const diff = i.extra || qtyOf(i) !== Number(i.planQty || 0);
                return (
                  <tr key={x}>
                    <td>{baseName(i.desc)}{i.extra && <span className="badge amber" style={{ marginLeft: 6 }}>Extra</span>}</td>
                    <td>{i.size}</td>{a.type !== 'purchase' && <td>{i.grade || 'Regular'}</td>}{a.type !== 'purchase' && <td>{Number(i.feet) > 0 ? i.feet : '—'}</td>}<td>{unit(i)}</td>
                    <td className={diff ? 'tone-amber' : ''}>
                      <b>{q3(qtyOf(i))}</b>
                      {diff && !i.extra && <span className="muted"> ({qtyOf(i) - Number(i.planQty || 0) > 0 ? '+' : ''}{q3(r3(qtyOf(i) - Number(i.planQty || 0)))})</span>}
                    </td>
                  </tr>
                );
              })}
              <tr><td colSpan={a.type !== 'purchase' ? 5 : 3}><b>Total</b></td><td className={mismatch ? 'tone-amber' : ''}><b>{q3(loadedTotal(a))}</b></td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

/** The commercial quantity chosen in Invoice Quantity Adjustment, not the physical loaded/unloaded quantity. */
function InvoiceAdjustedQuantity({ a }) {
  // Advice vs actual loading / unloading first, and below it the actual quantity vs the quantity chosen for the invoice
  if (!a.invoiceAdjustment) return <AdviceVsActual a={a} />; // older records made before this step
  return (
    <>
      <AdviceVsActual a={a} />
      <ActualVsInvoice a={a} />
    </>
  );
}

/* ═══════════ 6. Invoice Quantity Adjustment ═══════════ */

function InvoiceQuantityAdjustmentForm({ a, sub, done, edit }) {
  const { updateAdvice, state } = useStore();
  const [who, whoField] = useIncharge(sub, 'adjustment');
  const old = a.invoiceAdjustment || null;
  const loadingQty = Math.round(loadedTotal(a) * 1000) / 1000;
  // Invoice quantities are their own copy: changing them corrects the commercial invoice,
  // without overwriting the physical Loading / Unloading record.
  const [lines, setLines] = useState(() => {
    // Once an adjustment has been saved, its lines are the invoice's source of
    // truth. In particular, do not put a line back after the user removed it.
    const savedLines = old?.lines?.length ? old.lines : null;
    // an item that was not loaded / unloaded (changed or dropped at Loading) is not an invoice line, so it is not offered here
    const base = savedLines || a.items.map((item, i) => ({ ...item, index: i })).filter((item) => item.extra || Number(item.loadQty ?? item.planQty ?? 0) > 0);
    const out = base.map((source, position) => {
      const index = Number.isFinite(Number(source.index)) ? Number(source.index) : position;
      const item = a.items[index] || a.items[position] || {};
      const saved = savedLines ? source : null;
      return {
        index,
        desc: saved?.desc ?? item.desc,
        size: saved?.size ?? item.size,
        grade: saved?.grade || item.grade || 'Regular',
        feet: saved?.feet ?? item.feet ?? '',
        uom: saved?.uom ?? item.uom,
        orderRef: saved?.orderRef || item.orderRef || a.orderRef,
        qty: String(saved?.qty ?? item.loadQty ?? item.planQty ?? ''),
      };
    });
    // Records saved by the first adjustment version did not have per-item lines.
    // Keep their already-selected final total when this adjustment is opened again.
    if (!old?.lines?.length && Number(old?.qty) > 0 && out.length) {
      const diff = Number(old.qty) - out.reduce((sum, i) => sum + (Number(i.qty) || 0), 0);
      out[out.length - 1].qty = String(Math.max(0, Math.round(((Number(out[out.length - 1].qty) || 0) + diff) * 1000) / 1000));
    }
    return out;
  });
  const setQty = (index, qty) => setLines((all) => all.map((line) => (line.index === index ? { ...line, qty } : line)));
  const setGrade = (index, grade) => setLines((all) => all.map((line) => (line.index === index ? { ...line, grade } : line)));
  const removeLine = (index) => setLines((all) => all.filter((line) => line.index !== index));
  const nameKey = (value) => String(baseName(value) || '').trim().toLowerCase();
  const typeOptions = (line) => [...new Set([
    line.grade, 'Regular', 'J/L',
    ...(state.items || []).filter((item) => item.use === 'sales' && nameKey(item.name) === nameKey(line.desc) && (!line.size || String(item.size || '').trim().toLowerCase() === String(line.size || '').trim().toLowerCase())).map((item) => item.grade),
  ].filter(Boolean))];
  const finalQty = Math.round(lines.reduce((sum, line) => sum + (Number(line.qty) || 0), 0) * 1000) / 1000;
  const adjustmentQty = Math.round((finalQty - loadingQty) * 1000) / 1000;
  const valid = lines.length > 0 && lines.every((line) => line.qty !== '' && Number.isFinite(Number(line.qty)) && Number(line.qty) >= 0) && finalQty > 0;
  const purchase = a.type === 'purchase';
  // Sales: the invoice quantity may differ from the net weighment by 200 kg at most
  const netKg = netOf(a);
  const diffKg = netKg != null ? Math.round(Math.abs(finalQty * 1000 - netKg)) : 0;
  const overLimit = !purchase && netKg != null && diffKg > 200;
  const [showOver, setShowOver] = useState(false);

  return (
    <>
      {showOver && (
        <Modal title="Cannot submit" onClose={() => setShowOver(false)} footer={<button className="btn primary" onClick={() => setShowOver(false)}>OK</button>}>
          <p>This cannot be submitted. The invoice quantity (<b>{kg(finalQty * 1000)}</b>) differs from the net weighment (<b>{kg(netKg)}</b>) by <b>{kg(diffKg)}</b> – more than the 200 kg allowed. Correct the quantity.</p>
        </Modal>
      )}
      <div className="alert info">Set the commercial invoice quantity here. The saved final quantity will automatically be used in {purchase ? 'Material Receipt (GRN) and Accounts' : 'Invoice & Document Verification'}.</div>
      <div className="alert info">
        First weighment: <b>{wtLabel(a.tare)}</b> · Final weighment: <b>{wtLabel(a.final)}</b> · Net weighment: <b>{netText(a)}</b>
      </div>
      <AdviceVsActual a={a} />
      {whoField}
      <h4>{purchase ? 'Supplier Invoice Quantity' : 'Loaded Quantity for Invoice'}</h4>
      <p className="muted">Edit the Qty of each material exactly like Loading / Unloading. This changes only the invoice quantity, not the saved physical {purchase ? 'unloading' : 'loading'} record.</p>
      <table className="tbl mini">
        <thead><tr><th>Item</th><th>Size</th>{!purchase && <th>Type</th>}{!purchase && <th>Feet</th>}<th>Loaded Qty *</th><th>Unit</th><th aria-label="Remove item" /></tr></thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.index}>
              <td>{baseName(line.desc)}</td>
              <td>{line.size || '—'}</td>
              {!purchase && <td><Select value={line.grade || 'Regular'} onChange={(e) => setGrade(line.index, e.target.value)} style={{ minWidth: 110 }}>{typeOptions(line).map((type) => <option key={type} value={type}>{type}</option>)}</Select></td>}
              {!purchase && <td>{Number(line.feet) > 0 ? `${line.feet} ft` : '—'}</td>}
              <td><input type="number" min="0" step="0.001" value={line.qty} onChange={(e) => setQty(line.index, e.target.value)} style={{ width: 110 }} /></td>
              <td>{unitOf(state.items, line) || 'MT'}</td>
              <td>{lines.length > 1 && <button type="button" className="icon-btn" title="Remove item from invoice" aria-label={`Remove ${baseName(line.desc) || 'item'} from invoice`} onClick={() => removeLine(line.index)}>✕</button>}</td>
            </tr>
          ))}
          <tr><td colSpan={purchase ? 2 : 4}><b>Total</b></td><td><b>{finalQty}</b></td><td>MT</td><td /></tr>
        </tbody>
      </table>
      {!valid && <div className="alert warn">Final invoice quantity must be greater than zero.</div>}
      {overLimit && <div className="alert warn">Invoice quantity differs from the net weighment by {kg(diffKg)} – only up to 200 kg is allowed.</div>}
      <button className="btn primary" disabled={!valid} onClick={() => {
        if (overLimit) { setShowOver(true); return; }
        const time = nowISO();
        updateAdvice(a.id, {
          ...(edit ? {} : { stage: 'FINAL_DONE' }),
          invoiceAdjustment: {
            loadedQty: loadingQty, adjustment: adjustmentQty, qty: finalQty,
            lines: lines.map((line) => ({ ...line, qty: Number(line.qty) || 0 })), remark: old?.remark || '',
            time: old?.time || time, by: old?.by || who,
            ...(old ? { editedAt: time, editedBy: who } : {}),
          },
        });
        done();
      }}>{edit ? 'Save Adjustment' : purchase ? 'Save & Continue to GRN' : 'Save & Continue to Invoice'}</button>
    </>
  );
}

/** Actual loading / unloading on the left, the quantity chosen for the invoice on the right (differences marked). */
function ActualVsInvoice({ a }) {
  const { state } = useStore();
  const r = a.invoiceAdjustment;
  const act = actOf(a);
  const purchase = a.type === 'purchase';
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const qtyOf = (i) => Number(i.loadQty ?? i.planQty ?? 0);
  const actual = a.items.map((item, index) => ({ item, index })).filter(({ item }) => qtyOf(item) > 0 || item.extra);
  const lines = r.lines?.length ? r.lines : actual.map(({ item, index }) => ({ ...item, index, qty: qtyOf(item) }));
  const actualAt = (line, pos) => { const src = a.items[Number.isFinite(Number(line.index)) ? Number(line.index) : pos]; return src ? qtyOf(src) : 0; };
  const diffTotal = r3(Number(r.qty) - loadedTotal(a));
  const cols = purchase ? 3 : 4;
  return (
    <>
      <h4>Actual {act} vs Invoice Adjustment{a.no ? ` · ${a.no}` : ''}</h4>
      <div className={`alert ${diffTotal ? 'warn' : 'ok'}`}>
        {diffTotal
          ? <>Invoice quantity <b>{q3(r.qty)}</b> differs from the actual {act.toLowerCase()} <b>{q3(loadedTotal(a))}</b> by <b>{diffTotal > 0 ? '+' : ''}{q3(diffTotal)}</b>{r.remark ? <> – <b>{r.remark}</b></> : ''}</>
          : <>Invoice quantity matches the actual {act.toLowerCase()}.</>}
      </div>
      <div className="side-by-side">
        <div className="sbs-col">
          <div className="sbs-head">Actual {act.toLowerCase()}{a.loading?.handledBy || a.loading?.endBy || a.loading?.by ? <span className="muted"> · {a.loading.handledBy || a.loading.endBy || a.loading.by}</span> : null}</div>
          <table className="tbl mini">
            <thead><tr><th>Item</th><th>Size</th>{!purchase && <th>Type</th>}<th>Unit</th><th>Qty</th></tr></thead>
            <tbody>
              {actual.map(({ item, index }) => (
                <tr key={index}><td>{baseName(item.desc)}{item.extra && <span className="badge amber" style={{ marginLeft: 6 }}>Extra</span>}</td><td>{item.size}</td>{!purchase && <td>{item.grade || 'Regular'}</td>}<td>{unitOf(state.items, item) || 'MT'}</td><td>{q3(qtyOf(item))}</td></tr>
              ))}
              <tr><td colSpan={cols}><b>Total</b></td><td><b>{q3(loadedTotal(a))}</b></td></tr>
            </tbody>
          </table>
        </div>
        <div className="sbs-col">
          <div className="sbs-head">Invoice Adjustment<span className="muted"> · Quantity used for invoice{r.by ? ` · ${r.by}` : ''}</span></div>
          <table className="tbl mini">
            <thead><tr><th>Item</th><th>Size</th>{!purchase && <th>Type</th>}<th>Unit</th><th>Qty</th></tr></thead>
            <tbody>
              {lines.map((line, pos) => {
                const d = r3(Number(line.qty) - actualAt(line, pos));
                return (
                  <tr key={line.index ?? pos}>
                    <td>{baseName(line.desc)}</td><td>{line.size || '—'}</td>{!purchase && <td>{line.grade || 'Regular'}</td>}<td>{unitOf(state.items, line) || 'MT'}</td>
                    <td className={d ? 'tone-amber' : ''}><b>{q3(line.qty)}</b>{d ? <span className="muted"> ({d > 0 ? '+' : ''}{q3(d)})</span> : null}</td>
                  </tr>
                );
              })}
              <tr><td colSpan={cols}><b>Total invoice quantity</b></td><td className={diffTotal ? 'tone-amber' : ''}><b>{q3(r.qty)}</b></td></tr>
            </tbody>
          </table>
        </div>
      </div>
      {r.editedAt && <p className="muted">Last edited: {doneBy(r.editedAt, r.editedBy)}</p>}
    </>
  );
}

function InvoiceQuantityAdjustmentHistory({ a }) {
  if (!a.invoiceAdjustment) return <div className="alert">Invoice quantity adjustment is not complete yet.</div>;
  return (
    <>
      <div className="alert info">
        First weighment: <b>{wtLabel(a.tare)}</b> · Final weighment: <b>{wtLabel(a.final)}</b> · Net weighment: <b>{netText(a)}</b>
      </div>
      <AdviceVsActual a={a} />
      <ActualVsInvoice a={a} />
    </>
  );
}

export function InvoiceQuantityAdjustmentPage({ sub }) {
  const purchase = sub === 'purchase';
  const title = purchase ? 'Supplier Invoice Quantity Adjustment' : 'Invoice Quantity Adjustment';
  return (
    <StagePage
      sub={sub} module="adjustment" title={title}
      subtitle={`After final weighment, adjust the ${purchase ? 'supplier invoice' : 'loaded'} quantity if needed. This final quantity is used on the ${purchase ? 'GRN and Accounts' : 'tax invoice'}.`}
      tabs={[
        { key: 'pending', label: 'Adjustment Pending', stages: ['ADJUSTMENT'], title, Form: InvoiceQuantityAdjustmentForm },
        { key: 'history', label: 'History', stages: afterStage('ADJUSTMENT'), title: `${title} History`, Form: InvoiceQuantityAdjustmentHistory, readOnly: true, Edit: InvoiceQuantityAdjustmentForm, editable: (a) => a.stage === 'FINAL_DONE' && !!a.invoiceAdjustment },
      ]}
    />
  );
}

/* ═══════════ 7. Invoice & Document Verification ═══════════ */

// The agreed order rate remains the comparison point even after Accounts
// corrects a commercial document. It is saved on each estimate line first.
const rateKey = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const sameRateItem = (orderItem, line) => {
  const orderName = rateKey(baseName(orderItem?.desc));
  const lineName = rateKey(baseName(line?.desc));
  const sameName = !orderName || !lineName || orderName === lineName || lineName.startsWith(orderName) || orderName.startsWith(lineName);
  const orderSize = rateKey(orderItem?.size);
  const lineSize = rateKey(line?.size);
  return sameName && (!orderSize || !lineSize || orderSize === lineSize);
};
const originalBasicRate = (a, line, state) => {
  const saved = Number(line?.orderRate);
  if (saved > 0) return saved;
  const ref = line?.orderRef || a.orderRef;
  const order = orderInfo(state.orders, state.advices, { type: a.type, orderRef: ref })?.o;
  const match = order?.items?.find((item) => sameRateItem(item, line))
    || (order?.items?.length === 1 ? order.items[0] : null)
    || order?.items?.find((item) => Number(item.baseRate ?? item.rate) > 0);
  return Number(match?.baseRate ?? match?.rate ?? order?.po?.rate ?? 0) || 0;
};
// J/L pipes: extra charge per MT by pipe length – below 15 ft ₹1000, 15 ft and above ₹500. Regular pipes have none.
const jlExtraFor = (grade, feet) => (grade === 'J/L' && Number(feet) > 0 ? (Number(feet) < 15 ? 1000 : 500) : 0);
// Sales: lower basic rate = Debit Note, higher = Credit Note.
// Purchase: lower basic rate = Credit Note, higher = Debit Note.
const documentRouteFor = (a, lines, state) => {
  const variance = lines.reduce((sum, line) => {
    const original = originalBasicRate(a, line, state);
    return original > 0 ? sum + ((Number(line.rate) || 0) - original) * (Number(line.qty) || 0) : sum;
  }, 0);
  const direction = variance < -0.005 ? 'decrease' : variance > 0.005 ? 'increase' : 'same';
  const documentType = direction === 'same'
    ? 'Final Bill'
    : a.type === 'sales'
      ? (direction === 'decrease' ? 'Debit Note' : 'Credit Note')
      : (direction === 'decrease' ? 'Credit Note' : 'Debit Note');
  return { documentType, direction, variance: Math.round(variance * 100) / 100 };
};
const savedDocumentType = (a) => a.billing?.documentType || a.accounts?.estimate?.documentType || a.estimate?.documentType || 'Final Bill';
const documentTypeBadge = (a) => {
  const type = savedDocumentType(a);
  const tone = type === 'Debit Note' ? 'amber' : type === 'Credit Note' ? 'red' : 'green';
  return <span className={`badge ${tone}`}>{type}</span>;
};

function BillingForm({ a, sub, done, edit, mode = 'invoice' }) {
  const { updateAdvice, state } = useStore();
  const [who, whoField] = useIncharge(sub, 'billing');
  const estimateMode = mode === 'estimate';
  // Next invoice number: INV/<financial year>/<running no.>, e.g. INV/26-27/0001 (April–March year)
  const nextInvoiceNo = () => {
    const d = new Date(), y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
    const fy = `${String(y).slice(-2)}-${String(y + 1).slice(-2)}`;
    const used = state.advices.map((x) => String(x.billing?.invoiceNo || '')).filter((n) => n.startsWith(`INV/${fy}/`)).map((n) => Number(n.split('/')[2]) || 0);
    return `INV/${fy}/${String(Math.max(0, ...used) + 1).padStart(4, '0')}`;
  };
  const net = netOf(a);
  const exWorks = termsOf(a) === 'ex'; // Ex-Works: freight is paid by the party – not added to invoice
  // Estimate is the commercial calculation saved first.  The tax invoice is only
  // created from the Final Bill tab after that estimate has been reviewed.
  const savedInvoice = a.billing || null;
  const savedEstimate = a.estimate || null;
  const old = estimateMode ? savedEstimate : (savedInvoice || savedEstimate);
  const adjustmentQty = Number(a.invoiceAdjustment?.qty);
  const finalAdjustedQty = Number.isFinite(adjustmentQty) && adjustmentQty > 0 ? Math.round(adjustmentQty * 1000) / 1000 : null;
  // HSN code: what is on the invoice already, else the one saved in Master → Products for this material (it can be typed / changed here)
  const masterHsn = ((state.items || []).find((m) => m.hsn && a.items.some((i) => lineIsItem(i, m)))
    || (state.items || []).find((m) => m.hsn && a.items.some((i) => String(i.desc || '').trim().toLowerCase() === String(m.name || '').trim().toLowerCase())))?.hsn || '';
  const [hsn, setHsn] = useState(savedInvoice?.hsn || masterHsn || hsnOfName(a.items?.[0]?.desc));
  // The invoice follows the paper bill: every material has its own basic rate, difference,
  // loading and final rate. Quantity comes from Invoice Quantity Adjustment when available.
  const [priceLines, setPriceLines] = useState(() => {
    const adjustedSource = Array.isArray(a.invoiceAdjustment?.lines) && a.invoiceAdjustment.lines.length
      ? a.invoiceAdjustment.lines
      : a.items.map((item, index) => ({ ...item, index, qty: item.loadQty ?? item.planQty ?? 0 }));
    // A zero-quantity line is not part of the commercial invoice. Older
    // adjustments can contain such rows, and requiring a rate for them keeps
    // the Save Invoice button disabled even though the invoice total is valid.
    const adjusted = adjustedSource.filter((line) => Number(line.qty ?? line.loadQty ?? line.planQty) > 0);
    const savedLines = old?.lines || [];
    const initial = adjusted.map((line, position) => {
      const index = Number.isFinite(Number(line.index)) ? Number(line.index) : position;
      const item = a.items[index] || a.items[position] || {};
      const saved = savedLines.find((x) => Number(x.index) === index)
        || savedLines.find((x) => String(x.orderRef || '') === String(line.orderRef || item.orderRef || a.orderRef || '') && String(x.desc || '') === String(line.desc || item.desc || ''))
        || (savedLines.length === 1 && adjusted.length === 1 ? savedLines[0] : null);
      const qty = saved?.qty ?? line.qty ?? item.loadQty ?? item.planQty ?? 0;
      const totalQty = adjusted.reduce((sum, x) => sum + (Number(x.qty ?? x.loadQty ?? x.planQty) || 0), 0) || 1;
      return {
        index, orderRef: line.orderRef || item.orderRef || a.orderRef || '', desc: line.desc || item.desc || '', size: line.size || item.size || '', grade: line.grade || item.grade || '',
        feet: String(line.feet ?? item.feet ?? saved?.feet ?? ''),
        jl: String(saved?.jl ?? jlExtraFor(line.grade || item.grade, line.feet ?? item.feet) ?? ''),
        pcs: String(saved?.pcs ?? line.pcs ?? item.pcs ?? ''),
        qty: String(qty), rate: String(saved?.rate ?? item.rate ?? a.rate ?? ''),
        orderRate: Number(saved?.orderRate) || originalBasicRate(a, { ...item, ...line, orderRef: line.orderRef || item.orderRef || a.orderRef || '' }, state),
        // Difference of the size as it was on the party's order date (Master → Size Difference): an order placed before a rate change keeps the older rate
        ...(() => {
          if (saved?.diff != null || old) return { diff: String((saved?.diff ?? Number(old?.gauge || 0) / totalQty) || ''), diffType: saved?.diffType || '' };
          const ref = line.orderRef || item.orderRef || a.orderRef || '';
          const od = String(orderInfo(state.orders, state.advices, { type: a.type, orderRef: ref })?.o?.date || a.date || nowISO()).slice(0, 10);
          const hit = sizeDiffOn(state.settings, line.size || item.size, od);
          return { diff: String(hit?.rate || ''), diffType: hit?.type || '' };
        })(),
        loading: saved?.loading != null ? String(saved.loading || '') : (old ? String((Number(old.extra || 0) / totalQty) || '') : '385'), // new invoice: Loading starts at 385 ₹/MT (editable)
      };
    });
    // Older invoices had only one final quantity. Keep that quantity intact when opening them for editing.
    if (!a.invoiceAdjustment?.lines?.length && Number(old?.qty) > 0 && initial.length) {
      const difference = Number(old.qty) - initial.reduce((sum, line) => sum + (Number(line.qty) || 0), 0);
      initial[initial.length - 1].qty = String(Math.max(0, Math.round(((Number(initial[initial.length - 1].qty) || 0) + difference) * 1000) / 1000));
    }
    return initial;
  });
  const setPriceLine = (index, key, value) => setPriceLines((all) => all.map((line, i) => (i === index ? { ...line, [key]: value } : line)));
  const [verified, setVerified] = useState(a.docVerify ? a.docVerify.verified || 'Yes' : ''); // '' | 'Yes' | 'No'
  const [verificationRemark, setVerificationRemark] = useState(a.docVerify?.remark || '');
  const [f, setF] = useState(old ? {
    freight: exWorks ? '' : String(old.freight || ''), other: String(old.other || ''), gstPct: String(old.gstPct ?? '18'), tdsPct: String(old.tdsPct ?? '1'),
    invoiceNo: savedInvoice?.invoiceNo || nextInvoiceNo(), ewayBill: savedInvoice?.ewayBill || '', remark: savedInvoice?.remark || '',
  } : {
    freight: exWorks ? '' : String(a.freight || ''), other: '',
    gstPct: '18', tdsPct: '1', invoiceNo: nextInvoiceNo(), ewayBill: '', remark: '',
  });
  // Insurance is charged in whole rupees: ₹583.25 becomes ₹583 and ₹583.67 becomes ₹584.
  // Keep this here as well as in the input so a value saved without leaving the field is still correct.
  const n = (k) => {
    const value = Number(f[k]) || 0;
    return k === 'other' ? Math.round(value) : value;
  };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const calculatedLines = priceLines.map((line) => {
    const qty = Number(line.qty) || 0;
    const rate = Number(line.rate) || 0;
    const diff = Number(line.diff) || 0;
    const loading = Number(line.loading) || 0;
    const jl = Number(line.jl) || 0;
    const finalRate = rate + diff + loading + jl;
    return { ...line, qty, rate, diff, loading, jl, finalRate, amount: qty * finalRate };
  });
  const documentRoute = documentRouteFor(a, calculatedLines, state);
  const linesQty = calculatedLines.reduce((sum, line) => sum + line.qty, 0);
  // Insurance starts at ₹25 per MT of the invoice quantity, rounded to the nearest whole rupee.
  // Once the user types a value it stays as typed (and is rounded when they leave the field).
  const [insTouched, setInsTouched] = useState(false);
  useEffect(() => {
    if (!old && !insTouched) setF((s) => ({ ...s, other: linesQty > 0 ? String(Math.round(25 * linesQty)) : '' }));
  }, [linesQty]); // eslint-disable-line react-hooks/exhaustive-deps
  const basic = calculatedLines.reduce((sum, line) => sum + line.amount, 0);
  const gauge = calculatedLines.reduce((sum, line) => sum + line.qty * line.diff, 0);
  const extra = calculatedLines.reduce((sum, line) => sum + line.qty * line.loading, 0);
  const jlTotal = calculatedLines.reduce((sum, line) => sum + line.qty * line.jl, 0);
  const averageRate = linesQty ? basic / linesQty : 0;
  const qtyRateOk = calculatedLines.length > 0 && calculatedLines.every((line) => line.qty > 0 && line.rate > 0);
  const freightAmt = exWorks ? 0 : n('freight');
  const taxable = basic + freightAmt + n('other');
  const gstAmt = (taxable * n('gstPct')) / 100;
  const total = taxable + gstAmt;
  // advance of the advance order(s): entered in the estimate, taken off the balance
  const advOrders = advanceOrdersOf(a, state);
  const [adv, setAdv] = useState(() => Object.fromEntries((old?.advanceLines || []).map((l) => [l.ref, String(l.amount)])));
  const advanceLines = advOrders.map((o) => ({ ref: o.ref, amount: Math.round((Number(adv[o.ref]) || 0) * 100) / 100 })).filter((l) => l.amount > 0);
  const advTotal = Math.round(advanceLines.reduce((t, l) => t + l.amount, 0) * 100) / 100;
  const advOk = advOrders.every((o) => (Number(adv[o.ref]) || 0) <= o.left + 0.005);
  const previousPayments = paymentsOf(a.salesPay);
  const receivedEarlier = sumPaid(previousPayments);
  const paymentDue = Math.max(0, Math.round((total - advTotal - receivedEarlier) * 100) / 100);
  const [payment, setPayment] = useState({ choice: 'unpaid', amount: '', date: new Date().toISOString().slice(0, 10), mode: PAY_MODES[0], ref: '', remark: '' });
  const updatePayment = (key, value) => setPayment((p) => ({ ...p, [key]: value }));
  const paymentNow = payment.choice === 'full' ? paymentDue : payment.choice === 'part' ? Number(payment.amount) || 0 : 0;
  const paymentOk = payment.choice === 'unpaid' || (payment.date && paymentNow > 0 && (payment.choice === 'full' || paymentNow < paymentDue));
  const ok = estimateMode
    ? qtyRateOk && advOk
    : f.invoiceNo.trim() && hsn.trim() && f.ewayBill.trim() && qtyRateOk && verified && (verified === 'Yes' || verificationRemark.trim()) && paymentOk;

  return (
    <>
      <div className="alert info">
        Final weight: <b>{netText(a)}</b> {net != null && <>(Tare {kg(a.tare.weight)} → Final {kg(a.final.weight)})</>} · Planned {plannedTotal(a)}{loadedTotal(a) !== plannedTotal(a) && <> · <b>Loaded {loadedTotal(a)}</b></>} · Order rate(s): <b>{orderRateText(a, state)}</b>
      </div>
      <div className="alert info">Freight terms: <b>{termsText(a.type, termsOf(a))}</b></div>
      <div className={`alert ${documentRoute.documentType === 'Final Bill' ? 'ok' : 'warn'}`}>
        Basic-rate document route: <b>{documentRoute.documentType}</b>
        {documentRoute.direction !== 'same' && <> ({documentRoute.direction === 'decrease' ? 'decreased' : 'increased'} from the order basic rate)</>}.
      </div>
      {a.final?.method === 'photo' && typeof a.final?.weight !== 'number' && <div className="alert warn">Final weight is in the slip photo – enter the quantity from the slip.</div>}
      <InvoiceAdjustedQuantity a={a} />
      {whoField}

      <h4>Item-wise {estimateMode ? 'Estimate' : 'Invoice'} Calculation</h4>
      <p className="muted" style={{ margin: '0 0 6px' }}>Size, rates and charges can be corrected here for the commercial document. Item quantity is taken from Invoice Quantity Adjustment.</p>
      <div className="tbl-scroll">
      <table className="tbl mini invoice-price">
        <thead><tr><th>S. No.</th><th>Item</th><th>Size Description</th>{a.type !== 'purchase' && <th>Type</th>}<th>Pcs</th><th>Qty (MT) *</th><th>Basic Rate (₹/MT) *</th><th>Difference (₹/MT)</th><th>Loading (₹/MT)</th>{a.type !== 'purchase' && <th>Feet</th>}{a.type !== 'purchase' && <th>J/L Extra (₹/MT)</th>}<th>Final Rate (₹/MT)</th><th>Amount (₹)</th></tr></thead>
        <tbody>
          {priceLines.map((line, index) => {
            const calc = calculatedLines[index];
            return <tr key={line.index ?? index}>
              <td>{index + 1}</td>
              <td>{baseName(line.desc) || '—'}</td>
              <td><input value={line.size} onChange={(e) => setPriceLine(index, 'size', e.target.value)} placeholder="Size" aria-label={`Size for ${baseName(line.desc) || `item ${index + 1}`}`} /></td>
              {a.type !== 'purchase' && <td>{line.grade || 'Regular'}</td>}
              <td><input type="number" min="0" step="1" value={line.pcs} onChange={(e) => setPriceLine(index, 'pcs', e.target.value)} placeholder="—" /></td>
              <td><input type="number" min="0" step="0.001" value={line.qty} onChange={(e) => setPriceLine(index, 'qty', e.target.value)} readOnly={finalAdjustedQty != null} /></td>
              <td><input type="number" min="0" step="0.01" value={line.rate} onChange={(e) => setPriceLine(index, 'rate', e.target.value)} /></td>
              <td><input type="number" step="0.01" value={line.diff} onChange={(e) => setPriceLine(index, 'diff', e.target.value)} placeholder="0" /></td>
              <td><input type="number" step="0.01" value={line.loading} onChange={(e) => setPriceLine(index, 'loading', e.target.value)} placeholder="0" /></td>
              {a.type !== 'purchase' && <td>{Number(line.feet) > 0 ? `${line.feet} ft` : '—'}</td>}
              {a.type !== 'purchase' && <td><input type="number" step="0.01" value={line.jl} onChange={(e) => setPriceLine(index, 'jl', e.target.value)} placeholder="0" disabled={line.grade !== 'J/L'} title={line.grade === 'J/L' ? 'J/L: below 15 ft ₹1000, 15 ft and above ₹500' : 'Only for J/L type'} /></td>}
              <td><b>{inr(calc.finalRate)}</b></td>
              <td><b>{inr(calc.amount)}</b></td>
            </tr>;
          })}
          <tr className="sum"><td colSpan={a.type !== 'purchase' ? 5 : 4}><b>Total</b></td><td><b>{Math.round(linesQty * 1000) / 1000}</b></td><td /><td><b>{inr(gauge)}</b></td><td><b>{inr(extra)}</b></td>{a.type !== 'purchase' && <td />}{a.type !== 'purchase' && <td><b>{inr(jlTotal)}</b></td>}<td><b>{inr(averageRate)}</b></td><td><b>{inr(basic)}</b></td></tr>
        </tbody>
      </table>
      </div>

      <div className="form-grid">
        <Field label="Freight / transport charges (₹)" hint={exWorks ? 'Ex-Works – freight is paid by the party, not added to invoice' : 'FOR – freight is added to invoice'}>
          <input type="number" value={exWorks ? '' : f.freight} onChange={set('freight')} placeholder="0" disabled={exWorks} />
        </Field>
        <Field label="Insurance (₹)"><input type="number" value={f.other} onChange={(e) => { setInsTouched(true); set('other')(e); }} onBlur={(e) => { if (e.target.value !== '') setF((s) => ({ ...s, other: String(Math.round(Number(e.target.value) || 0)) })); }} placeholder="0" /> <small className="muted">₹25 per MT × {Math.round(linesQty * 1000) / 1000} MT</small></Field>
      </div>
      <table className="tbl mini amt">
        <tbody>
          <tr><td>Material value (item-wise final rates)</td><td>{inr(basic)}</td></tr>
          <tr><td>Difference included in final rates</td><td>{inr(gauge)}</td></tr>
          <tr><td>Loading included in final rates</td><td>{inr(extra)}</td></tr>
          {jlTotal > 0 && <tr><td>J/L extra charge included in final rates</td><td>{inr(jlTotal)}</td></tr>}
          <tr><td>Freight {exWorks && <span className="muted">(Ex-Works – not added)</span>}</td><td>{inr(freightAmt)}</td></tr>
          <tr><td>Insurance</td><td>{inr(n('other'))}</td></tr>
          <tr className="sum"><td>Taxable value</td><td>{inr(taxable)}</td></tr>
          <tr><td>GST <input className="pct" type="number" value={f.gstPct} onChange={set('gstPct')} /> %</td><td>{inr(gstAmt)}</td></tr>
          {estimateMode && <tr><td>TDS <input className="pct" type="number" min="0" step="0.01" value={f.tdsPct} onChange={set('tdsPct')} /> % <span className="muted">(cut by the party on payment – not added to the total)</span></td><td /></tr>}
          <tr className="grand"><td>{estimateMode ? 'Estimate total' : 'Invoice total'}</td><td>{inr(total)}</td></tr>
        </tbody>
      </table>

      {estimateMode && <AdvanceInputs orders={advOrders} value={adv} onChange={setAdv} label="paid by the party" />}
      {!estimateMode && <>
        <h4>Tax Invoice & E-Way Bill</h4>
        <div className="form-grid">
          <Field label="Final Tax Invoice No. *" hint="Generated automatically"><input value={f.invoiceNo} readOnly /></Field>
          <Field label="HSN / SAC Code *" hint={!savedInvoice?.hsn ? 'Filled from the material – change it if needed' : 'Printed on the tax invoice'}><input value={hsn} onChange={(e) => setHsn(e.target.value.replace(/[^0-9]/g, '').slice(0, 8))} inputMode="numeric" placeholder="e.g. 72111950" /></Field>
          <Field label="E-Way Bill No. *"><input value={f.ewayBill} onChange={set('ewayBill')} /></Field>
          <Field label="Remarks (optional)" span={2}><input value={f.remark} onChange={set('remark')} placeholder="Print on the invoice only when entered" /></Field>
        </div>

        <h4>Document Verification</h4>
        <div className="form-grid">
          <Field label="Documents verified? *">
            <Select value={verified} onChange={(e) => setVerified(e.target.value)}>
              <option value="">— Select —</option>
              <option value="Yes">Yes</option>
              <option value="No">No</option>
            </Select>
          </Field>
          {verified === 'No' && (
            <Field label="Reason (documents not verified) *"><input value={verificationRemark} onChange={(e) => setVerificationRemark(e.target.value)} /></Field>
          )}
        </div>

        <h4>Payment received with this bill</h4>
        <div className="alert info">Invoice total <b>{inr(total)}</b>{advTotal > 0 && <> · Advance adjusted {inr(advTotal)}</>} Â· Received earlier {inr(receivedEarlier)} Â· Balance <b>{inr(paymentDue)}</b></div>
        {paymentDue <= 0 ? <div className="alert ok">âœ” This bill is already fully paid.</div> : <div className="form-grid">
          <Field label="Payment received *">
            <Select value={payment.choice} onChange={(e) => updatePayment('choice', e.target.value)}>
              <option value="unpaid">Not received – record payment later</option>
              <option value="part">Part payment received</option>
              <option value="full">Full balance received ({inr(paymentDue)})</option>
            </Select>
          </Field>
          {payment.choice === 'part' && (
            <Field label="Amount received now (â‚¹) *" hint={paymentNow >= paymentDue ? 'Choose Full balance when the entire amount is received' : undefined}>
              <input type="number" min="0" step="0.01" value={payment.amount} onChange={(e) => updatePayment('amount', e.target.value)} />
            </Field>
          )}
          {payment.choice !== 'unpaid' && <>
            <Field label="Payment date *"><input type="date" value={payment.date} onChange={(e) => updatePayment('date', e.target.value)} /></Field>
            <Field label="Payment mode"><Select value={payment.mode} onChange={(e) => updatePayment('mode', e.target.value)}>{PAY_MODES.map((x) => <option key={x}>{x}</option>)}</Select></Field>
            <Field label="Reference / UTR / cheque no."><input value={payment.ref} onChange={(e) => updatePayment('ref', e.target.value)} /></Field>
            <Field label="Payment remark"><input value={payment.remark} onChange={(e) => updatePayment('remark', e.target.value)} /></Field>
          </>}
        </div>}
        {paymentNow > 0 && <div className="alert ok">Received now {inr(paymentNow)} Â· Balance after this <b>{inr(Math.max(paymentDue - paymentNow, 0))}</b></div>}
      </>}

      <button className="btn primary" disabled={!ok} onClick={() => {
        const time = nowISO();
        const savedLines = calculatedLines.map((line) => ({
          index: line.index, orderRef: line.orderRef, desc: line.desc, size: line.size, grade: line.grade, pcs: Number(line.pcs) || 0,
          qty: line.qty, rate: line.rate, orderRate: originalBasicRate(a, line, state), diff: line.diff, diffType: line.diffType || '', loading: line.loading, feet: Number(line.feet) || 0, jl: line.jl, finalRate: line.finalRate, basic: line.amount,
        }));
        const calculation = {
          qty: Math.round(linesQty * 1000) / 1000, rate: Math.round(averageRate * 100) / 100, basic, gauge, lines: savedLines,
          extra, jlExtra: jlTotal, freight: freightAmt, terms: termsOf(a), other: n('other'), itemDisplay: 'name',
          taxable, gstPct: n('gstPct'), tdsPct: n('tdsPct'), advance: advTotal, advanceLines, gstAmt, total, documentType: documentRoute.documentType, rateVariance: documentRoute.variance,
          time: (estimateMode ? savedEstimate : savedInvoice)?.time || time,
          by: (estimateMode ? savedEstimate : savedInvoice)?.by || who,
          ...((estimateMode ? savedEstimate : savedInvoice) ? { editedBy: who, editedAt: time } : {}),
        };
        const billing = { ...calculation, invoiceNo: f.invoiceNo.trim(), hsn: hsn.trim(), ewayBill: f.ewayBill.trim(), remark: f.remark.trim() };
        const docVerify = {
          verified, remark: verified === 'No' ? verificationRemark.trim() : '', time: a.docVerify?.time || time, by: a.docVerify?.by || who,
          ...(a.docVerify ? { editedBy: who, editedAt: time } : {}),
        };
        const payments = paymentNow > 0
          ? [...previousPayments, { amount: paymentNow, date: payment.date, mode: payment.mode, ref: payment.ref.trim(), remark: payment.remark.trim(), by: who, time }]
          : previousPayments;
        const received = sumPaid(payments);
        const salesPay = {
          payments, received, balance: Math.max(0, Math.round((total - received) * 100) / 100),
          status: received + advTotal >= total ? 'Paid' : received > 0 ? 'Part paid' : 'Unpaid',
        };
        updateAdvice(a.id, estimateMode
          ? { estimate: calculation }
          : { ...(edit ? {} : { stage: 'GATEPASS' }), billing, docVerify, salesPay });
        done();
      }}>
        {edit ? 'Save Changes' : estimateMode ? 'Save Estimate' : `Save ${documentRoute.documentType}`}
      </button>
    </>
  );
}

/** Read-only invoice and document-verification record – visible after completion. */
function BillingHistory({ a }) {
  return (
    <History
      rec={a.billing} notDone="Invoice and document verification are not complete yet." title={`Invoice & Document Verification History · ${a.no}`}
      rows={(b) => [
        ...(b.lines?.length ? b.lines.map((l, index) => [
          `${l.desc || l.orderRef || `Item ${index + 1}`} ${l.size || ''}`.trim(),
          l.finalRate != null
            ? `${l.pcs ? `${l.pcs} Pcs · ` : ''}${q3(l.qty)} MT × (${inr(l.rate)} + ${inr(l.diff)}${l.diffType ? ` [${l.diffType}]` : ''} + ${inr(l.loading)}${Number(l.jl) > 0 ? ` + ${inr(l.jl)} J/L` : ''}) = ${inr(l.finalRate)} / MT · ${inr(l.basic)}`
            : `${q3(l.qty)} × ${inr(l.rate)} = ${inr(l.basic)}`,
        ]) : [['Qty × Rate', `${q3(b.qty)} × ${inr(b.rate)}`]]),
        ['Material Value', inr(b.basic)],
        Number(b.gauge) !== 0 && ['Difference included in final rates', inr(b.gauge)],
        Number(b.extra) !== 0 && ['Loading included in final rates', inr(b.extra)],
        Number(b.jlExtra) > 0 && ['J/L extra charge included in final rates', inr(b.jlExtra)],
        ['Taxable Value', inr(b.taxable)],
        [`GST (${b.gstPct}%)`, inr(b.gstAmt)],
        ['Invoice Total', <b>{inr(b.total)}</b>],
        ['Document type', b.documentType || 'Final Bill'],
        ['Tax Invoice No.', b.invoiceNo],
        ['HSN / SAC', b.hsn],
        ['E-Way Bill No.', b.ewayBill],
        ['Invoice prepared', doneBy(b.time, b.by)],
        a.docVerify && ['Documents verified', doneBy(a.docVerify.time, a.docVerify.by)],
        a.docVerify && ['Documents verified', a.docVerify.verified || 'Yes'],
        a.docVerify?.remark && ['Reason / remark', a.docVerify.remark],
        b.remark && ['Remark', b.remark],
        b.editedAt && ['Last edited', doneBy(b.editedAt, b.editedBy)],
      ]}
    >
      <EstimateDownload a={a} />
      <InvoiceDownload a={a} />
      {a.billing && <PaymentsTable list={paymentsOf(a.salesPay)} billAmount={Number(a.billing.total) || 0} title="Payments received" />}
      <InvoiceAdjustedQuantity a={a} />
    </History>
  );
}

/* ── Sales – payment received against the tax invoice (part payments allowed) ── */
// a.salesPay = { payments: [{ amount, date, mode, ref, by, time }], received, balance, status: 'Unpaid' | 'Part paid' | 'Paid' }
const invTotal = (a) => Math.round((Number(a.billing?.total) || 0) * 100) / 100;
const salesPayStatus = (a) => a.salesPay?.status || 'Unpaid';

export function SalesPaymentForm({ a, sub, done }) {
  const { updateAdvice, state } = useStore();
  const [who, whoField] = useIncharge(sub, 'billing');
  const prev = paymentsOf(a.salesPay);
  const total = invTotal(a);
  const adv = advanceOf(a); // advance of the order, entered in the estimate
  const received = sumPaid(prev);
  const due = Math.round((total - adv - received) * 100) / 100;
  // A truck can cover more than one order. The advice copy is included for
  // legacy orders that do not have payment terms saved on the order itself.
  const paymentTerms = [...new Set([
    ...refsOf(a).map((ref) => orderInfo(state.orders, state.advices, { type: a.type, orderRef: ref })?.payText).filter(Boolean),
    ...(a.payTerms ? [a.payTerms] : []),
  ])].join(' / ') || '—';
  const [f, setF] = useState({ kind: prev.length ? 'part' : 'full', amount: '', date: new Date().toISOString().slice(0, 10), mode: PAY_MODES[0], ref: '', remark: '' });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const taxableBase = Number(a.billing?.taxable) || total;
  // TDS the party cuts from this payment: default 1% of the taxable value that this payment covers (the % or the amount can be changed)
  const tdsShare = total > 0 ? Math.min((f.kind === 'full' ? due : Number(f.amount) || 0) / total, 1) : 0;
  const tdsPct = Number(a.billing?.tdsPct ?? a.estimate?.tdsPct ?? 1) || 0; // set when the estimate was made (default 1%)
  const tdsNow = tdsOfBase(taxableBase * tdsShare, tdsPct);
  const now = f.kind === 'full' ? Math.max(Math.round((due - tdsNow) * 100) / 100, 0) : Number(f.amount) || 0; // money actually received
  const settled = Math.round((now + tdsNow) * 100) / 100;
  const ok = due > 0 && f.date && now > 0 && tdsNow < due && (f.kind === 'full' || settled < due);
  return (
    <>
      {prev.length
        ? <PaymentsTable list={prev} billAmount={total - adv} />
        : <div className="pay-hist"><h4>Previous payments</h4><span className="muted">No payment received yet for this invoice – the first payment entered below will show here next time.</span></div>}
      <div className="alert info">
        Invoice <b>{a.billing?.invoiceNo}</b> · Total <b>{inr(total)}</b>{adv > 0 && <> · Advance {inr(adv)}</>} · Received {inr(received)} · Balance <b>{inr(due)}</b>
      </div>
      <div className="alert info">Payment Terms: <b>{paymentTerms}</b></div>
      {tdsPct > 0 && due > 0 && <div className="alert info">TDS: <b>{inr(tdsOfBase(taxableBase * (total > 0 ? due / total : 0), tdsPct))}</b></div>}
      {whoField}
      {due <= 0 ? <div className="alert ok">✔ This invoice is fully paid.</div> : (
        <>
          <h4>{prev.length ? 'New payment' : 'Payment received'}</h4>
          <div className="form-grid">
            <Field label="Payment received *" hint={`Balance to receive: ${inr(due)}`}>
              <Select value={f.kind} onChange={(e) => set('kind', e.target.value)}>
                <option value="part">Part payment received</option>
                <option value="full">Full balance received ({inr(due)})</option>
              </Select>
            </Field>
            {f.kind === 'full' && <Field label="Amount received (₹)"><input readOnly value={now} /></Field>}
            {f.kind === 'part' && (
              <Field label="Amount received now (₹) *" hint={settled >= due ? 'Must be less than the balance – choose "Full balance" instead' : undefined}>
                <input type="number" min="0" step="0.01" value={f.amount} onChange={(e) => set('amount', e.target.value)} />
              </Field>
            )}
            <Field label="Payment date *"><input type="date" value={f.date} onChange={(e) => set('date', e.target.value)} /></Field>
            <Field label="Payment mode"><Select value={f.mode} onChange={(e) => set('mode', e.target.value)}>{PAY_MODES.map((x) => <option key={x}>{x}</option>)}</Select></Field>
            <Field label="Reference / UTR / cheque no."><input value={f.ref} onChange={(e) => set('ref', e.target.value)} /></Field>
            <Field label="Remark"><input value={f.remark} onChange={(e) => set('remark', e.target.value)} /></Field>
          </div>
          {now > 0 && <div className="alert ok">Received earlier {inr(received)} + now {inr(now)}{tdsNow > 0 ? <> + TDS {inr(tdsNow)}</> : null} · Balance after this <b>{inr(Math.max(due - settled, 0))}</b></div>}
          <button className="btn primary" disabled={!ok} onClick={() => {
            const payments = [...prev, { amount: now, ...(tdsNow > 0 ? { tds: tdsNow } : {}), date: f.date, mode: f.mode, ref: f.ref.trim(), remark: f.remark.trim(), by: who, time: nowISO() }];
            const got = sumPaid(payments);
            updateAdvice(a.id, {
              salesPay: { payments, received: got, balance: Math.round((total - adv - got) * 100) / 100, status: got + adv >= total ? 'Paid' : 'Part paid' },
            });
            done();
          }}>Save Payment</button>
        </>
      )}
    </>
  );
}

export function SalesPaymentHistory({ a }) {
  const list = paymentsOf(a.salesPay);
  return (
    <>
      <div className="alert info">
        Invoice <b>{a.billing?.invoiceNo || '—'}</b> · Total <b>{inr(invTotal(a))}</b> · Status <b>{salesPayStatus(a)}</b>{advanceOf(a) > 0 && <> · Advance <b>{inr(advanceOf(a))}</b></>} · Balance <b>{inr(invTotal(a) - advanceOf(a) - sumPaid(list))}</b>
      </div>
      {list.length ? <PaymentsTable list={list} billAmount={invTotal(a)} title="Payments received" /> : <p className="muted">No payment received yet.</p>}
    </>
  );
}

export function BillingPage({ sub }) {
  const invoiced = afterStage('FINAL_DONE');
  const has = (a) => !!a.billing && invTotal(a) > 0;
  const estimateReady = (a) => !!a.estimate && !a.billing;
  const routeIs = (a, type) => estimateReady(a) && savedDocumentType(a) === type;
  const documentTypeCol = { label: 'Bill Type', value: documentTypeBadge };
  // Debit Note / Credit Note / Final Bill: "To pay" until the customer has paid in full, then "Paid History".
  // The print is the document of the first action (estimate, then the bill) – payments never change it.
  const ofType = (a, type) => savedDocumentType(a) === type;
  const printDoc = (a) => (a.billing ? <InvoiceDownload a={a} /> : <EstimateDownload a={a} />);
  const salesHistory = (p) => <><BillingHistory {...p} /><SalesPaymentHistory {...p} /></>;
  const docTab = (type, key) => ({
    key, label: type, stages: ['FINAL_DONE', ...invoiced], title: type, rowW: 160, cols: [documentTypeCol],
    views: [
      { key: 'pay', label: 'To receive', filter: (a) => (estimateReady(a) && ofType(a, type)) || (has(a) && ofType(a, type) && salesPayStatus(a) !== 'Paid'), Form: (p) => (p.a.billing ? <SalesPaymentForm {...p} /> : <BillingForm {...p} />), readOnly: false, Edit: undefined, editable: undefined, rowW: 160, rowActions: (a) => <EstimateDownload a={a} />, cols: [{ label: 'Unpaid Payment', value: (a) => (a.billing ? inr(invTotal(a) - advanceOf(a) - sumPaid(paymentsOf(a.salesPay))) : '—') }, documentTypeCol] },
      { key: 'paid', label: 'Paid History', filter: (a) => has(a) && ofType(a, type) && salesPayStatus(a) === 'Paid', Form: salesHistory, readOnly: true, Edit: BillingForm, editable: (a) => a.stage === 'GATEPASS', rowW: 160, rowActions: (a) => <EstimateDownload a={a} />, cols: [documentTypeCol] },
      // every bill whose first action is done; Print gives the document of that first action – payments never change it
      { key: 'print', label: 'Print Bill', filter: (a) => has(a) && ofType(a, type), Form: salesHistory, readOnly: true, Edit: undefined, editable: undefined, rowW: 150, rowActions: printDoc, cols: [documentTypeCol] },
    ],
  });
  return (
    <>
      <VendorRequests source="sales" title="New sales vendor requests" subtitle="Users with Invoice & Document Verification action access can add or dismiss requests." />
      <StagePage
      sub={sub} module="billing" title="Invoice & Document Verification" subtitle="Prepare an estimate first. Its basic-rate change routes it to Debit Note, Credit Note, or Final Bill; record customer payments after the document is saved."
      tabs={[
        { key: 'b', label: 'Invoice & Verification Pending', stages: ['FINAL_DONE'], filter: (a) => !a.estimate && !a.billing, title: 'Create Estimate', Form: (p) => <BillingForm {...p} mode="estimate" /> },
        docTab('Debit Note', 'debit'),
        docTab('Credit Note', 'credit'),
        docTab('Final Bill', 'final'),
        { key: 'party', label: 'Receive Payment', stages: [], custom: PartyPaymentTab, count: (list) => new Set(list.map(partyBillOf).filter((b) => b && billDue(b) > 0).map((b) => b.party)).size },
      ]}
      />
    </>
  );
}

/* ═══════════ Purchase – Material Receipt (GRN) ═══════════ */
function GrnForm({ a, sub, done, edit }) {
  const { updateAdvice, state } = useStore();
  const [who, whoField] = useIncharge(sub, 'grn');
  const net = netOf(a);
  const netMT = net != null ? net / 1000 : null;
  const old = edit ? a.grn || {} : null;
  const adjustedInvoiceQty = Number(a.invoiceAdjustment?.qty);
  const hasAdjustedInvoiceQty = Number.isFinite(adjustedInvoiceQty) && adjustedInvoiceQty > 0;
  const [invoiceQty, setInvoiceQty] = useState(String(old ? old.invoiceQty ?? '' : hasAdjustedInvoiceQty ? adjustedInvoiceQty : loadedTotal(a) || ''));
  const [quality, setQuality] = useState(old?.quality || 'Accepted');
  const [remark, setRemark] = useState(old?.remark || '');
  const seq = String(state.advices.filter((x) => x.grn).length + 1).padStart(4, '0');
  const grnNo = old?.grnNo || `GRN-${new Date().getFullYear()}-${seq}`;
  // Material received (loaded − empty vehicle) vs ordered, and vs supplier invoice
  const ordered = Number(a.reqQty) || plannedTotal(a);
  const diff = netMT != null && Number(invoiceQty) ? netMT - Number(invoiceQty) : null;
  const orderedDiff = netMT != null && ordered ? netMT - ordered : null;
  const off = (d, base) => d != null && Math.abs(d) > base * 0.005; // 0.5% tolerance
  const needRemark = quality !== 'Accepted' || off(diff, Number(invoiceQty)) || off(orderedDiff, ordered);
  const ok = Number(invoiceQty) > 0;
  const sgn = (d) => `${d > 0 ? '+' : ''}${d.toFixed(3)}`;
  return (
    <>
      <div className="alert info">
        Loaded vehicle {wtLabel(a.tare)} − empty vehicle {wtLabel(a.final)} = material received <b>{netMT != null ? `${netMT.toFixed(3)}` : 'see slip photo'}</b>
      </div>
      <div className="alert info">
        Ordered: <b>{ordered}</b> · Supplier invoice {a.gateIn?.invoiceNo || '—'} · Bilty {a.gateIn?.biltyNo || '—'}
      </div>
      {orderedDiff != null && (
        <div className={`alert ${off(orderedDiff, ordered) ? 'warn' : 'ok'}`}>
          Received vs ordered: <b>{sgn(orderedDiff)}</b> {off(orderedDiff, ordered) ? (orderedDiff < 0 ? '(received less – enter remark)' : '(received more – enter remark)') : '(full quantity received)'}
        </div>
      )}
      <InvoiceAdjustedQuantity a={a} />
      {whoField}
      <div className="form-grid">
        <Field label="Supplier invoice quantity *" hint={hasAdjustedInvoiceQty ? 'Set in Invoice Quantity Adjustment' : undefined}><input type="number" step="0.001" value={invoiceQty} onChange={(e) => setInvoiceQty(e.target.value)} readOnly={hasAdjustedInvoiceQty} /></Field>
        <Field label="Quality *">
          <Select value={quality} onChange={(e) => setQuality(e.target.value)}>
            <option>Accepted</option>
            <option>Accepted with deviation</option>
            <option>Rejected</option>
          </Select>
        </Field>
      </div>
      {diff != null && (
        <div className={`alert ${off(diff, Number(invoiceQty)) ? 'warn' : 'ok'}`}>
          Received vs supplier invoice: <b>{sgn(diff)}</b> {off(diff, Number(invoiceQty)) ? '(short / excess – enter remark)' : '(OK)'}
        </div>
      )}
      <div className="form-grid">
        <Field label="Remark" span={2}><textarea rows={2} value={remark} onChange={(e) => setRemark(e.target.value)} /></Field>
      </div>
      <div className="alert ok">{edit ? <>Editing GRN No. <b>{grnNo}</b></> : <>On saving, GRN No. <b>{grnNo}</b> will be created.</>}</div>
      <button className="btn primary" disabled={!ok} onClick={() => {
        const grn = { grnNo, netQty: netMT, orderedQty: ordered, invoiceQty: Number(invoiceQty), quality, remark: remark.trim(), time: nowISO(), by: who };
        updateAdvice(a.id, edit ? { grn: { ...grn, time: old.time, by: old.by, editedBy: who, editedAt: nowISO() } } : { stage: 'CLEARED', grn });
        done();
      }}>
        {edit ? 'Save Changes' : 'Save GRN'}
      </button>
    </>
  );
}

function GrnHistory({ a }) {
  return (
    <History
      rec={a.grn} notDone="GRN is not created yet." title="Material Receipt (GRN) History"
      rows={(g) => [
        ['GRN No.', <b>{g.grnNo}</b>],
        ['Ordered', `${g.orderedQty ?? (Number(a.reqQty) || plannedTotal(a))}`],
        ['Net received', g.netQty != null ? `${Number(g.netQty).toFixed(3)}` : 'In slip photo'],
        ['Invoice qty', g.invoiceQty != null ? `${g.invoiceQty}` : '—'],
        ['Quality', g.quality],
        g.remark && ['Remark', g.remark],
        ['Received', doneBy(g.time, g.by)],
        g.editedAt && ['Last edited', doneBy(g.editedAt, g.editedBy)],
      ]}
    >
      <InvoiceAdjustedQuantity a={a} />
    </History>
  );
}

/* ═══════════ Purchase – Accounts & Finance (supplier bill + payment, after the GRN) ═══════════ */
const PAY_MODES = ['Bank transfer (NEFT / RTGS)', 'UPI', 'Cheque', 'Cash'];
// Purchase supplier bills may be settled in one or more payments.

// Payments (instalments) list: { payments: [{ amount, date, mode, ref, by, time }] }
const paymentsOf = (c) => c?.payments || [];
// A payment settles the bill with the money paid/received PLUS the TDS deducted on it (TDS is cut from the payment, the bill is still cleared)
const sumPaid = (list) => Math.round(list.reduce((s, p) => s + Number(p.amount || 0) + Number(p.tds || 0), 0) * 100) / 100;
const sumCash = (list) => Math.round(list.reduce((s, p) => s + Number(p.amount || 0), 0) * 100) / 100;
const sumTdsOf = (list) => Math.round(list.reduce((s, p) => s + Number(p.tds || 0), 0) * 100) / 100;
const tdsOfBase = (base, pct) => Math.round((Number(base) || 0) * (Number(pct) || 0) / 100);

// Older purchase bills saved a single paid amount directly on `accounts`.
// Keep those records as a one-row payment history after part payments are enabled.
const purchasePaymentsOf = (accounts) => {
  if (Array.isArray(accounts?.payments)) return accounts.payments;
  if (Number(accounts?.paid) > 0) return [{
    amount: Number(accounts.paid), date: accounts.payDate || '', mode: accounts.mode || '', ref: accounts.ref || '', by: accounts.by || '', time: accounts.time || '',
  }];
  return [];
};
const purchasePayStatus = (accounts) => {
  if (!accounts) return 'Unpaid';
  const amount = Number(accounts.amount) || 0;
  const paid = sumPaid(purchasePaymentsOf(accounts)) + (Number(accounts.advance) || 0); // the advance taken off the bill counts as paid
  if (amount > 0 && paid >= amount) return 'Paid';
  return paid > 0 ? 'Part paid' : 'Unpaid';
};

/** Earlier payments of an invoice – date, amount, mode, reference, who entered it. */
function PaymentsTable({ list, billAmount, title = 'Previous payments', totalLabel = 'Total received' }) {
  if (!list.length) return null;
  const total = sumPaid(list);
  const hasTds = sumTdsOf(list) > 0;
  return (
    <div className="pay-hist">
      <h4>{title} ({list.length})</h4>
      <table className="tbl mini">
        <thead><tr><th>#</th><th>Payment date</th><th>Amount</th>{hasTds && <th>TDS</th>}<th>Mode</th><th>Reference / UTR</th><th>Entered by</th></tr></thead>
        <tbody>
          {list.map((p, i) => (
            <tr key={i}>
              <td>{i + 1}</td><td>{p.date ? fmtDate(p.date) : '—'}</td><td><b>{inr(p.amount)}</b></td>{hasTds && <td>{Number(p.tds) > 0 ? inr(p.tds) : '—'}</td>}
              <td>{p.mode || '—'}</td><td>{p.ref || '—'}</td><td>{p.by || '—'}</td>
            </tr>
          ))}
          <tr><td colSpan={2}><b>{totalLabel}</b></td><td><b>{inr(sumCash(list))}</b></td>{hasTds && <td><b>{inr(sumTdsOf(list))}</b></td>}<td colSpan={3}>{billAmount > 0 && <>Balance <b className={billAmount - total > 0 ? 'tone-amber' : 'tone-green'}>{inr(billAmount - total)}</b></>}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

function AccountsForm({ a, sub, done, edit, mode = 'accounts' }) {
  const { updateAdvice, state } = useStore();
  const [who, whoField] = useIncharge(sub, 'accounts');
  const estimateMode = mode === 'estimate';
  const paymentTerms = [...new Set([
    ...refsOf(a).map((ref) => orderInfo(state.orders, state.advices, { type: a.type, orderRef: ref })?.payText).filter(Boolean),
    ...(a.payTerms ? [a.payTerms] : []),
  ])].join(' / ') || '—';
  // a bill saved earlier as Pending opens with its details filled, so only the payment needs adding
  const old = a.accounts || {};
  const previousPayments = purchasePaymentsOf(old);
  const saved = !!a.accounts;
  // A Purchase estimate is saved before the supplier bill, just like a Sales
  // estimate is saved before its final invoice. Keep the nested value as a
  // fallback for records created before this flow existed.
  const oldEstimate = a.estimate || old.estimate || {};
  // advance of the PO(s): entered in the estimate, taken off the balance
  const advOrders = advanceOrdersOf(a, state);
  const [adv, setAdv] = useState(() => Object.fromEntries((oldEstimate.advanceLines || []).map((l) => [l.ref, String(l.amount)])));
  const advanceLines = advOrders.map((o) => ({ ref: o.ref, amount: Math.round((Number(adv[o.ref]) || 0) * 100) / 100 })).filter((l) => l.amount > 0);
  const advTotal = Math.round(advanceLines.reduce((t, l) => t + l.amount, 0) * 100) / 100;
  const advOk = advOrders.every((o) => (Number(adv[o.ref]) || 0) <= o.left + 0.005);
  const adjustedLines = Array.isArray(a.invoiceAdjustment?.lines) ? a.invoiceAdjustment.lines : [];
  const adjustedQtyOf = (item, index) => {
    const line = adjustedLines.find((x) => Number(x.index) === index);
    return line ? Number(line.qty) || 0 : Number(item.loadQty ?? item.planQty ?? 0);
  };
  const charge = purchaseChargesFor(state.settings, a.party);
  const [priceLines, setPriceLines] = useState(() => {
    const source = adjustedLines.length ? adjustedLines : a.items.map((item, index) => ({ ...item, index, qty: adjustedQtyOf(item, index) }));
    const savedLines = oldEstimate.lines || [];
    return source.map((line, position) => {
      const index = Number.isFinite(Number(line.index)) ? Number(line.index) : position;
      const item = a.items[index] || a.items[position] || {};
      const prior = savedLines.find((x) => Number(x.index) === index)
        || savedLines.find((x) => String(x.orderRef || '') === String(line.orderRef || item.orderRef || a.orderRef || '') && String(x.desc || '') === String(line.desc || item.desc || ''));
      // Same rule as Sales: an order made before a price change keeps the Old
      // difference; a later order receives the New difference.
      const ref = line.orderRef || item.orderRef || a.orderRef || '';
      const orderDate = String(orderInfo(state.orders, state.advices, { type: a.type, orderRef: ref })?.o?.date || a.date || nowISO()).slice(0, 10);
      const hit = purchaseSizeDiffOn(state.settings, line.size || item.size, orderDate);
      return {
        index, orderRef: line.orderRef || item.orderRef || a.orderRef || '', desc: line.desc || item.desc || '', size: line.size || item.size || '', grade: line.grade || item.grade || 'Regular',
        pcs: String(prior?.pcs ?? line.pcs ?? item.pcs ?? ''), qty: String(prior?.qty ?? line.qty ?? adjustedQtyOf(item, index)),
        rate: String(prior?.rate ?? item.rate ?? a.rate ?? ''), orderRate: Number(prior?.orderRate) || originalBasicRate(a, { ...item, ...line, orderRef: line.orderRef || item.orderRef || a.orderRef || '' }, state),
        diff: String(prior?.diff ?? hit?.rate ?? ''), diffType: prior?.diffType || hit?.type || '',
        loading: String(prior?.loading ?? charge.loading),
      };
    });
  });
  const initialQty = priceLines.reduce((sum, line) => sum + (Number(line.qty) || 0), 0);
  const [f, setF] = useState({
    billNo: old.billNo ?? a.gateIn?.invoiceNo ?? '', billDate: old.billDate || '', amount: old.amount ?? (a.billAmount > 0 ? a.billAmount : ''), billPhoto: old.billPhoto || a.gateIn?.invoicePhoto || '',
    freight: String(oldEstimate.freight ?? a.freight ?? ''), insurance: String(oldEstimate.other ?? Math.round((Number(oldEstimate.insurancePerMt ?? charge.insurance) || 0) * initialQty)), gstPct: String(oldEstimate.gstPct ?? 18), tdsPct: String(oldEstimate.tdsPct ?? 1),
    paymentChoice: 'unpaid', paymentAmount: '', payDate: new Date().toISOString().slice(0, 10), mode: PAY_MODES[0], ref: '', remark: old.remark || '',
    // transport / freight (shown on the estimate only – not part of its grand total)
    tBillNo: oldEstimate.transport?.billNo || a.arrival?.biltyNo || '', tRate: String(oldEstimate.transport?.rate ?? ''), tAmount: String(oldEstimate.transport?.amount ?? ''), tAdvance: String(oldEstimate.transport?.advance ?? ''),
    tpNow: false, tpDate: new Date().toISOString().slice(0, 10), tpMode: PAY_MODES[0], tpRef: '',
  });
  const [insTouched, setInsTouched] = useState(!!oldEstimate.time);
  const [amtTouched, setAmtTouched] = useState(false); // freight amount typed by hand → stop following rate × quantity
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const amount = Number(f.amount) || 0;
  const paidEarlier = sumPaid(previousPayments);
  const balanceBeforePayment = Math.round((amount - advTotal - paidEarlier) * 100) / 100;
  const due = Math.max(0, balanceBeforePayment);
  const setPriceLine = (index, key, value) => setPriceLines((all) => all.map((line, i) => (i === index ? { ...line, [key]: value } : line)));
  const calculatedLines = priceLines.map((line) => {
    const qty = Number(line.qty) || 0;
    const rate = Number(line.rate) || 0;
    const diff = Number(line.diff) || 0;
    const loading = Number(line.loading) || 0;
    const finalRate = rate + diff + loading;
    return { ...line, qty, rate, diff, loading, finalRate, amount: qty * finalRate };
  });
  const documentRoute = documentRouteFor(a, calculatedLines, state);
  const linesQty = calculatedLines.reduce((sum, line) => sum + line.qty, 0);
  const basic = calculatedLines.reduce((sum, line) => sum + line.amount, 0);
  const gauge = calculatedLines.reduce((sum, line) => sum + line.qty * line.diff, 0);
  const extra = calculatedLines.reduce((sum, line) => sum + line.qty * line.loading, 0);
  const averageRate = linesQty ? basic / linesQty : 0;
  const freight = 0; // freight is no longer part of the estimate total – see the transport block below
  const insurance = Math.round(Number(f.insurance) || 0);
  useEffect(() => {
    if (!oldEstimate.time && !insTouched) setF((s) => ({ ...s, insurance: linesQty > 0 ? String(Math.round(charge.insurance * linesQty)) : '' }));
  }, [linesQty, charge.insurance, insTouched, oldEstimate.time]);
  const taxable = basic + freight + insurance;
  const gstPct = Number(f.gstPct) || 0;
  const gstAmt = taxable * gstPct / 100;
  const estimateTotal = taxable + gstAmt;
  // TDS cut from the supplier's payment: default 1% of the taxable value that this payment covers (the % or the amount can be changed)
  const tdsShare = amount > 0 ? Math.min((f.paymentChoice === 'full' ? due : Number(f.paymentAmount) || 0) / amount, 1) : 0;
  const tdsPct = Number(oldEstimate.tdsPct ?? 1) || 0; // set when the estimate was made (default 1%)
  const tdsNow = f.paymentChoice === 'unpaid' ? 0 : tdsOfBase((taxable || amount) * tdsShare, tdsPct);
  const paymentNow = Math.round((f.paymentChoice === 'full' ? Math.max(due - tdsNow, 0) : f.paymentChoice === 'part' ? Number(f.paymentAmount) || 0 : 0) * 100) / 100; // money actually paid
  const settledNow = Math.round((paymentNow + tdsNow) * 100) / 100;
  const addingPayment = paymentNow > 0;
  const paid = Math.round((paidEarlier + (addingPayment ? settledNow : 0)) * 100) / 100;
  // PO value of what was received: rate × quantity (per item when rates are on the advice, else the PO rate × net received)
  const poAmount = Math.round((a.items.some((i) => Number(i.rate) > 0)
    ? a.items.reduce((t, i, index) => t + Number(i.rate || 0) * adjustedQtyOf(i, index), 0)
    : Number(a.rate || 0) * Number(a.invoiceAdjustment?.qty ?? a.grn?.invoiceQty ?? a.grn?.netQty ?? 0)) * 100) / 100;
  const estimateOff = estimateTotal > 0 && amount > 0 && Math.abs(amount - estimateTotal) > estimateTotal * 0.005;
  const paymentValid = f.paymentChoice === 'unpaid'
    || (!transportBlocksPayment && due > 0 && f.payDate && paymentNow > 0 && tdsNow < due && settledNow <= due && (f.paymentChoice !== 'part' || settledNow < due));
  // Transport / freight: TDS is 1% of the freight amount (rounded to a whole rupee); net = freight − advance − TDS
  // Freight rate (₹/MT) and freight amount are both inputs: typing the rate fills the amount (rate × quantity, whole rupee), which can still be changed
  const tRate = Number(f.tRate) || 0;
  const tAmount = Math.round(Number(f.tAmount) || 0);
  useEffect(() => {
    // rate × total quantity keeps the amount up to date (also when the quantity above is changed), until the amount is typed by hand
    if (amtTouched || !(Number(f.tRate) > 0)) return;
    setF((x) => { const next = String(Math.round((Number(x.tRate) || 0) * linesQty)); return x.tAmount === next ? x : { ...x, tAmount: next }; });
  }, [f.tRate, linesQty, amtTouched]);
  const tAdvance = Number(f.tAdvance) || 0;
  const tTds = Math.round(tAmount * 0.01);
  const tNet = Math.round((tAmount - tAdvance - tTds) * 100) / 100;
  const freightOn = String(termsOf(a)).toLowerCase() === 'ex'; // Freight Terms EX → we pay the transporter, so the transport block opens (no checkbox)
  const tValid = !freightOn || (tAmount > 0 && tAdvance >= 0 && f.tBillNo.trim());
  const transportOn = !!oldEstimate.transport?.enabled;
  const tpDone = a.transportPayment || old.transportPayment || null; // kept on the advice itself, so it can be paid from the Transporter tab too
  const tpPayNow = transportOn && !tpDone && f.tpNow && Number(oldEstimate.transport?.net) > 0;
  // the transporter is paid before the supplier's final payment
  const transportBlocksPayment = transportOn && !tpDone && !tpPayNow && Number(oldEstimate.transport?.net) > 0;
  const estimateValid = tValid && calculatedLines.length > 0 && calculatedLines.every((line) => line.qty > 0 && line.rate > 0);
  const ok = estimateMode
    ? estimateValid && advOk
    : f.billNo.trim() && f.billDate && amount > 0 && balanceBeforePayment >= 0 && paymentValid;
  return (
    <>
      <div className="alert info">GRN <b>{a.grn?.grnNo}</b> · Invoice quantity <b>{a.invoiceAdjustment?.qty ?? a.grn?.invoiceQty ?? '—'}</b> · Received {a.grn?.netQty != null ? `${Number(a.grn.netQty).toFixed(3)}` : 'see slip photo'} · Quality {a.grn?.quality}</div>
      <InvoiceAdjustedQuantity a={a} />
      <div className="alert info">Payment Terms: <b>{paymentTerms}</b></div>
      <div className={`alert ${documentRoute.documentType === 'Final Bill' ? 'ok' : 'warn'}`}>
        Basic-rate document route: <b>{documentRoute.documentType}</b>
        {documentRoute.direction !== 'same' && <> ({documentRoute.direction === 'decrease' ? 'decreased' : 'increased'} from the PO basic rate)</>}.
      </div>
      {whoField}
      <h4>Item-wise Purchase Estimate Calculation</h4>
      <p className="muted" style={{ margin: '0 0 6px' }}>Size, difference, loading and supplier insurance are filled from the Purchase master and can be corrected here.</p>
      <div className="tbl-scroll"><table className="tbl mini invoice-price">
        <thead><tr><th>S. No.</th><th>Item</th><th>Size Description</th><th>Pcs</th><th>Qty (MT) *</th><th>Basic Rate (₹/MT) *</th><th>Difference (₹/MT)</th><th>Loading (₹/MT)</th><th>Final Rate (₹/MT)</th><th>Amount (₹)</th></tr></thead>
        <tbody>
          {priceLines.map((line, index) => {
            const calc = calculatedLines[index];
            return <tr key={line.index ?? index}>
              <td>{index + 1}</td><td>{baseName(line.desc) || '—'}</td><td><input value={line.size} onChange={(e) => setPriceLine(index, 'size', e.target.value)} placeholder="Size" aria-label={`Size for ${baseName(line.desc) || `item ${index + 1}`}`} /></td>
              <td><input type="number" min="0" step="1" value={line.pcs} onChange={(e) => setPriceLine(index, 'pcs', e.target.value)} placeholder="—" /></td>
              <td><input type="number" min="0" step="0.001" value={line.qty} onChange={(e) => setPriceLine(index, 'qty', e.target.value)} /></td>
              <td><input type="number" min="0" step="0.01" value={line.rate} onChange={(e) => setPriceLine(index, 'rate', e.target.value)} /></td>
              <td><input type="number" step="0.01" value={line.diff} onChange={(e) => setPriceLine(index, 'diff', e.target.value)} placeholder="0" /></td>
              <td><input type="number" step="0.01" value={line.loading} onChange={(e) => setPriceLine(index, 'loading', e.target.value)} placeholder="285" /></td>
              <td><b>{inr(calc.finalRate)}</b></td><td><b>{inr(calc.amount)}</b></td>
            </tr>;
          })}
          <tr className="sum"><td colSpan={4}><b>Total</b></td><td><b>{Math.round(linesQty * 1000) / 1000}</b></td><td /><td><b>{inr(gauge)}</b></td><td><b>{inr(extra)}</b></td><td><b>{inr(averageRate)}</b></td><td><b>{inr(basic)}</b></td></tr>
        </tbody>
      </table></div>
      <div className="form-grid">
        <Field label="Insurance (₹)" hint={`${a.party || 'Supplier'} · ₹${charge.insurance}/MT × ${Math.round(linesQty * 1000) / 1000} MT`}><input type="number" min="0" step="1" value={f.insurance} onChange={(e) => { setInsTouched(true); set('insurance', e.target.value); }} onBlur={(e) => set('insurance', String(Math.round(Number(e.target.value) || 0)))} placeholder="0" /></Field>
      </div>
      {estimateMode && freightOn && <h4>Freight (transport) <span className="muted" style={{ fontWeight: 400 }}>– Freight Terms: EX · shown on the estimate only, not added to the grand total</span></h4>}
      {estimateMode && freightOn && <>
        <div className="alert info">Transporter: <b>{a.transport?.name || '—'}</b> · Vehicle: <b>{a.transport?.vehicle || '—'}</b>{a.arrival?.biltyNo ? <> · LR / Bilty: <b>{a.arrival.biltyNo}</b></> : null}</div>
        <div className="form-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
          <Field label="LR No. *" hint="Filled from the Bilty / LR of Vehicle Arrival – can be changed"><input value={f.tBillNo} onChange={(e) => set('tBillNo', e.target.value)} /></Field>
          <Field label="Freight rate (₹/MT)" hint={`Typing the rate fills the amount: rate × ${Math.round(linesQty * 1000) / 1000} MT`}><input type="number" min="0" step="0.01" value={f.tRate} onChange={(e) => { setAmtTouched(false); set('tRate', e.target.value); }} /></Field>
          <Field label="Freight amount (₹) *"><input type="number" min="0" step="1" value={f.tAmount} onChange={(e) => { setAmtTouched(true); set('tAmount', e.target.value); }} /></Field>
          <Field label="Freight advance (₹)" hint={tAdvance > tAmount ? 'Advance is more than the freight – the net amount will be negative (extra paid to the transporter)' : undefined}><input type="number" min="0" step="0.01" value={f.tAdvance} onChange={(e) => set('tAdvance', e.target.value)} placeholder="0" /></Field>
        </div>
        <table className="tbl mini amt"><tbody>
          <tr><td>Freight amount{tRate > 0 ? ` (${inr(tRate)}/MT)` : ''}</td><td>{inr(tAmount)}</td></tr>
          <tr><td>Freight advance</td><td>{inr(tAdvance)}</td></tr>
          <tr><td>TDS</td><td>{inr(tTds)}</td></tr>
          <tr className="sum"><td>Net amount to pay the transporter</td><td>{inr(tNet)}</td></tr>
        </tbody></table>
      </>}
      <table className="tbl mini amt"><tbody>
        <tr><td>Material value (item-wise final rates)</td><td>{inr(basic)}</td></tr>
        <tr><td>Difference included in final rates</td><td>{inr(gauge)}</td></tr>
        <tr><td>Loading included in final rates</td><td>{inr(extra)}</td></tr>
        <tr><td>Insurance ({inr(charge.insurance)}/MT × {Math.round(linesQty * 1000) / 1000} MT)</td><td>{inr(insurance)}</td></tr>
        <tr className="sum"><td>Taxable value</td><td>{inr(taxable)}</td></tr>
        <tr><td>GST <input className="pct" type="number" value={f.gstPct} onChange={(e) => set('gstPct', e.target.value)} /> %</td><td>{inr(gstAmt)}</td></tr>
        {estimateMode && <tr><td>TDS <input className="pct" type="number" min="0" step="0.01" value={f.tdsPct} onChange={(e) => set('tdsPct', e.target.value)} /> % <span className="muted">(cut by us on payment – not added to the total)</span></td><td /></tr>}
        <tr className="grand"><td>Purchase estimate total</td><td>{inr(estimateTotal)}</td></tr>
      </tbody></table>
      {estimateMode ? (
        <div className="alert info">Save this purchase estimate first. It will then move to its <b>{documentRoute.documentType}</b> queue, where the supplier bill and payment can be entered.</div>
      ) : <>
      <h4>Supplier Bill</h4>
      <div className="form-grid">
        <Field label="Supplier bill / invoice no. *"><input value={f.billNo} onChange={(e) => set('billNo', e.target.value)} /></Field>
        <Field label="Bill date *"><input type="date" value={f.billDate} onChange={(e) => set('billDate', e.target.value)} /></Field>
        <Field label="Bill amount (₹) *" hint="Use the supplier bill total; it can differ from the estimate."><div style={{ display: 'flex', gap: 6 }}><input type="number" min="0" step="0.01" value={f.amount} onChange={(e) => set('amount', e.target.value)} /><button type="button" className="btn sm" onClick={() => set('amount', String(Math.round(estimateTotal * 100) / 100))}>Use estimate</button></div></Field>
        <Field label="Bill image / PDF">
          {f.billPhoto.startsWith('data:application/pdf')
            ? <div className="photo-prev"><a href={f.billPhoto} target="_blank" rel="noreferrer">PDF attached – open</a> <button type="button" className="btn ghost sm" onClick={() => set('billPhoto', '')}>Remove</button></div>
            : <PhotoInput value={f.billPhoto} onChange={(v) => set('billPhoto', v)} />}
        </Field>
      </div>
      {estimateTotal > 0 && (
        <div className={`alert ${amount > 0 ? (estimateOff ? 'warn' : 'ok') : 'info'}`}>
          Amount as per purchase estimate: <b>{inr(estimateTotal)}</b>{amount > 0 && (estimateOff ? ` · Bill differs by ${inr(Math.abs(amount - estimateTotal))} – check with the supplier bill` : ' · Bill matches the estimate')}
        </div>
      )}
      <div className="alert info">Purchase estimate total: <b>{inr(estimateTotal)}</b> · The saved estimate can be printed from this row.</div>
      <PaymentsTable list={previousPayments} billAmount={amount} title="Payments made" totalLabel="Total paid" />
      {transportOn && <>
        <h4>Transport payment <span className="muted" style={{ fontWeight: 400 }}>– to be done before the final payment</span></h4>
        <table className="tbl mini amt"><tbody>
          <tr><td>Transporter / LR no.</td><td>{oldEstimate.transport.transporter || '—'} · {oldEstimate.transport.billNo || '—'}</td></tr>
          <tr><td>Freight amount</td><td>{inr(oldEstimate.transport.amount)}</td></tr>
          <tr><td>Freight advance</td><td>{inr(oldEstimate.transport.advance)}</td></tr>
          <tr><td>TDS</td><td>{inr(oldEstimate.transport.tds)}</td></tr>
          <tr className="sum"><td>Net amount payable</td><td>{inr(oldEstimate.transport.net)}</td></tr>
        </tbody></table>
        {tpDone ? <div className="alert ok">Transport paid {inr(tpDone.amount)} on {fmtDate(tpDone.date)} · {tpDone.mode}{tpDone.ref ? ` · ${tpDone.ref}` : ''}</div> : Number(oldEstimate.transport.net) > 0 ? <>
          <label className="check" style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '8px 0' }}><input type="checkbox" checked={f.tpNow} onChange={(e) => set('tpNow', e.target.checked)} /> <b>Pay the transporter {inr(oldEstimate.transport.net)} now</b></label>
          {f.tpNow && <div className="form-grid g3">
            <Field label="Payment date *"><input type="date" value={f.tpDate} onChange={(e) => set('tpDate', e.target.value)} /></Field>
            <Field label="Payment mode"><Select value={f.tpMode} onChange={(e) => set('tpMode', e.target.value)}>{PAY_MODES.map((x) => <option key={x}>{x}</option>)}</Select></Field>
            <Field label="Reference / UTR / cheque no."><input value={f.tpRef} onChange={(e) => set('tpRef', e.target.value)} /></Field>
          </div>}
          {transportBlocksPayment && <div className="alert warn">Pay the transporter first – the final payment to the supplier can be recorded only after the transport payment.</div>}
        </> : null}
      </>}
      <h4>Payment</h4>
      {tdsPct > 0 && due > 0 && <div className="alert info">TDS: <b>{inr(tdsOfBase((taxable || amount) * (amount > 0 ? due / amount : 0), tdsPct))}</b></div>}
      <div className="form-grid">
        <Field label="Payment *" hint={`Balance due: ${inr(due)}`}>
          <Select value={f.paymentChoice} onChange={(e) => set('paymentChoice', e.target.value)}>
            <option value="unpaid">Do not record a payment now</option>
            <option value="part">Part payment</option>
            <option value="full">Full balance ({inr(due)})</option>
          </Select>
        </Field>
        {f.paymentChoice === 'full' && <Field label="Amount paid (₹)"><input readOnly value={paymentNow} /></Field>}
        {f.paymentChoice === 'part' && (
          <Field label="Amount paid now *" hint={settledNow >= due ? 'Must be less than the balance – choose Full balance instead' : undefined}>
            <input type="number" min="0" step="0.01" value={f.paymentAmount} onChange={(e) => set('paymentAmount', e.target.value)} />
          </Field>
        )}
        {f.paymentChoice !== 'unpaid' && <>
          <Field label="Payment date *"><input type="date" value={f.payDate} onChange={(e) => set('payDate', e.target.value)} /></Field>
          <Field label="Payment mode"><Select value={f.mode} onChange={(e) => set('mode', e.target.value)}>{PAY_MODES.map((x) => <option key={x}>{x}</option>)}</Select></Field>
          <Field label="Reference / UTR / cheque no."><input value={f.ref} onChange={(e) => set('ref', e.target.value)} /></Field>
        </>}
        <Field label="Remark" span={2}><textarea rows={2} value={f.remark} onChange={(e) => set('remark', e.target.value)} /></Field>
      </div>
      {amount > 0 && <div className="alert ok">Bill {inr(amount)} · {advTotal > 0 && <>Advance {inr(advTotal)} · </>}Paid {inr(paid)}{tdsNow > 0 ? <> (incl. TDS {inr(tdsNow)})</> : null} · Balance <b>{inr(amount - advTotal - paid)}</b></div>}
      </>}
      <button className="btn primary" disabled={!ok} onClick={() => {
        const time = nowISO();
        const payments = addingPayment
          ? [...previousPayments, { amount: paymentNow, ...(tdsNow > 0 ? { tds: tdsNow } : {}), date: f.payDate, mode: f.mode, ref: f.ref.trim(), remark: f.remark.trim(), by: who, time }]
          : previousPayments;
        const totalPaid = sumPaid(payments);
        const balance = Math.max(0, Math.round((amount - advTotal - totalPaid) * 100) / 100);
        const status = totalPaid + advTotal >= amount ? 'Paid' : totalPaid > 0 ? 'Part paid' : 'Unpaid';
        const lastPayment = payments.at(-1) || {};
        const lines = calculatedLines.map((line) => ({
          index: line.index, orderRef: line.orderRef, desc: line.desc, size: line.size, grade: line.grade, pcs: Number(line.pcs) || 0,
          qty: line.qty, rate: line.rate, orderRate: originalBasicRate(a, line, state), diff: line.diff, diffType: line.diffType || '', loading: line.loading, finalRate: line.finalRate, basic: line.amount,
        }));
        const estimate = {
          qty: Math.round(linesQty * 1000) / 1000, rate: Math.round(averageRate * 100) / 100, basic, gauge, lines, extra,
          freight, transport: freightOn ? { enabled: true, billNo: f.tBillNo.trim(), rate: tRate, amount: tAmount, advance: tAdvance, tds: tTds, net: tNet, transporter: a.transport?.name || '', vehicle: a.transport?.vehicle || '', lrNo: f.tBillNo.trim() } : null, other: insurance, insurancePerMt: charge.insurance, taxable, gstPct, tdsPct: Number(f.tdsPct) || 0, advance: advTotal, advanceLines, gstAmt, total: estimateTotal, documentType: documentRoute.documentType, rateVariance: documentRoute.variance,
          time: oldEstimate.time || time, by: oldEstimate.by || who, ...(oldEstimate.time ? { editedBy: who, editedAt: time } : {}),
        };
        if (estimateMode) {
          updateAdvice(a.id, { estimate });
          done();
          return;
        }
        // the estimate printed from this bill stays exactly as it was first saved – bill entry and payments never change it
        const keepEstimate = a.estimate || estimate;
        const accounts = {
          billNo: f.billNo.trim(), billDate: f.billDate, amount, billPhoto: f.billPhoto, poAmount, estimate: keepEstimate, payments, status, paid: totalPaid, advance: advTotal, balance,
          payDate: lastPayment.date || '', mode: lastPayment.mode || '', ref: lastPayment.ref || '', remark: f.remark.trim(), time, by: who,
        };
        updateAdvice(a.id, { estimate: keepEstimate, ...(tpPayNow ? { transportPaidAmt: Number(oldEstimate.transport.net), transportPayment: { amount: Number(oldEstimate.transport.net), date: f.tpDate, mode: f.tpMode, ref: f.tpRef.trim(), by: who, time } } : {}), accounts: saved ? { ...accounts, time: old.time, by: old.by, editedBy: who, editedAt: time } : accounts });
        done();
      }}>{estimateMode ? 'Save Purchase Estimate' : edit ? 'Save Changes' : saved ? 'Save Payment' : `Save ${documentRoute.documentType} & Payment`}</button>
    </>
  );
}

function AccountsHistory({ a }) {
  return (
    <History
      rec={a.accounts} notDone="Supplier bill is not entered yet." title="Accounts & Finance History"
      rows={(c) => [
        ['Supplier bill', <b>{c.billNo}</b>], ['Bill date', c.billDate], ['Bill amount', inr(c.amount)], c.poAmount > 0 && ['Amount as per PO', inr(c.poAmount)],
        c.estimate && ['Purchase estimate total', <b>{inr(c.estimate.total)}</b>],
        ['Document type', c.estimate?.documentType || a.estimate?.documentType || 'Final Bill'],
        a.invoiceAdjustment && ['Adjusted invoice quantity', `${q3(a.invoiceAdjustment.qty)} MT`],
        c.billPhoto && ['Bill image', <MediaViewer value={c.billPhoto} advice={a} path={['accounts', 'billPhoto']} title="Supplier bill" label="View" />],
        ['Payment', c.status], ['Paid', inr(c.paid)], ['Balance', inr(c.balance)],
        (a.transportPayment || c.transportPayment) && ['Transport paid', `${inr((a.transportPayment || c.transportPayment).amount)} on ${fmtDate((a.transportPayment || c.transportPayment).date)} (${(a.transportPayment || c.transportPayment).mode})`],
        c.payDate && ['Payment date', fmtDate(c.payDate)], c.mode && ['Mode', c.mode], c.ref && ['Reference', c.ref],
        c.remark && ['Remark', c.remark],
        ['Entered', doneBy(c.time, c.by)],
        c.editedAt && ['Last edited', doneBy(c.editedAt, c.editedBy)],
      ]}
    >
      <EstimateDownload a={a} />
      <InvoiceAdjustedQuantity a={a} />
      <PaymentsTable list={purchasePaymentsOf(a.accounts)} billAmount={Number(a.accounts?.amount) || 0} title="Payments made" totalLabel="Total paid" />
    </History>
  );
}

/** Accounts & Finance → Transporter: freight of every purchase estimate, grouped by transporter. Kept apart from the party amount. */
function TransporterTab({ sub, advices }) {
  const { state, can, updateAdvice, user } = useStore();
  const canPay = can(sub, 'accounts', 'action');
  const [view, setView] = useState('pending'); // 'pending' = payment still to be made · 'paid' = Paid History
  const [open, setOpen] = useState(null);
  const [pay, setPay] = useState(null); // the transporter being paid: { name, rows }
  const [payAmt, setPayAmt] = useState('');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const day = (v) => { const d = new Date(v || ''); return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const all = transportRowsOf(advices).filter((r) => (!from || day(r.date) >= from) && (!to || day(r.date) <= to));
  const toPayRows = (rows) => rows.filter((r) => !r.paid); // every unpaid freight line stays here (a line with the advance above the freight shows 0 to pay)
  const groups = [...new Set(all.map((r) => r.transporter))].sort((x, y) => x.localeCompare(y)).map((name) => {
    const rows = all.filter((r) => r.transporter === name);
    const due = toPayRows(rows);
    const done = rows.filter((r) => r.paid);
    return { name, rows, due, done, pending: sumOf(due, 'due'), paid: sumOf(done, 'net'), lastPaid: done.map((r) => r.paid.date).filter(Boolean).sort().at(-1) || '' };
  }).filter((g) => (view === 'pending' ? g.due.length > 0 : g.done.length > 0) && (!q.trim() || g.name.toLowerCase().includes(q.trim().toLowerCase())));
  const { shown, pager } = usePaged(groups);
  const cur = open && all.some((r) => r.transporter === open) ? { name: open, rows: all.filter((r) => r.transporter === open) } : null;
  const openRows = cur?.rows || [];
  const { shown: shownRows, pager: rowPager } = usePaged(openRows);
  // the amount paid now covers the oldest unpaid lines first; a line is paid once its whole net amount is covered
  const savePay = () => {
    let left = Math.round((Number(payAmt) || 0) * 100) / 100;
    const time = nowISO();
    pay.rows.forEach((r) => {
      const take = Math.min(left, r.due);
      left = Math.round((left - take) * 100) / 100;
      const total = Math.round((r.paidAmt + take) * 100) / 100;
      updateAdvice(r.id, { transportPaidAmt: total, ...(total >= Math.max(0, r.net) - 0.005 && (take > 0 || r.net <= 0) ? { transportPayment: { amount: Math.max(0, r.net), date: time.slice(0, 10), by: user.name, time } } : {}) });
    });
    setPay(null);
  };
  const payDue = pay ? sumOf(pay.rows, 'due') : 0;
  return (
    <div className="card">
      <div className="seg" style={{ marginBottom: 10 }}>
        <button type="button" className={view === 'pending' ? 'on' : ''} onClick={() => setView('pending')}>To pay</button>
        <button type="button" className={view === 'paid' ? 'on' : ''} onClick={() => setView('paid')}>Paid History</button>
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 10 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search transporter…" style={{ maxWidth: 260 }} />
        <label className="muted" style={{ fontSize: 12 }}>From<br /><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="muted" style={{ fontSize: 12 }}>To<br /><input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
        {(from || to) && <button type="button" className="btn sm" onClick={() => { setFrom(''); setTo(''); }}>Clear dates</button>}
      </div>
      {groups.length === 0 ? <Empty text={view === 'pending' ? 'No transporter payment is pending.' : 'No transporter has been paid yet.'} /> : (
        <div className="tbl-scroll"><table className="tbl">
          <thead><tr>{view === 'pending' && <th>Action</th>}<th>Transporter</th><th>Trucks</th><th>Freight Amount</th><th>Freight Advance</th><th>TDS</th><th>Net Amount</th>{view === 'pending' ? <th>To pay</th> : <><th>Paid</th><th>Last paid on</th></>}</tr></thead>
          <tbody>
            {shown.map((g) => {
              const rows = view === 'pending' ? g.due : g.done;
              return (
                <tr key={g.name}>
                  {view === 'pending' && <td><button type="button" className="btn primary sm" disabled={!canPay} title={canPay ? '' : 'You do not have permission for this step'} onClick={() => { setPayAmt(String(g.pending)); setPay({ name: g.name, rows: g.due }); }}><Ico name="action" />Action</button></td>}
                  <td><button type="button" className="btn sm" onClick={() => setOpen(g.name)}><b>{g.name}</b></button></td>
                  <td>{rows.length}</td><td>{tMoney(sumOf(rows, 'amount'))}</td><td>{tMoney(sumOf(rows, 'advance'))}</td><td>{tMoney(sumOf(rows, 'tds'))}</td><td><b>{tMoney(sumOf(rows, 'net'))}</b></td>
                  {view === 'pending'
                    ? <td><b className="tone-amber">{tMoney(g.pending)}</b></td>
                    : <><td><b className="tone-green">{tMoney(g.paid)}</b></td><td>{g.lastPaid ? fmtDate(g.lastPaid) : '—'}</td></>}
                </tr>
              );
            })}
          </tbody>
        </table></div>
      )}
      {pager}
      {cur && (
        <Modal title={`Transporter – ${cur.name}`} wide onClose={() => setOpen(null)} footer={<><button className="btn" onClick={() => setOpen(null)}>Close</button><button className="btn primary" onClick={() => printTransportRegister(cur.name, cur.rows, state).catch((e) => window.alert(`Could not print: ${e?.message || e}`))}><Ico name="print" />Print</button></>}>
          <div className="tbl-scroll"><table className="tbl mini">
            <thead><tr><th>Date</th><th>Particulars</th><th>Voucher No.</th><th>Qty (MT)</th><th>Rate</th><th>Freight Amount</th><th>Freight Advance</th><th>TDS</th><th>Net Amount</th><th>LR No.</th><th>Vehicle No.</th><th>Status</th></tr></thead>
            <tbody>
              {shownRows.map((r) => (
                <tr key={r.id}><td>{tDate(r.date)}</td><td>{r.party}</td><td>{r.voucher || '—'}</td><td>{tQty(r.qty)}</td><td>{tMoney(r.rate)}</td><td>{tMoney(r.amount)}</td><td>{tMoney(r.advance)}</td><td>{tMoney(r.tds)}</td><td><b>{tMoney(r.net)}</b></td><td>{r.lrNo || '—'}</td><td>{r.vehicle || '—'}</td>
                  <td>{r.paid ? <span className="badge green">Paid {tDate(r.paid.date)}</span> : r.paidAmt > 0 ? <span className="badge amber">Part paid {tMoney(r.paidAmt)}</span> : r.net > 0 ? <span className="badge amber">To pay</span> : <span className="badge">Nothing to pay</span>}</td></tr>
              ))}
              <tr className="sum"><td colSpan={3}><b>Grand Total</b></td><td><b>{tQty(sumOf(openRows, 'qty'))}</b></td><td /><td><b>{tMoney(sumOf(openRows, 'amount'))}</b></td><td><b>{tMoney(sumOf(openRows, 'advance'))}</b></td><td><b>{tMoney(sumOf(openRows, 'tds'))}</b></td><td><b>{tMoney(sumOf(openRows, 'net'))}</b></td><td colSpan={3} /></tr>
            </tbody>
          </table></div>
          {rowPager}
        </Modal>
      )}
      {pay && (
        <Modal title={`Pay transporter – ${pay.name}`} onClose={() => setPay(null)} footer={<><button className="btn" onClick={() => setPay(null)}>Cancel</button><button className="btn primary" disabled={!(Number(payAmt) > 0 || payDue <= 0) || Number(payAmt) > payDue + 0.005} onClick={savePay}>Save payment</button></>}>
          <table className="tbl mini amt"><tbody>
            <tr><td>Net amount to pay</td><td><b>{inr(payDue)}</b></td></tr>
          </tbody></table>
          <div className="form-grid">
            <Field label="Amount paying now (₹) *" hint={Number(payAmt) > payDue + 0.005 ? `Cannot be more than ${inr(payDue)}` : Number(payAmt) < payDue ? `Balance after this: ${inr(payDue - (Number(payAmt) || 0))}` : undefined}><input type="number" min="0" step="0.01" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} /></Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** The orders of this advice that were booked with an advance, with how much of that advance the other bills already took. */
function advanceOrdersOf(a, state) {
  return orderInfos(state.orders, state.advices, a).filter((i) => i.advance && Number(i.o.advanceAmt) > 0).map((i) => {
    const total = Number(i.o.advanceAmt) || 0;
    const others = state.advices.filter((x) => x.id !== a.id && x.type === a.type).reduce((t, x) => t + advanceLinesOf(x).filter((l) => l.ref === i.ref).reduce((s, l) => s + (Number(l.amount) || 0), 0), 0);
    return { ref: i.ref, total, others: Math.round(others * 100) / 100, left: Math.max(0, Math.round((total - others) * 100) / 100) };
  });
}
/** Advance input per advance order – the accounts person enters it in the estimate; it is taken off the bill later (not printed). */
function AdvanceInputs({ orders, value, onChange, label }) {
  if (!orders.length) return null;
  return (
    <>
      <h4>Advance payment <span className="muted" style={{ fontWeight: 400 }}>– {label} · taken off the bill's balance, not printed</span></h4>
      <div className="form-grid">
        {orders.map((o) => (
          <Field key={o.ref} label={`Advance on ${o.ref} (₹)`} hint={`Order advance ${inr(o.total)} · taken in other bills ${inr(o.others)} · left ${inr(o.left)}`}>
            <input type="number" min="0" step="0.01" value={value[o.ref] ?? ''} onChange={(e) => onChange({ ...value, [o.ref]: e.target.value })} />
            {(Number(value[o.ref]) || 0) > o.left + 0.005 && <small className="tone-red">More than the advance left ({inr(o.left)})</small>}
          </Field>
        ))}
      </div>
    </>
  );
}

/* ═══════════ Party Payment: one payment of a party is split over its open bills, oldest bill first ═══════════ */
// The bill figures of an advice that has a bill (Sales: invoice / document · Purchase: supplier bill), or null.
function partyBillOf(a) {
  if (a.type === 'sales') {
    if (!a.billing) return null;
    const total = invTotal(a);
    return { id: a.id, a, party: a.party, no: a.billing.invoiceNo || a.no, date: a.billing.time || a.date, total, taxable: Number(a.billing.taxable) || total, pct: Number(a.billing.tdsPct ?? a.estimate?.tdsPct ?? 1) || 0, payments: paymentsOf(a.salesPay), adv: advanceOf(a), blocked: false };
  }
  if (!a.accounts) return null;
  const est = a.estimate || a.accounts.estimate || {};
  const total = Number(a.accounts.amount) || 0;
  const tpDone = a.transportPayment || a.accounts.transportPayment;
  return { id: a.id, a, party: a.party, no: a.accounts.billNo || a.no, date: a.accounts.billDate || a.accounts.time || a.date, total, taxable: Number(est.taxable) || total, pct: Number(est.tdsPct ?? 1) || 0, payments: purchasePaymentsOf(a.accounts), adv: Number(est.advance) || 0, blocked: !!(est.transport?.enabled && Number(est.transport.net) > 0 && !tpDone) };
}
const billDue = (b) => Math.max(0, Math.round((b.total - (b.adv || 0) - sumPaid(b.payments)) * 100) / 100);
const billTdsFull = (b) => tdsOfBase(b.taxable * (b.total > 0 ? billDue(b) / b.total : 0), b.pct);
// how much money clears the bill completely (the TDS part is cut from it)
const billCashNeed = (b) => Math.round((billDue(b) - billTdsFull(b)) * 100) / 100;

/** Split the money paid over the bills, oldest first. A bill is cleared fully before the next one is touched. */
function allocateParty(bills, money) {
  let left = Math.round((Number(money) || 0) * 100) / 100;
  const out = [];
  bills.forEach((b) => {
    if (left <= 0.004 || b.blocked) return;
    const due = billDue(b);
    if (due <= 0) return;
    const tdsFull = billTdsFull(b);
    const need = Math.round((due - tdsFull) * 100) / 100;
    if (left >= need - 0.005) { out.push({ b, cash: need, tds: tdsFull, settled: due, after: 0 }); left = Math.round((left - need) * 100) / 100; return; }
    const rate = due > 0 ? tdsFull / due : 0;
    const settled = Math.min(due, Math.round((left / (1 - rate)) * 100) / 100);
    const tds = Math.round((settled - left) * 100) / 100;
    out.push({ b, cash: left, tds, settled: Math.round((left + tds) * 100) / 100, after: Math.max(0, Math.round((due - left - tds) * 100) / 100) });
    left = 0;
  });
  return out;
}

function PartyPaymentTab({ sub, advices }) {
  const { updateAdvice, fetchAdviceDetail, user, can, state } = useStore();
  const sales = sub === 'sales';
  const canPay = can(sub, sales ? 'billing' : 'accounts', 'action');
  const [open, setOpen] = useState(null); // party whose bills are listed
  const [pay, setPay] = useState(null); // party being paid / received from
  const [f, setF] = useState({ amount: '', date: new Date().toISOString().slice(0, 10), mode: PAY_MODES[0], ref: '', remark: '' });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const day = (v) => { const t = new Date(v || '').getTime(); return Number.isNaN(t) ? 0 : t; };
  const allBills = advices.map(partyBillOf).filter(Boolean).sort((x, y) => day(x.date) - day(y.date));
  // the same search / party / date filter as the other lists
  const { rows: bills, bar } = useListFilter(allBills, {
    text: (b) => [b.no, b.a.no, b.party, b.a.transport?.vehicle, b.a.transport?.name, b.a.orderRef].join(' '),
    party: (b) => b.party, date: (b) => b.date, partyLabel: `All ${labelsFor(sub).party}s`, placeholder: 'Search bill / advice / truck / party / transporter…',
  });
  const groups = [...new Set(bills.map((b) => b.party))].sort((x, y) => String(x).localeCompare(String(y))).map((name) => {
    const mine = bills.filter((b) => b.party === name);
    const openBills = mine.filter((b) => billDue(b) > 0);
    return {
      name, mine, openBills,
      billed: Math.round(openBills.reduce((t, b) => t + b.total, 0) * 100) / 100,
      received: Math.round(openBills.reduce((t, b) => t + sumPaid(b.payments), 0) * 100) / 100,
      pending: Math.round(openBills.reduce((t, b) => t + billDue(b), 0) * 100) / 100,
      net: Math.round(openBills.filter((b) => !b.blocked).reduce((t, b) => t + billCashNeed(b), 0) * 100) / 100,
    };
  }).filter((g) => g.openBills.length > 0);
  const { shown, pager } = usePaged(groups);
  const cur = open ? groups.find((g) => g.name === open) || { name: open, mine: bills.filter((b) => b.party === open), openBills: [] } : null;
  // advance of this party's orders (order wise): what was agreed and how much the bills have already taken
  const advanceRows = (name) => state.orders
    .filter((o) => o.type === sub && String(sub === 'purchase' ? (o.vendor || o.po?.supplier) : o.party || '').trim().toLowerCase() === String(name || '').trim().toLowerCase() && isAdvance(o) && Number(o.advanceAmt) > 0)
    .map((o) => {
      const ref = sub === 'purchase' ? (o.po?.no || o.no) : o.no;
      const total = Number(o.advanceAmt) || 0;
      const used = Math.round(state.advices.filter((x) => x.type === sub).reduce((t, x) => t + advanceLinesOf(x).filter((l) => l.ref === ref).reduce((q, l) => q + (Number(l.amount) || 0), 0), 0) * 100) / 100;
      return { ref, total, used, left: Math.max(0, Math.round((total - used) * 100) / 100) };
    });
  const payGroup = pay ? groups.find((g) => g.name === pay) : null;
  const amount = Number(f.amount) || 0;
  const plan = payGroup ? allocateParty(payGroup.openBills, amount) : [];
  const planCash = Math.round(plan.reduce((t, x) => t + x.cash, 0) * 100) / 100;
  const maxMoney = payGroup ? payGroup.net : 0;
  const ok = !!payGroup && amount > 0 && amount <= maxMoney + 0.005 && f.date && !saving;
  const verb = sales ? 'Receive' : 'Pay';
  const save = async () => {
    setSaving(true);
    setSaveError('');
    try {
      const time = nowISO();
      // Purchase accounts include the original bill photo. Resolve every
      // omitted photo before writing any of the selected bills.
      const fullAccounts = new Map();
      if (!sales) {
        for (const x of plan) {
          if (containsLazyMedia(x.b.a.accounts)) {
            const detail = await fetchAdviceDetail(x.b.id);
            if (!detail?.accounts || containsLazyMedia(detail.accounts) || !matchesExceptLazyMedia(x.b.a.accounts, detail.accounts)) throw new Error('The bill changed or its attachment could not be loaded. Refresh the page before retrying.');
            fullAccounts.set(x.b.id, detail.accounts);
          }
        }
      }
      for (const x of plan) {
        const rec = { amount: x.cash, ...(x.tds > 0 ? { tds: x.tds } : {}), date: f.date, mode: f.mode, ref: f.ref.trim(), remark: f.remark.trim(), by: user.name, time, party: true };
        const payments = [...x.b.payments, rec];
        const got = sumPaid(payments);
        if (sales) {
          const saved = await updateAdvice(x.b.id, { salesPay: { payments, received: got, balance: Math.max(0, Math.round((x.b.total - (x.b.adv || 0) - got) * 100) / 100), status: got + (x.b.adv || 0) >= x.b.total ? 'Paid' : 'Part paid' } });
          if (!saved) throw new Error('A receipt could not be saved. Check the listed bills before retrying.');
        } else {
          const saved = await updateAdvice(x.b.id, { accounts: { ...(fullAccounts.get(x.b.id) || x.b.a.accounts), payments, paid: got, advance: x.b.adv || 0, balance: Math.max(0, Math.round((x.b.total - (x.b.adv || 0) - got) * 100) / 100), status: got + (x.b.adv || 0) >= x.b.total ? 'Paid' : 'Part paid', payDate: f.date, mode: f.mode, ref: f.ref.trim() } });
          if (!saved) throw new Error('A payment could not be saved. Check the listed bills before retrying.');
        }
      }
      setPay(null);
      setF((s) => ({ ...s, amount: '', ref: '', remark: '' }));
    } catch (error) { setSaveError(error.message || 'Could not save the payment.'); }
    finally { setSaving(false); }
  };
  return (
    <div className="card">
      {bar}
      {groups.length === 0 ? <Empty text="No bill is pending." /> : (
        <div className="tbl-scroll"><table className="tbl">
          <thead><tr><th>Action</th><th>{sales ? 'Party' : 'Supplier'}</th><th>Bills pending</th><th>Bill amount</th><th>{sales ? 'Received' : 'Paid'}</th><th>Pending</th><th>{sales ? 'To receive' : 'To pay'} (after TDS)</th></tr></thead>
          <tbody>
            {shown.map((g) => (
              <tr key={g.name}>
                <td><button type="button" className="btn primary sm" disabled={!canPay || g.net <= 0} title={canPay ? (g.net <= 0 ? 'Nothing can be set against these bills yet' : '') : 'You do not have permission for this step'} onClick={() => { setF((s) => ({ ...s, amount: '' })); setPay(g.name); }}><Ico name="action" />{verb}</button></td>
                <td><button type="button" className="btn sm" onClick={() => setOpen(g.name)}><b>{g.name}</b></button></td>
                <td>{g.openBills.length}</td><td>{inr(g.billed)}</td><td>{inr(g.received)}</td><td><b className="tone-amber">{inr(g.pending)}</b></td><td><b>{inr(g.net)}</b></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {pager}
      {cur && (
        <Modal title={`${cur.name} – bills`} wide onClose={() => setOpen(null)} footer={<><button className="btn" onClick={() => setOpen(null)}>Close</button><button className="btn primary" onClick={() => printPartyRegister(cur.name, cur.mine.map((b) => ({ no: b.no, advice: b.a.no, date: b.date, total: b.total, advance: b.adv || 0, paid: sumCash(b.payments), tds: sumTdsOf(b.payments), pending: billDue(b), status: billDue(b) <= 0 ? 'Paid' : sumPaid(b.payments) > 0 ? 'Part paid' : (sales ? 'To receive' : 'To pay') })), sales, state).catch((e) => window.alert(`Could not print: ${e?.message || e}`))}><Ico name="print" />Print</button></>}>
          {advanceRows(cur.name).length > 0 && (
            <div className="pay-hist">
              <h4>Advance payment (order wise)</h4>
              <table className="tbl mini">
                <thead><tr><th>Order</th><th>Advance</th><th>Adjusted in bills</th><th>Left</th></tr></thead>
                <tbody>
                  {advanceRows(cur.name).map((r) => <tr key={r.ref}><td><b>{r.ref}</b></td><td>{inr(r.total)}</td><td>{inr(r.used)}</td><td><b>{inr(r.left)}</b></td></tr>)}
                </tbody>
              </table>
            </div>
          )}
          <div className="tbl-scroll"><table className="tbl mini">
            <thead><tr><th>#</th><th>Bill no.</th><th>Date</th><th>Bill amount</th><th>{sales ? 'Received' : 'Paid'} (incl. TDS)</th><th>Pending</th><th>Status</th></tr></thead>
            <tbody>
              {cur.mine.map((b, i) => (
                <tr key={b.id}><td>{i + 1}</td><td><b>{b.no}</b></td><td>{b.date ? fmtDate(b.date) : '—'}</td><td>{inr(b.total)}</td><td>{inr(sumPaid(b.payments))}</td><td>{inr(billDue(b))}</td>
                  <td>{billDue(b) <= 0 ? <span className="badge green">Paid</span> : sumPaid(b.payments) > 0 ? <span className="badge amber">Part paid</span> : <span className="badge amber">{sales ? 'To receive' : 'To pay'}</span>}{b.blocked && <span className="badge red" style={{ marginLeft: 6 }}>Transport unpaid</span>}</td></tr>
              ))}
              <tr className="sum"><td colSpan={3}><b>Total</b></td><td><b>{inr(cur.mine.reduce((t, b) => t + b.total, 0))}</b></td><td><b>{inr(cur.mine.reduce((t, b) => t + sumPaid(b.payments), 0))}</b></td><td><b>{inr(cur.mine.reduce((t, b) => t + billDue(b), 0))}</b></td><td /></tr>
            </tbody>
          </table></div>
        </Modal>
      )}
      {payGroup && (
        <Modal title={`${sales ? 'Receive from' : 'Pay'} – ${payGroup.name}`} wide onClose={() => setPay(null)} footer={<><button className="btn" onClick={() => setPay(null)}>Cancel</button><button className="btn primary" disabled={!ok} onClick={save}>{saving ? 'Saving…' : `Save ${sales ? 'receipt' : 'payment'}`}</button></>}>
          {saveError && <div className="alert danger" role="alert">{saveError}</div>}
          <table className="tbl mini amt"><tbody>
            <tr><td>Pending bills ({payGroup.openBills.length})</td><td><b>{inr(payGroup.pending)}</b></td></tr>
            <tr><td>{sales ? 'Can be received' : 'Can be paid'} (after TDS)</td><td><b>{inr(payGroup.net)}</b></td></tr>
          </tbody></table>
          <div className="form-grid">
            <Field label={`Amount ${sales ? 'received' : 'paid'} now (₹) *`} hint={amount > maxMoney + 0.005 ? `Cannot be more than ${inr(maxMoney)}` : undefined}><input type="number" min="0" step="0.01" value={f.amount} onChange={(e) => setF((s) => ({ ...s, amount: e.target.value }))} /></Field>
            <Field label="Payment date *"><input type="date" value={f.date} onChange={(e) => setF((s) => ({ ...s, date: e.target.value }))} /></Field>
            <Field label="Payment mode"><Select value={f.mode} onChange={(e) => setF((s) => ({ ...s, mode: e.target.value }))}>{PAY_MODES.map((x) => <option key={x}>{x}</option>)}</Select></Field>
            <Field label="Reference / UTR / cheque no."><input value={f.ref} onChange={(e) => setF((s) => ({ ...s, ref: e.target.value }))} /></Field>
            <Field label="Remark" span={2}><input value={f.remark} onChange={(e) => setF((s) => ({ ...s, remark: e.target.value }))} /></Field>
          </div>
          {plan.length > 0 && (
            <div className="pay-hist">
              <h4>This amount is set against (oldest bill first)</h4>
              <div className="tbl-scroll"><table className="tbl mini">
                <thead><tr><th>Bill no.</th><th>Date</th><th>Bill pending</th><th>{sales ? 'Received' : 'Paid'}</th><th>TDS</th><th>Pending after</th></tr></thead>
                <tbody>
                  {plan.map((x) => (
                    <tr key={x.b.id}><td><b>{x.b.no}</b></td><td>{x.b.date ? fmtDate(x.b.date) : '—'}</td><td>{inr(billDue(x.b))}</td><td><b>{inr(x.cash)}</b></td><td>{x.tds > 0 ? inr(x.tds) : '—'}</td>
                      <td>{x.after <= 0 ? <span className="badge green">Paid</span> : <b className="tone-amber">{inr(x.after)}</b>}</td></tr>
                  ))}
                  <tr className="sum"><td colSpan={3}><b>Total</b></td><td><b>{inr(planCash)}</b></td><td><b>{inr(plan.reduce((t, x) => t + x.tds, 0))}</b></td><td /></tr>
                </tbody>
              </table></div>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}

// Does not hold the truck: the GRN already sent it to Gate-Out, so accounts work runs in parallel with it.
export function AccountsPage({ sub }) {
  const has = (a) => !!a.grn;
  const hasEstimate = (a) => !!(a.estimate || a.accounts?.estimate);
  // Credit Note / Debit Note / Final Bill: "To pay" until the supplier is paid in full, then "Paid History"
  const ofType = (a, type) => has(a) && (hasEstimate(a) || !!a.accounts) && savedDocumentType(a) === type;
  const docTab = (type, key) => ({
    key, label: type, stages: ['CLEARED', 'OUT'], title: type, rowW: 160, cols: [paymentTermsCol, documentTypeCol],
    views: [
      { key: 'pay', label: 'To pay', filter: (a) => ofType(a, type) && (!a.accounts || purchasePayStatus(a.accounts) !== 'Paid'), Form: AccountsForm, readOnly: false, Edit: undefined, editable: undefined, rowW: 160, rowActions: (a) => <EstimateDownload a={a} /> },
      { key: 'paid', label: 'Paid History', filter: (a) => ofType(a, type) && !!a.accounts && purchasePayStatus(a.accounts) === 'Paid', Form: AccountsHistory, readOnly: true, Edit: AccountsForm, editable: (a) => !!a.accounts, rowW: 160, rowActions: (a) => <EstimateDownload a={a} /> },
    ],
  });
  // The advice keeps the PO's advance/payment term, so Accounts can show it
  // in the list before the user opens the bill-payment action.
  const paymentTermsCol = { label: 'Payment Terms', value: (a) => a.payTerms || '—' };
  const documentTypeCol = { label: 'Bill Type', value: documentTypeBadge };
  return (
    <>
      <VendorRequests source="purchase" title="New purchase & transport vendor requests" subtitle="Users with Accounts & Finance action access can add or dismiss requests." />
      <StagePage
      sub={sub} module="accounts" title="Accounts & Finance" subtitle="Prepare and print the purchase estimate first. Its basic-rate change routes it to Credit Note, Debit Note, or Final Bill; then enter the supplier bill and payment."
      tabs={[
        { key: 'estimate', label: 'Purchase Estimate Pending', stages: ['CLEARED', 'OUT'], filter: (a) => has(a) && !hasEstimate(a) && !a.accounts, title: 'Create Purchase Estimate', Form: (p) => <AccountsForm {...p} mode="estimate" />, cols: [paymentTermsCol] },
        docTab('Credit Note', 'credit'),
        docTab('Debit Note', 'debit'),
        docTab('Final Bill', 'final'),
        { key: 'party', label: 'Party Payment', stages: [], custom: PartyPaymentTab, count: (list) => new Set(list.map(partyBillOf).filter((b) => b && billDue(b) > 0).map((b) => b.party)).size },
        { key: 'transporter', label: 'Transporter', stages: [], custom: TransporterTab, count: (list) => new Set(transportRowsOf(list).filter((r) => !r.paid).map((r) => r.transporter)).size },
      ]}
      />
    </>
  );
}

export function GrnPage({ sub }) {
  return (
    <StagePage
      sub={sub} module="grn" title="Material Receipt (GRN)" subtitle="Store – receive the unloaded material after matching it with the PO and supplier invoice."
      tabs={[
        { key: 'g', label: 'GRN Pending', stages: ['FINAL_DONE'], title: 'Material Receipt (GRN)', Form: GrnForm },
        { key: 'history', label: 'History', stages: ['CLEARED', 'OUT'], title: 'GRN History', Form: GrnHistory, readOnly: true, Edit: GrnForm, editable: (a) => a.stage === 'CLEARED' && !!a.grn },
      ]}
    />
  );
}

/* ═══════════ 10. Gate-Out ═══════════ */
function GateOutForm({ a, sub, done }) {
  const { updateAdvice, state } = useStore();
  const t = exitTat(a, state.settings);
  const [who, whoField] = useIncharge(sub, 'gateout');
  const purchase = a.type === 'purchase';
  const belongings = a.gateIn?.belongings || [];
  const [bChecked, setBChecked] = useState({});
  const belongingsOk = belongings.every((_, i) => bChecked[i]); // Sales and Purchase: every Gate-In item ticked
  // Sales: the gate-keeper enters the Gate Pass No. shown on the driver's pass; only when it matches
  // the issued pass do the pass details and the security checks appear.
  const issuedNo = a.dispatch?.gatePassNo || '';
  const [enteredNo, setEnteredNo] = useState('');
  const norm = (s) => String(s || '').trim().toLowerCase();
  const passOk = purchase || !issuedNo || norm(enteredNo) === norm(issuedNo);
  const ok = belongingsOk && !t?.late && passOk;
  return (
    <>
      {t && (t.late ? (
        <div className="alert danger">
          ⛔ Exit TAT crossed – {minText(t.elapsedMin)} since last weighment (limit {minText(t.limitMin)}, late by <b>{minText(t.overMin)}</b>).
          Gate-Out is blocked: send the truck for <b>Re-Weighment</b> (Final Weighment → Re-Weighment tab).
        </div>
      ) : (
        <div className="alert info">Exit TAT: <b>{minText(t.leftMin)}</b> left (limit {minText(t.limitMin)} from last weighment {fmtDT(t.from)})</div>
      ))}
      <ReweighList a={a} />
      {purchase && (
        <>
          <h4>Transport Details</h4>
          <div className="grid2">
            <div className="kv"><span>Truck No.</span><b>{a.transport.vehicle}</b></div>
            <div className="kv"><span>Transporter</span><b>{a.transport.name || '—'}</b></div>
            <div className="kv"><span>Driver</span><b>{[a.transport.driver, a.transport.mobile].filter(Boolean).join(' · ') || '—'}</b></div>
            <div className="kv"><span>Payment</span><b>{a.accounts ? `${a.accounts.status}${a.accounts.status === 'Paid' ? '' : ` · Balance ${inr(a.accounts.balance)}`}` : 'Pending (bill not entered)'}</b></div>
          </div>
          {(!a.accounts || a.accounts.status !== 'Paid') && <div className="alert info">Payment is not complete – this does not stop Gate-Out. It stays in Accounts &amp; Finance for follow-up.</div>}
        </>
      )}
      {purchase
        ? <div className="alert ok">✔ GRN is done ({a.grn?.grnNo} · {a.grn?.by}) · Empty vehicle Gate-Out</div>
        : <div className="alert ok">✔ Invoice and documents verified · Gate Pass issued · Enter the Gate Pass No. to continue</div>}
      {!purchase && issuedNo && (
        <div className="form-grid">
          <Field label="Gate Pass No. *" hint="As written on the gate pass the driver carries">
            <input value={enteredNo} onChange={(e) => setEnteredNo(e.target.value)} placeholder="Enter gate pass number" autoFocus />
          </Field>
        </div>
      )}
      {!passOk && enteredNo.trim() && <div className="alert danger">This Gate Pass No. does not match this truck's gate pass. Check the number on the pass.</div>}
      {!passOk && !enteredNo.trim() && <small className="muted">Gate pass details and security checks appear after the Gate Pass No. is entered.</small>}
      {passOk && (
        <>
          {!purchase && (
            <>
              <h4>Gate Pass</h4>
              <GatePassTable a={a} gatePassNo={issuedNo} issued={a.dispatch} />
              <GatePassDownload a={a} />
            </>
          )}
          <h4>Vehicle Belongings – check before Gate-Out</h4>
          <BelongingsCheck a={a} checked={bChecked} setChecked={setBChecked} />
          {whoField}
          <button className="btn primary" disabled={!ok} onClick={() => {
            updateAdvice(a.id, {
              stage: 'OUT',
              gateOut: { time: nowISO(), by: who, ...(belongings.length ? { belongingsChecked: true } : {}), ...(!purchase && issuedNo ? { gatePassNo: issuedNo } : {}) },
            });
            done();
          }}>
            Complete Gate-Out
          </button>
        </>
      )}
    </>
  );
}

/** Read-only record once the vehicle is released – final entry of the whole chain. */
function GateOutHistory({ a }) {
  return (
    <History
      rec={a.gateOut} notDone="Gate-Out is not done yet." title="Gate-Out History"
      rows={(g) => [
        a.dispatch?.gatePassNo && ['Gate Pass No.', <b>{a.dispatch.gatePassNo}</b>],
        ['Released', doneBy(g.time, g.by)],
        a.final?.time && ['Final weighment → Gate-Out', minText(Math.floor((new Date(g.time) - new Date(a.final.time)) / 60000))],
        g.belongingsChecked && ['Vehicle belongings', <span className="tone-green">✔ All Gate-In items checked going out</span>],
      ]}
    >
      {(a.gateIn?.belongings || []).length > 0 && <><h4>Vehicle Belongings</h4><BelongingsTable a={a} /></>}
      {a.type === 'sales' && <GatePassDownload a={a} />}
      <ReweighList a={a} />
    </History>
  );
}

export function GateOutPage({ sub }) {
  const { state } = useStore();
  // Delay column: how late the truck is on the exit TAT (or how much time is left).
  const delayCol = {
    label: 'Delay',
    value: (a) => {
      const t = exitTat(a, state.settings);
      if (!t) return '—';
      return t.late ? `${minText(t.overMin)} – Re-Weighment` : `No delay (${minText(t.leftMin)} left)`;
    },
    danger: (a) => !!exitTat(a, state.settings)?.late,
  };
  return (
    <StagePage
      sub={sub} module="gateout" title="Gate-Out" subtitle={sub === 'sales' ? 'Vehicle release at the main gate against the Gate Pass. Truck must leave within the exit TAT after its last weighment.' : 'Vehicle release at the main gate and Gate-Out register entry. Truck must leave within the exit TAT after its last weighment.'}
      tabs={[
        { key: 'out', label: 'Gate-Out Pending', stages: ['CLEARED'], title: 'Gate-Out Record', Form: GateOutForm, cols: [delayCol] },
        { key: 'history', label: 'History', stages: afterStage('CLEARED'), title: 'Gate-Out History', Form: GateOutHistory, readOnly: true, rowActions: sub === 'sales' ? (a) => <GatePassDownload a={a} /> : undefined },
      ]}
    />
  );
}

/* ═══════════ Sales – Gate Pass (after Invoice & Document Verification, before Gate-Out) ═══════════ */
/** Gate pass details – used while generating it and again at Gate-Out. */
function GatePassTable({ a, gatePassNo, issued }) {
  return (
    <table className="tbl mini">
      <tbody>
        {[
          ['Gate Pass No.', gatePassNo ? <b>{gatePassNo}</b> : ''],
          issued?.time && ['Issued', doneBy(issued.time, issued.by)],
          ['Advice', a.no], ['Party', a.party], ['Vehicle No.', a.transport.vehicle], ['Transporter', a.transport.name],
          ['Material', materialText(a)], a.type !== 'purchase' && ['Type', [...new Set((a.items || []).map((i) => i.grade || 'Regular'))].join(', ')], ['Net Weight', netText(a)],
          ['Invoice No.', a.billing?.invoiceNo], ['E-Way Bill', a.billing?.ewayBill],
          ['Invoice Value', a.billing?.total != null ? inr(a.billing.total) : ''],
        ].filter(Boolean).map(([k, v]) => <tr key={k}><th>{k}</th><td>{v || '—'}</td></tr>)}
      </tbody>
    </table>
  );
}

/** Print the issued gate pass. */
function GatePassDownload({ a }) {
  if (!a.dispatch?.gatePassNo) return null;
  const go = async () => { try { await downloadGatePass(a); } catch (e) { window.alert(`Could not print the gate pass: ${e?.message || e}`); } };
  return <button type="button" className="btn sm" onClick={go}><Ico name="print" />Gate Pass</button>;
}

/** Print the tax invoice of a sales truck that has its invoice made – the printout that goes with the vehicle. */
function InvoiceDownload({ a }) {
  const { state } = useStore();
  if (!a.billing) return null;
  const go = async () => { try { await downloadInvoice(a, state); } catch (e) { window.alert(`Could not print the invoice: ${e?.message || e}`); } };
  return <button type="button" className="btn sm" onClick={go}><Ico name="print" />Print Invoice</button>;
}

/** Print the commercial estimate, which is separate from the statutory tax invoice. */
function EstimateDownload({ a }) {
  const { state } = useStore();
  if (!a.estimate && !a.billing && !a.accounts?.estimate) return null;
  // opens the browser print dialog straight away – the paper size (A4 / A5) and layout are chosen there and the estimate is fitted to it
  const go = async () => { try { await downloadEstimate(a, state); } catch (e) { window.alert(`Could not print the estimate: ${e?.message || e}`); } };
  return <button type="button" className="btn sm" onClick={go}><Ico name="print" />Print Estimate</button>;
}

function GatePassForm({ a, sub, done, edit }) {
  const { updateAdvice, state } = useStore();
  const [who, whoField] = useIncharge(sub, 'gatepass');
  const d0 = edit ? a.dispatch : null; // edit: gate pass as issued (possible until Gate-Out is done)
  const [gatePassNo, setGatePassNo] = useState(d0?.gatePassNo || '');
  const [photos, setPhotos] = useState(d0?.photos || []); // one or more photos of the gate pass / documents
  const generate = () => {
    const seq = String(state.advices.filter((x) => x.dispatch?.gatePassNo).length + 1).padStart(4, '0');
    setGatePassNo(`GP-${new Date().getFullYear()}-${seq}`);
  };
  return (
    <>
      <div className="alert ok">✔ Invoice <b>{a.billing?.invoiceNo}</b> and documents verified · Generate the Gate Pass to release the truck to Gate-Out</div>
      {whoField}
      <h4>Gate Pass</h4>
      <div className="form-grid">
        <Field label="Gate Pass No. *" hint="Generate it, or type the number">
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={gatePassNo} onChange={(e) => setGatePassNo(e.target.value)} placeholder="Gate pass number" />
            <button type="button" className="btn sm" onClick={generate}>Generate Gate Pass</button>
          </div>
        </Field>
      </div>
      <GatePassTable a={a} gatePassNo={gatePassNo.trim()} />
      <h4>Photos (one or more)</h4>
      {photos.length > 0 && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
          {photos.map((p, i) => (
            <div key={i} className="photo-prev">
              <a href={p} target="_blank" rel="noreferrer"><img src={p} alt={'gate pass photo ' + (i + 1)} style={{ maxHeight: 110 }} /></a>
              <button type="button" className="btn ghost sm" onClick={() => setPhotos(photos.filter((_, x) => x !== i))}>Remove</button>
            </div>
          ))}
        </div>
      )}
      <PhotoInput value="" onChange={(v) => v && setPhotos((l) => [...l, v])} />
      <small className="muted" style={{ display: 'block', margin: '4px 0 10px' }}>{photos.length ? photos.length + ' photo(s) added – add more if needed.' : 'Optional – add the photo(s) of the gate pass / documents.'}</small>
      <button className="btn primary" disabled={!gatePassNo.trim()} onClick={() => {
        updateAdvice(a.id, { ...(edit ? {} : { stage: 'CLEARED' }), dispatch: { gatePassNo: gatePassNo.trim(), time: d0?.time || nowISO(), by: d0?.by || who, ...(photos.length ? { photos } : {}), ...(edit ? { editedAt: nowISO(), editedBy: who } : {}) } });
        done();
      }}>{edit ? 'Save Changes' : 'Save Gate Pass'}</button>
    </>
  );
}

function GatePassHistory({ a }) {
  return (
    <History
      rec={a.dispatch} notDone="Gate pass is not generated yet." title="Gate Pass History"
      rows={(d) => [['Gate Pass No.', <b>{d.gatePassNo}</b>], ['Issued', doneBy(d.time, d.by)], ...(d.photos?.length ? [['Photos', <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{d.photos.map((p, i) => <MediaViewer key={i} value={p} advice={a} path={['dispatch', 'photos', String(i)]} title={'Gate pass photo ' + (i + 1)} label={'Photo ' + (i + 1)} thumbnail style={{ maxHeight: 70 }} />)}</span>]] : [])]}
    >
      <GatePassTable a={a} gatePassNo={a.dispatch?.gatePassNo} />
      <GatePassDownload a={a} />
    </History>
  );
}

export function GatePassPage({ sub }) {
  return (
    <StagePage
      sub={sub} module="gatepass" title="Gate Pass" subtitle="Generate the gate pass after invoice & document verification. The truck then goes to Gate-Out."
      tabs={[
        { key: 'gp', label: 'Gate Pass Pending', stages: ['GATEPASS'], title: 'Generate Gate Pass', Form: GatePassForm },
        { key: 'history', label: 'History', stages: afterStage('GATEPASS'), title: 'Gate Pass History', Form: GatePassHistory, readOnly: true, Edit: GatePassForm, editable: (a) => a.stage === 'CLEARED' && !!a.dispatch },
      ]}
    />
  );
}
