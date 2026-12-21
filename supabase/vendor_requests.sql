-- New vendor request queue
--
-- Run this once in Supabase SQL Editor.  A user can keep working after typing
-- an unknown Sales / Purchase / Transport name; the authorized Billing / Accounts
-- user reviews the name on
-- Sales → Invoice & Document Verification or Purchase → Accounts & Finance,
-- where that user either adds it to Master → Vendors or dismisses it.

CREATE OR REPLACE FUNCTION public.create_vendor_request(p_type text, p_name text, p_source text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_name text := btrim(coalesce(p_name, ''));
  v_source text := lower(btrim(coalesce(p_source, '')));
  v_id text;
  v_data jsonb;
  v_by text;
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Not logged in';
  END IF;
  IF p_type IS NULL OR p_type NOT IN ('Sales', 'Purchase', 'Transport') THEN
    RAISE EXCEPTION 'Unknown vendor type';
  END IF;
  IF v_source NOT IN ('sales', 'purchase') THEN
    RAISE EXCEPTION 'Unknown vendor request source';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'Vendor name must be 2–100 characters';
  END IF;

  -- It was already made a master vendor: no queue item is needed.
  IF EXISTS (
    SELECT 1 FROM public.app_records
    WHERE collection = 'vendors'
      AND data ->> 'type' = p_type
      AND lower(btrim(coalesce(data ->> 'name', ''))) = lower(v_name)
  ) THEN
    RETURN jsonb_build_object('status', 'exists');
  END IF;

  -- Reuse an open request instead of making duplicate review rows.
  SELECT id, data INTO v_id, v_data
  FROM public.app_records
  WHERE collection = 'vendorRequests'
    AND data ->> 'status' = 'pending'
    AND data ->> 'type' = p_type
    AND coalesce(data ->> 'source', case data ->> 'type' when 'Sales' then 'sales' when 'Purchase' then 'purchase' else '' end) = v_source
    AND lower(btrim(coalesce(data ->> 'name', ''))) = lower(v_name)
  ORDER BY updated_at DESC
  LIMIT 1;
  IF FOUND THEN
    RETURN v_data || jsonb_build_object('id', v_id);
  END IF;

  SELECT data ->> 'name' INTO v_by FROM public.profiles WHERE id = auth.uid();
  v_id := 'vr-' || substr(md5(clock_timestamp()::text || random()::text || auth.uid()::text), 1, 20);
  v_data := jsonb_build_object(
    'type', p_type,
    'source', v_source,
    'name', v_name,
    'status', 'pending',
    'by', coalesce(v_by, ''),
    'time', now()
  );
  INSERT INTO public.app_records (collection, id, data) VALUES ('vendorRequests', v_id, v_data);
  RETURN v_data || jsonb_build_object('id', v_id);
END;
$function$;


CREATE OR REPLACE FUNCTION public.pending_vendor_requests(p_source text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_source text := lower(btrim(coalesce(p_source, '')));
BEGIN
  IF v_source NOT IN ('sales', 'purchase') THEN
    RAISE EXCEPTION 'Unknown vendor request source';
  END IF;
  IF (v_source = 'sales' AND NOT public.can_do('sales.billing', 'action'))
     OR (v_source = 'purchase' AND NOT public.can_do('purchase.accounts', 'action')) THEN
    RAISE EXCEPTION 'No permission to review vendor requests';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(r.data || jsonb_build_object('id', r.id) ORDER BY r.data ->> 'time', r.updated_at)
    FROM public.app_records r
    WHERE r.collection = 'vendorRequests' AND r.data ->> 'status' = 'pending'
      AND (
        coalesce(r.data ->> 'source', case r.data ->> 'type' when 'Sales' then 'sales' when 'Purchase' then 'purchase' else '' end) = v_source
        OR (r.data ->> 'type' = 'Transport' AND coalesce(r.data ->> 'source', '') = '')
      )
      -- A manager may have added it directly in Master → Vendors meanwhile.
      AND NOT EXISTS (
        SELECT 1 FROM public.app_records v
        WHERE v.collection = 'vendors'
          AND v.data ->> 'type' = r.data ->> 'type'
          AND lower(btrim(coalesce(v.data ->> 'name', ''))) = lower(btrim(coalesce(r.data ->> 'name', '')))
      )
  ), '[]'::jsonb);
END;
$function$;


CREATE OR REPLACE FUNCTION public.review_vendor_request(p_id text, p_approve boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_request public.app_records%ROWTYPE;
  v_type text;
  v_source text;
  v_name text;
  v_by text;
  v_vendor_id text;
  v_status text := CASE WHEN p_approve THEN 'approved' ELSE 'dismissed' END;
BEGIN
  SELECT * INTO v_request
  FROM public.app_records
  WHERE collection = 'vendorRequests' AND id = p_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vendor request not found';
  END IF;
  IF v_request.data ->> 'status' <> 'pending' THEN
    RETURN v_request.data || jsonb_build_object('id', v_request.id);
  END IF;

  v_type := v_request.data ->> 'type';
  v_source := coalesce(v_request.data ->> 'source', case v_type when 'Sales' then 'sales' when 'Purchase' then 'purchase' else '' end);
  IF (v_source = 'sales' AND NOT public.can_do('sales.billing', 'action'))
     OR (v_source = 'purchase' AND NOT public.can_do('purchase.accounts', 'action'))
     OR (v_source = '' AND NOT (public.can_do('sales.billing', 'action') OR public.can_do('purchase.accounts', 'action'))) THEN
    RAISE EXCEPTION 'No permission to review this vendor request';
  END IF;
  v_name := btrim(coalesce(v_request.data ->> 'name', ''));
  SELECT data ->> 'name' INTO v_by FROM public.profiles WHERE id = auth.uid();

  IF p_approve AND NOT EXISTS (
    SELECT 1 FROM public.app_records
    WHERE collection = 'vendors'
      AND data ->> 'type' = v_type
      AND lower(btrim(coalesce(data ->> 'name', ''))) = lower(v_name)
  ) THEN
    v_vendor_id := 'vn-' || substr(md5(clock_timestamp()::text || random()::text || p_id), 1, 20);
    INSERT INTO public.app_records (collection, id, data) VALUES (
      'vendors', v_vendor_id,
      jsonb_build_object(
        'type', v_type, 'name', v_name,
        'address', '', 'mobile', '', 'contactName', '', 'gst', '', 'email', '',
        'state', '', 'district', '', 'tds', 'No', 'contacts', '[]'::jsonb
      )
    );
  END IF;

  UPDATE public.app_records
  SET data = v_request.data || jsonb_build_object('status', v_status, 'reviewedBy', coalesce(v_by, ''), 'reviewedAt', now()),
      updated_at = now()
  WHERE collection = 'vendorRequests' AND id = p_id;

  RETURN v_request.data || jsonb_build_object('id', p_id, 'status', v_status);
END;
$function$;
