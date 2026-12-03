# API Reference – Pawan Putra Tubes Dispatch System

This document lists every API the app calls: what it is for, what it takes and returns, who may call it, and which page uses it.

For the overall code structure, see [DEVELOPER_GUIDE.md](DEVELOPER_GUIDE.md).

---

## 1. How the API works

There is no custom backend server. The browser talks to **Supabase** through the `supabase-js` client created in [src/lib/supabase.js](src/lib/supabase.js). **All calls are made from [src/store.jsx](src/store.jsx)**; pages call store functions, never Supabase directly.

| Kind | supabase-js call | HTTP route | Where it is defined |
|---|---|---|---|
| Database functions (RPC) | `supabase.rpc('name', args)` | `POST /rest/v1/rpc/<name>` | [supabase/schema.sql](supabase/schema.sql) |
| Direct table access | `supabase.from('profiles')…` | `GET/PATCH /rest/v1/profiles` | [supabase/schema.sql](supabase/schema.sql) (RLS rules) |
| Auth | `supabase.auth.*` | `/auth/v1/*` | Supabase Auth (built in) |
| Edge Function | `supabase.functions.invoke('admin-users')` | `POST /functions/v1/admin-users` | [supabase/functions/admin-users/index.ts](supabase/functions/admin-users/index.ts) |
| Realtime | `supabase.channel('changes')` | WebSocket `/realtime/v1` | `change_log` table |

**Base URL:** the value of `VITE_SUPABASE_URL`, for example `https://<project-ref>.supabase.co`.

**Headers** (supabase-js adds them automatically):

```
apikey: <VITE_SUPABASE_ANON_KEY>
Authorization: Bearer <user's access token>     // after login; the anon key before login
Content-Type: application/json
```

**Errors:** a database function that refuses a call raises an exception, for example `No permission for the weighin step`. supabase-js returns this as `error.message`. On a failed write, the store shows `Not saved: <message>` at the top of the page and reloads the saved data.

**Security:** the tables `app_records` and `app_settings` cannot be read or written directly. Every read and write goes through the functions below, and each function checks the logged-in user's permissions. Frontend checks only hide buttons.

---

## 2. Quick list

| # | API | Type | Purpose | Used on |
|---|---|---|---|---|
| 1 | `login_email` | RPC | Username → email for login | Login |
| 2 | `login_check` | RPC | Is this user locked? | Login |
| 3 | `login_failed` | RPC | Count a wrong password; lock after 4 | Login |
| 4 | `login_succeeded` | RPC | Clear the wrong-password count | Login |
| 5 | `auth.signInWithPassword` | Auth | Log in / check the current password | Login, Profile |
| 6 | `auth.getSession` / `onAuthStateChange` | Auth | Restore the session; react to login and logout | App start |
| 7 | `auth.signOut` | Auth | Log out | Sidebar, Login |
| 8 | `auth.getUser` / `auth.updateUser` | Auth | Change own password | Profile, first login |
| 9 | `profiles` select | Table | Load own profile (all profiles for admins) | After login |
| 10 | `profiles` update | Table | Save profile, `lastLogin`, user edits, permissions | Login, Profile, Permissions |
| 11 | `my_access` | RPC | This user's page access | After login |
| 12 | `sidebar_counts` | RPC | Pending-work badges in the sidebar | After login, on refresh |
| 13 | `page_data` | RPC | All data for the open page | Every page |
| 14 | `incharges` | RPC | Names for the Incharge dropdown | Truck step forms |
| 15 | `insert_record` | RPC | Create a record | Orders, Advice, Masters, Stock import |
| 16 | `merge_record` | RPC | Change some fields of a record | Every step, approvals, edits |
| 17 | `delete_record` | RPC | Delete a record | Master pages |
| 18 | `set_settings` | RPC | Save TAT settings | TAT Settings |
| 19 | `admin-users` | Edge Function | Create user, reset password, delete user | Profile → Users |
| 20 | Realtime `change_log` | Realtime | "Something changed" signal | While logged in |

