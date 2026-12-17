// Purchase Order as a PDF (A4) – the document that is sent to the vendor. (Sales has no PO.)
// Layout: logo + company → title band → party / order details → our details, billing, shipping → items → totals
// → extra Terms & Conditions added on this PO → signatures. (An uploaded PO format carries the company's own terms itself.)
import { deptNameOf, termsText, unitOf } from '../data.js';

// jsPDF's built-in fonts are Latin-1 only
const t = (v) => String(v ?? '').replace(/₹/g, 'Rs. ').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x00-\xFF]/g, '');
const dash = (v) => t(v).trim() || '-';
const nm = (v) => String(v || '').trim().toLowerCase();
const money = (n) => (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (d) => {
  if (!d) return '-';
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? t(d) : `${String(x.getDate()).padStart(2, '0')}-${String(x.getMonth() + 1).padStart(2, '0')}-${x.getFullYear()}`;
};

export const DEFAULT_COMPANY = {
  name: 'Pawan Putra Tubes',
  address: 'Urla Guma Road, Borjhara, Urla, Raipur, Chhattisgarh',
  state: 'Chhattisgarh', gstin: '', pan: '', email: '',
};
/**
 * Our company details (name, address, GST, PAN, email): the defaults, then any older saved settings.company, then the
 * GSTIN / PAN typed on this PO (PO form → Our Commercial Details).
 */
export const companyOf = (settings, po) => {
  const co = { ...DEFAULT_COMPANY, ...Object.fromEntries(Object.entries(settings?.company || {}).filter(([, v]) => v)) };
  if (po?.ourGstin !== undefined) co.gstin = po.ourGstin;
  if (po?.ourPan !== undefined) co.pan = po.ourPan;
  return co;
};
/**
 * Other-state party → IGST, same state → CGST + SGST. Compared by GST state code (first 2 digits of the GSTIN);
 * a party without GSTIN is compared by its state name. Unknown → same state.
 */
export const interState = (co, v, theirGstin) => {
  const ours = String(co.gstin || '').slice(0, 2) || '22'; // 22 = Chhattisgarh
  const theirs = String(theirGstin || '').trim().slice(0, 2);
  if (/^\d\d$/.test(theirs)) return theirs !== ours;
  return !!v?.state && nm(v.state) !== nm(co.state || DEFAULT_COMPANY.state);
};
/** Email + WhatsApp printed on the PO: those of the user who made it (from their profile, saved on the PO). */
export const contactOfPo = (o) => ({ email: o.po?.byEmail || '', whatsapp: o.po?.byMobile || '' });
/** Company email / mobile printed on POs: the Super Admin's profile (settings.companyContact), else the PO maker's. */
export const companyContactOf = (o, settings) => {
  const owner = settings?.companyContact || {};
  const ct = contactOfPo(o);
  return { email: owner.email || ct.email || '', whatsapp: owner.mobile || ct.whatsapp || '' };
};
/** Extra terms added on this PO ("Add Term"); the company's standard terms are part of the uploaded PO format. */
export const termsOfPo = (o) => (Array.isArray(o.po?.terms) ? o.po.terms : []);
/**
 * Standard Terms & Conditions of this PO: [{ heading, lines }]. A PO keeps its own copy once it is saved (edited in the
 * PO form); before that the terms of the PO format (Master → PO Format) are used.
 */
export const stdTermsOfPo = (o, settings) => {
  if (Array.isArray(o.po?.stdTerms)) return o.po.stdTerms;
  const t = settings?.poFormat?.purchase?.terms;
  return Array.isArray(t) ? t : [];
};

// ── amount in words (Indian system) ──
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`);
const three = (n) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : '', two(n % 100)].filter(Boolean).join(' ');
const words = (n) => {
  const parts = [];
  if (n >= 10000000) { parts.push(`${words(Math.floor(n / 10000000))} Crore`); n %= 10000000; }
  for (const [size, label] of [[100000, 'Lakh'], [1000, 'Thousand']]) {
    if (n >= size) { parts.push(`${two(Math.floor(n / size))} ${label}`); n %= size; }
  }
  if (n) parts.push(three(n));
  return parts.join(' ');
};
export const inWords = (amount) => `${words(Math.round(Number(amount) || 0)) || 'Zero'} Rupees Only`;

// ── lines with rate / GST from the order, falling back to Master → Products ──
export const productOf = (items, line) => {
  const byName = (items || []).filter((m) => nm(m.name) === nm(line.desc));
  return byName.find((x) => nm(x.size) === nm(line.size) && nm(x.grade) === nm(line.grade)) || byName.find((x) => nm(x.size) === nm(line.size)) || byName[0];
};
function linesOf(o, state) {
  return o.items.map((i) => {
    const m = productOf(state.items, i);
    const rate = Number(i.rate) || (o.items.length === 1 ? Number(o.po?.rate) : 0) || Number(m?.rate) || 0;
    const qty = Number(i.qty) || 0;
    const gst = i.gstPct !== undefined && i.gstPct !== '' ? Number(i.gstPct) : Number(m?.gstPct ?? 0);
    const disc = Math.min(100, Math.max(0, Number(i.disc) || 0)); // discount % on the rate (PO form)
    const netRate = Math.round(rate * (1 - disc / 100) * 100) / 100;
    return { ...i, qty, rate, disc, netRate, unit: i.uom || unitOf(state.items, i) || m?.uom || '', hsn: i.hsn || m?.hsn || '', gstPct: rate ? gst || 0 : 0, amount: qty * netRate };
  });
}

/** The logo printed on POs: the one uploaded in Master → PO Format, else the app's own logo. */
export const logoOf = async (settings) => settings?.poDesign?.logo || (await logo());

let logoCache;
async function logo() {
  if (logoCache !== undefined) return logoCache;
  try {
    const blob = await (await fetch('/logo.jpg')).blob();
    logoCache = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => res(null); r.readAsDataURL(blob); });
  } catch { logoCache = null; }
  return logoCache;
}

const BLUE = [37, 64, 175];
const BAND = [219, 230, 252];
const LINE = [200, 205, 215];

/**
 * Build the PO PDF. `o` = the order (with o.po), `state` = store state (vendors, items, settings).
 * Returns the jsPDF document.
 */
export async function buildPoPdf(o, state) {
  const settings = state.settings || {};
  const [{ jsPDF }, { autoTable }, logoData] = await Promise.all([import('jspdf'), import('jspdf-autotable'), logoOf(settings)]);
  const sub = 'purchase';
  const co = companyOf(settings, o.po);
  const ct = companyContactOf(o, settings);
  ct.email = ct.email || co.email;
  const partyName = o.po?.supplier || o.vendor || '';
  const v = (state.vendors || []).find((x) => x.type === 'Purchase' && nm(x.name) === nm(partyName)) || {};
  // what was entered on the PO form wins over the Master / order values
  const po = o.po || {};
  const has = (k) => po[k] !== undefined && po[k] !== null;
  const partyAddr = has('address') ? po.address : [v.address, v.district, v.state].filter(Boolean).join(', ');

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 36;
  const CW = W - M * 2;
  const font = (size, style = 'normal', color = [17, 24, 39]) => { doc.setFontSize(size); doc.setFont('helvetica', style); doc.setTextColor(...color); };
  const box = (x, y, w, h) => { doc.setDrawColor(...LINE); doc.setLineWidth(0.7); doc.rect(x, y, w, h); };
  const ensure = (y, need) => { if (y + need <= H - 40) return y; doc.addPage(); return M; };

  // ── header: logo + company ──
  let y = M;
  box(M, y, 150, 56);
  if (logoData) {
    // fit the logo (built-in one or uploaded in Master → PO Format) in the 138 × 44 pt box, keeping its shape
    let lw = 138, lh = 138 * 247 / 800, kind = 'JPEG';
    try {
      const p = doc.getImageProperties(logoData);
      kind = p.fileType || kind;
      const k = Math.min(138 / p.width, 44 / p.height);
      lw = p.width * k; lh = p.height * k;
    } catch { /* keep the built-in size */ }
    doc.addImage(logoData, kind, M + 6 + (138 - lw) / 2, y + 6 + (44 - lh) / 2, lw, lh);
  }
  font(17, 'bold');
  doc.text(t(co.name).toUpperCase(), W - M, y + 16, { align: 'right' });
  font(8.5, 'normal', [75, 85, 99]);
  const headLines = [
    ...doc.splitTextToSize(t(co.address), 300),
    [ct.whatsapp && `WhatsApp: ${t(ct.whatsapp)}`, ct.email && `Email: ${t(ct.email)}`].filter(Boolean).join('   '),
    co.gstin && `GSTIN: ${t(co.gstin)}`,
  ].filter(Boolean);
  headLines.forEach((l, i) => doc.text(l, W - M, y + 30 + i * 11, { align: 'right' }));
  y += Math.max(70, 30 + headLines.length * 11 + 6);

  // ── title band ──
  doc.setFillColor(...BAND); doc.setDrawColor(...BLUE); doc.setLineWidth(1);
  doc.rect(M, y, CW, 26, 'F'); doc.line(M, y, W - M, y); doc.line(M, y + 26, W - M, y + 26);
  font(13, 'bold');
  doc.text('PURCHASE ORDER', W / 2, y + 17.5, { align: 'center' });
  y += 38;

  // ── party / order details: two columns ──
  const half = CW / 2;
  const kvRows = (x, top, w, title, rows) => {
    font(8.5, 'bold', BLUE); doc.text(title, x + 10, top + 16);
    doc.setDrawColor(...LINE); doc.line(x + 10, top + 22, x + w - 10, top + 22);
    let yy = top + 36;
    rows.forEach(([k, val]) => {
      font(8.5, 'normal', [75, 85, 99]); doc.text(`${k}:`, x + 10, yy);
      font(8.5, 'bold');
      const lines = doc.splitTextToSize(dash(val), w - 105);
      doc.text(lines, x + 95, yy);
      yy += 13 * lines.length + 1;
    });
    return yy - top + 4;
  };
  const partyRows = [
    ['Name', partyName], ['GSTIN', has('gstin') ? po.gstin : v.gst],
    ['Phone', [v.mobile, v.contactName && `(${v.contactName})`].filter(Boolean).join(' ')], ['Email', has('email') ? po.email : v.email], ['Address', partyAddr],
  ];
  const orderRows = [
    ['PO Number', o.po?.no], ['PO Date', dmy(po.date || po.time || o.date)],
    ['Order No.', o.no], ['Order Date', dmy(o.date)],
    ['Freight Terms', o.po?.freightTerms || o.freightTerms ? termsText(sub, o.po?.freightTerms || o.freightTerms) : '-'],
    ['Department', o.dept],
    ['Delivery Date', (has('deliveryDate') ? po.deliveryDate : o.deliveryDate || o.requiredBy) ? dmy(has('deliveryDate') ? po.deliveryDate : o.deliveryDate || o.requiredBy) : '-'],
  ];
  // measure first (draw into a throwaway pass is not possible) – estimate heights by drawing, then the box
  const top = y;
  const h1 = kvRows(M, top, half, 'SUPPLIER DETAILS', partyRows);
  const h2 = kvRows(M + half, top, half, 'ORDER DETAILS', orderRows);
  const hh = Math.max(h1, h2);
  box(M, top, half, hh); box(M + half, top, half, hh);
  y = top + hh;

  // ── our details / billing / shipping ──
  const third = CW / 3;
  const billTo = has('billTo') ? po.billTo : co.address;
  const shipTo = has('shipTo') ? po.shipTo : co.address;
  const cell = (x, title, lines) => {
    font(8, 'bold', BLUE); doc.text(title, x + 8, y + 14);
    let yy = y + 27;
    lines.forEach((l) => {
      if (Array.isArray(l)) { font(8, 'normal', [75, 85, 99]); doc.text(`${l[0]}: `, x + 8, yy); font(8, 'bold'); doc.text(dash(l[1]), x + 8 + doc.getTextWidth(`${l[0]}: `), yy); yy += 11; }
      else { font(8, 'normal'); const s = doc.splitTextToSize(dash(l), third - 16); doc.text(s, x + 8, yy); yy += 11 * s.length; }
    });
    return yy - y + 4;
  };
  const h3 = Math.max(
    cell(M, 'OUR COMMERCIAL DETAILS', [['GSTIN', co.gstin || 'N/A'], ['PAN', co.pan || 'N/A']]),
    cell(M + third, 'BILLING ADDRESS', [co.name, billTo]),
    cell(M + third * 2, 'SHIPPING ADDRESS', [co.name, shipTo]),
    44,
  );
  [0, 1, 2].forEach((i) => box(M + third * i, y, third, h3));
  y += h3 + 14;

  // ── items ──
  const lines = linesOf(o, state);
  const priced = lines.some((l) => l.rate > 0);
  const head = priced
    ? ['S/N', 'PRODUCT', 'SIZE / GRADE', 'HSN', 'QTY', 'UNIT', 'RATE', 'GST %', 'AMOUNT']
    : ['S/N', 'PRODUCT', 'SIZE / GRADE', 'QTY', 'UNIT'];
  const body = lines.map((l, i) => {
    const base = [String(i + 1), dash(l.desc), dash([l.size, l.grade].filter(Boolean).join(' / '))];
    return priced
      ? [...base, dash(l.hsn), String(l.qty), dash(l.unit), l.rate ? money(l.rate) : '-', l.rate ? `${l.gstPct}%` : '-', l.rate ? money(l.amount) : '-']
      : [...base, String(l.qty), dash(l.unit)];
  });
  const right = priced ? [4, 6, 7, 8] : [3];
  autoTable(doc, {
    startY: y, head: [head], body, theme: 'grid', margin: { left: M, right: M },
    styles: { fontSize: 8, cellPadding: 5, lineColor: LINE, lineWidth: 0.6, textColor: [17, 24, 39] },
    headStyles: { fillColor: [243, 246, 250], textColor: [55, 65, 81], fontStyle: 'bold', fontSize: 7.5 },
    columnStyles: { 0: { cellWidth: 26, halign: 'center' }, 1: { fontStyle: 'bold' }, ...Object.fromEntries(right.map((c) => [c, { halign: 'right' }])) },
  });
  y = doc.lastAutoTable.finalY;

  // ── totals + payment terms / amount in words ──
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const tax = lines.reduce((s, l) => s + (l.amount * l.gstPct) / 100, 0);
  const inter = interState(co, v, has('gstin') ? po.gstin : v.gst);
  const exact = subtotal + tax;
  const grand = Math.round(exact);
  const payTerms = has('paymentTerms') ? po.paymentTerms : o.paymentTerms;
  const totW = 210;
  const totRows = priced
    ? [['Subtotal', money(subtotal)], ...(inter ? [['IGST', money(tax)]] : [['CGST', money(tax / 2)], ['SGST', money(tax / 2)]]), ['Round off', money(grand - exact)]]
    : [];
  const totH = priced ? totRows.length * 18 + 24 : 0;
  // payment terms only when the order has them (the PO form does not ask for them)
  const hasPay = !!String(payTerms || '').trim();
  // no price and no payment terms → no box at all
  const blockH = priced ? Math.max(totH, 46) : hasPay ? 26 : 0;
  y = ensure(y, blockH);
  if (blockH) box(M, y, CW, blockH);
  if (hasPay) {
    font(8.5, 'bold', BLUE); doc.text('Payment Terms :', M + 10, y + 16);
    const ptx = M + 10 + doc.getTextWidth('Payment Terms :  '); // measured in the bold label font
    font(8.5, 'normal'); doc.text(doc.splitTextToSize(t(payTerms), CW - (priced ? totW : 0) - (ptx - M) - 10)[0], ptx, y + 16);
  }
  if (priced) {
    const wy = y + (hasPay ? 32 : 16);
    font(8.5, 'normal', BLUE); doc.text('Total (in words):', M + 10, wy);
    font(8.5, 'bold'); doc.text(doc.splitTextToSize(inWords(grand), CW - totW - 110), M + 10 + doc.getTextWidth('Total (in words): ') + 2, wy);
    const tx = W - M - totW;
    doc.setDrawColor(...LINE); doc.line(tx, y, tx, y + blockH);
    totRows.forEach(([k, val], i) => {
      const ry = y + i * 18;
      font(8.5, 'bold', [55, 65, 81]); doc.text(k, tx + 8, ry + 12.5);
      font(8.5, 'bold'); doc.text(val, W - M - 8, ry + 12.5, { align: 'right' });
      doc.line(tx, ry + 18, W - M, ry + 18);
    });
    const gy = y + totRows.length * 18;
    doc.setFillColor(243, 246, 250); doc.rect(tx, gy, totW, blockH - totRows.length * 18, 'F');
    font(10, 'bold'); doc.text('GRAND TOTAL', tx + 8, gy + 15); doc.text(money(grand), W - M - 8, gy + 15, { align: 'right' });
  }
  y += (blockH ? blockH : 0) + 20;

  // ── terms & conditions ──
  const terms = termsOfPo(o, settings);
  if (terms.length) {
    y = ensure(y, 40);
    font(9.5, 'bold'); doc.text('TERMS AND CONDITIONS', M, y);
    doc.setDrawColor(17, 24, 39); doc.setLineWidth(0.6); doc.line(M, y + 2, M + doc.getTextWidth('TERMS AND CONDITIONS'), y + 2);
    y += 16;
    terms.forEach((term, i) => {
      font(8.5, 'normal', [55, 65, 81]);
      const s = doc.splitTextToSize(t(term), CW - 20);
      y = ensure(y, s.length * 11 + 4);
      font(8.5, 'bold'); doc.text(`${i + 1}.`, M, y);
      font(8.5, 'normal', [55, 65, 81]); doc.text(s, M + 18, y);
      y += s.length * 11 + 5;
    });
  }

  // ── signatures ──
  y = ensure(y + 30, 90) + 20;
  const sw = (CW - 40) / 3;
  [
    ['PREPARED BY', o.po?.by || o.by || ''],
    ['APPROVED BY', o.verified?.by || ''],
    [`FOR ${t(co.name).toUpperCase()}`, 'Authorized Signatory', true],
  ].forEach(([label, who, italic], i) => {
    const x = M + i * (sw + 20);
    doc.setDrawColor(...LINE); doc.setLineWidth(0.8);     doc.line(x, y, x + sw, y);
    if (i === 2 && o.po?.signature) { // the uploaded signature sits on the line of the authorised signatory
      try { const ip = doc.getImageProperties(o.po.signature); const h = Math.min(40, (sw - 20) * (ip.height / ip.width)); doc.addImage(o.po.signature, 'PNG', x + (sw - h * (ip.width / ip.height)) / 2, y - h - 2, h * (ip.width / ip.height), h); } catch { /* unreadable image – print without it */ }
    }
    font(8.5, 'bold'); doc.text(label, x + sw / 2, y + 14, { align: 'center' });
    font(8, italic ? 'italic' : 'normal', [107, 114, 128]); doc.text(dash(who), x + sw / 2, y + 28, { align: 'center' });
  });
  font(8, 'bold', [55, 65, 81]);
  doc.text('This is a computer generated document, seal & signature not required', W / 2, Math.min(y + 60, H - 24), { align: 'center' });

  const pages = doc.getNumberOfPages();
  if (pages > 1) for (let p = 1; p <= pages; p++) { doc.setPage(p); font(7.5, 'normal', [140, 140, 140]); doc.text(`Page ${p} of ${pages}`, W - M, H - 14, { align: 'right' }); }
  return doc;
}

export const poFileName = (o) => `PO-${String(o.po?.no || o.no || '').replace(/[^\w.-]+/g, '_')}.pdf`;

// ═══ Own PO format (Master → PO Format): an HTML template made once by AI from the uploaded PO, filled here for every PO ═══

/** The uploaded Purchase PO format ({ html, file, time, by }), or null = the built-in format above. */
export const formatOf = (settings, sub) => (settings?.poFormat?.[sub]?.html ? settings.poFormat[sub] : null);

/** Every value a template can use ({{name}}), as display text. Lists: items, terms, term_groups (→ lines); flags: intra_state / inter_state. */
export async function poData(o, state) {
  const settings = state.settings || {};
  const sub = 'purchase';
  const co = companyOf(settings, o.po);
  const ct = contactOfPo(o); // the user who made the PO (contact person)
  const own = companyContactOf(o, settings); // company email / mobile (Super Admin)
  // the PO's department (PO form → Department); an order keeps the department's id, the PO its name
  const dept = (o.po?.department ?? deptNameOf(state.departments, o.dept)) || '';
  const po = o.po || {};
  const has = (k) => po[k] !== undefined && po[k] !== null;
  const partyName = po.supplier || o.vendor || '';
  const v = (state.vendors || []).find((x) => x.type === 'Purchase' && nm(x.name) === nm(partyName)) || {};
  const partyAddr = has('address') ? po.address : [v.address, v.district, v.state].filter(Boolean).join(', ');
  const partyGst = (has('gstin') ? po.gstin : v.gst) || '';
  const billTo = has('billTo') ? po.billTo : co.address;
  const shipTo = has('shipTo') ? po.shipTo : co.address;
  const lines = linesOf(o, state);
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const tax = lines.reduce((s, l) => s + (l.amount * l.gstPct) / 100, 0);
  const inter = interState(co, v, partyGst);
  const grand = Math.round(subtotal + tax);
  const delivery = has('deliveryDate') ? po.deliveryDate : o.deliveryDate || o.requiredBy;
  const ft = po.freightTerms || o.freightTerms;
  const amt = (n, show) => (show ? money(n) : '');
  return {
    company_name: co.name, company_address: co.address, company_gstin: co.gstin, company_pan: co.pan,
    company_email: own.email || co.email || '', company_whatsapp: own.whatsapp, company_phone: own.whatsapp, company_mobile: own.whatsapp,
    logo: (await logoOf(settings)) || '',
    sign_team: dept || 'Purchase', // the department chosen on the PO (signature blocks), e.g. "Dispatch & Logistics"
    // our contact person: only the mobile number is printed (the PO form picks "Name - mobile")
    our_contact: phoneOnly(has('contact') ? po.contact : ct.whatsapp),
    our_contact_name: String((has('contact') ? po.contact : po.by || o.by) || '').replace(/\s*-\s*\+?\d[\d\s-]{5,}$/, ''),
    title: 'PURCHASE ORDER',
    po_no: po.no || '', po_date: dmy(po.date || po.time || o.date), order_no: o.no || '', order_date: dmy(o.date),
    indent_no: (has('indentNo') ? po.indentNo : o.no) || '', indent_date: dmy(has('indentDate') ? po.indentDate : o.date),
    rfq_no: po.rfqNo || '', quotation_no: po.quotationNo || '', quotation_date: po.quotationDate ? dmy(po.quotationDate) : '',
    delivery_date: delivery ? dmy(delivery) : '', freight_terms: ft ? termsText(sub, ft) : '',
    payment_terms: (has('paymentTerms') ? po.paymentTerms : o.paymentTerms) || '', department: dept, customer_ref: '',
    party_name: partyName, party_address: partyAddr, party_gstin: partyGst, party_phone: (has('phone') ? po.phone : v.mobile) || '', party_email: (has('email') ? po.email : v.email) || '',
    party_contact: v.contactName || '', bill_to: billTo, ship_to: shipTo,
    items: lines.map((l, i) => ({
      sn: i + 1, product: l.desc, size: [l.size, l.grade].filter(Boolean).join(' / '), hsn: l.hsn, qty: l.qty, unit: l.unit,
      rate: l.rate ? money(l.rate) : '', gst_pct: l.rate ? `${l.gstPct}%` : '', amount: l.rate ? money(l.amount) : '',
      disc: l.rate ? `${l.disc.toFixed(2)}%` : '', net_rate: l.rate ? money(l.netRate) : '',
      cgst_pct: l.rate && !inter ? `${l.gstPct / 2}%` : '', sgst_pct: l.rate && !inter ? `${l.gstPct / 2}%` : '', igst_pct: l.rate && inter ? `${l.gstPct}%` : '',
    })),
    total_qty: Math.round(lines.reduce((s, l) => s + l.qty, 0) * 1000) / 1000,
    subtotal: amt(subtotal, subtotal), cgst: amt(tax / 2, subtotal && !inter), sgst: amt(tax / 2, subtotal && !inter), igst: amt(tax, subtotal && inter),
    tax_total: amt(tax, subtotal), round_off: amt(grand - (subtotal + tax), subtotal), grand_total: amt(grand, subtotal), amount_words: subtotal ? inWords(grand) : '',
    intra_state: !inter, inter_state: inter,
    terms: termsOfPo(o, settings).map((term, i) => ({ n: i + 1, term })),
    term_groups: stdTermsOfPo(o, settings).map((g) => ({ heading: g.heading || '', lines: (g.lines || []).map((text, i) => ({ n: i + 1, text })) })),
    prepared_by: po.by || o.by || '', approved_by: o.verified?.by || '',
    signature: po.signature || '', // the signature image uploaded in the PO preview
  };
}

const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/**
 * Fill a template: {{name}} → value (HTML-escaped); {{#list}}…{{/list}} repeats for each row of a list (or once when the
 * value is true); {{^name}}…{{/name}} shows only when the value is empty / false. Unknown names become blank.
 */
export function fillTemplate(tpl, data) {
  const sections = /\{\{\s*([#^])\s*(\w+)\s*\}\}([\s\S]*?)\{\{\s*\/\s*\2\s*\}\}/g;
  const out = String(tpl).replace(sections, (_, kind, k, inner) => {
    const v = data[k];
    const empty = !v || (Array.isArray(v) && !v.length);
    if (kind === '^') return empty ? fillTemplate(inner, data) : '';
    if (empty) return '';
    return Array.isArray(v) ? v.map((row) => fillTemplate(inner, { ...data, ...row })).join('') : fillTemplate(inner, data);
  });
  return out.replace(/\{\{\{?\s*(\w+)\s*\}?\}\}/g, (_, k) => esc(typeof data[k] === 'object' ? '' : data[k]));
}

/** Template → safe HTML document (scripts, event handlers and outside links removed). */
export async function safeDoc(html) {
  const { default: DOMPurify } = await import('dompurify');
  const body = DOMPurify.sanitize(html, { FORCE_BODY: true, ADD_TAGS: ['style'], FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'link', 'meta', 'base'] });
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#fff;}</style></head><body>${body}</body></html>`;
}

