# Developer Guide – Pawan Putra Tubes Dispatch System

This guide is for developers new to the codebase. It explains what the system does, how the code is organised, and how data moves between the app and the database.

To set up a Supabase project (tables, Edge Function, Super Admin login), follow [SUPABASE_SETUP.md](SUPABASE_SETUP.md).

---

## 1. What the system does

The app tracks every truck that enters the plant, from paperwork to Gate-Out. There are two flows, called **subsystems**.

**Sales: a truck comes empty and leaves loaded**

```
Sales Order → Order Approval → Loading Advice → Gate In (Verification) → Weighment (1st / tare)
→ Loading → Final Weighment → Billing → Document Verification (Gate Pass + Bilty) → Security Clearance → Gate-Out
```

**Purchase: a truck comes loaded, unloads, and leaves empty**

```
Purchase Indent → Indent Approval → Purchase Order → Unloading Advice → Gate In (Verification)
→ Weighment → Unloading → Final Weighment → Material Receipt (GRN) → Gate-Out
```

Each step is a page. The person responsible for a step opens its page, sees the trucks waiting there, and records that step. The truck then moves on to the next step.

Other parts of the app:

| Part | What it does |
|---|---|
| Dashboard | Shows the trucks inside the plant, what is pending on each one, and KPIs |
| Inventory | Works out each product's stock from truck movements, and flags when to reorder |
| Master | Products, Vendors (customers and suppliers), Payment Terms, UOM, Departments, TAT Settings |
| Profile | The user's own details and password. For admins: user management and permissions |
| TAT | After the final weighment a truck must leave within N minutes. If it is late, it must be weighed again before Gate-Out |

---

## 2. Tech stack

| Layer | What is used |
|---|---|
| Frontend | React 19 and React Router 7, built with Vite. Plain JavaScript (no TypeScript) |
| Styling | One file, [src/styles.css](src/styles.css) |
| Backend | Supabase: Postgres, Auth, Realtime, and one Edge Function |
| Exports | `jspdf` and `jspdf-autotable` for PDFs. CSV is handwritten in [src/components/csv.js](src/components/csv.js) |
| Hosting | Vercel (static build) |

There is no separate backend server. The browser talks straight to Supabase. **All security is enforced inside the database**, not in the React code.

---

## 3. Running locally

```bash
npm install
cp .env.example .env      # fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev               # http://localhost:5173
npm run build             # production build into dist/
npm run create-superadmin # creates or resets the Super Admin login (needs SUPABASE_SERVICE_ROLE_KEY in .env)
```

If the two `VITE_` keys are missing, the app shows a **"Database not connected"** screen.

---

## 4. Folder structure

```
index.html                 Logo splash screen + root div
src/
  main.jsx                 Entry: BrowserRouter → StoreProvider → App
  App.jsx                  Layout, sidebar, routes, and which data each route loads
  store.jsx                ALL Supabase calls: session, page data, writes, login, users
  data.js                  Constants and business rules (modules, stages, TAT, stock maths)
  styles.css
  lib/supabase.js          Creates the Supabase client from the VITE_ env vars
  components/
    auth.js                Roles and who-can-manage-whom helpers
    ui.jsx                 Shared UI: Modal, Badge, Timeline, PageHead, photo input, formatters
    StagePage.jsx          Generic "queue" page used by every truck step (tabs, View/Action/Edit)
    DataIO.jsx             CSV/PDF export buttons, CSV import buttons, ImportMsg
    csv.js                 CSV parse and download helpers
    Icon.jsx               SVG icons
    Tabs.jsx               Tab bar with counts
    DataTable.jsx          List table from a column list + RowActions / actionsColumn (Edit, Delete)
    ModalFooter.jsx        Cancel + Save buttons for popups
    History.jsx            Read-only record of a finished truck step (History tabs)
    formFields.jsx         input() / select() builders for form popups
    format.js              fmtDT, fmtDate, doneBy, inr, nowISO, lc
    importRows.js          importRows / importMessage for CSV imports
    useSafeDelete.js       Master delete: blocked while the row is still used, else confirm
  pages/
    Login.jsx              Login, forced password change, loading and setup screens
    Dashboard.jsx          Trucks inside the plant, pending actions, KPIs
    Orders.jsx             Sales Order, Order Approval, Purchase Indent, Indent Approval, PO
    Inventory.jsx          Advice list and Advice form (creates a truck)
    Stages.jsx             Every truck step: Gate-In, Weighment, Loading, Final Weighment,
                           Billing, Doc Verification, Clearance, GRN, Gate-Out
    Documents.jsx          Bilty / LR page and the Gate Pass sheet
    Stock.jsx              Inventory (stock) page and stock CSV import
    ItemMaster.jsx         Products and Group Heads
    MasterPages.jsx        UOM, Departments, Vendors, Payment Terms
    TatSettings.jsx        Exit-TAT minutes per subsystem
    Profile.jsx            Own profile, password, user list, create / edit user
    Permissions.jsx        Per-user page permissions and Alternative Users
supabase/
  schema.sql               Tables, security rules, and every database function (safe to re-run)
  functions/admin-users/   Edge Function: create user, reset password, delete user
scripts/
  create-superadmin.mjs    One-time setup script (uses the service-role key)
```

