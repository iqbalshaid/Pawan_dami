import React, { useEffect, useRef, useState } from 'react';
import { downloadCsv, parseCsv, readFileText, rowsToObjects, toCsv } from './csv.js';
import { readXlsxRows } from './xlsx.js';
import Ico from './Icon.jsx';
import { Modal } from './ui.jsx';

/*
 * Shared data in / out for list pages.
 *  <ExportButtons title filename columns rows />  → "CSV" and "PDF" download of exactly what the table shows.
 *     columns = [[header, (row) => value], ...]
 *  <ImportButtons format={{ filename, headers, sample }} onImport={(rows) => result} />
 *     → "Download Format" (CSV with the headers + example rows) and "Import CSV" (parses the picked file and
 *       hands the rows, keyed by header, to onImport). onImport returns { tone, text } to show, or nothing.
 */

const stamp = () => new Date().toISOString().slice(0, 10);
const plain = (v) => (v == null ? '' : typeof v === 'number' ? v : String(v));

// The PDF's built-in font only has Western characters: swap the few symbols this app uses for plain text.
const pdfText = (v) =>
  String(v ?? '')
    .replace(/₹\s?/g, 'Rs. ')
    .replace(/[→➜]/g, '->')
    .replace(/[✔✓]/g, 'OK')
    .replace(/[✕✖]/g, 'x')
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...')
    .replace(/•/g, '*')
    .replace(/·/g, '|')
    .replace(/[^\x00-\xFF]/g, '');

export async function downloadPdf({ title, filename, headers, rows, subtitle }) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: headers.length > 6 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  doc.setFontSize(14);
  doc.text(pdfText(`Pawan Putra Tubes – ${title}`), 40, 40);
  doc.setFontSize(9);
  doc.setTextColor(100);
  doc.text(pdfText(`${subtitle ? subtitle + ' · ' : ''}${rows.length} row(s) · ${new Date().toLocaleString('en-IN')}`), 40, 56);
  autoTable(doc, {
    startY: 68,
    head: [headers.map(pdfText)],
    body: rows.map((r) => r.map(pdfText)),
    styles: { fontSize: headers.length > 12 ? 6.5 : 8, cellPadding: 3, overflow: 'linebreak' },
    headStyles: { fillColor: [31, 41, 55], textColor: 255 },
    alternateRowStyles: { fillColor: [245, 247, 250] },
    margin: { left: 40, right: 40 },
    didDrawPage: (d) => {
      doc.setFontSize(8);
      doc.setTextColor(140);
      doc.text(`Page ${doc.getNumberOfPages()}`, d.settings.margin.left, doc.internal.pageSize.getHeight() - 16);
    },
  });
  doc.save(`${filename}-${stamp()}.pdf`);
}

