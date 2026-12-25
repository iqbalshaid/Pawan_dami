// Commercial estimate printed from Invoice & Document Verification.
// It is intentionally separate from the statutory Tax Invoice.
import { companyOf, inWords } from './poPdf.js';
import { printPdf } from './printPdf.js';

// product name without its size: "MS Pipe 96 X 48" → "MS Pipe" (size and type have their own columns)
const baseName = (desc) => { const d = String(desc || '').trim(); return d.replace(/\s*[([].*$/, '').replace(/\s+\d.*$/, '').trim() || d; };

const clean = (v) => String(v ?? '').replace(/₹/g, 'Rs. ').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x00-\xFF]/g, '');
const money = (v) => (Number(v) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (v) => (Number(v) || 0).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const dmy = (value) => {
  const date = new Date(value || Date.now());
  return Number.isNaN(date.getTime()) ? '' : `${String(date.getDate()).padStart(2, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${date.getFullYear()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
};

/** Print the commercial estimate with the same item-wise calculation used in Billing. */
export async function downloadEstimate(a, state, paper = 'a4') {
  // Sales estimates are saved before the final tax bill; older Sales records
  // keep the same calculation on `billing`. Purchase keeps it on Accounts.
  const b = a.estimate || a.billing || a.accounts?.estimate;
  if (!b) throw new Error('Save the item-wise calculation first, then print the estimate.');
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const co = companyOf(state.settings);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: paper === 'a5' ? 'a5' : 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  // the whole layout is drawn for A4 and scaled by k for A5 (A5 landscape is 0.707 of the A4 width)
  const k = paper === 'a5' ? pageWidth / 841.89 : 1;
  const contentW = 676 * k;                          // every table is exactly this wide (compact columns, larger text) and centred on the page
  const margin = (pageWidth - contentW) / 2;
  const grid = { theme: 'grid', styles: { fontSize: 10 * k, cellPadding: 3 * k, lineColor: [70, 70, 70], lineWidth: 0.45 * k, textColor: 20, valign: 'middle' }, tableWidth: contentW, margin: { left: margin, right: margin } };
  const savedLines = Array.isArray(b.lines) && b.lines.length ? b.lines : a.items.map((item, index) => ({
    index, desc: item.desc, size: item.size, grade: item.grade, qty: index ? 0 : b.qty, rate: b.rate, finalRate: b.rate, basic: index ? 0 : b.basic,
  }));
  const detailed = savedLines.some((line) => line.finalRate != null);
  const totalQty = Number(b.qty) || savedLines.reduce((sum, line) => sum + (Number(line.qty) || 0), 0);
  const materialValue = Number(b.basic) || 0;
  const finalRate = totalQty ? materialValue / totalQty : Number(b.rate) || 0;
  const basicRates = [...new Set(savedLines.map((line) => Number(line.rate) || 0).filter((rate) => rate > 0))];
  const basicRateSummary = basicRates.length > 1 ? basicRates.map(money).join('\n') : money(basicRates[0] || b.rate);
  const estimateKind = a.type === 'purchase' ? 'PURCHASE' : 'SALES'; // printed on the line above ESTIMATE

  doc.setFont(undefined, 'bold'); doc.setFontSize(17 * k);
  doc.text(clean(co.name), margin, 32 * k);
  doc.setFontSize(13 * k); doc.text(estimateKind, pageWidth / 2, 17 * k, { align: 'center' });
  doc.setFontSize(18 * k); doc.text('ESTIMATE', pageWidth / 2, 34 * k, { align: 'center' });
  doc.setFont(undefined, 'normal'); doc.setFontSize(10 * k);
  doc.text(clean(co.address), margin, 47 * k);
  if (co.gstin) doc.text(`GSTIN: ${clean(co.gstin)}`, margin, 60 * k);
  doc.setLineWidth(0.8 * k); doc.line(margin, 69 * k, pageWidth - margin, 69 * k);

  autoTable(doc, {
    ...grid, startY: 78 * k,
    body: [[
      { content: `Party Name\n${clean(a.party || a.billingInfo?.party || '-')}`, styles: { fontStyle: 'bold', cellWidth: contentW - 430 * k } },
      { content: `Advice No.\n${clean(a.no || '-')}`, styles: { cellWidth: 100 * k } },
      { content: `Vehicle No.\n${clean(a.transport?.vehicle || '-')}`, styles: { cellWidth: 110 * k } },
      { content: `Date & Time\n${dmy(b.time)}`, styles: { cellWidth: 90 * k } },
      { content: `Estimate Ref.\nEST/${clean(a.no || '-')}`, styles: { cellWidth: 130 * k } },
    ]],
  });

  if (a.type === 'purchase') {
    // Billed = quantity on the supplier bill entered at Vehicle Arrival; Received = First weighment − Final weighment
    const billed = Math.round((a.items || []).reduce((t, i) => t + (Number(i.reqQty) || Number(i.planQty) || 0), 0) * 1000) / 1000;
    const first = Number(a.tare?.weight);
    const last = Number(a.final?.weight);
    const hasWt = Number.isFinite(first) && Number.isFinite(last) && a.tare?.weight != null && a.final?.weight != null;
    const received = hasWt ? Math.abs(first - last) / 1000 : (a.grn?.netQty != null ? Number(a.grn.netQty) : null);
    autoTable(doc, {
      ...grid, startY: doc.lastAutoTable.finalY + 8 * k,
      body: [[
        { content: `Billed Quantity\n${qty(billed)} MT`, styles: { fontStyle: 'bold', cellWidth: contentW / 3 } },
        { content: `Received Quantity\n${received != null ? `${qty(received)} MT` : '-'}`, styles: { fontStyle: 'bold', cellWidth: contentW / 3 } },
        { content: `Difference\n${received != null ? `${qty(Math.round((received - billed) * 1000) / 1000)} MT` : '-'}`, styles: { fontStyle: 'bold' } },
      ]],
    });
  }
  const rows = savedLines.map((line, index) => {
    const basicRate = Number(line.rate) || 0;
    const difference = Number(line.diff) || 0;
    const loading = (Number(line.loading) || 0) + (Number(line.jl) || 0); // loading column also carries the J/L extra charge
    const rowFinalRate = detailed ? Number(line.finalRate) || (basicRate + difference + loading) : basicRate;
    const amount = Number(line.basic) || (Number(line.qty) || 0) * rowFinalRate;
    return [
      String(index + 1), clean(baseName(line.desc) || 'Goods'), clean(line.size || '-'), clean(line.grade || 'Regular'),
      line.pcs ? String(line.pcs) : '-', qty(line.qty), money(basicRate), money(difference), money(loading), money(rowFinalRate), money(amount),
    ];
  });
  rows.push([
    { content: 'Total', colSpan: 5, styles: { fontStyle: 'bold', halign: 'right' } },
    { content: `${qty(totalQty)} MT`, styles: { fontStyle: 'bold', halign: 'right' } },
    { content: basicRateSummary, styles: { fontStyle: 'bold', halign: 'right' } },
    { content: money(b.gauge), styles: { fontStyle: 'bold', halign: 'right' } },
    { content: money((Number(b.extra) || 0) + (Number(b.jlExtra) || 0)), styles: { fontStyle: 'bold', halign: 'right' } },
    { content: money(finalRate), styles: { fontStyle: 'bold', halign: 'right' } },
    { content: money(materialValue), styles: { fontStyle: 'bold', halign: 'right' } },
  ]);
  autoTable(doc, {
    ...grid, startY: doc.lastAutoTable.finalY,
    head: [['S. No.', 'Item', 'Size Description', 'Type', 'Pcs', 'Qty. (MT)', 'Basic Rate', 'Diff.', 'Loading', 'Final Rate', 'Amount']],
    headStyles: { fillColor: [255, 255, 255], textColor: 20, fontStyle: 'bold', halign: 'center' },
    body: rows,
    columnStyles: { 0: { cellWidth: 36 * k, halign: 'center' }, 1: { cellWidth: 72 * k }, 2: { cellWidth: 100 * k }, 3: { cellWidth: 52 * k }, 4: { cellWidth: 36 * k, halign: 'right' }, 5: { cellWidth: 52 * k, halign: 'right' }, 6: { cellWidth: 66 * k, halign: 'right' }, 7: { cellWidth: 62 * k, halign: 'right' }, 8: { cellWidth: 56 * k, halign: 'right' }, 9: { cellWidth: 66 * k, halign: 'right' }, 10: { cellWidth: contentW - 598 * k, halign: 'right' } },
  });

  const summary = [
    ['Material Value', money(materialValue)],
    ...(Number(b.freight) ? [['Freight / Transport Charges', money(b.freight)]] : []), // shown only when freight is really part of this estimate
    ['Insurance', money(b.other)],
    ['Taxable Value', money(b.taxable)],
    [`GST @ ${Number(b.gstPct) || 0}%`, money(b.gstAmt)],
    ['Grand Total', money(b.total)],
  ];
  const summaryRows = summary.map(([label, value], index) => index === 0
    ? [{ content: `Amount in words\n${clean(inWords(b.total))}`, rowSpan: summary.length, styles: { fontStyle: 'bold', valign: 'top' } }, label, value]
    // The row-spanned amount-in-words cell is already present on these rows.
    // Do not insert an empty cell here, otherwise the amount shifts outside the table.
    : [label, value]);
  autoTable(doc, {
    ...grid, startY: doc.lastAutoTable.finalY,
    body: summaryRows,
    columnStyles: { 0: { cellWidth: 'auto' }, 1: { cellWidth: 'wrap', halign: 'right' }, 2: { cellWidth: 'wrap', halign: 'right', fontStyle: 'bold' } },   // label and amount columns fit their text; the amount-in-words cell takes the rest
  });
  const t = b.transport?.enabled ? b.transport : null;
  if (t) {
    // shown for information only – not part of the grand total above
    autoTable(doc, {
      ...grid, startY: doc.lastAutoTable.finalY + 10 * k,
      head: [[{ content: 'Transport / Freight details (not included in the grand total)', colSpan: 7, styles: { halign: 'left' } }], ['Transporter', 'LR No.', 'Freight Rate (/MT)', 'Freight Amount', 'Freight Advance', 'TDS', 'Net Amount']],
      headStyles: { fillColor: [255, 255, 255], textColor: 20, fontStyle: 'bold', halign: 'center' },
      body: [[clean(t.transporter || a.transport?.name || '-') + (t.vehicle ? `\n${clean(t.vehicle)}` : ''), clean(t.lrNo || t.billNo || '-'), money(t.rate), money(t.amount), money(t.advance), money(t.tds), { content: money(t.net), styles: { fontStyle: 'bold' } }]],
      columnStyles: { 0: { cellWidth: 150 * k }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' } },
    });
  }
  doc.setFontSize(10 * k); doc.setFont(undefined, 'normal');
  doc.text('This is a commercial estimate and not a tax invoice.', margin, doc.lastAutoTable.finalY + 18 * k);
  doc.setFont(undefined, 'bold'); doc.text(`For ${clean(co.name)}`, pageWidth - margin, doc.lastAutoTable.finalY + 18 * k, { align: 'right' });
  doc.setFont(undefined, 'normal');
  printPdf(doc);
}
