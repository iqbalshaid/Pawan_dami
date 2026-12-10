import { materialText, netText } from '../components/ui.jsx';
import { fmtDT } from '../components/format.js';
import { printPdf } from './printPdf.js';

// jsPDF's built-in fonts are Latin-1 only
const t = (v) => String(v ?? '—').replace(/₹/g, 'Rs. ').replace(/[–—]/g, '-').replace(/[^\x00-\xFF]/g, '') || '—';

/** Print the gate pass of a sales truck (PDF in the print dialog) (Gate Pass No., truck, party, material, invoice, e-way bill). */
export async function downloadGatePass(a) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const w = doc.internal.pageSize.getWidth();

  doc.setFontSize(16); doc.setFont(undefined, 'bold');
  doc.text('M/s Pawan Putra Tubes', w / 2, 50, { align: 'center' });
  doc.setFontSize(9); doc.setFont(undefined, 'normal'); doc.setTextColor(100);
  doc.text('Urla Guma Road, Borjhara, Urla, Raipur, Chhattisgarh', w / 2, 66, { align: 'center' });
  doc.setTextColor(0); doc.setFontSize(14); doc.setFont(undefined, 'bold');
  doc.text('GATE PASS', w / 2, 96, { align: 'center' });
  doc.setLineWidth(0.8); doc.line(40, 106, w - 40, 106);

  const total = a.billing?.total != null ? 'Rs. ' + Math.round(a.billing.total).toLocaleString('en-IN') : '';
  const rows = [
    ['Gate Pass No.', a.dispatch?.gatePassNo],
    ['Date', a.dispatch?.time ? fmtDT(a.dispatch.time) : ''],
    ['Advice No.', a.no],
    ['Party', a.party],
    ['Vehicle No.', a.transport?.vehicle],
    ['Transporter', a.transport?.name],
    ['Driver', [a.transport?.driver, a.transport?.mobile].filter(Boolean).join(' · ')],
    ['Material', materialText(a)],
    ['Net Weight', netText(a)],
    ['Invoice No.', a.billing?.invoiceNo],
    ['E-Way Bill', a.billing?.ewayBill],
    ['Invoice Value', total],
    ['Issued by', a.dispatch?.by],
  ].map(([k, v]) => [t(k), t(v || '—')]);

  autoTable(doc, {
    startY: 122,
    body: rows,
    theme: 'grid',
    styles: { fontSize: 10, cellPadding: 6 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 140, fillColor: [243, 246, 250] } },
  });

  const y = doc.lastAutoTable.finalY + 70;
  doc.setFontSize(9); doc.setFont(undefined, 'normal');
  [['Issued by', 40], ['Security / Gate', w / 2 - 50], ['Driver', w - 160]].forEach(([label, x]) => {
    doc.line(x, y, x + 120, y);
    doc.text(label, x, y + 12);
  });

  printPdf(doc); // opens the print dialog
}
