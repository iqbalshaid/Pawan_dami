import React, { useMemo, useState } from 'react';
import Select from '../components/Select.jsx';
import { Empty, Field, Modal, PageHead, baseName } from '../components/ui.jsx';
import { fmtDT } from '../components/format.js';
import { useStore } from '../store.jsx';
import { blankItem } from '../data.js';
import { isSuperAdmin } from '../components/auth.js';

const MILL_SEED = Array.from({ length: 5 }, (_, n) => ({ id: `mill-${n + 1}`, name: `Mill ${n + 1}` }));
const BREAKDOWN_TYPES = ['Mechanical', 'Electrical', 'Material', 'Power', 'Quality', 'Other'];
const blankMill = (seed) => ({ ...seed, status: 'available', plan: [], finishedGoodId: '', finishedGoodQty: '', breakdowns: [], plannedAt: '', plannedBy: '', startedAt: '', startedBy: '', closeAt: '', closeReport: null });
const blankProduction = () => ({ mills: MILL_SEED.map(blankMill), closedRuns: [] });
const id = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const n = (v) => Math.round((Number(v) || 0) * 1000) / 1000;
const now = () => new Date().toISOString();
const ymd = (v) => String(v || '').slice(0, 10);
const localTime = (iso = now()) => {
  const d = new Date(iso);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const duration = (from, to) => {
  const ms = new Date(to).getTime() - new Date(from).getTime();
  if (!from || !to || !Number.isFinite(ms) || ms < 0) return '—';
  const min = Math.round(ms / 60000);
  return `${Math.floor(min / 60)}h ${min % 60}m`;
};
const minutesBetween = (from, to) => {
  const ms = new Date(to).getTime() - new Date(from).getTime();
  return from && to && Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 60000) : 0;
};
const minutesText = (minutes) => `${Math.floor(Math.max(0, minutes) / 60)}h ${Math.max(0, minutes) % 60}m`;
const breakdownMinutes = (breakdowns) => (breakdowns || []).reduce((sum, row) => sum + minutesBetween(row.start, row.end), 0);
const toIso = (v) => (v ? new Date(v).toISOString() : '');
const normalize = (raw) => {
  const saved = raw && typeof raw === 'object' ? raw : blankProduction();
  const byId = new Map((saved.mills || []).map((m) => [m.id, m]));
  return {
    ...saved,
    // the saved list is the source of truth (a Super Admin can add / remove mills); the 5 default mills are used until one is saved
    mills: (saved.mills?.length ? saved.mills : MILL_SEED).map((seed) => ({ ...blankMill(seed), ...(byId.get(seed.id) || {}) })),
    closedRuns: Array.isArray(saved.closedRuns) ? saved.closedRuns : [],
  };
};

function MillCard({ mill, onClick }) {
  const status = mill.status === 'planned' ? 'Planning' : mill.status === 'working' ? 'Working' : mill.status === 'adjustment' ? 'Mix Adjustment' : 'Available';
  const number = String(mill.name || '').match(/\d+/)?.[0]?.padStart(2, '0') || '—';
  const detail = mill.status === 'planned'
    ? (Number(mill.finishedGoodQty) > 0 ? `${n(mill.finishedGoodQty)} MT planned` : 'Finished good selected')
    : mill.status === 'working'
      ? `Started ${fmtDT(mill.startedAt)}`
      : mill.status === 'adjustment'
        ? `Closed ${fmtDT(mill.closeAt)} · report pending`
        : 'Ready for a new material plan';
  const action = mill.status === 'planned' ? 'Add start timing' : mill.status === 'working' ? 'Add close timing' : mill.status === 'adjustment' ? 'Open Mix Adjustment' : 'Create mill plan';
  return (
    <button type="button" className={`mill-card ${mill.status}`} onClick={onClick} aria-label={`${mill.name}: ${status}. ${action}`}>
      <span className="mill-card-top"><span className="mill-card-number">{number}</span><span className="mill-card-copy"><b>{mill.name}</b><small>{detail}</small></span><em>{status}</em></span>
      <span className="mill-card-foot"><span>{action}</span><b>→</b></span>
    </button>
  );
}

function MixTag({ mix, items }) {
  if (!mix?.itemId) return <span className="muted">—</span>;
  const product = items.find((x) => x.id === mix.itemId);
  return <span className="mix-chip mix-chip-green"><b>Mix</b><small>{product?.name || 'Purchase item'}{product?.size ? ` · ${product.size}` : ''} · {n(mix.qtyKg)} KG · Type: Mix</small></span>;
}

