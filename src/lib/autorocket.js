// AutoRocket → Lead To Order → "Order Received" export → Sales Orders.
// The export has no fixed column names we can rely on, so every field is looked up by a list of likely
// header names (case, spaces and punctuation ignored). Whatever is not in the file stays empty ("—" on screen).
// The export carries no material – such orders are created without items; items / qty are entered on the
// Loading Advice, and the order is closed by hand (Sales Order → View → Close Order).

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

// field → header names it may come under
const ALIASES = {
  enquiryNo: ['Enquiry No', 'Enquiry Number', 'Enquiry', 'Enq No', 'Enquiry ID', 'Lead No', 'Lead ID'],
  poNo: ['PO Number', 'PO No', 'PO', 'Purchase Order', 'Customer PO'],
  salesPerson: ['Sales Person Name', 'Sales Person', 'Salesperson', 'Sales Executive', 'Assigned To'],
  company: ['Company Name', 'Company', 'Company Details', 'Customer', 'Customer Name', 'Party', 'Client'],
  contact: ['Contact Person', 'Contact Name', 'Contact Person Name', 'Person Name', 'Contact'],
  phone: ['Phone', 'Phone No', 'Phone Number', 'Mobile', 'Mobile No', 'Mobile Number', 'Contact No', 'Contact Number'],
  address: ['Address', 'Location', 'Company Address', 'City'],
  state: ['State'],
  gst: ['GST', 'GST No', 'GSTIN'],
  quotationNo: ['Quotation No', 'Quotation Number', 'Quote No', 'Quotation'],
  quotationValue: ['Quotation Value', 'Quote Value', 'Order Value', 'Value', 'Amount'],
  closedOn: ['Closed On', 'Closed Date', 'Order Received On', 'Order Date', 'Created At', 'Created On', 'Date'],
  // Leads export: only "Order Received" leads become Sales Orders
  status: ['Status', 'Lead Status', 'Stage'],
  // "Chair × 10 Nos, Table × 1 Pcs" – all material of the lead in one cell
  products: ['Products', 'Product List', 'Items'],
  notes: ['Notes', 'Remarks', 'Remark', 'Comments'],
  leadType: ['Lead Type'],
  leadSource: ['Lead Source', 'Source'],
  // optional material columns – one material per row
  item: ['Item', 'Item Name', 'Material', 'Product', 'Product Name'],
  size: ['Size', 'Specification'],
  qty: ['Qty', 'Quantity', 'Order Qty'],
  rate: ['Rate', 'Price'],
};

/** The CSV header that holds `field`, or undefined. */
const headerFor = (headers, field) => {
  const want = ALIASES[field].map(norm);
  return headers.find((h) => want.includes(norm(h)));
};

/** Columns of the file each field was read from – shown to the user after the import. */
export const autoRocketColumns = (headers) =>
  Object.fromEntries(Object.keys(ALIASES).map((f) => [f, headerFor(headers, f)]).filter(([, h]) => h));

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n) => String(n).padStart(2, '0');
/** '30 Nov 2026', '30-Nov-2026', '2026-11-30', '30/11/2026' → '2026-11-30'; '' when blank or unreadable. */
export const anyDate = (v) => {
  const t = String(v ?? '').trim();
  if (!t) return '';
  // Excel date serial number (days since 1899-12-30), e.g. 46356 or 46356.67
  if (/^\d{5}(\.\d+)?$/.test(t)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * 86400000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  m = t.match(/^(\d{1,2})[\s\-/]+([A-Za-z]{3,})[\s\-/,]+(\d{4})/);
  if (m) { const k = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()); if (k >= 0) return `${m[3]}-${pad(k + 1)}-${pad(m[1])}`; }
  m = t.match(/^([A-Za-z]{3,})[\s\-/]+(\d{1,2})[\s,]+(\d{4})/);
  if (m) { const k = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()); if (k >= 0) return `${m[3]}-${pad(k + 1)}-${pad(m[2])}`; }
  return '';
};
/** '₹1,59,654' / '159654.00' → 159654; 0 when not a number. */
const money = (v) => Number(String(v ?? '').replace(/[^0-9.-]/g, '')) || 0;

/** "Chair × 10 Nos, Table × 1 Pcs, Bulb × 0" → [{ desc: 'Chair', qty: 10, uom: 'Nos' }, { desc: 'Table', qty: 1, uom: 'Pcs' }] (0 qty dropped). */
export const parseProducts = (cell) => String(cell ?? '').split(/\s*[,;\n]\s*/).map((part) => {
  const m = part.match(/^(.+?)\s*(?:×|\s[xX*]\s)\s*([\d.]+)\s*(.*)$/);
  if (!m) return part.trim() ? { desc: part.trim(), qty: 0, uom: '' } : null;
  return { desc: m[1].trim(), qty: Number(m[2]) || 0, uom: m[3].trim() };
}).filter((p) => p && p.desc && p.qty > 0);
const phoneLike = (s) => /^\+?[\d\s-]{8,}$/.test(String(s).trim());

