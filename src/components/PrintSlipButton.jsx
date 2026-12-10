import Ico from './Icon.jsx';
import { useStore } from '../store.jsx';
import { printTruckSlip } from '../lib/truckSlipPdf.js';

/** "Print" button for the details popup of a truck – opens the print dialog with a one-page slip. */
export function PrintSlipButton({ a, title, rate, weights }) {
  const { state } = useStore();
  const go = async () => { try { await printTruckSlip(a, state, { title, rate, weights }); } catch (e) { window.alert(`Could not print: ${e?.message || e}`); } };
  return <button type="button" className="btn sm" onClick={go}><Ico name="print" />Print</button>;
}
