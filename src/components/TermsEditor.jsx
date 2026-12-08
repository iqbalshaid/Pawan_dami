import React from 'react';
import Ico from './Icon.jsx';

/**
 * Edit the standard Terms & Conditions of a PO format: groups (e.g. "Commercial T & C", "General T & C"), each with
 * numbered lines. value = [{ heading, lines: [string] }]; onChange gets the new list.
 */
export default function TermsEditor({ value, onChange }) {
  const groups = Array.isArray(value) ? value : [];
  const setGroup = (g, patch) => onChange(groups.map((x, n) => (n === g ? { ...x, ...patch } : x)));
  const setLine = (g, l, text) => setGroup(g, { lines: groups[g].lines.map((t, n) => (n === l ? text : t)) });
  return (
    <div className="terms-edit">
      {groups.map((grp, g) => (
        <div className="terms-group" key={g}>
          <div className="po-term">
            <input className="terms-heading" value={grp.heading} onChange={(e) => setGroup(g, { heading: e.target.value })} placeholder="Heading, e.g. Commercial T & C" />
            <button className="icon-btn" title="Remove this whole group" onClick={() => confirm(`Remove “${grp.heading || 'this group'}” and all its terms?`) && onChange(groups.filter((_, n) => n !== g))}>✕</button>
          </div>
          {grp.lines.map((t, l) => (
            <div className="po-term" key={l}>
              <span>{l + 1}.</span>
              <input value={t} autoFocus={!t} onChange={(e) => setLine(g, l, e.target.value)} placeholder="e.g. Payment: within 30 days from the date of supply" />
              <button className="icon-btn" title="Remove" onClick={() => setGroup(g, { lines: grp.lines.filter((_, n) => n !== l) })}>✕</button>
            </div>
          ))}
          <button className="btn sm" onClick={() => setGroup(g, { lines: [...grp.lines, ''] })}><Ico name="add" />Add Term</button>
        </div>
      ))}
      <button className="btn sm" onClick={() => onChange([...groups, { heading: '', lines: [''] }])}><Ico name="add" />Add Heading</button>
    </div>
  );
}

/** Clean a terms list before saving: trimmed, empty lines and empty groups dropped. */
export const cleanTerms = (groups) =>
  (Array.isArray(groups) ? groups : [])
    .map((x) => ({ heading: String(x.heading || '').trim(), lines: (x.lines || []).map((t) => String(t).trim().replace(/\s+/g, ' ')).filter(Boolean) }))
    .filter((x) => x.heading || x.lines.length);
