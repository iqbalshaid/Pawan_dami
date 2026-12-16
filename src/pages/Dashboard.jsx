import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../store.jsx';
import { STAGES, SUBSYSTEMS, actOf, moduleAt, slugOf, stageLabel, stagesFor, stepTat, tatRulesOf } from '../data.js';
import { AdviceSummary, Badge, Empty, Modal, Timeline, fmtDT, loadedTotal, plannedTotal, statusText } from '../components/ui.jsx';
import Ico from '../components/Icon.jsx';
import { ExportButtons } from '../components/DataIO.jsx';
import Select from '../components/Select.jsx';

const ACTION_TEXT = (a) => ({
  CREATED: 'Record the vehicle arrival', GATED_IN: 'Record 1st weight', TARE_DONE: `Start ${actOf(a)}`,
  LOADED: 'Record final weight',
  ADJUSTMENT: 'Adjust invoice quantity',
  FINAL_DONE: a.type === 'purchase' ? 'Create material receipt (GRN)' : 'Create invoice & verify documents',
  BILLED: 'Complete invoice & document verification', DOC_OK: 'Gate-Out the vehicle',
  GATEPASS: 'Generate gate pass',
  CLEARED: a.type === 'purchase' ? 'Gate-Out the empty vehicle' : 'Gate-Out the vehicle',
}[a.stage]);
const INSIDE = ['GATED_IN', 'TARE_DONE', 'LOADED', 'ADJUSTMENT', 'FINAL_DONE', 'BILLED', 'DOC_OK', 'GATEPASS', 'CLEARED'];