/** Sample values for the Master → PO Format preview. */
export const SAMPLE_PO = (sub, settings) => ({
  type: 'purchase', no: 'ORD-0001', date: new Date().toISOString(), dept: 'Purchase', by: 'Prepared By',
  paymentTerms: '30 days credit', freightTerms: 'for', verified: { by: 'Approved By' },
  items: [{ desc: 'MS Tube', size: '25x25', grade: '1.6 mm', qty: 10, uom: 'MT', rate: 58000, gstPct: 18 }, { desc: 'HR Coil', size: '2 mm', qty: 5, uom: 'MT', rate: 52000, gstPct: 18 }],
  po: { no: 'PO/26-27/0001', byEmail: 'user@company.com', byMobile: '9876543210', supplier: 'Sample Supplier Pvt Ltd', address: 'Industrial Area, Raipur, Chhattisgarh', gstin: '22AAAAA0000A1Z5', email: 'party@example.com', phone: '9000000000', department: 'Purchase', rfqNo: 'RFQ/0001', quotationNo: 'Q-1001', quotationDate: new Date().toISOString().slice(0, 10), contact: 'Stores - 9876543210', terms: ['Sample extra term added on this PO'] },
});

/** Draw an HTML document onto A4 pages (794 px wide) and return a jsPDF document. */
export async function htmlToPdf(docHtml) {
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')]);
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;visibility:hidden';
  document.body.appendChild(frame);
  try {
    await new Promise((res) => { frame.onload = res; frame.srcdoc = docHtml; });
    const d = frame.contentDocument;
    await Promise.all([...d.images].map((img) => (img.complete ? null : new Promise((r) => { img.onload = r; img.onerror = r; }))));
    await d.fonts?.ready;
    const h = Math.max(1123, d.documentElement.scrollHeight, d.body.scrollHeight);
    frame.style.height = `${h}px`;
    const canvas = await html2canvas(d.body, { scale: 2, width: 794, windowWidth: 794, height: h, windowHeight: h, backgroundColor: '#ffffff', logging: false });
    const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
    const W = pdf.internal.pageSize.getWidth();
    const H = pdf.internal.pageSize.getHeight();
    const pagePx = Math.floor(canvas.width * (H / W)); // canvas pixels per A4 page
    for (let top = 0, n = 0; top < canvas.height - 4; top += pagePx, n++) {
      const slice = document.createElement('canvas');
      slice.width = canvas.width;
      slice.height = Math.min(pagePx, canvas.height - top);
      slice.getContext('2d').drawImage(canvas, 0, top, canvas.width, slice.height, 0, 0, canvas.width, slice.height);
      if (n) pdf.addPage();
      pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, W, (slice.height * W) / canvas.width);
    }
    return pdf;
  } finally { frame.remove(); }
}

