import React from 'react';
import Ico from './Icon.jsx';
import { Empty } from './ui.jsx';

/**
 * List table.
 *   columns = [[header, (row) => cell, className?], ...] – a falsy column is skipped,
 *             so a column can be shown conditionally: `purchase && ['Suppliers', ...]`.
 *   empty   = text shown when there are no rows (leave it out to always draw the table).
 *   rowStyle(row) = optional style per row; mini = small table (inside popups).
 *
 *   <DataTable rows={list} empty="No units." columns={[['Name', (u) => u.name], actionsColumn(edit, remove)]} />
 */
export default function DataTable({ rows, columns, empty, rowStyle, mini }) {
  const cols = columns.filter(Boolean);
  if (!rows.length && empty) return <Empty text={empty} />;
  return (
    <table className={`tbl${mini ? ' mini' : ''}`}>
      <thead><tr>{cols.map(([h], i) => <th key={i}>{h}</th>)}</tr></thead>
      <tbody>
        {rows.map((r, n) => (
          <tr key={r.id ?? n} style={rowStyle?.(r)}>
            {cols.map(([, cell, cls], i) => <td key={i} className={cls}>{cell(r)}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Edit / Delete buttons for a table row (each shown only when its handler is given). */
export function RowActions({ onEdit, onDelete }) {
  return (
    <>
      {onEdit && <button className="btn sm" onClick={onEdit}><Ico name="edit" />Edit</button>}
      {onDelete && <button className="btn sm danger" onClick={onDelete}><Ico name="delete" />Delete</button>}
    </>
  );
}

/** Ready-made last column for DataTable: Edit / Delete buttons. Pass null to leave one out. */
export const actionsColumn = (onEdit, onDelete) =>
  ['', (r) => <RowActions onEdit={onEdit && (() => onEdit(r))} onDelete={onDelete && (() => onDelete(r))} />, 'acts'];
