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
