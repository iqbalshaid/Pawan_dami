import React, { useState } from 'react';
import Select from './Select.jsx';

export const PAGE_SIZE = 10;
const SIZES = [10, 25, 50, 100];

/** Page numbers to show: first, last, the current one and its neighbours, "…" for the gaps – e.g. 1 … 5 6 7 … 24 */
function pageList(page, pages) {
  const keep = new Set([0, pages - 1, page - 1, page, page + 1]);
  if (page < 2) { keep.add(2); keep.add(3); }
  if (page > pages - 3) { keep.add(pages - 3); keep.add(pages - 4); }
  const nums = [...keep].filter((n) => n >= 0 && n < pages).sort((a, b) => a - b);
  const out = [];
  nums.forEach((n, i) => { if (i && n - nums[i - 1] > 1) out.push('…' + n); out.push(n); });
  return out;
}

/**
 * 10 rows per page (the user can pick 10 / 25 / 50 / 100). const { shown, pager } = usePaged(rows);  → draw `shown`, then put {pager} under the table.
 * The page number is kept inside the last page when the list gets shorter (filter / tab change / delete).
 * A fixed `size` (e.g. Infinity inside popups) is used as given, without the rows-per-page choice.
 */
export function usePaged(rows, size) {
  const [p, setP] = useState(0);
  const [own, setOwn] = useState(PAGE_SIZE);
  const fixed = size !== undefined;
  const per = fixed ? size : own;
  const pages = Math.max(1, Math.ceil(rows.length / per));
  const page = Math.min(p, pages - 1);
  const shown = per === Infinity ? rows : rows.slice(page * per, page * per + per);
  const pager = rows.length > (fixed ? per : PAGE_SIZE) && (
    <nav className="pager" aria-label="Pages">
      <span className="pager-info">
        {page * per + 1}–{Math.min(rows.length, page * per + per)} of {rows.length}
        {!fixed && (
          <label className="pager-size">Rows
            <Select value={String(own)} onChange={(e) => { setOwn(Number(e.target.value)); setP(0); }} aria-label="Rows per page">
              {SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          </label>
        )}
      </span>
      {pages > 1 && (
        <span className="pager-nav">
          <button type="button" className="btn sm" disabled={page === 0} onClick={() => setP(page - 1)} aria-label="Previous page">‹</button>
          {pageList(page, pages).map((n) => (typeof n === 'string'
            ? <span key={n} className="pager-gap">…</span>
            : <button type="button" key={n} className={`btn sm pager-num${n === page ? ' on' : ''}`} aria-current={n === page ? 'page' : undefined} onClick={() => setP(n)}>{n + 1}</button>))}
          <button type="button" className="btn sm" disabled={page >= pages - 1} onClick={() => setP(page + 1)} aria-label="Next page">›</button>
        </span>
      )}
    </nav>
  );
  return { shown, pager };
}