/**
 * "Company Details" can be one cell with several lines (company / contact / phone / address, as on the
 * AutoRocket screen). Separate columns win over what is read from the lines.
 */
const splitCompany = (cell) => {
  const lines = String(cell ?? '').split(/\r?\n|\s*\|\s*/).map((s) => s.trim()).filter(Boolean);
  if (lines.length <= 1) return { company: lines[0] || '' };
  const [company, ...rest] = lines;
  const phone = rest.find(phoneLike) || '';
  const others = rest.filter((l) => l !== phone);
  return { company, contact: others[0] || '', phone, address: others.slice(1).join(', ') };
};

/**
 * rows → { orders, errors, skipped, cols }.
 *  existing = current Sales Orders (an Enquiry No already imported is skipped, so a file can be imported twice safely)
 *  by       = the user importing
 */
export function parseAutoRocket(rows, existing, by) {
  const headers = Object.keys(rows[0] || {});
  const col = Object.fromEntries(Object.keys(ALIASES).map((f) => [f, headerFor(headers, f)]));
  const get = (r, f) => (col[f] ? String(r[col[f]] ?? '').trim() : '');
  const seen = new Set((existing || []).filter((o) => o.type === 'sales' && o.enquiryNo).map((o) => norm(o.enquiryNo)));

  // one order per Enquiry No (several rows of one enquiry = several material lines)
  const groups = new Map();
  rows.forEach((r, i) => {
    const key = get(r, 'enquiryNo') || `#row${i + 2}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ r, rowNo: i + 2 });
  });

  const orders = [];
  const errors = [];
  const skipped = [];
  const notReceived = []; // Leads export: leads whose status is not "Order Received"
  groups.forEach((list, key) => {
    const { r } = list[0];
    const enquiryNo = get(r, 'enquiryNo');
    if (col.status && norm(get(r, 'status')) !== 'orderreceived') { notReceived.push(enquiryNo || key); return; }
    if (enquiryNo && seen.has(norm(enquiryNo))) { skipped.push(enquiryNo); return; }
    const fromCell = splitCompany(get(r, 'company'));
    const party = fromCell.company;
    if (!party) { errors.push(`${enquiryNo || `Row ${list[0].rowNo}`} – company / customer name is empty`); return; }
    const address = [get(r, 'address') || fromCell.address, get(r, 'state')].filter(Boolean).join(', ');
    const value = money(get(r, 'quotationValue'));
    // material: one item per row (Item / Qty columns), or all of them in one "Products" cell
    const items = [
      ...list.map(({ r: x }) => ({ desc: get(x, 'item'), size: get(x, 'size'), grade: '', qty: money(get(x, 'qty')), rate: money(get(x, 'rate')) })),
      ...parseProducts(get(r, 'products')).map((p) => ({ desc: p.desc, size: '', grade: '', uom: p.uom, qty: p.qty, rate: 0 })),
    ].filter((i) => i.desc && i.qty > 0);
    orders.push({
      source: 'autorocket',
      enquiryNo, quotationNo: get(r, 'quotationNo'), quotationValue: value,
      date: anyDate(get(r, 'closedOn')) || new Date().toISOString().slice(0, 10),
      party, acName: '', custRef: get(r, 'poNo'), poValue: value,
      salesPerson: get(r, 'salesPerson') || by,
      contact: { name: get(r, 'contact') || fromCell.contact || '', phone: get(r, 'phone') || fromCell.phone || '' },
      billingInfo: { party, address, gst: get(r, 'gst') },
      shipTo: address, freightTerms: '', deliveryDate: '', paymentTerms: '', remarks: get(r, 'notes'),
      leadType: get(r, 'leadType'), leadSource: get(r, 'leadSource'),
      items, // from Products / Item columns; empty when the export has no material – then entered on the Loading Advice
      by, status: 'pending',
    });
    if (enquiryNo) seen.add(norm(enquiryNo));
  });
  return { orders, errors, skipped, notReceived, cols: Object.fromEntries(Object.entries(col).filter(([, h]) => h)) };
}

/** Sales Order imported from AutoRocket without material – qty is not known until the Loading Advice. */
export const isOpenQtyOrder = (o) => !(o.items || []).length;