---

## 3. Login and session

### 3.1 `login_email`
`POST /rest/v1/rpc/login_email`

Turns a username into the email that Supabase Auth knows the user by, because Supabase Auth logs in by email. It is skipped when the user types an email instead of a username.

| | |
|---|---|
| Body | `{ "p_username": "ramesh" }` |
| Returns | `"ramesh@example.com"`, or `null` if the username is unknown or the user is inactive |
| Who | Anyone (also before login) |
| Called from | `login()` in [store.jsx](src/store.jsx) |

### 3.2 `login_check`
`POST /rest/v1/rpc/login_check`

Checks, before the password is tried, whether the user is locked out.

| | |
|---|---|
| Body | `{ "p_login": "ramesh" }` (username or email) |
| Returns | `"2026-11-20T10:45:00Z"` (locked until), or `null` if not locked |
| Who | Anyone |

### 3.3 `login_failed`
`POST /rest/v1/rpc/login_failed`

Counts one wrong password. On the 4th wrong attempt in a row, the user is locked for 15 minutes. At the same time `auth.users.banned_until` is set, so Supabase Auth itself also refuses the login. The count starts again if the last mistake was more than 15 minutes ago.

| | |
|---|---|
| Body | `{ "p_login": "ramesh" }` |
| Returns | `{ "fails": 2, "left": 2, "locked_until": null }`, or once locked `{ "fails": 4, "left": 0, "locked_until": "…" }`. Returns `null` for an unknown user |
| Who | Anyone |

### 3.4 `login_succeeded`
`POST /rest/v1/rpc/login_succeeded`

Clears the wrong-password count after a successful login.

| | |
|---|---|
| Body | `{}` |
| Returns | nothing |
| Who | Logged-in user (acts on their own row only) |

### 3.5 `auth.signInWithPassword`
`POST /auth/v1/token?grant_type=password`

Logs the user in and returns the session (access token + refresh token). It is also used in **Change Password** to check that the current password is right.

| | |
|---|---|
| Body | `{ "email": "...", "password": "..." }` |
| Errors | `Invalid login credentials` (wrong password; the app then calls `login_failed`), `User is banned` (locked; the app shows the lock message) |

**Full login flow** (`login()` in [store.jsx](src/store.jsx)):

```
login_email (if a username was typed)
  → login_check                     locked? stop and show the minutes left
  → auth.signInWithPassword         wrong? login_failed → "N attempts left" / "locked"
  → login_succeeded
  → profiles select (active, data)  inactive? signOut + "This user is deactivated"
  → profiles update (data.lastLogin)
```

### 3.6 `auth.getSession` and `auth.onAuthStateChange`

When the app starts, `getSession` reads the saved session from `localStorage`. If there is one, the session data is loaded (section 4). `onAuthStateChange` loads the session data on `SIGNED_IN` and clears all data on `SIGNED_OUT`.

### 3.7 `auth.signOut`
`POST /auth/v1/logout`

Logs out. It is called by the Logout button, and also automatically when the logged-in user turns out to be deactivated or deleted.

### 3.8 `auth.getUser` + `auth.updateUser` (change own password)
`GET /auth/v1/user`, `PUT /auth/v1/user`

Used by `changeOwnPassword()`, from Profile → Change Password and from the forced change at first login:

1. `getUser` gets the user's email.
2. `signInWithPassword` checks the current password.
3. `updateUser({ password })` sets the new password.
4. `profiles` update sets `mustChange: false` and `pwChangedAt`.

---

## 4. Session data (loaded once after login)

### 4.1 `profiles` select
`GET /rest/v1/profiles?id=eq.<uid>` (own row), or `GET /rest/v1/profiles` (all rows, admins only)

Loads the logged-in user's profile: role, active, permissions, name, and so on. For Super Admin and Admin it also loads every user, for user management.

RLS rule: a user can read only their own row. Super Admin and Admin can read all rows.

