// Constants, labels and seed data (UI-only – everything lives in localStorage)
import { isAdminUser } from './components/auth.js';
import { OLD_RATES, OLD_DATES } from './lib/sizeDiffHistory.js';

export const SUBSYSTEMS = [
  { key: 'sales', label: 'Sales' },
  { key: 'purchase', label: 'Purchase' },
];

// One subsystem per step.
// Sales (loaded truck goes out):  Advice → Verification → First Weighment → Loading → Final Weighment
//   → Invoice Quantity Adjustment → Invoice & Document Verification → Gate Pass → Gate-Out
// Purchase (truck unloads, leaves EMPTY – supplier already billed, nothing of ours travels with it):
//   Advice → Verification → First Weighment → Unloading → Final Weighment → Invoice Quantity Adjustment → Material Receipt (GRN) → Gate-Out
// `only` limits a module to one subsystem.
export const MODULES = [
  // Paperwork that comes BEFORE a truck: Sales Order (customer) / Purchase Order (vendor → Create PO → verification).
  // Create PO is Purchase only – a Sales Order goes straight to Order Verification (no PO on the sales side).
  { key: 'order', label: 'Sales Order / Purchase Order', actions: ['view', 'create', 'action'] },   // Action = may delete an order
  { key: 'po', label: 'Create PO', actions: ['view', 'action'], only: 'purchase' },
  { key: 'orderapproval', label: 'Order Verification', actions: ['view', 'action'] },
  { key: 'inventory', label: 'Advice', actions: ['view', 'create', 'action'] },
  { key: 'arrival', label: 'Vehicle Arrival', actions: ['view', 'action'] },
  { key: 'gatein', label: 'Gate In', actions: ['view', 'action'] },
  { key: 'weighin', label: 'First Weighment', actions: ['view', 'action'] },
  { key: 'loading', label: 'Loading / Unloading', actions: ['view', 'action'] },
  { key: 'weighout', label: 'Final Weighment', actions: ['view', 'action'] },
  { key: 'adjustment', label: 'Invoice Quantity Adjustment', actions: ['view', 'action'] },
  { key: 'billing', label: 'Invoice & Document Verification', actions: ['view', 'action'], only: 'sales' },
  { key: 'gatepass', label: 'Gate Pass', actions: ['view', 'action'], only: 'sales' },
  { key: 'grn', label: 'Material Receipt (GRN)', actions: ['view', 'action'], only: 'purchase' },
  { key: 'accounts', label: 'Accounts & Finance', actions: ['view', 'action'], only: 'purchase' },
  { key: 'gateout', label: 'Gate-Out', actions: ['view', 'action'] },
];
export const modulesFor = (sub) => MODULES.filter((m) => !m.only || m.only === sub);

export const ACTION_LABEL = { view: 'View', create: 'Create', action: 'Action / Approve' };

// Sidebar pages outside Sales / Purchase. A User sees one only when it is ticked in
// Profile → Permissions → Sidebar Menu Access (stored as perms['menu.<key>'] = ['view']).
// Dashboard and Inventory are on by default; Master pages are off by default. Admins see all.
export const MENU_PAGES = [
  { key: 'dashboard', label: 'Dashboard', group: 'Main', path: '/', icon: 'dashboard', on: true },
  { key: 'productionPlanning', label: 'Production Planning', group: 'Main', path: '/production/dashboard', icon: 'products' },
  // Sidebar group "Inventory System": Dashboard, Raw Material Data, Finished Good Data
  { key: 'inventory', label: 'Inventory Dashboard', group: 'Main', path: '/inventory', icon: 'stock', on: true },
  { key: 'salesDashboard', label: 'Sales Dashboard', group: 'Main', path: '/sales/dashboard', icon: 'dashboard', on: true },
  { key: 'purchaseDashboard', label: 'Purchase Dashboard', group: 'Main', path: '/purchase/dashboard', icon: 'dashboard', on: true },
  { key: 'invRaw', label: 'Raw Material Data', group: 'Main', path: '/inventory/raw-material', icon: 'rawmat', on: true },
  { key: 'invFinished', label: 'Finished Good Data', group: 'Main', path: '/inventory/finished-goods', icon: 'finished', on: true },
  { key: 'products', label: 'Products', group: 'Master', path: '/master/products', icon: 'products' },
  { key: 'vendors', label: 'Vendors', group: 'Master', path: '/master/vendors', icon: 'vendors' },
  { key: 'paymentTerms', label: 'Payment Terms', group: 'Master', path: '/master/payment-terms', icon: 'payterms' },
  { key: 'poFormat', label: 'PO Format', group: 'Master', path: '/master/po-format', icon: 'pdf' },
  { key: 'billFormat', label: 'Bill Format', group: 'Master', path: '/master/bill-format', icon: 'pdf' },
  { key: 'uom', label: 'UOM', group: 'Master', path: '/master/uom', icon: 'uom' },
  { key: 'departments', label: 'Departments', group: 'Master', path: '/master/departments', icon: 'departments' },
  { key: 'sizeDiff', label: 'Size Difference', group: 'Master', path: '/master/size-diff', icon: 'tat' },
  { key: 'shifts', label: 'Company Shifts', group: 'Master', path: '/master/shifts', icon: 'shifts' },
  { key: 'tat', label: 'TAT Settings', group: 'Master', path: '/master/tat', icon: 'tat' },
  { key: 'aiScan', label: 'AI Photo Scan', group: 'Master', path: '/master/ai-scan', icon: 'products' },
];
/** Master → Size Difference: the ₹/MT difference of a size (e.g. 60X40X2.80), matched ignoring spaces, case and x / × / *. */
export const sizeKeyOf = (s) => String(s || '').toUpperCase().replace(/[×*]/g, 'X').replace(/[^A-Z0-9.X]/g, '');
// Every rate of a Master → Size Difference row by date: the 2023 sheet rates, the saved history, then Old and New.
export const SIZE_OLD_DATE = '2026-04-01';
export const SIZE_NEW_DATE = '2026-12-10';
export const sizeTimelineOf = (r) => {
  const m = {};
  const legacy = OLD_RATES[String(r.size).toUpperCase().replace(/[×*]/g, 'X').replace(/\s/g, '')];
  if (legacy) OLD_DATES.forEach((d, i) => { if (legacy[i] != null) m[d] = legacy[i]; });
  (r.hist || []).forEach((x) => { m[x.date] = x.rate; });
  if (r.old != null) m[r.oldDate || SIZE_OLD_DATE] = Number(r.old) || 0;
  if (r.new != null) m[r.newDate || SIZE_NEW_DATE] = Number(r.new) || 0;
  return m;
};
// The Difference (₹/MT) of a size that was in force on `date` (YYYY-MM-DD): the latest rate that started on or before it
// (the oldest rate when the date is earlier than all). type = 'New' for the current rate, 'Old' for an earlier one.
// null when the size is not in the master.
export const sizeDiffOn = (settings, size, date) => {
  const k = sizeKeyOf(size);
  const row = k ? (settings?.sizeDiff || []).find((r) => sizeKeyOf(r.size) === k) : null;
  if (!row) return null;
  const m = sizeTimelineOf(row);
  const days = Object.keys(m).sort();
  if (!days.length) return null;
  const d = String(date || '').slice(0, 10);
  const pick = [...days].reverse().find((x) => x <= d) || days[0];
  return { rate: Number(m[pick]) || 0, type: pick === days[days.length - 1] ? 'New' : 'Old' };
};
// HSN codes of the materials we sell / buy; used on the invoice when Master → Products has no HSN for the item
const HSN_CODES = [['mill scale', '26190090'], ['scrap', '72044900'], ['pipe', '730630'], ['strip', '72111950']];
export const hsnOfName = (desc) => {
  const d = String(desc || '').toLowerCase();
  return HSN_CODES.find(([k]) => d.includes(k))?.[1] || '';
};
/** Is sidebar page `key` open to user `u`? */
export const menuAllowed = (u, key) => {
  if (isAdminUser(u)) return true;
  const p = u?.perms?.[`menu.${key}`];
  return p ? p.includes('view') : !!MENU_PAGES.find((m) => m.key === key)?.on;
};

