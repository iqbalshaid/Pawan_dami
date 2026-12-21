-- Fix: every Sales / Purchase screen opens with its OWN permission.
-- Before, Vehicle Arrival / Loading-Unloading Advice / Accounts / Purchase Order / Order Verification loaded the data of
-- another screen (Sales Order, Create PO, GRN) and so needed that screen's permission too ("No access to this page").
-- Also: a user with Vehicle Arrival permission may now record an arriving truck (before: needed Advice permission).
--
-- Also: Inventory stock updates (Edit / Update from PDF) are open to the Super Admin and to users whose department is
-- Accounts & Finance (a department whose name contains "account"), as well as to anyone with the Master → Products menu.
--
-- Also: the Unit dropdown on the Order / Indent / PO / Advice item rows now lists every unit of Master → UOM (these pages did not load the units, so only the default MT showed).
--
-- Run once: Supabase → SQL Editor → New query → paste this whole file → Run. Safe to run again.
-- The app works before and after it is run (it falls back to the old page names until this is done).

-- Invoice Quantity Adjustment is a separate Sales / Purchase step between Final Weighment and Invoice / GRN.
CREATE OR REPLACE FUNCTION public.module_at(p_stage text, p_type text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case
    when p_type = 'purchase' and p_stage = 'FINAL_DONE' then 'grn'
    else case p_stage
      when 'CREATED' then 'gatein' when 'GATED_IN' then 'weighin' when 'TARE_DONE' then 'loading'
      when 'LOADED' then 'weighout' when 'ADJUSTMENT' then 'adjustment' when 'FINAL_DONE' then 'billing' when 'BILLED' then 'docverify'
      when 'DOC_OK' then 'docverify' when 'GATEPASS' then 'gatepass' when 'CLEARED' then 'gateout' end
  end
$function$;

CREATE OR REPLACE FUNCTION public.page_data(p_page text, p_sub text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  res jsonb;
  subs text[] := array(select s from unnest(array['sales', 'purchase']) s where public.can_sub(s, array['view']));
  masters text[] := '{}';
  m text;
  money boolean;
  c text;
  k text;
begin
  if not public.is_active_user() then raise exception 'Not logged in'; end if;
  res := jsonb_build_object('settings', coalesce((select value from public.app_settings where key = 'settings'), '{}'::jsonb));

  if p_page = 'dashboard' then
    if not public.has_menu('dashboard') then raise exception 'No access to Dashboard'; end if;
    -- the owner (Admin / Super Admin) also gets the money (invoice totals, payments, rates) and the orders: the Dashboard shows payments received / to pay
    res := res || jsonb_build_object('advices', coalesce((select jsonb_agg(x) from (
             select jsonb_array_elements(public.records_json('advices', s, public.is_admin())) x from unnest(subs) s) t), '[]'::jsonb));
    if public.is_admin() then
      res := res || jsonb_build_object('orders', coalesce((select jsonb_agg(x) from (
               select jsonb_array_elements(public.records_json('orders', s, true)) x from unnest(subs) s) t), '[]'::jsonb));
    end if;

  elsif p_page = 'inventory' then
    if not public.has_menu('inventory') then raise exception 'No access to Inventory'; end if;
    res := res || jsonb_build_object('stockAdvices', public.stock_lines());
    masters := array['items', 'groupHeads', 'vendors', 'uoms', 'departments'];   -- departments: the app checks the user's department for the stock Edit / Update from PDF buttons

  elsif p_page = 'tat' then
    if not public.has_menu('tat') then raise exception 'No access to TAT Settings'; end if;
    res := res || jsonb_build_object('advices', coalesce((select jsonb_agg(x) from (
             select jsonb_array_elements(public.records_json('advices', s, false)) x from unnest(subs) s) t), '[]'::jsonb));

  elsif p_page like 'master:%' then
    m := substr(p_page, 8);
    if not public.has_menu(m) then raise exception 'No access to %', m; end if;
    masters := array['items', 'uoms', 'vendors', 'paymentTerms', 'groupHeads', 'departments'];
    -- only what the "still used?" checks need: parties and item lines – no stages, prices or people
    res := res || jsonb_build_object(
      'advices', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'type', data -> 'type', 'party', data -> 'party', 'items', public.lines_of(data)))
                           from public.app_records where collection = 'advices'), '[]'::jsonb),
      'orders', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'type', data -> 'type', 'party', data -> 'party',
                           'po', jsonb_build_object('supplier', data -> 'po' -> 'supplier'), 'items', public.lines_of(data)))
                          from public.app_records where collection = 'orders'), '[]'::jsonb),
      'userDir', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', data ->> 'name', 'dept', data ->> 'dept'))
                           from public.profiles where active), '[]'::jsonb));

  elsif p_page = 'profile' then
    masters := array['departments'];
    if public.is_admin() then   -- Activity of each user (Create User page)
      res := res || jsonb_build_object('advices', public.records_json('advices', null, false));
    end if;

  elsif p_page = 'permissions' then
    if not public.is_admin() then raise exception 'Only an admin can manage permissions'; end if;
    masters := array['departments'];

  else
    -- a Sales / Purchase page, checked against the permission of that same screen. 'advice' = the Loading / Unloading
    -- Advice screen (permission key 'inventory' – the page name 'inventory' is the Stock page above).
    k := case p_page when 'advice' then 'inventory' else p_page end;
    if p_sub not in ('sales', 'purchase') or (
      p_page = 'adjustment' and not (
        public.can_do(p_sub || '.adjustment', 'view')
        or (p_sub = 'sales' and (public.can_do('sales.billing', 'view') or public.can_do('sales.docverify', 'view')))
        or (p_sub = 'purchase' and public.can_do('purchase.grn', 'view'))
      )
    ) or (
      p_page <> 'adjustment' and not public.can_do(p_sub || '.' || k, 'view')
    ) then
      raise exception 'No access to this page';
    end if;
    money := p_page in ('billing', 'docverify', 'bilty', 'inventory', 'advice', 'order', 'orderapproval', 'indent', 'indentapproval', 'po', 'arrival', 'accounts');   -- arrival + accounts: the order's rate is shown there
    res := res || jsonb_build_object('advices', public.records_json('advices', p_sub, money));
    -- arrival (pick the order the truck comes for), billing / accounts (the order's ordered / dispatched / pending) also need the orders
    if p_page in ('order', 'orderapproval', 'indent', 'indentapproval', 'po', 'inventory', 'advice', 'arrival', 'billing', 'accounts') then
      res := res || jsonb_build_object('orders', public.records_json('orders', p_sub, money));
    end if;
    masters := case
      when p_page in ('order', 'orderapproval') and p_sub = 'purchase' then array['items', 'uoms', 'vendors', 'departments', 'paymentTerms']   -- uoms: the Unit dropdown of the item rows lists every unit of Master → UOM
      when p_page in ('order', 'orderapproval') then array['items', 'uoms', 'vendors', 'paymentTerms']
      when p_page in ('indent', 'indentapproval', 'po') then array['items', 'uoms', 'vendors', 'departments']
      when p_page in ('inventory', 'advice') then array['items', 'uoms', 'vendors', 'paymentTerms', 'departments']
      when p_page = 'arrival' then array['items', 'uoms', 'vendors']   -- Vehicle Arrival: transporters, parties and the units of the items
      else array['items'] end;   -- stage pages: the item picker of Loading / Unloading
    res := res || jsonb_build_object('pageV2', true);   -- tells the app this database knows the screen page names
  end if;

  foreach c in array masters loop
    res := res || jsonb_build_object(c, public.records_json(c));
  end loop;
  return res;
end $function$;

CREATE OR REPLACE FUNCTION public.check_record()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  t text := new.data ->> 'type';
  st_new text := coalesce(new.data ->> 'status', '');
  st_old text := case when tg_op = 'UPDATE' then coalesce(old.data ->> 'status', '') else null end;
  pre text;
  n int;
begin
  new.updated_at := now();
  -- running number for a new advice (SLS-0001 / PUR-0001) or order (SO/26/001 / IND/26/001); locked so two users never get the same
  if tg_op = 'INSERT' and new.collection in ('advices', 'orders') and coalesce(new.data ->> 'no', '') = ''
     and not exists (select 1 from public.app_records r where r.collection = new.collection and r.id = new.id) then
    perform pg_advisory_xact_lock(hashtext('no:' || new.collection || ':' || coalesce(t, '')));
    if new.collection = 'advices' then
      pre := case when t = 'purchase' then 'PUR-' else 'SLS-' end;
      select coalesce(max(case when data ->> 'no' ~ ('^' || pre || '\d+$') then substr(data ->> 'no', length(pre) + 1)::int end), 0) + 1 into n
      from public.app_records where collection = 'advices' and data ->> 'type' = t;
      new.data := new.data || jsonb_build_object('no', pre || lpad(n::text, 4, '0'));
    else
      pre := case when t = 'purchase' then 'IND/' else 'SO/' end || to_char(now(), 'YY') || '/';
      select coalesce(max(case when data ->> 'no' like pre || '%' and substr(data ->> 'no', length(pre) + 1) ~ '^\d+$'
                           then substr(data ->> 'no', length(pre) + 1)::int end), 0) + 1 into n
      from public.app_records where collection = 'orders';
      new.data := new.data || jsonb_build_object('no', pre || lpad(n::text, 3, '0'));
    end if;
  end if;
  if auth.uid() is null or public.is_admin() then return new; end if;   -- service role / admins
  -- An upsert of an existing row fires this INSERT trigger first; the real check runs in the UPDATE trigger that follows.
  if tg_op = 'INSERT' and exists (select 1 from public.app_records r where r.collection = new.collection and r.id = new.id) then
    return new;
  end if;

  if tg_op = 'UPDATE' and (old.data ->> 'type') is distinct from t then
    raise exception 'The Sales / Purchase type of a record cannot be changed';
  end if;

  if new.collection = 'advices' then
    if tg_op = 'INSERT' then
      -- a new truck: made by the Loading / Unloading Advice step, or recorded at the gate by Vehicle Arrival
      if not (public.can_do(t || '.inventory', 'create') or (new.data ? 'arrival' and public.can_do(t || '.arrival', 'action'))) then
        raise exception 'No permission to create a % advice', t;
      end if;
    elsif (old.data ->> 'stage') is distinct from (new.data ->> 'stage') then
      if public.module_at(old.data ->> 'stage', t) = 'adjustment' then
        if not (
          public.can_do(t || '.adjustment', 'action')
          or (t = 'sales' and (public.can_do('sales.billing', 'action') or public.can_do('sales.docverify', 'action')))
          or (t = 'purchase' and public.can_do('purchase.grn', 'action'))
        ) then
          raise exception 'No permission for the invoice quantity adjustment step';
        end if;
      elsif t = 'sales' and old.data ->> 'stage' = 'GATEPASS' then
        if not (
          public.can_do('sales.gatepass', 'action')
          or public.can_do('sales.billing', 'action')
          or public.can_do('sales.docverify', 'action')
        ) then
          raise exception 'No permission for the Gate Pass step';
        end if;
      elsif not public.can_do(t || '.' || public.module_at(old.data ->> 'stage', t), 'action') then
        raise exception 'No permission for the % step', public.module_at(old.data ->> 'stage', t);
      end if;
    end if;

  elsif new.collection = 'orders' then
    -- Orders: whoever may write an order (checked by merge_record / insert_record through can_write_record) may save it in any status
    -- – the app has no approval step any more, so a new order is saved as 'approved' / 'pending' / 'po' and must never be refused here.
    -- Only a Reject (and bringing a rejected order back) needs the verification permission.
    if (st_new = 'rejected' or st_old = 'rejected') and st_new is distinct from st_old then
      if t = 'sales' then
        if not public.can_do('sales.orderapproval', 'action') then raise exception 'No permission to reject / approve Sales Orders'; end if;
      elsif not (public.can_do('purchase.indentapproval', 'action') or public.can_do('purchase.orderapproval', 'action')) then
        raise exception 'No permission to reject / approve indents';
      end if;
    end if;
  end if;
  return new;
end $function$;


-- ── Inventory stock updates: Super Admin + the Accounts & Finance department ──
CREATE OR REPLACE FUNCTION public.is_stock_editor()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select public.is_active_user() and (
    exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'superadmin')
    or exists (select 1 from public.profiles p join public.app_records d on d.collection = 'departments' and d.id = p.data ->> 'dept'
               where p.id = auth.uid() and lower(d.data ->> 'name') like '%account%')
  )