function PlanModal({ mill, finishedItems, onAddItem, onClose, onSave }) {
  const [finishedGoodId, setFinishedGoodId] = useState(() => mill.finishedGoodId || mill.closeReport?.output?.itemId || '');
  const [finishedGoodQty, setFinishedGoodQty] = useState(() => (Number(mill.finishedGoodQty) > 0 ? String(mill.finishedGoodQty) : ''));
  const valid = finishedGoodId && Number(finishedGoodQty) > 0;
  return (
    <Modal title={`${mill.name} · Mill Plan`} wide onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!valid} onClick={() => onSave({ finishedGoodId, finishedGoodQty: n(finishedGoodQty) })}>Save Planning</button></>}>
      <div className="alert info">Select the finished good and its planned quantity. Raw-material consumption will be recorded while the mill is running.</div>
      <div className="form-grid">
        <Field label="Finished good to make *"><Select onCreate={(t) => onAddItem(t, "sales")} value={finishedGoodId} onChange={(e) => setFinishedGoodId(e.target.value)}><option value="">Select finished good</option>{finishedItems.map((x) => <option key={x.id} value={x.id}>{baseName(x.name)}{x.size ? ` · ${x.size}` : ''}</option>)}</Select></Field>
        <Field label="Planned quantity (MT) *"><input type="number" min="0.001" step="0.001" value={finishedGoodQty} onChange={(e) => setFinishedGoodQty(e.target.value)} placeholder="e.g. 35.50" /></Field>
      </div>
    </Modal>
  );
}

function StartModal({ mill, items, onAddItem, onClose, onStart }) {
  const [at, setAt] = useState(localTime());
  const [lines, setLines] = useState(() => (mill.plan?.length ? mill.plan.map((x) => ({ ...x })) : [{ id: id('plan'), itemId: '', inch: '' }]));
  const [lastInch, setLastInch] = useState(() => mill.plan?.at(-1)?.inch || '');
  const finishedGood = items.find((x) => x.id === mill.finishedGoodId) || (mill.finishedGoodId ? { name: mill.finishedGoodId, size: "" } : null);
  const rawItems = items.filter((x) => x.active && x.use === 'purchase');
  const setLine = (i, key, value) => setLines((all) => all.map((row, n) => (n === i ? { ...row, [key]: value } : row)));
  const add = () => setLines((all) => [...all, { id: id('plan'), itemId: '', inch: lastInch }]);
  const remove = (i) => setLines((all) => all.filter((_, n) => n !== i));
  const valid = at && lines.length > 0 && lines.every((x) => x.itemId && String(x.inch).trim());
  return <Modal title={`Start ${mill.name}`} wide onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!valid} onClick={() => onStart({ startedAt: toIso(at), lines })}>Start Mill</button></>}>
    <div className="alert info">Confirm the finished-good plan, then enter the MS Strip and inch before starting the mill. Every new item will use the same inch automatically.</div>
    <div className="form-grid">
      <Field label="Finished good"><input readOnly value={finishedGood ? `${finishedGood.name}${finishedGood.size ? ` · ${finishedGood.size}` : ''}` : 'Not selected'} /></Field>
      <Field label="Planned quantity"><input readOnly value={Number(mill.finishedGoodQty) > 0 ? `${n(mill.finishedGoodQty)} MT` : '—'} /></Field>
    </div>
    <h4>MS Strip / raw material</h4>
    {!rawItems.length && <div className="alert warn">No Purchase items are available. Add MS Strip in Master → Products first.</div>}
    <div className="mill-plan-lines">
      {lines.map((line, i) => <div className="mill-plan-line" key={line.id}>
        <Field label={`Item ${i + 1} *`}><Select onCreate={(t) => onAddItem(t, "purchase")} value={line.itemId} onChange={(e) => setLine(i, 'itemId', e.target.value)}><option value="">Select MS Strip</option>{rawItems.map((x) => <option key={x.id} value={x.id}>{baseName(x.name)}{x.size ? ` · ${x.size}` : ''}</option>)}</Select></Field>
        <Field label="Inch *"><input value={line.inch} onChange={(e) => { setLine(i, 'inch', e.target.value); setLastInch(e.target.value); }} placeholder="e.g. 1.25" /></Field>
        <button type="button" className="icon-btn danger" title="Remove item" disabled={lines.length === 1} onClick={() => remove(i)}>×</button>
      </div>)}
    </div>
    <button type="button" className="btn" onClick={add}>+ Add item</button>
    <Field label="Mill start time *"><input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></Field>
  </Modal>;
}