export const labelsFor = (sub) =>
  sub === 'purchase'
    ? { act: 'Unloading', advice: 'Unloading Advice', party: 'Vendor', prefix: 'PUR' }
    : { act: 'Loading', advice: 'Loading Advice', party: 'Vendor', prefix: 'SLS' };

// A truck's actual purpose (Loading / Unloading) is chosen per-advice via a dropdown at
// creation, independent of the Sales/Purchase subsystem it was created under (e.g. a
// sales return can be an "Unloading" even though it lives in the Sales subsystem).
// Falls back to the subsystem's default act for older records that have no `purpose`.
export const actOf = (a) => (a.purpose === 'unloading' ? 'Unloading' : a.purpose === 'loading' ? 'Loading' : labelsFor(a.type).act);

// Freight terms. Sales: EX = the party collects with its own vehicle (freight paid by the party),
// FOR = we deliver to the destination (freight paid by us, added to the invoice).
// Purchase flips: EX = we collect from the supplier (freight paid by us),
// FOR = the supplier delivers to the plant (freight paid by the supplier).
// Older records without the field: if we carry a freight amount we bear it
// (Sales → FOR, Purchase → EX), otherwise the other party does.
export const termsOf = (a) => {
  if (a.freightTerms) return a.freightTerms;
  const weBear = Number(a.freight) > 0;
  return a.type === 'purchase' ? (weBear ? 'ex' : 'for') : (weBear ? 'for' : 'ex');
};
export const termsText = (sub, terms) =>
  ({
    sales: { ex: 'EX', for: 'FOR' },
    purchase: { ex: 'EX', for: 'FOR' },
  }[sub][terms]);
// Do we carry the freight cost on our side (shown in billing / bilty)?
export const weBearFreight = (a) => (a.type === 'purchase' ? termsOf(a) === 'ex' : termsOf(a) === 'for');

// Does user `u` hold `action` ('view' | 'create' | 'action') on page `key` ("sales.gatein")?
// Either through their own permission, or because a colleague who has it listed `u` among their
// Alternative Users for that page (so `u` can cover when the colleague is away).
// `alt[key]` is a list of user ids (a single id string from older saves is accepted too).
export const altsOf = (u, key) => [].concat(u?.alt?.[key] || []);
export const userCan = (users, u, key, action = 'view') =>
  isAdminUser(u) || // Super Admin / Admin can do everything
  !!u?.perms?.[key]?.includes(action) ||
  users.some((o) => o.id !== u?.id && altsOf(o, key).includes(u?.id) && o.perms?.[key]?.includes(action));

// Display name AND url slug for each module – both follow the subsystem's own wording
// (Sales = Loading, Purchase = Unloading), not a generic combined label.
export const nameOf = (sub, key) => {
  const L = labelsFor(sub);
  return {
    order: sub === 'purchase' ? 'Purchase Order' : 'Sales Order',
    orderapproval: 'Order Verification',
    indent: 'Purchase Indent',
    indentapproval: 'Indent Approval',
    po: 'Create PO',
    inventory: L.advice,
    arrival: 'Vehicle Arrival',
    gatein: 'Gate In',
    weighin: 'First Weighment',
    loading: L.act,
    weighout: 'Final Weighment',
    adjustment: 'Invoice Quantity Adjustment',
    billing: 'Invoice & Document Verification',
    // Legacy labels kept so existing TAT rules can still be identified and removed.
    docverify: 'Document Verification (legacy)',
    clearance: 'Security Clearance (legacy)',
    grn: 'Material Receipt (GRN)',
    accounts: 'Accounts & Finance',
    gatepass: 'Gate Pass',
    gateout: 'Gate-Out',
  }[key];
};
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
// Keep established URLs when a visible label changes, so existing bookmarks still work.
export const slugOf = (sub, key) => ({ weighin: 'weighment', billing: 'billing', gateout: 'gate-out', gatein: 'gate-in-verification', orderapproval: 'order-approval', po: 'create-po' }[key] || slugify(nameOf(sub, key)));
export const moduleOfSlug = (sub, slug) => modulesFor(sub).map((m) => m.key).find((k) => slugOf(sub, k) === slug);

