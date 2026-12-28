-- Optional page-loading optimization. Run after the existing page_data function.
-- The original RPC remains unchanged for older app versions and as a fallback.
-- Lists retain all records and fields; only inline image/PDF data is replaced by
-- a marker. The selected record is retrieved through page_advice on demand.

CREATE OR REPLACE FUNCTION public.mask_advice_media(p_value jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO public
AS $function$
DECLARE
  result jsonb;
  s text;
BEGIN
  CASE jsonb_typeof(p_value)
    WHEN 'string' THEN
      s := p_value #>> '{}';
      IF s ~ '^data:(image/[^;,]+|application/pdf);base64,' THEN
        RETURN to_jsonb('__PP_LAZY_MEDIA_V1__'::text);
      END IF;
      RETURN p_value;
    WHEN 'array' THEN
      SELECT coalesce(jsonb_agg(public.mask_advice_media(value) ORDER BY ord), '[]'::jsonb)
      INTO result FROM jsonb_array_elements(p_value) WITH ORDINALITY AS x(value, ord);
      RETURN result;
    WHEN 'object' THEN
      SELECT coalesce(jsonb_object_agg(key, public.mask_advice_media(value)), '{}'::jsonb)
      INTO result FROM jsonb_each(p_value);
      RETURN result;
    ELSE
      RETURN p_value;
  END CASE;
END
$function$;

CREATE OR REPLACE FUNCTION public.page_data_light(p_page text, p_sub text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  result jsonb := public.page_data(p_page, p_sub);
  advices jsonb;
BEGIN
  IF result ? 'advices' AND jsonb_typeof(result -> 'advices') = 'array' THEN
    SELECT coalesce(jsonb_agg(public.mask_advice_media(value) ORDER BY ord), '[]'::jsonb)
    INTO advices FROM jsonb_array_elements(result -> 'advices') WITH ORDINALITY AS x(value, ord);
    result := jsonb_set(result, '{advices}', advices);
  END IF;
  RETURN result;
END
$function$;

CREATE OR REPLACE FUNCTION public.page_advice(p_page text, p_sub text, p_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  page_result jsonb := public.page_data(p_page, p_sub);
  advice jsonb;
BEGIN
  SELECT value INTO advice
  FROM jsonb_array_elements(coalesce(page_result -> 'advices', '[]'::jsonb)) AS a(value)
  WHERE value ->> 'id' = p_id LIMIT 1;
  RETURN advice;
END
$function$;

REVOKE ALL ON FUNCTION public.mask_advice_media(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.page_data_light(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.page_advice(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.page_data_light(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.page_advice(text, text, text) TO authenticated;

-- Let the API discover the new RPCs immediately after this transaction commits.
NOTIFY pgrst, 'reload schema';
