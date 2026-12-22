import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * Drop-in replacement for <select> with a search box (search box on every list).
 * Takes the same props and <option> children; onChange gets { target: { value } } like a native select.
 * The closed box is a real <select> (so every existing style still applies). It does not take taps / clicks itself
 * (a cover on top does) – so a phone never opens its own picker – and our own searchable list opens instead.
 *
 * Phones / tablets (touch screen): the list opens as a panel near the top of the screen with a dark backdrop, the
 * keyboard only comes up when the search box is tapped, and the list stays open while the keyboard opens / the page
 * moves (on a phone that changes the window size and scrolls, which used to close the list at once).
 */
const text = (n) => (n == null || n === false ? '' : Array.isArray(n) ? n.map(text).join('') : typeof n === 'object' ? text(n.props?.children) : String(n));
// Product sizes may be typed as 50*25, 50×25, 50 X 25, or 50X25. Treat all
// of these separators alike so the dropdown can find the same master item.
const searchKey = (value) => String(value || '').toLowerCase().replace(/[×*]/g, 'x').replace(/[^a-z0-9]/g, '');

function collect(children, out = []) {
  React.Children.forEach(children, (c) => {
    if (!c || !c.type) return;
    if (c.type === React.Fragment) collect(c.props.children, out);
    else if (c.type === 'optgroup') collect(c.props.children, out);
    else if (c.type === 'option') {
      const label = text(c.props.children);
      out.push({ value: c.props.value != null ? String(c.props.value) : label, label, search: c.props['data-search'] || label, disabled: !!c.props.disabled });
    }
  });
  return out;
}

const SEARCH_FROM = 1; // search box on every dropdown
/** Touch screen (phone / tablet) – no mouse pointer. */
const isTouch = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

export default function Select({ value, onChange, children, className, style, disabled, allowCustom, onCreate, ...rest }) {
  const opts = useMemo(() => collect(children), [children]);
  const curVal = String(value ?? '');
  const cur = opts.find((o) => o.value === curVal) || (allowCustom && curVal ? { value: curVal, label: curVal, search: curVal } : opts[0]);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const [pos, setPos] = useState(null);
  const [sheet, setSheet] = useState(false); // touch screen → panel near the top
  const box = useRef(null);
  const sel = useRef(null);
  const pop = useRef(null);
  const qIn = useRef(null);
  const searchable = opts.length >= SEARCH_FROM;
  const query = q.trim();
  const list = opts.filter((o) => !query || o.label.toLowerCase().includes(query.toLowerCase()) || searchKey(o.search).includes(searchKey(query)));
  // allowCustom: a typed value that is not in the list can still be used
  if ((allowCustom || onCreate) && query && !opts.some((o) => o.label.toLowerCase() === query.toLowerCase())) list.push({ value: query, label: query, search: query, custom: true });

  const openIt = () => {
    if (disabled || !box.current) return;
    const touch = isTouch();
    setSheet(touch);
    if (!touch) {
      const r = box.current.getBoundingClientRect();
      const h = Math.min(320, 56 + Math.max(opts.length, 1) * 36);
      const up = window.innerHeight - r.bottom < h && r.top > window.innerHeight - r.bottom;
      setPos({ left: r.left, width: Math.max(r.width, 180), ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) });
    } else setPos({});
    setQ(''); setHi(Math.max(0, opts.findIndex((o) => o === cur)));
    setOpen(true);
  };
  const close = () => setOpen(false);
  const pick = (o) => {
    if (!o || o.disabled) return;
    close();
    sel.current?.focus({ preventScroll: true });
    if (o.custom && onCreate) { const nid = onCreate(o.value); if (nid) onChange?.({ target: { value: nid }, currentTarget: { value: nid } }); return; }
    if (o.value !== String(value ?? '')) onChange?.({ target: { value: o.value }, currentTarget: { value: o.value } });
  };

  useEffect(() => {
    if (!open) return undefined;
    if (sheet) {
      // phone / tablet: the backdrop closes it; keyboard / scrolling must not
      const esc = (e) => { if (e.key === 'Escape') close(); };
      document.addEventListener('keydown', esc);
      return () => document.removeEventListener('keydown', esc);
    }
    const away = (e) => { if (!box.current?.contains(e.target) && !pop.current?.contains(e.target)) close(); };
    const scroll = (e) => { if (!pop.current?.contains(e.target)) close(); };
    document.addEventListener('pointerdown', away);
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', close);
    if (searchable) setTimeout(() => qIn.current?.focus(), 0);
    return () => {
      document.removeEventListener('pointerdown', away);
      window.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', close);
    };
  }, [open, searchable, sheet]);

  const listKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, list.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(list[hi]); }
    else if (e.key === 'Escape' || e.key === 'Tab') close();
  };
  const triggerKey = (e) => {
    if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); open ? close() : openIt(); }
  };

  const items = (
    <ul className="ssel-list">
      {list.length === 0 && <li className="none">No match</li>}
      {list.map((o, i) => (
        <li key={`${o.value}-${i}`} className={`${i === hi ? 'hi' : ''}${o === cur ? ' on' : ''}${o.disabled ? ' off' : ''}`}
          // mouse: keep the focus where it is; a tap / click picks (a finger that scrolls the list does not)
          onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o)} onMouseEnter={() => !sheet && setHi(i)}>{o.custom ? (onCreate ? `+ Add item “${o.label}”` : `Use “${o.label}”`) : (o.label || '—')}</li>
      ))}
    </ul>
  );

  return (
    <div className="ssel" ref={box} style={style}>
      {/* A tap on the field's <label> sends a click to the <select>, which opens the phone's own picker:
          stop that and open our list instead. */}
      <select {...rest} ref={sel} className={className} disabled={disabled} value={cur?.value ?? ''} onChange={() => {}} onKeyDown={triggerKey}
        onMouseDown={(e) => e.preventDefault()} onClick={(e) => { e.preventDefault(); if (!open) openIt(); }}>
        {cur ? <option value={cur.value}>{cur.label}</option> : <option value="" />}
      </select>
      {/* takes the tap / click instead of the <select>, so the phone's own picker never opens
          (preventDefault: the click must not reach the field's <label>, which would pass it on to the <select>) */}
      {!disabled && <span className="ssel-hit" aria-hidden="true" onClick={(e) => { e.preventDefault(); sel.current?.focus({ preventScroll: true }); open ? close() : openIt(); }} />}
      {open && pos && createPortal(
        sheet ? (
          <div className="ssel-back" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
            <div className="ssel-pop sheet" ref={pop} onKeyDown={listKey} role="dialog">
              <div className="ssel-sheet-head">
                <b>{cur?.label && cur.value !== '' ? cur.label : 'Select'}</b>
                <button type="button" className="icon-btn" aria-label="Close" onClick={close}>✕</button>
              </div>
              {searchable && (opts.length > 6 || allowCustom || onCreate) && <input ref={qIn} className="ssel-q" value={q} placeholder="Search…" autoComplete="off" onChange={(e) => { setQ(e.target.value); setHi(0); }} />}
              {items}
            </div>
          </div>
        ) : (
          <div className="ssel-pop" ref={pop} style={pos} onKeyDown={listKey}>
            {searchable && <input ref={qIn} className="ssel-q" value={q} placeholder="Search…" autoComplete="off" onChange={(e) => { setQ(e.target.value); setHi(0); }} />}
            {items}
          </div>
        ),
        document.body,
      )}
    </div>
  );
}
