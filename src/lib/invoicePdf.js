// Tax Invoice of a sales truck as a PDF (A4) – the bill the customer gets with the vehicle.
// Layout (like a standard Indian tax invoice): title → seller / consignee / buyer + invoice details → goods table with charges and GST
// → amount in words → HSN / tax summary → tax in words → PAN, declaration, bank details, signature.
import { hsnOfName, linesFor, orderInfo, orderRefText, lineIsItem, termsOf, unitOf } from '../data.js';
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

// A product may have been entered in an older master as "MS Pipe 20 x 20 x 2.00".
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

/**
 * The classic, Tally-style tax invoice used by Pawan Putra Tubes.  Unlike an
 * AI-made format, this is a deliberately measured HTML grid, so its borders,
 * merged sections and large goods area stay consistent on every print.
 * It is also offered in Master -> Bill Format as a one-click starting format.
 */
export const TALLY_INVOICE_FORMAT_FILE = 'Standard Tally-style tax invoice';
export const isTallyInvoiceFormat = (format) => format?.kind === 'tally' || format?.file === TALLY_INVOICE_FORMAT_FILE;

export const TALLY_INVOICE_TEMPLATE = String.raw`<style>
  * { box-sizing: border-box; }
  .tax-invoice { width:794px; min-height:1123px; margin:0; padding:22px 28px; color:#111; background:#fff; font-family:Arial,Helvetica,sans-serif; font-size:11px; line-height:1.18; }
  .tax-invoice table { width:100%; border-collapse:collapse; table-layout:fixed; }
  .tax-invoice td, .tax-invoice th { border:1px solid #222; padding:3px 5px; vertical-align:top; overflow-wrap:anywhere; }
  .tax-invoice .no-border { border:0; }
  .tax-invoice .title { position:relative; height:26px; border:1px solid #222; border-bottom:0; font-size:14px; font-weight:700; text-align:center; padding-top:5px; }
  .tax-invoice .copy { position:absolute; right:6px; top:5px; font-size:10px; font-style:italic; font-weight:400; }
  .tax-invoice .party { height:106px; }
  .tax-invoice .party-short { height:84px; }
  .tax-invoice .company { font-size:13px; font-weight:700; }
  .tax-invoice .muted { color:#555; }
  .tax-invoice .field-label { color:#444; }
  .tax-invoice .value { font-weight:700; }
  .tax-invoice .detail td { height:37px; }
  .tax-invoice .detail .small { height:25px; }
  .tax-invoice .goods th { height:29px; font-weight:400; text-align:center; vertical-align:middle; }
  .tax-invoice .goods td { border-top:0; border-bottom:0; }
  .tax-invoice .goods .item td { height:45px; }
  .tax-invoice .goods .fill td { height:184px; }
  .tax-invoice .goods .charge td { height:18px; }
  .tax-invoice .goods .total td { height:27px; border-top:1px solid #222; border-bottom:1px solid #222; vertical-align:middle; }
  .tax-invoice .num { text-align:right; white-space:nowrap; }
  .tax-invoice .center { text-align:center; }
  .tax-invoice .right { text-align:right; }
  .tax-invoice .words { border:1px solid #222; border-top:0; min-height:42px; padding:5px; }
  .tax-invoice .words b { display:block; margin-top:4px; font-size:12px; }
  .tax-invoice .tax th, .tax-invoice .tax td { text-align:right; padding:2px 4px; }
  .tax-invoice .tax th:first-child, .tax-invoice .tax td:first-child { text-align:center; }
  .tax-invoice .tax .total-tax td { font-weight:700; }
  .tax-invoice .tax-words { border:1px solid #222; border-top:0; padding:5px; min-height:31px; }
  .tax-invoice .bottom td { height:116px; }
  .tax-invoice .declaration { font-size:10px; }
  .tax-invoice .bank-title, .tax-invoice .sign { font-weight:700; }
  .tax-invoice .sign { text-align:right; margin-top:24px; }
  .tax-invoice .foot { padding-top:10px; text-align:center; font-size:10px; line-height:1.6; }
</style>
<div class="tax-invoice">
  <div class="title">Tax Invoice <span class="copy">(TRIPLICATE FOR SUPPLIER)</span></div>
  <table>
    <colgroup><col style="width:50%"><col style="width:25%"><col style="width:25%"></colgroup>
    <tbody>
      <tr>
        <td class="party" rowspan="3">
          <div class="company">{{company_name}}</div>
          <div>{{company_address}}</div>
          <div><span class="field-label">GSTIN/UIN</span> &nbsp; {{company_gstin}}</div>
          <div><span class="field-label">State Name</span> &nbsp; {{company_state}}, <span class="field-label">Code</span> : {{company_state_code}}</div>
          <div>{{company_email}}</div>
        </td>
        <td><span class="field-label">Invoice No.</span><br><span class="value">{{invoice_no}}</span></td>
        <td><span class="field-label">Dated</span><br><span class="value">{{invoice_date}}</span></td>
      </tr>
      <tr class="detail"><td><span class="field-label">Delivery Note</span><br><span class="value">{{delivery_note}}</span></td><td><span class="field-label">Mode/Terms of Payment</span><br><span class="value">{{payment_terms}}</span></td></tr>
      <tr class="detail"><td><span class="field-label">Reference No. &amp; Date.</span><br><span class="value">{{order_no}}</span></td><td><span class="field-label">Other References</span><br><span class="value">{{customer_ref}}</span></td></tr>
      <tr>
        <td class="party-short" rowspan="3">
          <span class="field-label">Consignee (Ship to)</span><br><span class="company">{{consignee_name}}</span><br>{{consignee_address}}<br>
          <span class="field-label">GSTIN/UIN</span> &nbsp; {{buyer_gstin}}<br><span class="field-label">State Name</span> &nbsp; {{buyer_state}}, <span class="field-label">Code</span> : {{buyer_state_code}}
        </td>
        <td><span class="field-label">Buyer's Order No.</span><br><span class="value">{{order_no}}</span></td><td><span class="field-label">Dated</span><br><span class="value">{{order_date}}</span></td>
      </tr>
      <tr class="detail"><td><span class="field-label">Dispatch Doc No.</span><br><span class="value">{{gate_pass_no}}</span></td><td><span class="field-label">Delivery Note Date</span><br><span class="value">{{delivery_note_date}}</span></td></tr>
      <tr class="detail"><td><span class="field-label">Dispatched through</span><br><span class="value">{{transporter}}</span></td><td><span class="field-label">Destination</span><br><span class="value">{{destination}}</span></td></tr>
      <tr>
        <td class="party-short" rowspan="2">
          <span class="field-label">Buyer (Bill to)</span><br><span class="company">{{buyer_name}}</span><br>{{buyer_address}}<br>
          <span class="field-label">GSTIN/UIN</span> &nbsp; {{buyer_gstin}}<br><span class="field-label">State Name</span> &nbsp; {{buyer_state}}, <span class="field-label">Code</span> : {{buyer_state_code}}
        </td>
        <td><span class="field-label">Bill of Lading/LR-RR No.</span><br><span class="value">{{lr_no}}</span></td><td><span class="field-label">Motor Vehicle No.</span><br><span class="value">{{vehicle_no}}</span></td>
      </tr>
      <tr class="detail"><td></td><td><span class="field-label">Terms of Delivery</span><br><span class="value">{{freight_terms}}</span></td></tr>
    </tbody>
  </table>
  <table class="goods">
    <colgroup><col style="width:5%"><col style="width:47%"><col style="width:10%"><col style="width:11%"><col style="width:11%"><col style="width:5%"><col style="width:11%"></colgroup>
    <thead><tr><th>Sl<br>No.</th><th>Description of Goods</th><th>HSN/SAC</th><th>Quantity</th><th>Rate</th><th>per</th><th>Amount</th></tr></thead>
    <tbody>
      {{#items}}<tr class="item"><td class="center">{{sn}}</td><td><b>{{description}}</b>{{#size}}<br>{{size}}{{/size}}</td><td class="center">{{hsn}}</td><td class="num"><b>{{qty}} {{unit}}</b></td><td class="num">{{rate}}</td><td class="center">{{unit}}</td><td class="num"><b>{{amount}}</b></td></tr>{{/items}}
      <tr class="fill"><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
      {{#charges}}<tr class="charge"><td></td><td class="right"><b><i>{{label}}</i></b></td><td></td><td></td><td class="num">{{rate}}</td><td class="center">{{per}}</td><td class="num"><b>{{amount}}</b></td></tr>{{/charges}}
      <tr class="total"><td></td><td class="right"><b>Total</b></td><td></td><td class="num"><b>{{total_qty}} {{item_unit}}</b></td><td></td><td></td><td class="num"><b>Rs. {{grand_total}}</b></td></tr>
    </tbody>
  </table>
  <div class="words"><span class="field-label">Amount Chargeable (in words)</span><b>{{amount_words}}</b><span style="float:right; margin-top:-15px">E. &amp; O.E</span></div>
  <table class="tax">
    <colgroup><col style="width:15%"><col style="width:18%"><col style="width:10%"><col style="width:15%"><col style="width:10%"><col style="width:15%"><col style="width:17%"></colgroup>
    <thead><tr><th rowspan="2">HSN/SAC</th><th rowspan="2">Taxable<br>Value</th><th colspan="2">CGST</th><th colspan="2">SGST/UTGST</th><th rowspan="2">Total<br>Tax Amount</th></tr><tr><th>Rate</th><th>Amount</th><th>Rate</th><th>Amount</th></tr></thead>
    <tbody>
      {{#intra_state}}<tr><td>{{tax_hsn}}</td><td>{{taxable}}</td><td>{{cgst_pct}}</td><td>{{cgst}}</td><td>{{sgst_pct}}</td><td>{{sgst}}</td><td>{{tax_total}}</td></tr><tr class="total-tax"><td>Total</td><td>{{taxable}}</td><td></td><td>{{cgst}}</td><td></td><td>{{sgst}}</td><td>{{tax_total}}</td></tr>{{/intra_state}}
      {{#inter_state}}<tr><td>{{tax_hsn}}</td><td>{{taxable}}</td><td colspan="2">IGST {{igst_pct}}</td><td colspan="2">{{igst}}</td><td>{{tax_total}}</td></tr><tr class="total-tax"><td>Total</td><td>{{taxable}}</td><td colspan="4"></td><td>{{tax_total}}</td></tr>{{/inter_state}}
    </tbody>
  </table>
  <div class="tax-words"><span class="field-label">Tax Amount (in words) :</span> <b>{{tax_words}}</b></div>
  <table class="bottom"><tbody><tr>
    <td style="width:50%">{{#remark}}<span class="field-label">Remarks :</span> <b>{{remark}}</b><br><br>{{/remark}}<span class="field-label">Declaration</span><br><span class="declaration">We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.</span></td>
    <td><div class="bank-title">Company's Bank Details</div><div><b>Bank Name</b> : {{bank_name}}</div><div><b>A/c No.</b> : {{bank_account}}</div><div><b>Branch &amp; IFS Code</b> : {{bank_branch_ifsc}}</div><div class="sign">for {{company_name}}<br><br><br>Authorised Signatory</div></td>
  </tr></tbody></table>
  <div class="foot"><b>SUBJECT TO {{jurisdiction}} JURISDICTION</b><br>This is a Computer Generated Invoice</div>
</div>`;

