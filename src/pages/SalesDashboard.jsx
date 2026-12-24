import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../store.jsx';
import { orderProgress, slugOf, soApproved } from '../data.js';
import { advanceOf, AdviceSummary, Empty, Modal, PageHead } from '../components/ui.jsx';
import Ico from '../components/Icon.jsx';
import { SalesPaymentForm, SalesPaymentHistory } from './Stages.jsx';
import Select from '../components/Select.jsx';

const num = (v) => Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const inr0 = (v) => '₹ ' + Math.round(Number(v) || 0).toLocaleString('en-IN');
const dayOf = (iso) => (iso ? String(iso).slice(0, 10) : '');
const today = () => new Date().toLocaleDateString('en-CA');
const valueOf = (o) => o.items.reduce((s, i) => s + (Number(i.qty) || 0) * (Number(i.rate) || 0), 0);
const MONTH = (d) => new Date(d).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });

/** Horizontal ranked bars: rows = [{ key, name, sub, value, text }] */
function Ranked({ rows, tone }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ol className="inv-top">
      {rows.map((r, i) => (
        <li key={r.key}>
          <span className="rk">{i + 1}</span>
          <div className="nm"><b>{r.name}</b><small>{r.sub}</small></div>
          <div className="bar"><i className={tone} style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} /></div>
          <span className="vl">{r.text}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * Sales → Dashboard. Sales Orders and what happened to them (advice → dispatch), filtered by order date and customer.
 * Dispatched = trucks that have gone out (Gate-Out done), counted as billed quantity.
 */
export default function SalesDashboard() {
  const { state, can } = useStore();
  const nav = useNavigate();
  const go = (to) => ({ role: 'button', tabIndex: 0, title: 'Open', onClick: () => nav(to), onKeyDown: (e) => { if (e.key === 'Enter') nav(to); } });
  const page = (k) => `/sales/${slugOf('sales', k)}`;
  const [openId, setOpenId] = useState(null); // unpaid invoice opened from the dashboard
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [party, setParty] = useState('');
  const all = (state.orders || []).filter((o) => o.type === 'sales');
  const advices = state.advices || [];
  const customers = [...new Set(all.map((o) => o.party).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const orders = all.filter((o) => {
    const d = dayOf(o.date);
    return (!from || d >= from) && (!to || d <= to) && (!party || o.party === party);
  });
  const prog = new Map(orders.map((o) => [o.id, orderProgress(o, advices)]));
  const approved = orders.filter(soApproved);
  const pending = orders.filter((o) => o.status === 'pending');
  const rejected = orders.filter((o) => o.status === 'rejected');
  const totalValue = orders.reduce((s, o) => s + valueOf(o), 0);
  const approvedValue = approved.reduce((s, o) => s + valueOf(o), 0);
  const advCount = approved.reduce((s, o) => s + prog.get(o.id).advices.length, 0);
  const planned = approved.reduce((s, o) => s + prog.get(o.id).planned, 0);
  const ordered = approved.reduce((s, o) => s + prog.get(o.id).ordered, 0);
  const dispatched = approved.reduce((s, o) => s + prog.get(o.id).dispatched, 0);
  const trucksOut = approved.reduce((s, o) => s + prog.get(o.id).advices.filter((a) => a.gateOut).length, 0);
  const left = Math.max(0, ordered - dispatched);

  // Payments against tax invoices (Invoice & Document Verification → Unpaid / Part Paid), filtered by invoice date and customer
  const invoices = advices.filter((a) => a.type === 'sales' && Number(a.billing?.total) > 0).filter((a) => {
    const d = dayOf(a.billing.time);
    return (!from || d >= from) && (!to || d <= to) && (!party || a.party === party);
  });
  const recOf = (a) => (a.salesPay?.payments || []).reduce((s, p) => s + ((Number(p.amount) || 0) + (Number(p.tds) || 0)), 0) + advanceOf(a);
  const dueOf = (a) => Math.max(0, Number(a.billing.total) - recOf(a));
  const invoiced = invoices.reduce((s, a) => s + Number(a.billing.total), 0);
  const received = invoices.reduce((s, a) => s + recOf(a), 0);
  const unpaid = invoices.reduce((s, a) => s + dueOf(a), 0);
  const dueInv = invoices.filter((a) => dueOf(a) > 0.009);
  const partInv = dueInv.filter((a) => recOf(a) > 0);

  const cards = [
    { to: page('order'), label: 'Total Sales Orders', value: orders.length, note: `${inr0(totalValue)} order value`, tone: 'blue', icon: 'order' },
    { to: page('orderapproval'), label: 'Pending Approval', value: pending.length, note: `${rejected.length} rejected`, tone: 'amber', icon: 'orderapproval' },
    { to: page('orderapproval'), label: 'Approved Orders', value: approved.length, note: `${inr0(approvedValue)} · ${num(ordered)}`, tone: 'green', icon: 'clearance' },
    { to: page('inventory'), label: 'Loading Advices', value: advCount, note: `${num(planned)} planned`, tone: 'blue', icon: 'inventory' },
    { to: page('gateout'), label: 'Dispatched', value: `${num(dispatched)}`, note: `${trucksOut} truck(s) gone out`, tone: 'green', icon: 'gateout' },
    { to: page('order'), label: 'Pending to Dispatch', value: `${num(left)}`, note: ordered ? `${Math.round((dispatched / ordered) * 100)}% of ordered dispatched` : '—', tone: 'red', icon: 'loading' },
    { to: page('billing'), label: 'Invoiced Value', value: inr0(invoiced), note: `${invoices.length} invoice(s)`, tone: 'blue', icon: 'billing' },
    { to: page('billing'), label: 'Payment Received', value: inr0(received), note: invoiced ? `${Math.round((received / invoiced) * 100)}% of invoiced value` : '—', tone: 'green', icon: 'accounts' },
    { to: page('billing'), label: 'Unpaid Payment', value: inr0(unpaid), note: `${dueInv.length} invoice(s) due · ${partInv.length} part paid`, tone: 'red', icon: 'accounts' },
  ];

  // customers with the most money still to receive
  const dues = new Map();
  dueInv.forEach((a) => {
    const cur = dues.get(a.party) || { key: a.party, name: a.party, n: 0, value: 0 };
    cur.n += 1; cur.value += dueOf(a);
    dues.set(a.party, cur);
  });
  const topDue = [...dues.values()].sort((a, b) => b.value - a.value).slice(0, 10)
    .map((c) => ({ key: c.key, name: c.name, sub: `${c.n} invoice(s) due`, value: c.value, text: inr0(c.value) }));
  // oldest unpaid invoices first
  const oldDue = [...dueInv].sort((a, b) => String(a.billing.time).localeCompare(String(b.billing.time))).slice(0, 10);

  // top 10 materials (product + size) by ordered quantity
  const mats = new Map();
  approved.forEach((o) => o.items.forEach((i) => {
    const key = `${i.desc} ${i.size}`.trim();
    if (!key) return;
    const cur = mats.get(key) || { key, name: i.desc, size: i.size, qty: 0, value: 0 };
    cur.qty += Number(i.qty) || 0; cur.value += (Number(i.qty) || 0) * (Number(i.rate) || 0);
    mats.set(key, cur);
  }));
  const topMat = [...mats.values()].sort((a, b) => b.qty - a.qty).slice(0, 10)
    .map((m) => ({ key: m.key, name: m.name, sub: `${m.size || '—'} · ${inr0(m.value)}`, value: m.qty, text: `${num(m.qty)}` }));

  // top 10 customers by order value
  const cust = new Map();
  orders.forEach((o) => {
    const cur = cust.get(o.party) || { key: o.party, name: o.party, orders: 0, value: 0 };
    cur.orders += 1; cur.value += valueOf(o);
    cust.set(o.party, cur);
  });
  const topCust = [...cust.values()].sort((a, b) => b.value - a.value).slice(0, 10)
    .map((c) => ({ key: c.key, name: c.name, sub: `${c.orders} order(s)`, value: c.value, text: inr0(c.value) }));

  // where the orders stand
  const stand = [
    ['Pending approval', pending.length, 'amber'], ['Rejected', rejected.length, 'red'],
    ...['Open', 'Partly Planned', 'Fully Planned', 'Partly Dispatched', 'Completed'].map((s) => [s, approved.filter((o) => prog.get(o.id).status === s).length, s === 'Completed' ? 'green' : 'blue']),
  ];
  const standMax = Math.max(1, ...stand.map((x) => x[1]));

  // last 6 months of order value
  const months = [];
  for (let k = 5; k >= 0; k--) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - k); months.push({ key: d.toLocaleDateString('en-CA').slice(0, 7), label: MONTH(d), value: 0 }); }
  orders.forEach((o) => { const m = months.find((x) => x.key === dayOf(o.date).slice(0, 7)); if (m) m.value += valueOf(o); });
  const monthMax = Math.max(1, ...months.map((m) => m.value));

  const preset = (k) => {
    const d = new Date();
    if (k === 'today') { setFrom(today()); setTo(today()); }
    else if (k === 'month') { setFrom(new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString('en-CA')); setTo(today()); }
    else if (k === 'year') { setFrom(new Date(d.getFullYear(), 0, 1).toLocaleDateString('en-CA')); setTo(today()); }
    else { setFrom(''); setTo(''); setParty(''); }
  };

  return (
    <>
      <PageHead title="Sales · Dashboard" sub="Sales Orders and their progress from advice to dispatch. Filter by order date and customer." />

      <div className="card sc-filter">
        <label className="field"><span>From date</span><input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field"><span>To date</span><input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="field"><span>Customer</span>
          <Select value={party} onChange={(e) => setParty(e.target.value)}>
            <option value="">All customers</option>
            {customers.map((p) => <option key={p} value={p}>{p}</option>)}
          </Select>
        </label>
        <div className="sc-presets">
          {[['today', 'Today'], ['month', 'This month'], ['year', 'This year'], ['all', 'Reset']].map(([k, l]) => <button type="button" key={k} className="btn sm" onClick={() => preset(k)}>{l}</button>)}
        </div>
      </div>

      <div className="inv-kpis sc-grid">
        {cards.map((c) => (
          <div key={c.label} className={`inv-kpi ${c.tone}`} {...go(c.to)}>
            <div><span>{c.label}</span><b>{c.value}</b><em>{c.note}</em></div>
            <i><Ico name={c.icon} /></i>
          </div>
        ))}
      </div>

      <div className="inv-two sc-two">
        <div className="card">
          <div className="inv-head"><h3>Unpaid payment by customer</h3><span className="muted">{inr0(unpaid)} to receive</span></div>
          {topDue.length === 0 ? <Empty text="No unpaid invoices in this period." /> : <Ranked rows={topDue} tone="red" />}
        </div>
        <div className="card">
          <div className="inv-head"><h3>Oldest unpaid invoices</h3><span className="muted">{dueInv.length} due</span></div>
          {oldDue.length === 0 ? <Empty text="No unpaid invoices in this period." /> : (
            <table className="tbl mini">
              <thead><tr><th>Invoice</th><th>Customer</th><th>Date</th><th>Unpaid</th></tr></thead>
              <tbody>
                {oldDue.map((a) => (
                  <tr key={a.id} className="row-link" tabIndex={0} title="Open – see payments / record a payment"
                    onClick={() => setOpenId(a.id)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setOpenId(a.id))}>
                    <td><b className="link-txt">{a.billing.invoiceNo || a.no}</b>{recOf(a) > 0 && <div className="muted">Part paid</div>}</td>
                    <td>{a.party}</td>
                    <td>{new Date(a.billing.time).toLocaleDateString('en-IN')}</td>
                    <td className="tone-amber"><b>{inr0(dueOf(a))}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="inv-two sc-two">
        <div className="card">
          {(() => {
            const a = openId && advices.find((x) => x.id === openId);
            if (!a) return null;
            const close = () => setOpenId(null);
            return (
              <Modal title={`Payment – Invoice ${a.billing?.invoiceNo || a.no}`} wide onClose={close}>
                <AdviceSummary a={a} hideItems />
                {can('sales', 'billing', 'action')
                  ? <div className="action-box"><SalesPaymentForm a={a} sub="sales" done={close} /></div>
                  : <SalesPaymentHistory a={a} />}
              </Modal>
            );
          })()}
          <div className="inv-head"><h3>Top 10 sales material</h3><span className="muted">by ordered quantity (approved orders)</span></div>
          {topMat.length === 0 ? <Empty text="No material in this period." /> : <Ranked rows={topMat} tone="green" />}
        </div>
        <div className="card">
          <div className="inv-head"><h3>Top 10 customers</h3><span className="muted">by order value</span></div>
          {topCust.length === 0 ? <Empty text="No orders in this period." /> : <Ranked rows={topCust} tone="blue" />}
        </div>
      </div>

      <div className="inv-two sc-two">
        <div className="card">
          <div className="inv-head"><h3>Where the orders stand</h3><span className="muted">{orders.length} order(s)</span></div>
          {orders.length === 0 ? <Empty text="No orders in this period." /> : (
            <ol className="inv-top">
              {stand.map(([label, n, tone]) => (
                <li key={label}>
                  <span className="rk">{n}</span>
                  <div className="nm"><b>{label}</b></div>
                  <div className="bar"><i className={tone} style={{ width: `${n ? Math.max(2, (n / standMax) * 100) : 0}%` }} /></div>
                  <span className="vl">{n}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <div className="card">
          <div className="inv-head"><h3>Sales trend</h3><span className="muted">order value, last 6 months</span></div>
          <div className="inv-chart">
            {months.map((m) => (
              <div key={m.key} className="col" title={`${m.label}: ${inr0(m.value)}`}>
                <div className="bars"><i className="cur" style={{ height: `${m.value ? Math.max(2, (m.value / monthMax) * 100) : 0}%`, width: '55%', maxWidth: 38 }} /></div>
                <small>{m.label}</small>
              </div>
            ))}
          </div>
          <div className="inv-legend"><span><i className="cur" />Order value</span></div>
        </div>
      </div>
    </>
  );
}