// SOP: Advice → Verification → First Weighment → Loading → Final Weighment
//      → Invoice Quantity Adjustment → Invoice & Document Verification → Gate-Out
// Each stage names the step that is PENDING on that truck right now.
// Each stage names the chain link that is PENDING on that truck. Tone = responsible department.
export const STAGES = {
  CREATED: { label: 'Gate In', tone: 'gray' },
  GATED_IN: { label: 'First Weighment', tone: 'blue' },
  TARE_DONE: { label: 'Loading / Unloading', tone: 'amber' },
  LOADED: { label: 'Final Weighment', tone: 'blue' },
  ADJUSTMENT: { label: 'Invoice Quantity Adjustment', tone: 'purple' },
  FINAL_DONE: { label: 'Invoice & Document Verification', tone: 'purple' },
  BILLED: { label: 'Invoice & Document Verification', tone: 'purple' }, // legacy records are normalized to FINAL_DONE
  DOC_OK: { label: 'Gate-Out', tone: 'teal' }, // legacy only
  GATEPASS: { label: 'Gate Pass', tone: 'purple' }, // sales: gate pass pending (after invoice)
  CLEARED: { label: 'Gate-Out', tone: 'teal' },
  OUT: { label: 'Vehicle Released', tone: 'green' },
};

// The process-control chain per subsystem, shown on the dashboard.
export const SOP_FLOW = ['Advice', 'Verification', 'First Weighment', 'Loading', 'Final Weighment', 'Invoice Quantity Adjustment', 'Invoice & Document Verification', 'Gate Pass', 'Gate-Out'];
export const PURCHASE_FLOW = ['Advice', 'Verification', 'First Weighment', 'Unloading', 'Final Weighment', 'Invoice Quantity Adjustment', 'Material Receipt (GRN)', 'Gate-Out'];
export const STAGE_ORDER = Object.keys(STAGES);

// Purchase never passes through our billing / dispatch-document / gate-pass stages:
// after Final Weighment (FINAL_DONE = GRN pending) the GRN moves it straight to CLEARED (Gate-Out pending).
const PURCHASE_SKIP = ['BILLED', 'DOC_OK', 'GATEPASS'];
const SALES_STAGES = ['CREATED', 'GATED_IN', 'TARE_DONE', 'LOADED', 'ADJUSTMENT', 'FINAL_DONE', 'GATEPASS', 'CLEARED', 'OUT'];
export const stagesFor = (sub) => (sub === 'purchase' ? STAGE_ORDER.filter((s) => !PURCHASE_SKIP.includes(s)) : SALES_STAGES);
// Gate-Out step label (same for Sales and Purchase).
export const stageLabel = (stage, sub) =>
  sub === 'purchase' && stage === 'FINAL_DONE' ? 'Material Receipt (GRN)'
    : sub === 'purchase' && stage === 'CLEARED' ? 'Gate-Out'
    : STAGES[stage].label;

// A size typed as "40*40 size" is shown as "40*40" – the column / field is already called Size.
export const cleanSize = (s) => (typeof s === 'string' ? s.replace(/\s*\bsize\b\s*$/i, '').trim() : s);
const cleanLines = (lines) => (Array.isArray(lines) ? lines.map((l) => (l && typeof l.size === 'string' && cleanSize(l.size) !== l.size ? { ...l, size: cleanSize(l.size) } : l)) : lines);
/** Page data from the database with every product / order / advice size cleaned (see cleanSize). */
export function cleanPageSizes(d) {
  const out = { ...d };
  if (d.items) out.items = cleanLines(d.items);
  if (d.orders) out.orders = d.orders.map((o) => (o.items ? { ...o, items: cleanLines(o.items) } : o));
  if (d.advices) out.advices = d.advices.map((a) => (a.items ? { ...a, items: cleanLines(a.items) } : a));
  if (d.stockAdvices) out.stockAdvices = Array.isArray(d.stockAdvices) ? d.stockAdvices.map((a) => (a?.items ? { ...a, items: cleanLines(a.items) } : a)) : d.stockAdvices;
  return out;
}

/**
 * Bring a purchase advice in line with the purchase flow: older records (and seed data
 * written before GRN existed) may sit in sales-only stages or carry billing / gate-pass
 * data. Those move to Gate-Out pending with a GRN record built from the weighment.
 */
export function normalizeAdvice(a) {
  if (a.type === 'sales') {
    // Before this flow was simplified, Billing, Document Verification and Security
    // Clearance were separate steps. Present those records at the matching new step.
    // GATEPASS = gate pass pending; an old GATEPASS record that already has its gate pass is at Gate-Out.
    // A truck at Gate-Out without a gate pass (billed before the Gate Pass step existed) goes to Gate Pass first.
    const hasPass = !!a.dispatch?.gatePassNo;
    const stage = a.stage === 'BILLED' ? 'FINAL_DONE'
      : a.stage === 'GATEPASS' ? (hasPass ? 'CLEARED' : 'GATEPASS')
      : a.stage === 'DOC_OK' || a.stage === 'CLEARED' ? (hasPass ? 'CLEARED' : 'GATEPASS')
      : a.stage;
    return stage === a.stage ? a : { ...a, stage };
  }
  const { billing, docVerify, dispatch, clearance, ...rest } = a;
  const stage = PURCHASE_SKIP.includes(a.stage) ? 'CLEARED' : a.stage;
  let grn = a.grn;
  if (!grn && ['CLEARED', 'OUT'].includes(stage)) {
    const net = typeof a.final?.weight === 'number' && typeof a.tare?.weight === 'number' ? Math.abs(a.tare.weight - a.final.weight) / 1000 : null;
    const time = billing?.time || a.final?.time;
    grn = {
      grnNo: `GRN-${new Date(time || Date.now()).getFullYear()}-${String(a.no).slice(-4)}`,
      netQty: net, invoiceQty: a.invoiceAdjustment?.qty ?? billing?.qty ?? net, quality: 'Accepted', remark: '', time, by: '',
    };
  }
  return { ...rest, stage, ...(grn ? { grn } : {}) };
}
// All stages strictly after `stage` – used to keep a completed step's History tab
// visible no matter how far the truck has since moved along the chain.
// ═══ TAT (turn-around time) – set in Master → TAT Settings ═══
// After the final weighment the truck must leave the plant within `exitMin` minutes.
// If it is late, it must be weighed again before Gate-Out; every re-weighment restarts the clock.
export const DEFAULT_TAT = { sales: { exitMin: 60 }, purchase: { exitMin: 60 } };
export const tatOf = (settings, sub) => ({ ...DEFAULT_TAT[sub], ...(settings?.tat?.[sub] || {}) });
// Time of the latest weighment (re-weighment if any, else the final weighment).
export const lastWeighTime = (a) => a.reweighs?.at(-1)?.time || a.final?.time;
/** Exit-TAT status of a truck that is inside the plant after its final weighment (null otherwise). */
export const exitTat = (a, settings, now = Date.now()) => {
  const from = lastWeighTime(a);
  if (!from || a.stage === 'OUT') return null;
  const limitMin = Number(tatOf(settings, a.type).exitMin) || 0;
  if (!limitMin) return null; // TAT switched off
  const elapsedMin = Math.floor((now - new Date(from)) / 60000);
  return { from, limitMin, elapsedMin, late: elapsedMin > limitMin, overMin: Math.max(0, elapsedMin - limitMin), leftMin: Math.max(0, limitMin - elapsedMin) };
};
export const minText = (m) => `${Math.floor(m / 60) ? Math.floor(m / 60) + ' hr ' : ''}${m % 60} min`;

