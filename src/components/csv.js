// Small CSV helpers for master "CSV import" (Products, Vendors) and template download.

/**
 * Parse CSV text into objects keyed by header. Handles quotes, "" and separators inside quotes.
 * The separator is a comma, or a semicolon / tab when the first line uses those (Excel in some regions).
 * `isHeader(cells)` (optional) – the header is the first of the top 15 lines it accepts, so title lines
 * above the table (e.g. "Order Received – Report") are skipped; without it, or if none matches, line 1.
 */
export function parseCsv(text, isHeader) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  const s = text.replace(/^﻿/, '');
  const first = s.split(/\r?\n/, 1)[0] || '';
  const count = (ch) => first.split(ch).length - 1;
  const sep = count('\t') > count(',') && count('\t') >= count(';') ? '\t' : count(';') > count(',') ? ';' : ',';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rowsToObjects(rows, isHeader);
}

/** Rows (arrays of cell texts, from CSV or .xlsx) → objects keyed by the header row (see parseCsv for `isHeader`). */
export function rowsToObjects(rows, isHeader) {
  const lines = rows.map((r) => r.map((x) => String(x ?? ''))).filter((r) => r.some((x) => x.trim() !== ''));
  const at = isHeader ? Math.max(0, lines.slice(0, 15).findIndex((r) => isHeader(r.map((h) => h.trim())))) : 0;
  const [head, ...body] = lines.slice(at);
  if (!head) return [];
  const keys = head.map((h) => h.trim());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}

const esc = (v) => {
  const t = String(v ?? '');
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

/** CSV text (header row + rows) – what downloadCsv saves and what a column-filtered import is re-read from. */
export const toCsv = (headers, rows = []) => [headers, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');

/** Download rows (array of arrays) with a header row as a .csv file. */
export function downloadCsv(filename, headers, rows = []) {
  const text = toCsv(headers, rows);
  const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Read a picked file as text. */
export const readFileText = (file) =>
  new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = fail;
    r.readAsText(file);
  });
