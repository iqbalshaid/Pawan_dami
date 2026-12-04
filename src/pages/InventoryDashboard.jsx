import React, { useState } from 'react';
import { useStore } from '../store.jsx';
import { stockOf } from '../data.js';
import { Empty, PageHead } from '../components/ui.jsx';
import Ico from '../components/Icon.jsx';
import { BANDS, bandOf } from './Stock.jsx';

const n = (v) => Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const inr0 = (v) => '₹ ' + Math.round(Number(v) || 0).toLocaleString('en-IN');

/** One KPI card with a coloured top edge. */
function Card({ label, value, note, tone, icon }) {
  return (
    <div className={`inv-kpi ${tone}`}>
      <div><span>{label}</span><b>{value}</b>{note && <em>{note}</em>}</div>
      <i><Ico name={icon} /></i>
    </div>
  );
}

/**
 * Inventory System → Dashboard. Raw Materials (products we buy) / Finished Goods (products we sell):
 * totals, stock value, critical items, in / out, top-5 insights, stock vs max chart and the re-order alert.
 */
export default function InventoryDashboard() {
  const { state } = useStore();
  const [kind, setKind] = useState('purchase');
  const [insight, setInsight] = useState('best');
  const purchase = kind === 'purchase';
  const moves = state.stockAdvices || [];
  const items = (state.items || [])
    .filter((x) => x.active && x.kind !== 'service' && x.use === kind)
    .map((x) => { const s = stockOf(x, moves); return { ...x, s, band: bandOf(s.inStock, x.maxStock), value: Math.max(0, s.inStock) * (Number(x.rate) || 0) }; });

  const totalStock = items.reduce((t, x) => t + Math.max(0, x.s.inStock), 0);
  const totalValue = items.reduce((t, x) => t + x.value, 0);
  const critical = items.filter((x) => x.band === 'low');
  const excess = items.filter((x) => x.band === 'excess');
  const totalIn = items.reduce((t, x) => t + x.s.received, 0);
  const totalOut = items.reduce((t, x) => t + x.s.dispatched, 0);
  const avgStock = items.length ? totalStock / items.length : 0;
  const rated = items.filter((x) => Number(x.rate) > 0);
  const avgRate = rated.length ? rated.reduce((t, x) => t + Number(x.rate), 0) / rated.length : 0;
  const ratio = items.length ? Math.round((critical.length / items.length) * 100) : 0;

  const top = {
    best: [...items].sort((a, b) => b.s.inStock - a.s.inStock),
    worst: [...items].sort((a, b) => a.s.available - b.s.available),
    value: [...items].sort((a, b) => b.value - a.value),
  }[insight].slice(0, 5);
  const topNum = (x) => (insight === 'value' ? x.value : insight === 'worst' ? x.s.available : x.s.inStock);
  const topMax = Math.max(1, ...top.map((x) => Math.abs(topNum(x))));
  const shortage = items.filter((x) => x.s.status !== 'OK');

  const chart = [...items].filter((x) => x.maxStock > 0 || x.s.inStock > 0).slice(0, 10);
  const chartMax = Math.max(1, ...chart.map((x) => Math.max(x.s.inStock, Number(x.maxStock) || 0)));

  return (
    <>
      <PageHead title="Dashboard" sub="Overview of stock – worked out from Master → Products and the trucks (GRN received, Gate-Out dispatched)." />

      <div className="inv-tabs">
        <button type="button" className={purchase ? 'on' : ''} onClick={() => setKind('purchase')}><Ico name="rawmat" />Raw Materials</button>
        <button type="button" className={!purchase ? 'on' : ''} onClick={() => setKind('sales')}><Ico name="finished" />Finished Goods</button>
      </div>

      <div className="inv-kpis">
        <Card tone="blue" icon="stock" label={purchase ? 'Total raw stock' : 'Total finished stock'} value={`${n(totalStock)} units`} note={`${items.length} SKU(s)`} />
        <Card tone="green" icon="billing" label="Stock value" value={inr0(totalValue)} note="in stock × product price" />
        <Card tone="red" icon="clearance" label="Critical (below 33%)" value={critical.length} note={`${excess.length} excess item(s)`} />
        <Card tone="amber" icon="gateout" label="Total in / out" value={`${n(totalIn)} / ${n(totalOut)}`} note="received / dispatched (trucks)" />
      </div>

      <div className="inv-two">
        <div className="card">
          <div className="inv-head">
            <h3>Top 5 stock performance insights</h3>
            <div className="inv-seg">
              {[['best', 'Best Stocks'], ['worst', 'Worst / Shortages'], ['value', 'Valuation']].map(([k, l]) => (
                <button type="button" key={k} className={insight === k ? 'on' : ''} onClick={() => setInsight(k)}>{l}</button>
              ))}
            </div>
          </div>
          {top.length === 0 ? <Empty text="No items to show." /> : (
            <ol className="inv-top">
              {top.map((x, i) => (
                <li key={x.id}>
                  <span className="rk">{i + 1}</span>
                  <div className="nm"><b>{x.name}</b><small>{x.size || x.code}</small></div>
                  <div className="bar"><i style={{ width: `${Math.max(2, (Math.abs(topNum(x)) / topMax) * 100)}%` }} className={topNum(x) <= 0 ? 'neg' : ''} /></div>
                  <span className="vl">{insight === 'value' ? inr0(x.value) : `${n(topNum(x))} ${x.uom || ''}`}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <div className="card">
          <div className="inv-head"><h3>Overall averages</h3></div>
          <div className="inv-avg"><span>Avg stock / item</span><b>{n(avgStock)} units</b></div>
          <div className="inv-avg"><span>Avg unit rate</span><b>{inr0(avgRate)}</b></div>
          <div className="inv-avg"><span>Critical ratio</span><b>{ratio}%</b></div>
          <div className="inv-bandmini">
            {BANDS.map((b) => <span key={b.key} className={`badge ${b.tone}`}>{b.label.replace(' Stock', '')} {items.filter((x) => x.band === b.key).length}</span>)}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="inv-head"><h3>Current stock vs max level</h3></div>
        {chart.length === 0 ? <Empty text="Set a Max Level on the products (Master → Products) to see this chart." /> : (
          <>
            <div className="inv-chart">
              {chart.map((x) => (
                <div key={x.id} className="col" title={`${x.name}: stock ${n(x.s.inStock)}${x.maxStock ? `, max ${n(x.maxStock)}` : ''}`}>
                  <div className="bars">
                    <i className="cur" style={{ height: `${Math.max(1, (Math.max(0, x.s.inStock) / chartMax) * 100)}%` }} />
                    <i className="mx" style={{ height: `${((Number(x.maxStock) || 0) / chartMax) * 100}%` }} />
                  </div>
                  <small>{x.name.length > 12 ? `${x.name.slice(0, 11)}…` : x.name}</small>
                </div>
              ))}
            </div>
            <div className="inv-legend"><span><i className="cur" />Current stock</span><span><i className="mx" />Max level</span></div>
          </>
        )}
      </div>

      <div className="card">
        <div className="inv-head"><h3><Ico name="clearance" /> {purchase ? 'Re-order alert' : 'Low stock alert'}</h3></div>
        {shortage.length === 0 ? <Empty text="Nothing needs attention – all stock is OK." /> : (
          <table className="tbl">
            <thead><tr><th>Item</th><th>In Stock</th><th>Available</th><th>Safety Stock</th>{purchase ? <><th>In Transit</th><th>Suggested Purchase</th></> : <th>Reserved</th>}<th>Status</th></tr></thead>
            <tbody>
              {shortage.slice(0, 15).map((x) => (
                <tr key={x.id}>
                  <td><b>{x.name}</b><div className="muted">{x.size || x.code}</div></td>
                  <td>{n(x.s.inStock)}</td>
                  <td className={x.s.available <= 0 ? 'tone-red' : ''}><b>{n(x.s.available)}</b></td>
                  <td>{x.minStock ? n(x.minStock) : '—'}</td>
                  {purchase ? <><td>{n(x.s.incoming)}</td><td>{x.s.toBuy ? <b>{n(x.s.toBuy)} {x.uom}</b> : '—'}</td></> : <td>{n(x.s.reserved)}</td>}
                  <td><span className="badge red">{x.s.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
