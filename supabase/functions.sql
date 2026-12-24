-- Backup of the database functions of the live Supabase project (public schema), taken on 2026-12-08 with:
--   select string_agg(pg_get_functiondef(p.oid), E'\n\n' order by p.proname)
--   from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f';
-- Read-only reference: the live database is the source of truth. Changes are made with separate scripts
-- (e.g. supabase/fix_arrival_access.sql) run once in the Supabase SQL Editor.

CREATE OR REPLACE FUNCTION public.can_do(p_key text, p_action text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select public.is_admin()
    or exists (select 1 from public.profiles where id = auth.uid() and active and (perms -> p_key) ? p_action)
    or exists (select 1 from public.profiles o where o.active and o.id <> auth.uid()
               and (o.alt -> p_key) ? auth.uid()::text and (o.perms -> p_key) ? p_action)
$function$;


CREATE OR REPLACE FUNCTION public.can_read_record(p_collection text, p_data jsonb)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select public.is_active_user() and case
    when p_collection in ('advices', 'orders') then public.can_sub(p_data ->> 'type', array['view'])
    else true end
$function$;


CREATE OR REPLACE FUNCTION public.can_sub(p_sub text, p_actions text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select public.is_admin()
    or exists (select 1 from public.profiles p, jsonb_each(p.perms) e
               where p.id = auth.uid() and p.active and e.key like p_sub || '.%'
                 and exists (select 1 from jsonb_array_elements_text(e.value) a where a = any (p_actions)))
    or exists (select 1 from public.profiles o, jsonb_each(o.alt) al
               where o.active and o.id <> auth.uid() and al.key like p_sub || '.%' and al.value ? auth.uid()::text
                 and exists (select 1 from jsonb_array_elements_text(coalesce(o.perms -> al.key, '[]'::jsonb)) a where a = any (p_actions)))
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
      public.can_do('purchase.indent', 'create') or public.can_do('purchase.indentapproval', 'action') or public.can_do('purchase.po', 'action')
    else public.has_menu(public.master_page(p_collection)) end
$function$;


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
      if not public.can_do(t || '.inventory', 'create') then raise exception 'No permission to create a % advice', t; end if;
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
    if t = 'sales' then
      if tg_op = 'INSERT' then
        if not public.can_do('sales.order', 'create') or st_new <> 'pending' then raise exception 'No permission to create this Sales Order'; end if;
      elsif st_new is distinct from st_old then
        if st_new = 'pending' and not public.can_do('sales.order', 'create') then raise exception 'No permission to edit this Sales Order'; end if;
        if st_new in ('approved', 'rejected') and not public.can_do('sales.orderapproval', 'action') then raise exception 'No permission to approve Sales Orders'; end if;
      end if;
    else
      if tg_op = 'INSERT' or st_new is distinct from st_old then
        if st_new = 'pending' and not public.can_do('purchase.indent', 'create') then raise exception 'No permission to raise / edit indents'; end if;
        if st_new = 'approved' and new.data ? 'urgent' then          -- urgent: approval skipped by the Purchase Incharge
          if not public.can_do('purchase.indent', 'action') then raise exception 'No permission for an urgent indent without approval'; end if;
        elsif st_new in ('approved', 'rejected') and not public.can_do('purchase.indentapproval', 'action') then
          raise exception 'No permission to approve indents';
        end if;
        if st_new = 'po' and not public.can_do('purchase.po', 'action') then raise exception 'No permission to create a PO'; end if;
      end if;
      -- Owner / Admin review of an urgent indent
      if tg_op = 'UPDATE' and (new.data -> 'urgent' -> 'review') is distinct from (old.data -> 'urgent' -> 'review')
         and not public.can_do('purchase.indentapproval', 'action') then
        raise exception 'No permission to review urgent indents';
      end if;
    end if;
  end if;
  return new;
end $function$;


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
  if not (public.is_admin() or (p_collection not in ('advices', 'orders') and public.can_write_record(p_collection, cur))) then
    raise exception 'No permission to delete this record';
  end if;
  delete from public.app_records where collection = p_collection and id = p_id;
end $function$;


CREATE OR REPLACE FUNCTION public.has_menu(p_key text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- not set yet → Dashboard and Inventory are on, Master pages off (same as MENU_PAGES in src/data.js)
  select coalesce(public.is_admin() or (
    select case when perms ? ('menu.' || p_key) then (perms -> ('menu.' || p_key)) ? 'view'
                else p_key in ('dashboard', 'inventory') end
    from public.profiles where id = auth.uid() and active), false)
$function$;


CREATE OR REPLACE FUNCTION public.incharges(p_key text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when public.is_active_user() then coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.data ->> 'name') order by p.data ->> 'name')
    from public.profiles p
    where p.active and (p.role in ('superadmin', 'admin') or (p.perms -> p_key) ? 'action'
      or exists (select 1 from public.profiles o where o.active and o.id <> p.id and (o.alt -> p_key) ? p.id::text and (o.perms -> p_key) ? 'action'))
  ), '[]'::jsonb) else '[]'::jsonb end
