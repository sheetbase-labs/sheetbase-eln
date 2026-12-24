-- Record and display IDs are a prefix and a number padded to four digits, such
-- as SMP-0042. lpad() also cuts a longer string down to that width, so number
-- 10000 became SMP-1000 again: a lab past 9,999 samples got repeated IDs, and
-- a save in the same project failed on the unique identifier. Pad to at least
-- four digits and never cut. Only the padding changes; every function is
-- otherwise left as it is.
DO $$
DECLARE
  f record;
  v_def text;
  v_new text;
BEGIN
  FOR f IN
    SELECT p.oid
      FROM pg_proc p
     WHERE p.pronamespace IN ('api'::regnamespace, 'internal'::regnamespace)
       AND p.proname IN ('next_record_identifier', 'next_record_model_identifier', 'next_model_identifier',
                         'next_display_id', 'assign_agent_display_id', 'assign_calendar_display_id',
                         'assign_dataset_display_id', 'assign_instrument_display_id', 'assign_pipeline_display_id')
  LOOP
    v_def := pg_get_functiondef(f.oid);
    v_new := regexp_replace(v_def,
      'lpad\((\w+)::text, (\w+), ''0''\)',
      'lpad(\1::text, greatest(\2, length(\1::text)), ''0'')', 'g');
    IF v_new = v_def THEN
      RAISE EXCEPTION 'no padding found in %', f.oid::regprocedure;
    END IF;
    EXECUTE v_new;
  END LOOP;
END $$;
