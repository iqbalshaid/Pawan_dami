const OLD_DATE = '2026-04-01';
export const PURCHASE_NEW_DATE = '2026-12-09';

const sizeKey = (value) => String(value || '').toUpperCase().replace(/[×*]/g, 'X').replace(/[^A-Z0-9.X]/g, '');
// Party names can arrive with a contact in brackets (e.g. "B S SPONGE-(Ravi
// Garg)") while the master keeps the registered name.  Ignore that contact
// and common legal suffixes before matching the insurance master.
const partyKey = (value) => String(value || '')
  .replace(/\([^)]*\)/g, ' ')
  .toUpperCase()
  .replace(/\b(PVT|PRIVATE|LTD|LIMITED|LLP|CO|COMPANY)\b/g, '')
  .replace(/[^A-Z0-9]/g, '');

export const PURCHASE_SIZE_DIFF_SEED = [
  ['32 OD & 25 X 25', '98-100X1.20', 3600, 4100], ['32 OD & 25 X 25', '98-100X1.65', 2900, 3400], ['32 OD & 25 X 25', '98-100X2.00', 2900, 3400], ['32 OD & 25 X 25', '98-100X2.20', 2900, 3400], ['32 OD & 25 X 25', '98-100X2.50', 2900, 3400], ['32 OD & 25 X 25', '98-100X2.90', 2900, 3400],
  ['41 OD / 41 X 21 / 31 X 31', '128-130X1.20', 3300, 4100], ['41 OD / 41 X 21 / 31 X 31', '128-130X1.60', 2600, 3400], ['41 OD / 41 X 21 / 31 X 31', '128-130X2.00', 2600, 3400], ['41 OD / 41 X 21 / 31 X 31', '128-130X2.20', 2600, 3400], ['41 OD / 41 X 21 / 31 X 31', '128-130X2.50', 2600, 3400], ['41 OD / 41 X 21 / 31 X 31', '128-130X3.00', 2600, 3400],
  ['48 OD / 50 X 25 / 38 X 38', '148-150X1.20', 3100, 3600], ['48 OD / 50 X 25 / 38 X 38', '148-150X1.60', 2400, 2900], ['48 OD / 50 X 25 / 38 X 38', '148-150X1.90', 2400, 2900], ['48 OD / 50 X 25 / 38 X 38', '148-150X2.00', 2400, 2900], ['48 OD / 50 X 25 / 38 X 38', '148-150X2.20', 2400, 2900], ['48 OD / 50 X 25 / 38 X 38', '148-150X2.50', 2400, 2900], ['48 OD / 50 X 25 / 38 X 38', '148-150X3.00', 2400, 2900],
  ['60 OD / 56 X 37 / 47 X 47 / 68 X 25', '184-186X1.20', 3100, 3600], ['60 OD / 56 X 37 / 47 X 47 / 68 X 25', '184-186X1.60', 2400, 2900], ['60 OD / 56 X 37 / 47 X 47 / 68 X 25', '184-186X2.00', 2400, 2900], ['60 OD / 56 X 37 / 47 X 47 / 68 X 25', '184-186X2.20', 2400, 2900], ['60 OD / 56 X 37 / 47 X 47 / 68 X 25', '184-186X2.50', 2400, 2900], ['60 OD / 56 X 37 / 47 X 47 / 68 X 25', '184-186X3.00', 2400, 2900],
  ['76 OD / 62 X 62 / 80 X 40', '234-236X1.40', 2700, 4200], ['76 OD / 62 X 62 / 80 X 40', '234-236X1.60', 3500, 3400], ['76 OD / 62 X 62 / 80 X 40', '234-236X2.00', 2600, 3400], ['76 OD / 62 X 62 / 80 X 40', '234-236X2.20', 2600, 3400], ['76 OD / 62 X 62 / 80 X 40', '234-236X2.50', 2600, 3400], ['76 OD / 62 X 62 / 80 X 40', '234-236X2.80', 2600, 3400], ['76 OD / 62 X 62 / 80 X 40', '234-236X3.00', 2600, 3400],
  ['88 OD / 100 X 50 / 72 X 72', '274-276X1.60', 3500, 3400], ['88 OD / 100 X 50 / 72 X 72', '274-276X2.00', 2700, 3300], ['88 OD / 100 X 50 / 72 X 72', '274-276X2.20', 2700, 3300], ['88 OD / 100 X 50 / 72 X 72', '274-276X2.50', 2700, 3300], ['88 OD / 100 X 50 / 72 X 72', '274-276X3.00', 2700, 3300], ['88 OD / 100 X 50 / 72 X 72', '274-276X3.20', 2700, 3300],
  ['114 OD / 91 X 91 / 122 X 61', '356-358X2.00', 2700, 2700], ['114 OD / 91 X 91 / 122 X 61', '356-358X2.50', 2700, 2700], ['114 OD / 91 X 91 / 122 X 61', '356-358X3.00', 2700, 2700],
  ['25 OD / 19 X 19', '75-78X1.20', 3900, 4900], ['25 OD / 19 X 19', '75-78X1.60', 3200, 4200], ['25 OD / 19 X 19', '75-78X2.00', 3200, 4200],
  ['98-100', '198-200X1.20', 3100, 3600], ['98-100', '198-200X1.60', 2400, 2900], ['98-100', '198-200X2.00', 2400, 2900], ['98-100', '198-200X2.20', 2400, 2900], ['98-100', '198-200X3.00', 2400, 2900], ['98-100', '198-200X2.50', 2400, 2900],
].map(([group, size, old, next], i) => ({ id: `purchase-size-diff-${i + 1}`, group, size, old, new: next, oldDate: OLD_DATE, newDate: PURCHASE_NEW_DATE }));