---

## 5. How the frontend works

### 5.1 Startup

1. [main.jsx](src/main.jsx) renders `<StoreProvider><App/></StoreProvider>`.
2. `StoreProvider` ([store.jsx](src/store.jsx)) checks the Supabase session. If there is one, it loads the session data: own profile, `my_access`, and `sidebar_counts`.
3. [App.jsx](src/App.jsx) decides what to show:
   - no keys → setup screen
   - not logged in → `Login`
   - `mustChange` set → `ForcePassword`
   - otherwise → the layout

The session is kept in `localStorage` (the Supabase default), so closing the browser does **not** log the user out.

### 5.2 One page, one data request

The app does not load all data at start. Each route asks the database only for what that page needs:

- `pageFor(pathname)` in [App.jsx](src/App.jsx) maps the URL to a `{ page, sub }` pair, for example `/sales/weighment` → `{ page: 'weighin', sub: 'sales' }`.
- `loadPage()` in the store calls `rpc('page_data', …)` and puts the result into `state`.
- While the request is running, the page shows "Loading…".

### 5.3 The store (`useStore()`)

Every page reads data and calls actions through `useStore()`. **Pages never call Supabase directly.**

| Group | Functions |
|---|---|
| Data | `state` (advices, orders, items, vendors, uoms, …), `user`, `page`, `syncError` |
| Permissions | `can(sub, module, action)`, `canAny(sub)`, `canMenu(key)` |
| Auth | `login`, `logout`, `changeOwnPassword` |
| Users (admin) | `addUser`, `resetPassword`, `deleteUser` (these go through the Edge Function), `updateUser` |
| Trucks and orders | `createAdvice`, `updateAdvice`, `createOrder`, `createOrders`, `updateOrder` |
| Masters | `addRows`, `updateRow`, `deleteRow` (with key = `items`, `uoms`, `vendors`, …) |
| Other | `setTat`, `fetchIncharges`, `deptName` |

Writes are **optimistic**: the screen updates at once, then the database call runs. If the database refuses (for example, no permission), the error shows at the top of the page and the page reloads what is really saved.

Only the **changed fields** are sent (`merge_record`), so two users editing different fields of the same truck do not overwrite each other.

### 5.4 Live updates

The store listens on the Realtime channel for inserts into `change_log`. When another user saves something, the open page calls `page_data` again about 600 ms later. The signal carries no data; it only says "something changed".

### 5.5 Truck steps (`StagePage`)

Every step page in [Stages.jsx](src/pages/Stages.jsx) is a `StagePage` ([StagePage.jsx](src/components/StagePage.jsx)) with a list of tabs. Each tab says which `stage` values it shows and which form to open. For example, Weighment has a "Weighment Pending" tab (stage `GATED_IN`) and a "History" tab (all later stages).

Submitting a form calls `updateAdvice(id, { stage: NEXT_STAGE, <stepData>: {...} })`.

### 5.6 Photos

Photos (weighment slips, LR photos, and so on) are read in the browser as data URLs ([ui.jsx](src/components/ui.jsx)) and saved **inside the record's JSON**. Supabase Storage is not used.

---

## 6. Data model

### 6.1 Tables

| Table | Holds |
|---|---|
| `profiles` | One row per login: `username`, `role`, `active`, `perms`, `alt`, and `data` (name, email, mobile, dept, mustChange, lastLogin, …). `id` is the same as `auth.users.id` |
| `app_records` | **Every** business record, as `(collection, id, data jsonb)` |
| `app_settings` | App-wide settings. Key `settings` holds `{ tat: {...} }` |
| `change_log` | "Something changed" signals for live updates (no record data) |
| `login_attempts` | Wrong-password counter for the login lockout |

