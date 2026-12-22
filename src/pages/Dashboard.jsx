import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../store.jsx';
import { sumOf, transportRowsOf } from '../lib/transportRegister.js';
import { usePaged } from '../components/Pager.jsx';
import { isAdminUser } from '../components/auth.js';
import Ico from '../components/Icon.jsx';
import { inr } from '../components/format.js';
import { STAGES, SUBSYSTEMS, actOf, linesFor, minText, moduleAt, orderStatus, refsOf, slugOf, stageLabel, stagesFor, stepTat } from '../data.js';
import { advanceOf, q3, AdviceSummary, Empty, Modal, baseName, fmtDT, loadedTotal, plannedTotal } from '../components/ui.jsx';
import Select from '../components/Select.jsx';

const INSIDE = ['GATED_IN', 'TARE_DONE', 'LOADED', 'ADJUSTMENT', 'FINAL_DONE', 'BILLED', 'DOC_OK', 'GATEPASS', 'CLEARED'];
const COLORS = { wait: '#94a3b8', inside: '#f59e0b', done: '#16a34a' };

const num = (v) => Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const rnd = (n) => Math.round((Number(n) || 0) * 100) / 100;
const ymd = (d) => d.toLocaleDateString('en-CA'); // yyyy-mm-dd in local time
const dayOf = (iso) => (iso ? ymd(new Date(iso)) : '');
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

/* ── period presets: the range itself, the range before it (for the ▲ / ▼ %) and the bars of the chart ── */
const PRESETS = [['live', 'Live'], ['custom', 'Custom']];
function rangeOf(p, cf, ct) {
  const today = new Date();
  if (p === 'custom') {
    // own dates: day by day up to 31 days, month by month for a longer range; the range before it is the same number of days
    const from = new Date((cf || ymd(addDays(today, -29))) + 'T00:00:00');
    const to = new Date((ct || ymd(today)) + 'T00:00:00');
    if (to < from) return rangeOf('live');
    const n = Math.round((to - from) / 86400000) + 1;
    const mk = (a, b, label, tip) => ({ from: ymd(a), to: ymd(b), label, tip });
    let buckets;
    if (n <= 31) buckets = Array.from({ length: n }, (_, i) => { const d = addDays(from, i); return mk(d, d, i % 5 === 0 || i === n - 1 ? String(d.getDate()) : '', d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })); });
    else {
      buckets = [];
      for (let m = new Date(from.getFullYear(), from.getMonth(), 1); m <= to; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
        const a = m < from ? from : m; const e = new Date(m.getFullYear(), m.getMonth() + 1, 0); const b = e > to ? to : e;
        buckets.push(mk(a, b, m.toLocaleDateString('en-IN', { month: 'short' }), m.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })));
      }
    }
    const f = from.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); const t = to.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    return { from: ymd(from), to: ymd(to), prev: [ymd(addDays(from, -n)), ymd(addDays(from, -1))], buckets, name: `${f} – ${t}` };
  }
  const mk = (from, to, label) => ({ from: ymd(from), to: ymd(to), label });
  if (p === 'live') {
    const y = addDays(today, -1);
    return { from: ymd(today), to: ymd(today), prev: [ymd(y), ymd(y)], buckets: [{ ...mk(today, today, 'Today'), tip: today.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) }], name: 'today' };
  }
  if (p === '7' || p === '30') {
    const n = Number(p);
    const from = addDays(today, -(n - 1));
    const buckets = Array.from({ length: n }, (_, i) => {
      const d = addDays(from, i);
      return { ...mk(d, d, n === 7 ? d.toLocaleDateString('en-IN', { weekday: 'short' }) : (i % 5 === 0 || i === n - 1 ? String(d.getDate()) : '')), tip: d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) };
    });
    return { from: ymd(from), to: ymd(today), prev: [ymd(addDays(from, -n)), ymd(addDays(from, -1))], buckets, name: `last ${n} days` };
  }
  if (p === 'month') {
    const from = new Date(today.getFullYear(), today.getMonth(), 1);
    const pf = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const pt = new Date(today.getFullYear(), today.getMonth() - 1, Math.min(today.getDate(), new Date(today.getFullYear(), today.getMonth(), 0).getDate()));
    const buckets = Array.from({ length: today.getDate() }, (_, i) => {
      const d = addDays(from, i);
      return { ...mk(d, d, i % 5 === 0 || i === today.getDate() - 1 ? String(d.getDate()) : ''), tip: d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) };
    });
    return { from: ymd(from), to: ymd(today), prev: [ymd(pf), ymd(pt)], buckets, name: 'this month' };
  }
  const monthBucket = (from) => {
    const to = new Date(from.getFullYear(), from.getMonth() + 1, 0);
    return { ...mk(from, to, from.toLocaleDateString('en-IN', { month: 'short' })), tip: from.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) };
  };
  if (p === 'year') {
    const y = today.getFullYear();
    const buckets = Array.from({ length: today.getMonth() + 1 }, (_, m) => monthBucket(new Date(y, m, 1)));
    return { from: ymd(new Date(y, 0, 1)), to: ymd(today), prev: [ymd(new Date(y - 1, 0, 1)), ymd(new Date(y - 1, today.getMonth(), today.getDate()))], buckets, name: 'this year' };
  }
  // all time: the last 12 months on the chart
  const buckets = Array.from({ length: 12 }, (_, i) => monthBucket(new Date(today.getFullYear(), today.getMonth() - 11 + i, 1)));
  return { from: '', to: '', prev: null, buckets, name: 'all time' };
}