### 4.2 `my_access`
`POST /rest/v1/rpc/my_access`

Returns the user's page access: their own permissions, merged with the access of colleagues who listed them as **Alternative User**. The frontend `can()` check uses this to show or hide pages and buttons.

| | |
|---|---|
| Body | `{}` |
| Returns | `{ "sales.weighin": ["view", "action"], "purchase.indent": ["view", "create"] }` |

### 4.3 `sidebar_counts`
`POST /rest/v1/rpc/sidebar_counts`

Returns the numbers for the sidebar badges (how many items are waiting on each page). It returns counts only, never truck data, and only for the subsystems the user can see.

| | |
|---|---|
| Body | `{}` |
| Returns | `{ "sales": { "gatein": 2, "weighin": 1, "orderapproval": 3 }, "purchase": { "grn": 1, "indentapproval": 2, "po": 1 } }` |

How the counts are made:

- **Truck pages:** trucks whose current stage is pending at that page.
- **`weighout`:** also counts trucks at Gate-Out that have crossed the exit TAT and need a re-weighment.
- **`orderapproval`:** sales orders with status `pending`.
- **`indentapproval`:** indents that are pending.
- **`po`:** approved indents still without a PO.

---

## 5. Page data

### 5.1 `page_data`
`POST /rest/v1/rpc/page_data`

This is the main read API. Each page calls it when it opens, and it returns only the data that page needs. It checks page access, and it leaves out money fields (rates, freight, invoice amounts) on pages that do not show money.

| | |
|---|---|
| Body | `{ "p_page": "weighin", "p_sub": "sales" }` |
| Returns | An object with some of: `settings`, `advices`, `orders`, `items`, `uoms`, `vendors`, `paymentTerms`, `groupHeads`, `departments`, `stockAdvices`, `userDir` |
| Called from | `loadPage()` in [store.jsx](src/store.jsx). The route → `p_page` mapping is `pageFor()` in [App.jsx](src/App.jsx) |
| Called again | When another user changes something (Realtime), and after a refused save |

**`p_page` values**

| `p_page` | `p_sub` | Page | Access needed | Returns | Money |
|---|---|---|---|---|---|
| `dashboard` | – | Dashboard | Menu: Dashboard | `advices` of the subsystems the user can see | No |
| `inventory` | – | Inventory (stock) | Menu: Inventory | `stockAdvices` (only type, stage, GRN quality, item lines), `items`, `groupHeads`, `vendors`, `uoms` | – |
| `tat` | – | TAT Settings | Menu: TAT Settings | `advices`, `settings` | No |
| `master:<key>` | – | Master page (`products`, `vendors`, `paymentTerms`, `uom`, `departments`) | That menu page | All masters, plus a slim `advices` / `orders` (party + item lines) and `userDir` (id, name, dept), for "is this still used?" checks before delete | – |
| `profile` | – | Profile | Logged in | `departments`. For admins, also `advices` (user activity) | No |
| `permissions` | – | Profile → Permissions | Admin only | `departments` | – |
| `order`, `orderapproval` | `sales` | Sales Order, Order Approval | `sales.<page>` view | `advices`, `orders`, `items`, `vendors`, `paymentTerms` | Yes |
| `indent`, `indentapproval`, `po` | `purchase` | Indent, Indent Approval, PO | `purchase.<page>` view | `advices`, `orders`, `items`, `vendors`, `departments` | Yes |
| `inventory` | `sales` / `purchase` | Loading / Unloading Advice | `<sub>.inventory` view | `advices`, `orders`, `items`, `vendors` | Yes |
| `billing`, `docverify`, `bilty` | `sales` | Billing, Doc Verification, Bilty | `sales.<page>` view | `advices`, `items` | Yes |
| `gatein`, `weighin`, `loading`, `weighout`, `clearance`, `grn`, `gateout` | `sales` / `purchase` | Truck steps | `<sub>.<page>` view | `advices`, `items` | **No** |

`settings` (TAT) comes with every page.

