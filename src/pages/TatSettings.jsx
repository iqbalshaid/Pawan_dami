import React, { useState } from 'react';
import Ico from '../components/Icon.jsx';
import { useStore } from '../store.jsx';
import Select from '../components/Select.jsx';
import {
  SUBSYSTEMS, TAT_FROM, TAT_UNITS, WEEKDAYS, addOfficeMinutes, calendarOf, calendarText, exitTat, minText,
  nameOf, stepTat, tatOf, tatRulesOf, tatSteps,
} from '../data.js';
import { Field, Modal, PageHead, toLocalInput } from '../components/ui.jsx';
import DataTable, { actionsColumn } from '../components/DataTable.jsx';
import ModalFooter from '../components/ModalFooter.jsx';
import { fmtWeekDT } from '../components/format.js';

const SUB_ICON = { sales: '📤', purchase: '📥' };
const subLabel = (k) => SUBSYSTEMS.find((s) => s.key === k)?.label || k;
const valueText = (r) => `${r.value} ${r.unit === 'hours' ? 'office hour' : 'office minute'}${Number(r.value) === 1 ? '' : 's'}`;

/** Master → TAT Settings: Exit TAT, the working calendar, and a TAT rule per truck step. */
export default function TatSettings() {
  return (
    <>
      <PageHead
        title="Master · TAT Settings"
        sub="TAT rules say how long each truck step may take, counted in office time only. Late steps show in red on that step's page and on the Dashboard. The Exit TAT below works as before and blocks Gate-Out until a re-weighment."
      />
      <TatRules />
      <WorkingCalendar />
      <ExitTat />
    </>
  );
}

/* ═══════════ TAT rules – one per truck step ═══════════ */
function TatRules() {
  const { state, saveSettings } = useStore();
  const [edit, setEdit] = useState(null); // null | 'new' | rule id
  const rules = tatRulesOf(state.settings);
  const lateNow = (r) => state.advices.filter((a) => a.type === r.sub && !stepTat(a, state.settings, r.module)?.done && stepTat(a, state.settings, r.module)?.late).length;
  const remove = (r) => confirm(`Delete the TAT rule for ${subLabel(r.sub)} · ${nameOf(r.sub, r.module)}?`) && saveSettings({ tatRules: rules.filter((x) => x.id !== r.id) });
  return (
    <div className="card">
      <div className="card-title">
        <h3>TAT Rules</h3>
        <button className="btn primary" onClick={() => setEdit('new')}><Ico name="add" />Add TAT Rule</button>
      </div>
      <DataTable
        rows={rules} empty="No TAT rules yet. Add one to start tracking how long each step takes."
        columns={[
          ['System', (r) => subLabel(r.sub)],
          ['Page / Section', (r) => <b>{nameOf(r.sub, r.module)}</b>],
          ['TAT', valueText],
          ['Start from', (r) => TAT_FROM[r.from]],
          ['Late right now', (r) => { const n = lateNow(r); return n ? <span className="badge red">{n} truck(s)</span> : '—'; }],
          actionsColumn((r) => setEdit(r.id), remove),
        ]}
      />
      {edit && <TatRuleModal rule={edit === 'new' ? null : rules.find((r) => r.id === edit)} onClose={() => setEdit(null)} />}
    </div>
  );
}

// TAT types as on the "Add TAT Rule" screen; only the office-time ones are switched on for now.
const TAT_TYPES = [
  { key: 'hours', title: 'TAT in Hours (office time)', note: 'Counts office hours only. A night or early entry counts from the next office opening.' },
  { key: 'minutes', title: 'TAT in Minutes (office time)', note: 'Short tasks, office minutes only.' },
  { key: 'days', title: 'TAT in Days', note: 'Not switched on yet', off: true },
  { key: 'clock', title: 'TAT in Hours (24×7)', note: 'Not switched on yet', off: true },
  { key: 'tx', title: 'T-x Formula', note: 'Not switched on yet', off: true },
  { key: 'time', title: 'Specific Time', note: 'Not switched on yet', off: true },
];
const QUICK = { hours: [1, 2, 4, 8, 16], minutes: [15, 30, 45, 60, 90] };