function WorkingModal({ mill, items, user, onAddItem, onClose, onSave, adjustmentOnly = false }) {
  const [breakdown, setBreakdown] = useState({ type: '', area: '', description: '', start: localTime(), end: '' });
  const [closeAt, setCloseAt] = useState(() => (mill.closeAt ? localTime(mill.closeAt) : ''));
  const [closingMill, setClosingMill] = useState(() => Boolean(mill.closeAt));
  const [workingHours, setWorkingHours] = useState(() => (Number(mill.workingHours) > 0 ? String(mill.workingHours) : ''));
  const [mix, setMix] = useState({ enabled: false, itemId: '', qtyKg: '', supervisorName: '' });
  const [finishedGoodId, setFinishedGoodId] = useState(() => mill.finishedGoodId || mill.closeReport?.output?.itemId || '');
  const [extraFinished, setExtraFinished] = useState(() => (mill.extraFinished || []).map((x) => ({ ...x })));
  const [extraQty, setExtraQty] = useState({});
  const [planLines, setPlanLines] = useState(() => (mill.plan || []).map((x) => ({ ...x })));
  const [report, setReport] = useState(() => ({
    rejection: '', cuttingOil: '', hotBabri: '', inCutting: '', description: '',
    consumption: (mill.plan || []).map((x) => ({ planId: x.id, itemId: x.itemId, qty: '' })), output: { itemId: mill.finishedGoodId || mill.closeReport?.output?.itemId || '', qty: '' },
  }));
  const changePlan = (next) => {
    setPlanLines(next);
    setReport((old) => ({ ...old, consumption: next.map((line) => ({ ...(old.consumption.find((x) => x.planId === line.id) || { planId: line.id, qty: '' }), itemId: line.itemId })) }));
  };
  const addStrip = () => changePlan([...planLines, { id: id('plan'), itemId: '', inch: planLines.at(-1)?.inch || '', added: true }]);
  const setPlanInch = (i, inch) => changePlan(planLines.map((line, n) => (n === i ? { ...line, inch } : line)));
  const removeStrip = (i) => changePlan(planLines.filter((_, n) => n !== i));
  const setExtraItem = (rid, itemId) => setExtraFinished((all) => all.map((x) => (x.id === rid ? { ...x, itemId } : x)));
  const setPlanStrip = (i, itemId) => changePlan(planLines.map((line, n) => (n === i ? { ...line, itemId } : line)));
  const setB = (key, value) => setBreakdown((x) => ({ ...x, [key]: value }));
  const addBreakdown = () => {
    if (!breakdown.type || !breakdown.area.trim() || !breakdown.start || !breakdown.end || new Date(breakdown.end) < new Date(breakdown.start)) return;
    onSave({ ...mill, plan: planLines.filter((x) => x.itemId), finishedGoodId, extraFinished: extraFinished.filter((x) => x.itemId), breakdowns: [...(mill.breakdowns || []), { id: id('breakdown'), type: breakdown.type, area: breakdown.area.trim(), description: breakdown.description.trim(), start: toIso(breakdown.start), end: toIso(breakdown.end), by: user.name }] });
    setBreakdown({ type: '', area: '', description: '', start: localTime(), end: '' });
  };
  const patchReport = (key, value) => setReport((x) => ({ ...x, [key]: value }));
  const setConsumption = (i, qty) => setReport((x) => ({ ...x, consumption: x.consumption.map((r, n) => (n === i ? { ...r, qty } : r)) }));
  const consumptionTotal = report.consumption.reduce((sum, x) => sum + (Number(x.qty) || 0), 0);
  const breakdownValid = breakdown.type && breakdown.area.trim() && breakdown.start && breakdown.end && new Date(breakdown.end) >= new Date(breakdown.start);
  const breakdownStarted = Boolean(breakdown.type || breakdown.area.trim() || breakdown.description.trim() || breakdown.end);
  const totalBreakdownMinutes = breakdownMinutes(mill.breakdowns);
  // For new runs the supervisor enters actual working hours. Older runs that
  // did not have that field retain the earlier start/close based calculation.
  const enteredWorkingMinutes = Number(workingHours) > 0 ? Math.round(Number(workingHours) * 60) : Math.max(0, minutesBetween(mill.startedAt, closeAt) - totalBreakdownMinutes);
  const totalRunningMinutes = Math.max(0, enteredWorkingMinutes - totalBreakdownMinutes);
  const closeOk = closeAt && planLines.every((x) => x.itemId && String(x.inch).trim()) && ['rejection', 'cuttingOil', 'hotBabri', 'inCutting'].every((key) => report[key] !== '')
    && report.consumption.every((x) => x.qty !== '') && Math.abs(consumptionTotal - Number(report.inCutting)) < 0.001
    && (!mix.enabled || (mix.itemId && Number(mix.qtyKg) > 0 && mix.supervisorName.trim()))
    && (!finishedGoodId || Number(report.output.qty) > 0) && extraFinished.every((x) => x.itemId && Number(extraQty[x.id]) > 0);
  const item = (itemId) => items.find((x) => x.id === itemId) || (itemId ? { id: itemId, name: itemId, size: "" } : undefined);
  const moveToMixAdjustment = () => {
    if (!closeAt || Number(workingHours) <= 0) return;
    onSave({ ...mill, plan: planLines, finishedGoodId, extraFinished, closeAt: toIso(closeAt), workingHours: Number(workingHours), status: 'adjustment' });
    onClose();
  };
  const closeMill = () => onSave({
    plan: planLines, finishedGoodId, extraFinished,
    closeAt: toIso(closeAt),
    closeReport: {
      ...report,
      rejection: n(report.rejection), cuttingOil: n(report.cuttingOil), hotBabri: n(report.hotBabri), inCutting: n(report.inCutting),
      consumption: report.consumption.map((x) => ({ ...x, qty: n(x.qty) })),
      output: { ...report.output, itemId: finishedGoodId, qty: n(report.output.qty) },
      extraOutputs: extraFinished.map((x) => ({ itemId: x.itemId, qty: n(extraQty[x.id]) })),
      mix: mix.enabled ? { type: 'Mix', itemId: mix.itemId, qtyKg: n(mix.qtyKg), supervisorName: mix.supervisorName.trim() } : null,
    },
  }, true);
  const doneWorking = () => {
    // Done saves whatever the supervisor changed (incomplete blank rows are dropped)
    const cleanPlan = planLines.filter((x) => x.itemId);
    const cleanExtra = extraFinished.filter((x) => x.itemId);
    if (breakdownValid) addBreakdown();
    else onSave({ ...mill, plan: cleanPlan, finishedGoodId, extraFinished: cleanExtra });
    onClose();
  };
  return (
    <Modal title={`${mill.name} · ${adjustmentOnly ? 'Mix Adjustment' : 'Working'}`} wide onClose={onClose} footer={adjustmentOnly ? <button className="btn primary" disabled={!closeOk || (report.output.itemId && !Number(report.output.qty))} onClick={closeMill}>Close Mill</button> : closingMill ? <button className="btn primary" disabled={!closeAt || Number(workingHours) <= 0} onClick={moveToMixAdjustment}>Move to Mix Adjustment</button> : <button className="btn" disabled={breakdownStarted && !breakdownValid} onClick={doneWorking}>Done</button>}>
      <div className="alert ok">{adjustmentOnly ? <>Mill closed at: <b>{fmtDT(mill.closeAt)}</b> · complete the mix adjustment and final closing report.</> : <>Mill started: <b>{fmtDT(mill.startedAt)}</b> · Planned items: <b>{planLines.length}</b></>}</div>
      {!adjustmentOnly && <>
      <h4>Finished good to make</h4>
      <p className="muted">This came from Mill Planning. The supervisor may change it here before the mill is closed.</p>
      <div className="form-grid">
        <Field label="Finished good *"><Select onCreate={(t) => onAddItem(t, "sales")} value={finishedGoodId} onChange={(e) => setFinishedGoodId(e.target.value)}><option value="">Select finished good</option>{items.filter((x) => x.active && x.use === 'sales').map((x) => <option key={x.id} value={x.id}>{baseName(x.name)}{x.size ? ` · ${x.size}` : ''}</option>)}</Select></Field>
        <Field label="Planned quantity"><input readOnly value={Number(mill.finishedGoodQty) > 0 ? `${n(mill.finishedGoodQty)} MT` : '—'} /></Field>
      </div>
      {extraFinished.map((x, i) => <div className="form-grid" key={x.id}><Field label={`Additional finished good ${i + 1} *`}><Select onCreate={(t) => onAddItem(t, "sales")} value={x.itemId} onChange={(e) => setExtraItem(x.id, e.target.value)}><option value="">Select finished good</option>{items.filter((y) => y.active && y.use === 'sales').map((y) => <option key={y.id} value={y.id}>{y.name}{y.size ? ` · ${y.size}` : ''}</option>)}</Select></Field><Field label=" "><button type="button" className="btn" onClick={() => setExtraFinished((all) => all.filter((r) => r.id !== x.id))}>Remove</button></Field></div>)}
      <div className="row-actions"><button type="button" className="btn" onClick={() => setExtraFinished((all) => [...all, { id: id('fg'), itemId: '' }])}>+ Add finished good</button></div>
      <h4>MS Strip / raw material plan</h4>
      <p className="muted">The supervisor can change the MS Strip if needed. Inch remains the value entered before the mill started.</p>
      {!planLines.length ? <Empty text="No raw material was entered before starting this mill." /> : <div className="tbl-scroll"><table className="tbl mini"><thead><tr><th>MS Strip</th><th>Inch</th></tr></thead><tbody>{planLines.map((line, i) => <tr key={line.id}><td><Select onCreate={(t) => onAddItem(t, "purchase")} value={line.itemId} onChange={(e) => setPlanStrip(i, e.target.value)}><option value="">Select MS Strip</option>{items.filter((x) => x.active && x.use === 'purchase').map((x) => <option key={x.id} value={x.id}>{baseName(x.name)}{x.size ? ` · ${x.size}` : ''}</option>)}</Select></td><td>{line.added ? <><input style={{ width: 90 }} value={line.inch} onChange={(e) => setPlanInch(i, e.target.value)} /> <button type="button" className="btn" onClick={() => removeStrip(i)}>✕</button></> : (line.inch || '—')}</td></tr>)}</tbody></table></div>}
      <button type="button" className="btn" onClick={addStrip}>+ Add MS Strip</button>
      {(mill.breakdowns || []).length > 0 && <><h4>Breakdown history</h4><div className="tbl-scroll"><table className="tbl mini mill-breakdown"><thead><tr><th>Type</th><th>Area</th><th>Description</th><th>Start</th><th>Close</th><th>Total</th></tr></thead><tbody>{mill.breakdowns.map((x) => <tr key={x.id}><td>{x.type}</td><td>{x.area}</td><td>{x.description || '—'}</td><td>{fmtDT(x.start)}</td><td>{fmtDT(x.end)}</td><td><b>{duration(x.start, x.end)}</b></td></tr>)}</tbody></table></div></>}
      <h4>Breakdown entry</h4>
      <div className="form-grid g3">
        <Field label="Breakdown type *"><Select allowCustom value={breakdown.type} onChange={(e) => setB('type', e.target.value)}><option value="">Select type</option>{BREAKDOWN_TYPES.map((x) => <option key={x}>{x}</option>)}</Select></Field>
        <Field label="Area *"><input value={breakdown.area} onChange={(e) => setB('area', e.target.value)} placeholder="e.g. Welding / Gear box" /></Field>
        <Field label="Description (optional)"><input value={breakdown.description} onChange={(e) => setB('description', e.target.value)} /></Field>
        <Field label="Start time *"><input type="datetime-local" value={breakdown.start} onChange={(e) => setB('start', e.target.value)} /></Field>
        <Field label="Close time *"><input type="datetime-local" value={breakdown.end} min={breakdown.start} onChange={(e) => setB('end', e.target.value)} /></Field>
        <Field label="Total time"><input readOnly value={duration(breakdown.start, breakdown.end)} /></Field>
      </div>
      </>}
      {!adjustmentOnly && <div className="mill-close-control"><label className="special-chk"><input type="checkbox" checked={closingMill} onChange={(e) => setClosingMill(e.target.checked)} /> <b>Closing the mill</b><span className="muted"> Open close timing and move this mill to Mix Adjustment.</span></label>{closingMill && <><Field label="Mill working hours *" hint="Enter actual machine working hours"><input type="number" min="0.01" step="0.01" value={workingHours} onChange={(e) => setWorkingHours(e.target.value)} placeholder="e.g. 8.5" /></Field><Field label="Mill closed time *"><input type="datetime-local" value={closeAt} min={localTime(mill.startedAt)} onChange={(e) => setCloseAt(e.target.value)} /></Field></>}</div>}
      {adjustmentOnly && closeAt && <>
        <div className="mill-kpis mix-time-kpis"><span>Total working hours<b>{minutesText(enteredWorkingMinutes)}</b></span><span>Total breakdown<b>{minutesText(totalBreakdownMinutes)}</b></span><span>Total running time<b>{minutesText(totalRunningMinutes)}</b></span></div>
        <div className={`mix-adjustment ${mix.enabled ? 'on' : ''}`}>
          <label className="mix-toggle"><input type="checkbox" checked={mix.enabled} onChange={(e) => setMix((x) => ({ ...x, enabled: e.target.checked }))} /><span><b>Repair / Mix adjustment</b><small>Use this when repaired or damaged pipe is added back into production.</small></span></label>
          {mix.enabled && <div className="mix-fields"><Field label="Type"><input readOnly value="Mix" /></Field><Field label="Purchase item *"><Select value={mix.itemId} onChange={(e) => setMix((x) => ({ ...x, itemId: e.target.value }))}><option value="">Select Purchase item</option>{items.filter((x) => x.use === 'purchase' && x.active).map((x) => <option key={x.id} value={x.id}>{baseName(x.name)}{x.size ? ` · ${x.size}` : ''}</option>)}</Select></Field><Field label="Mix quantity (KG) *"><input type="number" min="0.001" step="0.001" value={mix.qtyKg} onChange={(e) => setMix((x) => ({ ...x, qtyKg: e.target.value }))} placeholder="e.g. 125" /></Field><Field label="Supervisor name *"><input value={mix.supervisorName} onChange={(e) => setMix((x) => ({ ...x, supervisorName: e.target.value }))} placeholder="Enter supervisor name" /></Field></div>}
        </div>
        <div className="alert warn">Fill every required closing value. `In Cutting` and the total raw-material consumption must match so Purchase inventory stays correct.</div>
        <div className="form-grid g3">
          <Field label="Rejection (MT) *"><input type="number" min="0" step="0.001" value={report.rejection} onChange={(e) => patchReport('rejection', e.target.value)} /></Field>
          <Field label="Cutting Oil (L) *"><input type="number" min="0" step="0.001" value={report.cuttingOil} onChange={(e) => patchReport('cuttingOil', e.target.value)} /></Field>
          <Field label="Hot Babri (MT) *"><input type="number" min="0" step="0.001" value={report.hotBabri} onChange={(e) => patchReport('hotBabri', e.target.value)} /></Field>
          <Field label="In Cutting (MT) *"><input type="number" min="0" step="0.001" value={report.inCutting} onChange={(e) => patchReport('inCutting', e.target.value)} /></Field>
          <Field label="Description (optional)" span={2}><input value={report.description} onChange={(e) => patchReport('description', e.target.value)} /></Field>
        </div>
        <h4>Purchase inventory consumption</h4>
        <div className="tbl-scroll"><table className="tbl mini"><thead><tr><th>Planned item</th><th>Inch</th><th>Consumed (MT) *</th></tr></thead><tbody>{planLines.map((line, i) => <tr key={line.id}><td>{item(line.itemId)?.name || '—'} {item(line.itemId)?.size || ''}</td><td>{line.inch}</td><td><input type="number" min="0" step="0.001" value={report.consumption[i]?.qty || ''} onChange={(e) => setConsumption(i, e.target.value)} /></td></tr>)}</tbody><tfoot><tr><td colSpan="2"><b>Total consumption</b></td><td><b>{n(consumptionTotal)} MT</b>{report.inCutting !== '' && Math.abs(consumptionTotal - Number(report.inCutting)) >= 0.001 && <small className="tone-red"> Must equal In Cutting</small>}</td></tr></tfoot></table></div>
        <h4>Finished goods output</h4>
        <div className="form-grid"><Field label="Finished product"><input readOnly value={item(finishedGoodId) ? `${item(finishedGoodId).name}${item(finishedGoodId).size ? ` · ${item(finishedGoodId).size}` : ''}` : 'Not selected'} /></Field><Field label="Produced Qty (MT) *"><input type="number" min="0" step="0.001" disabled={!finishedGoodId} value={report.output.qty} onChange={(e) => setReport((x) => ({ ...x, output: { ...x.output, qty: e.target.value } }))} /></Field></div>
        {extraFinished.map((x) => <div className="form-grid" key={x.id}><Field label="Finished product"><input readOnly value={item(x.itemId) ? `${item(x.itemId).name}${item(x.itemId).size ? ` · ${item(x.itemId).size}` : ''}` : 'Not selected'} /></Field><Field label="Produced Qty (MT) *"><input type="number" min="0" step="0.001" value={extraQty[x.id] || ''} onChange={(e) => setExtraQty((q) => ({ ...q, [x.id]: e.target.value }))} /></Field></div>)}
      </>}
    </Modal>
  );
}