$function$;


CREATE OR REPLACE FUNCTION public.insert_record(p_collection text, p_id text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb;
begin
  if p_collection not in ('advices', 'orders', 'items', 'uoms', 'vendors', 'paymentTerms', 'groupHeads', 'departments') then
    raise exception 'Unknown collection %', p_collection;
  end if;
  if not public.can_write_record(p_collection, p_data) then raise exception 'No permission to add this record'; end if;
  insert into public.app_records (collection, id, data) values (p_collection, p_id, p_data - 'id') returning data into r;
  return jsonb_build_object('id', p_id, 'no', r ->> 'no');
end $function$;


CREATE OR REPLACE FUNCTION public.is_active_user()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (select 1 from public.profiles where id = auth.uid() and active)
$function$;


CREATE OR REPLACE FUNCTION public.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(public.my_role() in ('superadmin', 'admin'), false)
$function$;


CREATE OR REPLACE FUNCTION public.lines_of(d jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select coalesce((select jsonb_agg(jsonb_build_object('desc', i -> 'desc', 'size', i -> 'size', 'grade', i -> 'grade'))
                   from jsonb_array_elements(coalesce(d -> 'items', '[]'::jsonb)) i), '[]'::jsonb)
$function$;


CREATE OR REPLACE FUNCTION public.log_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into public.change_log (source) values (tg_table_name);
  if random() < 0.02 then delete from public.change_log where at < now() - interval '1 day'; end if;
  return null;
end $function$;


CREATE OR REPLACE FUNCTION public.login_check(p_login text)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select a.locked_until from public.login_attempts a
  where a.user_id = public.login_user_id(p_login) and a.locked_until > now()
$function$;


CREATE OR REPLACE FUNCTION public.login_email(p_username text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select u.email from public.profiles p join auth.users u on u.id = p.id
  where lower(p.username) = lower(trim(p_username)) and p.active
$function$;


CREATE OR REPLACE FUNCTION public.login_failed(p_login text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  uid uuid := public.login_user_id(p_login);
  r public.login_attempts;
begin
  if uid is null then return null; end if;
  insert into public.login_attempts as a (user_id, fails, last_fail) values (uid, 1, now())
  on conflict (user_id) do update set
    -- start again if the last mistake was over 15 minutes ago or an old lock has run out
    fails = case when a.last_fail < now() - interval '15 minutes'
                   or (a.locked_until is not null and a.locked_until <= now()) then 1
                 else a.fails + 1 end,
    locked_until = case when a.locked_until <= now() then null else a.locked_until end,
    last_fail = now()
  returning * into r;
  if r.fails >= 4 then
    update public.login_attempts set locked_until = now() + interval '15 minutes', fails = 0
    where user_id = uid returning * into r;
    update auth.users set banned_until = r.locked_until where id = uid;
    return jsonb_build_object('fails', 4, 'left', 0, 'locked_until', r.locked_until);
  end if;
  return jsonb_build_object('fails', r.fails, 'left', 4 - r.fails, 'locked_until', null);
end $function$;


CREATE OR REPLACE FUNCTION public.login_succeeded()
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  delete from public.login_attempts where user_id = auth.uid()
$function$;


CREATE OR REPLACE FUNCTION public.login_user_id(p_login text)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select coalesce(
    (select p.id from public.profiles p where lower(p.username) = lower(trim(p_login))),
    (select u.id from auth.users u where lower(u.email) = lower(trim(p_login)))
  )
$function$;


CREATE OR REPLACE FUNCTION public.master_page(p_collection text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_collection
    when 'items' then 'products' when 'groupHeads' then 'products' when 'uoms' then 'uom'
    when 'vendors' then 'vendors' when 'paymentTerms' then 'paymentTerms' when 'departments' then 'departments' end
$function$;


CREATE OR REPLACE FUNCTION public.merge_record(p_collection text, p_id text, p_patch jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare cur jsonb; nxt jsonb;
begin
  select data into cur from public.app_records where collection = p_collection and id = p_id for update;
  if cur is null then raise exception 'Record not found'; end if;
  if not (public.can_read_record(p_collection, cur) and public.can_write_record(p_collection, cur)) then
    raise exception 'No permission to change this record';
  end if;
  nxt := (cur || (p_patch - 'id')) - array(select key from jsonb_each(p_patch) where value = 'null'::jsonb);
  if not public.can_write_record(p_collection, nxt) then raise exception 'No permission to change this record'; end if;
  update public.app_records set data = nxt where collection = p_collection and id = p_id;   -- check_record runs here
end $function$;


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


CREATE OR REPLACE FUNCTION public.my_access()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_object_agg(k, acts), '{}'::jsonb) from (
    select k, jsonb_agg(distinct a) acts from (
      select e.key k, a from public.profiles p, jsonb_each(p.perms) e, jsonb_array_elements_text(e.value) a
      where p.id = auth.uid() and p.active
      union
      select al.key, a from public.profiles o, jsonb_each(o.alt) al, jsonb_array_elements_text(coalesce(o.perms -> al.key, '[]'::jsonb)) a
      where o.active and o.id <> auth.uid() and al.value ? auth.uid()::text
    ) x group by k
  ) y
$function$;


CREATE OR REPLACE FUNCTION public.my_role()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select role from public.profiles where id = auth.uid() and active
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
begin
  if not public.is_active_user() then raise exception 'Not logged in'; end if;
  res := jsonb_build_object('settings', coalesce((select value from public.app_settings where key = 'settings'), '{}'::jsonb));

  if p_page = 'dashboard' then
    if not public.has_menu('dashboard') then raise exception 'No access to Dashboard'; end if;
    res := res || jsonb_build_object('advices', coalesce((select jsonb_agg(x) from (
             select jsonb_array_elements(public.records_json('advices', s, false)) x from unnest(subs) s) t), '[]'::jsonb));

  elsif p_page = 'inventory' then
    if not public.has_menu('inventory') then raise exception 'No access to Inventory'; end if;
    res := res || jsonb_build_object('stockAdvices', public.stock_lines());
    masters := array['items', 'groupHeads', 'vendors', 'uoms'];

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
    -- a Sales / Purchase page
    if p_sub not in ('sales', 'purchase') or (
      p_page = 'adjustment' and not (
        public.can_do(p_sub || '.adjustment', 'view')
        or (p_sub = 'sales' and (public.can_do('sales.billing', 'view') or public.can_do('sales.docverify', 'view')))
        or (p_sub = 'purchase' and public.can_do('purchase.grn', 'view'))
      )
    ) or (
      p_page <> 'adjustment' and not public.can_do(p_sub || '.' || p_page, 'view')
    ) then
      raise exception 'No access to this page';
    end if;
    money := p_page in ('billing', 'docverify', 'bilty', 'inventory', 'order', 'orderapproval', 'indent', 'indentapproval', 'po', 'arrival', 'accounts');
    res := res || jsonb_build_object('advices', public.records_json('advices', p_sub, money));
    if p_page in ('order', 'orderapproval', 'indent', 'indentapproval', 'po', 'inventory', 'arrival', 'billing', 'accounts') then
      res := res || jsonb_build_object('orders', public.records_json('orders', p_sub, money));
    end if;
    masters := case
      when p_page in ('order', 'orderapproval') then array['items', 'uoms', 'vendors', 'paymentTerms']
      when p_page in ('indent', 'indentapproval', 'po') then array['items', 'uoms', 'vendors', 'departments']
      when p_page = 'inventory' then array['items', 'uoms', 'vendors']
      else array['items'] end;   -- stage pages: the item picker of Loading / Unloading
  end if;

  foreach c in array masters loop
    res := res || jsonb_build_object(c, public.records_json(c));
  end loop;
  return res;
end $function$;


CREATE OR REPLACE FUNCTION public.protect_profile()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  new.updated_at := now();
  if auth.uid() is null then return new; end if;            -- service role (Edge Function / setup script)
  if not public.is_admin() then                              -- a User editing their own row
    new.role := old.role; new.active := old.active; new.username := old.username;
    new.perms := old.perms; new.alt := old.alt;
  elsif public.my_role() = 'admin' then
    if old.id = auth.uid() then                              -- an Admin cannot raise or disable themselves
      new.role := old.role; new.active := old.active;
    elsif old.role <> 'user' or new.role <> 'user' then
      raise exception 'An Admin can only change Users';
    end if;
  end if;
  return new;
end $function$;


CREATE OR REPLACE FUNCTION public.records_json(p_collection text, p_type text DEFAULT NULL::text, p_money boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg((case when p_money then data else public.strip_money(p_collection, data) end) || jsonb_build_object('id', id)
                  order by data ->> 'date' desc nulls last, updated_at desc), '[]'::jsonb)
  from public.app_records where collection = p_collection and (p_type is null or data ->> 'type' = p_type)
$function$;


CREATE OR REPLACE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$;


CREATE OR REPLACE FUNCTION public.set_settings(p_value jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.has_menu('tat') then raise exception 'No permission to change settings'; end if;
  insert into public.app_settings (key, value) values ('settings', p_value)
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $function$;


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
      where collection = 'advices' and data ->> 'type' = s and data ->> 'stage' <> 'OUT' group by 1) x
    where m is not null;
    -- Gate In badge = trucks the Gate In page really lists: advice made (or a truck without an arrival record). A truck that has
    -- arrived but has no advice yet waits at Loading / Unloading Advice, not at Gate In.
    c := c || jsonb_build_object('gatein', (
      select count(*) from public.app_records
      where collection = 'advices' and data ->> 'type' = s and data ->> 'stage' = 'CREATED'
        and (not (data ? 'arrival') or coalesce(data ->> 'adviceDone', 'false') = 'true')));
    -- trucks that crossed the exit TAT while waiting at Gate-Out owe a re-weighment (Final Weighment page)
    lim := coalesce((tat -> s ->> 'exitMin')::int, 60);
    if lim > 0 then
      c := c || jsonb_build_object('weighout', coalesce((c ->> 'weighout')::int, 0) + (
        select count(*) from public.app_records where collection = 'advices' and data ->> 'type' = s and data ->> 'stage' = 'CLEARED'
          and now() - coalesce((data -> 'reweighs' -> -1 ->> 'time')::timestamptz, (data -> 'final' ->> 'time')::timestamptz) > make_interval(mins => lim))::int);
    end if;
    -- Invoice & Document Verification (sales) / Accounts & Finance (purchase) badge = only the estimates still pending
    if s = 'sales' then
      c := c || jsonb_build_object('billing', (
        select count(*) from public.app_records
        where collection = 'advices' and data ->> 'type' = 'sales' and data ->> 'stage' = 'FINAL_DONE'
          and not (data ? 'estimate') and not (data ? 'billing')));
    else
      c := c || jsonb_build_object('accounts', (
        select count(*) from public.app_records
        where collection = 'advices' and data ->> 'type' = 'purchase' and data ->> 'stage' in ('CLEARED', 'OUT')
          and data ? 'grn' and not (data ? 'estimate') and not (coalesce(data -> 'accounts', '{}'::jsonb) ? 'estimate') and not (data ? 'accounts')));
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


CREATE OR REPLACE FUNCTION public.stock_lines()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when public.has_menu('inventory') or public.has_menu('products') then
    coalesce(jsonb_agg(jsonb_build_object(
      'type', data -> 'type', 'stage', data -> 'stage',
      'grn', case when data ? 'grn' then jsonb_build_object('quality', data -> 'grn' -> 'quality') end,
      'items', (select coalesce(jsonb_agg(jsonb_build_object('desc', i -> 'desc', 'size', i -> 'size', 'grade', i -> 'grade',
                  'planQty', i -> 'planQty', 'loadQty', i -> 'loadQty')), '[]'::jsonb)
                from jsonb_array_elements(coalesce(data -> 'items', '[]'::jsonb)) i)
    )), '[]'::jsonb)
  else '[]'::jsonb end
  from public.app_records where collection = 'advices'
$function$;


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
