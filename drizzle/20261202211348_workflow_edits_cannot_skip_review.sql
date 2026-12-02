-- Editing a workflow can no longer make work look reviewed, approved or signed.
--
-- Moving a record through the functions was already guarded. Editing the
-- workflow itself was not: a person who may manage workflows could
--   - remove a status and name Done, the approved or the signed status as
--     where its records go (the remap runs as the system, past every guard),
--   - get the same result without naming one, because the default remap fell
--     back to the first Done status when nothing closer existed,
--   - change a status that records sit in to Done, to in review, or to one a
--     review, an approval or a signature sets,
--   - switch to a preset whose done status is set by a signature, which moved
--     every approved record to "Signed" and every cancelled one to Done.
--
-- The rule for all of them, in a workflow that needs review: an edit never
-- takes a record to Done, into review or to a returned status it was not
-- already in. Work that is already Done stays Done, in whichever Done status
-- the new workflow has, and a record that is not never gets there by an edit.
-- A status that records sit in cannot change into one of those; the records
-- are moved first. A status set by a review, an approval or a signature also
-- has to be of the matching category, and new records cannot start in one.

-- Whether a record that sat in a status (its category and what set it) may
-- move to, or stay in, a status of the new workflow.
CREATE FUNCTION internal.workflow_remap_eligible(p_review boolean, p_old_category text, p_old_set_by text, p_new jsonb) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  SELECT CASE
    WHEN NOT coalesce(p_review, false) THEN true
    WHEN p_new ->> 'category' = 'done' THEN p_old_category = 'done'
    WHEN p_new ->> 'category' = 'in_review' THEN p_old_category IN ('in_review', 'done')
    WHEN p_new ->> 'setBy' = 'return' THEN p_old_set_by IS NOT DISTINCT FROM 'return'
    ELSE true
  END
