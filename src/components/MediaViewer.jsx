import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { LAZY_MEDIA } from '../lib/lazyMedia.js';
import { Modal } from './ui.jsx';

// A list or history keeps only a marker. Clicking this control requests exactly
// the selected attachment, through the current page's existing authorization.
export default function MediaViewer({ value, advice, path, title = 'Photo', label = 'View photo', thumbnail = false, style }) {
  const { fetchAdviceMedia } = useStore();
  const [media, setMedia] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(0);
  const pathKey = JSON.stringify(path);
  const guardPath = path[0] === 'reweighs' ? path.slice(0, 2) : path.slice(0, 1);
  const guardKey = JSON.stringify(guardPath.reduce((obj, key) => obj?.[key], advice));
  useEffect(() => {
    request.current += 1;
    setMedia('');
    setError('');
    setLoading(false);
    return () => { request.current += 1; };
  }, [advice?.id, value, pathKey, guardKey]);

  if (!value) return null;
  const show = async () => {
    const n = ++request.current;
    setLoading(true);
    setError('');
    try {
      const found = value === LAZY_MEDIA ? await fetchAdviceMedia(advice, path) : value;
      if (request.current === n) setMedia(found);
    } catch (err) {
      if (request.current === n) setError(err.message || 'Could not load the attachment.');
    } finally {
      if (request.current === n) setLoading(false);
    }
  };
  return (
    <>
      {thumbnail && value !== LAZY_MEDIA && value.startsWith('data:image/')
        ? <img src={value} alt={title} style={{ ...style, cursor: 'zoom-in' }} onClick={show} />
        : <button type="button" className="btn sm" disabled={loading} onClick={show}>{loading ? 'Loading…' : label}</button>}
      {error && <span className="tone-red" role="alert"> {error}</span>}
      {media && <Modal title={title} onClose={() => setMedia('')}>
        {media.startsWith('data:application/pdf')
          ? <iframe title={title} src={media} style={{ width: '100%', height: '70vh', border: 0 }} />
          : <img src={media} alt={title} style={{ maxWidth: '100%', borderRadius: 6 }} />}
      </Modal>}
    </>
  );
}