/** Data made available to an uploaded Master → Bill Format template. */
export async function invoiceData(a, state) {
  const b = a.billing || {};
  const co = companyOf(state.settings);
  const sellerSt = stateOf(co.gstin, co.state);
  const bank = state.settings?.company || {};
  const vendor = (state.vendors || []).find((v) => v.type === 'Sales' && String(v.name || '').trim().toLowerCase() === String(a.party || '').trim().toLowerCase());
  const buyerGst = a.billingInfo?.gst || vendor?.gst || '';
  const buyerSt = stateOf(buyerGst, vendor?.state);
  const igst = interState(co, vendor, buyerGst);
  const info = orderInfo(state.orders || [], state.advices || [], a);
  const order = info?.o;
  const unit = unitOf(state.items || [], a.items?.[0]) || 'MT';
  const master = (state.items || []).find((m) => a.items?.some((i) => lineIsItem(i, m)));
  const hsn = b.hsn || master?.hsn || hsnOfName(a.items?.[0]?.desc);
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
  const gstPct = Number(b.gstPct) || 0;
  const charge = (label, amount, rate = '', per = '') => ({ label, amount: money(amount), rate, per });
  const charges = [
    ...(Number(b.freight) ? [charge('Freight / Transport Charges', b.freight)] : []),
    ...(Number(b.other) ? [charge('Transit Insurance Charges', b.other)] : []),
    ...(igst ? [charge('IGST OUTPUT', b.gstAmt, `${gstPct}`, '%')] : [
      charge(`CGST OUTPUT @ ${gstPct / 2}%`, half, `${gstPct / 2}`, '%'),
      charge(`SGST OUTPUT @ ${gstPct / 2}%`, Number(b.gstAmt) - half, `${gstPct / 2}`, '%'),
    ]),
    charge('Round Off', Number(b.total) - (Number(b.taxable) + Number(b.freight) + Number(b.other) + Number(b.gstAmt))),
  ];
  return {
    company_name: co.name, company_address: co.address, company_gstin: co.gstin, company_pan: co.pan,
    company_email: co.email || '', company_phone: co.phone || '', logo: (await logoOf(state.settings)) || '',
    company_state: sellerSt.name, company_state_code: sellerSt.code,
    buyer_name: a.billingInfo?.party || a.party || '', buyer_address: a.billingInfo?.address || vendor?.address || '', buyer_gstin: buyerGst,
    buyer_state: buyerSt.name, buyer_state_code: buyerSt.code, consignee_name: a.billingInfo?.party || a.party || '',
    consignee_address: a.shipTo || order?.shipTo || a.billingInfo?.address || vendor?.address || '',
    invoice_no: b.invoiceNo || '', invoice_date: dmy(b.time), delivery_note: a.no || '', order_no: orderRefText(a) || order?.no || '', remark: b.remark || '',
    order_date: dmy(order?.date), customer_ref: order?.custRef || '', eway_bill: b.ewayBill || '', gate_pass_no: a.dispatch?.gatePassNo || '',
    vehicle_no: a.transport?.vehicle || '', transporter: a.transport?.name || '', destination: a.shipTo || order?.shipTo || '',
    payment_terms: order?.paymentTerms || '', freight_terms: exWorks ? 'EX-Works' : 'FOR', delivery_note_date: dmy(a.dispatch?.time || b.time),
    lr_no: a.dispatch?.biltyNo || a.gateIn?.biltyNo || a.arrival?.biltyNo || '',
    items: lines, total_qty: Number(b.qty || lines.reduce((sum, line) => sum + Number(line.qty), 0)).toFixed(3),
    taxable: money(b.taxable), freight: money(b.freight), other: money(b.other), cgst: money(half), sgst: money(Number(b.gstAmt) - half),
    igst: money(b.gstAmt), tax_total: money(b.gstAmt), grand_total: money(b.total), amount_words: rupeesInWords(b.total), tax_words: rupeesInWords(b.gstAmt),
    tax_hsn: hsn, gst_pct: `${gstPct}%`, cgst_pct: `${gstPct / 2}%`, sgst_pct: `${gstPct / 2}%`, igst_pct: `${gstPct}%`, item_unit: unit,
    charges, bank_holder: bank.bankHolder || '', bank_name: bank.bankName || '', bank_account: bank.bankAccount || '',
    bank_branch_ifsc: [bank.bankBranch, bank.bankIfsc].filter(Boolean).join(' & '),
    jurisdiction: /raipur/i.test(co.address) ? 'RAIPUR' : String(co.state || '').toUpperCase(),
    intra_state: !igst, inter_state: igst,
  };
}