function ClosedRunModal({ run, items, onClose }) {
  const item = (itemId) => items.find((x) => x.id === itemId) || (itemId ? { id: itemId, name: itemId, size: "" } : undefined);
  const r = run.closeReport || {};
  const totalBreakdown = breakdownMinutes(run.breakdowns);
  const totalWorking = Number(run.workingHours) > 0 ? Math.round(Number(run.workingHours) * 60) : Math.max(0, minutesBetween(run.startedAt, run.closedAt) - totalBreakdown);
  const totalRunning = Math.max(0, totalWorking - totalBreakdown);
  return <Modal title={`${run.millName} · Closed run`} wide onClose={onClose} footer={<button className="btn" onClick={onClose}>Close</button>}>
    <div className="mill-kpis"><span>Started<b>{fmtDT(run.startedAt)}</b></span><span>Closed<b>{fmtDT(run.closedAt)}</b></span><span>Total working<b>{minutesText(totalWorking)}</b></span><span>Total breakdown<b>{minutesText(totalBreakdown)}</b></span><span>Total running<b>{minutesText(totalRunning)}</b></span><span>Rejection<b>{r.rejection} MT</b></span><span>In Cutting<b>{r.inCutting} MT</b></span></div>
    {r.description && <div className="alert info">{r.description}</div>}
    <h4>Breakdown history</h4>
    {!run.breakdowns?.length ? <Empty text="No breakdown entered." /> : <div className="tbl-scroll"><table className="tbl mini"><thead><tr><th>Type</th><th>Area</th><th>Description</th><th>Start</th><th>Close</th><th>Total</th></tr></thead><tbody>{run.breakdowns.map((x) => <tr key={x.id}><td>{x.type}</td><td>{x.area}</td><td>{x.description || '—'}</td><td>{fmtDT(x.start)}</td><td>{fmtDT(x.end)}</td><td>{duration(x.start, x.end)}</td></tr>)}</tbody></table></div>}
    <h4>Inventory movement</h4><div className="tbl-scroll"><table className="tbl mini"><thead><tr><th>Purchase item used</th><th>Used</th></tr></thead><tbody>{(r.consumption || []).map((x, i) => <tr key={i}><td>{item(x.itemId)?.name || '—'} {item(x.itemId)?.size || ''}</td><td>{x.qty} MT</td></tr>)}{r.mix?.itemId && <tr className="mix-row"><td><b>Mix adjustment</b><small>{item(r.mix.itemId)?.name || '—'} {item(r.mix.itemId)?.size || ''} · Type: Mix{r.mix.supervisorName ? ` · Supervisor: ${r.mix.supervisorName}` : ''}</small></td><td><b>{r.mix.qtyKg} KG</b></td></tr>}</tbody></table></div>
  </Modal>;
}

