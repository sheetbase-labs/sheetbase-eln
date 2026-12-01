-- Start an experiment by its workflow: a lab's own workflow starts from any not-started status into its first active one; the built-in rules are unchanged.
CREATE OR REPLACE FUNCTION api.start_experiment(p_record_id uuid, p_expected_metadata_version bigint, p_protocol_version_id uuid DEFAULT NULL::uuid, p_reason text DEFAULT NULL::text) RETURNS api.records
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_record api.records;
  v_project api.projects;
  v_version api.protocol_versions;
  v_missing text[];
  v_workflow jsonb;
  v_target text := 'in_progress';
BEGIN
  SELECT * INTO v_record FROM api.records
   WHERE id = p_record_id AND deleted_at IS NULL FOR UPDATE;
  IF v_record.id IS NULL THEN
    RAISE EXCEPTION 'record not found' USING ERRCODE = 'SB036';
  END IF;
  IF v_record.kind <> 'experiment' THEN
    RAISE EXCEPTION 'not an experiment' USING ERRCODE = '22023';
  END IF;
  IF NOT api.is_workspace_writer(v_record.workspace_id) THEN
    RAISE EXCEPTION 'capability required: workspace write' USING ERRCODE = '42501';
  END IF;
  -- A lab's own workflow starts an experiment from any not-started status, into
  -- the first active one. The built-in workflow keeps its draft and in_progress.
  v_workflow := internal.resolve_record_workflow(v_record.workspace_id, 'experiment');
  IF v_workflow ->> 'source' = 'built_in' THEN
    IF v_record.status <> 'draft' THEN
      RAISE EXCEPTION 'only a draft experiment can start' USING ERRCODE = 'SB109';
    END IF;
  ELSE
    IF internal.record_status_category(v_record.workspace_id, 'experiment', v_record.status) IS DISTINCT FROM 'not_started' THEN
      RAISE EXCEPTION 'only a not-started experiment can start' USING ERRCODE = 'SB109';
    END IF;
    SELECT s ->> 'key' INTO v_target
      FROM jsonb_array_elements(v_workflow -> 'statuses') WITH ORDINALITY AS t(s, ord)
     WHERE s ->> 'category' = 'active' AND s ->> 'setBy' IS NULL
     ORDER BY (s ->> 'position')::int, ord LIMIT 1;
    IF v_target IS NULL THEN
      RAISE EXCEPTION 'the workflow has no active status to start into' USING ERRCODE = 'SB116';
    END IF;
  END IF;
  IF p_expected_metadata_version IS NULL
     OR p_expected_metadata_version IS DISTINCT FROM v_record.metadata_version THEN
    RAISE EXCEPTION 'stale Record metadata revision' USING ERRCODE = 'SB001';
  END IF;
  IF v_record.project_id IS NULL THEN
    RAISE EXCEPTION 'an experiment needs a project' USING ERRCODE = '22023';
  END IF;
  IF NOT internal.can_edit_project(v_record.project_id) THEN
    RAISE EXCEPTION 'project edit authority required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_project FROM api.projects
   WHERE id = v_record.project_id AND workspace_id = v_record.workspace_id;

  -- An explicit version wins; otherwise a project that requires an effective
  -- protocol starts on its current pin.
  IF p_protocol_version_id IS NOT NULL THEN
    SELECT * INTO v_version FROM api.protocol_versions
     WHERE id = p_protocol_version_id AND workspace_id = v_record.workspace_id;
    IF v_version.id IS NULL THEN
      RAISE EXCEPTION 'protocol version not found in the active workspace' USING ERRCODE = '42501';
    END IF;
  ELSIF v_project.require_effective_protocol THEN
    SELECT pv.* INTO v_version FROM api.project_protocols pp
      JOIN api.protocol_versions pv ON pv.id = pp.protocol_version_id
     WHERE pp.project_id = v_record.project_id
       AND pp.workspace_id = v_record.workspace_id;
  END IF;

  IF v_version.id IS NULL THEN
    IF v_project.require_effective_protocol THEN
      RAISE EXCEPTION 'project requires an effective protocol version' USING ERRCODE = 'SB110';
    END IF;
  ELSE
    -- Lifecycle eligibility, exact-version acknowledgement (LAB-07 training) and
    -- the project's exact pin where it requires one.
    PERFORM internal.assert_protocol_start_eligible(
      v_version.id, api.current_user_id(), v_record.project_id);
  END IF;

  -- EXP-03.3: a required template parameter with no resolved value is a start checklist item
  -- that is still missing. The refusal names them, so the user knows what to supply rather than
  -- being told the experiment cannot start.
  v_missing := internal.missing_required_template_parameters(v_record.id);
  IF array_length(v_missing, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'required items are still missing: %', array_to_string(v_missing, ', ')
      USING ERRCODE = 'SB111';
  END IF;

  UPDATE api.records
     SET status = v_target,
         protocol_version_id = v_version.id,
         metadata_version = metadata_version + 1,
         updated_at = now(),
         updated_by_user_id = api.current_user_id()
   WHERE id = v_record.id
  RETURNING * INTO v_record;
  PERFORM internal.emit_change_event(v_record.workspace_id, 'record', v_record.id, 'update',
    v_record.id, v_record.project_id,
    jsonb_build_object('effect', 'experiment_started', 'status', v_target,
      'protocolVersionId', v_version.id, 'reason', nullif(btrim(coalesce(p_reason, '')), '')));
  RETURN v_record;
END $$;

