-- Move records by their workflow.
--
-- `api.move_record` moves a record to any status of the workflow its kind
-- follows and enforces the workflow's rules: a status that only a review,
-- an approval or a signature may set is refused here, a workflow that needs
-- review reaches `done` only through its approval, going back to an earlier
-- category needs a reason, the required fields must be filled before a
-- record leaves not-started, and a workflow that lets only the owner or
-- assignee move records says so. A signed record (locked_at) stays locked.
--
-- Built-in workflows keep today's behaviour exactly: an experiment still
-- moves through `set_experiment_status` and its fixed transitions, a protocol
-- or notebook template through `transition_record_status` and its list. A
-- workspace or kind workflow that a lab wrote takes over both functions, so
-- the same rules apply wherever a status is changed.
--
-- Every move sends `record.status_changed` (a change event with the effect
-- `status_changed`) carrying the status, its category, where it came from and
-- the reason.

-- Where a category sits on the way to done. Cancelled ends the road like done
-- does, so going from one to the other is not "going back".
CREATE FUNCTION internal.workflow_category_rank(p_category text) RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  SELECT CASE p_category
    WHEN 'not_started' THEN 0 WHEN 'active' THEN 1 WHEN 'in_review' THEN 2
    WHEN 'done' THEN 3 WHEN 'cancelled' THEN 3 ELSE 1 END
$$;
--> statement-breakpoint
ALTER FUNCTION internal.workflow_category_rank(text) OWNER TO migrator;
--> statement-breakpoint

-- Whether a required field has a value on the record: a column the record
-- itself has (title, project, tags) or one of its custom fields.
CREATE FUNCTION internal.record_field_filled(p_record api.records, p_key text) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  SELECT CASE p_key
    WHEN 'title' THEN nullif(btrim(p_record.title), '') IS NOT NULL
    WHEN 'project' THEN p_record.project_id IS NOT NULL
    WHEN 'project_id' THEN p_record.project_id IS NOT NULL
    WHEN 'tags' THEN cardinality(p_record.tags) > 0
    WHEN 'planned_end' THEN p_record.planned_end IS NOT NULL
    ELSE p_record.custom_fields ? p_key
         AND p_record.custom_fields -> p_key NOT IN ('null'::jsonb, '[]'::jsonb, '{}'::jsonb, '""'::jsonb)
         AND nullif(btrim(p_record.custom_fields ->> p_key), '') IS NOT NULL
  END
$$;
--> statement-breakpoint
ALTER FUNCTION internal.record_field_filled(api.records, text) OWNER TO migrator;
--> statement-breakpoint

-- The one engine for a move by a workflow's rules. The record is locked by
-- the caller. `p_workflow` is the resolved workflow (internal.resolve_record_workflow).
CREATE FUNCTION internal.apply_workflow_move(p_record api.records, p_workflow jsonb, p_to_status text, p_reason text) RETURNS api.records
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_record api.records := p_record;
  v_target jsonb;
  v_from_category text;
  v_to_category text;
  v_set_by text;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_key text;
  v_missing text[] := '{}';