$function$;

CREATE OR REPLACE FUNCTION public.can_write_record(p_collection text, p_data jsonb)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select public.is_active_user() and case
    when p_collection = 'advices' then public.can_sub(p_data ->> 'type', array['create', 'action'])
    when p_collection = 'orders' and p_data ->> 'type' = 'sales' then
      public.can_do('sales.order', 'create') or public.can_do('sales.orderapproval', 'action')
    when p_collection = 'orders' then
      public.can_do('purchase.indent', 'create') or public.can_do('purchase.order', 'create') or public.can_do('purchase.indentapproval', 'action') or public.can_do('purchase.po', 'action')
    when p_collection = 'items' then public.has_menu('products') or public.is_stock_editor()
    else public.has_menu(public.master_page(p_collection)) end
$function$;


-- ── Deleting an order / indent: the Admin, or a user with the Action permission on the Sales Order / Purchase Order screen ──
-- Advices stay Admin-only.
CREATE OR REPLACE FUNCTION public.delete_record(p_collection text, p_id text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare cur jsonb;
begin
  select data into cur from public.app_records where collection = p_collection and id = p_id;
  if cur is null then return; end if;
  if not (
    public.is_admin()
    or (p_collection not in ('advices', 'orders') and public.can_write_record(p_collection, cur))
    or (p_collection = 'orders' and cur ->> 'type' = 'sales' and public.can_do('sales.order', 'action'))
    or (p_collection = 'orders' and cur ->> 'type' = 'purchase' and (public.can_do('purchase.order', 'action') or public.can_do('purchase.indent', 'action')) and cur -> 'po' is null)
  ) then
    raise exception 'No permission to delete this record';
  end if;
  delete from public.app_records where collection = p_collection and id = p_id;
end $function$;


-- ── Sidebar badges: Gate In no longer counts trucks that still wait for their Loading / Unloading Advice (they count on the Advice page) ──
CREATE OR REPLACE FUNCTION public.sidebar_counts()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  res jsonb := '{}'::jsonb;
  s text;
  c jsonb;
  tat jsonb := (select value -> 'tat' from public.app_settings where key = 'settings');
  lim int;
begin
  if not public.is_active_user() then return res; end if;
  foreach s in array array['sales', 'purchase'] loop
    if not public.can_sub(s, array['view']) then continue; end if;
    select coalesce(jsonb_object_agg(m, n), '{}'::jsonb) into c from (
      select (case public.module_at(data ->> 'stage', s) when 'clearance' then 'gatepass' when 'docverify' then 'billing' else public.module_at(data ->> 'stage', s) end) m, count(*) n from public.app_records
      where collection = 'advices' and data ->> 'type' = s and data ->> 'stage' <> 'OUT'
        -- a truck that arrived but has no Loading / Unloading Advice yet is not waiting at Gate In (it waits on the Advice page)
        and not (data ->> 'stage' = 'CREATED' and data ? 'arrival' and coalesce(data ->> 'adviceDone', '') <> 'true')
      group by 1) x
    where m is not null;
    c := c || jsonb_build_object('inventory', (select count(*) from public.app_records where collection = 'advices' and data ->> 'type' = s
      and data ->> 'stage' = 'CREATED' and data ? 'arrival' and coalesce(data ->> 'adviceDone', '') <> 'true'));
    -- trucks that crossed the exit TAT while waiting at Gate-Out owe a re-weighment (Final Weighment page)
    lim := coalesce((tat -> s ->> 'exitMin')::int, 60);
    if lim > 0 then
      c := c || jsonb_build_object('weighout', coalesce((c ->> 'weighout')::int, 0) + (
        select count(*) from public.app_records where collection = 'advices' and data ->> 'type' = s and data ->> 'stage' = 'CLEARED'
          and now() - coalesce((data -> 'reweighs' -> -1 ->> 'time')::timestamptz, (data -> 'final' ->> 'time')::timestamptz) > make_interval(mins => lim))::int);
    end if;
    if s = 'sales' then
      c := c || jsonb_build_object('orderapproval', (select count(*) from public.app_records where collection = 'orders' and data ->> 'type' = 'sales' and data ->> 'status' = 'pending'));
    else
      c := c || jsonb_build_object(
        'indentapproval', (select count(*) from public.app_records where collection = 'orders' and data ->> 'type' = 'purchase'
                           and (data ->> 'status' = 'pending' or (data ? 'urgent' and coalesce(data -> 'urgent' -> 'review', 'null'::jsonb) = 'null'::jsonb))),
        'po', (select count(*) from public.app_records where collection = 'orders' and data ->> 'type' = 'purchase' and data ->> 'status' = 'approved'));
    end if;
    res := res || jsonb_build_object(s, c);
  end loop;
  return res;
end $function$;


-- Supplier-bill total (advices.billAmount) is money too: hidden on pages that do not see money
CREATE OR REPLACE FUNCTION public.strip_money(p_collection text, d jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case
    when p_collection = 'advices' then (d - 'rate' - 'freight' - 'billAmount')
      || case when d ? 'billing' then jsonb_build_object('billing',
           (d -> 'billing') - array['rate', 'basic', 'gauge', 'extra', 'freight', 'other', 'taxable', 'gstPct', 'gstAmt', 'total']) else '{}'::jsonb end
    when p_collection = 'orders' then d
      || jsonb_build_object('items', coalesce((select jsonb_agg(i - 'rate') from jsonb_array_elements(coalesce(d -> 'items', '[]'::jsonb)) i), '[]'::jsonb))
      || case when d ? 'po' then jsonb_build_object('po', (d -> 'po') - 'rate') else '{}'::jsonb end
    else d end
$function$;


-- ── Master → Size Difference: users with that menu may save it (it lives in the app settings, like TAT / Company Shifts) ──
CREATE OR REPLACE FUNCTION public.set_settings(p_value jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (public.has_menu('tat') or public.has_menu('sizeDiff')) then raise exception 'No permission to change settings'; end if;
  insert into public.app_settings (key, value) values ('settings', p_value)
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $function$;