---

## 6. Writes

All records live in one table, `app_records`, grouped by **collection**:

| Collection | Holds | Who may write |
|---|---|---|
| `advices` | Trucks (Loading / Unloading Advice and every step) | See the step rules below |
| `orders` | Sales Orders and Purchase Indents (`type`) | See the order rules below |
| `items` | Products | Menu: Products |
| `groupHeads` | Product group heads | Menu: Products |
| `uoms` | Units | Menu: UOM |
| `vendors` | Customers and suppliers | Menu: Vendors |
| `paymentTerms` | Payment terms | Menu: Payment Terms |
| `departments` | Departments | Menu: Departments |

Super Admin and Admin may write everything.

### 6.1 `insert_record`
`POST /rest/v1/rpc/insert_record`

Creates a new record. For advices and orders, the database gives the running number:

- Advices: `SLS-0001` (sales), `PUR-0001` (purchase)
- Orders: `SO/26/001` (sales), `IND/26/001` (purchase)

The number is locked, so two users never get the same one.

| | |
|---|---|
| Body | `{ "p_collection": "advices", "p_id": "a1732…x9k2", "p_data": { "type": "sales", "stage": "CREATED", "party": "…", "items": [...] } }` |
| Returns | `{ "id": "a1732…x9k2", "no": "SLS-0042" }` |
| Store functions | `createAdvice`, `createOrder`, `createOrders` (CSV import, one after the other), `addRows` (masters) |

| Page | What it creates |
|---|---|
| Sales Order | `orders` with type `sales` and status `pending`. CSV import is supported |
| Purchase Indent | `orders` with type `purchase`. Status is `pending` |
| Loading / Unloading Advice | `advices` with stage `CREATED` |
| Products, Group Heads, UOM, Departments, Vendors, Payment Terms | One row of that master. CSV import is supported |
| Inventory (stock import) | New products in `items` |

### 6.2 `merge_record`
`POST /rest/v1/rpc/merge_record`

Changes only the fields that are sent, and keeps every other field. A field sent as `null` is removed. Moving a truck to its next step is a `merge_record` call that changes `stage`.

| | |
|---|---|
| Body | `{ "p_collection": "advices", "p_id": "a1732…", "p_patch": { "stage": "GATED_IN", "gateIn": { "time": "…", "by": "…" } } }` |
| Returns | nothing |
| Store functions | `updateAdvice`, `updateOrder`, `updateRow` |

**Truck steps** (`p_collection = "advices"`). To move a truck **out** of a stage, the user needs `action` on the page that owns that stage.

| Page | Stage before → after | Fields sent |
|---|---|---|
| Gate In (Verification) | `CREATED` → `GATED_IN` | `gateIn` (security check, belongings, LR for purchase) |
| Weighment | `GATED_IN` → `TARE_DONE` | `tare` (weight or slip photo) |
| Loading / Unloading | `TARE_DONE` → `LOADED` | `loading` (start/end), `items` (loaded qty per item) |
| Final Weighment | `LOADED` → `FINAL_DONE` | `final` |
| Re-Weighment (TAT late) | stays at `CLEARED` | `reweighs` (one more entry added) |
| Billing (sales) | `FINAL_DONE` → `BILLED` | `billing` (invoice). Can be edited while still `BILLED` |
| Document Verification (sales) | `BILLED` → `GATEPASS` | `docVerify`, `dispatch` (Gate Pass no., Bilty no.) |
| Security Clearance (sales) | `GATEPASS` → `CLEARED` | `clearance` |
| Material Receipt / GRN (purchase) | `FINAL_DONE` → `CLEARED` | `grn` (GRN no., quantities, quality). Can be edited while still `CLEARED` |
| Gate-Out | `CLEARED` → `OUT` | `gateOut` |
| Advice edit | no change | Advice fields + `edits` (allowed only before loading ends) |

**Orders** (`p_collection = "orders"`)