// ═══ Step TAT rules (Master → TAT Settings → TAT Rules) ═══
// One rule per truck step: "this step must be done within N office hours / minutes after <start>".
// Only office time counts (Working Calendar: office hours, weekly off days, holidays). A start
// outside office hours (night / early / holiday) counts from the next office opening.
// Late steps are only SHOWN (red "Late by" on the step page and the Dashboard) – nothing is blocked.
//   settings.calendar = { start: '10:00', end: '18:00', offDays: [0], holidays: ['2026-12-25', …] }
//   settings.tatRules = [{ id, sub, module, unit: 'hours' | 'minutes', value, from: 'prev' | 'advice' }]
export const DEFAULT_CALENDAR = { start: '10:00', end: '18:00', offDays: [0], holidays: [] };
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const calendarOf = (settings) => ({ ...DEFAULT_CALENDAR, ...(settings?.calendar || {}) });
export const tatRulesOf = (settings) => settings?.tatRules || [];
export const tatRuleFor = (settings, sub, module) => tatRulesOf(settings).find((r) => r.sub === sub && r.module === module) || null;
export const TAT_UNITS = { hours: 'Office hours', minutes: 'Office minutes' };
export const TAT_FROM = { prev: 'Previous stage completed', advice: 'Advice created' };

/**
 * Truck steps a TAT rule can be set on, in order: when the step's clock starts (`from` = the previous
 * step's time) and when it is done. Purchase has GRN; Sales combines invoice and document verification.
 */
const STEP_TIMES = {
  // Advice: from the vehicle's arrival until its Loading / Unloading Advice is made (only trucks that came through Vehicle Arrival)
  inventory: { from: (a) => a.arrival?.time, done: (a) => a.adviceTime || a.arrivalRejected?.time },
  // Gate In: from the advice (an arrived truck: from the moment its advice was made – before that it is waiting on the Advice page)
  gatein: { from: (a) => (a.arrival && !a.adviceDone ? null : a.adviceTime || a.date), done: (a) => a.gateIn?.time },
  weighin: { from: (a) => a.gateIn?.time, done: (a) => a.tare?.time },
  loading: { from: (a) => a.tare?.time, done: (a) => a.loading?.end },
  weighout: { from: (a) => a.loading?.end, done: (a) => a.final?.time },
  adjustment: { from: (a) => a.final?.time, done: (a) => a.invoiceAdjustment?.time },
  billing: { from: (a) => a.invoiceAdjustment?.time || a.final?.time, done: (a) => a.billing?.time },
  grn: { from: (a) => a.invoiceAdjustment?.time || a.final?.time, done: (a) => a.grn?.time },
  gatepass: { from: (a) => a.billing?.time, done: (a) => a.dispatch?.time },
  gateout: { from: (a) => (a.type === 'purchase' ? a.grn?.time : a.dispatch?.time || a.billing?.time), done: (a) => a.gateOut?.time },
};
export const tatSteps = (sub) => modulesFor(sub).filter((m) => STEP_TIMES[m.key]);