/** HTML of a PO in an uploaded format (for previews). */
export async function poHtml(o, state, html) {
  let filled = fillTemplate(withSignature(repairTemplate(html)), await poData(o, state));
  // Master → PO Format → "Change text on the format": fixed words the AI copied wrongly, replaced in the filled PO
  for (const { from, to } of textFixesOf(state.settings)) filled = filled.split(esc(from)).join(esc(to));
  return safeDoc(filled + designCss(state.settings?.poDesign));
}
/** "Name - +91-98765 43210" → "+91-98765 43210" (text without a number stays as it is). */
const phoneOnly = (v) => { const m = /\+?\d[\d\s-]{5,}\d/.exec(String(v || '')); return m ? m[0].trim() : String(v || ''); };

/**
 * Formats saved before the department placeholder existed copied the sample's team in front of the company name
 * ("Stores.{{company_name}}"): print the PO's department there instead. Also drops the sample company's leftover
 * "and Power" that the first BlackRock upload kept after our name.
 */
export function repairTemplate(html) {
  return String(html)
    .replace(/>(\s*)[A-Za-z][A-Za-z &]{1,30}?\.\s*(\{\{\s*company_name\s*\}\})/g, '>$1{{sign_team}}.$2')
    .replace(/(\{\{\s*company_name\s*\}\})((?:\s|&nbsp;|<br\s*\/?>)*)and\s+Power\b/gi, '$1');
}

