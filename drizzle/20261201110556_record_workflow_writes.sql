-- Changing a record workflow: save a kind's own workflow, start it from a
-- preset, hand a kind back to the workspace default, and preview what a change
-- does to the records that exist.
--
-- Every write needs the Workflows settings area (manage), for a person in the
-- app and for a token alike (a token acts as the person it belongs to). Taking
-- review or signatures away from a regulated lab is a separate guard: only an
-- admin, in the app, with a reason that goes to the audit log.
--
-- Records sitting in a status the new workflow no longer has move to a status
-- in the same category (or one the caller names), in the same transaction.

-- Change events about workflows.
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
  IF position('''record_workflow''' IN v_def) = 0 THEN
    v_def := replace(v_def, '::text]', '::text, ''record_workflow''::text]');
    EXECUTE 'ALTER TABLE api.change_events DROP CONSTRAINT chk_change_events_entity_type';
    EXECUTE 'ALTER TABLE api.change_events ADD CONSTRAINT chk_change_events_entity_type ' || v_def;
  END IF;
END $$;
--> statement-breakpoint

-- What the caller may do in the Workflows settings area: none, view or manage.
-- A token resolves the level of the person it belongs to (api.settings_access_level
-- answers none for every token).
CREATE FUNCTION internal.workflow_access_level(p_workspace_id uuid) RETURNS text
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_role text;
  v_level text;
BEGIN
  IF p_workspace_id IS NULL
     OR api.current_workspace_id() IS DISTINCT FROM p_workspace_id
     OR api.current_user_id() IS NULL THEN
    RETURN 'none';
  END IF;
  IF coalesce(api.claim_probe()->>'role', '') <> 'api_client' THEN
    RETURN api.settings_access_level(p_workspace_id, 'workflows');
  END IF;
  SELECT m.role INTO v_role
    FROM api.workspace_memberships m
   WHERE m.workspace_id = p_workspace_id AND m.user_id = api.current_user_id() AND m.suspended_at IS NULL;
  IF v_role IS NULL THEN RETURN 'none'; END IF;
  IF v_role = 'owner' THEN RETURN 'manage'; END IF;
  SELECT s.level INTO v_level
    FROM api.settings_access s
   WHERE s.workspace_id = p_workspace_id AND s.area = 'workflows' AND s.role = v_role;
  RETURN coalesce(v_level, internal.settings_access_default('workflows', v_role));
END $$;
ALTER FUNCTION internal.workflow_access_level(uuid) OWNER TO migrator;
REVOKE ALL ON FUNCTION internal.workflow_access_level(uuid) FROM PUBLIC;

-- Whether the caller is an admin (or owner) acting in the app: the only one
-- who may take review or signatures away from a regulated lab.
CREATE FUNCTION internal.workflow_guard_allowed(p_workspace_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT internal.is_person_in_app()
     AND EXISTS (SELECT 1 FROM api.workspace_memberships m
                  WHERE m.workspace_id = p_workspace_id AND m.user_id = api.current_user_id()
                    AND m.suspended_at IS NULL AND m.role IN ('owner', 'admin'))
$$;
ALTER FUNCTION internal.workflow_guard_allowed(uuid) OWNER TO migrator;
REVOKE ALL ON FUNCTION internal.workflow_guard_allowed(uuid) FROM PUBLIC;

-- The read now answers canManage for a token too.
CREATE OR REPLACE FUNCTION api.record_workflow(p_kind text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_workspace uuid := api.current_workspace_id();
  v jsonb;
BEGIN
  IF v_workspace IS NULL THEN
    RAISE EXCEPTION 'no active workspace' USING ERRCODE = '42501';
  END IF;
  IF nullif(btrim(coalesce(p_kind, '')), '') IS NULL THEN
    RAISE EXCEPTION 'a record kind is required' USING ERRCODE = '22023';
  END IF;
  IF NOT internal.record_kind_has_workflow(p_kind) THEN
    RAISE EXCEPTION '% records keep their own states and have no workflow', p_kind USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM api.model_kinds m WHERE m.record_kind = p_kind)
     AND NOT EXISTS (SELECT 1 FROM api.record_models m WHERE m.workspace_id = v_workspace AND m.key = p_kind) THEN
    RAISE EXCEPTION 'unknown record kind %', p_kind USING ERRCODE = '22023';
  END IF;
  v := internal.resolve_record_workflow(v_workspace, p_kind);
  RETURN v || jsonb_build_object('canManage', internal.workflow_access_level(v_workspace) = 'manage');
END $$;

-- A kind the workspace has (or null for the workspace default).
CREATE FUNCTION internal.check_workflow_kind(p_workspace_id uuid, p_kind text) RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
  IF p_kind IS NULL THEN RETURN; END IF;
  IF NOT internal.record_kind_has_workflow(p_kind) THEN
    RAISE EXCEPTION '% records keep their own states and have no workflow', p_kind USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM api.model_kinds m WHERE m.record_kind = p_kind)
     AND NOT EXISTS (SELECT 1 FROM api.record_models m WHERE m.workspace_id = p_workspace_id AND m.key = p_kind) THEN
    RAISE EXCEPTION 'unknown record kind %', p_kind USING ERRCODE = '22023';
  END IF;