export default function MillPlanPage({ section = 'millPlan' }) {
  const { state, user, saveProduction, addRows } = useStore();
  // Add a new item to Master → Products straight from a dropdown; returns its id so it can be selected.
  const addItem = (name, use) => {
    const nm = String(name).trim();
    if (!nm) return null;
    const iid = `it${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
    addRows("items", [{ ...blankItem(), id: iid, name: nm, use, category: use === "sales" ? "Finished Goods" : "Raw Material" }]);
    return iid;
  };
  const production = useMemo(() => normalize(state.settings?.production), [state.settings?.production]);
  const items = state.items || [];
  const finishedItems = items.filter((x) => x.active && x.use === 'sales');
  const [planningId, setPlanningId] = useState(null);
  const [startingId, setStartingId] = useState(null);
  const [workingId, setWorkingId] = useState(null);
  const [adjustmentId, setAdjustmentId] = useState(null);
  const [selectedRun, setSelectedRun] = useState(null);
  const [filter, setFilter] = useState({ mode: 'daily', date: ymd(now()), from: ymd(now()), to: ymd(now()) });
  const superAdmin = isSuperAdmin(user);
  const addMill = () => {
    const nums = production.mills.map((m) => Number(String(m.name).match(/\d+/)?.[0]) || 0);
    const no = Math.max(0, ...nums) + 1;
    saveProduction({ ...production, mills: [...production.mills, blankMill({ id: `mill-${Date.now()}`, name: `Mill ${no}` })] });
  };
  const removeMill = (mill) => {
    if (mill.status !== 'available') return;
    if (!window.confirm(`Remove ${mill.name}? Its closed production runs stay in the history.`)) return;
    saveProduction({ ...production, mills: production.mills.filter((x) => x.id !== mill.id) });
  };
  const updateMill = (mill) => saveProduction({ ...production, mills: production.mills.map((x) => (x.id === mill.id ? mill : x)) });
  const plan = (mill, { finishedGoodId, finishedGoodQty }) => { updateMill({ ...mill, status: 'planned', plan: mill.plan || [], finishedGoodId, finishedGoodQty, plannedAt: mill.plannedAt || now(), plannedBy: mill.plannedBy || user.name }); setPlanningId(null); };
  const start = (mill, { startedAt, lines }) => { updateMill({ ...mill, status: 'working', plan: lines, startedAt, startedBy: user.name }); setStartingId(null); };
  const saveWork = (mill, close = false) => {
    if (!close) return updateMill(mill);
    const run = { id: id('run'), millId: mill.id, millName: mill.name, plan: mill.plan, finishedGoodId: mill.finishedGoodId || mill.closeReport?.output?.itemId || '', finishedGoodQty: mill.finishedGoodQty || '', plannedAt: mill.plannedAt, plannedBy: mill.plannedBy, startedAt: mill.startedAt, startedBy: mill.startedBy, breakdowns: mill.breakdowns || [], workingHours: mill.workingHours || '', closedAt: mill.closeAt, closeReport: mill.closeReport, closedBy: user.name };
    saveProduction({ ...production, mills: production.mills.map((x) => (x.id === mill.id ? blankMill(x) : x)), closedRuns: [run, ...(production.closedRuns || [])] });
    setWorkingId(null);
    setAdjustmentId(null);
  };
  const closed = (production.closedRuns || []).filter((run) => filter.mode === 'daily' ? ymd(run.closedAt) === filter.date : (!filter.from || ymd(run.closedAt) >= filter.from) && (!filter.to || ymd(run.closedAt) <= filter.to));
  const availableMills = production.mills.filter((x) => x.status === 'available');
  const plannedMills = production.mills.filter((x) => x.status === 'planned');
  const workingMills = production.mills.filter((x) => x.status === 'working');
  const adjustmentMills = production.mills.filter((x) => x.status === 'adjustment');
  const page = {
    millPlan: { title: 'Mill Planning', sub: 'Choose an available mill, finished good and planned quantity.' },
    planned: { title: 'Planned Mills', sub: 'Mills whose finished-good plan is complete. Open one to add its start timing.' },
    working: { title: 'Running Mills', sub: 'Record breakdowns, then enter the mill close time to move it for final adjustment.' },
    adjustment: { title: 'Mix Adjustment', sub: 'Add a repair / mix adjustment if required, then complete the final closing report.' },
    closed: { title: 'Closed Mills', sub: 'Review closed production runs and their complete breakdown history.' },
  }[section] || { title: 'Mill Planning', sub: 'Plan raw material by mill.' };
  const planningMill = production.mills.find((x) => x.id === planningId);
  const startingMill = production.mills.find((x) => x.id === startingId);
  const workingMill = production.mills.find((x) => x.id === workingId);
  const adjustmentMill = production.mills.find((x) => x.id === adjustmentId);
  return <>
    <PageHead title={`Production Planning · ${page.title}`} sub={page.sub} />
    <div className={`mill-workspace mill-workspace-${section}`}>
    {section === 'millPlan' && <>
      {!finishedItems.length && <div className="alert warn">No Sales items are available. Add a finished good in Master → Products before making a mill plan.</div>}
      {superAdmin && <div className="row-actions" style={{ marginBottom: 10 }}><button type="button" className="btn primary" onClick={addMill}>+ Add Mill</button></div>}
      <div className="mill-grid">{availableMills.length ? availableMills.map((mill) => <div key={mill.id}><MillCard mill={mill} onClick={() => setPlanningId(mill.id)} />{superAdmin && <button type="button" className="btn sm danger" style={{ marginTop: 6 }} onClick={() => removeMill(mill)}>Remove {mill.name}</button>}</div>) : <Empty text="All mills are already planned, working or awaiting adjustment." />}</div>
    </>}
    {section === 'planned' && <div className="mill-grid working">{plannedMills.length ? plannedMills.map((mill) => <MillCard key={mill.id} mill={mill} onClick={() => setStartingId(mill.id)} />) : <Empty text="No mill planning is pending to start." />}</div>}
    {section === 'working' && <div className="mill-grid working">{workingMills.length ? workingMills.map((mill) => <MillCard key={mill.id} mill={mill} onClick={() => setWorkingId(mill.id)} />) : <Empty text="No mill is working right now." />}</div>}
    {section === 'adjustment' && <div className="mill-grid working">{adjustmentMills.length ? adjustmentMills.map((mill) => <MillCard key={mill.id} mill={mill} onClick={() => setAdjustmentId(mill.id)} />) : <Empty text="No mill is awaiting a Mix Adjustment or final closing report." />}</div>}
    {section === 'closed' && <>
      <div className="mill-section-head"><div><h3>Closed production runs</h3><p>Open a row for its complete breakdown history and closing report.</p></div><div className="closed-filter-card"><div className="closed-filter-tabs" role="tablist" aria-label="Closed mill date filter"><button type="button" className={filter.mode === 'daily' ? 'on' : ''} onClick={() => setFilter((x) => ({ ...x, mode: 'daily' }))}>Daily</button><button type="button" className={filter.mode === 'custom' ? 'on' : ''} onClick={() => setFilter((x) => ({ ...x, mode: 'custom' }))}>Custom range</button></div>{filter.mode === 'daily' ? <label className="closed-filter-date"><span>Date</span><input type="date" value={filter.date} onChange={(e) => setFilter((x) => ({ ...x, date: e.target.value }))} /></label> : <div className="closed-filter-range"><label><span>From</span><input type="date" value={filter.from} onChange={(e) => setFilter((x) => ({ ...x, from: e.target.value }))} /></label><i>→</i><label><span>To</span><input type="date" value={filter.to} onChange={(e) => setFilter((x) => ({ ...x, to: e.target.value }))} /></label></div>}</div></div>
      {!closed.length ? <Empty text="No mill closed in this period." /> : <div className="tbl-scroll"><table className="tbl mill-closed"><thead><tr><th>Mill</th><th>Running</th><th>Closed</th><th>Rejection</th><th>Cutting Oil</th><th>Hot Babri</th><th>In Cutting</th><th>Mix Adjustment</th></tr></thead><tbody>{closed.map((run) => <tr key={run.id} onClick={() => setSelectedRun(run)}><td><b>{run.millName}</b></td><td>{fmtDT(run.startedAt)}</td><td>{fmtDT(run.closedAt)}</td><td>{run.closeReport?.rejection} MT</td><td>{run.closeReport?.cuttingOil} L</td><td>{run.closeReport?.hotBabri} MT</td><td>{run.closeReport?.inCutting} MT</td><td><MixTag mix={run.closeReport?.mix} items={items} /></td></tr>)}</tbody></table></div>}
    </>}
    </div>
    {planningMill && <PlanModal onAddItem={addItem} mill={planningMill} finishedItems={finishedItems} onClose={() => setPlanningId(null)} onSave={(value) => plan(planningMill, value)} />}
    {startingMill && <StartModal onAddItem={addItem} mill={startingMill} items={items} onClose={() => setStartingId(null)} onStart={(value) => start(startingMill, value)} />}
    {workingMill && <WorkingModal onAddItem={addItem} mill={workingMill} items={items} user={user} onClose={() => setWorkingId(null)} onSave={(next, close) => saveWork({ ...workingMill, ...next }, close)} />}
    {adjustmentMill && <WorkingModal onAddItem={addItem} mill={adjustmentMill} items={items} user={user} adjustmentOnly onClose={() => setAdjustmentId(null)} onSave={(next, close) => saveWork({ ...adjustmentMill, ...next }, close)} />}
    {selectedRun && <ClosedRunModal run={selectedRun} items={items} onClose={() => setSelectedRun(null)} />}
  </>;
}
