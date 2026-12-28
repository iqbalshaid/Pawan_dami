-- Run with psql against a test database (or in a transaction that is rolled back).
-- Reads records for comparison but prints no application data.
\set ON_ERROR_STOP 1
BEGIN;
\ir ../supabase/fast_tab_data.sql

DO $test$
DECLARE
  uid uuid;
  scenario record;
  original jsonb;
  compact jsonb;
  expected jsonb;
  left_row jsonb;
  right_row jsonb;
  i integer;
  photo_record jsonb;
  mismatch_rejected boolean := false;
BEGIN
  SELECT id INTO uid FROM public.profiles WHERE active AND role = 'superadmin' LIMIT 1;
  IF uid IS NULL THEN RAISE EXCEPTION 'No active superadmin available for verification'; END IF;
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);

  FOR scenario IN SELECT * FROM (VALUES
    ('po', 'purchase'), ('order', 'sales'), ('grn', 'purchase'),
    ('advice', 'sales'), ('advice', 'purchase'), ('accounts', 'purchase')
  ) AS x(page, sub) LOOP
    original := public.page_data(scenario.page, scenario.sub);
    compact := public.page_badge_data(scenario.page, scenario.sub);
    IF jsonb_array_length(coalesce(original -> 'advices', '[]'::jsonb)) <> jsonb_array_length(compact -> 'advices')
       OR jsonb_array_length(coalesce(original -> 'orders', '[]'::jsonb)) <> jsonb_array_length(compact -> 'orders') THEN
      RAISE EXCEPTION 'Badge row count mismatch for %/%', scenario.page, scenario.sub;
    END IF;
    FOR i IN 0..jsonb_array_length(compact -> 'advices') - 1 LOOP
      left_row := original -> 'advices' -> i;
      right_row := compact -> 'advices' -> i;
      IF left_row -> 'type' IS DISTINCT FROM right_row -> 'type'
         OR left_row -> 'stage' IS DISTINCT FROM right_row -> 'stage'
         OR public.jsonb_js_truthy(left_row -> 'arrival') IS DISTINCT FROM public.jsonb_js_truthy(right_row -> 'arrival')
         OR public.jsonb_js_truthy(left_row -> 'adviceDone') IS DISTINCT FROM public.jsonb_js_truthy(right_row -> 'adviceDone')
         OR public.jsonb_js_truthy(left_row -> 'arrivalRejected') IS DISTINCT FROM public.jsonb_js_truthy(right_row -> 'arrivalRejected')
         OR public.jsonb_js_truthy(left_row -> 'grn') IS DISTINCT FROM public.jsonb_js_truthy(right_row -> 'grn')
         OR public.jsonb_js_truthy(left_row -> 'accounts') IS DISTINCT FROM public.jsonb_js_truthy(right_row -> 'accounts') THEN
        RAISE EXCEPTION 'Badge advice mismatch for %/%', scenario.page, scenario.sub;
      END IF;
    END LOOP;
    FOR i IN 0..jsonb_array_length(compact -> 'orders') - 1 LOOP
      left_row := original -> 'orders' -> i;
      right_row := compact -> 'orders' -> i;
      IF left_row -> 'type' IS DISTINCT FROM right_row -> 'type'
         OR left_row -> 'status' IS DISTINCT FROM right_row -> 'status'
         OR public.jsonb_js_truthy(left_row -> 'vendor') IS DISTINCT FROM public.jsonb_js_truthy(right_row -> 'vendor')
         OR public.jsonb_js_truthy(left_row -> 'po') IS DISTINCT FROM public.jsonb_js_truthy(right_row -> 'po')
         OR public.jsonb_js_truthy(left_row -> 'po' -> 'sentAt') IS DISTINCT FROM public.jsonb_js_truthy(right_row -> 'po' -> 'sentAt')
         OR public.jsonb_js_truthy(left_row -> 'rejection') IS DISTINCT FROM public.jsonb_js_truthy(right_row -> 'rejection')
         OR public.jsonb_js_truthy(left_row -> 'verified') IS DISTINCT FROM public.jsonb_js_truthy(right_row -> 'verified') THEN
        RAISE EXCEPTION 'Badge order mismatch for %/%', scenario.page, scenario.sub;
      END IF;
    END LOOP;
  END LOOP;

  FOR scenario IN SELECT * FROM (VALUES
    ('sales','arrived'), ('sales','history'), ('sales','rejected'),
    ('purchase','arrived'), ('purchase','history'), ('purchase','rejected')
  ) AS x(sub, tab) LOOP
    original := public.page_data('arrival', scenario.sub);
    compact := public.arrival_tab_data(scenario.sub, scenario.tab);
    SELECT coalesce(jsonb_agg(public.mask_advice_media(value) ORDER BY ord), '[]'::jsonb)
    INTO expected FROM jsonb_array_elements(original -> 'advices') WITH ORDINALITY AS a(value, ord)
    WHERE public.jsonb_js_truthy(value -> 'arrival') AND CASE scenario.tab
      WHEN 'arrived' THEN NOT public.jsonb_js_truthy(value -> 'arrivalRejected') AND NOT public.jsonb_js_truthy(value -> 'adviceDone')
      WHEN 'history' THEN NOT public.jsonb_js_truthy(value -> 'arrivalRejected') AND public.jsonb_js_truthy(value -> 'adviceDone')
      ELSE public.jsonb_js_truthy(value -> 'arrivalRejected') END;
    IF expected IS DISTINCT FROM compact -> 'advices'
       OR jsonb_array_length(expected) <> (compact -> 'arrivalTabCounts' ->> scenario.tab)::integer
       OR (original - 'advices') IS DISTINCT FROM (compact - 'advices' - 'arrivalTabCounts' - 'arrivalTab') THEN
      RAISE EXCEPTION 'Arrival tab mismatch for %/%', scenario.sub, scenario.tab;
    END IF;
  END LOOP;

  original := public.page_data('gatein', 'sales');
  SELECT value INTO photo_record FROM jsonb_array_elements(original -> 'advices')
  WHERE value -> 'tare' ->> 'photo' LIKE 'data:image/%' LIMIT 1;
  IF photo_record IS NOT NULL AND public.page_advice_media('gatein', 'sales', photo_record ->> 'id', ARRAY['tare', 'photo'])
       IS DISTINCT FROM photo_record -> 'tare' ->> 'photo' THEN
    RAISE EXCEPTION 'Selected photo mismatch';
  END IF;
  IF photo_record IS NOT NULL THEN
    IF public.page_advice_media_checked('gatein', 'sales', photo_record ->> 'id', ARRAY['tare', 'photo'], ARRAY['tare'], public.mask_advice_media(photo_record -> 'tare'))
       IS DISTINCT FROM photo_record -> 'tare' ->> 'photo' THEN
      RAISE EXCEPTION 'Guarded selected photo mismatch';
    END IF;
    BEGIN
      PERFORM public.page_advice_media_checked('gatein', 'sales', photo_record ->> 'id', ARRAY['tare', 'photo'], ARRAY['tare'], '{}'::jsonb);
    EXCEPTION WHEN OTHERS THEN mismatch_rejected := true;
    END;
    IF NOT mismatch_rejected THEN RAISE EXCEPTION 'Changed photo parent was accepted'; END IF;
  END IF;
  FOR scenario IN SELECT * FROM (VALUES
    ('arrival', 'purchase', 'arrival', 'billPhoto'),
    ('loading', 'sales', 'loading', 'photo'),
    ('weighout', 'sales', 'final', 'photo')
  ) AS x(page, sub, root, field) LOOP
    original := public.page_data(scenario.page, scenario.sub);
    SELECT value INTO photo_record FROM jsonb_array_elements(original -> 'advices')
    WHERE value -> scenario.root ->> scenario.field LIKE 'data:%' LIMIT 1;
    IF photo_record IS NOT NULL AND public.page_advice_media_checked(
      scenario.page, scenario.sub, photo_record ->> 'id', ARRAY[scenario.root, scenario.field],
      ARRAY[scenario.root], public.mask_advice_media(photo_record -> scenario.root)
    ) IS DISTINCT FROM photo_record -> scenario.root ->> scenario.field THEN
      RAISE EXCEPTION 'Guarded photo mismatch for %/%', scenario.page, scenario.sub;
    END IF;
  END LOOP;
  IF has_function_privilege('anon', 'public.arrival_tab_data(text,text)', 'execute')
     OR has_function_privilege('anon', 'public.page_badge_data(text,text)', 'execute')
     OR has_function_privilege('anon', 'public.page_advice_media(text,text,text,text[])', 'execute')
     OR has_function_privilege('anon', 'public.page_advice_media_checked(text,text,text,text[],text[],jsonb)', 'execute') THEN
    RAISE EXCEPTION 'Anonymous RPC access is enabled';
  END IF;
  RAISE NOTICE 'Tab rows, counts, badge inputs, selected photo and anonymous access verified';
