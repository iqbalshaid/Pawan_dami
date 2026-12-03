import React, { useEffect, useRef, useState } from 'react';

/**
 * Type-or-pick box (replaces the browser's plain <datalist>): a styled list under the input,
 * filtered while typing. Any text is still allowed – the list is only a suggestion.
 *   <Combo value={v} onChange={(text) => …} options={['A', 'B']} placeholder="…" />
 */
export default function Combo({ value, onChange, options = [], placeholder, ...rest }) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(-1);
  const box = useRef(null);
  const q = (value || '').trim().toLowerCase();
  const list = [...new Set(options.filter(Boolean))].filter((o) => !q || o.toLowerCase().includes(q)).slice(0, 50);
  useEffect(() => {
    const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, []);
  const pick = (o) => { onChange(o); setOpen(false); setHi(-1); };
  const key = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, list.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter' && open && hi >= 0 && list[hi]) { e.preventDefault(); pick(list[hi]); }
    else if (e.key === 'Escape') setOpen(false);
  };
  return (
    <div className="combo" ref={box}>
      <input {...rest} value={value} placeholder={placeholder} autoComplete="off"
        onChange={(e) => { onChange(e.target.value); setOpen(true); setHi(-1); }}
        onFocus={() => setOpen(true)} onKeyDown={key} />
      {options.length > 0 && <svg className="combo-ar" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" onMouseDown={(e) => { e.preventDefault(); setOpen((o) => !o); }}><polyline points="6 9 12 15 18 9" /></svg>}
      {open && list.length > 0 && (
        <ul className="combo-list">
          {list.map((o, i) => (
            <li key={o} className={i === hi ? 'hi' : ''} onMouseDown={(e) => { e.preventDefault(); pick(o); }} onMouseEnter={() => setHi(i)}>{o}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