END $$;
ALTER FUNCTION internal.check_workflow_kind(uuid, text) OWNER TO migrator;
REVOKE ALL ON FUNCTION internal.check_workflow_kind(uuid, text) FROM PUBLIC;

-- The three starting points. Every preset keeps the keys records already use
-- (draft, in_progress, in_review, approved, completed ...) so a lab that
-- starts from one rarely has records to move.
CREATE FUNCTION internal.record_workflow_preset(p_preset text) RETURNS jsonb
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
DECLARE
  v_draft jsonb := jsonb_build_object('key', 'draft', 'label', 'Draft', 'category', 'not_started', 'isInitial', true);
  v_progress jsonb := jsonb_build_object('key', 'in_progress', 'label', 'In progress', 'category', 'active');
  v_hold jsonb := jsonb_build_object('key', 'on_hold', 'label', 'On hold', 'category', 'active');
  v_returned jsonb := jsonb_build_object('key', 'returned', 'label', 'Changes requested', 'category', 'active', 'setBy', 'return');
  v_review jsonb := jsonb_build_object('key', 'in_review', 'label', 'In review', 'category', 'in_review', 'setBy', 'review');
  v_cancelled jsonb := jsonb_build_object('key', 'cancelled', 'label', 'Cancelled', 'category', 'cancelled');
BEGIN
  CASE p_preset
    WHEN 'simple' THEN
      RETURN jsonb_build_object(
        'statuses', jsonb_build_array(
          jsonb_build_object('key', 'draft', 'label', 'To do', 'category', 'not_started', 'isInitial', true),
          v_progress, v_hold,
          jsonb_build_object('key', 'completed', 'label', 'Done', 'category', 'done'),
          v_cancelled),
        'needsReview', false, 'needsSignature', false, 'reasonWhenBackwards', false,
        'requiredFields', '[]'::jsonb, 'movedBy', 'editors');
    WHEN 'reviewed' THEN
      RETURN jsonb_build_object(
        'statuses', jsonb_build_array(v_draft, v_progress, v_hold, v_returned, v_review,
          jsonb_build_object('key', 'approved', 'label', 'Approved', 'category', 'done', 'setBy', 'approval'),
          v_cancelled),
        'needsReview', true, 'needsSignature', false, 'reasonWhenBackwards', true,
        'requiredFields', '[]'::jsonb, 'movedBy', 'editors');
    WHEN 'regulated' THEN
      RETURN jsonb_build_object(
        'statuses', jsonb_build_array(v_draft, v_progress, v_hold, v_returned, v_review,
          jsonb_build_object('key', 'awaiting_signature', 'label', 'Awaiting signature', 'category', 'in_review', 'setBy', 'approval'),
          jsonb_build_object('key', 'signed', 'label', 'Signed', 'category', 'done', 'setBy', 'signature'),
          v_cancelled),
        'needsReview', true, 'needsSignature', true, 'reasonWhenBackwards', true,
        'requiredFields', '[]'::jsonb, 'movedBy', 'editors');
    ELSE
      RAISE EXCEPTION 'the presets are simple, reviewed and regulated' USING ERRCODE = '22023';
  END CASE;