export const PURCHASE_CHARGES_SEED = {
  loadingPerMt: 285,
  insuranceByParty: [
    ['CHANDRAHASNI ISPAT (P) LTD.', 15], ['M R ENTERPRISES (BHILAI)', 15], ['SINGHAL STEEL & POWER PVT LTD', 10], ['SATYAM STEEL (STRIPS)', 0], ['AGARSEN RE-ROLLERS PVT. LTD.', 10], ['B.S. SPONGE PVT.LTD.', 10], ['OM SWAROOP ISPAT PVT LTD', 10], ['BLACKROCK STEEL AND POWER PVT LTD', 10], ['MAHABIR METALLICS', 10], ['ANJANI WIRES PRIVATE LIMITED', 0], ['VINAY AGRAWAL', 15], ['MAA MANGLA ISPAT PVT LTD', 10], ['S.S. STEELS & POWER PRIVATE LIMITED', 15], ['SHRI LAXMI NARAYAN REAL ISPAT PRIVATE LIMITED', 10], ['VISHV GURU ISPAT PRIVATE LIMITED', 15], ['MIGHTYSTEELFLOW INDUSTRIES PVT LTD', 10], ['DV CONSTRUCTION AND SUPPLIERS', 15], ['RUDRANSH CEMENT AND STEEL', 15], ['SINGHAL ENTERPRISES PVT LTD', 10], ['ISKCON STRIPS PVT LTD', 10], ['HINDUSTAN STRUCTURAL PIPES LIMITED', 0],
  ].map(([party, insurancePerMt], i) => ({ id: `purchase-insurance-${i + 1}`, party, insurancePerMt })),
};

export const purchaseSizeDiffOn = (settings, size, date) => {
  const row = (settings?.purchaseSizeDiff ?? PURCHASE_SIZE_DIFF_SEED).find((x) => sizeKey(x.size) === sizeKey(size));
  if (!row) return null;
  const timeline = { ...(row.hist || []).reduce((all, x) => ({ ...all, [x.date]: Number(x.rate) || 0 }), {}) };
  if (row.old != null) timeline[row.oldDate || OLD_DATE] = Number(row.old) || 0;
  if (row.new != null) timeline[row.newDate || PURCHASE_NEW_DATE] = Number(row.new) || 0;
  const dates = Object.keys(timeline).sort();
  if (!dates.length) return null;
  const on = String(date || '').slice(0, 10);
  const selected = [...dates].reverse().find((x) => x <= on) || dates[0];
  return { rate: timeline[selected], type: selected === dates[dates.length - 1] ? 'New' : 'Old' };
};

export const purchaseChargesFor = (settings, party) => {
  const charges = settings?.purchaseCharges ?? PURCHASE_CHARGES_SEED;
  const hit = (charges.insuranceByParty ?? PURCHASE_CHARGES_SEED.insuranceByParty).find((x) => partyKey(x.party) === partyKey(party));
  return { loading: Number(charges.loadingPerMt ?? PURCHASE_CHARGES_SEED.loadingPerMt) || 0, insurance: Number(hit?.insurancePerMt) || 0 };
};