/** A button that opens a small menu of actions. items = [{ label, icon?, hint?, onClick, disabled? }]; icon = an <Ico> name. */
export function Dropdown({ label, icon, items, disabled }) {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false); // open the menu leftwards when the button is near the right edge
  const box = useRef(null);
  const toggle = () => {
    const r = box.current?.getBoundingClientRect();
    setAlignRight(!!r && r.left + 200 > window.innerWidth);
    setOpen(!open);
  };
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <span className="dd" ref={box}>
      <button type="button" className="btn" disabled={disabled} aria-haspopup="menu" aria-expanded={open} onClick={toggle}>
        {icon && <Ico name={icon} />}{label} <span className="dd-caret" aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="dd-menu" role="menu" style={alignRight ? { left: 'auto', right: 0 } : undefined}>
          {items.map((it) => (
            <button key={it.label} type="button" role="menuitem" disabled={it.disabled} title={it.hint}
              onClick={() => { setOpen(false); it.onClick(); }}>
              {it.icon && <Ico name={it.icon} />}{it.label}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

/**
 * "Which columns?" popup used by every Export and Import: tick the columns, then confirm.
 *   columns = [label, …]; locked = labels that must stay ticked (the import needs them).
 *   onConfirm(selectedLabels) – labels in their original order.
 */
export function ColumnPicker({ title, hint, columns, locked = [], confirmLabel, onConfirm, onClose, initial }) {
  const [on, setOn] = useState(() => new Set(initial || columns));
  const flip = (c) => setOn((s) => { const n = new Set(s); n.has(c) ? n.delete(c) : n.add(c); return n; });
  const keep = columns.filter((c) => on.has(c) || locked.includes(c));
  return (
    <Modal title={title} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!keep.length} onClick={() => onConfirm(keep)}>{confirmLabel} ({keep.length})</button></>}>
      {hint && <p className="muted" style={{ marginTop: 0 }}>{hint}</p>}
      <div className="colpick-tools">
        <button type="button" className="btn sm" onClick={() => setOn(new Set(columns))}>Select all</button>
        <button type="button" className="btn sm" onClick={() => setOn(new Set(locked))}>Clear</button>
        <span className="muted">{keep.length} of {columns.length} columns</span>
      </div>
      <div className="colpick">
        {columns.map((c) => (
          <label key={c} className={locked.includes(c) ? 'lock' : ''}>
            <input type="checkbox" checked={on.has(c) || locked.includes(c)} disabled={locked.includes(c)} onChange={() => flip(c)} />
            <span>{c}{locked.includes(c) && <small> (required)</small>}</span>
          </label>
        ))}
      </div>
    </Modal>
  );
}

/** "Export ▾" → PDF / CSV of exactly the rows and columns given. */
export function ExportButtons({ title, filename, columns, rows, subtitle }) {
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState(null); // 'pdf' | 'csv' while the column popup is open
  // only the ticked columns, in table order
  const subset = (keep) => {
    const cols = columns.filter((c) => keep.includes(c[0]));
    return { headers: cols.map((c) => c[0]), data: rows.map((r) => cols.map((c) => plain(c[1](r)))) };
  };
  const run = async (keep) => {
    const kind = pick;
    setPick(null);
    const { headers, data } = subset(keep);
    if (kind === 'csv') return downloadCsv(`${filename}-${stamp()}.csv`, headers, data);
    setBusy(true);
    try { await downloadPdf({ title, filename, headers, rows: data, subtitle }); }
    catch (e) { alert(`Could not make the PDF: ${e.message}`); }
    finally { setBusy(false); }
  };
  return (
    <>
    <Dropdown
      label={busy ? 'Exporting…' : 'Export'}
      icon="export"
      disabled={!rows.length || busy}
      items={[
        { label: 'PDF file', icon: 'pdf', hint: 'Choose the columns, then download this list as PDF', onClick: () => setPick('pdf') },
        { label: 'CSV file (Excel)', icon: 'csv', hint: 'Choose the columns, then download this list as CSV – opens in Excel', onClick: () => setPick('csv') },
      ]}
    />
    {pick && (
      <ColumnPicker title={`Export ${pick === 'pdf' ? 'PDF' : 'CSV'} – choose columns`} hint={`${rows.length} row(s) will be exported with the columns you tick.`}
        columns={columns.map((c) => c[0])} confirmLabel="Export" onConfirm={run} onClose={() => setPick(null)} />
    )}
    </>
  );
}

/**
 * "Import ▾" → Download Format / Upload CSV.
 *  format   = { filename, headers, sample, required } – the format file, and columns the upload must have; or
 *  onFormat = () => void – a page that builds its own format file (e.g. Inventory with today's stock).
 *  onImport = (rows) => void – rows of the uploaded CSV, keyed by header; or
 *  onFile   = (file) => void – a page that reads the file itself.
 *  sources  = optional [{ key, label, hint, required, onImport, detect?(headers), preview?(rows, fileName) }]
 *             – `preview` replaces the column picker: the source maps the file's columns itself and shows what goes where. – "Where is this file from?" is asked before the
 *             file is picked (e.g. our own format / AutoRocket Lead To Order export); the chosen source's
 *             `required` columns and `onImport` are used instead of the ones above.
 */
export function ImportButtons({ format, onFormat, onImport, onFile, sources, extra = [] }) {
  const ref = useRef(null);
  const [up, setUp] = useState(null); // the picked file, waiting for "which columns to import?"
  const [fmt, setFmt] = useState(false); // "which columns in the format file?"
  const [asking, setAsking] = useState(false); // "where is this file from?" open
  const [srcKey, setSrcKey] = useState(null); // nothing pre-selected – the user must say where the file is from
  const src = sources?.find((s) => s.key === srcKey);
  const required = (src ? src.required : format?.required) || [];
  const pick = async (file) => {
    try {
      // a source that knows its columns finds its header line itself (title lines above the table are skipped).
      // Excel files (.xlsx) are read too – first sheet only.
      const isXlsx = /\.xlsx$/i.test(file.name);
      if (/\.xls$/i.test(file.name)) return alert('Old Excel (.xls) files cannot be read. Open it in Excel and save as .xlsx or CSV.');
      const rows = isXlsx ? rowsToObjects(await readXlsxRows(file), src?.detect) : parseCsv(await readFileText(file), src?.detect);
      if (!rows.length) return alert('The file has no rows.');
      const missing = required.filter((h) => !(h in rows[0]));
      if (missing.length) {
        // wrong source chosen? another source that recognises these columns (e.g. AutoRocket export) is offered instead
        const other = sources?.find((s) => s !== src && s.detect?.(Object.keys(rows[0])));
        if (other && window.confirm(`This file does not have the columns of "${src.label}" (${missing.join(', ')} missing).\n\nIt looks like a "${other.label}" file. Import it as that?`)) {
          setSrcKey(other.key);
          return setUp({ file, rows, headers: Object.keys(rows[0]), source: other });
        }
        return alert(`Wrong format – column(s) missing: ${missing.join(', ')}.${src && src !== sources[0] ? ` Is this really a ${src.label} file?` : ' Use Import → Download Format.'}`);
      }
      setUp({ file, rows, headers: Object.keys(rows[0]), source: src });
    } catch (e) {
      alert(`Could not read the file: ${e.message}`);
    }
  };
  // only the ticked columns go on to the page's own import code
  const doImport = async (keep) => {
    const { file, rows, source } = up;
    setUp(null);
    try {
      if (onFile) {
        const text = toCsv(keep, rows.map((r) => keep.map((k) => r[k])));
        return await onFile(new File(['\ufeff' + text], file.name, { type: 'text/csv' }));
      }
      await ((source || src)?.onImport || onImport)(rows.map((r) => Object.fromEntries(keep.map((k) => [k, r[k]]))));
    } catch (e) {
      alert(`Could not import: ${e.message}`);
    }
  };
  const doFormat = (keep) => {
    setFmt(false);
    const idx = keep.map((h) => format.headers.indexOf(h));
    downloadCsv(format.filename, keep, (format.sample || []).map((r) => idx.map((i) => r[i])));
  };
  return (
    <>
      <Dropdown
        label="Import"
        icon="import"
        items={[
          { label: 'Download Format', icon: 'format', hint: 'CSV file with the right columns – fill it in Excel', onClick: () => (format ? setFmt(true) : onFormat()) },
          { label: 'Upload CSV / Excel', icon: 'upload', hint: 'Pick the filled CSV or Excel (.xlsx) file, then choose the columns to import', onClick: () => (sources ? setAsking(true) : ref.current?.click()) },
          ...extra,
        ]}
      />
      <input ref={ref} type="file" accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; f && pick(f); }} />
      {asking && (
        <Modal title="Where is this file from?" onClose={() => setAsking(false)}
          footer={<><button className="btn" onClick={() => setAsking(false)}>Cancel</button><button className="btn primary" disabled={!src} onClick={() => { setAsking(false); ref.current?.click(); }}>Continue – pick file</button></>}>
          <div className="src-pick" role="radiogroup">
            {sources.map((s) => (
              <label key={s.key} className={srcKey === s.key ? 'on' : ''}>
                <input type="radio" name="import-src" checked={srcKey === s.key} onChange={() => setSrcKey(s.key)} />
                <span><b>{s.label}</b>{s.hint && <small>{s.hint}</small>}</span>
              </label>
            ))}
          </div>
        </Modal>
      )}
      {fmt && (
        <ColumnPicker title="Download Format – choose columns" hint="The format file will have only the columns you tick. Required columns cannot be removed."
          columns={format.headers} locked={required} confirmLabel="Download" onConfirm={doFormat} onClose={() => setFmt(false)} />
      )}
      {/* a source that maps its own columns (e.g. AutoRocket) shows what goes where instead of a column picker */}
      {up && up.source?.preview && (
        <Modal title={`Import – ${up.source.label}`} wide onClose={() => setUp(null)}
          footer={<><button className="btn" onClick={() => setUp(null)}>Cancel</button><button className="btn primary" onClick={() => doImport(up.headers)}>Import</button></>}>
          {up.source.preview(up.rows, up.file.name)}
        </Modal>
      )}
      {up && !up.source?.preview && (
        <ColumnPicker title="Import – choose columns" hint={`${up.rows.length} row(s) found in ${up.file.name}. Only the ticked columns are imported.`}
          columns={up.headers} locked={required} confirmLabel="Import" onConfirm={doImport} onClose={() => setUp(null)} />
      )}
    </>
  );
}

/** Small closable message line ({ tone, text }) – after an import, a blocked delete … */
export const ImportMsg = ({ msg, clear }) =>
  msg ? <div className={`alert ${msg.tone}`} onClick={clear} title="Click to close">{msg.text}</div> : null;