END $$;
ALTER FUNCTION internal.record_workflow_preset(text) OWNER TO migrator;
REVOKE ALL ON FUNCTION internal.record_workflow_preset(text) FROM PUBLIC;

-- Checks a workflow someone proposes and returns it in the stored shape:
-- keys made from labels where none are given, the initial status chosen,
-- rules defaulted from the current workflow.
CREATE FUNCTION internal.workflow_normalise(p_def jsonb, p_cur jsonb) RETURNS jsonb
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
     WHERE s.value->>'category' = 'not_started' ORDER BY s.ord LIMIT 1;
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
ALTER FUNCTION internal.workflow_normalise(jsonb, jsonb) OWNER TO migrator;
REVOKE ALL ON FUNCTION internal.workflow_normalise(jsonb, jsonb) FROM PUBLIC;

-- The workflow a kind follows now (null kind: the workspace default, if any).
CREATE FUNCTION internal.workflow_current(p_workspace_id uuid, p_kind text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v api.record_workflows;
BEGIN
  IF p_kind IS NOT NULL THEN
    RETURN internal.resolve_record_workflow(p_workspace_id, p_kind);
  END IF;
  SELECT * INTO v FROM api.record_workflows w WHERE w.workspace_id = p_workspace_id AND w.kind IS NULL;
  IF v.id IS NULL THEN RETURN NULL; END IF;
  RETURN internal.record_workflow_json(v, NULL, 'workspace');
END $$;
ALTER FUNCTION internal.workflow_current(uuid, text) OWNER TO migrator;
REVOKE ALL ON FUNCTION internal.workflow_current(uuid, text) FROM PUBLIC;

-- How many records sit in each status the kind (or the default) governs.
CREATE FUNCTION internal.workflow_usage(p_workspace_id uuid, p_kind text)
    RETURNS TABLE (status text, category text, n bigint)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT r.status, min(internal.record_status_category(p_workspace_id, r.kind, r.status)), count(*)
    FROM api.records r
   WHERE r.workspace_id = p_workspace_id
     AND internal.record_kind_has_workflow(r.kind)
     AND ((p_kind IS NOT NULL AND r.kind = p_kind)
          OR (p_kind IS NULL AND NOT EXISTS (
                SELECT 1 FROM api.record_workflows w WHERE w.workspace_id = p_workspace_id AND w.kind = r.kind)))
   GROUP BY r.status
$$;
ALTER FUNCTION internal.workflow_usage(uuid, text) OWNER TO migrator;
REVOKE ALL ON FUNCTION internal.workflow_usage(uuid, text) FROM PUBLIC;

-- Where records go when their status is not in the new list: the status the
-- caller names, else one of the same key, else the first status of the same
-- category, else a neighbouring one. Returns [{from, to, count}].
CREATE FUNCTION internal.workflow_remap_plan(p_workspace_id uuid, p_kind text, p_statuses jsonb, p_overrides jsonb) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_keys text[];
  v_moves jsonb := '[]'::jsonb;
  v_use record;
  v_to text;
BEGIN
  SELECT array_agg(s.value->>'key') INTO v_keys FROM jsonb_array_elements(p_statuses) s;
  IF p_overrides IS NOT NULL AND jsonb_typeof(p_overrides) <> 'object' THEN
    RAISE EXCEPTION 'the remap is an object of old status to new status' USING ERRCODE = '22023';
  END IF;
  FOR v_use IN SELECT * FROM internal.workflow_usage(p_workspace_id, p_kind) u ORDER BY u.status LOOP
    CONTINUE WHEN v_use.status = ANY(v_keys);
    v_to := p_overrides->>v_use.status;
    IF v_to IS NOT NULL THEN
      IF NOT v_to = ANY(v_keys) THEN
        RAISE EXCEPTION '% is not a status of the new workflow', v_to USING ERRCODE = '22023';
      END IF;
    ELSE
      SELECT s.value->>'key' INTO v_to
        FROM jsonb_array_elements(p_statuses) WITH ORDINALITY s(value, ord)
       ORDER BY CASE
           WHEN s.value->>'category' = v_use.category THEN 0
           WHEN v_use.category = 'in_review' AND s.value->>'category' = 'active' THEN 1
           WHEN v_use.category = 'active' AND s.value->>'category' = 'not_started' THEN 1
           WHEN v_use.category = 'not_started' AND s.value->>'category' = 'active' THEN 1
           WHEN v_use.category = 'cancelled' AND s.value->>'category' = 'done' THEN 1
           ELSE 9 END, s.ord
       LIMIT 1;
    END IF;
    v_moves := v_moves || jsonb_build_object('from', v_use.status, 'to', v_to, 'count', v_use.n);
  END LOOP;
  RETURN v_moves;
END $$;
ALTER FUNCTION internal.workflow_remap_plan(uuid, text, jsonb, jsonb) OWNER TO migrator;
REVOKE ALL ON FUNCTION internal.workflow_remap_plan(uuid, text, jsonb, jsonb) FROM PUBLIC;

-- Whether a change takes review or signatures away from a lab that has them.
CREATE FUNCTION internal.workflow_loosens(p_workspace_id uuid, p_cur jsonb, p_review boolean, p_signature boolean) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT CASE
    WHEN p_cur IS NULL THEN
      -- No workspace default yet: kinds follow the built-in rules.
      internal.is_regulated_lab(p_workspace_id)
      AND (NOT p_review OR (internal.review_requires_signature(p_workspace_id) AND NOT p_signature))
    ELSE
      ((p_cur->>'needsSignature')::boolean AND NOT p_signature)
      OR (internal.is_regulated_lab(p_workspace_id) AND (p_cur->>'needsReview')::boolean AND NOT p_review)
  END
$$;
ALTER FUNCTION internal.workflow_loosens(uuid, jsonb, boolean, boolean) OWNER TO migrator;
REVOKE ALL ON FUNCTION internal.workflow_loosens(uuid, jsonb, boolean, boolean) FROM PUBLIC;

-- The one writer: checks access, applies the guard, moves the records,
-- stores the workflow and tells the audit log and webhooks.
-- p_def NULL with p_delete hands a kind back to the workspace default.
CREATE FUNCTION internal.write_record_workflow(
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
  FOR v_move IN SELECT value FROM jsonb_array_elements(v_moves) LOOP
    UPDATE api.records r SET status = v_move->>'to'
     WHERE r.workspace_id = v_workspace AND r.status = v_move->>'from'
       AND internal.record_kind_has_workflow(r.kind)
       AND ((p_kind IS NOT NULL AND r.kind = p_kind)
            OR (p_kind IS NULL AND NOT EXISTS (
                  SELECT 1 FROM api.record_workflows w WHERE w.workspace_id = v_workspace AND w.kind = r.kind)));
    v_moved := v_moved + (v_move->>'count')::bigint;
  END LOOP;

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
ALTER FUNCTION internal.write_record_workflow(text, jsonb, text, jsonb, text, integer, boolean) OWNER TO migrator;
REVOKE ALL ON FUNCTION internal.write_record_workflow(text, jsonb, text, jsonb, text, integer, boolean) FROM PUBLIC;

CREATE FUNCTION api.save_record_workflow(
    p_kind text,
    p_workflow jsonb,
    p_expected_version integer DEFAULT NULL,
    p_remap jsonb DEFAULT NULL,
    p_reason text DEFAULT NULL
) RETURNS jsonb
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT internal.write_record_workflow(p_kind, p_workflow, 'custom', p_remap, p_reason, p_expected_version, false)
$$;
ALTER FUNCTION api.save_record_workflow(text, jsonb, integer, jsonb, text) OWNER TO migrator;
REVOKE ALL ON FUNCTION api.save_record_workflow(text, jsonb, integer, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.save_record_workflow(text, jsonb, integer, jsonb, text) TO authenticated, api_client;

CREATE FUNCTION api.apply_record_workflow_preset(
    p_kind text,
    p_preset text,
    p_remap jsonb DEFAULT NULL,
    p_reason text DEFAULT NULL
) RETURNS jsonb
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT internal.write_record_workflow(p_kind, internal.record_workflow_preset(p_preset), p_preset, p_remap, p_reason, NULL, false)
$$;
ALTER FUNCTION api.apply_record_workflow_preset(text, text, jsonb, text) OWNER TO migrator;
REVOKE ALL ON FUNCTION api.apply_record_workflow_preset(text, text, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.apply_record_workflow_preset(text, text, jsonb, text) TO authenticated, api_client;

CREATE FUNCTION api.remove_record_workflow(
    p_kind text,
    p_remap jsonb DEFAULT NULL,
    p_reason text DEFAULT NULL
) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
  IF p_kind IS NULL THEN
    RAISE EXCEPTION 'give a record kind: the workspace default is replaced, not removed' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM api.record_workflows w
                  WHERE w.workspace_id = api.current_workspace_id() AND w.kind = p_kind) THEN
    IF internal.workflow_access_level(api.current_workspace_id()) <> 'manage' THEN
      RAISE EXCEPTION 'Changing workflows needs the Workflows setting (manage). An owner can give a role that in Members and roles.' USING ERRCODE = '42501';
    END IF;
    RETURN api.record_workflow(p_kind) || jsonb_build_object('recordsMoved', 0, 'moves', '[]'::jsonb);
  END IF;
  RETURN internal.write_record_workflow(p_kind, NULL, NULL, p_remap, p_reason, NULL, true);
END $$;
ALTER FUNCTION api.remove_record_workflow(text, jsonb, text) OWNER TO migrator;
REVOKE ALL ON FUNCTION api.remove_record_workflow(text, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.remove_record_workflow(text, jsonb, text) TO authenticated, api_client;

-- What a change would do before it is made: the workflow a preset gives, how
-- many records sit in each current status, and where they would go.
CREATE FUNCTION api.record_workflow_preview(p_kind text, p_preset text DEFAULT NULL) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_workspace uuid := api.current_workspace_id();
  v_cur jsonb;
  v_target jsonb;
  v_moves jsonb := '[]'::jsonb;
  v_counts jsonb;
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
    'needsReason', CASE WHEN p_preset IS NULL THEN false ELSE internal.workflow_loosens(v_workspace, v_cur,
        (v_target->>'needsReview')::boolean, (v_target->>'needsSignature')::boolean) END);
END $$;
ALTER FUNCTION api.record_workflow_preview(text, text) OWNER TO migrator;
REVOKE ALL ON FUNCTION api.record_workflow_preview(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.record_workflow_preview(text, text) TO authenticated, api_client;

-- Every kind with a workflow, what it follows and how many records it has: the
-- left side of Settings > Workflows.
CREATE FUNCTION api.record_workflow_overview() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_workspace uuid := api.current_workspace_id();
  v_level text;
BEGIN
  IF v_workspace IS NULL THEN
    RAISE EXCEPTION 'no active workspace' USING ERRCODE = '42501';
  END IF;
  v_level := internal.workflow_access_level(v_workspace);
  IF v_level = 'none' THEN
    RAISE EXCEPTION 'Workflows are for roles with the Workflows setting.' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'level', v_level,
    'canManage', v_level = 'manage',
    'regulatedLab', internal.is_regulated_lab(v_workspace),
    'default', internal.workflow_current(v_workspace, NULL),
    'kinds', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
               'kind', k.kind,
               'label', k.label,
               'source', w.value->>'source',
               'preset', w.value->>'preset',
               'statusCount', jsonb_array_length(w.value->'statuses'),
               'records', (SELECT count(*) FROM api.records r
                            WHERE r.workspace_id = v_workspace AND r.kind = k.kind AND r.deleted_at IS NULL))
             ORDER BY k.position, k.label), '[]'::jsonb)
        FROM (
          SELECT m.record_kind AS kind, m.label, 0 AS position
            FROM api.model_kinds m
           WHERE m.record_kind IS NOT NULL AND internal.record_kind_has_workflow(m.record_kind)
          UNION ALL
          SELECT rm.key, rm.name, 1
            FROM api.record_models rm
           WHERE rm.workspace_id = v_workspace AND rm.lifecycle <> 'retired'
             AND internal.record_kind_has_workflow(rm.key)
        ) k
        CROSS JOIN LATERAL (SELECT internal.resolve_record_workflow(v_workspace, k.kind) AS value) w));
