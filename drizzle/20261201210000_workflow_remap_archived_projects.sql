-- Switching a workflow moves every record in a status the new one lacks. The
-- project guard refused that for a record in an archived project ("project is
-- archived"), so the whole switch failed on the demo. A workflow remap is a
-- system move of the status alone: the guard now lets it through when
-- write_record_workflow says so, and changes nothing else about archived work.

CREATE OR REPLACE FUNCTION internal.assert_record_project_active() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
  IF NEW.project_id IS NOT NULL
     AND internal.project_is_archived(NEW.project_id) THEN
    IF TG_OP = 'UPDATE'
       AND coalesce(current_setting('sheetbase.workflow_remap', true), 'off') = 'on'
       AND NEW.project_id IS NOT DISTINCT FROM OLD.project_id THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'project is archived' USING ERRCODE = 'SB004';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION internal.write_record_workflow(
    p_kind text, p_def jsonb, p_preset text, p_overrides jsonb, p_reason text,
    p_expected_version integer, p_delete boolean
) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_workspace uuid := api.current_workspace_id();
  v_user text := api.current_user_id();
  v_cur jsonb;
  v_own api.record_workflows;
  v_norm jsonb;
  v_target jsonb;
  v_moves jsonb;
  v_move jsonb;
  v_moved bigint := 0;
  v_loosens boolean;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_row api.record_workflows;
  v_after jsonb;
BEGIN
  IF v_workspace IS NULL THEN
    RAISE EXCEPTION 'no active workspace' USING ERRCODE = '42501';
  END IF;
  IF internal.workflow_access_level(v_workspace) <> 'manage' THEN
    RAISE EXCEPTION 'Changing workflows needs the Workflows setting (manage). An owner can give a role that in Members and roles.' USING ERRCODE = '42501';
  END IF;
  PERFORM internal.check_workflow_kind(v_workspace, p_kind);
  IF p_delete AND p_kind IS NULL THEN
    RAISE EXCEPTION 'give a record kind: the workspace default is replaced, not removed' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_own FROM api.record_workflows w
   WHERE w.workspace_id = v_workspace AND w.kind IS NOT DISTINCT FROM p_kind FOR UPDATE;
  IF p_expected_version IS NOT NULL AND p_expected_version <> coalesce(v_own.version, 0) THEN
    RAISE EXCEPTION 'This workflow was changed by someone else. Reload it and try again.' USING ERRCODE = '40001';
  END IF;
  v_cur := internal.workflow_current(v_workspace, p_kind);

  IF p_delete THEN
    -- Back to what the kind would follow without its own: the default, or the built-in.
    v_target := coalesce(
      (SELECT internal.record_workflow_json(w, p_kind, 'workspace')
         FROM api.record_workflows w WHERE w.workspace_id = v_workspace AND w.kind IS NULL),
      internal.builtin_record_workflow(v_workspace, p_kind));
    v_norm := jsonb_build_object(
      'statuses', v_target->'statuses', 'needsReview', v_target->'needsReview',
      'needsSignature', v_target->'needsSignature');
  ELSE
    v_norm := internal.workflow_normalise(p_def, v_cur);
  END IF;

  v_loosens := internal.workflow_loosens(v_workspace, v_cur,
    (v_norm->>'needsReview')::boolean, (v_norm->>'needsSignature')::boolean);
  IF v_loosens THEN
    IF NOT internal.workflow_guard_allowed(v_workspace) THEN
      RAISE EXCEPTION 'Only an admin, in the app, can turn off review or signatures in a regulated lab.' USING ERRCODE = '42501';
    END IF;
    IF v_reason IS NULL OR length(v_reason) < 5 THEN
      RAISE EXCEPTION 'Say why review or signatures are being turned off (at least 5 characters). The reason goes in the audit log.' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_moves := internal.workflow_remap_plan(v_workspace, p_kind, v_norm->'statuses', p_overrides);
  -- Records in an archived project move too: the status is a consequence of
  -- the workflow, not an edit to the record, so the project guard stands aside
  -- for this transaction (and only for the status).
  PERFORM set_config('sheetbase.workflow_remap', 'on', true);
  FOR v_move IN SELECT value FROM jsonb_array_elements(v_moves) LOOP
    UPDATE api.records r SET status = v_move->>'to'
     WHERE r.workspace_id = v_workspace AND r.status = v_move->>'from'
       AND internal.record_kind_has_workflow(r.kind)
       AND ((p_kind IS NOT NULL AND r.kind = p_kind)
            OR (p_kind IS NULL AND NOT EXISTS (
                  SELECT 1 FROM api.record_workflows w WHERE w.workspace_id = v_workspace AND w.kind = r.kind)));
    v_moved := v_moved + (v_move->>'count')::bigint;
  END LOOP;
  PERFORM set_config('sheetbase.workflow_remap', 'off', true);

  IF p_delete THEN
    DELETE FROM api.record_workflows WHERE id = v_own.id;
    v_row := v_own;
    v_row.version := v_own.version + 1;
  ELSE
    INSERT INTO api.record_workflows AS w (
      workspace_id, kind, preset, needs_review, needs_signature, reason_when_backwards,
      required_fields, moved_by, created_by_user_id, updated_by_user_id)
    VALUES (
      v_workspace, p_kind, coalesce(p_preset, 'custom'),
      (v_norm->>'needsReview')::boolean, (v_norm->>'needsSignature')::boolean,
      (v_norm->>'reasonWhenBackwards')::boolean,
      ARRAY(SELECT jsonb_array_elements_text(v_norm->'requiredFields')),
      v_norm->>'movedBy', v_user, v_user)
    ON CONFLICT ON CONSTRAINT uq_record_workflows_kind DO UPDATE SET
      preset = excluded.preset, needs_review = excluded.needs_review,
      needs_signature = excluded.needs_signature, reason_when_backwards = excluded.reason_when_backwards,
      required_fields = excluded.required_fields, moved_by = excluded.moved_by,
      version = w.version + 1, updated_by_user_id = v_user, updated_at = now()
    RETURNING * INTO v_row;
    DELETE FROM api.record_workflow_statuses WHERE workflow_id = v_row.id;
    INSERT INTO api.record_workflow_statuses (workspace_id, workflow_id, key, label, category, position, is_initial, set_by)
    SELECT v_workspace, v_row.id, s.value->>'key', s.value->>'label', s.value->>'category',
           (s.value->>'position')::int, (s.value->>'isInitial')::boolean, s.value->>'setBy'
      FROM jsonb_array_elements(v_norm->'statuses') s;
  END IF;

  PERFORM internal.emit_change_event(v_workspace, 'record_workflow', v_row.id, 'update', NULL, NULL,
    jsonb_build_object(
      'effect', 'record_workflow',
      'kind', p_kind,
      'preset', CASE WHEN p_delete THEN 'workspace_default' ELSE coalesce(p_preset, 'custom') END,
      'version', v_row.version,
      'needsReview', (v_norm->>'needsReview')::boolean,
      'needsSignature', (v_norm->>'needsSignature')::boolean,
      'recordsMoved', v_moved,
      'guarded', v_loosens,
      'reason', v_reason));

  v_after := internal.workflow_current(v_workspace, p_kind);
  RETURN coalesce(v_after, 'null'::jsonb)
    || jsonb_build_object('canManage', true, 'recordsMoved', v_moved, 'moves', v_moves);
END $$;