The collections in `app_records` are `advices`, `orders`, `items`, `uoms`, `vendors`, `paymentTerms`, `groupHeads` and `departments`.

### 6.2 An advice (truck record)

An advice is one truck. `type` is `'sales'` or `'purchase'`. `stage` is the step that is **pending** right now. Each finished step adds its own object:

```
{ id, no: 'SLS-0001', type, stage, party, items: [{ desc, size, grade, planQty, loadQty }], orderRef,
  gateIn: {...}, tare: {...}, loading: {...}, final: {...}, reweighs: [...],
  billing: {...}, docVerify: {...}, dispatch: { gatePassNo, biltyNo }, clearance: {...},
  grn: {...},            // purchase only
  gateOut: {...} }
```

The stage values are in the `STAGES` constant in [data.js](src/data.js):

```
CREATED → GATED_IN → TARE_DONE → LOADED → FINAL_DONE → BILLED → GATEPASS → CLEARED → OUT
```

Purchase skips `BILLED`, `DOC_OK` and `GATEPASS`: after `FINAL_DONE`, the GRN moves the truck straight to `CLEARED`. `DOC_OK` exists only in old records.

`moduleAt(stage, sub)` in [data.js](src/data.js) tells you which page acts on a truck at each stage. The SQL function `module_at` mirrors it. **If you change one, change the other.**

### 6.3 Orders

Sales Orders and Purchase Indents share the `orders` collection and are told apart by `type`.

- **Sales Order** `status`: `pending` → `approved` / `rejected`
- **Purchase Indent** `status`: `pending` → `approved` → `po`, or `rejected`.

An advice links to its Sales Order through `orderRef`, which holds the SO number. `orderProgress()` works out how much of the order has been planned and dispatched.

### 6.4 Numbers

Advice numbers (`SLS-0001`, `PUR-0001`) and order numbers are generated **by the database** in the `check_record` trigger. When a record is created, the frontend sends `no: ''` and fills the number in when the reply arrives.

### 6.5 Stock

Stock is **not stored**. `stockOf(item, advices)` in [data.js](src/data.js) works it out:

```
inStock   = openingStock + received (purchase GRN done, not Rejected) − dispatched (sales trucks OUT)
available = inStock − reserved (sales trucks not yet out)
```

A product is flagged for reordering when `available + incoming` falls to its safety stock. An advice line is matched to a product by name + size (+ grade).

---

## 7. Roles and permissions

### 7.1 Roles ([auth.js](src/components/auth.js))

| Role | Can do |
|---|---|
| `superadmin` | Everything, including managing Admins |
| `admin` | Everything, but can only manage `user`s |
| `user` | Only the pages ticked in Profile → Permissions |

### 7.2 Page permissions (`profiles.perms`)

Permissions are stored as keys of the form `'<sub>.<module>'` mapped to a list of actions:

```json
{ "sales.weighin": ["view", "action"], "purchase.indent": ["view", "create"], "menu.products": ["view"] }
```

- **Actions** are `view`, `create` and `action` (approve or do the step). Each module's allowed actions are listed in `MODULES` in [data.js](src/data.js).
- **`menu.<key>` keys** are for sidebar pages outside Sales/Purchase (Dashboard, Inventory, Master pages). Dashboard and Inventory are on by default; Master pages are off by default.
- **Alternative User (`profiles.alt`)**: if colleague A lists user B as an alternative for a page, B gets A's access to that page. This lets B cover while A is away. The `my_access()` function merges these.

### 7.3 Where permissions are checked

- **Frontend** (`can`, `canMenu`): only hides pages and buttons.
- **Database**: the real check, on every read and write:
  - `page_data` checks page access, and leaves out money fields (rates, freight, invoice) on pages that do not show money.
  - `check_record` (trigger) checks each step exactly: who may create an advice, move a truck from stage X, approve an order, create a PO, and so on.
  - `profiles` uses RLS: a user can read and edit only their own row. The `protect_profile` trigger stops a user from changing their own role, `active`, username or permissions.
  - `app_records` and `app_settings` cannot be read or written directly at all. Everything goes through the functions.

**Rule:** if you add a step or a permission, add the database check as well. Hiding a button is not security.

---

## 8. Database functions (API)

All functions are in [supabase/schema.sql](supabase/schema.sql) and are called from [store.jsx](src/store.jsx) with `supabase.rpc(...)`.