END $$;
ALTER FUNCTION api.record_workflow_overview() OWNER TO migrator;
REVOKE ALL ON FUNCTION api.record_workflow_overview() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.record_workflow_overview() TO authenticated, api_client;

INSERT INTO internal.webhook_event_names (name) VALUES ('record_workflow.updated')
ON CONFLICT DO NOTHING;

INSERT INTO internal.pipeline_trigger_events (name) VALUES ('record_workflow.updated')
ON CONFLICT DO NOTHING;

-- The pipeline actions. Mirrors src/features/record-workflows/operations.ts.
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('record_workflow_overview', '{"operation":"record_workflow_overview","rpc":"record_workflow_overview","label":"List record workflows","description":"Lists every kind of record that has a workflow with what it follows (`kind`, `built_in` or `workspace` or its own), its preset, its number of statuses and how many records it has, plus the workspace default workflow when there is one, whether the lab is regulated and what the caller may do (`level`: `view` or `manage`). Needs the Workflows setting (view or manage).","arguments":[]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('record_workflow_preview', '{"operation":"record_workflow_preview","rpc":"record_workflow_preview","label":"Preview a record workflow change","description":"Returns how many records sit in each status a kind follows now (`counts`) and, with a preset (`simple`, `reviewed` or `regulated`), the workflow it would give (`workflow`), where each record would move (`moves`, `from` and `to` with their labels and the number of records) and whether the change needs a reason (`needsReason`). Changes nothing. Needs the Workflows setting (view or manage).","arguments":[{"name":"p_kind","type":"text","required":true,"nullable":true},{"name":"p_preset","type":"text","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('save_record_workflow', '{"operation":"save_record_workflow","rpc":"save_record_workflow","label":"Save a record workflow","description":"Gives a kind of record its own workflow, or changes it, from the whole list of statuses and the rules: `{\"statuses\": [{\"key\"?, \"label\", \"category\", \"isInitial\"?, \"setBy\"?}], \"needsReview\"?, \"needsSignature\"?, \"reasonWhenBackwards\"?, \"requiredFields\"?, \"movedBy\"?}`. Keep a status''s `key` to keep it (records store the key); a status without one is new. Rules left out keep their current value. Records in a status that is no longer listed move in the same call. Returns the workflow, `recordsMoved` and `moves`. Needs the Workflows setting (manage). A token acts as the person it belongs to. Sends `record_workflow.updated`.","arguments":[{"name":"p_kind","type":"text","required":true,"nullable":true},{"name":"p_workflow","type":"jsonb","required":true,"nullable":false},{"name":"p_expected_version","type":"integer","required":false,"nullable":true},{"name":"p_remap","type":"jsonb","required":false,"nullable":true},{"name":"p_reason","type":"text","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('apply_record_workflow_preset', '{"operation":"apply_record_workflow_preset","rpc":"apply_record_workflow_preset","label":"Start a record workflow from a preset","description":"Replaces what a kind follows with a preset: `simple` (work starts and finishes, no review), `reviewed` (someone else approves) or `regulated` (review, then an electronic signature that locks the record). Records in a status the preset lacks move to the first status of the same category, or where `p_remap` says; preview it first with `record_workflow_preview`. Returns the workflow, `recordsMoved` and `moves`. Needs the Workflows setting (manage). A token acts as the person it belongs to. Sends `record_workflow.updated`.","arguments":[{"name":"p_kind","type":"text","required":true,"nullable":true},{"name":"p_preset","type":"text","required":true,"nullable":false},{"name":"p_remap","type":"jsonb","required":false,"nullable":true},{"name":"p_reason","type":"text","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('remove_record_workflow', '{"operation":"remove_record_workflow","rpc":"remove_record_workflow","label":"Use the workspace default workflow","description":"Removes a kind''s own workflow so it follows the workspace default (or the built-in workflow when there is none). Records in a status the default lacks move to the first status of the same category, or where `p_remap` says. Returns the workflow the kind follows now, `recordsMoved` and `moves`. Needs the Workflows setting (manage). A token acts as the person it belongs to. Sends `record_workflow.updated`.","arguments":[{"name":"p_kind","type":"text","required":true,"nullable":false},{"name":"p_remap","type":"jsonb","required":false,"nullable":true},{"name":"p_reason","type":"text","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