const SIGN_IMG = '<img class="po-sign" src="{{signature}}" style="max-height:60px;max-width:180px">';
/**
 * The signature uploaded in the PO preview is printed above the "Authorised Signatory" text of the format; a format without that
 * text gets it at the bottom, right side. A format that has its own {{signature}} placeholder is left as it is.
 */
export function withSignature(html) {
  const h = String(html);
  if (/\{\{\s*signature\s*\}\}/.test(h)) return h;
  let at = -1;
  for (const m of h.matchAll(/Authori[sz]ed\s+Signator/gi)) at = m.index;
  if (at >= 0) return `${h.slice(0, at)}{{#signature}}<div style="text-align:center">${SIGN_IMG}</div>{{/signature}}${h.slice(at)}`;
  return `${h}{{#signature}}<div style="text-align:right;padding:6px 32px;font:12px Arial,sans-serif">${SIGN_IMG}<div>Authorised Signatory</div></div>{{/signature}}`;
}

/** A picked signature image (photo / scan) → small PNG data URL: at most 400×160 px, the white paper made transparent. */
export async function prepareSignature(file) {
  const src = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read the file')); r.readAsDataURL(file); });
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('This is not a picture the browser can open')); i.src = src; });
  const k = Math.min(1, 400 / img.width, 160 / img.height);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < d.data.length; i += 4) if (d.data[i] > 225 && d.data[i + 1] > 225 && d.data[i + 2] > 225) d.data[i + 3] = 0;
  g.putImageData(d, 0, 0);
  return c.toDataURL('image/png');
}

