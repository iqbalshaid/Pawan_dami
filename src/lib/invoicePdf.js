// Tax Invoice of a sales truck as a PDF (A4) – the bill the customer gets with the vehicle.
// Layout (like a standard Indian tax invoice): title → seller / consignee / buyer + invoice details → goods table with charges and GST
// → amount in words → HSN / tax summary → tax in words → PAN, declaration, bank details, signature.
import { linesFor, orderInfo, orderRefText, lineIsItem, termsOf, unitOf } from '../data.js';
import { companyOf, fillTemplate, htmlToPdf, interState, logoOf, safeDoc } from './poPdf.js';
import { printPdf } from './printPdf.js';

// jsPDF's built-in fonts are Latin-1 only
const t = (v) => String(v ?? '').replace(/₹/g, 'Rs. ').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x00-\xFF]/g, '');
const dash = (v) => t(v).trim() || '-';
const money = (n) => (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (d) => {
  if (!d) return '';
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? t(d) : `${String(x.getDate()).padStart(2, '0')}-${String(x.getMonth() + 1).padStart(2, '0')}-${x.getFullYear()}`;
};

// GST state codes (first 2 digits of a GSTIN)
const STATES = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan',
  '09': 'Uttar Pradesh', 10: 'Bihar', 11: 'Sikkim', 12: 'Arunachal Pradesh', 13: 'Nagaland', 14: 'Manipur', 15: 'Mizoram', 16: 'Tripura', 17: 'Meghalaya', 18: 'Assam',
  19: 'West Bengal', 20: 'Jharkhand', 21: 'Odisha', 22: 'Chhattisgarh', 23: 'Madhya Pradesh', 24: 'Gujarat', 26: 'Dadra & Nagar Haveli and Daman & Diu', 27: 'Maharashtra',
  29: 'Karnataka', 30: 'Goa', 31: 'Lakshadweep', 32: 'Kerala', 33: 'Tamil Nadu', 34: 'Puducherry', 35: 'Andaman & Nicobar Islands', 36: 'Telangana', 37: 'Andhra Pradesh',
  38: 'Ladakh',
};
const stateOf = (gstin, name) => {
  const code = String(gstin || '').trim().slice(0, 2);
  const byCode = STATES[code];
  if (byCode) return { name: byCode, code };
  return { name: name || '', code: '' };
};

// ── amount in words (Indian system): 1947673 → "Nineteen Lakh Forty Seven Thousand Six Hundred Seventy Three" ──
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const below100 = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}`);
const below1000 = (n) => (n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ' ' + below100(n % 100) : ''}` : below100(n));
export const rupeesInWords = (amount) => {
  const total = Math.round((Number(amount) || 0) * 100);
  let rupees = Math.floor(total / 100);
  const paise = total % 100;
  const parts = [];
  [[10000000, 'Crore'], [100000, 'Lakh'], [1000, 'Thousand']].forEach(([div, name]) => {
    const q = Math.floor(rupees / div);
    if (q) { parts.push(`${below1000(q)} ${name}`); rupees %= div; }
  });
  if (rupees) parts.push(below1000(rupees));
  const r = parts.join(' ') || 'Zero';
  return `INR ${r}${paise ? ` and ${below100(paise)} Paise` : ''} Only`;
};

// A product may have been entered in an older master as "MS Strip 20-23 x 2.20".
// On a multi-line bill we print its plain product name; a one-item bill keeps its size.
const DIMENSION_AT_END = /\s+(\d+(?:\.\d+)?(?:\s*[-x*×]\s*\d+(?:\.\d+)?)+)\s*(?:mm)?$/i;
const plainProduct = (desc) => String(desc || '').trim().replace(DIMENSION_AT_END, '').trim();
const lineSize = (line) => [line?.size, line?.grade].filter(Boolean).join(' ').trim()
  || (DIMENSION_AT_END.exec(String(line?.desc || '').trim())?.[1] || '');
const itemText = (line, showSize) => {
  const product = plainProduct(line?.desc) || String(line?.desc || '').trim() || 'Goods';
  const size = lineSize(line);
  return showSize && size ? `${product} ${size}` : product;
};
const sourceLine = (a, line) => {
  if (line?.desc) return line;
  return linesFor(a, line?.orderRef)[0] || line || {};
};

