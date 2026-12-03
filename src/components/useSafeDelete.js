import { useStore } from '../store.jsx';
import { impactOf } from '../data.js';

/**
 * Delete for Master rows: blocked (with the reason) while the row is still used somewhere
 * (impactOf in data.js), otherwise asks for confirmation first.
 *   const remove = useSafeDelete('uoms', setMsg);
 *   remove(row, `unit ${row.abbr}`, 'optional extra hint shown when blocked');
 */
export default function useSafeDelete(collection, setMsg) {
  const { state, deleteRow } = useStore();
  return (row, name, blockedHint = '') => {
    const used = impactOf(collection, row, state);
    if (used.length) return setMsg({ tone: 'danger', text: `Cannot delete ${name}: used by ${used.join(', ')}.${blockedHint ? ` ${blockedHint}` : ''}` });
    if (confirm(`Delete ${name}?`)) { deleteRow(collection, row.id); setMsg(null); }
  };
}
