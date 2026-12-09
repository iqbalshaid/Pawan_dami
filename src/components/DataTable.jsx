import React from 'react';
import Ico from './Icon.jsx';
import { Empty } from './ui.jsx';
import { usePaged } from './Pager.jsx';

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
  // the Edit / Delete (blank-header) column is always the first column, headed "Action"
  const all = columns.filter(Boolean);
  const actionFirst = mini ? all : [...all.filter((c) => c[0] === ''), ...all.filter((c) => c[0] !== '')];
  const cols = [...actionFirst.filter((c) => c[0] !== 'Status'), ...actionFirst.filter((c) => c[0] === 'Status')]
    .map((c) => (c[0] === '' ? ['Action', c[1], c[2]] : c));
  const { shown, pager } = usePaged(rows, mini ? Infinity : undefined);
  if (!rows.length && empty) return <Empty text={empty} />;
  return (
    <>
    <div className="tbl-scroll">
    <table className={`tbl${mini ? ' mini' : ''}`}>
      <thead><tr>{cols.map(([h], i) => <th key={i}>{h}</th>)}</tr></thead>
      <tbody>
        {shown.map((r, n) => (
          <tr key={r.id ?? n} style={rowStyle?.(r)}>
            {cols.map(([, cell, cls], i) => <td key={i} className={cls}>{cell(r)}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
    </div>
    {pager}
    </>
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
