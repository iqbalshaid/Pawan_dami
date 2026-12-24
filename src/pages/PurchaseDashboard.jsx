import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../store.jsx';
import { poProgress, slugOf } from '../data.js';
import { Empty, PageHead } from '../components/ui.jsx';
import Ico from '../components/Icon.jsx';
import Select from '../components/Select.jsx';

const num = (v) => Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const inr0 = (v) => '₹ ' + Math.round(Number(v) || 0).toLocaleString('en-IN');
const dayOf = (iso) => (iso ? String(iso).slice(0, 10) : '');
const today = () => new Date().toLocaleDateString('en-CA');
const MONTH = (d) => new Date(d).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
const qtyOf = (o) => o.items.reduce((s, i) => s + (Number(i.qty) || 0), 0);
// PO rate is one rate for the order; an indent line may carry its own rate
const valueOf = (o) => o.items.reduce((s, i) => s + (Number(i.qty) || 0) * (Number(o.po?.rate) || Number(i.rate) || 0), 0);
const supplierOf = (o) => o.po?.supplier || o.approval?.vendor || '';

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
 * Purchase → Dashboard. Purchase Indents and what happened to them (approval → PO → unloading advice → material received),
 * filtered by indent date and supplier. Received = quantity of the GRN (Material Receipt).
 */
