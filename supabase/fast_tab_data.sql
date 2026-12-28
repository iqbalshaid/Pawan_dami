-- Additive optimization for Vehicle Arrival tabs and individual attachments.
-- Run after fast_page_data.sql; existing RPCs remain available to older clients.

CREATE OR REPLACE FUNCTION public.jsonb_js_truthy(p_value jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO public
AS $function$
  SELECT CASE jsonb_typeof(p_value)
    WHEN 'null' THEN false
    WHEN 'boolean' THEN p_value = 'true'::jsonb
    WHEN 'number' THEN (p_value #>> '{}')::numeric <> 0
    WHEN 'string' THEN length(p_value #>> '{}') > 0
    WHEN 'object' THEN true
    WHEN 'array' THEN true
    ELSE false
  END
$function$;

CREATE OR REPLACE FUNCTION public.arrival_tab_data(p_sub text, p_tab text DEFAULT 'arrived')
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  result jsonb;
  counts jsonb;
  selected jsonb;
BEGIN
  IF p_sub IS NULL OR p_sub NOT IN ('sales', 'purchase') OR p_tab IS NULL OR p_tab NOT IN ('arrived', 'history', 'rejected') THEN
    RAISE EXCEPTION 'Invalid arrival tab';
  END IF;
  -- page_data performs the existing page, role and money checks.
  result := public.page_data('arrival', p_sub);
  WITH rows AS (
    SELECT value, ord,
      public.jsonb_js_truthy(value -> 'arrivalRejected') AS rejected,
      public.jsonb_js_truthy(value -> 'adviceDone') AS done
    FROM jsonb_array_elements(coalesce(result -> 'advices', '[]'::jsonb)) WITH ORDINALITY AS a(value, ord)
    WHERE public.jsonb_js_truthy(value -> 'arrival')
  )
  SELECT jsonb_build_object(
      'arrived', count(*) FILTER (WHERE NOT rejected AND NOT done),
      'history', count(*) FILTER (WHERE NOT rejected AND done),
      'rejected', count(*) FILTER (WHERE rejected)
    ),
    coalesce(jsonb_agg(public.mask_advice_media(value) ORDER BY ord) FILTER (WHERE
      CASE p_tab WHEN 'arrived' THEN NOT rejected AND NOT done
                 WHEN 'history' THEN NOT rejected AND done
                 ELSE rejected END), '[]'::jsonb)
  INTO counts, selected FROM rows;
  RETURN jsonb_set(result, '{advices}', selected) || jsonb_build_object('arrivalTabCounts', counts, 'arrivalTab', p_tab);
END
$function$;

-- Sidebar badges need a few flags and order statuses, not full page payloads.
-- page_data still makes the same page-level authorization decision.
CREATE OR REPLACE FUNCTION public.page_badge_data(p_page text, p_sub text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  source jsonb;
  advices jsonb;
  orders jsonb;
BEGIN
  IF p_page IS NULL OR p_page NOT IN ('po', 'order', 'grn', 'advice', 'accounts') OR p_sub IS NULL OR p_sub NOT IN ('sales', 'purchase') THEN
    RAISE EXCEPTION 'Invalid badge page';
  END IF;
  source := public.page_data(p_page, p_sub);
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'type', value -> 'type', 'stage', value -> 'stage',
    'arrival', public.jsonb_js_truthy(value -> 'arrival'),
    'adviceDone', public.jsonb_js_truthy(value -> 'adviceDone'),
    'arrivalRejected', public.jsonb_js_truthy(value -> 'arrivalRejected'),
    'grn', public.jsonb_js_truthy(value -> 'grn'),
    'accounts', public.jsonb_js_truthy(value -> 'accounts')
  )), '[]'::jsonb) INTO advices
  FROM jsonb_array_elements(coalesce(source -> 'advices', '[]'::jsonb));
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'type', value -> 'type', 'vendor', public.jsonb_js_truthy(value -> 'vendor'), 'status', value -> 'status',
    'rejection', public.jsonb_js_truthy(value -> 'rejection'),
    'verified', public.jsonb_js_truthy(value -> 'verified'),
    'po', CASE WHEN public.jsonb_js_truthy(value -> 'po')
      THEN jsonb_build_object('sentAt', public.jsonb_js_truthy(value -> 'po' -> 'sentAt')) ELSE 'null'::jsonb END
  )), '[]'::jsonb) INTO orders
  FROM jsonb_array_elements(coalesce(source -> 'orders', '[]'::jsonb));
  RETURN jsonb_build_object('advices', advices, 'orders', orders);
END
$function$;

CREATE OR REPLACE FUNCTION public.page_advice_media(p_page text, p_sub text, p_id text, p_path text[])
RETURNS text
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  advice jsonb;
  value text;
BEGIN
  IF p_id IS NULL OR p_path IS NULL OR cardinality(p_path) NOT BETWEEN 1 AND 8 THEN
    RAISE EXCEPTION 'Invalid attachment path';
  END IF;
  -- The detail RPC delegates to the same page permission and money checks.
  advice := public.page_advice(p_page, p_sub, p_id);
  value := advice #>> p_path;
  IF value IS NULL OR value !~ '^data:(image/[^;,]+|application/pdf);base64,' THEN
    RETURN NULL;
  END IF;
  RETURN value;
END
$function$;

-- Check the visible parent section has not changed before returning media.
-- This avoids showing an attachment from a different array entry after a
-- concurrent edit/reorder (e.g. re-weighments or gate-pass photos).
CREATE OR REPLACE FUNCTION public.page_advice_media_checked(
  p_page text, p_sub text, p_id text, p_path text[], p_guard_path text[], p_guard jsonb
)
RETURNS text
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  advice jsonb;
  value text;
BEGIN
  IF p_id IS NULL OR p_path IS NULL OR cardinality(p_path) NOT BETWEEN 2 AND 8
     OR p_guard_path IS NULL OR cardinality(p_guard_path) NOT BETWEEN 1 AND 7
     OR cardinality(p_guard_path) >= cardinality(p_path)
     OR p_path[1:cardinality(p_guard_path)] IS DISTINCT FROM p_guard_path
     OR p_guard IS NULL THEN
    RAISE EXCEPTION 'Invalid attachment path';
  END IF;
  advice := public.page_advice(p_page, p_sub, p_id);
  IF public.mask_advice_media(advice #> p_guard_path) IS DISTINCT FROM p_guard THEN
    RAISE EXCEPTION 'This record changed. Refresh the page before opening the attachment.';
  END IF;
  value := advice #>> p_path;
  IF value IS NULL OR value !~ '^data:(image/[^;,]+|application/pdf);base64,' THEN RETURN NULL; END IF;
  RETURN value;
END
$function$;

REVOKE ALL ON FUNCTION public.jsonb_js_truthy(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.arrival_tab_data(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.page_badge_data(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.page_advice_media(text, text, text, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.page_advice_media_checked(text, text, text, text[], text[], jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.arrival_tab_data(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.page_badge_data(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.page_advice_media(text, text, text, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.page_advice_media_checked(text, text, text, text[], text[], jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