export const invoiceFormatOf = (settings) => {
  const format = settings?.invoiceFormat?.html ? settings.invoiceFormat : null;
  // Earlier standard Tally templates were saved as a copy of the HTML. Keep
  // those invoices on the latest maintained layout without touching uploads.
  return format && isTallyInvoiceFormat(format) ? { ...format, html: TALLY_INVOICE_TEMPLATE } : format;
};
export async function invoiceHtml(a, state, html) {
  return safeDoc(fillTemplate(html, await invoiceData(a, state)));
}

/** Preview record for Master → Bill Format. */
export const SAMPLE_INVOICE = {
  type: 'sales', no: 'SLS-0001', date: new Date().toISOString(), party: 'Sample Customer Pvt. Ltd.', orderRef: 'SO-0001',
  billingInfo: { party: 'Sample Customer Pvt. Ltd.', address: 'Industrial Area, Raipur, Chhattisgarh', gst: '22AAAAA0000A1Z5' },
  shipTo: 'Industrial Area, Raipur, Chhattisgarh', transport: { vehicle: 'CG 04 AB 1234', name: 'Sample Transport' },
  dispatch: { gatePassNo: 'GP-0001', time: new Date().toISOString() },
  items: [{ desc: 'MS Pipe', size: '20 x 20 x 2.00', qty: 10, uom: 'MT', rate: 58000 }],
  billing: { invoiceNo: 'INV/26-27/0001', qty: 10, rate: 58000, taxable: 580000, freight: 0, other: 0, gstPct: 18, gstAmt: 104400, total: 684400, hsn: '730630', ewayBill: 'EWB-0001', itemDisplay: 'full', time: new Date().toISOString(), lines: [{ desc: 'MS Pipe', size: '20 x 20 x 2.00', qty: 10, rate: 58000, finalRate: 58000, basic: 580000 }] },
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
  const hsn = b.hsn || master?.hsn || hsnOfName(a.items?.[0]?.desc); // the HSN typed on the invoice, else the one in Master → Products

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

  // ── Remarks, declaration, bank, signature ──
  const bankLines = [
    bank.bankName && `Bank Name : ${t(bank.bankName)}`,
    bank.bankAccount && `A/c No. : ${t(bank.bankAccount)}`, (bank.bankBranch || bank.bankIfsc) && `Branch & IFS Code : ${t([bank.bankBranch, bank.bankIfsc].filter(Boolean).join(' & '))}`,
  ].filter(Boolean);
  autoTable(doc, {
    ...grid, startY: doc.lastAutoTable.finalY,
    body: [[
      { content: `${b.remark ? `Remarks : ${t(b.remark)}\n` : ''}Declaration\nWe declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.\nAny kind of quality complaint will not be considered after the vehicle is unloaded.` },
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
