// Small text / date / money helpers used across pages.

/** "18 Nov, 10:30" */
export const fmtDT = (iso) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

/** "18 Nov 2026" */
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

/** "18 Nov, 10:30 · Ramesh" – when a step was done and by whom */
export const doneBy = (time, by) => `${fmtDT(time)} · ${by || ''}`;

/** "₹ 61,500" */
export const inr = (n) => '₹ ' + Math.round(Number(n) || 0).toLocaleString('en-IN');

/** Current time as an ISO string (saved on records). */
export const nowISO = () => new Date().toISOString();

/** Lower-case, trimmed text – for case-insensitive compare ("MT" = " mt "). */
export const lc = (s) => String(s || '').trim().toLowerCase();

/** "Fri, 27 Nov, 10:19 am" */
export const fmtWeekDT = (d) => new Date(d).toLocaleString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