const ago = (iso) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`;
};

const KPI_ICON = {
  total: '🚚', wait: '🚦', inside: '🏭', done: '✅', qty: '⚖️',
};

export function Kpi({ icon, label, value, unit, note, tone }) {
  return (
    <div className={`kpi ${tone || ''}`}>
      <span className="kpi-ic">{icon}</span>
      <div className="kpi-body">
        <span className="kpi-label">{label}</span>
        <b>{value}{unit && <small>{unit}</small>}</b>
        {note && <em>{note}</em>}
      </div>
    </div>
  );
}

const STATUS_COLORS = { wait: '#64748b', inside: '#b45309', done: '#15803d' };

function Donut({ parts, total, centerLabel }) {
  const R = 52, C = 2 * Math.PI * R;
  let off = 0;
  return (
    <svg className="donut" viewBox="0 0 140 140" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(', ')}>
      <circle cx="70" cy="70" r={R} fill="none" stroke="var(--line, #e2e8f0)" strokeWidth="18" />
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

function Legend({ items }) {
  return (
    <ul className="legend">
      {items.map((p) => (
        <li key={p.label}><i style={{ background: p.color }} />{p.label}<b>{p.value}</b></li>
      ))}
    </ul>
  );
}

function Charts({ adv, visibleSubs }) {
  const waiting = adv.filter((a) => a.stage === 'CREATED').length;
  const done = adv.filter((a) => a.stage === 'OUT').length;
  const inside = adv.length - waiting - done;
  const parts = [
    { label: 'Waiting for Vehicle Arrival', value: waiting, color: STATUS_COLORS.wait },
    { label: 'Inside plant', value: inside, color: STATUS_COLORS.inside },
    { label: 'Complete (gate-out)', value: done, color: STATUS_COLORS.done },
  ];

  return (
    <div className="chart-cols">
      <div className="card">
        <div className="card-title"><h3>Truck status</h3><span className="muted">{adv.length} trucks</span></div>
        {adv.length === 0 ? <Empty text="No trucks right now." /> : (
          <div className="donut-wrap">
            <Donut parts={parts} total={adv.length} centerLabel="trucks" />
            <Legend items={parts.map((p) => ({ ...p, value: `${p.value} · ${Math.round((p.value / adv.length) * 100)}%` }))} />
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-title"><h3>Sales vs Purchase</h3><span className="muted">by status</span></div>
        {visibleSubs.length === 0 ? <Empty text="No data available." /> : (
          <>
            <div className="hbars">
              {visibleSubs.map((s) => {
                const l = adv.filter((a) => a.type === s.key);
                const seg = [
                  [l.filter((a) => a.stage === 'CREATED').length, STATUS_COLORS.wait, 'Waiting for Vehicle Arrival'],
                  [l.filter((a) => a.stage !== 'CREATED' && a.stage !== 'OUT').length, STATUS_COLORS.inside, 'Inside plant'],
                  [l.filter((a) => a.stage === 'OUT').length, STATUS_COLORS.done, 'Complete'],
                ];
                return (
                  <div key={s.key} className="hbar">
                    <span className="hb-name">{s.label}</span>
                    <div className="hb-track">
                      {seg.filter(([n]) => n > 0).map(([n, c, t]) => (
                        <i key={t} style={{ flex: n, background: c }} title={`${s.label} · ${t}: ${n}`}>{n}</i>
                      ))}
                    </div>
                    <b>{l.length}</b>
                  </div>
                );
              })}
            </div>
            <Legend items={parts.map((p) => ({ ...p, value: '' }))} />
          </>
        )}
      </div>

    </div>
  );
}

function Pipeline({ sub, list, can, canSee }) {
  const entries = stagesFor(sub.key).filter((k) => canSee(sub.key, k)).map((k) => [k, STAGES[k]]);
  const max = Math.max(1, ...entries.map(([k]) => list.filter((a) => a.stage === k).length));
  return (
    <div className="card">
      <div className="card-title">
        <h3><span className={`dot-icon ${sub.key}`} /> {sub.label} pipeline</h3>
        <span className="muted">{list.length} trucks</span>
      </div>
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

const num = (v) => Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const dayOf = (iso) => (iso ? new Date(iso).toLocaleDateString('en-CA') : ''); // yyyy-mm-dd in local time
const todayStr = () => new Date().toLocaleDateString('en-CA');

/**
 * Scorecard on top of the Dashboard: filter by date and party (customer / supplier), then
 * Total Order Advice · Total Purchase · Total Sales · Order Done · Sales Done · Purchase Done,
 * and the 10 most sold / most bought materials. "Done" = the truck has gone out (Gate-Out done).
 * Advice numbers count the trucks (advices) in the period; quantities are in MT.
 */
function Scorecard({ adv }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [party, setParty] = useState('');
  const parties = [...new Set(adv.map((a) => a.party).filter(Boolean))].sort((x, y) => x.localeCompare(y));
  const customers = parties.filter((p) => adv.some((a) => a.party === p && a.type === 'sales'));
  const suppliers = parties.filter((p) => adv.some((a) => a.party === p && a.type === 'purchase'));
  const rows = adv.filter((a) => {
    const d = dayOf(a.date);
    return (!from || d >= from) && (!to || d <= to) && (!party || a.party === party);
  });
  const sales = rows.filter((a) => a.type === 'sales');
  const purchase = rows.filter((a) => a.type === 'purchase');
  const isDone = (a) => a.stage === 'OUT';
  const mt = (list) => list.reduce((t, a) => t + (isDone(a) ? loadedTotal(a) : plannedTotal(a)), 0);
  const cards = [
    { k: 'all', label: 'Total Order Advice', list: rows, tone: 'blue', icon: 'stock' },
    { k: 'pur', label: 'Total Purchase', list: purchase, tone: 'amber', icon: 'purchase' },
    { k: 'sal', label: 'Total Sales', list: sales, tone: 'green', icon: 'sales' },
    { k: 'odone', label: 'Order Done', list: rows.filter(isDone), tone: 'blue', icon: 'gateout', of: rows },
    { k: 'sdone', label: 'Sales Done', list: sales.filter(isDone), tone: 'green', icon: 'gateout', of: sales },
    { k: 'pdone', label: 'Purchase Done', list: purchase.filter(isDone), tone: 'amber', icon: 'gateout', of: purchase },
  ];

  // top 10 materials (product + size) by quantity
  const topOf = (list) => {
    const m = new Map();
    list.forEach((a) => a.items.forEach((i) => {
      const key = `${i.desc} ${i.size}`.trim();
      if (!key) return;
      const q = Number(i.loadQty ?? i.planQty ?? 0);
      const cur = m.get(key) || { name: i.desc, size: i.size, qty: 0, trucks: new Set() };
      cur.qty += q; cur.trucks.add(a.id);
      m.set(key, cur);
    }));
    return [...m.values()].sort((x, y) => y.qty - x.qty).slice(0, 10);
  };
  const preset = (k) => {
    const d = new Date();
    if (k === 'today') { setFrom(todayStr()); setTo(todayStr()); }
    else if (k === 'month') { setFrom(new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString('en-CA')); setTo(todayStr()); }
    else if (k === 'year') { setFrom(new Date(d.getFullYear(), 0, 1).toLocaleDateString('en-CA')); setTo(todayStr()); }
    else { setFrom(''); setTo(''); setParty(''); }
  };

  const TopList = ({ title, list, tone }) => {
    const top = topOf(list);
    const max = Math.max(1, ...top.map((x) => x.qty));
    return (
      <div className="card">
        <div className="inv-head"><h3>{title}</h3><span className="muted">{top.length ? `top ${top.length} by quantity` : ''}</span></div>
        {top.length === 0 ? <Empty text="No material in this period." /> : (
          <ol className="inv-top">
            {top.map((x, i) => (
              <li key={`${x.name}${x.size}`}>
                <span className="rk">{i + 1}</span>
                <div className="nm"><b>{x.name}</b><small>{x.size || '—'} · {x.trucks.size} truck(s)</small></div>
                <div className="bar"><i className={tone} style={{ width: `${Math.max(2, (x.qty / max) * 100)}%` }} /></div>
                <span className="vl">{num(x.qty)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="card sc-filter">
        <label className="field"><span>From date</span><input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field"><span>To date</span><input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="field"><span>Vendor (customer / supplier)</span>
          <Select value={party} onChange={(e) => setParty(e.target.value)}>
            <option value="">All vendors</option>
            {customers.length > 0 && <optgroup label="Sales">{customers.map((p) => <option key={`c${p}`} value={p}>{p}</option>)}</optgroup>}
            {suppliers.length > 0 && <optgroup label="Purchase">{suppliers.map((p) => <option key={`s${p}`} value={p}>{p}</option>)}</optgroup>}
          </Select>
        </label>
        <div className="sc-presets">
          {[['today', 'Today'], ['month', 'This month'], ['year', 'This year'], ['all', 'Reset']].map(([k, l]) => <button type="button" key={k} className="btn sm" onClick={() => preset(k)}>{l}</button>)}
        </div>
      </div>

      <div className="inv-kpis sc-grid">
        {cards.map((c) => (
          <div key={c.k} className={`inv-kpi ${c.tone}`}>
            <div>
              <span>{c.label}</span>
              <b>{c.list.length}</b>
              <em>{c.of ? `${c.of.length ? Math.round((c.list.length / c.of.length) * 100) : 0}% of ${c.of.length} · ` : ''}{num(mt(c.list))}</em>
            </div>
            <i><Ico name={c.icon} /></i>
          </div>
        ))}
      </div>

      <div className="inv-two sc-two">
        <TopList title="Top 10 sales material" list={sales} tone="green" />
        <TopList title="Top 10 purchase material" list={purchase} tone="amber" />
      </div>
    </>
  );
}

export default function Dashboard() {
  const { state, user, can } = useStore();
  const [viewId, setViewId] = useState(null); // truck opened from Recent activity
  // The dashboard only shows what this user has access to: a truck is visible if they can open
  // the page that handles it at its current stage (released trucks → Gate-Out page), or they can
  // see that subsystem's Advice list (which lists every truck).
  const canSee = (sub, stage) => {
    if (can(sub, 'inventory', 'view')) return true;
    const m = stage === 'OUT' ? 'gateout' : moduleAt(stage, sub);
    return !!m && can(sub, m, 'view');
  };
  const adv = state.advices.filter((a) => canSee(a.type, a.stage) && !a.arrivalRejected);
  const visibleSubs = SUBSYSTEMS.filter((s) => stagesFor(s.key).some((k) => canSee(s.key, k)));
  const inside = adv.filter((a) => INSIDE.includes(a.stage));
  // trucks whose current step has crossed its TAT rule (Master → TAT Settings)
  const hasTat = tatRulesOf(state.settings).length > 0;
  const tatLate = adv.filter((a) => a.stage !== 'OUT' && stepTat(a, state.settings, a.arrival && !a.adviceDone ? 'inventory' : moduleAt(a.stage, a.type))?.late);
  const done = adv.filter((a) => a.stage === 'OUT');
  const waiting = adv.filter((a) => a.stage === 'CREATED');
  const inProcessMT = adv.filter((a) => a.stage !== 'OUT').reduce((s, a) => s + plannedTotal(a), 0);

  // my pending work, based on action permission
  const mine = adv.filter((a) => moduleAt(a.stage, a.type) && can(a.type, moduleAt(a.stage, a.type), 'action'));

  // recent activity from timestamps
  const events = [];
  adv.forEach((a) => {
    const add = (t, text, by) => t && events.push({ t, text, by, a });
    add(a.date, 'Advice created', '');
    add(a.gateIn?.time, 'Gate-In done', a.gateIn?.by);
    add(a.tare?.time, '1st weight recorded', a.tare?.by);
    add(a.loading?.end, `${actOf(a)} complete`, a.loading?.endBy || a.loading?.by);
    add(a.final?.time, 'Final weight recorded', a.final?.by);
    add(a.invoiceAdjustment?.time, `Invoice quantity adjusted · ${a.invoiceAdjustment?.qty} MT`, a.invoiceAdjustment?.by);
    add(a.docVerify?.time || a.billing?.time, `Invoice & document verification complete · Invoice ${a.billing?.invoiceNo}`, a.docVerify?.by || a.billing?.by);
    add(a.dispatch?.time, `Dispatch OK · ${a.dispatch?.gatePassNo}`, a.dispatch?.by);
    add(a.grn?.time, `GRN · ${a.grn?.grnNo}`, a.grn?.by);
    add(a.gateOut?.time, 'Gate-Out done', a.gateOut?.by);
  });
  events.sort((x, y) => new Date(y.t) - new Date(x.t));

  const viewing = viewId && adv.find((a) => a.id === viewId);

  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <>
      {visibleSubs.length === 0 && (
        <div className="alert">You do not have access to any subsystem (Sales / Purchase) yet. Ask the admin to grant access in Profile → Permissions.</div>
      )}

      {visibleSubs.length > 0 && <Scorecard adv={adv} />}
    </>
  );
}
