import fs from 'fs';
let p, s;
const rep=(a,b)=>{ if(!s.includes(a)) throw new Error('missing: '+a.slice(0,70)); s=s.replace(a,b); };
p='pages/Orders.jsx'; s=fs.readFileSync(p,'utf8');
rep(`          {sel.po && <SendDoc name={partyOf(sel)} type={vtype} subject={subject(sel)} text={text(sel)} onSent={(via) => sent(sel, via)} />}
          {sel.po && !poSent(sel) && <div className="alert info">PO number <b>{sel.po.no}</b> is made. Press WhatsApp or Email to send it – then it moves to PO Created.</div>}`, `          {sel.po && !poSent(sel) && <div className="alert info">PO number <b>{sel.po.no}</b> is made. Use the WhatsApp / Email icons in the list to send it – then it moves to PO Created.</div>}`);
fs.writeFileSync(p,s);

p='data.js'; s=fs.readFileSync(p,'utf8');
s += `
// Sidebar badges of the Order pages, worked out from the orders themselves (so they change at once when an order moves on).
// po = orders whose PO is not generated or not sent yet · orderapproval (Order Verification) = orders not verified yet.
export const poSentOf = (o) => !!o.po && (!!o.po.sentAt || (o.type === 'purchase' && o.status === 'po')); // old indent POs were already sent
export const orderCounts = (orders = [], sub) => {
  const mine = orders.filter((o) => o.type === sub && (sub === 'purchase' ? o.vendor || o.po : soApproved(o)));
  return { po: mine.filter((o) => !poSentOf(o)).length, orderapproval: mine.filter((o) => !o.verified).length };
};
`;
fs.writeFileSync(p,s);

p='store.jsx'; s=fs.readFileSync(p,'utf8');
rep(`  if (page === 'po') out.purchase.inventory = pendingFrom('purchase', data.orders || [], data.advices || []).length;
  if (page === 'order') out.sales.inventory = pendingFrom('sales', data.orders || [], data.advices || []).length;`, `  if (page === 'po') { out.purchase.inventory = pendingFrom('purchase', data.orders || [], data.advices || []).length; Object.assign(out.purchase, orderCounts(data.orders, 'purchase')); }
  if (page === 'order') { out.sales.inventory = pendingFrom('sales', data.orders || [], data.advices || []).length; Object.assign(out.sales, orderCounts(data.orders, 'sales')); }`);
fs.writeFileSync(p,s);

p='App.jsx'; s=fs.readFileSync(p,'utf8');
rep(`  const page = module === 'accounts' ? 'grn' : module === 'inventory' ? (m[1] === 'purchase' ? 'po' : 'order') : module;`, `  // Purchase: Purchase Order / Create PO / Order Verification all read the PO page's orders; Sales Create PO reads the Order page's.
  const page = module === 'accounts' ? 'grn' : module === 'inventory' ? (m[1] === 'purchase' ? 'po' : 'order')
    : m[1] === 'purchase' && ['order', 'po', 'orderapproval'].includes(module) ? 'po'
    : m[1] === 'sales' && module === 'po' ? 'order' : module;`);
rep(`            const count = (m) => Number(state.counts?.[s.key]?.[m.key]) || 0;`, `            // Create PO / Order Verification badges follow the orders on screen at once; elsewhere they come from the last read
            const live = state.orders.some((o) => o.type === s.key) ? orderCounts(state.orders, s.key) : null;
            const count = (m) => Number((live && m.key in live ? live[m.key] : state.counts?.[s.key]?.[m.key])) || 0;`);
fs.writeFileSync(p,s);