END
$test$;

DO $test$
DECLARE uid uuid;
BEGIN
  SELECT id INTO uid FROM public.profiles WHERE active AND role NOT IN ('admin', 'superadmin') LIMIT 1;
  IF uid IS NULL THEN RAISE EXCEPTION 'No active standard user available for permission verification'; END IF;
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
END
$test$;
SET LOCAL ROLE authenticated;
DO $test$
DECLARE
  original_allowed boolean := true;
  tab_allowed boolean := true;
  photo_allowed boolean := true;
  guarded_photo_allowed boolean := true;
  badge_original_allowed boolean := true;
  badge_allowed boolean := true;
BEGIN
  BEGIN PERFORM public.page_data('arrival', 'sales'); EXCEPTION WHEN OTHERS THEN original_allowed := false; END;
  BEGIN PERFORM public.arrival_tab_data('sales', 'history'); EXCEPTION WHEN OTHERS THEN tab_allowed := false; END;
  BEGIN PERFORM public.page_advice_media('arrival', 'sales', 'not-a-real-id', ARRAY['tare', 'photo']); EXCEPTION WHEN OTHERS THEN photo_allowed := false; END;
  IF NOT original_allowed THEN
    BEGIN PERFORM public.page_advice_media_checked('arrival', 'sales', 'not-a-real-id', ARRAY['tare', 'photo'], ARRAY['tare'], '{}'::jsonb); EXCEPTION WHEN OTHERS THEN guarded_photo_allowed := false; END;
    IF guarded_photo_allowed THEN RAISE EXCEPTION 'Guarded photo bypassed the original permission'; END IF;
  END IF;
  BEGIN PERFORM public.page_data('order', 'sales'); EXCEPTION WHEN OTHERS THEN badge_original_allowed := false; END;
  BEGIN PERFORM public.page_badge_data('order', 'sales'); EXCEPTION WHEN OTHERS THEN badge_allowed := false; END;
  IF original_allowed IS DISTINCT FROM tab_allowed OR original_allowed IS DISTINCT FROM photo_allowed
     OR badge_original_allowed IS DISTINCT FROM badge_allowed THEN
    RAISE EXCEPTION 'Standard user permission decision mismatch';
  END IF;
  RAISE NOTICE 'Standard user permission decisions verified';
END
$test$;
RESET ROLE;
ROLLBACK;
