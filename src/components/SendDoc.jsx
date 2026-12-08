import React from 'react';
import Ico from './Icon.jsx';
import { useStore } from '../store.jsx';
import { saveBlob } from '../lib/poPdf.js';

/**
 * "Send on WhatsApp" / "Send by Email" for an order / PO. No API key needed: the buttons open WhatsApp (wa.me) or the
 * mail app with the message already written, addressed to the number / email saved for the party in Master → Vendors.
 * `type` = vendor type of the receiver ('Sales' = customer, 'Purchase' = vendor), `name` = the party name.
 * `onSent(via)` is called when a send button is pressed ('whatsapp' | 'email').
 */
export const waNumber = (m) => {
  const d = String(m || '').replace(/\D/g, '');
  return d.length === 10 ? `91${d}` : d; // Indian 10-digit mobile → with country code
};

/** WhatsApp link + mailto link of a party (undefined when the number / email is not saved in Master → Vendors). */
export function useSendLinks(name, type, subject, text, cc) {
  const { state } = useStore();
  const n = String(name || '').trim().toLowerCase();
  const v = (state.vendors || []).find((x) => x.type === type && x.name.trim().toLowerCase() === n);
  const phone = waNumber(v?.mobile);
  const email = String(v?.email || '').trim();
  return {
    v, phone, email,
    wa: phone ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}` : undefined,
    mail: email ? `mailto:${email}?${cc && lcEq(cc, email) ? '' : cc ? `cc=${encodeURIComponent(cc)}&` : ''}subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}` : undefined,
  };
}

const lcEq = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/**
 * `attach` (optional) = async () => ({ blob, filename }) – the PDF of the document. A wa.me / mailto link cannot carry a
 * file, so the PDF is downloaded at the same moment the chat / mail opens; the user drops it into the chat / mail.
 */
const download = async (attach) => {
  if (!attach) return;
  const { blob, filename } = await attach();
  saveBlob(blob, filename);
};

/** Phone / tablet (and some desktops): share the PDF file itself straight into WhatsApp, Gmail… (Web Share API). */
export const canSharePdf = () => {
  try { return !!navigator.canShare?.({ files: [new File([''], 'x.pdf', { type: 'application/pdf' })] }); } catch { return false; }
};
export async function sharePdf(attach, text) {
  const { blob, filename } = await attach();
  try {
    await navigator.share({ files: [new File([blob], filename, { type: 'application/pdf' })], title: filename, text });
    return true;
  } catch { return false; } // share sheet closed
}

/** One click: WhatsApp opens in a new tab and the mail app opens too (whichever of the two the party has saved). */
function sendBoth(l, onSent, attach) {
  if (!l.wa && !l.mail) return;
  if (l.wa) window.open(l.wa, '_blank', 'noopener');
  if (l.mail) { const a = document.createElement('a'); a.href = l.mail; a.click(); }
  download(attach);
  onSent?.('both');
}

const WaLogo = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="#25D366" aria-hidden="true"><path d="M12.04 2a9.9 9.9 0 0 0-8.5 14.96L2 22l5.2-1.5A9.9 9.9 0 1 0 12.04 2Zm5.8 14.1c-.25.7-1.45 1.33-2 1.4-.52.07-1.17.1-1.9-.12-.44-.14-1-.33-1.72-.64-3.03-1.3-5-4.35-5.15-4.55-.15-.2-1.23-1.63-1.23-3.1 0-1.48.77-2.2 1.05-2.5.27-.3.6-.37.8-.37h.57c.18 0 .43-.07.67.5.25.6.85 2.07.92 2.22.08.15.13.33.03.52-.1.2-.15.32-.3.5-.15.17-.32.38-.45.5-.15.15-.3.3-.13.6.17.3.77 1.27 1.65 2.05 1.13 1 2.08 1.32 2.38 1.47.3.15.47.12.65-.07.17-.2.75-.87.95-1.17.2-.3.4-.25.67-.15.28.1 1.75.83 2.05.98.3.15.5.22.57.35.07.12.07.72-.18 1.42Z" /></svg>
);
const MailLogo = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#EA4335" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
);

/** Two small logo buttons (WhatsApp / Email) for a table row's Action cell. */
export function SendIcons({ name, type, subject, text, onSent, attach, cc }) {
  const l = useSendLinks(name, type, subject, text, cc);
  const pdf = attach ? ' – the PDF downloads too: attach it in the chat / mail' : '';
  const btn = (href, title, via, logo) => (
    <a className={`btn sm icon-only${href ? '' : ' disabled'}`} href={href} target="_blank" rel="noreferrer" aria-disabled={!href}
      title={href ? title + pdf : `No ${via === 'whatsapp' ? 'mobile number' : 'email'} saved for ${name || 'this party'} in Master → Vendors`}
      onClick={() => { if (href) { download(attach); onSent?.(via); } }}>{logo}</a>
  );
  return (
    <span className="send-icons">
      {btn(l.wa, `Send on WhatsApp (${l.v?.mobile || ''})`, 'whatsapp', <WaLogo />)}
      {btn(l.mail, `Send by email (${l.email})`, 'email', <MailLogo />)}
      <button type="button" className={`btn sm icon-only${l.wa || l.mail ? '' : ' disabled'}`} title={`Send on WhatsApp and Email together${pdf}`} onClick={() => sendBoth(l, onSent, attach)}>
        <WaLogo /><MailLogo />
      </button>
      {attach && canSharePdf() && (
        <button type="button" className="btn sm icon-only" title="Share the PDF file (WhatsApp, Gmail… on this device)"
          onClick={async () => { if (await sharePdf(attach, text)) onSent?.('share'); }}><Ico name="pdf" /></button>
      )}
    </span>
  );
}

export default function SendDoc({ name, type, subject, text, onSent }) {
  const l = useSendLinks(name, type, subject, text);
  return (
    <div className="send-doc">
      <b>Send to {name || 'party'}</b>
      <div className="acts">
        <a className={`btn sm${l.phone ? '' : ' disabled'}`} aria-disabled={!l.phone} target="_blank" rel="noreferrer" href={l.wa}
          title={l.phone ? `WhatsApp ${l.v.mobile}` : 'No mobile number saved for this party in Master → Vendors'} onClick={() => l.wa && onSent?.('whatsapp')}>
          <Ico name="action" />WhatsApp
        </a>
        <a className={`btn sm${l.email ? '' : ' disabled'}`} aria-disabled={!l.email} href={l.mail}
          title={l.email ? l.email : 'No email saved for this party in Master → Vendors'} onClick={() => l.mail && onSent?.('email')}>
          <Ico name="action" />Email
        </a>
        <button type="button" className={`btn sm primary${l.phone || l.email ? '' : ' disabled'}`} title="Send on WhatsApp and Email together" onClick={() => sendBoth(l, onSent)}>
          <Ico name="action" />Both
        </button>
      </div>
      {!l.phone && !l.email && <small className="muted">Add the mobile number / email of this party in Master → Vendors to send.</small>}
    </div>
  );
}
