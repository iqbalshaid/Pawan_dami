// Transporter register: freight of purchase estimates, kept apart from the party (supplier) amount.
import { companyOf } from './poPdf.js';
import { printPdf } from './printPdf.js';

const clean = (v) => String(v ?? '').replace(/₹/g, 'Rs. ').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x00-\xFF]/g, '');
const money = (v) => (Number(v) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (v) => (Number(v) || 0).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const dmy = (value) => {
  const d = new Date(value || '');
  return Number.isNaN(d.getTime()) ? '' : `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getFullYear()).slice(2)}`;
};
export { money as tMoney, qty as tQty, dmy as tDate };

/** One register line per purchase advice whose estimate has freight. The party amount (estimate total) never includes the freight. */
export function transportRowsOf(advices) {
  const advances = new Map((advices || []).map((a) => [a.id, a.transportPaidAmt]));
  return (advices || [])
    .filter((a) => a.type === 'purchase' && a.estimate?.transport?.enabled)
    .map((a) => {
      const t = a.estimate.transport;
      return {
        id: a.id, adviceNo: a.no, date: a.estimate.time || a.date, party: a.party || '', voucher: a.accounts?.billNo || a.gateIn?.invoiceNo || a.arrival?.billNo || '',
        qty: Number(a.estimate.qty) || 0, rate: Number(t.rate) || 0, partyAmount: Number(a.estimate.total) || 0,
        billNo: t.billNo || '', amount: Number(t.amount) || 0, advance: Number(t.advance) || 0, tds: Number(t.tds) || 0, net: Number(t.net) || 0,
        lrNo: t.lrNo || t.billNo || a.arrival?.biltyNo || '', transporter: (t.transporter || a.transport?.name || '').trim() || '—', vehicle: t.vehicle || a.transport?.vehicle || '',
        paid: a.transportPayment || a.accounts?.transportPayment || null,
      };
    })
    .map((r) => {
      // part payments are kept as a running total on the advice (transportPaidAmt); a line is paid once the net amount is covered
      const done = r.paid ? Math.max(0, r.net) : Math.min(Math.max(0, r.net), Number(advances.get(r.id)) || 0);
      return { ...r, paidAmt: Math.round(done * 100) / 100, due: r.paid ? 0 : Math.round(Math.max(0, r.net - done) * 100) / 100 };
    })
    .sort((x, y) => String(x.date).localeCompare(String(y.date)));
}
export const sumOf = (rows, key) => Math.round(rows.reduce((s, r) => s + (Number(r[key]) || 0), 0) * 100) / 100;

/** Print one transporter's register (same layout as the purchase register). */
export async function printTransportRegister(name, rows, state) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const co = companyOf(state.settings);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const w = doc.internal.pageSize.getWidth();
  doc.setFont(undefined, 'bold'); doc.setFontSize(14); doc.text(clean(co.name).toUpperCase(), 30, 32);
  doc.setFontSize(11); doc.text('Transporter Register', 30, 48);
  doc.setFont(undefined, 'normal'); doc.setFontSize(10); doc.text(`Transporter: ${clean(name)}`, 30, 62);
  doc.text(`Printed on ${dmy(new Date())}`, w - 30, 62, { align: 'right' });
  const body = rows.map((r) => [
    dmy(r.date), clean(r.party), 'Purchase', clean(r.voucher || '-'), qty(r.qty), money(r.rate),
    money(r.amount), money(r.advance), money(r.tds), money(r.net), clean(r.lrNo || '-'), clean(r.transporter), clean(r.vehicle || '-'),
  ]);
  body.push([
    { content: 'Grand Total', colSpan: 4, styles: { fontStyle: 'bold', halign: 'right' } },
    { content: `${qty(sumOf(rows, 'qty'))} MT`, styles: { fontStyle: 'bold', halign: 'right' } }, '',
        ...['amount', 'advance', 'tds', 'net'].map((k) => ({ content: money(sumOf(rows, k)), styles: { fontStyle: 'bold', halign: 'right' } })),
    '', '', '',
  ]);
  autoTable(doc, {
    startY: 72, theme: 'grid', margin: { left: 30, right: 30 },
    styles: { fontSize: 7.5, cellPadding: 3, lineColor: [70, 70, 70], lineWidth: 0.4, textColor: 20, valign: 'middle' },
    head: [['Date', 'Particulars', 'Voucher Type', 'Voucher No.', 'Quantity', 'Rate', 'Freight Amount', 'Freight Advance', 'TDS', 'Net Amount', 'LR. No.', 'Despatch Through', 'Vehicle No.']],
    headStyles: { fillColor: [255, 255, 255], textColor: 20, fontStyle: 'bold', halign: 'center' },
    body,
    columnStyles: { 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' }, 7: { halign: 'right' }, 8: { halign: 'right' }, 9: { halign: 'right' } },
  });
  printPdf(doc);
}
