import React, { useState } from 'react';
import { useStore } from '../store.jsx';
import Ico from './Icon.jsx';
import { fmtDT } from './format.js';

/**
 * Page-authorized queue for names typed during work before they exist in
 * Master -> Vendors. Each page passes the workflow it is responsible for.
 */
export default function VendorRequests({ source, title, subtitle }) {
  const { state, can, reviewVendorRequest } = useStore();
  const [reviewingId, setReviewingId] = useState('');
  const module = source === 'sales' ? 'billing' : 'accounts';
  if (!can(source, module, 'action')) return null;

  const rows = (state.vendorRequests || []).filter((r) => {
    // Sales/Purchase requests from before routing did not carry `source`.
    // Old transporter rows cannot be classified safely, so keep them available
    // to an authorized user from either page until they are resolved. New ones are exact.
    const requestSource = r.source || (r.type === 'Sales' ? 'sales' : r.type === 'Purchase' ? 'purchase' : '');
    return requestSource === source || (r.type === 'Transport' && !r.source);
  });
  // Keep the verification/accounts page focused on its actual work. The
  // request card is useful only while there is at least one name to review.
  if (!rows.length) return null;
  const review = async (row, approve) => {
    setReviewingId(row.id);
    try { await reviewVendorRequest(row.id, approve); } finally { setReviewingId(''); }
  };

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-title"><h3>{title}</h3><span className="muted">{subtitle}</span></div>
      <div className="tbl-scroll"><table className="tbl mini">
          <thead><tr><th>Type</th><th>Vendor name</th><th>Requested by</th><th>Requested</th><th>Action</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td><span className={`badge ${r.type === 'Sales' ? 'blue' : r.type === 'Purchase' ? 'amber' : 'gray'}`}>{r.type}</span></td>
              <td><b>{r.name}</b></td><td>{r.by || '—'}</td><td>{r.time ? fmtDT(r.time) : '—'}</td>
              <td className="acts">
                <button className="btn sm primary" title={`Add ${r.name} to Master → Vendors`} disabled={reviewingId === r.id} onClick={() => review(r, true)}><Ico name="add" />Add</button>{' '}
                <button className="btn sm danger" title="Dismiss this vendor request" disabled={reviewingId === r.id} onClick={() => review(r, false)}><Ico name="reject" />Dismiss</button>
              </td>
            </tr>
          ))}</tbody>
      </table></div>
    </div>
  );
}
