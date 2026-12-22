import React, { useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { useStore } from './store.jsx';
import { MENU_PAGES, MODULES, SUBSYSTEMS, exitTat, moduleOfSlug, nameOf, orderCounts, pendingCount, slugOf } from './data.js';
import { ROLE_LABEL, isAdminUser } from './components/auth.js';
import Login, { ForcePassword, LoadingScreen, SetupNeeded } from './pages/Login.jsx';
import { supabaseReady } from './lib/supabase.js';
import Profile from './pages/Profile.jsx';
import Dashboard from './pages/Dashboard.jsx';
import { InventoryPage } from './pages/Inventory.jsx';
import {
  BillingPage, FinalWeighmentPage, GateOutPage, GatePassPage, InvoiceQuantityAdjustmentPage,
  GrnPage, LoadingPage, AccountsPage, VerificationPage, ArrivalPage, WeighmentPage,
} from './pages/Stages.jsx';
import TatSettings from './pages/TatSettings.jsx';
import AiScanSettings from './pages/AiScanSettings.jsx';
import Ico from './components/Icon.jsx';
import ItemMaster from './pages/ItemMaster.jsx';
import { BillFormatPage, DepartmentsPage, PaymentTermsPage, PoFormatPage, ShiftsPage, SizeDiffPage, UomPage, VendorsPage } from './pages/MasterPages.jsx';
import StockPage from './pages/Stock.jsx';
import InventoryDashboard from './pages/InventoryDashboard.jsx';
import SalesDashboard from './pages/SalesDashboard.jsx';
import PurchaseDashboard from './pages/PurchaseDashboard.jsx';
import ProductionDashboard from './pages/ProductionDashboard.jsx';
import MillPlanPage from './pages/MillPlan.jsx';
import { ClosedOrdersPage, IndentApprovalPage, IndentPage, OrderApprovalPage, OrderPage, PoPage } from './pages/Orders.jsx';

// the sidebar group "Inventory System" (Dashboard · Raw Material Data · Finished Good Data)
const INVENTORY_PAGES = MENU_PAGES.filter((m) => ['inventory', 'invRaw', 'invFinished'].includes(m.key));
const PRODUCTION_PAGES = [
  { key: 'dashboard', path: '/production/dashboard', label: 'Dashboard', icon: 'dashboard' },
  { key: 'millPlan', path: '/production/mill-plan', label: 'Mill Planning', icon: 'products' },
  { key: 'planned', path: '/production/plan-mill', label: 'Planned Mills', icon: 'products' },
  { key: 'working', path: '/production/working-mill', label: 'Running Mills', icon: 'shifts' },
  { key: 'adjustment', path: '/production/mix-adjustment', label: 'Mix Adjustment', icon: 'adjustment' },
  { key: 'closed', path: '/production/closed-mill', label: 'Closed Mills', icon: 'products' },
];
const PRODUCTION_PATHS = PRODUCTION_PAGES.map((x) => x.path);

const PAGES = {
  order: OrderPage, orderapproval: OrderApprovalPage, indent: IndentPage, indentapproval: IndentApprovalPage, po: PoPage, inventory: InventoryPage, arrival: ArrivalPage, gatein: VerificationPage, weighin: WeighmentPage, loading: LoadingPage,
  weighout: FinalWeighmentPage, adjustment: InvoiceQuantityAdjustmentPage, billing: BillingPage, gatepass: GatePassPage,
  grn: GrnPage, accounts: AccountsPage, gateout: GateOutPage,
};

const ORDER = {
  sales: ['order', 'orderapproval', 'arrival', 'inventory', 'gatein', 'weighin', 'loading', 'weighout', 'adjustment', 'billing', 'gatepass', 'gateout'],
  purchase: ['order', 'po', 'orderapproval', 'arrival', 'inventory', 'gatein', 'weighin', 'loading', 'weighout', 'adjustment', 'grn', 'accounts', 'gateout'],
};
// Pages folded under one collapsible heading inside a subsystem (down arrow opens them).
const SUB_GROUPS = {
  sales: [{ title: 'Order', keys: ['order', 'orderapproval'] }],
  purchase: [{ title: 'Order', keys: ['order', 'po', 'orderapproval'] }],
};

/** A sidebar page outside Sales / Purchase – only when Profile → Permissions → Sidebar Menu Access allows it. */
function MenuGuard({ k, children }) {
  const { canMenu, can } = useStore();
  const keys = Array.isArray(k) ? k : [k];
  if (keys.some((key) => canMenu(key))) return children;
  // no Dashboard (the page after login) → go to the first page this user does have
  if (k === 'dashboard') {
    const firstMenu = MENU_PAGES.find((m) => m.key !== 'dashboard' && canMenu(m.key));
    const firstSub = SUBSYSTEMS.flatMap((s) => ORDER[s.key].filter((m) => can(s.key, m, 'view')).map((m) => `/${s.key}/${slugOf(s.key, m)}`))[0];
    return <Navigate to={firstMenu?.path || firstSub || '/profile'} replace />;
  }
  const label = MENU_PAGES.find((m) => m.key === keys[0])?.label;
  return <div className="alert">You do not have access to {label}. Ask the admin to grant it in Profile → Permissions → Sidebar Menu Access.</div>;
}

/** Route → the page_data request it needs ({ page, sub }); page null = nothing to load. */
function pageFor(pathname) {
  if (pathname === '/') return { page: 'dashboard' };
  if (pathname === '/mill-plan' || pathname.startsWith('/production/')) return { page: 'production' };
  if (pathname === '/inventory' || pathname.startsWith('/inventory/')) return { page: 'inventory' };
  if (pathname === '/master/tat') return { page: 'tat' };
  // Company Shifts live in the app settings (sent with every page) – the light Profile request is enough
  // PO Format is kept in the app settings too
  if (['/master/shifts', '/master/size-diff', '/master/ai-scan', '/master/po-format'].includes(pathname)) return { page: 'profile' };
  const menu = MENU_PAGES.find((m) => m.group === 'Master' && m.path === pathname);
  if (menu) return { page: `master:${menu.key}` };
  if (pathname.startsWith('/profile/permissions')) return { page: 'permissions' };
  if (pathname.startsWith('/profile')) return { page: 'profile' };
  // Sales Dashboard reads the Sales Order page's data (orders + advices)
  if (pathname === '/sales/dashboard') return { page: 'order', sub: 'sales' };
  // Purchase Dashboard reads the PO page's data (indents + advices)
  if (pathname === '/purchase/dashboard') return { page: 'po', sub: 'purchase' };
  // Closed Orders is a read-only report placed under Order Verification. It uses the
  // same Order Verification data and permission, so no separate database page is needed.
  const closedOrders = pathname.match(/^\/(sales|purchase)\/closed-orders$/);
  if (closedOrders) return { page: 'orderapproval', sub: closedOrders[1] };
  const m = pathname.match(/^\/(sales|purchase)\/([^/]+)/);
  const module = m && moduleOfSlug(m[1], m[2]);
  // Every screen asks for its own page, so the database checks that screen's own permission (supabase/fix_page_access.sql).
  // The Loading / Unloading Advice screen is 'advice' (the database's 'inventory' page is the Stock page). Until the database
  // is updated, the store falls back to the old page names (see legacyPage in store.jsx).
  const page = module === 'inventory' ? 'advice' : module;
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

function ClosedOrdersRoute() {
  const { sub } = useParams();
  const { can } = useStore();
  if (!['sales', 'purchase'].includes(sub)) return <Navigate to="/" replace />;
  if (!can(sub, 'orderapproval', 'view')) return <div className="alert">You do not have access to Closed Orders. Ask the admin to grant Order Verification access.</div>;
  return <ClosedOrdersPage sub={sub} />;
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
  const { state, user, can, canMenu, status, syncError, clearSyncError, page, loadPage, saveSettings } = useStore();
  // The company contact printed on every PO (email / mobile) is the Super Admin's profile. Other users cannot read that
  // profile, so the Super Admin's app keeps a copy in the settings (settings.companyContact) up to date.
  React.useEffect(() => {
    if (!page?.ready || user?.role !== 'superadmin' || Object.keys(state.settings || {}).length < 2) return;
    const want = { email: user.email || '', mobile: user.mobile || '' };
    const have = state.settings.companyContact || {};
    if (have.email !== want.email || have.mobile !== want.mobile) saveSettings({ companyContact: want });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page?.ready, user?.role, user?.email, user?.mobile, state.settings?.companyContact]);
  // which page_data the open route needs
  const dashOk = canMenu('dashboard');
  // Mill cards move through Available → Planned → Working → Available (on close).
  // The Closed Mill badge is today's completed runs, so it does not grow forever.
  const savedMills = state.settings?.production?.mills || [];
  const plannedMillCount = savedMills.filter((m) => m.status === 'planned').length;
  const workingMillCount = savedMills.filter((m) => m.status === 'working').length;
  const adjustmentMillCount = savedMills.filter((m) => m.status === 'adjustment').length;
  const productionCounts = {
    millPlan: Math.max(0, 5 - plannedMillCount - workingMillCount - adjustmentMillCount),
    planned: plannedMillCount,
    working: workingMillCount,
    adjustment: adjustmentMillCount,
    closed: (state.settings?.production?.closedRuns || []).filter((run) => String(run.closedAt || '').slice(0, 10) === new Date().toISOString().slice(0, 10)).length,
  };
  // no Dashboard menu: nothing to load on '/' – MenuGuard sends the user straight to the first page they may open
  const want = pathname === '/' && !dashOk ? { page: null } : pageFor(pathname);
  const wantKey = `${want.page}|${want.sub || ''}`;
  React.useEffect(() => {
    if (user && want.page) loadPage(want.page, want.sub);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantKey, user?.id, dashOk]);
  // an old "could not load" message must not stay on the next page
  React.useEffect(() => { clearSyncError(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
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
          <div className="brand-txt"><b>Pawan Putra Tubes</b><span>Sales, Purchase &amp; Production</span></div>
        </div>
        <nav>
          {canMenu('dashboard') && <NavLink to="/" end><Ico name="dashboard" />Dashboard</NavLink>}
          {INVENTORY_PAGES.some((m) => canMenu(m.key)) && (
            <Group title="Inventory System" icon="stock" id="inventory" paths={INVENTORY_PAGES.map((m) => m.path)}>
              {INVENTORY_PAGES.filter((m) => canMenu(m.key)).map((m) => <NavLink key={m.key} to={m.path} end><Ico name={m.icon} /><span>{m.label.replace('Inventory ', '')}</span></NavLink>)}
            </Group>
          )}
          {SUBSYSTEMS.map((s) => {
            const order = ORDER[s.key];
            const mods = order.map((k) => MODULES.find((m) => m.key === k)).filter((m) => can(s.key, m.key, 'view'));
            const dash = canMenu(s.key === 'sales' ? 'salesDashboard' : 'purchaseDashboard');
            if (!mods.length && !dash) return null;
            // Approval / PO badges = indents waiting at that step; truck pages count trucks.
            // pending-work numbers from the database (sidebar_counts) – no truck data needed for the badges
            // Create PO / Order Verification badges follow the orders on screen at once; elsewhere they come from the last read
            const live = state.orders.some((o) => o.type === s.key) ? orderCounts(state.orders, s.key) : null;
            const count = (m) => Number((live && m.key in live ? live[m.key] : state.counts?.[s.key]?.[m.key])) || 0;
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
                {dash && <NavLink to={`/${s.key}/dashboard`} end><Ico name="dashboard" /><span>Dashboard</span></NavLink>}
                {mods.map((m) => {
                  const g = groupOf(m.key);
                  if (!g) return link(m);
                  const inner = mods.filter((x) => g.keys.includes(x.key));
                  if (inner[0] !== m) return null; // whole group is drawn at its first visible page
                  return (
                    <Group key={g.title} nested icon="folder" title={g.title}
                      count={inner.reduce((n, x) => n + counts[x.key], 0)}
                      paths={[...inner.map((x) => `/${s.key}/${slugOf(s.key, x.key)}`), ...(g.title === 'Order' ? [`/${s.key}/closed-orders`] : [])]}>
                      {inner.map(link)}
                      {g.title === 'Order' && can(s.key, 'orderapproval', 'view') && (
                        <NavLink to={`/${s.key}/closed-orders`}><Ico name="orderapproval" /><span>Closed Orders</span></NavLink>
                      )}
                    </Group>
                  );
                })}
              </Group>
            );
          })}
          {(canMenu('productionPlanning') || canMenu('millPlan')) && (
            <Group title="Production Planning" icon="products" id="production" count={plannedMillCount + workingMillCount + adjustmentMillCount} paths={PRODUCTION_PATHS}>
              {PRODUCTION_PAGES.map((page) => <NavLink key={page.path} to={page.path} end><Ico name={page.icon} /><span>{page.label}</span>{page.key !== 'millPlan' && productionCounts[page.key] > 0 && <b className="nav-count" title={page.key === 'closed' ? 'Closed today' : 'Mill count'}>{productionCounts[page.key]}</b>}</NavLink>)}
            </Group>
          )}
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
          <Route path="/mill-plan" element={<Navigate to="/production/mill-plan" replace />} />
          <Route path="/production/dashboard" element={<MenuGuard k={['productionPlanning', 'millPlan']}><ProductionDashboard /></MenuGuard>} />
          <Route path="/production/mill-plan" element={<MenuGuard k={['productionPlanning', 'millPlan']}><MillPlanPage section="millPlan" /></MenuGuard>} />
          <Route path="/production/plan-mill" element={<MenuGuard k={['productionPlanning', 'millPlan']}><MillPlanPage section="planned" /></MenuGuard>} />
          <Route path="/production/working-mill" element={<MenuGuard k={['productionPlanning', 'millPlan']}><MillPlanPage section="working" /></MenuGuard>} />
          <Route path="/production/mix-adjustment" element={<MenuGuard k={['productionPlanning', 'millPlan']}><MillPlanPage section="adjustment" /></MenuGuard>} />
          <Route path="/production/closed-mill" element={<MenuGuard k={['productionPlanning', 'millPlan']}><MillPlanPage section="closed" /></MenuGuard>} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/profile/:section" element={<Profile />} />
          <Route path="/profile/:section/:uid" element={<Profile />} />
          {/* Permissions moved from Master to Profile */}
          <Route path="/master/permissions/*" element={<Navigate to="/profile/permissions" replace />} />
          <Route path="/master/tat" element={<MenuGuard k="tat"><Profile><TatSettings /></Profile></MenuGuard>} />
          <Route path="/master/ai-scan" element={<MenuGuard k="aiScan"><Profile><AiScanSettings /></Profile></MenuGuard>} />
          <Route path="/master/products" element={<MenuGuard k="products"><Profile><ItemMaster /></Profile></MenuGuard>} />
          <Route path="/master/vendors" element={<MenuGuard k="vendors"><Profile><VendorsPage /></Profile></MenuGuard>} />
          <Route path="/master/payment-terms" element={<MenuGuard k="paymentTerms"><Profile><PaymentTermsPage /></Profile></MenuGuard>} />
          <Route path="/master/po-format" element={<MenuGuard k="poFormat"><Profile><PoFormatPage /></Profile></MenuGuard>} />
          <Route path="/master/bill-format" element={<MenuGuard k="billFormat"><Profile><BillFormatPage /></Profile></MenuGuard>} />
          <Route path="/master/uom" element={<MenuGuard k="uom"><Profile><UomPage /></Profile></MenuGuard>} />
          <Route path="/master/size-diff" element={<MenuGuard k="sizeDiff"><Profile><SizeDiffPage /></Profile></MenuGuard>} />
          <Route path="/master/shifts" element={<MenuGuard k="shifts"><Profile><ShiftsPage /></Profile></MenuGuard>} />
          <Route path="/master/departments" element={<MenuGuard k="departments"><Profile><DepartmentsPage /></Profile></MenuGuard>} />
          <Route path="/inventory" element={<MenuGuard k="inventory"><InventoryDashboard /></MenuGuard>} />
          <Route path="/inventory/raw-material" element={<MenuGuard k="invRaw"><StockPage kind="purchase" /></MenuGuard>} />
          <Route path="/inventory/finished-goods" element={<MenuGuard k="invFinished"><StockPage kind="sales" /></MenuGuard>} />
          <Route path="/sales/dashboard" element={<MenuGuard k="salesDashboard"><SalesDashboard /></MenuGuard>} />
          <Route path="/purchase/dashboard" element={<MenuGuard k="purchaseDashboard"><PurchaseDashboard /></MenuGuard>} />
          <Route path="/:sub/closed-orders" element={<ClosedOrdersRoute />} />
          <Route path="/:sub/:module" element={<ModuleRoute />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
          )}
      </main>
    </div>
  );
}
