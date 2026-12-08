-- Notebooks brought in from another ELN as a .eln archive. The archive is read
-- and its files stored by the app; each experiment is made with
-- create_record_with_blocks (so it sends record.created like any record). This
-- function is the one line the app writes at the end of an import: it sends
-- eln.imported, so webhooks and pipelines can follow an import as a whole.

DO $$
DECLARE
  v_def text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO v_def
    FROM pg_constraint
   WHERE conrelid = 'api.change_events'::regclass
     AND conname = 'chk_change_events_entity_type';
  IF v_def IS NULL OR position('::text]' IN v_def) = 0 THEN
    RAISE EXCEPTION 'unexpected shape for chk_change_events_entity_type';
  END IF;
  IF position('''eln_import''' IN v_def) = 0 THEN
    v_def := replace(v_def, '::text]', '::text, ''eln_import''::text]');
    EXECUTE 'ALTER TABLE api.change_events DROP CONSTRAINT chk_change_events_entity_type';
    EXECUTE 'ALTER TABLE api.change_events ADD CONSTRAINT chk_change_events_entity_type ' || v_def;
  END IF;
END $$;
--> statement-breakpoint

INSERT INTO internal.webhook_event_names (name) VALUES ('eln.imported')
ON CONFLICT DO NOTHING;
--> statement-breakpoint

INSERT INTO internal.pipeline_trigger_events (name) VALUES ('eln.imported')
ON CONFLICT DO NOTHING;
--> statement-breakpoint

CREATE FUNCTION api.record_eln_import(
    p_project_id uuid,
    p_experiment_ids uuid[],
    p_file_count integer DEFAULT 0,
    p_warning_count integer DEFAULT 0
) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_workspace_id uuid;
  v_import_id uuid := gen_random_uuid();
BEGIN
  v_workspace_id := api.current_workspace_id();
  IF v_workspace_id IS NULL THEN
    RAISE EXCEPTION 'not a member of target workspace' USING ERRCODE = 'SB033';
  END IF;
  IF NOT api.is_workspace_writer(v_workspace_id) THEN
    RAISE EXCEPTION 'caller cannot write to the active workspace' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM api.projects p WHERE p.id = p_project_id AND p.workspace_id = v_workspace_id) THEN
    RAISE EXCEPTION 'project not found' USING ERRCODE = 'SB034';
  END IF;
  IF coalesce(array_length(p_experiment_ids, 1), 0) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'An import brings in between 1 and 500 experiments.' USING ERRCODE = 'SB034';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(p_experiment_ids) AS e(id)
     WHERE NOT EXISTS (
       SELECT 1 FROM api.records r
        WHERE r.id = e.id AND r.workspace_id = v_workspace_id AND r.project_id = p_project_id AND r.kind = 'experiment')
  ) THEN
    RAISE EXCEPTION 'An imported experiment was not found in the project.' USING ERRCODE = 'SB034';
  END IF;

  PERFORM internal.emit_change_event(v_workspace_id, 'eln_import', v_import_id, 'create', NULL, p_project_id,
    jsonb_build_object(
      'importId', v_import_id,
      'projectId', p_project_id,
      'experimentIds', to_jsonb(p_experiment_ids),
      'experiments', array_length(p_experiment_ids, 1),
      'files', greatest(coalesce(p_file_count, 0), 0),
      'warnings', greatest(coalesce(p_warning_count, 0), 0)));

  RETURN jsonb_build_object(
    'importId', v_import_id,
    'experiments', array_length(p_experiment_ids, 1),
    'files', greatest(coalesce(p_file_count, 0), 0));
END $$;
--> statement-breakpoint
ALTER FUNCTION api.record_eln_import(uuid, uuid[], integer, integer) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.record_eln_import(uuid, uuid[], integer, integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.record_eln_import(uuid, uuid[], integer, integer) TO authenticated, api_client;
