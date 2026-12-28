import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { containsLazyMedia, matchesExceptLazyMedia, restoreLazyMedia } from '../lib/lazyMedia.js';

// No form may render with an omitted photo: some forms save a whole nested object.
// Fetch the page-authorized record first and keep the current non-media fields.
export default function AdviceDetail({ advice, children, onCancel, enabled = true }) {
  const { fetchAdviceDetail } = useStore();
  const fetchRef = useRef(fetchAdviceDetail);
  fetchRef.current = fetchAdviceDetail;
  const fingerprint = JSON.stringify(advice);
  const needed = enabled && containsLazyMedia(advice);
  const [loaded, setLoaded] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoaded(null);
    setError('');
    if (needed) {
      fetchRef.current(advice.id).then((detail) => {
        if (!cancelled) setLoaded({ fingerprint, detail });
      }).catch((err) => { if (!cancelled) setError(err.message || 'Could not load this record.'); });
    }
    return () => { cancelled = true; };
  }, [advice.id, fingerprint, needed, attempt]);

  if (!needed) return children(advice);
  const hasDetail = loaded?.fingerprint === fingerprint;
  const changed = hasDetail && !matchesExceptLazyMedia(advice, loaded.detail);
  const full = hasDetail && !changed ? restoreLazyMedia(advice, loaded.detail) : null;
  if (full && !containsLazyMedia(full)) return children(full);
  return (
    <div className="alert" role="status">
      {error || (changed ? 'This record changed while it was loading. Close it and refresh the page before editing.' : full ? 'The photo or document is no longer available.' : 'Loading record and photos…')}
      {(error || full) && <button type="button" className="btn sm" onClick={() => setAttempt((n) => n + 1)}>Retry</button>}
      {onCancel && <button type="button" className="btn sm" onClick={onCancel}>Close</button>}
    </div>
  );
}
