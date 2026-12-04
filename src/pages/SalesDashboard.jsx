import React, { useState } from 'react';
import { useStore } from '../store.jsx';
import { orderProgress, soApproved } from '../data.js';
import { Empty, PageHead } from '../components/ui.jsx';
import Ico from '../components/Icon.jsx';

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
  const { state } = useStore();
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

  const cards = [
    { label: 'Total Sales Orders', value: orders.length, note: `${inr0(totalValue)} order value`, tone: 'blue', icon: 'order' },
    { label: 'Pending Approval', value: pending.length, note: `${rejected.length} rejected`, tone: 'amber', icon: 'orderapproval' },
    { label: 'Approved Orders', value: approved.length, note: `${inr0(approvedValue)} · ${num(ordered)}`, tone: 'green', icon: 'clearance' },
    { label: 'Loading Advices', value: advCount, note: `${num(planned)} planned`, tone: 'blue', icon: 'inventory' },
    { label: 'Dispatched', value: `${num(dispatched)}`, note: `${trucksOut} truck(s) gone out`, tone: 'green', icon: 'gateout' },
    { label: 'Pending to Dispatch', value: `${num(left)}`, note: ordered ? `${Math.round((dispatched / ordered) * 100)}% of ordered dispatched` : '—', tone: 'red', icon: 'loading' },
  ];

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
          <select value={party} onChange={(e) => setParty(e.target.value)}>
            <option value="">All customers</option>
            {customers.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <div className="sc-presets">
          {[['today', 'Today'], ['month', 'This month'], ['year', 'This year'], ['all', 'Reset']].map(([k, l]) => <button type="button" key={k} className="btn sm" onClick={() => preset(k)}>{l}</button>)}
        </div>
      </div>

      <div className="inv-kpis sc-grid">
        {cards.map((c) => (
          <div key={c.label} className={`inv-kpi ${c.tone}`}>
            <div><span>{c.label}</span><b>{c.value}</b><em>{c.note}</em></div>
            <i><Ico name={c.icon} /></i>
          </div>
        ))}
      </div>

      <div className="inv-two sc-two">
        <div className="card">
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