| Page | Change | Permission needed |
|---|---|---|
| Sales Order (edit) | Fields, `status` back to `pending` | `sales.order` create |
| Order Approval | `status` → `approved` / `rejected`, `approval` | `sales.orderapproval` action |
| Purchase Indent (edit) | Fields, `status: pending` | `purchase.indent` create |
| Indent Approval | `status` → `approved` / `rejected`, `approval` | `purchase.indentapproval` action |
| Purchase Order | `status` → `po`, `po` (supplier, rate, …) | `purchase.po` action |

**Masters:** Product edits and active toggle, stock import updates, Vendor / UOM / Department edits. Renaming a UOM also updates the products that use it.

Other rules:
- The `type` (sales / purchase) of a record can never be changed.
- The exact checks are in the `check_record` trigger in [schema.sql](supabase/schema.sql).

### 6.3 `delete_record`
`POST /rest/v1/rpc/delete_record`

Deletes a record.

| | |
|---|---|
| Body | `{ "p_collection": "uoms", "p_id": "uo1732…" }` |
| Returns | nothing (does nothing if the record does not exist) |
| Who | Masters: whoever may edit that master. Advices and orders: admins only |
| Store function | `deleteRow` |
| Used on | Products, Group Heads, UOM, Departments, Vendors, Payment Terms. The page first checks whether the row is still used (`impactOf` in [data.js](src/data.js)) |

### 6.4 `set_settings`
`POST /rest/v1/rpc/set_settings`

Saves the app settings: the exit TAT per subsystem, the working calendar, and the TAT rule per truck step. The whole settings object is sent each time.

| | |
|---|---|
| Body | `{ "p_value": { "tat": { "sales": { "exitMin": 60 }, "purchase": { "exitMin": 45 } }, "calendar": { "start": "10:00", "end": "18:00", "offDays": [0], "holidays": ["2026-12-25"] }, "tatRules": [{ "id": "tat1732…", "sub": "sales", "module": "weighin", "unit": "hours", "value": 1, "from": "prev" }] } }` |
| Who | Menu: TAT Settings (admins always) |
| Store functions | `setTat(sub, patch)` (exit TAT), `saveSettings({ calendar })`, `saveSettings({ tatRules })` |

TAT rules are only displayed, never enforced by the database: step pages show a red "Late by …" TAT column, and the Dashboard shows a "Late on TAT" count. The calculation is in `stepTat()` / `addOfficeMinutes()` in [src/data.js](src/data.js).
| Used on | Master → TAT Settings |

### 6.5 `incharges`
`POST /rest/v1/rpc/incharges`

Returns the people who may do a step, for the **Incharge** dropdown on step forms. It returns only id and name: admins, users with `action` on that page, and their Alternative Users.

| | |
|---|---|
| Body | `{ "p_key": "sales.weighin" }` |
| Returns | `[{ "id": "uuid", "name": "Ramesh" }, …]` |
| Store function | `fetchIncharges(key)` |
| Used on | Truck step forms ([Stages.jsx](src/pages/Stages.jsx)) |

### 6.6 `profiles` update
`PATCH /rest/v1/profiles?id=eq.<uid>`

Saves a user's profile row. The body is `{ username, role, active, perms, alt, data }`.

| Used for | Page |
|---|---|
| `data.lastLogin` after login | Login |
| Own name, email, mobile | Profile |
| `mustChange: false`, `pwChangedAt` after a password change | Profile, first login |
| Edit user, activate / deactivate | Profile → Users (admin) |
| `perms`, `alt` | Profile → Permissions (admin) |

Rules:
- A user can update only their own row; admins can update others.
- The `protect_profile` trigger stops a user from changing their own `role`, `active`, `username`, `perms` or `alt`.
- An Admin can change only Users. Only a Super Admin can change Admins.

---

## 7. Edge Function: `admin-users`
`POST /functions/v1/admin-users`

This handles user-management actions that need the **service-role key**, so they cannot run in the browser. The function checks the caller's token and allows the call only if the caller is an **active Super Admin or Admin**. An Admin can manage only Users, and nobody can manage themselves here.