function Donut({ parts, total, centerLabel }) {
  const R = 52, C = 2 * Math.PI * R;
  let off = 0;
  return (
    <svg className="donut" viewBox="0 0 140 140" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(', ')}>
      <circle cx="70" cy="70" r={R} fill="none" stroke="#eef2f7" strokeWidth="18" />
      {total > 0 && parts.filter((p) => p.value > 0).map((p) => {
        const len = (p.value / total) * C;
        const el = (
          <circle key={p.label} cx="70" cy="70" r={R} fill="none" stroke={p.color} strokeWidth="18"
            strokeDasharray={`${Math.max(len - 2, 0.5)} ${C}`} strokeDashoffset={-off} transform="rotate(-90 70 70)">
            <title>{`${p.label}: ${p.value} (${Math.round((p.value / total) * 100)}%)`}</title>
          </circle>
        );
        off += len;
        return el;
      })}
      <text x="70" y="68" textAnchor="middle" className="donut-n">{total}</text>
      <text x="70" y="86" textAnchor="middle" className="donut-l">{centerLabel}</text>
    </svg>
  );
}

function Pipeline({ sub, list, can, canSee }) {
  const entries = stagesFor(sub.key).filter((k) => canSee(sub.key, k)).map((k) => [k, STAGES[k]]);
  const max = Math.max(1, ...entries.map(([k]) => list.filter((a) => a.stage === k).length));
  return (
    <div className="card dx-card">
      <div className="card-title"><h3><span className={`dot-icon ${sub.key}`} /> {sub.label} pipeline</h3><span className="muted">{list.length} trucks</span></div>
      <div className="pipe">
        {entries.map(([k, v], i) => {
          const n = list.filter((a) => a.stage === k).length;
          const mod = moduleAt(k, sub.key);
          const label = stageLabel(k, sub.key);
          const body = (
            <>
              <span className="pstep">{i + 1}</span>
              <span className="pl">{label}</span>
              <span className="pbar"><i className={`tone-${v.tone}`} style={{ width: n ? `${Math.max((n / max) * 100, 6)}%` : '0%' }} /></span>
              <b className={n ? '' : 'muted'}>{n}</b>
            </>
          );
          return mod && can(sub.key, mod, 'view') ? (
            <Link key={k} className="prow link" to={`/${sub.key}/${slugOf(sub.key, mod)}`} title={`${label}: ${n} truck`}>{body}</Link>
          ) : (
            <div key={k} className="prow" title={`${label}: ${n} truck`}>{body}</div>
          );
        })}
      </div>
    </div>
  );
}

/** The dashboard popup can contain many historical differences. Keep its
 * table compact and paged, while clicking a row still opens that truck. */
function DifferenceTable({ rows, onOpen }) {
  const { shown, pager } = usePaged(rows);
  return (
    <>
      <div className="tbl-scroll"><table className="tbl">
        <thead><tr><th>Truck</th><th>Party</th><th>Difference</th></tr></thead>
        <tbody>{shown.map((a) => (
          <tr key={a.id} style={{ cursor: 'pointer' }} onClick={() => onOpen(a)}>
            <td><span className="truck sm">{a.transport?.vehicle}</span></td>
            <td>{a.party || '—'}</td>
            <td><span className={`badge ${a.final.extra.less ? 'amber' : 'red'}`}>{a.final.extra.less ? '−' : '+'}{num(a.final.extra.kg)} kg</span></td>
          </tr>
        ))}</tbody>
      </table></div>
      {pager}
    </>
  );
}

