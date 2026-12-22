-- Production Planning / Mill Plan
--
-- Run this in Supabase SQL Editor after the normal schema.  The Mill Plan page
-- has its own permission (Profile -> Permissions -> Sidebar Menu -> Production Planning)
-- and may only update the `production` part of Settings.

CREATE OR REPLACE FUNCTION public.production_planning_data()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- `millPlan` keeps access working for users who were granted the early menu name.
  IF NOT (public.has_menu('productionPlanning') OR public.has_menu('millPlan')) THEN
    RAISE EXCEPTION 'No permission to open Mill Plan';
  END IF;

  RETURN jsonb_build_object(
    -- A Mill Plan user needs item names / sizes only. Keep selling rates and
    -- other master fields out of this production-only response.
    'items', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', r.id,
        'name', r.data -> 'name',
        'size', r.data -> 'size',
        'grade', r.data -> 'grade',
        'uom', r.data -> 'uom',
        'use', r.data -> 'use',
        'kind', r.data -> 'kind',
        'active', coalesce(r.data -> 'active', 'true'::jsonb)
      ) ORDER BY r.data ->> 'name', r.data ->> 'size')
      FROM public.app_records r
      WHERE r.collection = 'items' AND coalesce((r.data ->> 'active')::boolean, true)
    ), '[]'::jsonb),
    -- Only the stock fields required for raw-material / finished-goods balances;
    -- no party, rate or invoice data is exposed to the Mill Plan screen.
    'stockAdvices', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'type', r.data -> 'type', 'stage', r.data -> 'stage',
        'grn', case when r.data ? 'grn' then jsonb_build_object('quality', r.data -> 'grn' -> 'quality') end,
        'arrivalRejected', r.data -> 'arrivalRejected',
        'items', (
          SELECT coalesce(jsonb_agg(jsonb_build_object(
            'desc', i -> 'desc', 'size', i -> 'size', 'grade', i -> 'grade',
            'planQty', i -> 'planQty', 'loadQty', i -> 'loadQty'
          )), '[]'::jsonb)
          FROM jsonb_array_elements(coalesce(r.data -> 'items', '[]'::jsonb)) i
        )
      ))
      FROM public.app_records r WHERE r.collection = 'advices'
    ), '[]'::jsonb)
  );
END;
$function$;


CREATE OR REPLACE FUNCTION public.save_production_plan(p_value jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_settings jsonb;
BEGIN
  IF NOT (public.has_menu('productionPlanning') OR public.has_menu('millPlan')) THEN
    RAISE EXCEPTION 'No permission to update Mill Plan';
  END IF;
  IF jsonb_typeof(p_value) <> 'object' THEN
    RAISE EXCEPTION 'Mill Plan data must be an object';
  END IF;

  SELECT value INTO v_settings FROM public.app_settings WHERE key = 'settings' FOR UPDATE;
  v_settings := coalesce(v_settings, '{}'::jsonb) || jsonb_build_object('production', p_value);
  INSERT INTO public.app_settings (key, value) VALUES ('settings', v_settings)
  ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now();
END;
$function$;
