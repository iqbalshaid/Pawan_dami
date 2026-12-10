import React, { useState } from 'react';
import Select from './Select.jsx';

const dayOf = (d) => {
  if (!d) return '';
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return String(d).slice(0, 10);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

/**
 * Filter bar for a list: search text, party and a date range.
 *   const { rows: shown, bar, reset } = useListFilter(rows, { text: (r) => '…', party: (r) => r.party, date: (r) => r.date, partyLabel: 'All Parties' });
 *   {bar}  … render `shown` …
 * `text` = everything the search box looks in, `party` / `date` can be left out to drop that filter. `reset()` clears all (e.g. on a tab change).
 */
export function useListFilter(rows, { text, party, date, partyLabel = 'All Parties', placeholder = 'Search…' }) {
  const [q, setQ] = useState('');
  const [p, setP] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const parties = party ? [...new Set(rows.map(party).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b))) : [];
  const needle = q.trim().toLowerCase();
  const filtered = rows.filter((r) => {
    if (needle && !String(text(r) || '').toLowerCase().includes(needle)) return false;
    if (p && party(r) !== p) return false;
    if (date && (from || to)) {
      const d = dayOf(date(r));
      if (!d || (from && d < from) || (to && d > to)) return false;
    }
    return true;
  });
  const active = !!(q || p || from || to);
  const reset = () => { setQ(''); setP(''); setFrom(''); setTo(''); };
  const bar = (
    <div className="toolbar so-filters list-filter">
      <input placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
      {party && (
        <Select value={p} onChange={(e) => setP(e.target.value)}>
          <option value="">{partyLabel}</option>
          {parties.map((x) => <option key={x} value={x}>{x}</option>)}
        </Select>
      )}
      {date && (
        <>
          <label className="lf-date"><span>From</span><input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="lf-date"><span>To</span><input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
        </>
      )}
      {active && <button type="button" className="btn sm" onClick={reset}>Clear filters</button>}
    </div>
  );
  return { rows: filtered, bar, reset, active };
}
