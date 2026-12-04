import React, { useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { useStore } from './store.jsx';
import { MENU_PAGES, MODULES, SUBSYSTEMS, exitTat, moduleOfSlug, nameOf, pendingCount, slugOf } from './data.js';
import { ROLE_LABEL, isAdminUser } from './components/auth.js';
import Login, { ForcePassword, LoadingScreen, SetupNeeded } from './pages/Login.jsx';
import { supabaseReady } from './lib/supabase.js';
import Profile from './pages/Profile.jsx';
import Dashboard from './pages/Dashboard.jsx';
import { InventoryPage } from './pages/Inventory.jsx';
import { BiltyPage } from './pages/Documents.jsx';
import {
  BillingPage, ClearancePage, DocVerifyPage, FinalWeighmentPage, GateOutPage,
  GrnPage, LoadingPage, AccountsPage, VerificationPage, WeighmentPage,
} from './pages/Stages.jsx';
import TatSettings from './pages/TatSettings.jsx';
import Ico from './components/Icon.jsx';
import ItemMaster from './pages/ItemMaster.jsx';
import { DepartmentsPage, PaymentTermsPage, ShiftsPage, UomPage, VendorsPage } from './pages/MasterPages.jsx';
import StockPage from './pages/Stock.jsx';
import { IndentApprovalPage, IndentPage, OrderApprovalPage, OrderPage, PoPage } from './pages/Orders.jsx';

const PAGES = {
  order: OrderPage, orderapproval: OrderApprovalPage, indent: IndentPage, indentapproval: IndentApprovalPage, po: PoPage, inventory: InventoryPage, gatein: VerificationPage, weighin: WeighmentPage, loading: LoadingPage,
  weighout: FinalWeighmentPage, billing: BillingPage, docverify: DocVerifyPage,
  clearance: ClearancePage, grn: GrnPage, accounts: AccountsPage, gateout: GateOutPage, bilty: BiltyPage,
};

// Sales: the Gate Pass + our bilty are generated on Document Verification, so the bilty page sits right after it.
// Purchase: no bilty page – the supplier's LR no. + photo are recorded at Gate-In.
const ORDER = {
  sales: ['order', 'orderapproval', 'inventory', 'gatein', 'weighin', 'loading', 'weighout', 'billing', 'docverify', 'bilty', 'clearance', 'gateout'],
  purchase: ['indent', 'indentapproval', 'po', 'inventory', 'gatein', 'weighin', 'loading', 'weighout', 'grn', 'accounts', 'gateout'],
};
// Pages folded under one collapsible heading inside a subsystem (down arrow opens them).
const SUB_GROUPS = {
  sales: [{ title: 'Order', keys: ['order', 'orderapproval'] }],
  purchase: [{ title: 'Indent & PO', keys: ['indent', 'indentapproval', 'po'] }],
};

/** A sidebar page outside Sales / Purchase – only when Profile → Permissions → Sidebar Menu Access allows it. */
function MenuGuard({ k, children }) {
  const { canMenu, can } = useStore();
  if (canMenu(k)) return children;
  // no Dashboard (the page after login) → go to the first page this user does have
  if (k === 'dashboard') {
    const firstMenu = MENU_PAGES.find((m) => m.key !== 'dashboard' && canMenu(m.key));
    const firstSub = SUBSYSTEMS.flatMap((s) => ORDER[s.key].filter((m) => can(s.key, m, 'view')).map((m) => `/${s.key}/${slugOf(s.key, m)}`))[0];
    return <Navigate to={firstMenu?.path || firstSub || '/profile'} replace />;
  }
  const label = MENU_PAGES.find((m) => m.key === k)?.label;
  return <div className="alert">You do not have access to {label}. Ask the admin to grant it in Profile → Permissions → Sidebar Menu Access.</div>;
}

/** Route → the page_data request it needs ({ page, sub }); page null = nothing to load. */
function pageFor(pathname) {
  if (pathname === '/') return { page: 'dashboard' };
  if (pathname === '/inventory') return { page: 'inventory' };
  if (pathname === '/master/tat') return { page: 'tat' };
  // Company Shifts live in the app settings (sent with every page) – the light Profile request is enough
  if (pathname === '/master/shifts') return { page: 'profile' };
  const menu = MENU_PAGES.find((m) => m.group === 'Master' && m.path === pathname);
  if (menu) return { page: `master:${menu.key}` };
  if (pathname.startsWith('/profile/permissions')) return { page: 'permissions' };
  if (pathname.startsWith('/profile')) return { page: 'profile' };
  const m = pathname.match(/^\/(sales|purchase)\/([^/]+)/);
  const module = m && moduleOfSlug(m[1], m[2]);
  // Accounts & Finance reads the same trucks as the GRN page (a truck with a GRN), so it loads that data
  // Accounts & Finance reads the same trucks as GRN. The Advice page needs the orders / POs waiting for an advice (the database's
  // 'inventory' page is the Stock page and has none), so it loads the PO page (Purchase) / Order page (Sales) – both also carry the advices.
  const page = module === 'accounts' ? 'grn' : module === 'inventory' ? (m[1] === 'purchase' ? 'po' : 'order') : module;
  return module ? { page, sub: m[1] } : { page: null };
}

function ModuleRoute() {
  const { sub, module: slug } = useParams();
  const { can } = useStore();
  const module = SUBSYSTEMS.some((s) => s.key === sub) ? moduleOfSlug(sub, slug) : null;
  const Page = module && PAGES[module];
  if (!Page) return <Navigate to="/" replace />;
  if (!can(sub, module, 'view')) return <div className="alert">You do not have access to this page. Ask the admin to grant access in Profile → Permissions.</div>;
  return <Page sub={sub} />;
}

// `paths` (optional) = the links inside; the group starts open when one of them is the current page.
function Group({ title, icon, id, count, children, paths, nested }) {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(paths ? paths.includes(pathname) : pathname.startsWith('/' + id + '/'));
  return (
    <div className={`grp${nested ? ' sub' : ''}`}>
      <button className="grp-t" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>{icon && <Ico name={icon} />}{title}{count > 0 && <b className="nav-count">{count}</b>}</span>
        <svg className={open ? 'open' : ''} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {open && <div className="grp-body">{children}</div>}
    </div>
  );
}

export default function App() {
  const { pathname } = useLocation();
  const { state, user, can, canMenu, status, syncError, clearSyncError, page, loadPage } = useStore();
  // which page_data the open route needs
  const want = pageFor(pathname);
  const wantKey = `${want.page}|${want.sub || ''}`;
  React.useEffect(() => {
    if (user && want.page) loadPage(want.page, want.sub);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantKey, user?.id]);
  const [menu, setMenu] = useState(false); // phone/tablet: sidebar is a slide-in drawer
  React.useEffect(() => setMenu(false), [pathname]);
  if (!supabaseReady) return <SetupNeeded />;
  if (status === 'loading') return <LoadingScreen />;
  if (!user) return <Login />;
  if (user.mustChange) return <ForcePassword />;
  return (
    <div className="layout">
      <header className="topbar">
        <button className="icon-btn" aria-label="Menu" onClick={() => setMenu(true)}>☰</button>
        <img src="/logo-icon.png" alt="" className="topbar-logo" /><b>Pawan Putra Tubes</b>
      </header>
      {menu && <div className="side-backdrop" onClick={() => setMenu(false)} />}
      <aside className={`side${menu ? ' open' : ''}`}>
        <div className="brand">
          <img src="/logo-icon.png" alt="" className="brand-logo" />
          <div className="brand-txt"><b>Pawan Putra Tubes</b><span>Sales &amp; Purchase</span></div>
        </div>
        <nav>
          {canMenu('dashboard') && <NavLink to="/" end><Ico name="dashboard" />Dashboard</NavLink>}
          {canMenu('inventory') && <NavLink to="/inventory"><Ico name="stock" />Inventory</NavLink>}
          {SUBSYSTEMS.map((s) => {
            const order = ORDER[s.key];
            const mods = order.map((k) => MODULES.find((m) => m.key === k)).filter((m) => can(s.key, m.key, 'view'));
            if (!mods.length) return null;
            // Approval / PO badges = indents waiting at that step; truck pages count trucks.
            // pending-work numbers from the database (sidebar_counts) – no truck data needed for the badges
            const count = (m) => Number(state.counts?.[s.key]?.[m.key]) || 0;
            const counts = Object.fromEntries(mods.map((m) => [m.key, count(m)]));
            const total = Object.values(counts).reduce((x, y) => x + y, 0);
            const link = (m) => (
              <NavLink key={m.key} to={`/${s.key}/${slugOf(s.key, m.key)}`}>
                <Ico name={m.key} /><span>{nameOf(s.key, m.key)}</span>
                {counts[m.key] > 0 && <b className="nav-count" title="Pending">{counts[m.key]}</b>}
              </NavLink>
            );
            const groups = SUB_GROUPS[s.key] || [];
            const groupOf = (k) => groups.find((g) => g.keys.includes(k));
            return (
              <Group key={s.key} icon={s.key} title={s.label} id={s.key} count={total}>
                {mods.map((m) => {
                  const g = groupOf(m.key);
                  if (!g) return link(m);
                  const inner = mods.filter((x) => g.keys.includes(x.key));
                  if (inner[0] !== m) return null; // whole group is drawn at its first visible page
                  return (
                    <Group key={g.title} nested icon="folder" title={g.title}
                      count={inner.reduce((n, x) => n + counts[x.key], 0)}
                      paths={inner.map((x) => `/${s.key}/${slugOf(s.key, x.key)}`)}>
                      {inner.map(link)}
                    </Group>
                  );
                })}
              </Group>
            );
          })}
        </nav>
        {/* logged-in user: opens the Super Admin / Profile page, where Master and Logout are */}
        <div className="who">
          <NavLink to="/profile" className="who-link" title="Profile">
            <span className="avatar">{user.name.trim()[0]?.toUpperCase()}</span>
            <span className="who-txt"><b>{user.name}</b><small>{ROLE_LABEL[user.role]}</small></span>
          </NavLink>
        </div>
      </aside>
      <main className="main">
        {syncError && <div className="alert danger sync-err" onClick={clearSyncError} title="Click to close">{syncError}</div>}
        {want.page && page.key !== wantKey || (want.page && !page.ready)
          ? <div className="page-loading" role="status" aria-label="Loading"><span /></div>
          : (
        <Routes>
          <Route path="/" element={<MenuGuard k="dashboard"><Dashboard /></MenuGuard>} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/profile/:section" element={<Profile />} />
          <Route path="/profile/:section/:uid" element={<Profile />} />
          {/* Permissions moved from Master to Profile */}
          <Route path="/master/permissions/*" element={<Navigate to="/profile/permissions" replace />} />
          <Route path="/master/tat" element={<MenuGuard k="tat"><Profile><TatSettings /></Profile></MenuGuard>} />
          <Route path="/master/products" element={<MenuGuard k="products"><Profile><ItemMaster /></Profile></MenuGuard>} />
          <Route path="/master/vendors" element={<MenuGuard k="vendors"><Profile><VendorsPage /></Profile></MenuGuard>} />
          <Route path="/master/payment-terms" element={<MenuGuard k="paymentTerms"><Profile><PaymentTermsPage /></Profile></MenuGuard>} />
          <Route path="/master/uom" element={<MenuGuard k="uom"><Profile><UomPage /></Profile></MenuGuard>} />
          <Route path="/master/shifts" element={<MenuGuard k="shifts"><Profile><ShiftsPage /></Profile></MenuGuard>} />
          <Route path="/master/departments" element={<MenuGuard k="departments"><Profile><DepartmentsPage /></Profile></MenuGuard>} />
          <Route path="/inventory" element={<MenuGuard k="inventory"><StockPage /></MenuGuard>} />
          <Route path="/:sub/:module" element={<ModuleRoute />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
          )}
      </main>
    </div>
  );
}
