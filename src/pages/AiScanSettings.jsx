import React, { useEffect, useState } from 'react';
import { useStore } from '../store.jsx';
import { isAdminUser } from '../components/auth.js';
import { Field, PageHead } from '../components/ui.jsx';
import { aiScanClearKey, aiScanSaveKey, aiScanStatus } from '../lib/aiScan.js';

/** Master → AI Photo Scan: the Anthropic API key used to read the weight and the Bilty / LR number from photos. */
export default function AiScanSettings() {
  const { user } = useStore();
  const admin = isAdminUser(user);
  const [has, setHas] = useState(null); // null = checking
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ tone: '', text: '' });

  useEffect(() => {
    aiScanStatus().then(setHas).catch((e) => {
      setHas(false);
      setMsg({ tone: 'warn', text: `Could not check the key (${e.message}). Make sure the "smart-action" Edge Function (code: supabase/functions/scan-photo) is deployed and supabase/ai_scan.sql was run.` });
    });
  }, []);

  const run = async (fn, okText) => {
    setBusy(true); setMsg({ tone: '', text: '' });
    try {
      const r = await fn();
      setHas(!!r.hasKey);
      setKey('');
      setMsg({ tone: 'ok', text: okText });
    } catch (e) {
      setMsg({ tone: 'danger', text: e.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHead
        title="Master · AI Photo Scan"
        sub="With an API key added, the weight on the First / Final Weighment photo and the Bilty / LR number on the Gate-In photo are read automatically with AI. The key is stored on the server and is never shown again."
      />
      <div className="card">
        <h4> API key</h4>
        {has === null && <small role="status">Checking…</small>}
        {has === true && <div className="alert ok">✔ An API key is added – photo scanning is ON.</div>}
        {has === false && <div className="alert warn">No API key added – weight / Bilty numbers are read with the basic reader (printed text only) or must be typed.</div>}
        {!admin ? (
          <p className="muted">Only a Super Admin / Admin can add or remove the API key.</p>
        ) : (
          <>
            <div className="form-grid">
              <Field label={has ? 'Replace API key' : 'API key *'} hint="Starts with sk-ant-…" span={2}>
                <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-..." />
              </Field>
            </div>
            <button className="btn primary" disabled={busy || !key.trim()} onClick={() => run(() => aiScanSaveKey(key.trim()), 'API key saved.')}>
              {has ? 'Replace Key' : 'Save Key'}
            </button>{' '}
            {busy && <small role="status"> Saving…</small>}
            {has && (
              <button className="btn" disabled={busy} onClick={() => confirm('Remove the API key? Photo scanning will stop.') && run(aiScanClearKey, 'API key removed.')}>
                Remove Key
              </button>
            )}
          </>
        )}
        {msg.text && <div className={`alert ${msg.tone}`} role="status" style={{ marginTop: 12 }}>{msg.text}</div>}
      </div>
    </>
  );
}
