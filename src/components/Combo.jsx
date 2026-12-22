import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// A size can be entered as 50*25, 50×25, 50 X 25, or 50X25. Normalise those
// separator styles before matching the suggestion list.
const searchKey = (value) => String(value || '').toLowerCase().replace(/[×*]/g, 'x').replace(/[^a-z0-9]/g, '');

/**
 * Type-or-pick box (replaces the browser's plain <datalist>): a styled list under the input,
 * filtered while typing. Any text is still allowed – the list is only a suggestion.
 *   <Combo value={v} onChange={(text) => …} options={['A', 'B']} placeholder="…" />
 * The list is drawn on top of the page (not inside the card), so a card / modal that scrolls never cuts it off.
 * It follows the input when the page scrolls or a phone's keyboard opens, opening upwards when there is no room below.
 */
export default function Combo({ value, onChange, options = [], placeholder, maxOptions = 50, ...rest }) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(-1);
  const [pos, setPos] = useState(null);
  const box = useRef(null);
  const pop = useRef(null);
  const q = (value || '').trim().toLowerCase();
  const list = [...new Set(options.filter(Boolean))].filter((o) => !q || o.toLowerCase().includes(q) || searchKey(o).includes(searchKey(q))).slice(0, maxOptions);
  const show = open && list.length > 0;

  // place the list under (or over) the input, inside the visible part of the screen
  const place = () => {
    const el = box.current?.querySelector('input');
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vh = window.visualViewport?.height || window.innerHeight; // smaller while a phone keyboard is open
    const below = vh - r.bottom - 8;
    const above = r.top - 8;
    const up = below < 160 && above > below;
    const max = Math.max(120, Math.min(260, up ? above : below));
    setPos({ left: r.left, width: r.width, maxHeight: max, ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) });
  };
  useLayoutEffect(() => { if (show) place(); }, [show, list.length]);
  useEffect(() => {
    if (!show) return undefined;
    const away = (e) => { if (!box.current?.contains(e.target) && !pop.current?.contains(e.target)) setOpen(false); };
    const move = (e) => { if (!pop.current?.contains(e.target)) place(); };
    document.addEventListener('pointerdown', away);
    window.addEventListener('scroll', move, true);
    window.addEventListener('resize', place);
    window.visualViewport?.addEventListener('resize', place);
    return () => {
      document.removeEventListener('pointerdown', away);
      window.removeEventListener('scroll', move, true);
      window.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('resize', place);
    };
  }, [show]);

  const pick = (o) => { onChange(o); setOpen(false); setHi(-1); };
  const key = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, list.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter' && open && hi >= 0 && list[hi]) { e.preventDefault(); pick(list[hi]); }
    else if (e.key === 'Escape' || e.key === 'Tab') setOpen(false);
  };
  return (
    <div className="combo" ref={box}>
      <input {...rest} value={value} placeholder={placeholder} autoComplete="off"
        onChange={(e) => { onChange(e.target.value); setOpen(true); setHi(-1); }}
        onFocus={() => setOpen(true)} onKeyDown={key} />
      {options.length > 0 && (
        <svg className="combo-ar" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
          onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen((o) => !o)}><polyline points="6 9 12 15 18 9" /></svg>
      )}
      {show && pos && createPortal(
        <ul className="combo-list" ref={pop} style={pos}>
          {list.map((o, i) => (
            // mouse: keep the focus in the input; a tap / click picks (a finger that scrolls the list does not)
            <li key={o} className={i === hi ? 'hi' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o)} onMouseEnter={() => setHi(i)}>{o}</li>
          ))}
        </ul>,
        document.body,
      )}
    </div>
  );
}