/** Data made available to an uploaded Master → Bill Format template. */
export async function invoiceData(a, state) {
  const b = a.billing || {};
  const co = companyOf(state.settings);
  const vendor = (state.vendors || []).find((v) => v.type === 'Sales' && String(v.name || '').trim().toLowerCase() === String(a.party || '').trim().toLowerCase());
  const buyerGst = a.billingInfo?.gst || vendor?.gst || '';
  const buyerSt = stateOf(buyerGst, vendor?.state);
  const igst = interState(co, vendor, buyerGst);
  const info = orderInfo(state.orders || [], state.advices || [], a);
  const order = info?.o;
  const unit = unitOf(state.items || [], a.items?.[0]) || 'MT';
  const master = (state.items || []).find((m) => a.items?.some((i) => lineIsItem(i, m)));
  const hsn = b.hsn || master?.hsn || '';
  const originals = Array.isArray(b.lines) && b.lines.length ? b.lines : (a.items || []);
  // The billing user chooses this for every invoice. Older invoices keep the former full-item display.
  const showSize = b.itemDisplay !== 'name';
  const lines = originals.map((raw, index) => {
    const line = sourceLine(a, raw);
    const qty = Number(raw.qty ?? line.qty ?? b.qty ?? 0);
    const rate = Number(raw.finalRate ?? raw.rate ?? line.rate ?? b.rate ?? 0);
    const amount = Number(raw.basic ?? (qty * rate));
    const product = plainProduct(line.desc) || 'Goods';
    const size = lineSize(line);
    return {
      sn: index + 1, product, diff_type: raw.diffType || '', size: showSize ? size : '', description: itemText(line, showSize), hsn,
      qty: qty.toFixed(3), unit: line.uom || unit, rate: money(rate), amount: money(amount),
    };
  });
  const exWorks = termsOf(a) === 'ex';
  const half = Math.round((Number(b.gstAmt) || 0) * 50) / 100;
  return {
    company_name: co.name, company_address: co.address, company_gstin: co.gstin, company_pan: co.pan,
    company_email: co.email || '', company_phone: co.phone || '', logo: (await logoOf(state.settings)) || '',
    buyer_name: a.billingInfo?.party || a.party || '', buyer_address: a.billingInfo?.address || vendor?.address || '', buyer_gstin: buyerGst,
    buyer_state: buyerSt.name, buyer_state_code: buyerSt.code, consignee_name: a.billingInfo?.party || a.party || '',
    consignee_address: a.shipTo || order?.shipTo || a.billingInfo?.address || vendor?.address || '',
    invoice_no: b.invoiceNo || '', invoice_date: dmy(b.time), delivery_note: a.no || '', order_no: orderRefText(a) || order?.no || '',
    order_date: dmy(order?.date), customer_ref: order?.custRef || '', eway_bill: b.ewayBill || '', gate_pass_no: a.dispatch?.gatePassNo || '',
    vehicle_no: a.transport?.vehicle || '', transporter: a.transport?.name || '', destination: a.shipTo || order?.shipTo || '',
    payment_terms: order?.paymentTerms || '', freight_terms: exWorks ? 'EX-Works' : 'FOR',
    items: lines, total_qty: Number(b.qty || lines.reduce((sum, line) => sum + Number(line.qty), 0)).toFixed(3),
    taxable: money(b.taxable), freight: money(b.freight), other: money(b.other), cgst: money(half), sgst: money(Number(b.gstAmt) - half),
    igst: money(b.gstAmt), tax_total: money(b.gstAmt), grand_total: money(b.total), amount_words: rupeesInWords(b.total), tax_words: rupeesInWords(b.gstAmt),
    intra_state: !igst, inter_state: igst,
  };
}

export const invoiceFormatOf = (settings) => (settings?.invoiceFormat?.html ? settings.invoiceFormat : null);
export async function invoiceHtml(a, state, html) {
  return safeDoc(fillTemplate(html, await invoiceData(a, state)));
}

/** Preview record for Master → Bill Format. */
export const SAMPLE_INVOICE = {
  type: 'sales', no: 'SLS-0001', date: new Date().toISOString(), party: 'Sample Customer Pvt. Ltd.', orderRef: 'SO-0001',
  billingInfo: { party: 'Sample Customer Pvt. Ltd.', address: 'Industrial Area, Raipur, Chhattisgarh', gst: '22AAAAA0000A1Z5' },
  shipTo: 'Industrial Area, Raipur, Chhattisgarh', transport: { vehicle: 'CG 04 AB 1234', name: 'Sample Transport' },
  dispatch: { gatePassNo: 'GP-0001', time: new Date().toISOString() },
  items: [{ desc: 'MS Strip', size: '20-23 x 2.20', qty: 10, uom: 'MT', rate: 58000 }],
  billing: { invoiceNo: 'INV/26-27/0001', qty: 10, rate: 58000, taxable: 580000, freight: 0, other: 0, gstPct: 18, gstAmt: 104400, total: 684400, hsn: '72111950', ewayBill: 'EWB-0001', itemDisplay: 'full', time: new Date().toISOString(), lines: [{ desc: 'MS Strip', size: '20-23 x 2.20', qty: 10, rate: 58000, finalRate: 58000, basic: 580000 }] },
};

