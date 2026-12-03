// CSV import helpers shared by the Master pages and Orders.

/**
 * Turn CSV rows into records. toRecord(row, pool) returns the record, or an error text to skip the row.
 * `pool` = existing + already accepted records (for duplicate checks). Returns { added, errors }.
 *
 *   const { added, errors } = importRows(rows, list, (r, pool) => (r.Name ? { name: r.Name } : 'Name is required'));
 */
export function importRows(rows, existing, toRecord) {
  const added = [];
  const errors = [];
  rows.forEach((r, i) => {
    const res = toRecord(r, [...existing, ...added]);
    if (typeof res === 'string') errors.push(`Row ${i + 2}: ${res}`);
    else added.push(res);
  });
  return { added, errors };
}

/** Message after an import: "5 unit(s) imported. 2 skipped – Row 3: …" (count = number imported). */
export const importMessage = (count, errors, noun) => ({
  tone: errors.length ? 'warn' : 'ok',
  text: `${count} ${noun}(s) imported.${errors.length ? ` ${errors.length} skipped – ${errors.slice(0, 5).join(' · ')}${errors.length > 5 ? ' …' : ''}` : ''}`,
});