The store wrapper is `callAdmin()` in [store.jsx](src/store.jsx). It returns `''` on success or an error message. All three actions are used on Profile → Users.

| `action` | Body | What it does | Store function |
|---|---|---|---|
| `create` | `{ action, username, password, role, data, perms }` | Creates the Auth login and the `profiles` row. The password is temporary (`mustChange: true`). A user without an email gets an internal address `<username>@users.pawanputra.local`. Username: lowercase letters, numbers, `. _ -` | `addUser` |
| `set_password` | `{ action, id, password }` | Sets a new temporary password and sets `mustChange: true` | `resetPassword` |
| `delete` | `{ action, id }` | Deletes the Auth login; the profile row is deleted with it. The only Super Admin cannot be deleted | `deleteUser` |

**Returns:** `{ "ok": true }` (create also returns `"id"`), or `{ "error": "..." }` with status 400, 401, 403, 404 or 500.

---

## 8. Realtime: `change_log`

After login, the store subscribes to inserts on `change_log`:

```js
supabase.channel('changes')
  .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'change_log' }, …)
```

How it works:
1. Any change to `app_records`, `app_settings` or `profiles` writes one row to `change_log`, containing only the table name. No record data is sent over Realtime.
2. When the store receives one, it waits 600 ms, then calls `page_data` for the open page plus the session data (`profiles`, `my_access`, `sidebar_counts`) again.
3. Rows older than 1 day are cleaned up automatically.

---

## 9. Calls by page

| Page | Opens with | Actions |
|---|---|---|
| Login | – | `login_email`, `login_check`, `signInWithPassword`, `login_failed`, `login_succeeded`, `profiles` select / update |
| App start | `getSession`, `profiles`, `my_access`, `sidebar_counts` | Realtime subscribe |
| Dashboard | `page_data('dashboard')` | – |
| Inventory (stock) | `page_data('inventory')` | `insert_record` / `merge_record` on `items` (import) |
| Sales Order | `page_data('order', 'sales')` | `insert_record` and `merge_record` on `orders` |
| Order Approval | `page_data('orderapproval', 'sales')` | `merge_record` on `orders` |
| Purchase Indent | `page_data('indent', 'purchase')` | `insert_record` and `merge_record` on `orders` |
| Indent Approval | `page_data('indentapproval', 'purchase')` | `merge_record` on `orders` (approve, reject) |
| Purchase Order | `page_data('po', 'purchase')` | `merge_record` on `orders` |
| Loading / Unloading Advice | `page_data('inventory', sub)` | `insert_record` and `merge_record` on `advices` |
| Truck steps (Gate-In … Gate-Out) | `page_data(<step>, sub)` | `merge_record` on `advices`, `incharges` |
| Bilty / LR | `page_data('bilty', 'sales')` | – |
| Products / Group Heads | `page_data('master:products')` | insert / merge / delete on `items`, `groupHeads` |
| UOM, Departments, Vendors, Payment Terms | `page_data('master:<key>')` | insert / merge / delete on that master |
| TAT Settings | `page_data('tat')` | `set_settings` |
| Profile | `page_data('profile')` | `profiles` update, `getUser` + `signInWithPassword` + `updateUser`, `admin-users` |
| Permissions | `page_data('permissions')` | `profiles` update (`perms`, `alt`) |
| Logout | – | `auth.signOut` |

---

## 10. Adding a new API

1. Add the function to [supabase/schema.sql](supabase/schema.sql) with `create or replace … security definer set search_path = public`.
2. Check permissions inside the function (`is_active_user()`, `is_admin()`, `can_do()`, `has_menu()`).
3. Grant it: `grant execute on function … to authenticated` (`anon` only if it must work before login).
4. Run the SQL in the Supabase SQL Editor.
5. Call it only from [store.jsx](src/store.jsx) and give pages a store function.
6. Add it to this document.