BEGIN
  IF NOT api.is_workspace_writer(v_record.workspace_id) THEN
    RAISE EXCEPTION 'capability required: workspace write' USING ERRCODE = '42501';
  END IF;
  SELECT s INTO v_target
    FROM jsonb_array_elements(p_workflow -> 'statuses') s
   WHERE s ->> 'key' = p_to_status;
  IF v_target IS NULL THEN
    RAISE EXCEPTION '% is not a status of this workflow', coalesce(p_to_status, 'that status') USING ERRCODE = '22023';
  END IF;
  IF v_record.status = p_to_status THEN
    RAISE EXCEPTION 'the record already has that status' USING ERRCODE = '22023';
  END IF;
  v_to_category := v_target ->> 'category';
  v_set_by := v_target ->> 'setBy';
  IF v_set_by IN ('review', 'return', 'approval') THEN
    RAISE EXCEPTION 'the review sets this status; send the record for review' USING ERRCODE = 'SB116';
  ELSIF v_set_by = 'signature' THEN
    RAISE EXCEPTION 'signing sets this status; sign the record' USING ERRCODE = 'SB116';
  END IF;
  IF (p_workflow ->> 'needsReview')::boolean AND v_to_category = 'done' THEN
    RAISE EXCEPTION 'this workflow finishes records through review; send the record for review' USING ERRCODE = 'SB116';
  END IF;
  IF v_record.locked_at IS NOT NULL THEN
    RAISE EXCEPTION 'record is locked; create an amendment instead' USING ERRCODE = 'SB112';
  END IF;
  IF v_record.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'archived records are frozen; restore before moving' USING ERRCODE = 'SB004';
  END IF;
  IF p_workflow ->> 'movedBy' = 'owner_assignee'
     AND api.current_user_id() IS DISTINCT FROM v_record.created_by_user_id
     AND api.current_user_id() IS DISTINCT FROM v_record.reviewer_user_id
     AND NOT api.has_settings_access(v_record.workspace_id, 'workflows', 'manage') THEN
    RAISE EXCEPTION 'only the owner or assignee moves this record' USING ERRCODE = '42501';
  END IF;
  IF v_record.project_id IS NOT NULL AND NOT internal.can_edit_project(v_record.project_id) THEN
    RAISE EXCEPTION 'project edit authority required' USING ERRCODE = '42501';
  END IF;

  v_from_category := internal.record_status_category(v_record.workspace_id, v_record.kind, v_record.status);

  IF (p_workflow ->> 'reasonWhenBackwards')::boolean
     AND internal.workflow_category_rank(v_to_category) < internal.workflow_category_rank(v_from_category)
     AND (v_reason IS NULL OR length(v_reason) > 2000) THEN
    RAISE EXCEPTION 'a reason is required to move back to %', replace(v_to_category, '_', ' ') USING ERRCODE = '22023';
  END IF;
  IF v_reason IS NOT NULL AND length(v_reason) > 2000 THEN
    RAISE EXCEPTION 'the reason is too long' USING ERRCODE = '22023';
  END IF;

  IF v_from_category = 'not_started' AND v_to_category <> 'not_started' THEN
    FOR v_key IN SELECT jsonb_array_elements_text(p_workflow -> 'requiredFields') LOOP
      IF NOT internal.record_field_filled(v_record, v_key) THEN
        v_missing := v_missing || v_key;
      END IF;
    END LOOP;
    IF cardinality(v_missing) > 0 THEN
      RAISE EXCEPTION 'fill in % before starting', array_to_string(v_missing, ', ') USING ERRCODE = 'SB111';
    END IF;
  END IF;

  UPDATE api.records
     SET status = p_to_status,
         metadata_version = metadata_version + 1,
         updated_at = now(),
         updated_by_user_id = api.current_user_id()
   WHERE id = v_record.id
  RETURNING * INTO v_record;
  PERFORM internal.emit_change_event(v_record.workspace_id, 'record', v_record.id, 'update',
    v_record.id, v_record.project_id,
    jsonb_build_object('effect', 'status_changed', 'kind', v_record.kind,
      'status', p_to_status, 'category', v_to_category,
      'fromStatus', p_record.status, 'fromCategory', v_from_category,
      'reason', coalesce(v_reason, ''), 'workflowSource', p_workflow ->> 'source'));
  RETURN v_record;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.apply_workflow_move(api.records, jsonb, text, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.apply_workflow_move(api.records, jsonb, text, text) FROM PUBLIC;
--> statement-breakpoint
-- Called by the API functions below, which run as the caller; it checks the
-- caller may write before it moves anything.
GRANT EXECUTE ON FUNCTION internal.apply_workflow_move(api.records, jsonb, text, text) TO authenticated, api_client;
--> statement-breakpoint

-- Move a record to a status of its workflow.
CREATE FUNCTION api.move_record(p_record_id uuid, p_to_status text, p_expected_metadata_version bigint, p_reason text DEFAULT NULL) RETURNS api.records
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_record api.records;
  v_workflow jsonb;
BEGIN
  SELECT * INTO v_record FROM api.records
   WHERE id = p_record_id AND deleted_at IS NULL FOR UPDATE;
  IF v_record.id IS NULL OR v_record.workspace_id IS DISTINCT FROM api.current_workspace_id() THEN
    RAISE EXCEPTION 'record not found' USING ERRCODE = 'SB036';
  END IF;
  IF NOT internal.record_kind_has_workflow(v_record.kind) THEN
    RAISE EXCEPTION '% records keep their own states and have no workflow', v_record.kind USING ERRCODE = '22023';
  END IF;
  IF NOT api.is_workspace_writer(v_record.workspace_id) THEN
    RAISE EXCEPTION 'capability required: workspace write' USING ERRCODE = '42501';
  END IF;
  IF p_expected_metadata_version IS NULL
     OR p_expected_metadata_version IS DISTINCT FROM v_record.metadata_version THEN
    RAISE EXCEPTION 'stale Record metadata revision' USING ERRCODE = 'SB001';
  END IF;
  v_workflow := internal.resolve_record_workflow(v_record.workspace_id, v_record.kind);
  -- Today's workflows keep today's rules: an experiment's fixed moves and
  -- the templates' list. The functions below hand a lab's own workflow back
  -- to apply_workflow_move, so there is no loop.
  IF v_workflow ->> 'source' = 'built_in' THEN
    IF v_record.kind = 'experiment' THEN
      RETURN api.set_experiment_status(p_record_id, p_expected_metadata_version, p_to_status, p_reason);
    ELSIF v_record.kind IN ('protocol_template', 'notebook_template') THEN
      RETURN api.transition_record_status(p_record_id, p_to_status, p_expected_metadata_version::integer);
    END IF;
  END IF;
  RETURN internal.apply_workflow_move(v_record, v_workflow, p_to_status, p_reason);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.move_record(uuid, text, bigint, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.move_record(uuid, text, bigint, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.move_record(uuid, text, bigint, text) TO authenticated, api_client;
--> statement-breakpoint

-- An experiment's status change, now following the workflow when the lab has
-- written one. Without one it is exactly what it was (0051).
CREATE OR REPLACE FUNCTION api.set_experiment_status(p_record_id uuid, p_expected_metadata_version bigint, p_status text, p_reason text) RETURNS api.records
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_record api.records;
  v_workflow jsonb;
  v_from text;
BEGIN
  SELECT * INTO v_record FROM api.records
   WHERE id = p_record_id AND deleted_at IS NULL FOR UPDATE;
  IF v_record.id IS NULL THEN
    RAISE EXCEPTION 'record not found' USING ERRCODE = 'SB036';
  END IF;
  v_from := v_record.status;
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
  v_workflow := internal.resolve_record_workflow(v_record.workspace_id, 'experiment');
  IF v_workflow ->> 'source' <> 'built_in' THEN
    RETURN internal.apply_workflow_move(v_record, v_workflow, p_status, p_reason);
  END IF;
  IF p_status IS NULL
     OR p_status NOT IN ('draft', 'in_progress', 'on_hold', 'in_review', 'returned', 'approved', 'completed') THEN
    RAISE EXCEPTION 'invalid experiment status' USING ERRCODE = '22023';
  END IF;
  IF v_record.status = p_status THEN
    RAISE EXCEPTION 'experiment already has that status' USING ERRCODE = '22023';
  END IF;
  IF p_status IN ('in_review', 'returned', 'approved') THEN
    RAISE EXCEPTION 'the review sets this status; submit the notebook for review' USING ERRCODE = 'SB116';
  END IF;
  IF p_status = 'completed' AND internal.is_regulated_lab(v_record.workspace_id) THEN
    RAISE EXCEPTION 'this lab finishes experiments through review; submit the notebook for review' USING ERRCODE = 'SB116';
  END IF;
  IF p_status = 'in_progress' AND v_record.status = 'draft' THEN
    RAISE EXCEPTION 'start an experiment with api.start_experiment' USING ERRCODE = 'SB109';
  END IF;
  IF NOT (
       (v_record.status = 'in_progress' AND p_status IN ('in_review', 'on_hold', 'completed'))
    OR (v_record.status = 'on_hold' AND p_status = 'in_progress')
    OR (v_record.status = 'in_review' AND p_status IN ('returned', 'approved'))
    OR (v_record.status = 'returned' AND p_status = 'in_progress')
    OR (v_record.status = 'approved' AND p_status = 'in_progress')
    OR (v_record.status = 'completed' AND p_status = 'in_progress')
  ) THEN
    RAISE EXCEPTION 'illegal experiment status transition' USING ERRCODE = 'SB111';
  END IF;
  IF v_record.locked_at IS NOT NULL THEN
    RAISE EXCEPTION 'record is locked; create an amendment instead' USING ERRCODE = 'SB112';
  END IF;
  IF p_status IN ('returned', 'approved') THEN
    IF v_record.project_id IS NULL OR NOT internal.can_review_project(v_record.project_id) THEN
      RAISE EXCEPTION 'project review authority required' USING ERRCODE = '42501';
    END IF;
  ELSE
    IF v_record.project_id IS NULL OR NOT internal.can_edit_project(v_record.project_id) THEN
      RAISE EXCEPTION 'project edit authority required' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF v_record.status <> 'draft'
     AND (p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 2000) THEN
    RAISE EXCEPTION 'a transition reason is required' USING ERRCODE = '22023';
  END IF;

  UPDATE api.records
     SET status = p_status,
         metadata_version = metadata_version + 1,
         updated_at = now(),
         updated_by_user_id = api.current_user_id()
   WHERE id = v_record.id
  RETURNING * INTO v_record;
  PERFORM internal.emit_change_event(v_record.workspace_id, 'record', v_record.id, 'update',
    v_record.id, v_record.project_id,
    jsonb_build_object('effect', 'status_changed', 'kind', v_record.kind,
      'status', p_status,
      'category', internal.record_status_category(v_record.workspace_id, v_record.kind, p_status),
      'fromStatus', v_from,
      'fromCategory', internal.record_status_category(v_record.workspace_id, v_record.kind, v_from),
      'reason', btrim(coalesce(p_reason, '')), 'workflowSource', 'built_in'));
  RETURN v_record;
END $$;
--> statement-breakpoint

-- Templates and the other kinds that move through the shared allowlist follow
-- the lab's own workflow when it has written one; without one the list below
-- is exactly what it was (20261123154503).
CREATE OR REPLACE FUNCTION api.transition_record_status(p_record_id uuid, p_target_status text, p_expected_metadata_version integer) RETURNS api.records
    LANGUAGE plpgsql
    AS $$
DECLARE
  v_row "api"."records";
  v_allowed text[];
  v_transition_key text;
  v_workflow jsonb;
BEGIN
  SELECT * INTO v_row FROM "api"."records" WHERE id = p_record_id FOR UPDATE;
  IF v_row IS NULL THEN
    RAISE EXCEPTION 'record not found in active workspace' USING ERRCODE = '42501';
  END IF;
  IF v_row.metadata_version <> p_expected_metadata_version THEN
    RAISE EXCEPTION 'metadata version mismatch: expected %, got %',
      p_expected_metadata_version, v_row.metadata_version USING ERRCODE = 'SB001';
  END IF;
  IF v_row.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'archived records are frozen; restore before transitioning'
      USING ERRCODE = 'SB004';
  END IF;

  v_workflow := internal.resolve_record_workflow(v_row.workspace_id, v_row.kind);
  IF v_workflow IS NOT NULL AND v_workflow ->> 'source' <> 'built_in' THEN
    RETURN internal.apply_workflow_move(v_row, v_workflow, p_target_status, NULL);
  END IF;

  v_transition_key := v_row.kind || ':' || v_row.status || '->' || p_target_status;
  v_allowed := ARRAY[
    'sample:available->reserved',
    'sample:available->consumed',
    'sample:available->quarantined',
    'sample:reserved->available',
    'sample:reserved->consumed',
    'sample:quarantined->available',
    'material:available->reserved',
    'material:available->consumed',
    'material:available->quarantined',
    'material:available->expired',
    'material:reserved->available',
    'material:reserved->consumed',
    'material:quarantined->available',
    'protocol_template:draft->active',
    'protocol_template:draft->under_review',
    'protocol_template:under_review->active',
    'protocol_template:under_review->draft',
    'protocol_template:active->draft',
    'notebook_template:draft->validated',
    'notebook_template:validated->draft'
  ];

  IF NOT (v_transition_key = ANY(v_allowed)) THEN
    RAISE EXCEPTION 'invalid status transition for kind %: % -> %',
      v_row.kind, v_row.status, p_target_status USING ERRCODE = 'SB004';
  END IF;

  UPDATE "api"."records"
    SET status = p_target_status,
        metadata_version = v_row.metadata_version + 1,
        updated_by_user_id = "api"."current_user_id"()
    WHERE id = p_record_id
    RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;
--> statement-breakpoint

-- A closed experiment's notebook: approved and finished ones are closed as
-- they were. When the lab wrote its own workflow, a record in a done status
-- is closed, whatever the lab calls the status.
CREATE OR REPLACE FUNCTION internal.trg_blocks_closed_when_approved() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_record_id uuid;
  v_record api.records;
BEGIN
  v_record_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.record_id ELSE NEW.record_id END;
  SELECT * INTO v_record FROM api.records
   WHERE id = v_record_id AND kind = 'experiment' AND deleted_at IS NULL;
  IF v_record.id IS NOT NULL THEN
    IF internal.resolve_record_workflow(v_record.workspace_id, 'experiment') ->> 'source' <> 'built_in' THEN
      IF internal.record_status_category(v_record.workspace_id, 'experiment', v_record.status) = 'done' THEN
        RAISE EXCEPTION 'this experiment is finished; reopen it to change the notebook'
          USING ERRCODE = 'SB116';
      END IF;
    ELSIF v_record.status = 'approved' THEN
      RAISE EXCEPTION 'this experiment is approved; reopen or amend it to change the notebook'
        USING ERRCODE = 'SB116';
    ELSIF v_record.status = 'completed' THEN
      RAISE EXCEPTION 'this experiment is finished; reopen it to change the notebook'
        USING ERRCODE = 'SB116';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
--> statement-breakpoint

-- A review still sets the experiment's status, in the lab's own words: the
-- status its workflow marks as set by the review, the return, or the approval.
-- A withdrawn or rejected review hands the experiment back to the first
-- active status.
CREATE OR REPLACE FUNCTION internal.trg_experiment_status_follows_review() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_next text;
  v_record api.records;
  v_workflow jsonb;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.state IS NOT DISTINCT FROM OLD.state THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_record FROM api.records WHERE id = NEW.record_id AND kind = 'experiment';
  IF v_record.id IS NULL OR v_record.locked_at IS NOT NULL THEN
    RETURN NULL;
  END IF;
  v_workflow := internal.resolve_record_workflow(v_record.workspace_id, 'experiment');
  IF v_workflow ->> 'source' <> 'built_in' THEN
    v_next := CASE NEW.state
      WHEN 'submitted' THEN (SELECT s ->> 'key' FROM jsonb_array_elements(v_workflow -> 'statuses') s WHERE s ->> 'setBy' = 'review' ORDER BY (s ->> 'position')::int LIMIT 1)
      WHEN 'approved' THEN (SELECT s ->> 'key' FROM jsonb_array_elements(v_workflow -> 'statuses') s WHERE s ->> 'setBy' IN ('approval', 'signature') ORDER BY (s ->> 'position')::int LIMIT 1)
      WHEN 'returned' THEN (SELECT s ->> 'key' FROM jsonb_array_elements(v_workflow -> 'statuses') s WHERE s ->> 'setBy' = 'return' ORDER BY (s ->> 'position')::int LIMIT 1)
      WHEN 'withdrawn' THEN (SELECT s ->> 'key' FROM jsonb_array_elements(v_workflow -> 'statuses') s WHERE s ->> 'category' = 'active' ORDER BY (s ->> 'position')::int LIMIT 1)
      WHEN 'rejected' THEN (SELECT s ->> 'key' FROM jsonb_array_elements(v_workflow -> 'statuses') s WHERE s ->> 'category' = 'active' ORDER BY (s ->> 'position')::int LIMIT 1)
    END;
    IF v_next IS NULL OR v_next IS NOT DISTINCT FROM v_record.status
       OR internal.record_status_category(v_record.workspace_id, 'experiment', v_record.status) = 'not_started' THEN
      RETURN NULL;
    END IF;
    UPDATE api.records
       SET status = v_next, metadata_version = metadata_version + 1, updated_at = now()
     WHERE id = v_record.id;
    PERFORM internal.emit_change_event(v_record.workspace_id, 'record', v_record.id, 'update',
      v_record.id, v_record.project_id,
      jsonb_build_object('effect', 'status_changed', 'kind', 'experiment',
        'status', v_next,
        'category', internal.record_status_category(v_record.workspace_id, 'experiment', v_next),
        'fromStatus', v_record.status,
        'fromCategory', internal.record_status_category(v_record.workspace_id, 'experiment', v_record.status),
        'reason', '', 'workflowSource', v_workflow ->> 'source'));
    RETURN NULL;
  END IF;

  v_next := CASE NEW.state
    WHEN 'submitted' THEN 'in_review'
    WHEN 'approved' THEN 'approved'
    WHEN 'returned' THEN 'returned'
    WHEN 'withdrawn' THEN 'in_progress'
    WHEN 'rejected' THEN 'in_progress'
  END;
  IF v_next IS NULL THEN
    RETURN NULL;
  END IF;
  UPDATE api.records
     SET status = v_next,
         metadata_version = metadata_version + 1,
         updated_at = now()
   WHERE id = NEW.record_id
     AND kind = 'experiment'
     AND locked_at IS NULL
     AND status IN ('in_progress', 'in_review', 'returned', 'approved')
     AND status IS DISTINCT FROM v_next;
  RETURN NULL;
END;
$$;
--> statement-breakpoint

-- Pipeline actions for moving a record. The definition must match the
-- operation's generated one exactly (tests/db/pipeline-action-registry.test.ts).
INSERT INTO internal.webhook_event_names (name) VALUES ('record.status_changed')
  ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- A pipeline may start when a record changes status.
INSERT INTO internal.pipeline_trigger_events (name) VALUES ('record.status_changed')
  ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('move_record', '{"operation":"move_record","rpc":"move_record","label":"Move a record to another status","description":"Moves a record to any status of the workflow its kind follows (read it with `record_workflow`) and keeps the rules: a status that only a review, an approval or a signature sets is refused, a workflow that needs review reaches a done status only through its approval, moving back to an earlier category needs a `p_reason`, the workflow''s required fields must be filled before a record leaves not started, and a signed (locked) record stays locked. Built-in workflows keep today''s moves: an experiment''s fixed moves and a template''s list. Returns the record. Sends `record.status_changed`.","arguments":[{"name":"p_record_id","type":"uuid","required":true,"nullable":false},{"name":"p_to_status","type":"text","required":true,"nullable":false},{"name":"p_expected_metadata_version","type":"bigint","required":true,"nullable":false},{"name":"p_reason","type":"text","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