/** [{ from, to }] text replacements of the uploaded format (blank "from" rows dropped). */
export const textFixesOf = (settings) => (settings?.poFormat?.purchase?.fixes || []).filter((x) => String(x.from || '').trim());

/**
 * Master → PO Format → "Logo and header": the logo's size, position and a small shift, applied over the uploaded
 * format. design = { logo, logoH (px, 0 = as designed), logoPos ('' | 'left' | 'center' | 'right'), dx, dy (mm) }.
 */
export const DESIGN_DEFAULT = { logo: '', logoH: 0, logoPos: '', dx: 0, dy: 0 };
export function designCss(design) {
  const d = { ...DESIGN_DEFAULT, ...(design || {}) };
  const rules = [];
  if (d.logoH > 0) rules.push(`height:${Math.round(d.logoH)}px !important;max-height:none !important;width:auto !important;max-width:none !important`);
  if (d.logoPos) rules.push(`display:block !important;margin-left:${d.logoPos === 'left' ? '0' : 'auto'} !important;margin-right:${d.logoPos === 'right' ? '0' : 'auto'} !important`);
  if (d.dx || d.dy) rules.push(`position:relative !important;left:${Number(d.dx) || 0}mm !important;top:${Number(d.dy) || 0}mm !important`);
  // the logo is the only picture of a filled template (a data: URL)
  return rules.length ? `<style>img[src^="data:"]:not(.po-sign){${rules.join(';')}}</style>` : '';
}

/** PDF as a Blob + file name (for preview, download, sharing). Uses the uploaded PO format when there is one. */
export async function poPdfBlob(o, state) {
  const fmt = formatOf(state.settings, 'purchase');
  const doc = fmt ? await htmlToPdf(await poHtml(o, state, fmt.html)) : await buildPoPdf(o, state);
  return { blob: doc.output('blob'), filename: poFileName(o) };
}

export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