$$;
--> statement-breakpoint
ALTER FUNCTION internal.workflow_remap_eligible(boolean, text, text, jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.workflow_remap_eligible(boolean, text, text, jsonb) FROM PUBLIC;
--> statement-breakpoint

-- Where records go when their status is not in the new list: the status the
-- caller names, else one of the same category, else a neighbouring one, never
-- one the records may not reach (see above). Returns [{from, to, count}].
DROP FUNCTION internal.workflow_remap_plan(uuid, text, jsonb, jsonb);
--> statement-breakpoint
CREATE FUNCTION internal.workflow_remap_plan(p_workspace_id uuid, p_kind text, p_statuses jsonb, p_overrides jsonb, p_review boolean) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_keys text[];
  v_cur jsonb := internal.workflow_current(p_workspace_id, p_kind);
  v_moves jsonb := '[]'::jsonb;
  v_use record;
  v_set_by text;
  v_to text;
BEGIN
  SELECT array_agg(s.value->>'key') INTO v_keys FROM jsonb_array_elements(p_statuses) s;
  IF p_overrides IS NOT NULL AND jsonb_typeof(p_overrides) <> 'object' THEN
    RAISE EXCEPTION 'the remap is an object of old status to new status' USING ERRCODE = '22023';
  END IF;
  FOR v_use IN SELECT * FROM internal.workflow_usage(p_workspace_id, p_kind) u ORDER BY u.status LOOP
    CONTINUE WHEN v_use.status = ANY(v_keys);
    SELECT x.value->>'setBy' INTO v_set_by
      FROM jsonb_array_elements(coalesce(v_cur->'statuses', '[]'::jsonb)) x
     WHERE x.value->>'key' = v_use.status;
    v_to := p_overrides->>v_use.status;
    IF v_to IS NOT NULL THEN
      IF NOT v_to = ANY(v_keys) THEN
        RAISE EXCEPTION '% is not a status of the new workflow', v_to USING ERRCODE = '22023';
      END IF;
      IF NOT internal.workflow_remap_eligible(p_review, v_use.category, v_set_by,
          (SELECT s.value FROM jsonb_array_elements(p_statuses) s WHERE s.value->>'key' = v_to)) THEN
        RAISE EXCEPTION 'records in % cannot be moved to % by changing the workflow: that would mark them done, reviewed or returned without the review', v_use.status, v_to USING ERRCODE = 'SB116';
      END IF;
    ELSE
      SELECT s.value->>'key' INTO v_to
        FROM jsonb_array_elements(p_statuses) WITH ORDINALITY s(value, ord)
       WHERE internal.workflow_remap_eligible(p_review, v_use.category, v_set_by, s.value)
       ORDER BY CASE
           WHEN s.value->>'category' = v_use.category THEN 0
           WHEN v_use.category = 'in_review' AND s.value->>'category' = 'active' THEN 1
           WHEN v_use.category = 'active' AND s.value->>'category' = 'not_started' THEN 1
           WHEN v_use.category = 'not_started' AND s.value->>'category' = 'active' THEN 1
           WHEN v_use.category = 'cancelled' AND s.value->>'category' = 'not_started' THEN 1
           ELSE 9 END,
         -- A status nothing sets before one a review, an approval or a signature sets.
         CASE WHEN s.value->>'setBy' IS NULL THEN 0 ELSE 1 END,
         s.ord
       LIMIT 1;
      IF v_to IS NULL THEN
        RAISE EXCEPTION 'records in % have no status to move to in the new workflow without being marked done, reviewed or returned', v_use.status USING ERRCODE = 'SB116';
      END IF;
    END IF;
    v_moves := v_moves || jsonb_build_object('from', v_use.status, 'to', v_to, 'count', v_use.n);
  END LOOP;
  RETURN v_moves;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.workflow_remap_plan(uuid, text, jsonb, jsonb, boolean) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.workflow_remap_plan(uuid, text, jsonb, jsonb, boolean) FROM PUBLIC;
--> statement-breakpoint

-- A status that records sit in keeps its place in the new workflow only if it
-- does not turn them into work that is done, in review or returned.
CREATE FUNCTION internal.workflow_assert_kept_statuses(p_workspace_id uuid, p_kind text, p_statuses jsonb, p_review boolean) RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_cur jsonb := internal.workflow_current(p_workspace_id, p_kind);
  v_use record;
  v_new jsonb;
  v_set_by text;
BEGIN
  IF NOT coalesce(p_review, false) THEN
    RETURN;
  END IF;
  FOR v_use IN SELECT * FROM internal.workflow_usage(p_workspace_id, p_kind) u ORDER BY u.status LOOP
    SELECT s.value INTO v_new FROM jsonb_array_elements(p_statuses) s WHERE s.value->>'key' = v_use.status;
    CONTINUE WHEN v_new IS NULL;
    SELECT x.value->>'setBy' INTO v_set_by
      FROM jsonb_array_elements(coalesce(v_cur->'statuses', '[]'::jsonb)) x
     WHERE x.value->>'key' = v_use.status;
    IF NOT internal.workflow_remap_eligible(p_review, v_use.category, v_set_by, v_new) THEN
      RAISE EXCEPTION '% record(s) sit in %, and changing it to % would mark them done, reviewed or returned without the review; move them first', v_use.n, v_use.status, v_new->>'category' USING ERRCODE = 'SB116';
    END IF;
  END LOOP;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.workflow_assert_kept_statuses(uuid, text, jsonb, boolean) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.workflow_assert_kept_statuses(uuid, text, jsonb, boolean) FROM PUBLIC;
--> statement-breakpoint

-- A status set by a review, an approval or a signature has to be of the
-- matching category, and new records cannot start in one.
CREATE OR REPLACE FUNCTION internal.workflow_normalise(p_def jsonb, p_cur jsonb) RETURNS jsonb
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
DECLARE
  v_in jsonb := coalesce(p_def->'statuses', p_cur->'statuses');
  v_out jsonb := '[]'::jsonb;
  v_item jsonb;
  v_seen text[] := '{}';
  v_set_by text[] := '{}';
  v_key text;
  v_base text;
  v_n int;
  v_label text;
  v_cat text;
  v_by text;
  v_initial text;
  v_review boolean;
  v_signature boolean;
  v_reason boolean;
  v_required jsonb;
  v_moved text;
  v_field text;
  v_count int := 0;
BEGIN
  IF v_in IS NULL OR jsonb_typeof(v_in) <> 'array' THEN
    RAISE EXCEPTION 'a workflow needs a list of statuses' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(v_in) NOT BETWEEN 2 AND 40 THEN
    RAISE EXCEPTION 'a workflow has between 2 and 40 statuses' USING ERRCODE = '22023';
  END IF;
  -- Keys the caller named come first, so a made-up key never takes one.
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_in) LOOP
    v_key := nullif(btrim(coalesce(v_item->>'key', '')), '');
    IF v_key IS NOT NULL THEN
      IF v_key !~ '^[a-z][a-z0-9_]{0,62}$' THEN
        RAISE EXCEPTION 'a status key is lower-case letters, digits and underscores, starting with a letter: %', v_key USING ERRCODE = '22023';
      END IF;
      IF v_key = ANY(v_seen) THEN
        RAISE EXCEPTION 'two statuses share the key %', v_key USING ERRCODE = '22023';
      END IF;
      v_seen := v_seen || v_key;
    END IF;
  END LOOP;
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_in) LOOP
    v_count := v_count + 1;
    v_label := btrim(coalesce(v_item->>'label', ''));
    IF length(v_label) NOT BETWEEN 1 AND 60 THEN
      RAISE EXCEPTION 'a status name is 1 to 60 characters' USING ERRCODE = '22023';
    END IF;
    v_cat := v_item->>'category';
    IF v_cat IS NULL OR v_cat NOT IN ('not_started', 'active', 'in_review', 'done', 'cancelled') THEN
      RAISE EXCEPTION 'a status category is not_started, active, in_review, done or cancelled (%)', v_label USING ERRCODE = '22023';
    END IF;
    v_by := nullif(btrim(coalesce(v_item->>'setBy', '')), '');
    IF v_by IS NOT NULL THEN
      IF v_by NOT IN ('review', 'return', 'approval', 'signature') THEN
        RAISE EXCEPTION 'setBy is review, return, approval or signature (%)', v_label USING ERRCODE = '22023';
      END IF;
      IF v_by = ANY(v_set_by) THEN
        RAISE EXCEPTION 'only one status can be set by %', v_by USING ERRCODE = '22023';
      END IF;
      IF (v_by = 'review' AND v_cat <> 'in_review')
         OR (v_by = 'approval' AND v_cat NOT IN ('in_review', 'done'))
         OR (v_by = 'signature' AND v_cat <> 'done')
         OR (v_by = 'return' AND v_cat NOT IN ('not_started', 'active')) THEN
        RAISE EXCEPTION 'a status set by % cannot be in the % category (%)', v_by, v_cat, v_label USING ERRCODE = '22023';
      END IF;
      v_set_by := v_set_by || v_by;
    END IF;
    v_key := nullif(btrim(coalesce(v_item->>'key', '')), '');
    IF v_key IS NULL THEN
      v_base := btrim(regexp_replace(lower(v_label), '[^a-z0-9]+', '_', 'g'), '_');
      IF v_base = '' OR v_base !~ '^[a-z]' THEN v_base := 's_' || v_base; END IF;
      v_base := left(btrim(v_base, '_'), 56);
      IF v_base = '' THEN v_base := 'status'; END IF;
      v_key := v_base;
      v_n := 1;
      WHILE v_key = ANY(v_seen) LOOP
        v_n := v_n + 1;
        v_key := v_base || '_' || v_n;
      END LOOP;
      v_seen := v_seen || v_key;
    END IF;
    IF coalesce((v_item->>'isInitial')::boolean, false) THEN
      IF v_cat <> 'not_started' THEN
        RAISE EXCEPTION 'new records start in a Not started status (%)', v_label USING ERRCODE = '22023';
      END IF;
      IF v_by IS NOT NULL THEN
        RAISE EXCEPTION 'new records cannot start in a status that a review, an approval or a signature sets (%)', v_label USING ERRCODE = '22023';
      END IF;
      IF v_initial IS NOT NULL THEN
        RAISE EXCEPTION 'only one status is where new records start' USING ERRCODE = '22023';
      END IF;
      v_initial := v_key;
    END IF;
    v_out := v_out || jsonb_build_object(
      'key', v_key, 'label', v_label, 'category', v_cat,
      'isInitial', false, 'setBy', v_by, 'position', v_count - 1);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_out) s WHERE s.value->>'category' = 'not_started') THEN
    RAISE EXCEPTION 'a workflow needs a Not started status for new records' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_out) s WHERE s.value->>'category' = 'done') THEN
    RAISE EXCEPTION 'a workflow needs a Done status' USING ERRCODE = '22023';
  END IF;
  IF v_initial IS NULL THEN
    SELECT s.value->>'key' INTO v_initial
      FROM jsonb_array_elements(v_out) WITH ORDINALITY s(value, ord)
     WHERE s.value->>'category' = 'not_started' AND s.value->>'setBy' IS NULL ORDER BY s.ord LIMIT 1;
  END IF;
  IF v_initial IS NULL THEN
    RAISE EXCEPTION 'a workflow needs a Not started status that nothing sets, for new records' USING ERRCODE = '22023';
  END IF;
  SELECT jsonb_agg(CASE WHEN s.value->>'key' = v_initial THEN s.value || '{"isInitial": true}'::jsonb ELSE s.value END ORDER BY s.ord)
    INTO v_out FROM jsonb_array_elements(v_out) WITH ORDINALITY s(value, ord);

  v_review := coalesce((p_def->>'needsReview')::boolean, (p_cur->>'needsReview')::boolean, false);
  v_signature := coalesce((p_def->>'needsSignature')::boolean, (p_cur->>'needsSignature')::boolean, false);
  v_reason := coalesce((p_def->>'reasonWhenBackwards')::boolean, (p_cur->>'reasonWhenBackwards')::boolean, true);
  v_required := coalesce(p_def->'requiredFields', p_cur->'requiredFields', '[]'::jsonb);
  v_moved := coalesce(p_def->>'movedBy', p_cur->>'movedBy', 'editors');
  IF v_signature AND NOT v_review THEN
    RAISE EXCEPTION 'a signature needs a review first' USING ERRCODE = '22023';
  END IF;
  IF v_review AND NOT ('review' = ANY(v_set_by) AND 'approval' = ANY(v_set_by)) THEN
    RAISE EXCEPTION 'a workflow that needs a review needs a status set by sending for review and one set by an approval' USING ERRCODE = '22023';
  END IF;
  IF v_signature AND NOT 'signature' = ANY(v_set_by) THEN
    RAISE EXCEPTION 'a workflow that needs a signature needs a status set by the signature' USING ERRCODE = '22023';
  END IF;
  IF v_moved NOT IN ('editors', 'owner_assignee') THEN
    RAISE EXCEPTION 'movedBy is editors or owner_assignee' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(v_required) <> 'array' THEN
    RAISE EXCEPTION 'requiredFields is a list' USING ERRCODE = '22023';
  END IF;
  FOR v_field IN SELECT jsonb_array_elements_text(v_required) LOOP
    IF v_field NOT IN ('assignee', 'reviewer', 'project', 'planned_end') THEN
      RAISE EXCEPTION 'a required field is assignee, reviewer, project or planned_end (%)', v_field USING ERRCODE = '22023';
    END IF;
  END LOOP;
  RETURN jsonb_build_object(
    'statuses', v_out,
    'needsReview', v_review,
    'needsSignature', v_signature,
    'reasonWhenBackwards', v_reason,
    'requiredFields', (SELECT coalesce(jsonb_agg(DISTINCT f), '[]'::jsonb) FROM jsonb_array_elements_text(v_required) f),
    'movedBy', v_moved);
