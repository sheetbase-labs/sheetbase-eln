-- Pin saved statistics.
--
-- A saved analysis is either a set of charts or a statistic such as a curve
-- fit. Both are pages with a bookmark now, so a pin can be on either. Like
-- instruments and pipelines, a saved statistic is open to every member.
ALTER TABLE api.user_favourites
    DROP CONSTRAINT chk_user_favourites_object_kind,
    ADD CONSTRAINT chk_user_favourites_object_kind CHECK (object_kind = ANY (ARRAY[
        'record', 'dataset', 'sheet', 'project', 'notebook_template',
        'instrument', 'pipeline', 'analysis_view', 'analysis_definition'
    ]));
--> statement-breakpoint
DO $$
DECLARE
  f regprocedure := 'api.set_record_favourite(text,uuid,boolean)'::regprocedure;
  v_def text := pg_get_functiondef(f);
  v_kinds text;
  v_new text;
BEGIN
  v_kinds := replace(v_def,
    '''pipeline'', ''analysis_view'') THEN',
    '''pipeline'', ''analysis_view'', ''analysis_definition'') THEN');
  IF v_kinds = v_def THEN
    RAISE EXCEPTION 'set_record_favourite: list of kinds not found';
  END IF;
  v_new := replace(v_kinds,
    'WHEN ''analysis_view'' THEN (',
    'WHEN ''analysis_definition'' THEN (
      SELECT a.workspace_id FROM api.analysis_definitions a WHERE a.id = p_object_id
    )
    WHEN ''analysis_view'' THEN (');
  IF v_new = v_kinds THEN
    RAISE EXCEPTION 'set_record_favourite: analysis lookup not found';
  END IF;
  EXECUTE v_new;
END $$;
