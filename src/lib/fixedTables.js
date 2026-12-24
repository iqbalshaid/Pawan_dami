// Page title, tabs and filter bar stay fixed: the page area is its own scroller, the title/tabs are sticky,
// and every list table scrolls inside its own box (sticky column header) so the filter bar never moves.
const css = `
.inv-kpi[role=button],.mill-kpis span[role=button]{cursor:pointer;transition:transform .12s,box-shadow .12s}
.inv-kpi[role=button]:hover,.mill-kpis span[role=button]:hover{transform:translateY(-2px);box-shadow:0 6px 16px rgba(0,0,0,.08)}
.seg-count{display:inline-block;min-width:20px;margin-left:6px;padding:1px 7px;border-radius:99px;background:rgba(113,113,122,.18);font-size:12px;line-height:18px;text-align:center}
.seg .on .seg-count{background:rgba(255,255,255,.25)}
.layout{height:100vh;min-height:0;overflow:hidden}
.layout > .main{height:100vh;overflow-y:auto;overflow-x:hidden;box-sizing:border-box;padding-bottom:12px}
.layout > .main .card:has(.tbl-scroll){margin-bottom:0}
.layout > .main .page-head{position:sticky;top:-24px;z-index:20;background:var(--bg,#f4f4f5);margin-top:-24px;padding-top:24px;padding-bottom:8px;margin-bottom:8px}
.layout > .main .page-head + .tabs{position:sticky;top:var(--head-h,70px);z-index:19;background:var(--bg,#f4f4f5);padding:4px 0 8px;margin-bottom:8px}
.layout > .main .card:has(.list-filter){overflow:visible}
.layout > .main .list-filter{position:sticky;top:var(--stick-h,110px);z-index:15;background:var(--card,#fff);padding-top:10px;padding-bottom:10px;margin-top:-10px}
.main .tbl-scroll:not(.modal .tbl-scroll){overflow:auto}
.main .tbl-scroll:not(.modal .tbl-scroll) thead th{position:sticky;top:0;z-index:2;background:var(--card,#fff);box-shadow:0 1px 0 var(--line,#e5e7eb)}
`;
const style = document.createElement('style');
style.textContent = css;
document.head.appendChild(style);

let raf = 0;
const fit = () => {
  raf = 0;
  const main = document.querySelector('.layout > .main');
  const head = main && main.querySelector('.page-head');
  if (head) {
    const h = Math.round(head.getBoundingClientRect().height - 24);
    main.style.setProperty("--head-h", `${Math.max(30, h)}px`);
    const tabs = main.querySelector(".page-head + .tabs");
    main.style.setProperty("--stick-h", `${Math.max(30, h) + (tabs ? Math.round(tabs.getBoundingClientRect().height) + 8 : 0)}px`);
  }
  document.querySelectorAll('.main .tbl-scroll').forEach((el) => {
    if (el.closest('.modal')) return;
    const top = el.getBoundingClientRect().top;
    const card = el.closest(".card");
    const below = card ? Math.max(0, card.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom) + 0 + 12 + 2 : 60;
    const h = Math.max(220, window.innerHeight - top - below);
    const v = `${Math.round(h)}px`;
    if (el.style.maxHeight !== v && (!el.style.maxHeight || (main && main.scrollTop === 0))) el.style.maxHeight = v;
  });
};
const schedule = () => { if (!raf) raf = requestAnimationFrame(fit); };
window.addEventListener('resize', schedule);
new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
schedule();