const hm = (s) => { const [h, m] = String(s || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const atMin = (d, min) => { const x = new Date(d); x.setHours(0, min, 0, 0); return x; };
const isWorkDay = (d, cal) => !cal.offDays.includes(d.getDay()) && !cal.holidays.includes(dayKey(d));
/** Office opening and closing time of the day `d` falls on (null when the office is shut that day). */
const officeDay = (d, cal) => (isWorkDay(d, cal) ? [atMin(d, hm(cal.start)), atMin(d, hm(cal.end))] : null);
const nextDay = (d) => { const x = new Date(d); x.setDate(x.getDate() + 1); x.setHours(0, 0, 0, 0); return x; };

/** `start` + `minutes` of office time (skips nights, off days and holidays). */
export function addOfficeMinutes(start, minutes, calendar) {
  const cal = { ...DEFAULT_CALENDAR, ...calendar };
  if (hm(cal.end) <= hm(cal.start)) return new Date(new Date(start).getTime() + minutes * 60000); // no valid office hours: plain clock
  let t = new Date(start);
  let left = Math.max(0, Number(minutes) || 0);
  for (let guard = 0; guard < 3700; guard++) {
    const day = officeDay(t, cal);
    if (day && t < day[1]) {
      if (t < day[0]) t = day[0];
      const avail = (day[1] - t) / 60000;
      if (left <= avail) return new Date(t.getTime() + left * 60000);
      left -= avail;
    }
    t = nextDay(t);
  }
  return t;
}

/** Office minutes between two times (0 when `to` is not after `from`). */
export function officeMinutesBetween(from, to, calendar) {
  const cal = { ...DEFAULT_CALENDAR, ...calendar };
  let t = new Date(from);
  const end = new Date(to);
  if (end <= t) return 0;
  if (hm(cal.end) <= hm(cal.start)) return Math.round((end - t) / 60000);
  let sum = 0;
  for (let guard = 0; guard < 3700 && t < end; guard++) {
    const day = officeDay(t, cal);
    if (day) {
      const a = t < day[0] ? day[0] : t;
      const b = end < day[1] ? end : day[1];
      if (b > a) sum += (b - a) / 60000;
    }
    t = nextDay(t);
  }
  return Math.round(sum);
}

/** Plain words for the calendar: "office hours 10:00–18:00, Sunday off, 3 holidays skipped". */
export const calendarText = (calendar) => {
  const cal = { ...DEFAULT_CALENDAR, ...calendar };
  const off = cal.offDays.map((d) => WEEKDAYS[d]).join(', ');
  return `office hours ${cal.start}–${cal.end}${off ? `, ${off} off` : ''}, ${cal.holidays.length} holiday${cal.holidays.length === 1 ? '' : 's'} skipped`;
};

/** Short status of a stepTat result: "On time", "Late by 1 hr 5 min", "Due Fri, 27 Nov, 10:19 am · 45 min left". */
export const tatStatusText = (t, fmt) =>
  !t ? '—'
    : t.late ? `Late${t.lateMin ? ` by ${minText(t.lateMin)}` : ''}`
    : t.done ? 'On time'
    : `Due ${fmt(t.planned)} · ${minText(t.leftMin)} left`;

/**
 * TAT of one truck at one step (null when there is no rule, or the step's clock has not started).
 * Returns { rule, from, planned, done, late, lateMin, leftMin } – minutes are office minutes.
 */
export function stepTat(a, settings, module, now = Date.now()) {
  const rule = tatRuleFor(settings, a.type, module);
  const times = STEP_TIMES[module];
  if (!rule || !times || !Number(rule.value)) return null;
  const from = rule.from === 'advice' ? a.date : times.from(a);
  if (!from) return null;
  const cal = calendarOf(settings);
  const minutes = Number(rule.value) * (rule.unit === 'hours' ? 60 : 1);
  const planned = addOfficeMinutes(from, minutes, cal);
  const done = times.done(a) || null;
  const at = done ? new Date(done) : new Date(now);
  const late = at > planned;
  return {
    rule, from, planned, done, late,
    lateMin: late ? officeMinutesBetween(planned, at, cal) : 0,
    leftMin: late || done ? 0 : officeMinutesBetween(at, planned, cal),
  };
}

/** Unit (MT, Kg, Nos…) of an advice / order line, from Master → Products (matched by item, size and grade). '' if unknown. */
export const unitOf = (masterItems, line) => {
  const nm = (v) => String(v || '').trim().toLowerCase();
  const byName = (masterItems || []).filter((m) => nm(m.name) === nm(line?.desc));
  const m = byName.find((x) => nm(x.size) === nm(line?.size) && nm(x.grade) === nm(line?.grade))
    || byName.find((x) => nm(x.size) === nm(line?.size))
    || byName[0];
  return m?.uom || '';
};
/** One unit for a whole list of lines when they all share it (for totals); '' otherwise. */
export const commonUnit = (masterItems, lines) => {
  const us = [...new Set((lines || []).map((l) => unitOf(masterItems, l)).filter(Boolean))];
  return us.length === 1 ? us[0] : '';
};

export const afterStage = (stage) => STAGE_ORDER.slice(STAGE_ORDER.indexOf(stage) + 1);

// Which page/module acts on a truck at each stage (purchase: GRN after final weighment).
export const STAGE_MODULE = {
  CREATED: 'gatein', GATED_IN: 'weighin', TARE_DONE: 'loading', LOADED: 'weighout', ADJUSTMENT: 'adjustment', FINAL_DONE: 'billing',
  BILLED: 'billing', DOC_OK: 'gateout', GATEPASS: 'gatepass', CLEARED: 'gateout',
};
export const moduleAt = (stage, sub) => (sub === 'purchase' && stage === 'FINAL_DONE' ? 'grn' : STAGE_MODULE[stage]);
// How many trucks of this subsystem are waiting on a module right now (sidebar badge).
export const pendingCount = (advices, sub, key) => advices.filter((a) => a.type === sub && moduleAt(a.stage, sub) === key
  && !a.arrivalRejected && !(key === 'gatein' && a.arrival && !a.adviceDone)).length; // an arrived truck without its advice waits on the Advice page, not at Gate In

/** Department name from Master → Departments. */
export const deptNameOf = (departments, id) => (departments || []).find((d) => d.id === id)?.name || id || '';


// ═══ Sales Orders & Purchase Indents (one list, `type` = subsystem) ═══
// Sales Order status: 'pending' (Order Approval) | 'approved' | 'rejected'. Older orders with no status count as approved.
export const isRejected = (o) => !!o.rejection || o.status === 'rejected'; // Super Admin rejected it in Order Verification – hidden everywhere else until approved again
export const soApproved = (o) => !isRejected(o); // no approval step any more: only an old rejected order is excluded
export const INDENT_STATUS = {
  pending: { label: 'Pending Approval', tone: 'amber' },
  approved: { label: 'Approved', tone: 'blue' },
  po: { label: 'PO Created', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'gray' },
};

/**
 * Qty of an order a truck has already taken (Sales: loaded) / brought (Purchase: unloaded) – counted as soon as the loading / unloading is
 * finished, not only at Gate-Out. Sales: the invoice qty once billed; Purchase: the GRN qty once received. 0 while still waiting / in progress.
 */
const loadedOf = (a) => a.items.reduce((t, i) => t + Number(i.loadQty ?? i.planQty ?? 0), 0);
export const salesDone = (a) => Number(a.billing?.qty ?? (a.loading?.end || a.gateOut ? loadedOf(a) : 0));
export const purchaseDone = (a) => (a.grn ? Number(a.grn.netQty ?? a.grn.invoiceQty ?? loadedOf(a)) : a.loading?.end ? loadedOf(a) : 0);

/**
 * One truck can carry the material of SEVERAL orders of the same party: then every item line has its own orderRef (and rate).
 * refsOf = the orders a truck takes material of · linkedTo = does it take material of order `ref` · isMulti = more than one order ·
 * linesFor = the lines of that truck which belong to order `ref` (all lines when the truck is for one order only) ·
 * doneFor = qty of order `ref` that really went (Sales: loaded / billed) or came (Purchase: unloaded / received) on that truck.
 */
export const refsOf = (a) => [...new Set([a.orderRef, ...(a.items || []).map((i) => i.orderRef)].filter(Boolean))];
export const linkedTo = (a, ref) => refsOf(a).includes(ref);
export const orderRefText = (a) => refsOf(a).join(', ');
export const isMulti = (a) => new Set((a.items || []).map((i) => i.orderRef).filter(Boolean)).size > 1;
export const linesFor = (a, ref) => (isMulti(a) ? a.items.filter((i) => (i.orderRef || a.orderRef) === ref) : a.items);
export const doneFor = (a, ref) => {
  if (!isMulti(a)) return a.type === 'purchase' ? purchaseDone(a) : salesDone(a);
  if (a.type === 'sales' && a.billing?.lines?.length) return a.billing.lines.filter((l) => l.orderRef === ref).reduce((t, l) => t + Number(l.qty || 0), 0);
  const started = a.type === 'purchase' ? (a.grn || a.loading?.end) : (a.loading?.end || a.gateOut);
  return started ? linesFor(a, ref).reduce((t, i) => t + Number(i.loadQty ?? i.planQty ?? 0), 0) : 0;
};

/** Ordered vs. advised vs. dispatched quantity of a Sales Order (advices are linked by orderRef = SO no.). */
export function orderProgress(o, advices) {
  const linked = advices.filter((a) => a.type === 'sales' && linkedTo(a, o.no) && !a.arrivalRejected);
  const plan = (a) => linesFor(a, o.no).reduce((s, i) => s + Number(i.planQty || 0), 0);
  const r = (n) => Math.round(n * 100) / 100;
  const ordered = r(o.items.reduce((s, i) => s + Number(i.qty || 0), 0));
  const planned = r(linked.reduce((s, a) => s + plan(a), 0));
  const dispatched = r(linked.reduce((s, a) => s + doneFor(a, o.no), 0));
  // An order closed by hand (Sales Order → View → Close Order) is Completed – e.g. an AutoRocket order with no qty.
  const status =
    o.closed || (dispatched >= ordered && ordered > 0) ? 'Completed'
      : dispatched > 0 ? 'Partly Dispatched'
      : planned >= ordered && ordered > 0 ? 'Fully Planned'
      : planned > 0 ? 'Partly Planned' : 'Open';
  return { ordered, planned, dispatched, status, advices: linked, openQty: !o.items.length };
}


/** Ordered vs. advised vs. received quantity of a Purchase Order (advices are linked by orderRef = PO no.). Received = GRN quantity. */
export function poProgress(o, advices) {
  const linked = o.po?.no ? advices.filter((a) => a.type === 'purchase' && linkedTo(a, o.po.no) && !a.arrivalRejected) : [];
  const plan = (a) => linesFor(a, o.po?.no).reduce((s, i) => s + Number(i.planQty || 0), 0);
  const r = (n) => Math.round(n * 100) / 100;
  const ordered = r(o.items.reduce((s, i) => s + Number(i.qty || 0), 0));
  const planned = r(linked.reduce((s, a) => s + plan(a), 0));
  const received = r(linked.reduce((s, a) => s + doneFor(a, o.po?.no), 0));
  const status =
    received >= ordered && ordered > 0 ? 'Completed'
      : received > 0 ? 'Partly Received'
      : planned >= ordered && ordered > 0 ? 'Fully Planned'
      : planned > 0 ? 'Partly Planned' : 'Open';
  return { ordered, planned, received, status, advices: linked };
}

// ═══ Sales & Purchase masters (Master → Products, Vendors, Payment Terms, UOM) ═══
// Fields follow the Botivate Master System documentation (Products, UOM, Vendors, Payment Terms).

// ── UOM: Name, abbreviation, description ──
export const blankUom = () => ({ name: '', abbr: '', description: '' });

// ── Parties (doc "Vendors"): Name, Address, Mobile (10 digits), Contact Name, GST (15), PAN (10), email, state, TDS, contact persons ──
// Only two types: 'Sales' = our customers, 'Purchase' = our suppliers.
export const VENDOR_TYPES = ['Sales', 'Purchase'];
export const PARTY_LABEL = { Sales: 'Sales', Purchase: 'Purchase', Transport: 'Transport' };
export const blankVendor = (type = 'Purchase') => ({
  type, name: '', address: '', mobile: '', contactName: '', gst: '', email: '', state: '', district: '', tds: 'No', contacts: [],
});
// Doc rules: Mobile 10 digits, GST 15 chars, PAN 10 chars, valid email.
export const vendorErrors = (v) => {
  const e = {};
  if (!v.name.trim()) e.name = 'Name is required';
  if (v.mobile && !/^\d{10}$/.test(v.mobile)) e.mobile = 'Mobile must be 10 digits';
  if (v.gst && v.gst.trim().length !== 15) e.gst = 'GST must be 15 characters';
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) e.email = 'Enter a valid email';
  return e;
};

// ── Payment Terms: Value (text) – add and delete only, no edit ──

// ── Product group heads (the "group head" a product belongs to) ──

// ── Products: Name (2–100), SKU (auto when blank, e.g. RM-0001), unit, price, item/service, item type,
//    group head, opening qty, reorder levels (MOQ, safety stock, max level), vendors ──
// Kept beside the doc fields: size + grade (an advice line is matched to a product by name + size + grade),
// use (Sales product or Purchase product – set by the Master page it is created on), HSN, GST %, store location, active.
// Field keys: code = SKU, uom = unit, rate = price, kind = item/service, category = item type,
// openingStock = opening qty, minStock = safety stock, maxStock = max level.
export const ITEM_USE = { sales: 'Sales', purchase: 'Purchase' };
// Item type → SKU prefix used when the SKU is left blank.
export const ITEM_TYPES = { 'Finished Goods': 'FG', 'Raw Material': 'RM', 'Consumable / Packing': 'CN', Spares: 'SP', Scrap: 'SC', Other: 'OT' };
export const ITEM_CATEGORIES = Object.keys(ITEM_TYPES);
export const blankItem = () => ({
  name: '', code: '', uom: 'MT', rate: '', kind: 'item', category: 'Finished Goods', groupHead: '',
  openingStock: '', moq: '', minStock: '', maxStock: '', vendorIds: [],
  size: '', grade: '', use: 'sales', hsn: '', gstPct: 18, location: '', active: true,
});
/** Next free SKU for an item type: highest PREFIX-NNNN in use + 1 (e.g. RM-0001). */
export const nextSku = (items, category) => {
  const p = (ITEM_TYPES[category] || 'OT') + '-';
  const max = items.reduce((m, x) => (x.code?.startsWith(p) && /^\d+$/.test(x.code.slice(p.length)) ? Math.max(m, Number(x.code.slice(p.length))) : m), 0);
  return p + String(max + 1).padStart(4, '0');
};
export const itemErrors = (f, items, id) => {
  const e = {};
  const name = String(f.name || '').trim();
  if (name.length < 2 || name.length > 100) e.name = 'Name must be 2–100 characters';
  const code = String(f.code || '').trim().toLowerCase();
  if (code && items.some((x) => x.id !== id && String(x.code).toLowerCase() === code)) e.code = 'This SKU is already used';
  if (!f.uom) e.uom = 'Unit is required';
  if (Number(f.maxStock) && Number(f.minStock) > Number(f.maxStock)) e.maxStock = 'Max level must be more than safety stock';
  return e;
};


// ═══ Stock (Inventory page) ═══
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
/** Does an advice / order line belong to this product? (same name + size; grade too when the product has one) */
export const lineIsItem = (line, item) =>
  norm(line.desc) === norm(item.name) && norm(line.size) === norm(item.size) && (!item.grade || !line.grade || norm(line.grade) === norm(item.grade));
const lineQty = (l) => Number(l.loadQty ?? l.planQty) || 0;
const qtyOf = (advices, item) => advices.reduce((s, a) => s + a.items.filter((l) => lineIsItem(l, item)).reduce((x, l) => x + lineQty(l), 0), 0);
const r3 = (n) => Math.round(n * 1000) / 1000;

/**
 * Stock of one product from the truck movements:
 *  received   = purchase trucks whose GRN is done (material is in our store)
 *  dispatched = sales trucks that have gone out (Gate-Out done)
 *  inStock    = opening qty + received − dispatched − mill consumption + mill output
 *  reserved   = sales trucks in process (advice made, not yet out) – already promised
 *  incoming   = purchase trucks on the way / inside, GRN not yet done
 *  available  = inStock − reserved
 * Reorder: when available + incoming falls to the Safety Stock, order up to the Max Level –
 * never less than the MOQ.
 */
export function stockOf(item, allAdvices, production) {
  const advices = allAdvices.filter((a) => !a.arrivalRejected); // a rejected arrival is not a truck of ours
  const sales = advices.filter((a) => a.type === 'sales');
  const purchase = advices.filter((a) => a.type === 'purchase');
  // a GRN marked "Rejected" means the material was not taken into store – it does not add to stock
  const received = qtyOf(purchase.filter((a) => a.grn && a.grn.quality !== 'Rejected'), item);
  const incoming = qtyOf(purchase.filter((a) => !a.grn), item);
  const dispatched = qtyOf(sales.filter((a) => a.stage === 'OUT'), item);
  const reserved = qtyOf(sales.filter((a) => a.stage !== 'OUT'), item);
  const productionRuns = production?.closedRuns || [];
  const productionUsed = productionRuns.reduce((sum, run) => sum + (run.closeReport?.consumption || [])
    .filter((x) => x.itemId === item.id).reduce((n, x) => n + (Number(x.qty) || 0), 0), 0);
  // Repair / Mix adjustment is entered in KG and consumes a Purchase item too.
  const productionMixUsed = productionRuns.reduce((sum, run) => sum
    + (run.closeReport?.mix?.itemId === item.id ? (Number(run.closeReport.mix.qtyKg) || 0) / 1000 : 0), 0);
  const productionMade = productionRuns.reduce((sum, run) => sum + (run.closeReport?.output?.itemId === item.id ? Number(run.closeReport.output.qty) || 0 : 0)
    + (run.closeReport?.extraOutputs || []).filter((x) => x.itemId === item.id).reduce((a, x) => a + (Number(x.qty) || 0), 0), 0);
  const inStock = (Number(item.openingStock) || 0) + received - dispatched - productionUsed - productionMixUsed + productionMade;
  const available = inStock - reserved;
  const safety = Number(item.minStock) || 0;
  const max = Number(item.maxStock) || 0;
  const net = available + incoming; // what we will have once the purchase trucks on the way are received
  const low = safety > 0 ? net <= safety : net < 0;
  const buys = item.use !== 'sales';
  const need = Math.max(0, (max || safety) - net);
  const toBuy = buys && low ? r3(Math.max(need, Number(item.moq) || 0)) : 0;
  const status = available <= 0 ? (buys ? 'Purchase needed' : 'Out of stock') : low ? (buys ? 'Purchase needed' : 'Low stock') : 'OK';
  return {
    received: r3(received), incoming: r3(incoming), dispatched: r3(dispatched), reserved: r3(reserved), productionUsed: r3(productionUsed + productionMixUsed), productionMade: r3(productionMade),
    inStock: r3(inStock), available: r3(available), low, toBuy, status,
  };
}

/** Where a master row is still used – checked before delete ("impact check" in the doc). Returns the reasons. */
export function impactOf(kind, row, state) {
  const out = [];
  const add = (list, label) => list.length && out.push(`${list.length} ${label}`);
  if (kind === 'items') {
    add(state.advices.filter((a) => a.items.some((l) => lineIsItem(l, row))), 'advice(s)');
    add((state.orders || []).filter((o) => o.items.some((l) => lineIsItem(l, row))), 'order / indent(s)');
  }
  if (kind === 'vendors') {
    add((state.orders || []).filter((o) => norm(o.po?.supplier) === norm(row.name) || norm(o.party) === norm(row.name)), 'order / PO(s)');
    add(state.advices.filter((a) => norm(a.party) === norm(row.name)), 'advice(s)');
  }
  if (kind === 'uoms') add((state.items || []).filter((x) => x.uom === row.abbr), 'product(s)');
  if (kind === 'departments') add((state.userDir || state.users || []).filter((u) => u.dept === row.id), 'user(s)');
  if (kind === 'groupHeads') add((state.items || []).filter((x) => x.groupHead === row.id), 'product(s)');
  return out;
}


// Orders that can become an advice. Sales: any approved Sales Order. Purchase: only indents that already have a PO (the PO no. is the advice's order ref).
export const sourcesFor = (sub, orders) =>
  sub === 'purchase'
    ? orders.filter((o) => o.type === 'purchase' && (o.vendor || o.po) && !isRejected(o)).map((o) => ({ ref: o.po?.no || o.no, label: `${o.po?.no || o.no} – ${o.vendor || o.po?.supplier || ''}`, o }))
    :orders.filter((o) => o.type === 'sales' && soApproved(o)).map((o) => ({ ref: o.no, label: `${o.no} – ${o.party}`, o }));

// Orders still waiting for an advice: per product, what is ordered minus what earlier advices of the same order already planned.
const keyOf = (i) => `${i.desc}|${i.size}`;
export function pendingFrom(sub, orders, advices) {
  return sourcesFor(sub, orders).map((src) => {
    const done = advices.filter((a) => a.type === sub && linkedTo(a, src.ref) && !a.arrivalRejected);
    const single = src.o.items.length === 1; // an order of one product: every advice of the order is for that product, whatever size / name the advice line carries
    const items = src.o.items.map((i) => {
      // a Sales Order line has only the product (size and type are chosen on the advice): it counts the planned qty of every size of that product
      // (the advice line is named with its size, e.g. order "MS PIPE" → advice "MS Pipe 96 X 48")
      const same = (x) => single || (i.size ? keyOf(x) === keyOf(i) : norm(x.desc) === norm(i.desc) || (sub === 'sales' && norm(x.desc).startsWith(norm(i.desc))));
      // a truck already billed counts with its invoice qty (what really went), the others with their loaded / planned qty
      const qtyOfAdvice = (a) => (single && sub === 'sales' && a.billing?.qty != null && !isMulti(a) ? Number(a.billing.qty) : linesFor(a, src.ref).filter(same).reduce((n, x) => n + Number(x.loadQty ?? x.planQty ?? 0), 0));
      const used = done.reduce((t, a) => t + qtyOfAdvice(a), 0);
      return { ...i, left: r3(Math.max(0, Number(i.qty || 0) - used)) };
    });
    // Sales Order without material (imported from AutoRocket): qty is not known – it waits for advices until closed by hand
    const openQty = sub === 'sales' && !src.o.items.length;
    return {
      ...src, party: sub === 'purchase' ? (src.o.vendor || src.o.po?.supplier || '') : src.o.party, items, openQty, advicesDone: done.length,
      total: r3(items.reduce((t, i) => t + Number(i.qty || 0), 0)), left: r3(items.reduce((t, i) => t + i.left, 0)),
    };
  }).filter((x) => !x.o.closed && (x.left > 0 || x.openQty));
}


/**
 * One Sales Order / Purchase Order with what is ordered, what has gone (Sales: dispatched = Gate-Out done, Purchase: received = GRN done)
 * and what is still pending. `toCome` = ordered minus what advices already cover (an order with nothing left to come is not offered at Vehicle Arrival).
 */
/** Payment terms of an order as text: Advance Payment / 7 Days / 15 Days / N Days (custom), else the older free text. */
export const payTermsText = (o) => {
  const t = o?.payTerms;
  if (t === 'advance') return Number(o.advanceAmt) > 0 ? `Advance Payment (₹ ${Number(o.advanceAmt).toLocaleString('en-IN')})` : 'Advance Payment';
  if (t === '7' || t === '15') return t + ' Days';
  if (t === 'custom' && Number(o.payDays) > 0) return Number(o.payDays) + ' Days';
  return o?.paymentTerms || '';
};
export const isAdvance = (o) => o?.payTerms === 'advance' || /advance/i.test(o?.paymentTerms || '');
export function orderStatus(o, advices) {
  const sub = o.type;
  const ref = sub === 'purchase' ? (o.po?.no || o.no) : o.no;
  const linked = (advices || []).filter((x) => x.type === sub && linkedTo(x, ref) && !x.arrivalRejected);
  const plan = (x) => linesFor(x, ref).reduce((t, i) => t + Number(i.planQty || 0), 0);
  const ordered = r3(o.items.reduce((t, i) => t + Number(i.qty || 0), 0));
  const planned = r3(linked.reduce((t, x) => t + plan(x), 0));
  const done = r3(linked.reduce((t, x) => t + doneFor(x, ref), 0));
  const rate = Number(o.items.find((i) => Number(i.rate) > 0)?.rate) || Number(o.po?.rate) || 0;
  // date-wise: every truck that has taken / brought material of this order, oldest first, with what was still pending after it
  let left = ordered;
  const lines = linked
    .map((x) => ({ no: x.no, vehicle: x.transport?.vehicle || '', billNo: (sub === 'purchase' ? x.accounts?.billNo : x.billing?.invoiceNo) || '', type: [...new Set(linesFor(x, ref).map((i) => i.grade).filter(Boolean))].join(', '), qty: r3(doneFor(x, ref)), date: sub === 'purchase' ? (x.grn?.time || x.loading?.end) : (x.gateOut?.time || x.billing?.time || x.loading?.end) }))
    .filter((x) => x.qty > 0)
    .sort((p, q) => String(p.date || '').localeCompare(String(q.date || '')))
    .map((x) => { left = r3(left - x.qty); return { ...x, pendingAfter: Math.max(0, left) }; });
  return {
    o, ref, sub, lines, party: sub === 'purchase' ? (o.vendor || o.po?.supplier || '') : o.party, date: o.date,
    ordered, planned, done, pending: r3(Math.max(0, ordered - done)), toCome: r3(Math.max(0, ordered - Math.max(planned, done))), rate, trucks: linked.length,
    payText: payTermsText(o), advance: isAdvance(o), special: !!o.special, specialRemark: o.special ? (o.remarks || '') : '',
  };
}
/** The order an advice belongs to (matched by its orderRef), with its status – null when the advice has no order. */
export function orderInfo(orders, advices, a) {
  if (!a?.orderRef) return null;
  const o = (orders || []).find((x) => x.type === a.type && (a.type === 'purchase' ? (x.po?.no || x.no) : x.no) === a.orderRef);
  return o ? orderStatus(o, advices) : null;
}
/** Every order a truck takes material of (one for an ordinary truck, several for a multi-order truck). */
export const orderInfos = (orders, advices, a) => refsOf(a || { items: [] }).map((ref) => orderInfo(orders, advices, { type: a.type, orderRef: ref })).filter(Boolean);
/** Orders a vehicle can still come for: not closed and not fully dispatched / received. */
export const openOrders = (sub, orders, advices) =>
  sourcesFor(sub, orders).filter((s) => !s.o.closed).map((s) => orderStatus(s.o, advices)).filter((x) => x.ordered === 0 || x.toCome > 0);

// Sidebar badges of the Order pages, worked out from the orders themselves (so they change at once when an order moves on).
// po (Purchase only) = orders whose PO is not generated or not sent yet · orderapproval (Order Verification) = orders not verified yet.
export const poSentOf = (o) => !!o.po && (!!o.po.sentAt || o.status === 'po'); // old indent POs were already sent
export const orderCounts = (orders = [], sub) => {
  const mine = orders.filter((o) => o.type === sub && (sub === 'purchase' ? (o.vendor || o.po) && !isRejected(o) : soApproved(o)));
  const verify = { orderapproval: mine.filter((o) => !o.verified).length };
  return sub === 'purchase' ? { po: mine.filter((o) => !poSentOf(o)).length, ...verify } : verify;
};
