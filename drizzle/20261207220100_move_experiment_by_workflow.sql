-- An experiment can move to another project, or be deleted as a draft, while its
-- status is in the not-started category, so a lab whose workflow renames "draft"
-- can still move or clear away a misfiled one.

CREATE OR REPLACE FUNCTION api.move_record_to_project(p_record_id uuid, p_project_id uuid, p_expected_metadata_version bigint) RETURNS api.records
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_record api.records;
  v_from uuid;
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
  IF p_expected_metadata_version IS NULL
     OR p_expected_metadata_version IS DISTINCT FROM v_record.metadata_version THEN
    RAISE EXCEPTION 'stale Record metadata revision' USING ERRCODE = 'SB001';
  END IF;
  IF internal.record_status_category(v_record.workspace_id, 'experiment', v_record.status) IS DISTINCT FROM 'not_started' THEN
    RAISE EXCEPTION 'only a draft experiment can move to another project' USING ERRCODE = 'SB109';
  END IF;
  IF v_record.project_id IS NOT DISTINCT FROM p_project_id THEN
    RAISE EXCEPTION 'experiment is already in that project' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM api.projects
     WHERE id = p_project_id AND workspace_id = v_record.workspace_id
  ) THEN
    RAISE EXCEPTION 'project not found in the active workspace' USING ERRCODE = '42501';
  END IF;
  IF internal.project_is_archived(p_project_id) THEN
    RAISE EXCEPTION 'project is archived' USING ERRCODE = 'SB004';
  END IF;
  IF v_record.project_id IS NULL
     OR NOT internal.can_edit_project(v_record.project_id)
     OR NOT internal.can_edit_project(p_project_id) THEN
    RAISE EXCEPTION 'project edit authority required' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM api.sheet_instances WHERE notebook_record_id = v_record.id)
     OR EXISTS (
       SELECT 1 FROM api.calendar_bookings WHERE linked_experiment_record_id = v_record.id
     ) THEN
    RAISE EXCEPTION 'a draft with sheets or bookings cannot move to another project'
      USING ERRCODE = 'SB109';
  END IF;

  v_from := v_record.project_id;
  UPDATE api.records
     SET project_id = p_project_id,
         folder_id = NULL,
         metadata_version = metadata_version + 1,
         updated_at = now(),
         updated_by_user_id = api.current_user_id()
   WHERE id = v_record.id
  RETURNING * INTO v_record;
  PERFORM internal.emit_change_event(v_record.workspace_id, 'record', v_record.id, 'update',
    v_record.id, v_record.project_id,
    jsonb_build_object('effect', 'experiment_moved',
      'fromProjectId', v_from, 'toProjectId', p_project_id));
  RETURN v_record;
END $$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION api.delete_experiment_draft(p_record_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_record api.records;
  v_revisions integer;
  v_submissions integer;
BEGIN
  SELECT * INTO v_record FROM api.records
   WHERE id = p_record_id AND deleted_at IS NULL
   FOR UPDATE;
  IF v_record.id IS NULL THEN
    RAISE EXCEPTION 'record not found' USING ERRCODE = 'SB036';
  END IF;
  IF v_record.kind <> 'experiment' THEN
    RAISE EXCEPTION 'not an experiment' USING ERRCODE = '22023';
  END IF;
  IF NOT api.is_workspace_writer(v_record.workspace_id) THEN
    RAISE EXCEPTION 'capability required: workspace write' USING ERRCODE = '42501';
  END IF;
  -- A draft is private to its author; a workspace admin may also clear one away.
  IF v_record.created_by_user_id IS DISTINCT FROM api.current_user_id()
     AND NOT api.has_capability(v_record.workspace_id, 'workspace.admin') THEN
    RAISE EXCEPTION 'only the author may delete this draft' USING ERRCODE = '42501';
  END IF;
  IF internal.record_status_category(v_record.workspace_id, 'experiment', v_record.status) IS DISTINCT FROM 'not_started' THEN
    RAISE EXCEPTION 'only a draft experiment can be deleted' USING ERRCODE = 'SB122';
  END IF;

  SELECT count(*) INTO v_revisions FROM api.revisions WHERE record_id = p_record_id;
  SELECT count(*) INTO v_submissions FROM api.review_submissions WHERE record_id = p_record_id;
  IF v_revisions > 0 OR v_submissions > 0 THEN
    RAISE EXCEPTION 'experiment has submitted evidence' USING ERRCODE = 'SB122';
  END IF;

  DELETE FROM api.records WHERE id = p_record_id;
END $$;