/**
 * Print the tax invoice of a sales advice `a` (it needs a.billing). `state` = the store state (orders, vendors, items, settings).
 * Bank details are printed when they are in settings.company (bankName, bankAccount, bankIfsc, bankBranch, bankHolder).
 */
export async function downloadInvoice(a, state) {
  const ownFormat = invoiceFormatOf(state.settings);
  if (ownFormat) {
    const doc = await htmlToPdf(await invoiceHtml(a, state, ownFormat.html));
    printPdf(doc);
    return;
  }
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const b = a.billing;
  if (!b) throw new Error('The invoice is not made yet.');
  const co = companyOf(state.settings);
  const bank = state.settings?.company || {};
  const buyerName = a.billingInfo?.party || a.party || '';
  const vendor = (state.vendors || []).find((v) => v.type === 'Sales' && String(v.name || '').trim().toLowerCase() === String(a.party || '').trim().toLowerCase());
  const buyerGst = a.billingInfo?.gst || vendor?.gst || '';
  const buyerSt = stateOf(buyerGst, vendor?.state);
  const sellerSt = stateOf(co.gstin, co.state);
  const igst = interState(co, vendor, buyerGst);
  const info = orderInfo(state.orders, state.advices, a);
  const order = info?.o;
  const unit = unitOf(state.items, a.items[0]) || 'MT';
  const master = (state.items || []).find((m) => a.items.some((i) => lineIsItem(i, m)));
  const hsn = b.hsn || master?.hsn || ''; // the HSN typed on the invoice, else the one in Master → Products

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const w = doc.internal.pageSize.getWidth();
  const M = 28;
  const grid = { theme: 'grid', styles: { fontSize: 8, cellPadding: 3, lineColor: [60, 60, 60], lineWidth: 0.5, textColor: 20, valign: 'top' }, margin: { left: M, right: M } };

  // ── title ──
  doc.setFont(undefined, 'bold'); doc.setFontSize(14);
  doc.text('Tax Invoice', w / 2, 36, { align: 'center' });
  doc.setFont(undefined, 'normal'); doc.setFontSize(8);
  doc.text('(ORIGINAL FOR RECIPIENT)', w - M, 36, { align: 'right' });

  // ── parties (left) + invoice details (right) ──
  const party = (title, name, addr, gst, st) => ({
    content: `${title ? title + '\n' : ''}${t(name)}\n${t(addr)}${gst ? `\nGSTIN/UIN: ${t(gst)}` : ''}${st?.name ? `\nState Name : ${t(st.name)}${st.code ? `, Code : ${st.code}` : ''}` : ''}`,
    styles: { fontSize: 8 },
  });
  const pair = (l, v) => ({ content: `${l}\n${dash(v)}`, styles: { fontSize: 7.5 } });
  const exWorks = termsOf(a) === 'ex';
  const left = [
    party('', co.name, co.address, co.gstin, sellerSt),
    party('Consignee (Ship to)', a.billingInfo?.party || a.party, a.shipTo || order?.shipTo || a.billingInfo?.address || '', buyerGst, buyerSt),
    party('Buyer (Bill to)', buyerName, a.billingInfo?.address || vendor?.address || '', buyerGst, buyerSt),
  ];
  const right = [
    [pair('Invoice No.', b.invoiceNo), pair('Dated', dmy(b.time))],
    [pair('Delivery Note', a.no), pair('Mode/Terms of Payment', order?.paymentTerms)],
    [pair('Reference No. & Date.', a.orderRef ? `${orderRefText(a)}${order?.date ? ' dt. ' + dmy(order.date) : ''}` : ''), pair('Other References', b.ewayBill ? `E-Way Bill: ${b.ewayBill}` : '')],
    [pair("Buyer's Order No.", order?.custRef || orderRefText(a)), pair('Dated', dmy(order?.date))],
    [pair('Dispatch Doc No.', a.dispatch?.gatePassNo), pair('Delivery Note Date', dmy(a.dispatch?.time || b.time))],
    [pair('Dispatched through', a.transport?.name), pair('Destination', a.shipTo || order?.shipTo || '')],
    [pair('Bill of Lading/LR-RR No.', ''), pair('Motor Vehicle No.', a.transport?.vehicle)],
    [pair('', ''), pair('Terms of Delivery', exWorks ? 'EX-Works' : 'FOR')],
  ];
  const headBody = right.map((r, i) => {
    const row = [];
    if (i === 0) row.push({ ...left[0], rowSpan: 3 });
    if (i === 3) row.push({ ...left[1], rowSpan: 3 });
    if (i === 6) row.push({ ...left[2], rowSpan: 2 });
    return [...row, ...r];
  });
  autoTable(doc, { ...grid, startY: 44, body: headBody, columnStyles: { 0: { cellWidth: 235 }, 1: { cellWidth: 160 } } });

  // ── goods: item, charges, GST ──
  const qty = Number(b.qty) || 0;
  const showSize = b.itemDisplay !== 'name';
  const desc = a.items.map((i) => t(itemText(i, showSize))).filter(Boolean);
  const itemWiseRate = (b.lines || []).some((line) => line.finalRate != null);
  const lineRows = (b.lines || []).map((l, i) => [
    { content: String(i + 1), styles: { halign: 'center' } },
    {
      content: t(itemText(sourceLine(a, l), showSize))
        + (itemWiseRate ? `${l.pcs ? `\nPcs ${l.pcs}` : ''}\nBasic ${money(l.rate)} + Diff ${money(l.diff)} + Loading ${money(l.loading)}` : ''),
      styles: { fontStyle: 'bold' },
    },
    hsn, { content: `${Number(l.qty).toFixed(3)} ${unit}`, styles: { halign: 'right', fontStyle: 'bold' } },
    { content: money(itemWiseRate ? l.finalRate : l.rate), styles: { halign: 'right' } }, unit, { content: money(l.basic), styles: { halign: 'right' } },
  ]);
  const rows = lineRows.length ? lineRows : [[
    { content: '1', styles: { halign: 'center' } },
    { content: `${desc[0] || 'Goods'}${desc.length > 1 ? '\n' + desc.slice(1).join('\n') : ''}`, styles: { fontStyle: 'bold' } },
    hsn, { content: `${qty.toFixed(3)} ${unit}`, styles: { halign: 'right', fontStyle: 'bold' } },
    { content: money(b.rate), styles: { halign: 'right' } }, unit, { content: money(b.basic), styles: { halign: 'right' } },
  ]];
  const charge = (label, amt, pct) => Number(amt) && rows.push(['', { content: label, styles: { fontStyle: 'bolditalic', halign: 'right' } }, '', '', pct ? { content: `${pct}`, styles: { halign: 'right' } } : '', pct ? '%' : '', { content: money(amt), styles: { halign: 'right' } }]);
  // For item-wise invoices, Difference and Loading are already part of each final rate.
  if (!itemWiseRate) {
    charge('Gauge / Size Difference', b.gauge);
    charge('Additional Charges', b.extra);
  }
  charge('Freight / Transport Charges', b.freight);
  charge('Insurance', b.other);
  const gst = Number(b.gstPct) || 0;
  const half = Math.round((Number(b.gstAmt) || 0) * 50) / 100; // CGST = SGST = half of the GST
  if (igst) charge('Output IGST', b.gstAmt, gst);
  else { charge('Output CGST', half, gst / 2); charge('Output SGST', Number(b.gstAmt) - half, gst / 2); }
  rows.push([{ content: '', styles: { minCellHeight: 70 } }, '', '', '', '', '', '']);
  rows.push(['', { content: 'Total', styles: { halign: 'right', fontStyle: 'bold' } }, '', { content: `${qty.toFixed(3)} ${unit}`, styles: { halign: 'right', fontStyle: 'bold' } }, '', '', { content: `Rs. ${money(b.total)}`, styles: { halign: 'right', fontStyle: 'bold' } }]);
  // Diff. Type (Old / New) of each item, chosen in the billing form – an extra column after the description
  const showDT = itemWiseRate && lineRows.length > 0 && (b.lines || []).some((l) => l.diffType);
  if (showDT) rows.forEach((r, i) => r.splice(2, 0, i < lineRows.length ? { content: b.lines[i].diffType || 'Old', styles: { halign: 'center' } } : ''));
  const dt = showDT ? 1 : 0;
  autoTable(doc, {
    ...grid, startY: doc.lastAutoTable.finalY,
    head: [['Sl\nNo.', 'Description of Goods', ...(showDT ? ['Diff.\nType'] : []), 'HSN/SAC', 'Quantity', itemWiseRate ? 'Final Rate' : 'Rate', 'per', 'Amount']],
    headStyles: { fillColor: [255, 255, 255], textColor: 20, fontStyle: 'normal', halign: 'center' },
    body: rows,
    columnStyles: { 0: { cellWidth: 28 }, ...(showDT ? { 2: { cellWidth: 36 } } : {}), [2 + dt]: { cellWidth: 56 }, [3 + dt]: { cellWidth: 82 }, [4 + dt]: { cellWidth: 56 }, [5 + dt]: { cellWidth: 32, halign: 'center' }, [6 + dt]: { cellWidth: 78 } },
    didParseCell: (d) => { if (d.section === 'body' && d.row.index < rows.length - 1 && d.row.index > 0) d.cell.styles.lineWidth = { left: 0.5, right: 0.5, top: 0, bottom: 0 }; },
  });

  // ── amount in words ──
  autoTable(doc, {
    ...grid, startY: doc.lastAutoTable.finalY,
    body: [[{ content: `Amount Chargeable (in words)\n${rupeesInWords(b.total)}`, styles: { fontStyle: 'bold', fontSize: 9 } }, { content: 'E. & O.E', styles: { halign: 'right', fontSize: 7 } }]],
    columnStyles: { 1: { cellWidth: 50 } },
  });

  // ── HSN / tax summary ──
  const taxable = Number(b.taxable) || 0;
  const taxHead = igst
    ? [['HSN/SAC', 'Taxable Value', 'IGST Rate', 'IGST Amount', 'Total Tax Amount']]
    : [['HSN/SAC', 'Taxable Value', 'CGST Rate', 'CGST Amount', 'SGST/UTGST Rate', 'SGST/UTGST Amount', 'Total Tax Amount']];
  const taxRow = igst
    ? [hsn, money(taxable), `${gst}%`, money(b.gstAmt), money(b.gstAmt)]
    : [hsn, money(taxable), `${gst / 2}%`, money(half), `${gst / 2}%`, money(Number(b.gstAmt) - half), money(b.gstAmt)];
  const taxTotal = igst ? ['Total', money(taxable), '', money(b.gstAmt), money(b.gstAmt)] : ['Total', money(taxable), '', money(half), '', money(Number(b.gstAmt) - half), money(b.gstAmt)];
  autoTable(doc, {
    ...grid, startY: doc.lastAutoTable.finalY,
    head: taxHead, headStyles: { fillColor: [255, 255, 255], textColor: 20, fontStyle: 'normal', halign: 'center' },
    body: [taxRow, taxTotal.map((c, i) => ({ content: c, styles: { fontStyle: 'bold', halign: i === 0 ? 'right' : 'right' } }))],
    bodyStyles: { halign: 'right' },
  });
  autoTable(doc, {
    ...grid, startY: doc.lastAutoTable.finalY,
    body: [[{ content: `Tax Amount (in words) : ${rupeesInWords(b.gstAmt)}`, styles: { fontStyle: 'bold' } }]],
  });

  // ── PAN, declaration, bank, signature ──
  const bankLines = [
    bank.bankHolder && `A/c Holder's Name : ${t(bank.bankHolder)}`, bank.bankName && `Bank Name : ${t(bank.bankName)}`,
    bank.bankAccount && `A/c No. : ${t(bank.bankAccount)}`, (bank.bankBranch || bank.bankIfsc) && `Branch & IFS Code : ${t([bank.bankBranch, bank.bankIfsc].filter(Boolean).join(' & '))}`,
  ].filter(Boolean);
  autoTable(doc, {
    ...grid, startY: doc.lastAutoTable.finalY,
    body: [[
      { content: `${co.pan ? `Company's PAN : ${t(co.pan)}\n` : ''}Declaration\nWe declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.\nAny kind of quality complaint will not be considered after the vehicle is unloaded.` },
      { content: `${bankLines.length ? "Company's Bank Details\n" + bankLines.join('\n') + '\n\n' : '\n'}for ${t(co.name)}\n\n\n\nAuthorised Signatory`, styles: { halign: 'right' } },
    ]],
    columnStyles: { 0: { cellWidth: 270 } },
  });
  const y = doc.lastAutoTable.finalY + 14;
  const city = /raipur/i.test(co.address) ? 'RAIPUR' : String(co.state || '').toUpperCase();
  doc.setFontSize(8); doc.setFont(undefined, 'bold');
  doc.text(`SUBJECT TO ${city} JURISDICTION`, w / 2, y, { align: 'center' });
  doc.setFont(undefined, 'normal');
  doc.text('This is a Computer Generated Invoice', w / 2, y + 12, { align: 'center' });

  printPdf(doc); // opens the print dialog
}