export default function Dashboard() {
  const { state, user, can } = useStore();
  const [period, setPeriod] = useState('live');
  const [cFrom, setCFrom] = useState('');
  const [cTo, setCTo] = useState('');
  const [party, setParty] = useState('');
  const [matTab, setMatTab] = useState('sales');
  const [viewId, setViewId] = useState(null); // truck opened from a list
  const [detail, setDetail] = useState(null); // { title, body }

  // The dashboard only shows what this user has access to: a truck is visible if they can open the page that handles it
  // at its current stage (released trucks → Gate-Out page), or they can see that subsystem's Advice list.
  const canSee = (sub, stage) => {
    if (can(sub, 'inventory', 'view')) return true;
    const m = stage === 'OUT' ? 'gateout' : moduleAt(stage, sub);
    return !!m && can(sub, m, 'view');
  };
  const visibleAll = state.advices.filter((a) => canSee(a.type, a.stage));
  const visibleSubs = SUBSYSTEMS.filter((s) => stagesFor(s.key).some((k) => canSee(s.key, k)));
  const byParty = (a) => !party || a.party === party;
  const adv = visibleAll.filter((a) => !a.arrivalRejected).filter(byParty); // live view: not cut by date
  const rejected = visibleAll.filter((a) => a.arrivalRejected).filter(byParty);

  const R = rangeOf(period, cFrom, cTo);
  const inR = (a, from, to) => { const d = dayOf(a.date); return (!from || d >= from) && (!to || d <= to); };
  const fadv = adv.filter((a) => inR(a, R.from, R.to));
  const parties = [...new Set(visibleAll.map((a) => a.party).filter(Boolean))].sort((x, y) => x.localeCompare(y));

  const isDone = (a) => a.stage === 'OUT';
  const qty = (a) => (isDone(a) ? loadedTotal(a) : plannedTotal(a));
  const sumQty = (list, type) => list.filter((a) => !type || a.type === type).reduce((t, a) => t + qty(a), 0);

  /* ── hero: material moved, chart, change against the period before ── */
  const total = sumQty(fadv);
  const prevTotal = R.prev ? sumQty(adv.filter((a) => inR(a, R.prev[0], R.prev[1]))) : 0;
  const change = prevTotal > 0 ? Math.round(((total - prevTotal) / prevTotal) * 100) : null;
  const series = R.buckets.map((b) => {
    const l = adv.filter((a) => inR(a, b.from, b.to));
    return { ...b, sales: sumQty(l, 'sales'), purchase: sumQty(l, 'purchase') };
  });
  const maxBar = Math.max(1, ...series.map((x) => Math.max(x.sales, x.purchase)));

  /* ── money: only when the Dashboard data carries it (Admin / Super Admin, after fix_page_access.sql) ── */
  const moneyReady = isAdminUser(user) && !adv.some((a) => a.billing && a.billing.total == null);
  const sold = fadv.filter((a) => a.type === 'sales' && a.billing && Number(a.billing.total) > 0);
  const recv = (a) => rnd((a.salesPay?.received ?? (a.salesPay?.payments || []).reduce((t, x) => t + Number(x.amount || 0) + Number(x.tds || 0), 0)) + advanceOf(a));
  const bought = fadv.filter((a) => a.type === 'purchase' && a.accounts && Number(a.accounts.amount) > 0);
  const invoiced = rnd(sold.reduce((t, a) => t + Number(a.billing.total), 0));
  const received = rnd(sold.reduce((t, a) => t + recv(a), 0));
  const toPay = rnd(bought.reduce((t, a) => t + Number(a.accounts.amount) - Number(a.accounts.paid || 0) - Number(a.accounts.advance || 0), 0));
  // transport (freight) payments still to be made to transporters: net amount of every purchase estimate with freight, not yet paid
  const transportDue = rnd(transportRowsOf(fadv).reduce((t, r) => t + r.due, 0));
  const stats = [
    { label: 'Invoiced (Sales)', value: inr(invoiced), tone: 'blue' },
    { label: 'Received', value: inr(received), note: invoiced > 0 ? `${Math.round((received / invoiced) * 100)}% of invoiced` : '', tone: 'green' },
    { label: 'To receive', value: inr(Math.max(0, invoiced - received)), tone: invoiced - received > 0.5 ? 'red' : 'green' },
    { label: 'To pay (Purchase)', value: inr(Math.max(0, toPay)), tone: toPay > 0.5 ? 'amber' : 'green' },
    { label: 'To pay (Transport)', value: inr(Math.max(0, transportDue)), note: 'freight net of advance & TDS', tone: transportDue > 0.5 ? 'amber' : 'green' },
  ];
  const salesBill = (a) => Number(a.billing?.total || 0);
  const buyBill = (a) => Number(a.accounts?.amount || 0);
  const buyPaid = (a) => Number(a.accounts?.paid || 0) + Number(a.accounts?.advance || 0);
  const partyRows = (list, billOf, paidOf) => {
    const m = new Map();
    list.forEach((a) => { const k = a.party || '—'; const cur = m.get(k) || { name: k, billed: 0, paid: 0 }; cur.billed += billOf(a); cur.paid += paidOf(a); m.set(k, cur); });
    return [...m.values()].map((x) => ({ ...x, billed: rnd(x.billed), paid: rnd(x.paid), pending: rnd(x.billed - x.paid) })).sort((x, y) => y.pending - x.pending || y.billed - x.billed).slice(0, 8);
  };
  // transporters: freight net amount (after advance & TDS), what is paid and what is still to be paid
  const transportRows = transportRowsOf(fadv);
  const transporters = [...new Set(transportRows.map((r) => r.transporter))].map((name) => {
    const rows = transportRows.filter((r) => r.transporter === name);
    return { name, net: sumOf(rows, 'net'), paid: sumOf(rows, 'paidAmt'), pending: sumOf(rows, 'due') };
  }).sort((x, y) => y.pending - x.pending);
  const { shown: shownTransporters, pager: transportPager } = usePaged(transporters);
  const salesParties = moneyReady ? partyRows(sold, salesBill, recv) : [];
  const buyParties = moneyReady ? partyRows(bought, buyBill, buyPaid) : [];
  const orderParty = (o) => (o.type === 'purchase' ? (o.vendor || o.po?.supplier || '') : o.party);

  // one party: every order with what was ordered / dispatched (received) and how much of it is billed, paid and still pending
  const openPartySummary = (type, name) => {
    const sales = type === 'sales';
    const billOf = sales ? salesBill : buyBill;
    const paidOf = sales ? recv : buyPaid;
    const got = sales ? 'Dispatched' : 'Received';
    const orders = (state.orders || []).filter((o) => o.type === type && orderParty(o) === name && !o.rejected).map((o) => orderStatus(o, state.advices));
    const byRef = new Map(orders.map((x) => [x.ref, { ...x, billed: 0, paid: 0, bills: [] }]));
    const loose = { ref: '', ordered: 0, done: 0, pending: 0, rate: 0, billed: 0, paid: 0, bills: [], loose: true };
    adv.filter((a) => a.type === type && a.party === name && billOf(a) > 0).forEach((a) => {
      const refs = refsOf(a);
      const shares = refs.length > 1 ? refs.map((r) => [r, linesFor(a, r).reduce((t, i) => t + Number(i.loadQty ?? i.planQty ?? 0), 0)]) : [[refs[0] || '', 1]];
      const sum = shares.reduce((t, [, q]) => t + q, 0) || 1;
      shares.forEach(([r, q]) => {
        const row = byRef.get(r) || loose;
        const f = q / sum;
        row.billed += billOf(a) * f; row.paid += paidOf(a) * f;
        row.bills.push({ a, ref: r, amt: billOf(a) * f, paid: paidOf(a) * f });
      });
    });
    const rows = [...byRef.values(), ...(loose.bills.length ? [loose] : [])];
    const tot = rows.reduce((t, x) => ({ value: t.value + (x.rate > 0 ? x.ordered * x.rate : 0), billed: t.billed + x.billed, paid: t.paid + x.paid }), { value: 0, billed: 0, paid: 0 });
    const bills = rows.flatMap((x) => x.bills);
    setDetail({
      title: `${name} · ${sales ? 'Sales' : 'Purchase'} summary`,
      body: (
        <>
          <div className="alert info">
            {orders.length} order(s){tot.value > 0 ? <> · Order value <b>{inr(tot.value)}</b></> : null} · {sales ? 'Invoiced' : 'Billed'} <b>{inr(tot.billed)}</b> · {sales ? 'Received' : 'Paid'} <b>{inr(tot.paid)}</b> · Pending <b>{inr(Math.max(0, tot.billed - tot.paid))}</b>
          </div>
          {rows.length === 0 ? <Empty text="No order or bill for this party yet." /> : (
            <table className="tbl">
              <thead><tr><th>Order</th><th>Ordered</th><th>{got}</th><th>Qty pending</th><th>Order value</th><th>{sales ? 'Invoiced' : 'Billed'}</th><th>{sales ? 'Received' : 'Paid'}</th><th>Payment pending</th></tr></thead>
              <tbody>
                {rows.map((x) => {
                  const due = rnd(x.billed - x.paid);
                  return (
                    <tr key={x.ref || 'none'}>
                      <td><b>{x.loose ? 'No order linked' : x.ref}</b>{!x.loose && x.date ? <div className="muted">{fmtDT(x.date).split(',')[0]}</div> : null}</td>
                      <td>{x.loose ? '—' : q3(x.ordered)}</td><td>{x.loose ? '—' : q3(x.done)}</td>
                      <td>{x.loose ? '—' : x.pending > 0 ? <span className="badge amber">{q3(x.pending)}</span> : <span className="badge green">Done</span>}</td>
                      <td>{x.rate > 0 ? inr(x.ordered * x.rate) : '—'}</td>
                      <td>{inr(x.billed)}</td><td>{inr(x.paid)}</td>
                      <td>{due > 0.5 ? <span className="badge red">{inr(due)}</span> : x.billed > 0 ? <span className="badge green">Clear</span> : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {bills.length > 0 && (
            <>
              <h4>{sales ? 'Invoices' : 'Supplier bills'}</h4>
              <table className="tbl">
                <thead><tr><th>Order</th><th>Advice</th><th>Truck</th><th>{sales ? 'Invoice' : 'Bill'}</th><th>Amount</th><th>{sales ? 'Received' : 'Paid'}</th><th>Balance</th></tr></thead>
                <tbody>
                  {bills.map((b, i) => (
                    <tr key={i}><td>{b.ref || '—'}</td><td><b>{b.a.no}</b></td><td><span className="truck sm">{b.a.transport?.vehicle}</span></td><td>{(sales ? b.a.billing?.invoiceNo : b.a.accounts?.billNo) || '—'}</td>
                      <td>{inr(b.amt)}</td><td>{inr(b.paid)}</td><td>{b.amt - b.paid > 0.5 ? <span className="badge red">{inr(b.amt - b.paid)}</span> : <span className="badge green">Clear</span>}</td></tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </>
      ),
    });
  };

  /* ── live plant ── */
  const insideNow = adv.filter((a) => INSIDE.includes(a.stage));
  const noAdvice = adv.filter((a) => a.arrival && !a.adviceDone && a.stage === 'CREATED');
  const waiting = adv.filter((a) => a.stage === 'CREATED' && !a.arrival);
  const late = adv.filter((a) => !isDone(a)).map((a) => ({ a, t: stepTat(a, state.settings, a.arrival && !a.adviceDone ? 'inventory' : moduleAt(a.stage, a.type)) })).filter((x) => x.t?.late);
  const diffs = adv.filter((a) => a.final?.extra).sort((x, y) => new Date(y.final.time) - new Date(x.final.time));
  const mtInside = insideNow.reduce((t, a) => t + plannedTotal(a), 0);
  const truckTable = (rows, cols) => (
    <table className="tbl"><thead><tr>{cols.map((c) => <th key={c[0]}>{c[0]}</th>)}</tr></thead><tbody>
      {rows.map((r) => <tr key={r.a.id} style={{ cursor: 'pointer' }} onClick={() => { setDetail(null); setViewId(r.a.id); }}>{cols.map((c) => <td key={c[0]}>{c[1](r)}</td>)}</tr>)}
    </tbody></table>
  );
  const truckCol = ['Truck', ({ a }) => <span className="truck sm">{a.transport?.vehicle}</span>];
  const partyCol = ['Party', ({ a }) => a.party || '—'];
  const lateBody = () => truckTable(late, [
    truckCol, partyCol, ['Waiting at', ({ a }) => (a.arrival && !a.adviceDone ? 'Advice' : stageLabel(a.stage, a.type))],
    ['Late by', ({ t }) => <span className="badge red">{t.lateMin ? minText(t.lateMin) : 'Late'}</span>],
  ]);
  const diffBody = () => <DifferenceTable rows={diffs} onOpen={(a) => { setDetail(null); setViewId(a.id); }} />;
  const listBody = (list) => truckTable(list.map((a) => ({ a })), [truckCol, partyCol, ['Arrived', ({ a }) => (a.arrival ? fmtDT(a.arrival.time) : '—')]]);
  const attention = [
    { label: 'Trucks late (TAT)', n: late.length, bad: true, open: () => setDetail({ title: 'Late trucks (TAT)', body: lateBody() }) },
    { label: 'Arrived – advice pending', n: noAdvice.length, bad: false, open: () => setDetail({ title: 'Arrived – advice pending', body: listBody(noAdvice) }) },
    { label: 'Weighment differences', n: diffs.length, bad: true, open: () => setDetail({ title: 'Weighment differences', body: diffBody() }) },
    { label: 'Arrivals rejected', n: rejected.length, bad: false, open: () => setDetail({ title: 'Arrivals rejected', body: listBody(rejected) }) },
  ];

  /* ── order progress (trucks done / all trucks) and pending orders ── */
  const progress = visibleSubs.map((s) => {
    const l = fadv.filter((a) => a.type === s.key);
    const d = l.filter(isDone).length;
    return { key: s.key, label: s.label, done: d, all: l.length, mt: sumQty(l.filter(isDone)), pct: l.length ? Math.round((d / l.length) * 100) : 0 };
  });
  const pend = moneyReady
    ? (state.orders || []).filter((o) => !o.rejected && !o.closed && (!party || (o.type === 'purchase' ? (o.vendor || o.po?.supplier || '') : o.party) === party))
      .map((o) => orderStatus(o, state.advices)).filter((x) => x.ordered > 0 && x.pending > 0).sort((x, y) => y.pending - x.pending).slice(0, 6)
    : [];
  const openOrder = (x) => setDetail({
    title: `${x.ref} – ${x.party || ''}`,
    body: (
      <>
        <div className="alert info">Ordered <b>{q3(x.ordered)}</b> · {x.sub === 'sales' ? 'Dispatched' : 'Received'} <b>{q3(x.done)}</b> · Pending <b>{q3(x.pending)}</b>{x.rate > 0 ? <> · Rate {inr(x.rate)}</> : null}</div>
        {x.lines.length === 0 ? <Empty text="No truck has taken / brought material of this order yet." /> : (
          <table className="tbl"><thead><tr><th>Advice</th><th>Truck</th><th>Date</th><th>Qty</th><th>Pending</th></tr></thead><tbody>
            {x.lines.map((l, i) => <tr key={i}><td><b>{l.no}</b></td><td><span className="truck sm">{l.vehicle}</span></td><td>{l.date ? fmtDT(l.date) : '—'}</td><td>{q3(l.qty)}</td><td>{q3(l.pendingAfter)}</td></tr>)}
          </tbody></table>
        )}
      </>
    ),
  });

  /* ── truck status + top materials ── */
  const waitN = fadv.filter((a) => a.stage === 'CREATED').length;
  const doneN = fadv.filter(isDone).length;
  const parts = [
    { label: 'Waiting', value: waitN, color: COLORS.wait },
    { label: 'Inside plant', value: fadv.length - waitN - doneN, color: COLORS.inside },
    { label: 'Complete', value: doneN, color: COLORS.done },
  ];
  const topMat = (() => {
    const m = new Map();
    fadv.filter((a) => a.type === matTab).forEach((a) => a.items.forEach((i) => {
      const key = baseName(i.desc);
      if (!key) return;
      const cur = m.get(key) || { name: key, qty: 0, trucks: new Set() };
      cur.qty += Number(i.loadQty ?? i.planQty ?? 0); cur.trucks.add(a.id);
      m.set(key, cur);
    }));
    return [...m.values()].sort((x, y) => y.qty - x.qty).slice(0, 6);
  })();
  const maxMat = Math.max(1, ...topMat.map((x) => x.qty));

  const viewing = viewId && state.advices.find((a) => a.id === viewId);
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  if (visibleSubs.length === 0) {
    return <div className="alert">You do not have access to any subsystem (Sales / Purchase) yet. Ask the admin to grant access in Profile → Permissions.</div>;
  }

  const PartyCard = ({ title, type, rows, tone }) => (
    <div className="card dx-card">
      <div className="card-title"><h3>{title}</h3><span className="muted">click a party for its orders</span></div>
      {rows.length === 0 ? <Empty text="Nothing billed yet." /> : (
        <table className="dx-ptbl">
          <thead><tr><th>Party</th><th>{type === 'sales' ? 'Received' : 'Paid'}</th><th>Pending</th></tr></thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.name} onClick={() => openPartySummary(type, x.name)} title="Click for the order summary">
                <td><i className={tone}>{(x.name || '?').trim().charAt(0).toUpperCase()}</i><span>{x.name}</span></td>
                <td className="g">{inr(x.paid)}</td>
                <td>{x.pending > 0.5 ? <b className={tone}>{inr(x.pending)}</b> : <span className="badge green">Clear</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );

  return (
    <div className="dx">
      {/* header: greeting + period + party */}
      <div className="dx-head">
        <div><h2>{greet}, {String(user?.name || '').split(' ')[0]}</h2><span className="muted">What is happening in the plant · {R.name}</span></div>
        <div className="dx-filters">
          <div className="dx-chips">{PRESETS.map(([k, l]) => <button key={k} type="button" className={period === k ? 'on' : ''} onClick={() => { setPeriod(k); if (k === 'custom' && !cFrom && !cTo) { setCFrom(ymd(addDays(new Date(), -29))); setCTo(ymd(new Date())); } }}>{l}</button>)}</div>
          {period === 'custom' && (
            <div className="dx-custom">
              <input type="date" aria-label="From date" value={cFrom} max={cTo || undefined} onChange={(e) => setCFrom(e.target.value)} />
              <span>to</span>
              <input type="date" aria-label="To date" value={cTo} min={cFrom || undefined} onChange={(e) => setCTo(e.target.value)} />
            </div>
          )}
          <Select value={party} onChange={(e) => setParty(e.target.value)}>
            <option value="">All parties</option>
            {parties.map((p) => <option key={p} value={p}>{p}</option>)}
          </Select>
        </div>
      </div>

      {/* row 1: big number + chart | money | plant right now */}
      <div className={`dx-row1${moneyReady ? ' money' : ''}`}>
        <div className="card dx-card dx-hero">
          <div className="dx-hero-top">
            <div>
              <b className="dx-big">{num(total)}<small> MT</small></b>
              <span className="muted">Material moved{change != null && <em className={change >= 0 ? 'up' : 'down'}>{change >= 0 ? '▲' : '▼'} {Math.abs(change)}% vs the period before</em>}</span>
            </div>
            <div className="dx-legend"><span><i className="g" />Sales</span><span><i className="a" />Purchase</span></div>
          </div>
          <div className="dx-bars" style={{ '--n': series.length }}>
            {series.map((x, i) => (
              <div key={i} className="dx-col" title={`${x.tip} · Sales ${num(x.sales)} MT · Purchase ${num(x.purchase)} MT`}>
                <div className="dx-pair"><i className="g" style={{ height: `${(x.sales / maxBar) * 100}%` }} /><i className="a" style={{ height: `${(x.purchase / maxBar) * 100}%` }} /></div>
                <small>{x.label}</small>
              </div>
            ))}
          </div>
        </div>

        {moneyReady && (
          <div className="card dx-card dx-money">
            {stats.map((x) => (
              <div key={x.label} className="dx-stat"><span className="muted">{x.label}</span><b className={x.tone}>{x.value}</b>{x.note && <small className="muted">{x.note}</small>}</div>
            ))}
          </div>
        )}

        <div className="card dx-card dx-now">
          <div className="card-title"><h3>Plant right now</h3></div>
          <b className="dx-big">{insideNow.length}<small> trucks inside</small></b>
          <span className="muted">{num(mtInside)} MT on the trucks</span>
          <ul className="dx-lines">
            <li><span>Waiting for arrival</span><b>{waiting.length}</b></li>
            <li><span>Advice pending</span><b>{noAdvice.length}</b></li>
            <li><span>Late (TAT)</span><b className={late.length ? 'bad' : ''}>{late.length}</b></li>
            <li><span>Done ({R.name})</span><b>{doneN}</b></li>
          </ul>
        </div>
      </div>

      {/* row 2: progress bars + attention */}
      <div className="dx-row2">
        <div className="card dx-card">
          <div className="card-title"><h3>Order completion</h3><span className="muted">trucks gate-out done / all trucks</span></div>
          {progress.map((p) => (
            <div key={p.key} className="dx-prog">
              <div><b>{p.label}</b><span>{p.done} of {p.all} · {num(p.mt)} MT done</span><em>{p.pct}%</em></div>
              <div className="dx-track"><i className={p.key === 'sales' ? 'g' : 'a'} style={{ width: `${Math.max(p.pct, p.all ? 2 : 0)}%` }} /></div>
            </div>
          ))}
        </div>
        <div className="card dx-card dx-tips">
          <div className="card-title"><h3>Needs your attention</h3></div>
          <ul>
            {attention.map((x) => (
              <li key={x.label} className={x.n && x.bad ? 'bad' : ''}>
                <span>{x.label}</span><b>{x.n}</b>
                <button type="button" className="btn sm" disabled={!x.n} onClick={x.open}>View</button>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* row 3: status donut | pending orders | top material */}
      <div className="dx-row3">
        <div className="card dx-card">
          <div className="card-title"><h3>Truck status</h3><span className="muted">{fadv.length} trucks</span></div>
          {fadv.length === 0 ? <Empty text="No trucks in this period." /> : (
            <div className="donut-wrap">
              <Donut parts={parts} total={fadv.length} centerLabel="trucks" />
              <ul className="legend">{parts.map((p) => <li key={p.label}><i style={{ background: p.color }} />{p.label}<b>{p.value} · {Math.round((p.value / fadv.length) * 100)}%</b></li>)}</ul>
            </div>
          )}
        </div>

        <div className="card dx-card">
          <div className="card-title"><h3>Pending orders</h3><span className="muted">ordered vs done</span></div>
          {!moneyReady ? <Empty text="Visible to the owner (Admin) only." /> : pend.length === 0 ? <Empty text="No order is pending." /> : (
            <ul className="dx-orders">
              {pend.map((x) => {
                const pct = Math.min(100, Math.round((x.done / x.ordered) * 100));
                return (
                  <li key={`${x.sub}${x.ref}`} onClick={() => openOrder(x)} title="Click for the trucks of this order">
                    <div><b>{x.party || x.ref}</b><small className="muted">{x.ref}</small><span>{q3(x.done)} / {q3(x.ordered)} · {pct}%</span></div>
                    <div className="dx-track"><i className={x.sub === 'sales' ? 'g' : 'a'} style={{ width: `${Math.max(pct, 2)}%` }} /></div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="card dx-card">
          <div className="card-title">
            <h3>Top material</h3>
            <div className="dx-chips sm">{[['sales', 'Sales'], ['purchase', 'Purchase']].map(([k, l]) => <button key={k} type="button" className={matTab === k ? 'on' : ''} onClick={() => setMatTab(k)}>{l}</button>)}</div>
          </div>
          {topMat.length === 0 ? <Empty text="No material in this period." /> : (
            <ol className="dx-mat">
              {topMat.map((x, i) => (
                <li key={x.name}><span className="rk">{i + 1}</span><div><b>{x.name}</b><small className="muted">{x.trucks.size} truck(s)</small><div className="dx-track"><i className={matTab === 'sales' ? 'g' : 'a'} style={{ width: `${Math.max(3, (x.qty / maxMat) * 100)}%` }} /></div></div><em>{num(x.qty)}</em></li>
              ))}
            </ol>
          )}
        </div>
      </div>

      {/* row 4: who owes */}
      <div className="dx-row2 eq">
        {moneyReady ? (
          <>
            <PartyCard title="Sales" type="sales" rows={salesParties} tone="red" />
            <PartyCard title="Purchase" type="purchase" rows={buyParties} tone="amber" />
          </>
        ) : (
          <div className="card dx-card dx-span2"><div className="card-title"><h3>Payments</h3></div><Empty text={isAdminUser(user) ? 'Run supabase/fix_page_access.sql once in the Supabase SQL Editor to see payments here.' : 'Visible to the owner (Admin) only.'} /></div>
        )}
        </div>

      {/* transporter payments: how much is still to be paid to each transporter */}
      {moneyReady && (
        <div className="card dx-card" style={{ marginBottom: 16 }}>
          <div className="card-title"><h3>Transporter payment</h3><span className="muted">freight net of advance &amp; TDS · to pay <b>{inr(transportDue)}</b></span></div>
          {transporters.length === 0 ? <Empty text="No transporter freight yet." /> : (
            <table className="dx-ptbl">
              <thead><tr><th>Transporter</th><th>Net amount</th><th>Paid</th><th>To pay</th></tr></thead>
              <tbody>
                {shownTransporters.map((x) => (
                  <tr key={x.name}>
                    <td><i className="amber">{(x.name || '?').trim().charAt(0).toUpperCase()}</i><span>{x.name}</span></td>
                    <td>{inr(x.net)}</td><td className="g">{inr(x.paid)}</td>
                    <td>{x.pending > 0.5 ? <b className="amber">{inr(x.pending)}</b> : <span className="badge green">Clear</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {transportPager}
        </div>
      )}

      {/* row 5: pipelines */}
      <div className="dx-pipes">
        {visibleSubs.map((s) => <Pipeline key={s.key} sub={s} list={adv.filter((a) => a.type === s.key)} can={can} canSee={canSee} />)}
      </div>

      {detail && <Modal title={detail.title} wide onClose={() => setDetail(null)}>{detail.body}</Modal>}
      {viewing && <Modal title={`${viewing.no} – ${viewing.transport?.vehicle || ''}`} wide onClose={() => setViewId(null)}><AdviceSummary a={viewing} /></Modal>}
    </div>
  );
}
