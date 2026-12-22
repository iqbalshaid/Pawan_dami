// Party bills register: every bill of one party with what is paid / received and what is pending (Party Payment tab).
import { companyOf } from './poPdf.js';
import { printPdf } from './printPdf.js';

const clean = (v) => String(v ?? '').replace(/₹/g, 'Rs. ').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x00-\xFF]/g, '');
const money = (v) => (Number(v) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (value) => {
  const d = new Date(value || '');
  return Number.isNaN(d.getTime()) ? '' : `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getFullYear()).slice(2)}`;
};

/**
 * rows: [{ no, advice, date, total, advance, paid, tds, pending, status }] – oldest bill first.
 * sales = true → "received", else "paid".
 */
export async function printPartyRegister(name, rows, sales, state) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const co = companyOf(state.settings);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const w = doc.internal.pageSize.getWidth();
  const got = sales ? 'Received' : 'Paid';
  doc.setFont(undefined, 'bold'); doc.setFontSize(14); doc.text(clean(co.name).toUpperCase(), 30, 32);
  doc.setFontSize(11); doc.text(sales ? 'Party Bills - Receivable Register' : 'Party Bills - Payable Register', 30, 48);
  doc.setFont(undefined, 'normal'); doc.setFontSize(10); doc.text(`${sales ? 'Party' : 'Supplier'}: ${clean(name)}`, 30, 62);
  doc.text(`Printed on ${dmy(new Date())}`, w - 30, 62, { align: 'right' });
  const sum = (k) => Math.round(rows.reduce((t, r) => t + (Number(r[k]) || 0), 0) * 100) / 100;
  const body = rows.map((r, i) => [String(i + 1), clean(r.no), dmy(r.date), clean(r.advice), money(r.total), money(r.advance), money(r.paid), money(r.tds), money(r.pending), clean(r.status)]);
  body.push([
    { content: 'Total', colSpan: 4, styles: { fontStyle: 'bold', halign: 'right' } },
    ...['total', 'advance', 'paid', 'tds', 'pending'].map((k) => ({ content: money(sum(k)), styles: { fontStyle: 'bold', halign: 'right' } })), '',
  ]);
  autoTable(doc, {
    startY: 72, theme: 'grid', margin: { left: 30, right: 30 },
    styles: { fontSize: 8.5, cellPadding: 4, lineColor: [70, 70, 70], lineWidth: 0.4, textColor: 20, valign: 'middle' },
    head: [['#', 'Bill No.', 'Date', 'Advice', 'Bill Amount', 'Advance', got, 'TDS', 'Pending', 'Status']],
    headStyles: { fillColor: [255, 255, 255], textColor: 20, fontStyle: 'bold', halign: 'center' },
    body,
    columnStyles: { 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' }, 7: { halign: 'right' }, 8: { halign: 'right' } },
  });
  printPdf(doc);
}
