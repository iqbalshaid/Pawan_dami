import { materialText, netText, rateOfAdvice, plannedTotal, loadedTotal } from '../components/ui.jsx';
import { fmtDT } from '../components/format.js';
import { orderRefText } from '../data.js';
import { printPdf } from './printPdf.js';

// jsPDF's built-in fonts are Latin-1 only
const t = (v) => String(v ?? '—').replace(/₹/g, 'Rs. ').replace(/[–—]/g, '-').replace(/[^\x00-\xFF]/g, '') || '—';
const wt = (w) => (w && typeof w.weight === 'number' ? `${w.weight.toLocaleString('en-IN')} kg` : w ? 'See slip photo' : 'Not done');

/**
 * Print a one-page slip of a truck record (PDF in the print dialog) – works for every step:
 * Advice, Gate-In, Weighments, Loading / Unloading, GRN, Gate-Out …
 * opts: { title: heading of the slip, rate: show the rate (Accounts / Invoice people only), weights: show the weighments }
 */
export async function printTruckSlip(a, state, opts = {}) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const w = doc.internal.pageSize.getWidth();
  const buy = a.type === 'purchase';

  doc.setFontSize(16); doc.setFont(undefined, 'bold');
  doc.text('M/s Pawan Putra Tubes', w / 2, 50, { align: 'center' });
  doc.setFontSize(9); doc.setFont(undefined, 'normal'); doc.setTextColor(100);
  doc.text('Urla Guma Road, Borjhara, Urla, Raipur, Chhattisgarh', w / 2, 66, { align: 'center' });
  doc.setTextColor(0); doc.setFontSize(14); doc.setFont(undefined, 'bold');
  doc.text(t(String(opts.title || (buy ? 'Unloading Advice' : 'Loading Advice')).toUpperCase()), w / 2, 96, { align: 'center' });
  doc.setLineWidth(0.8); doc.line(40, 106, w - 40, 106);

  const rate = opts.rate ? rateOfAdvice(a, state) : 0;
  const rows = [
    ['Advice No.', a.no],
    ['Date', fmtDT(a.arrival?.time || a.date)],
    [buy ? 'Supplier' : 'Party', a.party],
    ['Order Ref', orderRefText(a)],
    ['Vehicle No.', a.transport?.vehicle],
    ['Transporter', a.transport?.name],
    ['Driver', [a.transport?.driver, a.transport?.mobile].filter(Boolean).join(' · ')],
    ['Bilty / LR', a.gateIn?.biltyNo || a.arrival?.biltyNo],
    ['Material', materialText(a)],
    [buy ? 'Planned Unloading Qty' : 'Planned Loading Qty', plannedTotal(a) || ''],
    ...(a.loading?.end ? [[buy ? 'Unloaded Qty' : 'Loaded Qty', loadedTotal(a) || '']] : []),
    ...(rate ? [['Rate (Rs./MT)', rate.toLocaleString('en-IN')]] : []),
    ...(opts.weights && (a.tare || a.final) ? [
      [`First Weighment (${buy ? 'loaded' : 'empty'} vehicle)`, wt(a.tare)],
      [`Final Weighment (${buy ? 'empty' : 'loaded'} vehicle)`, wt(a.final)],
      ['Net Weight', a.tare && a.final ? netText(a) : 'Not done'],
    ] : []),
    ...(a.grn ? [['GRN No.', a.grn.grnNo], ['Quality', a.grn.quality], ['GRN Qty', a.grn.qty]] : []),
    ...(a.billing?.invoiceNo ? [['Invoice No.', a.billing.invoiceNo]] : []),
    ...(a.dispatch?.gatePassNo ? [['Gate Pass No.', a.dispatch.gatePassNo]] : []),
    ['Status', a.stage],
  ].map(([k, v]) => [t(k), t(v === 0 ? '0' : v || '—')]);

  autoTable(doc, {
    startY: 122, body: rows, theme: 'grid', styles: { fontSize: 10, cellPadding: 6 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 170, fillColor: [243, 246, 250] } },
  });
  const y = Math.min(doc.lastAutoTable.finalY + 70, doc.internal.pageSize.getHeight() - 40);
  doc.setFontSize(9); doc.setFont(undefined, 'normal');
  [['Prepared by', 40], ['Security / Gate', w / 2 - 50], ['Driver', w - 160]].forEach(([label, x]) => { doc.line(x, y, x + 120, y); doc.text(label, x, y + 12); });
  doc.setTextColor(120); doc.text(`Printed ${fmtDT(new Date().toISOString())}`, 40, doc.internal.pageSize.getHeight() - 20);
  printPdf(doc);
}
