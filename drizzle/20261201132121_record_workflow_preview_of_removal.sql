-- Handing a kind back to the workspace default is a change that can take
-- review or signatures away, so it needs the same reason as turning them off.
-- The preview with no preset now describes that step for a kind that has its
-- own workflow: the workflow it would follow (`workflow`), where its records
-- would move (`moves`) and whether a reason is needed (`needsReason`). For a
-- kind with no workflow of its own, or the workspace default, nothing changes:
-- it is still only the counts.

CREATE OR REPLACE FUNCTION api.record_workflow_preview(p_kind text, p_preset text DEFAULT NULL) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_workspace uuid := api.current_workspace_id();
  v_cur jsonb;
  v_target jsonb;
  v_moves jsonb := '[]'::jsonb;
  v_counts jsonb;
  v_removal boolean := false;
BEGIN
  IF v_workspace IS NULL THEN
    RAISE EXCEPTION 'no active workspace' USING ERRCODE = '42501';
  END IF;
  IF internal.workflow_access_level(v_workspace) = 'none' THEN
    RAISE EXCEPTION 'Workflows are for roles with the Workflows setting.' USING ERRCODE = '42501';
  END IF;
  PERFORM internal.check_workflow_kind(v_workspace, p_kind);
  v_cur := internal.workflow_current(v_workspace, p_kind);
  IF p_preset IS NOT NULL THEN
    v_target := internal.workflow_normalise(internal.record_workflow_preset(p_preset), v_cur);
    v_moves := internal.workflow_remap_plan(v_workspace, p_kind, v_target->'statuses', NULL);
  ELSIF p_kind IS NOT NULL AND EXISTS (
      SELECT 1 FROM api.record_workflows w WHERE w.workspace_id = v_workspace AND w.kind = p_kind) THEN
    -- What the kind would follow without its own: the default, or the built-in.
    v_removal := true;
    v_target := coalesce(
      (SELECT internal.record_workflow_json(w, p_kind, 'workspace')
         FROM api.record_workflows w WHERE w.workspace_id = v_workspace AND w.kind IS NULL),
      internal.builtin_record_workflow(v_workspace, p_kind));
    v_moves := internal.workflow_remap_plan(v_workspace, p_kind, v_target->'statuses', NULL);
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'key', u.status, 'label', coalesce(s.label, initcap(replace(u.status, '_', ' '))),
           'category', u.category, 'count', u.n) ORDER BY u.n DESC, u.status), '[]'::jsonb)
    INTO v_counts
    FROM internal.workflow_usage(v_workspace, p_kind) u
    LEFT JOIN LATERAL (
      SELECT x.value->>'label' AS label
        FROM jsonb_array_elements(coalesce(v_cur->'statuses', '[]'::jsonb)) x
       WHERE x.value->>'key' = u.status LIMIT 1) s ON true;
  RETURN jsonb_build_object(
    'kind', p_kind,
    'preset', p_preset,
    'workflow', v_target,
    'counts', v_counts,
    'moves', (SELECT coalesce(jsonb_agg(m.value || jsonb_build_object(
                 'fromLabel', coalesce((SELECT x.value->>'label' FROM jsonb_array_elements(coalesce(v_cur->'statuses', '[]'::jsonb)) x WHERE x.value->>'key' = m.value->>'from'), m.value->>'from'),
                 'toLabel', (SELECT x.value->>'label' FROM jsonb_array_elements(v_target->'statuses') x WHERE x.value->>'key' = m.value->>'to'))), '[]'::jsonb)
                FROM jsonb_array_elements(v_moves) m),
    'needsReason', CASE WHEN p_preset IS NULL AND NOT v_removal THEN false ELSE internal.workflow_loosens(v_workspace, v_cur,
        (v_target->>'needsReview')::boolean, (v_target->>'needsSignature')::boolean) END);
END $$;