| Function | Called when | Purpose |
|---|---|---|
| `page_data(page, sub)` | A page opens | Returns only what that page needs |
| `my_access()` | After login | The user's page access (own + as Alternative User) |
| `sidebar_counts()` | After login and on refresh | Numbers for the sidebar badges |
| `incharges(key)` | Stage forms | Names for the Incharge dropdown (id + name only) |
| `insert_record(collection, id, data)` | Create | New record; returns `{ id, no }` |
| `merge_record(collection, id, patch)` | Edit / move a step | Merges only the given fields; a field set to `null` is removed |
| `delete_record(collection, id)` | Delete | Masters: whoever may edit that master. Trucks and orders: admins only |
| `set_settings(value)` | TAT Settings | Saves the TAT settings |
| `login_email(username)` | Login | Username → email (Supabase Auth logs in by email) |
| `login_check` / `login_failed` / `login_succeeded` | Login | Lockout: 4 wrong passwords lock the user for 15 minutes (the user is also banned in Supabase Auth until then) |

The **Edge Function `admin-users`** handles `create`, `set_password` and `delete`. These need the service-role key, so they cannot run in the browser. The function checks that the caller is an active admin and is allowed to manage the target user.

Direct table calls: the store reads and updates `profiles` (own profile, `lastLogin`, and user edits by admins).

---

## 9. Page → data → calls

| Page | Route | `page_data` page | Writes |
|---|---|---|---|
| Login | – | – | `login_email`, `login_check`, `signInWithPassword`, `login_failed`, `login_succeeded`, `profiles` update (`lastLogin`) |
| Dashboard | `/` | `dashboard` | – (read only) |
| Inventory (stock) | `/inventory` | `inventory` | `items` insert / merge (stock import) |
| Sales Order, Order Approval | `/sales/sales-order`, `/sales/order-approval` | `order`, `orderapproval` | `orders` insert / merge |
| Indent, Indent Approval, PO | `/purchase/...` | `indent`, `indentapproval`, `po` | `orders` insert / merge |
| Advice | `/sales/loading-advice`, `/purchase/unloading-advice` | `inventory` (with sub) | `advices` insert / merge |
| Truck steps | `/sales/<step>`, `/purchase/<step>` | the step's module key | `advices` merge, `incharges` |
| Bilty / LR | `/sales/bilty-lr` | `bilty` | – (read only) |
| Master pages | `/master/...` | `master:<key>` | insert / merge / delete on that master |
| TAT Settings | `/master/tat` | `tat` | `set_settings` |
| Profile | `/profile` | `profile` | `profiles` update, `auth.updateUser`, Edge Function `admin-users` |
| Permissions | `/profile/permissions` | `permissions` | `profiles` update (`perms`, `alt`) |

URL slugs come from the display names (`slugOf()` in [data.js](src/data.js)). Renaming a page in `nameOf` therefore changes its URL.

---

## 10. Common tasks

**Add a field to a step form.** Add it to the form in [Stages.jsx](src/pages/Stages.jsx) and include it in the `updateAdvice` patch. No schema change is needed, because records are JSON. If it is a money field, add it to `strip_money` in the SQL so that non-money pages do not receive it.

**Add a new step (module).**
1. Add it to `MODULES`, `nameOf`, `STAGES` / `STAGE_MODULE` in [data.js](src/data.js).
2. Add it to `ORDER` and `PAGES` in [App.jsx](src/App.jsx).
3. Build the page with `StagePage`.
4. In SQL, update `module_at`, `check_record`, the money list in `page_data` if needed, and `sidebar_counts`.

**Add a new master.** Add the collection to `COLLECTIONS` in [store.jsx](src/store.jsx), to `MENU_PAGES` in [data.js](src/data.js), and to the route in [App.jsx](src/App.jsx). In SQL, add it to the allowed collections, to `master_page` and to the `masters` arrays in `page_data`.

**Change the database.** Edit [supabase/schema.sql](supabase/schema.sql), keeping it safe to re-run (`create or replace`, `if not exists`). Then run it in the Supabase SQL Editor.

---

## 11. Things to keep in mind

- **Never put the service-role key in the frontend or on Vercel.** Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` go to the browser.
- Keep the rules in [data.js](src/data.js) and the SQL in step: `moduleAt` ↔ `module_at`, `MODULES` actions ↔ `check_record`.
- Old records may have legacy shapes. `normalizeAdvice` and `issueLegacyGatePasses` handle them, so do not remove those without checking existing data.
- Photos are stored inside the JSON records, so large photos make `page_data` responses heavy.
- There are no automated tests. Check changes by running the app with users of different roles.
