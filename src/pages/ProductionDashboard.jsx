import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Empty, PageHead } from '../components/ui.jsx';
import { fmtDT } from '../components/format.js';
import { useStore } from '../store.jsx';

const MILL_SEED = Array.from({ length: 5 }, (_, n) => ({ id: `mill-${n + 1}`, name: `Mill ${n + 1}`, status: 'available' }));
const n = (v) => Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const day = (v) => String(v || '').slice(0, 10);
const total = (rows, key) => rows.reduce((sum, row) => sum + (Number(row[key]) || 0), 0);

function MetricBar({ label, value, unit, note, percent, tone }) {
  return <div className={`production-bar ${tone}`}>
    <div><span>{label}</span><b>{n(value)} <small>{unit}</small></b></div>
    <div className="production-bar-track"><i style={{ width: `${Math.max(0, Math.min(100, percent || 0))}%` }} /></div>
    <small>{note}</small>
  </div>;
}

export default function ProductionDashboard() {
  const { state } = useStore();
  const nav = useNavigate();
  const go = (to) => ({ role: 'button', tabIndex: 0, title: 'Open', onClick: () => nav(to), onKeyDown: (e) => { if (e.key === 'Enter') nav(to); } });
  const production = state.settings?.production || {};
  const items = state.items || [];
  const [filter, setFilter] = useState(() => ({ mode: 'daily', date: day(new Date().toISOString()), from: day(new Date().toISOString()), to: day(new Date().toISOString()) }));
  const mills = useMemo(() => {
    const saved = new Map((production.mills || []).map((m) => [m.id, m]));
    return MILL_SEED.map((seed) => ({ ...seed, ...(saved.get(seed.id) || {}) }));
  }, [production.mills]);
  const closedRuns = production.closedRuns || [];
  const closingLines = useMemo(() => closedRuns.flatMap((run) => {
    const report = run.closeReport || {};
    const plan = run.plan || [];
    const consumption = report.consumption || [];
    const input = Number(report.inCutting) || total(consumption, 'qty');
    const output = Number(report.output?.qty) || 0;
    const standard = plan.map((line) => {
      const used = Number(consumption.find((x) => x.planId === line.id)?.qty) || (plan.length === 1 ? input : 0);
      const ratio = input > 0 ? used / input : (plan.length ? 1 / plan.length : 0);
      const item = items.find((x) => x.id === line.itemId) || (line.itemId ? { name: line.itemId } : {});
      return {
        runId: run.id, closedAt: run.closedAt, millName: run.millName,
        size: item.size || item.name || 'Unknown size', product: item.name || 'Product', inch: line.inch || 'Not set', type: 'Production', mixKg: 0,
        input: used, produced: output ? output * ratio : Math.max(0, used - (Number(report.rejection) || 0) * ratio),
        rejection: (Number(report.rejection) || 0) * ratio, cuttingOil: (Number(report.cuttingOil) || 0) * ratio, hotBabri: (Number(report.hotBabri) || 0) * ratio,
      };
    });
    // Mix is a repaired/damaged quantity tracked separately in Closed Mills.
    // It must never inflate the actual production quantity or size/inch report.
    return standard;
  }), [closedRuns, items]);
  const matchDate = (date) => filter.mode === 'daily'
    ? day(date) === filter.date
    : (!filter.from || day(date) >= filter.from) && (!filter.to || day(date) <= filter.to);
  const rows = closingLines.filter((row) => matchDate(row.closedAt));
  const selectedRuns = closedRuns.filter((run) => matchDate(run.closedAt));
  const summary = [...rows.reduce((map, row) => {
    const key = `${row.product}|${row.size}|${row.inch}|${row.type}`;
    const old = map.get(key) || { product: row.product, size: row.size, inch: row.inch, type: row.type, input: 0, produced: 0, rejection: 0, cuttingOil: 0, hotBabri: 0, mixKg: 0 };
    ['input', 'produced', 'rejection', 'cuttingOil', 'hotBabri', 'mixKg'].forEach((field) => { old[field] += Number(row[field]) || 0; });
    map.set(key, old);
    return map;
  }, new Map()).values()].sort((a, b) => a.size.localeCompare(b.size) || a.inch.localeCompare(b.inch));
  const metrics = { input: total(rows, 'input'), produced: total(rows, 'produced'), rejection: total(rows, 'rejection'), cuttingOil: total(rows, 'cuttingOil'), hotBabri: total(rows, 'hotBabri'), mixKg: selectedRuns.reduce((sum, run) => sum + (Number(run.closeReport?.mix?.qtyKg) || 0), 0) };
  const working = mills.filter((m) => m.status === 'working');
  const planning = mills.filter((m) => m.status === 'planned');
  const adjustment = mills.filter((m) => m.status === 'adjustment');
  const recent = [...selectedRuns].sort((a, b) => String(b.closedAt).localeCompare(String(a.closedAt))).slice(0, 5);
  const setMode = (mode) => setFilter((x) => ({ ...x, mode }));

  return <>
    <PageHead title="Production Planning" sub="Track live mills, production quantity, size and Inch-wise output, and material consumption." />
    <div className="production-workspace">
      <div className="production-filter-card">
        <div className="production-filter-title"><b>Production dashboard filter</b><span>Apply this to every report below</span></div>
        <div className="production-filter-controls">
          <div className="production-filter-tabs"><button type="button" className={filter.mode === 'daily' ? 'on' : ''} onClick={() => setMode('daily')}>Daily</button><button type="button" className={filter.mode === 'custom' ? 'on' : ''} onClick={() => setMode('custom')}>Custom range</button></div>
          {filter.mode === 'daily' ? <label className="production-filter-date"><span>Date</span><input type="date" value={filter.date} onChange={(e) => setFilter((x) => ({ ...x, date: e.target.value }))} /></label> : <div className="production-filter-range"><label><span>From</span><input type="date" value={filter.from} onChange={(e) => setFilter((x) => ({ ...x, from: e.target.value }))} /></label><label><span>To</span><input type="date" value={filter.to} onChange={(e) => setFilter((x) => ({ ...x, to: e.target.value }))} /></label></div>}
        </div>
      </div>
      <div className="mill-kpis production-kpis">
        <span {...go('/production/plan-mill')}>Planning<b>{planning.length} mill(s)</b></span>
        <span {...go('/production/working-mill')}>Running<b>{working.length} mill(s)</b></span>
        <span {...go('/production/mix-adjustment')}>Mix Pending<b>{adjustment.length} mill(s)</b></span>
        <span {...go('/production/closed-mill')}>Closed<b>{selectedRuns.length} run(s)</b></span>
        <span {...go('/production/closed-mill')}>In Cutting<b>{n(metrics.input)} MT</b></span>
        <span {...go('/production/closed-mill')}>Produced<b>{n(metrics.produced)} MT</b></span>
        <span {...go('/production/closed-mill')}>Cutting Oil<b>{n(metrics.cuttingOil)} L</b></span>
        <span {...go('/production/closed-mill')}>Hot Babri<b>{n(metrics.hotBabri)} MT</b></span>
        <span {...go('/production/closed-mill')}>Rejection<b>{n(metrics.rejection)} MT</b></span>
        <span {...go('/production/closed-mill')}>Mix Adjustment<b>{n(metrics.mixKg)} KG</b></span>
      </div>
      <div className="production-analytics-grid">
        <section className="card production-dash-card">
          <div className="mill-section-head"><div><h3>Material & consumable view</h3><p>Graphical view for the selected production period.</p></div></div>
          {!rows.length ? <Empty text="No closed production matches this filter." /> : <div className="production-bars">
            <MetricBar label="Net Production" value={metrics.produced} unit="MT" percent={metrics.input ? (metrics.produced / metrics.input) * 100 : 0} tone="green" note={metrics.input ? `${n((metrics.produced / metrics.input) * 100)}% of In Cutting` : 'No input recorded'} />
            <MetricBar label="Rejection" value={metrics.rejection} unit="MT" percent={metrics.input ? (metrics.rejection / metrics.input) * 100 : 0} tone="red" note={metrics.input ? `${n((metrics.rejection / metrics.input) * 100)}% of In Cutting` : 'No input recorded'} />
            <MetricBar label="Cutting Oil" value={metrics.cuttingOil} unit="L" percent={metrics.input ? (metrics.cuttingOil / metrics.input) * 100 : 0} tone="blue" note={metrics.input ? `${n(metrics.cuttingOil / metrics.input)} L per input MT` : 'No input recorded'} />
            <MetricBar label="Hot Babri" value={metrics.hotBabri} unit="MT" percent={metrics.input ? (metrics.hotBabri / metrics.input) * 100 : 0} tone="amber" note={metrics.input ? `${n((metrics.hotBabri / metrics.input) * 100)}% of In Cutting` : 'No input recorded'} />
            <MetricBar label="Mix Adjustment" value={metrics.mixKg} unit="KG" percent={metrics.input ? ((metrics.mixKg / 1000) / metrics.input) * 100 : 0} tone="purple" note="Tracked separately — not added to actual production" />
          </div>}
        </section>
        <section className="card production-dash-card production-size-card">
          <div className="mill-section-head"><div><h3>Production by Size & Inch</h3><p>Quantity is grouped from the selected closed mill reports.</p></div></div>
          {!summary.length ? <Empty text="No size or Inch production is available for this filter." /> : <div className="tbl-scroll"><table className="tbl mini production-size-table"><thead><tr><th>Product / Size</th><th>Inch</th><th>Type</th><th>Input</th><th>Produced</th><th>Rejection</th></tr></thead><tbody>{summary.map((row) => <tr key={`${row.product}-${row.size}-${row.inch}-${row.type}`}><td><b>{row.product}</b><small>{row.size}</small></td><td><span className="inch-chip">{row.inch}</span></td><td><span className={row.type === 'Mix' ? 'mix-chip' : 'production-chip'}>{row.type}</span></td><td>{n(row.input)} MT</td><td><b className="tone-green">{n(row.produced)} MT</b>{row.mixKg > 0 && <small className="mix-kg">{n(row.mixKg)} KG mix</small>}</td><td className={row.rejection ? 'tone-red' : ''}>{n(row.rejection)} MT</td></tr>)}</tbody></table></div>}
        </section>
      </div>
      <div className="production-dash-grid">
        <section className="card production-dash-card">
          <div className="mill-section-head"><div><h3>Live Mill Status</h3><p>Open Mill Planning to create, start or close a run.</p></div><Link to="/production/mill-plan" className="btn primary">Open Mill Planning</Link></div>
          <div className="production-status-list">
            {mills.map((mill) => <Link key={mill.id} to={mill.status === 'adjustment' ? '/production/mix-adjustment' : '/production/mill-plan'} className={`production-status ${mill.status}`}><b>{mill.name}</b><span>{mill.status === 'working' ? `Working since ${fmtDT(mill.startedAt)}` : mill.status === 'planned' ? `${mill.plan?.length || 0} item(s) planned` : mill.status === 'adjustment' ? `Closed ${fmtDT(mill.closeAt)} · Mix report pending` : 'Available for planning'}</span><em>{mill.status === 'planned' ? 'Planning' : mill.status === 'working' ? 'Working' : mill.status === 'adjustment' ? 'Mix pending' : 'Available'}</em></Link>)}
          </div>
        </section>
        <section className="card production-dash-card">
          <div className="mill-section-head"><div><h3>Latest Mill Closings</h3><p>Recent completed runs under this filter.</p></div></div>
          {!recent.length ? <Empty text="No mill has been closed for this filter yet." /> : <div className="tbl-scroll"><table className="tbl mini"><thead><tr><th>Mill</th><th>Closed</th><th>In Cutting</th><th>Rejection</th></tr></thead><tbody>{recent.map((run) => <tr key={run.id}><td><b>{run.millName}</b></td><td>{fmtDT(run.closedAt)}</td><td>{n(run.closeReport?.inCutting)} MT</td><td>{n(run.closeReport?.rejection)} MT</td></tr>)}</tbody></table></div>}
        </section>
      </div>
    </div>
  </>;
}
