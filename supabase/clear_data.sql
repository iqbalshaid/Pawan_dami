-- CLEAR ALL DATA – deletes everything except the USERS (cannot be undone):
--   Products, Vendors (all types), UOM, Group Heads, Departments, Payment Terms,
--   Sales Orders, Purchase Indents / POs, every truck / advice with all its stages, Inventory figures.
-- Kept: users (profiles) and their permissions, and the app settings (PO format, shifts, TAT, AI key, logo).
-- The running numbers (SLS-0001, PUR-0001, SO/…, IND/…) start from 1 again, because they are counted from what exists.
--
-- Run in Supabase → SQL Editor, in the RIGHT project (the one the live app uses).
-- STEP 1 – run only this part first and check the numbers. Take a backup before STEP 2.

select collection, count(*) as rows from public.app_records group by collection order by collection;
select 'users (KEPT)' as what, count(*) from public.profiles;

-- STEP 2 – delete. Remove the /* and */ lines, select ONLY the block (begin … commit) and run it.
/*
begin;
delete from public.app_records;
commit;
*/
