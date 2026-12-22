# Supabase setup

The app stores all its data and logins in Supabase. Until the keys are in `.env`, it shows **"Database not connected"**.

## 1. Create the tables

Supabase Dashboard → **SQL Editor** → paste all of [`supabase/schema.sql`](supabase/schema.sql) → **Run**.
You can run it again safely.

Then run [`supabase/vendor_requests.sql`](supabase/vendor_requests.sql). It enables the new-vendor queue: an unknown Sales, Purchase or Transport name can be used immediately. Sales requests (including Sales transporters) are handled in Sales → Invoice & Document Verification by users with Action access; Purchase requests (including Purchase transporters) are handled in Purchase → Accounts & Finance by users with Action access.

Then run [`supabase/production_planning.sql`](supabase/production_planning.sql). It enables the **Production Planning** system: Dashboard, Mill Plan, its five mill cards, breakdown / close reports and production inventory movements. Grant a Production user the **Production Planning** sidebar permission in Profile → Permissions.

It creates:

| Table | Holds |
|---|---|
| `profiles` | One row per login: username, role (superadmin / admin / user), active, page permissions |
| `app_records` | Every record (advices, orders, products, vendors, UOM, departments …) |
| `app_settings` | App settings (TAT) |

It also sets the security rules and turns on live updates.

**How the app reads and writes data**

The tables `app_records` and `app_settings` cannot be read or written directly. The app goes only through these functions, and each one checks the user's page permission:

| Function | What it does |
|---|---|
| `page_data(page, sub)` | Returns only the data the open page needs. Rates, freight and invoice amounts are left out on pages that do not show money (Gate, Weighment, Loading …). |
| `sidebar_counts()` | Returns the numbers for the sidebar badges. |
| `my_access()` | Returns this user's page access, including access given as an Alternative User. |
| `incharges(key)` | Returns the names for the Incharge dropdown (id and name only). |
| `insert_record`, `merge_record`, `delete_record`, `set_settings` | Save changes. Only the changed fields are sent. Every step is permission-checked; for example, only a Weighbridge user can complete the weighment. Advice and order numbers are given by the database. |

A User can read only their own row in `profiles`; Super Admin and Admin can read all rows.

Live updates send only "something changed" (`change_log`, with no record data). The open page then asks `page_data` again.

## 2. Deploy the `admin-users` Edge Function

Creating users, resetting passwords and deleting users need the service-role key, so they run on the server.

- **Dashboard:** Edge Functions → *Deploy a new function* → name it `admin-users` → paste [`supabase/functions/admin-users/index.ts`](supabase/functions/admin-users/index.ts) → Deploy
- **or CLI:** `npx supabase functions deploy admin-users --project-ref <project-ref>`

## 3. Turn off public sign-up

Authentication → Sign In / Providers → turn off **Allow new users to sign up**. Users are only created from *Profile → Create User*.

## 4. Fill in `.env`

Copy `.env.example` to `.env`. The keys are under Project Settings → API.

| Key | Where it is used |
|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | The app |
| `SUPABASE_SERVICE_ROLE_KEY` | Only the setup script. Keep it secret and never put it in the app or on Vercel. |
| `SUPERADMIN_USERNAME`, `SUPERADMIN_NAME`, `SUPERADMIN_EMAIL`, `SUPERADMIN_MOBILE`, `SUPERADMIN_PASSWORD` | The Super Admin login the script creates. The password needs at least 6 characters. |

## 5. Create the Super Admin

```bash
npm run create-superadmin
```

This creates the Super Admin login, or updates it if it already exists. Running it again with a new `SUPERADMIN_PASSWORD` resets the password.

## 6. Start the app

Run `npm run dev` and log in with the Super Admin username and password.

Then set up the masters, in this order:

1. Master → UOM
2. Master → Departments
3. Master → Products
4. Master → Vendors
5. Profile → Create User, then Profile → Permissions

## Deploying on Vercel

Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` under Project → Settings → Environment Variables, then redeploy.
