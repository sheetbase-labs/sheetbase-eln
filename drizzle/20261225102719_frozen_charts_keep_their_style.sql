-- A frozen chart records which chart style it was frozen with, so a later
-- change to how charts are drawn never recolours or reorders it. Charts frozen
-- before this have no style and keep the first one. Existing rows and their
-- digests are left alone.
DO $$
DECLARE
  f regprocedure;
  v_def text;
  v_new text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'api.freeze_chart(uuid,integer)'::regprocedure,
    'api.freeze_analysis_block(uuid,integer)'::regprocedure
  ] LOOP
    v_def := pg_get_functiondef(f);
    v_new := replace(v_def,
      '''frozenByUserId'',api.current_user_id(),',
      '''frozenByUserId'',api.current_user_id(),''chartStyle'',2,');
    IF v_new = v_def THEN
      RAISE EXCEPTION '%: frozen payload not found', f;
    END IF;
    EXECUTE v_new;
  END LOOP;
END $$;
