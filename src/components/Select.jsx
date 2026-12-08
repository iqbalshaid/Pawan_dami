import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * Drop-in replacement for <select> with a search box (search box on every list).
 * Takes the same props and <option> children; onChange gets { target: { value } } like a native select.
 * The closed box is a real <select> (so every existing style still applies) – its native popup is
 * suppressed and our own searchable list opens instead.
 */
const text = (n) => (n == null || n === false ? '' : Array.isArray(n) ? n.map(text).join('') : typeof n === 'object' ? text(n.props?.children) : String(n));

function collect(children, out = []) {
  React.Children.forEach(children, (c) => {
    if (!c || !c.type) return;
    if (c.type === React.Fragment) collect(c.props.children, out);
    else if (c.type === 'optgroup') collect(c.props.children, out);
    else if (c.type === 'option') {
      const label = text(c.props.children);
      out.push({ value: c.props.value != null ? String(c.props.value) : label, label, disabled: !!c.props.disabled });
    }
  });
  return out;
}

const SEARCH_FROM = 1; // search box on every dropdown

export default function Select({ value, onChange, children, className, style, disabled, ...rest }) {
  const opts = useMemo(() => collect(children), [children]);
  const cur = opts.find((o) => o.value === String(value ?? '')) || opts[0];
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const [pos, setPos] = useState(null);
  const box = useRef(null);
  const pop = useRef(null);
  const qIn = useRef(null);
  const searchable = opts.length >= SEARCH_FROM;
  const list = opts.filter((o) => !q.trim() || o.label.toLowerCase().includes(q.trim().toLowerCase()));

  const openIt = () => {
    if (disabled || !box.current) return;
    const r = box.current.getBoundingClientRect();
    const h = Math.min(320, 56 + Math.max(opts.length, 1) * 36);
    const up = window.innerHeight - r.bottom < h && r.top > window.innerHeight - r.bottom;
    setPos({ left: r.left, width: Math.max(r.width, 180), ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) });
    setQ(''); setHi(Math.max(0, opts.findIndex((o) => o === cur)));
    setOpen(true);
  };
  const close = () => setOpen(false);
  const pick = (o) => {
    if (!o || o.disabled) return;
    close();
    if (o.value !== String(value ?? '')) onChange?.({ target: { value: o.value }, currentTarget: { value: o.value } });
  };

  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (!box.current?.contains(e.target) && !pop.current?.contains(e.target)) close(); };
    const scroll = (e) => { if (!pop.current?.contains(e.target)) close(); };
    document.addEventListener('mousedown', away);
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', close);
    if (searchable) setTimeout(() => qIn.current?.focus(), 0);
    return () => {
      document.removeEventListener('mousedown', away);
      window.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', close);
    };
  }, [open, searchable]);

  const listKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, list.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(list[hi]); }
    else if (e.key === 'Escape' || e.key === 'Tab') close();
  };
  const triggerKey = (e) => {
    if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); open ? close() : openIt(); }
  };

  return (
    <div className="ssel" ref={box} style={style}>
      <select {...rest} className={className} disabled={disabled} value={cur?.value ?? ''} onChange={() => {}}
        onMouseDown={(e) => { e.preventDefault(); e.currentTarget.focus(); open ? close() : openIt(); }} onKeyDown={triggerKey}>
        {cur ? <option value={cur.value}>{cur.label}</option> : <option value="" />}
      </select>
      {open && pos && createPortal(
        <div className="ssel-pop" ref={pop} style={pos} onKeyDown={listKey}>
          {searchable && <input ref={qIn} className="ssel-q" value={q} placeholder="Search…" autoComplete="off" onChange={(e) => { setQ(e.target.value); setHi(0); }} />}
          <ul className="ssel-list">
            {list.length === 0 && <li className="none">No match</li>}
            {list.map((o, i) => (
              <li key={`${o.value}-${i}`} className={`${i === hi ? 'hi' : ''}${o === cur ? ' on' : ''}${o.disabled ? ' off' : ''}`}
                onMouseDown={(e) => { e.preventDefault(); pick(o); }} onMouseEnter={() => setHi(i)}>{o.label || '—'}</li>
            ))}
          </ul>
        </div>,
        document.body,
      )}
    </div>
  );
}
