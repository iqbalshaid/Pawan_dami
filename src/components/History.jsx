import React from 'react';

/**
 * Read-only record of a finished truck step (the History tabs).
 *   rec     = the step's saved data (falsy → the `notDone` message is shown instead)
 *   rows(r) = [[label, value], ...] – falsy rows are skipped
 *   children are shown below the table.
 *
 *   <History rec={a.clearance} notDone="Not done yet." title="Security Clearance History"
 *            rows={(c) => [['Cleared', doneBy(c.time, c.by)]]} />
 */
export default function History({ rec, notDone, title, rows, children }) {
  if (!rec) return <div className="alert">{notDone}</div>;
  return (
    <>
      <h4>{title}</h4>
      <table className="kvt"><tbody>
        {rows(rec).filter(Boolean).map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}
      </tbody></table>
      {children}
    </>
  );
}
