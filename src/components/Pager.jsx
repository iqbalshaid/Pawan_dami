import React, { useState } from 'react';

export const PAGE_SIZE = 10;

/**
 * 10 rows per page. const { shown, pager } = usePaged(rows);  → draw `shown`, then put {pager} under the table.
 * The page number is kept inside the last page when the list gets shorter (filter / tab change / delete).
 */
export function usePaged(rows, size = PAGE_SIZE) {
  const [p, setP] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(p, pages - 1);
  const shown = size === Infinity ? rows : rows.slice(page * size, page * size + size);
  const pager = rows.length > size && (
    <div className="pager">
      <span>{page * size + 1}–{Math.min(rows.length, page * size + size)} of {rows.length}</span>
      <button className="btn sm" disabled={page === 0} onClick={() => setP(page - 1)}>‹ Previous</button>
      <b>Page {page + 1} / {pages}</b>
      <button className="btn sm" disabled={page >= pages - 1} onClick={() => setP(page + 1)}>Next ›</button>
    </div>
  );
  return { shown, pager };
}
