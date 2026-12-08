import React, { useEffect, useState } from 'react';
import { useStore } from '../store.jsx';
import { isAdminUser } from '../components/auth.js';
import { Field, PageHead } from '../components/ui.jsx';
import { aiScanClearKey, aiScanSaveKey, aiScanStatus } from '../lib/aiScan.js';

/** Which AI company a key belongs to, from how it starts (same rule as the Edge Function). */
const providerOf = (k) =>
  /^sk-ant-/.test(k) ? 'Anthropic (Claude)' : /^sk-/.test(k) ? 'OpenAI (ChatGPT)' : /^AIza/.test(k) ? 'Google Gemini' : '';

/**
 * Master → AI Photo Scan: the AI API key used to read the weight / Bilty / bill photos and to build the PO format.
 * Works with a key of Anthropic, OpenAI or Google Gemini – the company is known from the key.
 */
export default function AiScanSettings() {
  const { user } = useStore();
  const admin = isAdminUser(user);
  const [st, setSt] = useState(null); // null = checking; else { hasKey, provider, model }
  const [key, setKey] = useState('');
  const [model, setModel] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ tone: '', text: '' });
  const has = st?.hasKey;
  const typed = key.trim();
  const typedProvider = providerOf(typed);

  useEffect(() => {
    aiScanStatus().then(setSt).catch((e) => {
      setSt({ hasKey: false });
      setMsg({ tone: 'warn', text: `Could not check the key (${e.message}). Make sure the "smart-action" Edge Function (code: supabase/functions/scan-photo) is deployed and supabase/ai_scan.sql was run.` });
    });
  }, []);

  const run = async (fn, okText) => {
    setBusy(true); setMsg({ tone: '', text: '' });
    try {
      const r = await fn();
      setSt(r);
      setKey(''); setModel('');
      setMsg({ tone: 'ok', text: typeof okText === 'function' ? okText(r) : okText });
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
        sub="With an API key added, the weight on the weighment photos, the Bilty / LR number and supplier bills are read automatically with AI, and an uploaded PO format is turned into a template. Use a key of Anthropic (Claude), OpenAI (ChatGPT) or Google Gemini. The key is stored on the server and is never shown again."
      />
      <div className="card">
        <h4>API key</h4>
        {st === null && <small role="status">Checking…</small>}
        {has === true && (
          <div className="alert ok">
            ✔ An API key is added{st.provider ? ` – ${st.provider}` : ''}{st.model ? ` (model: ${st.model})` : ''}. Photo scanning is ON.
          </div>
        )}
        {has === false && <div className="alert warn">No API key added – weight / Bilty numbers are read with the basic reader (printed text only) or must be typed.</div>}
        {!admin ? (
          <p className="muted">Only a Super Admin / Admin can add or remove the API key.</p>
        ) : (
          <>
            <div className="form-grid">
              <Field
                label={has ? 'Replace API key' : 'API key *'}
                hint={typed ? (typedProvider ? `Detected: ${typedProvider}` : 'Not recognised – use an Anthropic (sk-ant-…), OpenAI (sk-…) or Gemini (AIza…) key') : 'Anthropic: sk-ant-…  ·  OpenAI: sk-…  ·  Google Gemini: AIza…'}
                span={2}
              >
                <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…  /  sk-…  /  AIza…" />
              </Field>
              <Field label="Model (optional)" hint="Leave blank for the default model of that company" span={2}>
                <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="e.g. gpt-4.1, gemini-2.5-flash" />
              </Field>
            </div>
            <button
              className="btn primary"
              disabled={busy || !typed}
              onClick={() => run(() => aiScanSaveKey(typed, model.trim()), (r) => `API key saved${r.provider ? ` – ${r.provider}` : ''}.`)}
            >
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