function TatRuleModal({ rule, onClose }) {
  const { state, saveSettings } = useStore();
  const rules = tatRulesOf(state.settings);
  const cal = calendarOf(state.settings);
  const [f, setF] = useState(rule || { sub: '', module: '', unit: 'hours', value: '1', from: 'prev' });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const [sample, setSample] = useState(toLocalInput());
  const taken = (sub, module) => rules.some((r) => r.id !== rule?.id && r.sub === sub && r.module === module);
  const value = Number(f.value);
  const valid = f.sub && f.module && value > 0 && !taken(f.sub, f.module);
  const planned = value > 0 && sample ? addOfficeMinutes(new Date(sample), value * (f.unit === 'hours' ? 60 : 1), cal) : null;
  const save = () => {
    const r = { ...f, value };
    saveSettings({ tatRules: rule ? rules.map((x) => (x.id === rule.id ? r : x)) : [...rules, { ...r, id: `tat${Date.now()}` }] });
    onClose();
  };
  return (
    <Modal title={rule ? 'Edit TAT Rule' : 'Add TAT Rule'} wide onClose={onClose}
      footer={<ModalFooter onClose={onClose} onSave={save} disabled={!valid} label={rule ? 'Save TAT' : 'Submit TAT'} />}>
      <p className="muted">Select system and page, pick a TAT type and start, then set the allowed time.</p>
      <div className="form-grid">
        <Field label="System Name">
          <Select value={f.sub} onChange={(e) => setF((s) => ({ ...s, sub: e.target.value, module: '' }))}>
            <option value="">Select system</option>
            {SUBSYSTEMS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </Select>
        </Field>
        <Field label="Page / Section" hint={f.sub && f.module && taken(f.sub, f.module) ? 'This page already has a TAT rule – edit that one instead' : ''}>
          <Select value={f.module} disabled={!f.sub} onChange={(e) => set('module', e.target.value)}>
            <option value="">{f.sub ? 'Select page' : 'Select system first'}</option>
            {f.sub && tatSteps(f.sub).map((m) => <option key={m.key} value={m.key}>{nameOf(f.sub, m.key)}{taken(f.sub, m.key) ? ' (has a rule)' : ''}</option>)}
          </Select>
        </Field>
      </div>

      <h4>TAT type</h4>
      <div className="tat-types">
        {TAT_TYPES.map((t) => (
          <button key={t.key} type="button" disabled={t.off} className={`tat-type${f.unit === t.key ? ' on' : ''}`}
            onClick={() => setF((s) => ({ ...s, unit: t.key, value: String(QUICK[t.key][0]) }))}>
            <b>{t.title}</b><span>{t.note}</span>
          </button>
        ))}
      </div>

      <div className="form-grid">
        <Field label="Start from" span={2}>
          <Select value={f.from} onChange={(e) => set('from', e.target.value)}>
            {Object.entries(TAT_FROM).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
        <Field label={`TAT value (${f.unit})`} span={2}>
          <input type="number" min="1" value={f.value} onChange={(e) => set('value', e.target.value)} />
        </Field>
      </div>
      <div className="chips">
        {QUICK[f.unit].map((n) => (
          <button key={n} type="button" className={value === n ? 'on' : ''} onClick={() => set('value', String(n))}>
            {n} {f.unit === 'hours' ? (n === 1 ? 'hour' : 'hours') : 'min'}
          </button>
        ))}
      </div>

      <div className="tat-preview">
        <b>Preview</b>
        <p>Planned = <b>{TAT_FROM[f.from]}</b> + {value > 0 ? valueText({ ...f, value }) : '…'}</p>
        <div className="tat-preview-row">
          <Field label="Sample start"><input type="datetime-local" value={sample} onChange={(e) => setSample(e.target.value)} /></Field>
          <div><span className="muted">Planned</span><div className="tat-planned">{planned ? fmtWeekDT(planned) : '—'}</div></div>
        </div>
        <p className="muted">Counted with {calendarText(cal)}.</p>
      </div>
    </Modal>
  );
}

/* ═══════════ Working calendar – office hours, weekly off, holidays (whole plant) ═══════════ */
function WorkingCalendar() {
  const { state, saveSettings } = useStore();
  const cal = calendarOf(state.settings);
  const [holiday, setHoliday] = useState('');
  const save = (patch) => saveSettings({ calendar: { ...cal, ...patch } });
  const toggleOff = (d) => save({ offDays: cal.offDays.includes(d) ? cal.offDays.filter((x) => x !== d) : [...cal.offDays, d].sort() });
  const badHours = cal.end <= cal.start;
  return (
    <div className="card">
      <div className="card-title"><h3>Working Calendar</h3><span className="muted">Used by every TAT rule</span></div>
      <div className="form-grid">
        <Field label="Office opens" hint={badHours ? 'Closing time must be after opening time' : ''}>
          <input type="time" value={cal.start} onChange={(e) => e.target.value && save({ start: e.target.value })} />
        </Field>
        <Field label="Office closes"><input type="time" value={cal.end} onChange={(e) => e.target.value && save({ end: e.target.value })} /></Field>
      </div>
      <h4>Weekly off</h4>
      <div className="checks">
        {WEEKDAYS.map((d, i) => <label key={d}><input type="checkbox" checked={cal.offDays.includes(i)} onChange={() => toggleOff(i)} /> {d}</label>)}
      </div>
      <h4>Holidays ({cal.holidays.length})</h4>
      <div className="form-grid">
        <Field label="Add holiday"><input type="date" value={holiday} onChange={(e) => setHoliday(e.target.value)} /></Field>
        <Field label="&nbsp;">
          <button className="btn primary" disabled={!holiday || cal.holidays.includes(holiday)}
            onClick={() => { save({ holidays: [...cal.holidays, holiday].sort() }); setHoliday(''); }}><Ico name="add" />Add</button>
        </Field>
      </div>
      {cal.holidays.length > 0 && (
        <div className="chips">
          {cal.holidays.map((h) => (
            <button key={h} type="button" title="Remove" onClick={() => save({ holidays: cal.holidays.filter((x) => x !== h) })}>
              {new Date(`${h}T00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })} ✕
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ═══════════ Exit TAT – after Final Weighment the truck must leave in time (blocks Gate-Out) ═══════════ */
function ExitTat() {
  const { state, setTat } = useStore();
  const [open, setOpen] = useState({}); // which subsystem section is expanded (down arrow)
  return (
    <>
      <h4>Exit TAT (after Final Weighment)</h4>
      {SUBSYSTEMS.map((s) => {
        const t = tatOf(state.settings, s.key);
        const inside = state.advices.filter((a) => a.type === s.key).map((a) => exitTat(a, state.settings)).filter(Boolean);
        const late = inside.filter((x) => x.late).length;
        const isOpen = !!open[s.key];
        return (
          <div className="card pcard" key={s.key}>
            <div className="pcard-head" onClick={() => setOpen({ ...open, [s.key]: !isOpen })} aria-expanded={isOpen}>
              <svg className={isOpen ? '' : 'closed'} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="6 9 12 15 18 9" />
              </svg>
              <span className="pcard-ic">{SUB_ICON[s.key]}</span>
              <div className="pcard-t">
                <b>{s.label}</b>
                <span>Exit TAT: {Number(t.exitMin) ? minText(Number(t.exitMin)) : 'Off'} · {inside.length} inside · {late} late</span>
              </div>
            </div>

            {isOpen && (
              <div className="form-grid" style={{ padding: '0 16px 16px' }}>
                <Field label="Exit TAT after Final Weighment (minutes) *" hint={Number(t.exitMin) ? `= ${minText(Number(t.exitMin))}` : 'TAT is off – no re-weighment check'}>
                  <input type="number" min="0" step="5" value={t.exitMin}
                    onChange={(e) => setTat(s.key, { exitMin: e.target.value === '' ? '' : Math.max(0, Number(e.target.value)) })} />
                </Field>
                <Field label="Right now">
                  <input disabled value={`${inside.length} truck(s) inside after final weighment · ${late} late (re-weighment needed)`} />
                </Field>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
