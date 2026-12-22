// One order's complete truck-wise dispatch / receipt report.
import { companyOf } from './poPdf.js';
import { printPdf } from './printPdf.js';

// jsPDF's built-in fonts are Latin-1 only.
const text = (value) => String(value ?? '').replace(/₹/g, 'Rs. ').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x00-\xFF]/g, '') || '-';
const amount = (value) => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const quantity = (value) => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const day = (value) => {
  const date = new Date(value || '');
  return Number.isNaN(date.getTime()) ? text(value) : `${String(date.getDate()).padStart(2, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${date.getFullYear()}`;
};

/** Open a printer-friendly, order-wise report containing every dispatched / received truck. */
export async function printOrderDispatchReport(info, state) {
  const purchase = info.sub === 'purchase';
  const noun = purchase ? 'RECEIPT' : 'DISPATCH';
  const partyLabel = purchase ? 'Supplier Name' : 'Party Name';
  const orderLabel = purchase ? 'Purchase Order No.' : 'Sales Order No.';
  const qtyLabel = purchase ? 'Received Quantity (MT)' : 'Dispatch Quantity (MT)';
  const lines = info.lines || [];
  const rates = [...new Set((info.o?.items || []).map((item) => Number(item.baseRate ?? item.rate) || 0).filter((rate) => rate > 0))];
  const basicRate = rates.length ? rates.map((rate) => `Rs. ${amount(rate)}/MT`).join(' / ') : (info.rate > 0 ? `Rs. ${amount(info.rate)}/MT` : '-');
  const ordered = Number(info.ordered) || 0;
  const extraTotal = Math.max(0, Math.round((Number(info.done) - ordered) * 1000) / 1000);
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const width = doc.internal.pageSize.getWidth();
  const margin = 40;
  const company = companyOf(state.settings);

  doc.setFont(undefined, 'bold'); doc.setFontSize(16);
  doc.text(text(company.name), margin, 38);
  doc.setFontSize(15); doc.text(`${purchase ? 'PURCHASE' : 'SALES'} ${noun} REPORT`, width - margin, 38, { align: 'right' });
  doc.setFont(undefined, 'normal'); doc.setFontSize(9);
  doc.text(text(company.address), margin, 52);
  doc.setLineWidth(0.8); doc.line(margin, 64, width - margin, 64);

  const grid = {
    theme: 'grid', margin: { left: margin, right: margin },
    styles: { fontSize: 9, cellPadding: 5, lineColor: [80, 80, 80], lineWidth: 0.4, textColor: 20, valign: 'middle' },
  };
  autoTable(doc, {
    ...grid, startY: 76,
    body: [[
      { content: `${partyLabel}\n${text(info.party)}`, styles: { fontStyle: 'bold', cellWidth: 170 } },
      { content: `${orderLabel}\n${text(info.ref)}`, styles: { fontStyle: 'bold', cellWidth: 130 } },
      { content: `Order Quantity\n${quantity(info.ordered)} MT${extraTotal > 0 ? '\n ' : ''}`, styles: { fontStyle: 'bold', cellWidth: 115 }, extraLabel: extraTotal > 0 ? `Extra: ${quantity(extraTotal)} MT` : '' },
      { content: `Basic Rate\n${text(basicRate)}`, styles: { fontStyle: 'bold', cellWidth: 170 } },
    ]],
    // only the extra quantity is written in red
    didDrawCell: (d) => {
      if (d.section !== 'body' || !d.cell.raw?.extraLabel) return;
      const lh = d.cell.styles.fontSize * 1.15;
      doc.setTextColor(200, 0, 0); doc.setFont(undefined, 'bold');
      doc.text(d.cell.raw.extraLabel, d.cell.x + d.cell.padding('left'), d.cell.y + d.cell.padding('top') + 2 * lh, { baseline: 'top' });
      doc.setTextColor(0, 0, 0);
    },
  });

  const rows = lines.map((line, index) => [
    String(index + 1), day(line.date), text(line.vehicle), text(line.billNo), quantity(line.qty),
  ]);
  if (!rows.length) rows.push(['', 'No completed truck movement yet', '', '', '']);
  rows.push([
    { content: `Total ${noun.toLowerCase()} quantity`, colSpan: 4, styles: { fontStyle: 'bold', halign: 'right' } },
    { content: `${quantity(info.done)} MT`, styles: { fontStyle: 'bold', halign: 'right' } },
  ]);
  autoTable(doc, {
    ...grid, startY: doc.lastAutoTable.finalY + 14,
    head: [['S. No.', 'Date', 'Truck Number', 'Bill No.', qtyLabel]],
    headStyles: { fillColor: [245, 247, 250], textColor: 20, fontStyle: 'bold', halign: 'center' },
    body: rows,
    columnStyles: { 0: { cellWidth: 55, halign: 'center' }, 1: { cellWidth: 120 }, 2: { cellWidth: 130 }, 3: { cellWidth: 90 }, 4: { halign: 'right' } },
  });
  doc.setFontSize(8); doc.setFont(undefined, 'normal');
  doc.text(`Printed on ${day(new Date())}`, margin, doc.lastAutoTable.finalY + 18);
  printPdf(doc);
}