END $$;
--> statement-breakpoint
--> statement-breakpoint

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

  -- No edit makes work done, reviewed or signed that was not (see the top of this file).
  PERFORM internal.workflow_assert_kept_statuses(v_workspace, p_kind, v_norm->'statuses', (v_norm->>'needsReview')::boolean);
  v_moves := internal.workflow_remap_plan(v_workspace, p_kind, v_norm->'statuses', p_overrides, (v_norm->>'needsReview')::boolean);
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
--> statement-breakpoint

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
    PERFORM internal.workflow_assert_kept_statuses(v_workspace, p_kind, v_target->'statuses', (v_target->>'needsReview')::boolean);
    v_moves := internal.workflow_remap_plan(v_workspace, p_kind, v_target->'statuses', NULL, (v_target->>'needsReview')::boolean);
  ELSIF p_kind IS NOT NULL AND EXISTS (
      SELECT 1 FROM api.record_workflows w WHERE w.workspace_id = v_workspace AND w.kind = p_kind) THEN
    -- What the kind would follow without its own: the default, or the built-in.
    v_removal := true;
    v_target := coalesce(
      (SELECT internal.record_workflow_json(w, p_kind, 'workspace')
         FROM api.record_workflows w WHERE w.workspace_id = v_workspace AND w.kind IS NULL),
      internal.builtin_record_workflow(v_workspace, p_kind));
    PERFORM internal.workflow_assert_kept_statuses(v_workspace, p_kind, v_target->'statuses', (v_target->>'needsReview')::boolean);
    v_moves := internal.workflow_remap_plan(v_workspace, p_kind, v_target->'statuses', NULL, (v_target->>'needsReview')::boolean);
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