export default function PurchaseDashboard() {
  const { state } = useStore();
  const nav = useNavigate();
  const go = (to) => ({ role: 'button', tabIndex: 0, title: 'Open', onClick: () => nav(to), onKeyDown: (e) => { if (e.key === 'Enter') nav(to); } });
  const page = (k) => `/purchase/${slugOf('purchase', k)}`;
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [supplier, setSupplier] = useState('');
  const all = (state.orders || []).filter((o) => o.type === 'purchase');
  const advices = state.advices || [];
  const suppliers = [...new Set(all.map(supplierOf).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const indents = all.filter((o) => {
    const d = dayOf(o.date);
    return (!from || d >= from) && (!to || d <= to) && (!supplier || supplierOf(o) === supplier);
  });
  const pending = indents.filter((o) => o.status === 'pending');
  const rejected = indents.filter((o) => o.status === 'rejected');
  const awaitingPo = indents.filter((o) => o.status === 'approved');
  const pos = indents.filter((o) => o.status === 'po' && o.po);
  const prog = new Map(pos.map((o) => [o.id, poProgress(o, advices)]));
  const poValue = pos.reduce((s, o) => s + valueOf(o), 0);
  const advCount = pos.reduce((s, o) => s + prog.get(o.id).advices.length, 0);
  const ordered = pos.reduce((s, o) => s + prog.get(o.id).ordered, 0);
  const planned = pos.reduce((s, o) => s + prog.get(o.id).planned, 0);
  const received = pos.reduce((s, o) => s + prog.get(o.id).received, 0);
  const trucksIn = pos.reduce((s, o) => s + prog.get(o.id).advices.filter((a) => a.grn).length, 0);
  const left = Math.max(0, ordered - received);

  const cards = [
    { to: page('order'), label: 'Total Purchase Indents', value: indents.length, note: `${num(indents.reduce((s, o) => s + qtyOf(o), 0))} requested`, tone: 'blue', icon: 'indent' },
    { to: page('orderapproval'), label: 'Pending Approval', value: pending.length, note: `${rejected.length} rejected`, tone: 'amber', icon: 'indentapproval' },
    { to: page('po'), label: 'Approved · PO Pending', value: awaitingPo.length, note: 'waiting for a Purchase Order', tone: 'amber', icon: 'po' },
    { to: page('po'), label: 'Purchase Orders', value: pos.length, note: `${inr0(poValue)} · ${num(ordered)} ordered`, tone: 'green', icon: 'po' },
    { to: page('inventory'), label: 'Unloading Advices', value: advCount, note: `${num(planned)} planned`, tone: 'blue', icon: 'inventory' },
    { to: page('grn'), label: 'Material Received', value: num(received), note: `${trucksIn} truck(s) · GRN done`, tone: 'green', icon: 'grn' },
    { to: page('inventory'), label: 'Pending to Receive', value: num(left), note: ordered ? `${Math.round((received / ordered) * 100)}% of ordered received` : '—', tone: 'red', icon: 'loading' },
  ];

  // top 10 materials (product + size) by ordered quantity on Purchase Orders
  const mats = new Map();
  pos.forEach((o) => o.items.forEach((i) => {
    const key = `${i.desc} ${i.size}`.trim();
    if (!key) return;
    const cur = mats.get(key) || { key, name: i.desc, size: i.size, qty: 0, value: 0 };
    cur.qty += Number(i.qty) || 0; cur.value += (Number(i.qty) || 0) * (Number(o.po?.rate) || Number(i.rate) || 0);
    mats.set(key, cur);
  }));
  const topMat = [...mats.values()].sort((a, b) => b.qty - a.qty).slice(0, 10)
    .map((m) => ({ key: m.key, name: m.name, sub: m.size || '—', value: m.qty, text: num(m.qty) }));

  // top 10 suppliers by PO value
  const sup = new Map();
  pos.forEach((o) => {
    const name = supplierOf(o) || '—';
    const cur = sup.get(name) || { key: name, name, orders: 0, value: 0 };
    cur.orders += 1; cur.value += valueOf(o);
    sup.set(name, cur);
  });
  const topSup = [...sup.values()].sort((a, b) => b.value - a.value).slice(0, 10)
    .map((c) => ({ key: c.key, name: c.name, sub: `${c.orders} PO(s)`, value: c.value, text: inr0(c.value) }));

  // where the indents / POs stand
  const stand = [
    ['Pending approval', pending.length, 'amber'], ['Rejected', rejected.length, 'red'], ['Approved · PO pending', awaitingPo.length, 'blue'],
    ...['Open', 'Partly Planned', 'Fully Planned', 'Partly Received', 'Completed'].map((s) => [`PO ${s}`, pos.filter((o) => prog.get(o.id).status === s).length, s === 'Completed' ? 'green' : 'blue']),
  ];
  const standMax = Math.max(1, ...stand.map((x) => x[1]));

  // last 6 months of PO value
  const months = [];
  for (let k = 5; k >= 0; k--) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - k); months.push({ key: d.toLocaleDateString('en-CA').slice(0, 7), label: MONTH(d), value: 0 }); }
  pos.forEach((o) => { const m = months.find((x) => x.key === dayOf(o.po?.time || o.date).slice(0, 7)); if (m) m.value += valueOf(o); });
  const monthMax = Math.max(1, ...months.map((m) => m.value));

  const preset = (k) => {
    const d = new Date();
    if (k === 'today') { setFrom(today()); setTo(today()); }
    else if (k === 'month') { setFrom(new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString('en-CA')); setTo(today()); }
    else if (k === 'year') { setFrom(new Date(d.getFullYear(), 0, 1).toLocaleDateString('en-CA')); setTo(today()); }
    else { setFrom(''); setTo(''); setSupplier(''); }
  };

  return (
    <>
      <PageHead title="Purchase · Dashboard" sub="Purchase Indents and their progress from approval to Purchase Order and material received. Filter by indent date and supplier." />

      <div className="card sc-filter">
        <label className="field"><span>From date</span><input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field"><span>To date</span><input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="field"><span>Supplier</span>
          <Select value={supplier} onChange={(e) => setSupplier(e.target.value)}>
            <option value="">All suppliers</option>
            {suppliers.map((p) => <option key={p} value={p}>{p}</option>)}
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
          <div className="inv-head"><h3>Top 10 purchase material</h3><span className="muted">by ordered quantity (Purchase Orders)</span></div>
          {topMat.length === 0 ? <Empty text="No material in this period." /> : <Ranked rows={topMat} tone="green" />}
        </div>
        <div className="card">
          <div className="inv-head"><h3>Top 10 suppliers</h3><span className="muted">by PO value</span></div>
          {topSup.length === 0 ? <Empty text="No purchase orders in this period." /> : <Ranked rows={topSup} tone="blue" />}
        </div>
      </div>

      <div className="inv-two sc-two">
        <div className="card">
          <div className="inv-head"><h3>Where the indents stand</h3><span className="muted">{indents.length} indent(s)</span></div>
          {indents.length === 0 ? <Empty text="No indents in this period." /> : (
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
          <div className="inv-head"><h3>Purchase trend</h3><span className="muted">PO value, last 6 months</span></div>
          <div className="inv-chart">
            {months.map((m) => (
              <div key={m.key} className="col" title={`${m.label}: ${inr0(m.value)}`}>
                <div className="bars"><i className="cur" style={{ height: `${m.value ? Math.max(2, (m.value / monthMax) * 100) : 0}%`, width: '55%', maxWidth: 38 }} /></div>
                <small>{m.label}</small>
              </div>
            ))}
          </div>
          <div className="inv-legend"><span><i className="cur" />PO value</span></div>
        </div>
      </div>
    </>
  );
}
