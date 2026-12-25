-- Bulk changes that run in the background.
--
-- A person picks many records and archives, moves or assigns them. The browser
-- hands the list over once (`start_background_task`); the worker then carries
-- it out in short batches as that person (`run_background_task_batch`), so they
-- can keep working or close the tab, and other people's saves never wait for
-- more than one batch.
--
-- * `background_tasks` is one request, `background_task_items` one record in
--   it with the version the person saw, so a record someone else changed in the
--   meantime is refused ("stale_version") rather than overwritten.
-- * Every change goes through the same functions a single save uses
--   (archive_record, assign_record ...), so permissions, locks, workflows and
--   the audit trail apply per record exactly as before.
-- * One record that fails is listed with a reason; the rest carry on.
-- * Undo is a task of its own (kind `revert`) that puts back what the first one
--   changed, and refuses a record somebody has edited since.

CREATE TABLE api.background_tasks (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES api.workspaces(id) ON DELETE CASCADE,
    kind text NOT NULL,
    params jsonb DEFAULT '{}'::jsonb NOT NULL,
    -- What the records are ("sample", "experiment" ...) or "record" for a mix.
    subject text DEFAULT 'record' NOT NULL,
    state text DEFAULT 'queued' NOT NULL,
    total integer DEFAULT 0 NOT NULL,
    done_count integer DEFAULT 0 NOT NULL,
    failed_count integer DEFAULT 0 NOT NULL,
    started_by_user_id text NOT NULL,
    undo_of_task_id uuid REFERENCES api.background_tasks(id) ON DELETE SET NULL,
    undone_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    -- Last time a batch ran, so the dispatcher can tell a task the worker lost
    -- (a restart) from one that is going on.
    touched_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_background_tasks_kind CHECK (kind IN ('archive', 'restore', 'move_project', 'assign', 'set_field', 'move_location', 'revert')),
    CONSTRAINT chk_background_tasks_state CHECK (state IN ('queued', 'running', 'stopping', 'stopped', 'done')),
    CONSTRAINT chk_background_tasks_total CHECK (total BETWEEN 0 AND 50000)
);
--> statement-breakpoint
ALTER TABLE api.background_tasks OWNER TO migrator;
--> statement-breakpoint
COMMENT ON TABLE api.background_tasks IS 'A bulk change a person asked for, carried out in the background in short batches as that person.';
--> statement-breakpoint
CREATE INDEX idx_background_tasks_open ON api.background_tasks (touched_at) WHERE state IN ('queued', 'running', 'stopping');
--> statement-breakpoint
CREATE INDEX idx_background_tasks_user ON api.background_tasks (workspace_id, started_by_user_id, created_at DESC);
--> statement-breakpoint
ALTER TABLE api.background_tasks ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY background_tasks_select ON api.background_tasks FOR SELECT TO authenticated
    USING (workspace_id = api.current_workspace_id() AND started_by_user_id = api.current_user_id());
--> statement-breakpoint
GRANT SELECT ON TABLE api.background_tasks TO authenticated;
--> statement-breakpoint

CREATE TABLE api.background_task_items (
    task_id uuid NOT NULL REFERENCES api.background_tasks(id) ON DELETE CASCADE,
    seq integer NOT NULL,
    workspace_id uuid NOT NULL REFERENCES api.workspaces(id) ON DELETE CASCADE,
    record_id uuid NOT NULL,
    -- The version the person saw. Null: use whatever is current when it runs.
    expected_version integer,
    state text DEFAULT 'pending' NOT NULL,
    category text,
    message text,
    -- What the record held before, so undo can put it back.
    previous jsonb,
    result_version integer,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    PRIMARY KEY (task_id, seq),
    CONSTRAINT chk_background_task_items_state CHECK (state IN ('pending', 'done', 'failed'))
);
--> statement-breakpoint
ALTER TABLE api.background_task_items OWNER TO migrator;
--> statement-breakpoint
COMMENT ON TABLE api.background_task_items IS 'One record of a background task, with the version the person saw and how it ended.';
--> statement-breakpoint
CREATE INDEX idx_background_task_items_pending ON api.background_task_items (task_id, seq) WHERE state = 'pending';
--> statement-breakpoint
CREATE INDEX idx_background_task_items_failed ON api.background_task_items (task_id, seq) WHERE state = 'failed';
--> statement-breakpoint
ALTER TABLE api.background_task_items ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY background_task_items_select ON api.background_task_items FOR SELECT TO authenticated
    USING (workspace_id = api.current_workspace_id()
      AND EXISTS (SELECT 1 FROM api.background_tasks t WHERE t.id = task_id));
--> statement-breakpoint
GRANT SELECT ON TABLE api.background_task_items TO authenticated;
--> statement-breakpoint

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
  IF position('''background_task''::text' IN v_def) = 0 THEN
    v_def := replace(v_def, '::text]', '::text, ''background_task''::text]');
  END IF;
  EXECUTE 'ALTER TABLE api.change_events DROP CONSTRAINT chk_change_events_entity_type';
  EXECUTE 'ALTER TABLE api.change_events ADD CONSTRAINT chk_change_events_entity_type ' || v_def;
END $$;
--> statement-breakpoint

-- What a failure means, from the error the single-record function raised.
CREATE FUNCTION internal.bg_task_category(p_sqlstate text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT CASE p_sqlstate
    WHEN 'SB001' THEN 'stale_version'
    WHEN 'SB004' THEN 'invalid_state'
    WHEN 'SB011' THEN 'locked'
    WHEN 'SB109' THEN 'draft_only'
    WHEN '42501' THEN 'permission_denied'
    WHEN 'SB036' THEN 'not_found'
    WHEN '22023' THEN 'invalid_value'
    ELSE 'other'
  END
$function$;
--> statement-breakpoint

-- The task, only for the person who started it.
CREATE FUNCTION internal.bg_task_mine(p_task_id uuid, p_lock boolean DEFAULT false)
 RETURNS api.background_tasks
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_task api.background_tasks;
BEGIN
  IF p_lock THEN
    SELECT * INTO v_task FROM api.background_tasks WHERE id = p_task_id FOR UPDATE;
  ELSE
    SELECT * INTO v_task FROM api.background_tasks WHERE id = p_task_id;
  END IF;
  IF v_task.id IS NULL
     OR v_task.workspace_id IS DISTINCT FROM api.current_workspace_id()
     OR v_task.started_by_user_id IS DISTINCT FROM api.current_user_id() THEN
    RAISE EXCEPTION 'background task not found' USING ERRCODE = 'SB036';
  END IF;
  RETURN v_task;
END $function$;
--> statement-breakpoint

CREATE FUNCTION internal.bg_task_event(p_task api.background_tasks, p_effect text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM internal.emit_change_event(p_task.workspace_id, 'background_task', p_task.id, 'update', NULL, NULL,
    jsonb_build_object('effect', p_effect, 'taskId', p_task.id, 'kind', p_task.kind, 'subject', p_task.subject,
      'state', p_task.state, 'total', p_task.total, 'done', p_task.done_count, 'failed', p_task.failed_count));
END $function$;
--> statement-breakpoint

-- Validates and stores a task and its records. Shared by start, retry and undo.
CREATE FUNCTION internal.bg_task_create(
  p_kind text, p_params jsonb, p_subject text, p_items jsonb, p_undo_of uuid DEFAULT NULL)
 RETURNS api.background_tasks
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_user text := api.current_user_id();
  v_task api.background_tasks;
  v_count integer;
BEGIN
  IF v_ws IS NULL OR v_user IS NULL OR NOT api.is_workspace_writer(v_ws) THEN
    RAISE EXCEPTION 'no active workspace membership' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'p_items must be an array' USING ERRCODE = '22023';
  END IF;
  v_count := jsonb_array_length(p_items);
  IF v_count = 0 OR v_count > 50000 THEN
    RAISE EXCEPTION 'a background task takes 1 to 50,000 records' USING ERRCODE = '22023';
  END IF;

  INSERT INTO api.background_tasks (workspace_id, kind, params, subject, started_by_user_id, undo_of_task_id, total)
  VALUES (v_ws, p_kind, p_params, coalesce(nullif(btrim(p_subject), ''), 'record'), v_user, p_undo_of, 0)
  RETURNING * INTO v_task;

  -- One row per record, in the order given. A record that isn't here or isn't
  -- in this workspace is listed as failed straight away, never silently dropped.
  INSERT INTO api.background_task_items (task_id, seq, workspace_id, record_id, expected_version, state, category, message, previous)
  SELECT v_task.id, row_number() OVER (ORDER BY x.n)::integer, v_ws, x.rid, x.ver,
         CASE WHEN r.id IS NULL THEN 'failed' ELSE 'pending' END,
         CASE WHEN r.id IS NULL THEN 'not_found' END,
         CASE WHEN r.id IS NULL THEN 'It no longer exists, or you can''t see it.' END,
         x.prev
    FROM (
      SELECT DISTINCT ON (rid) rid, ver, prev, n FROM (
        SELECT (e.value->>'id')::uuid AS rid,
               nullif(e.value->>'version', '')::integer AS ver,
               e.value->'previous' AS prev,
               e.ordinality AS n
          FROM jsonb_array_elements(p_items) WITH ORDINALITY AS e(value, ordinality)
      ) q ORDER BY rid, n
    ) x
    LEFT JOIN api.records r ON r.id = x.rid AND r.workspace_id = v_ws AND r.deleted_at IS NULL;

  SELECT count(*), count(*) FILTER (WHERE state = 'failed')
    INTO v_count, v_task.failed_count FROM api.background_task_items WHERE task_id = v_task.id;
  UPDATE api.background_tasks SET total = v_count, failed_count = v_task.failed_count
   WHERE id = v_task.id RETURNING * INTO v_task;

  PERFORM internal.bg_task_event(v_task, 'started');
  RETURN v_task;
END $function$;
--> statement-breakpoint

CREATE FUNCTION api.start_background_task(
  p_kind text, p_items jsonb, p_params jsonb DEFAULT '{}'::jsonb, p_subject text DEFAULT NULL)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_task api.background_tasks;
  v_params jsonb := coalesce(p_params, '{}'::jsonb);
BEGIN
  IF p_kind NOT IN ('archive', 'restore', 'move_project', 'assign', 'set_field', 'move_location') THEN
    RAISE EXCEPTION 'unknown kind %', p_kind USING ERRCODE = '22023';
  END IF;
  IF p_kind = 'move_project' AND NOT EXISTS (
       SELECT 1 FROM api.projects p
        WHERE p.id::text = v_params->>'project_id' AND p.workspace_id = api.current_workspace_id()) THEN
    RAISE EXCEPTION 'params.project_id must be a project in this workspace' USING ERRCODE = '22023';
  END IF;
  IF p_kind = 'set_field' AND (coalesce(btrim(v_params->>'field'), '') = '' OR NOT (v_params ? 'value')) THEN
    RAISE EXCEPTION 'params needs field and value' USING ERRCODE = '22023';
  END IF;
  IF p_kind = 'move_location' AND (coalesce(btrim(v_params->>'location'), '') = '' OR length(v_params->>'location') > 200) THEN
    RAISE EXCEPTION 'params.location is required (up to 200 characters)' USING ERRCODE = '22023';
  END IF;
  IF p_kind = 'assign' AND NOT (v_params ? 'assignee_user_id') THEN
    RAISE EXCEPTION 'params.assignee_user_id is required (null clears it)' USING ERRCODE = '22023';
  END IF;

  v_task := internal.bg_task_create(p_kind, v_params, p_subject, p_items);

  RETURN json_build_object('id', v_task.id, 'total', v_task.total, 'state', v_task.state);
END $function$;
--> statement-breakpoint

-- Carries out the next records of a task in one short transaction, as the
-- caller. Invoker rights on purpose: every record change below is checked by
-- the same function and row security a single save uses.
CREATE FUNCTION api.run_background_task_batch(p_task_id uuid, p_limit integer DEFAULT 25)
 RETURNS json
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_task api.background_tasks;
  v_kind text;
  v_item api.background_task_items;
  v_rec api.records;
  v_version integer;
  v_new integer;
  v_prev jsonb;
  v_results jsonb := '[]'::jsonb;
  v_deferred boolean;
  v_started timestamptz := clock_timestamp();
  v_state text;
  v_sqlstate text;
  v_msg text;
  v_field text;
  v_notes text;
BEGIN
  v_task := internal.bg_task_claim(p_task_id);
  IF v_task.state = 'stopping' THEN
    -- Stopped between batches: what is done stays done, the rest is left alone.
    RETURN internal.bg_task_record(p_task_id, '[]'::jsonb);
  END IF;
  IF v_task.state <> 'running' THEN
    RETURN internal.bg_task_status(p_task_id);
  END IF;

  v_kind := CASE WHEN v_task.kind = 'revert' THEN 'revert:' || (v_task.params->>'of_kind') ELSE v_task.kind END;
  v_notes := v_task.params->>'notes';
  v_deferred := internal.bg_task_defer_begin();

  FOR v_item IN SELECT * FROM internal.bg_task_pending(p_task_id, greatest(1, least(coalesce(p_limit, 25), 200))) LOOP
    BEGIN
      SELECT * INTO v_rec FROM api.records WHERE id = v_item.record_id AND deleted_at IS NULL;
      IF v_rec.id IS NULL THEN
        RAISE EXCEPTION 'It no longer exists, or you can''t see it.' USING ERRCODE = 'SB036';
      END IF;
      v_version := coalesce(v_item.expected_version, v_rec.metadata_version);
      v_prev := NULL;

      IF v_kind IN ('archive', 'revert:restore') THEN
        IF v_rec.archived_at IS NOT NULL THEN
          RAISE EXCEPTION 'It''s already archived.' USING ERRCODE = 'SB004';
        END IF;
        IF v_rec.kind = 'sample' THEN PERFORM api.archive_sample(v_rec.id, v_version, v_notes);
        ELSE PERFORM api.archive_record(v_rec.id, v_version); END IF;
      ELSIF v_kind IN ('restore', 'revert:archive') THEN
        IF v_rec.archived_at IS NULL THEN
          RAISE EXCEPTION 'It isn''t archived.' USING ERRCODE = 'SB004';
        END IF;
        IF v_rec.kind = 'sample' THEN PERFORM api.restore_sample(v_rec.id, v_version, v_notes);
        ELSE PERFORM api.restore_record(v_rec.id, v_version); END IF;
      ELSIF v_kind = 'move_project' THEN
        IF v_rec.archived_at IS NOT NULL THEN
          RAISE EXCEPTION 'It''s archived. Restore it first.' USING ERRCODE = 'SB004';
        END IF;
        IF v_rec.project_id::text IS NOT DISTINCT FROM v_task.params->>'project_id' THEN
          RAISE EXCEPTION 'It''s already there.' USING ERRCODE = 'SB004';
        END IF;
        v_prev := to_jsonb(v_rec.project_id);
        PERFORM api.move_record_to_project(v_rec.id, (v_task.params->>'project_id')::uuid, v_version);
      ELSIF v_kind = 'revert:move_project' THEN
        IF v_item.previous IS NULL OR jsonb_typeof(v_item.previous) = 'null' THEN
          RAISE EXCEPTION 'It had no project before, so it can''t be moved back.' USING ERRCODE = '22023';
        END IF;
        PERFORM api.move_record_to_project(v_rec.id, (v_item.previous #>> '{}')::uuid, v_version);
      ELSIF v_kind IN ('assign', 'revert:assign') THEN
        IF v_rec.archived_at IS NOT NULL THEN
          RAISE EXCEPTION 'It''s archived. Restore it first.' USING ERRCODE = 'SB004';
        END IF;
        v_prev := to_jsonb(v_rec.assignee_user_id);
        PERFORM api.assign_record(v_rec.id, v_version,
          CASE WHEN v_kind = 'assign' THEN v_task.params->>'assignee_user_id' ELSE v_item.previous #>> '{}' END);
      ELSIF v_kind IN ('set_field', 'revert:set_field') THEN
        IF v_rec.archived_at IS NOT NULL THEN
          RAISE EXCEPTION 'It''s archived. Restore it first.' USING ERRCODE = 'SB004';
        END IF;
        v_field := v_task.params->>'field';
        v_prev := coalesce(v_rec.custom_fields->v_field, 'null'::jsonb);
        PERFORM api.update_record_custom_fields(v_rec.id, v_version,
          jsonb_build_object(v_field,
            CASE WHEN v_kind = 'set_field' THEN v_task.params->'value' ELSE coalesce(v_item.previous, 'null'::jsonb) END));
      ELSIF v_kind = 'move_location' THEN
        IF v_rec.kind <> 'sample' THEN
          RAISE EXCEPTION 'Only samples have a storage location.' USING ERRCODE = '22023';
        END IF;
        IF v_rec.archived_at IS NOT NULL THEN
          RAISE EXCEPTION 'It''s archived. Restore it first.' USING ERRCODE = 'SB004';
        END IF;
        IF coalesce(btrim(v_rec.properties->>'storageLocation'), '') = '' THEN
          RAISE EXCEPTION 'It has no location yet. Place it from its own page first.' USING ERRCODE = '22023';
        END IF;
        PERFORM api.transfer_sample(v_rec.id, v_task.params->>'location', v_version, v_notes);
      ELSE
        RAISE EXCEPTION 'unknown task kind %', v_kind USING ERRCODE = '22023';
      END IF;

      SELECT r.metadata_version INTO v_new FROM api.records r WHERE r.id = v_rec.id;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'seq', v_item.seq, 'state', 'done', 'version', v_new, 'previous', v_prev));
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'seq', v_item.seq, 'state', 'failed',
        'category', internal.bg_task_category(v_sqlstate),
        'message', left(v_msg, 300)));
    END;

    -- Short batches: other people's saves wait for the change counter until
    -- this transaction commits, so stop well before they would notice.
    EXIT WHEN clock_timestamp() - v_started > interval '400 milliseconds';
  END LOOP;

  PERFORM internal.bg_task_defer_end(v_deferred);
  RETURN internal.bg_task_record(p_task_id, v_results);
END $function$;
--> statement-breakpoint

-- Moves a queued task to running; returns it. A stopped or finished task stays so.
CREATE FUNCTION internal.bg_task_claim(p_task_id uuid)
 RETURNS api.background_tasks
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_task api.background_tasks := internal.bg_task_mine(p_task_id, true);
BEGIN
  IF v_task.state = 'queued' THEN
    UPDATE api.background_tasks SET state = 'running', started_at = coalesce(started_at, now()), touched_at = now()
     WHERE id = v_task.id RETURNING * INTO v_task;
  END IF;
  RETURN v_task;
END $function$;
--> statement-breakpoint

CREATE FUNCTION internal.bg_task_pending(p_task_id uuid, p_limit integer)
 RETURNS SETOF api.background_task_items
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM internal.bg_task_mine(p_task_id);
  RETURN QUERY SELECT * FROM api.background_task_items
    WHERE task_id = p_task_id AND state = 'pending' ORDER BY seq LIMIT p_limit;
END $function$;
--> statement-breakpoint

CREATE FUNCTION internal.bg_task_defer_begin()
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ SELECT internal.begin_deferred_change_events() $function$;
--> statement-breakpoint

CREATE FUNCTION internal.bg_task_defer_end(p_started boolean)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ SELECT internal.end_deferred_change_events(p_started) $function$;
--> statement-breakpoint

CREATE FUNCTION internal.bg_task_status(p_task_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_task api.background_tasks := internal.bg_task_mine(p_task_id);
BEGIN
  RETURN json_build_object('id', v_task.id, 'state', v_task.state, 'total', v_task.total,
    'done', v_task.done_count, 'failed', v_task.failed_count,
    'remaining', (SELECT count(*) FROM api.background_task_items WHERE task_id = v_task.id AND state = 'pending'));
END $function$;
--> statement-breakpoint

-- Stores a batch's results, recounts, and finishes the task when nothing is left.
CREATE FUNCTION internal.bg_task_record(p_task_id uuid, p_results jsonb)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_task api.background_tasks := internal.bg_task_mine(p_task_id, true);
  v_remaining integer;
  v_effect text;
BEGIN
  UPDATE api.background_task_items i
     SET state = r.state, category = r.category, message = r.message,
         previous = coalesce(r.previous, i.previous), result_version = r.version, updated_at = now()
    FROM jsonb_to_recordset(p_results) AS r(seq integer, state text, category text, message text, previous jsonb, version integer)
   WHERE i.task_id = p_task_id AND i.seq = r.seq AND i.state = 'pending';

  SELECT count(*) FILTER (WHERE state = 'pending'), count(*) FILTER (WHERE state = 'done'), count(*) FILTER (WHERE state = 'failed')
    INTO v_remaining, v_task.done_count, v_task.failed_count
    FROM api.background_task_items WHERE task_id = p_task_id;

  v_effect := NULL;
  IF v_remaining = 0 AND v_task.state IN ('running', 'stopping') THEN
    v_task.state := CASE WHEN v_task.state = 'stopping' THEN 'stopped' ELSE 'done' END;
    v_effect := 'finished';
  ELSIF v_task.state = 'stopping' THEN
    v_task.state := 'stopped';
    v_effect := 'finished';
  END IF;

  UPDATE api.background_tasks
     SET state = v_task.state, done_count = v_task.done_count, failed_count = v_task.failed_count, touched_at = now(),
         finished_at = CASE WHEN v_effect IS NOT NULL THEN now() ELSE finished_at END
   WHERE id = p_task_id RETURNING * INTO v_task;

  IF v_effect IS NOT NULL THEN PERFORM internal.bg_task_event(v_task, v_effect); END IF;

  RETURN json_build_object('id', v_task.id, 'state', v_task.state, 'total', v_task.total,
    'done', v_task.done_count, 'failed', v_task.failed_count, 'remaining', v_remaining);
END $function$;
--> statement-breakpoint

CREATE FUNCTION api.stop_background_task(p_task_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_task api.background_tasks := internal.bg_task_mine(p_task_id, true);
BEGIN
  IF v_task.state = 'queued' THEN
    UPDATE api.background_tasks SET state = 'stopped', finished_at = now() WHERE id = v_task.id RETURNING * INTO v_task;
    PERFORM internal.bg_task_event(v_task, 'finished');
  ELSIF v_task.state = 'running' THEN
    -- The runner stops after the batch it is on. Records already done stay done.
    UPDATE api.background_tasks SET state = 'stopping' WHERE id = v_task.id RETURNING * INTO v_task;
  END IF;
  RETURN internal.bg_task_status(p_task_id);
END $function$;
--> statement-breakpoint

-- Puts back what a finished or stopped task changed: a new task over the records
-- it did, each refused if somebody has changed the record since.
CREATE FUNCTION api.undo_background_task(p_task_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_task api.background_tasks := internal.bg_task_mine(p_task_id, true);
  v_new api.background_tasks;
  v_items jsonb;
BEGIN
  IF v_task.state NOT IN ('done', 'stopped') THEN
    RAISE EXCEPTION 'only a finished or stopped task can be undone' USING ERRCODE = 'SB004';
  END IF;
  IF v_task.kind = 'revert' OR v_task.undone_at IS NOT NULL THEN
    RAISE EXCEPTION 'this task can''t be undone' USING ERRCODE = 'SB004';
  END IF;
  -- A move can free or fill a box position; putting the text back would not.
  IF v_task.kind = 'move_location' THEN
    RAISE EXCEPTION 'moving to a storage location can''t be undone automatically' USING ERRCODE = 'SB004';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', record_id, 'version', result_version, 'previous', previous) ORDER BY seq), '[]'::jsonb)
    INTO v_items FROM api.background_task_items WHERE task_id = v_task.id AND state = 'done';
  IF jsonb_array_length(v_items) = 0 THEN
    RAISE EXCEPTION 'nothing was changed, so there is nothing to undo' USING ERRCODE = '22023';
  END IF;

  v_new := internal.bg_task_create('revert',
    v_task.params || jsonb_build_object('of_kind', v_task.kind), v_task.subject, v_items, v_task.id);
  UPDATE api.background_tasks SET undone_at = now() WHERE id = v_task.id;

  RETURN json_build_object('id', v_new.id, 'total', v_new.total, 'state', v_new.state);
END $function$;
--> statement-breakpoint

-- Tries again the records that failed only because somebody changed them first.
CREATE FUNCTION api.retry_background_task(p_task_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_task api.background_tasks := internal.bg_task_mine(p_task_id);
  v_new api.background_tasks;
  v_items jsonb;
BEGIN
  IF v_task.state NOT IN ('done', 'stopped') THEN
    RAISE EXCEPTION 'only a finished or stopped task can be tried again' USING ERRCODE = 'SB004';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', record_id, 'previous', previous) ORDER BY seq), '[]'::jsonb)
    INTO v_items FROM api.background_task_items
   WHERE task_id = v_task.id AND state = 'failed' AND category = 'stale_version';
  IF jsonb_array_length(v_items) = 0 THEN
    RAISE EXCEPTION 'no record failed in a way that trying again could fix' USING ERRCODE = '22023';
  END IF;
  v_new := internal.bg_task_create(v_task.kind, v_task.params, v_task.subject, v_items, v_task.undo_of_task_id);
  RETURN json_build_object('id', v_new.id, 'total', v_new.total, 'state', v_new.state);
END $function$;
--> statement-breakpoint

CREATE FUNCTION api.get_background_task(p_task_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_task api.background_tasks := internal.bg_task_mine(p_task_id);
BEGIN
  RETURN json_build_object(
    'id', v_task.id, 'kind', v_task.kind, 'subject', v_task.subject, 'state', v_task.state, 'params', v_task.params,
    'total', v_task.total, 'done', v_task.done_count, 'failed', v_task.failed_count,
    'undoOfTaskId', v_task.undo_of_task_id, 'undone', v_task.undone_at IS NOT NULL,
    'createdAt', v_task.created_at, 'startedAt', v_task.started_at, 'finishedAt', v_task.finished_at,
    'failures', coalesce((
      SELECT json_agg(json_build_object('recordId', f.record_id, 'identifier', r.identifier, 'recordKind', r.kind, 'category', f.category,
               'message', f.message, 'canRetry', f.category = 'stale_version') ORDER BY f.seq)
        FROM (SELECT * FROM api.background_task_items WHERE task_id = v_task.id AND state = 'failed' ORDER BY seq LIMIT 500) f
        LEFT JOIN api.records r ON r.id = f.record_id), '[]'::json));
END $function$;
--> statement-breakpoint

CREATE FUNCTION api.list_background_tasks(p_limit integer DEFAULT 20)
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT coalesce(json_agg(json_build_object(
      'id', t.id, 'kind', t.kind, 'subject', t.subject, 'state', t.state, 'params', t.params,
      'total', t.total, 'done', t.done_count, 'failed', t.failed_count,
      'undoOfTaskId', t.undo_of_task_id, 'undone', t.undone_at IS NOT NULL,
      'createdAt', t.created_at, 'finishedAt', t.finished_at) ORDER BY t.created_at DESC), '[]'::json)
    FROM (
      SELECT * FROM api.background_tasks
       WHERE workspace_id = api.current_workspace_id() AND started_by_user_id = api.current_user_id()
         AND (state IN ('queued', 'running', 'stopping') OR created_at > now() - interval '2 days')
       ORDER BY created_at DESC LIMIT greatest(1, least(coalesce(p_limit, 20), 100))
    ) t
$function$;
--> statement-breakpoint

DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'internal.bg_task_category(text)', 'internal.bg_task_mine(uuid, boolean)',
    'internal.bg_task_event(api.background_tasks, text)',
    'internal.bg_task_create(text, jsonb, text, jsonb, uuid)', 'internal.bg_task_claim(uuid)',
    'internal.bg_task_pending(uuid, integer)', 'internal.bg_task_defer_begin()',
    'internal.bg_task_defer_end(boolean)', 'internal.bg_task_status(uuid)',
    'internal.bg_task_record(uuid, jsonb)',
    'api.start_background_task(text, jsonb, jsonb, text)', 'api.run_background_task_batch(uuid, integer)',
    'api.stop_background_task(uuid)', 'api.undo_background_task(uuid)', 'api.retry_background_task(uuid)',
    'api.get_background_task(uuid)', 'api.list_background_tasks(integer)'
  ] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO migrator', f);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, api_client', f);
  END LOOP;
END $$;

--> statement-breakpoint

-- Pipelines can run each task operation.
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('start_background_task', '{"operation":"start_background_task","rpc":"start_background_task","label":"Change many records in the background","description":"Queues one change for up to 50,000 records and returns `{ id, total, state }` at once. A background worker then does it record by record in short batches, so the lab keeps working and nobody''s saves wait. `p_kind` is `archive`, `restore`, `move_project` (`{ \"project_id\" }`), `assign` (`{ \"assignee_user_id\" }`, null clears it), `set_field` (`{ \"field\", \"value\" }`) or `move_location` (`{ \"location\" }`, samples only). `archive` and `restore` take an optional `{ \"notes\" }` for samples. `p_items` is `[{ id, version? }]`; `version` is the `metadata_version` the caller saw, and a record that has changed since is refused as `stale_version` instead of overwritten (leave it out to use the current one). Every record goes through the same function a single save uses, so locks, workflows and the audit trail apply to each. One that fails is listed with a reason and the rest carry on. Acts as the person who started it, with their permissions, and only they can see it. A token acts as the person it belongs to. Sends `background_task.started`.","arguments":[{"name":"p_kind","type":"text","required":true,"nullable":false},{"name":"p_items","type":"jsonb","required":true,"nullable":false},{"name":"p_params","type":"jsonb","required":false,"nullable":true},{"name":"p_subject","type":"text","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('run_background_task_batch', '{"operation":"run_background_task_batch","rpc":"run_background_task_batch","label":"Run the next batch of a background task","description":"Does the next records of a queued or running task in one short transaction (at most about 0.4 s of work). The background worker calls this by itself until nothing is left; call it to drive a task from a script or pipeline instead. Returns `{ id, state, total, done, failed, remaining }`. Acts as the person who started it, with their permissions, and only they can see it. A token acts as the person it belongs to. Sends `background_task.finished` at the end.","arguments":[{"name":"p_task_id","type":"uuid","required":true,"nullable":false},{"name":"p_limit","type":"integer","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('stop_background_task', '{"operation":"stop_background_task","rpc":"stop_background_task","label":"Stop a background task","description":"Stops a queued or running task after the batch it is on. Records already changed stay changed (`undo_background_task` puts them back); the rest are left as they were. Acts as the person who started it, with their permissions, and only they can see it. A token acts as the person it belongs to.","arguments":[{"name":"p_task_id","type":"uuid","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('undo_background_task', '{"operation":"undo_background_task","rpc":"undo_background_task","label":"Undo a background task","description":"Starts a second task that puts back what the first one changed, for archive, restore, move to project, assign and set field. Each record is put back only if nobody has changed it since; one that has is refused as `stale_version` and left as it is. Moving to a storage location can''t be undone this way. Returns `{ id, total, state }` of the new task. Acts as the person who started it, with their permissions, and only they can see it. A token acts as the person it belongs to.","arguments":[{"name":"p_task_id","type":"uuid","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('retry_background_task', '{"operation":"retry_background_task","rpc":"retry_background_task","label":"Try a background task’s failures again","description":"Starts a new task over the records that failed as `stale_version` (somebody changed them after the caller picked them), this time against their current version. Other failures (archived, locked, no permission) would fail again and are not included. Returns `{ id, total, state }`. Acts as the person who started it, with their permissions, and only they can see it. A token acts as the person it belongs to.","arguments":[{"name":"p_task_id","type":"uuid","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('get_background_task', '{"operation":"get_background_task","rpc":"get_background_task","label":"See how a background task is going","description":"Returns the task: `state` (`queued`, `running`, `stopping`, `stopped` or `done`), `total`, `done`, `failed`, `undone`, and up to 500 `failures` of `{ recordId, identifier, category, message, canRetry }`. `category` is one of `stale_version`, `invalid_state`, `locked`, `draft_only`, `permission_denied`, `not_found`, `invalid_value` or `other`. Acts as the person who started it, with their permissions, and only they can see it. A token acts as the person it belongs to. Changes nothing.","arguments":[{"name":"p_task_id","type":"uuid","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('list_background_tasks', '{"operation":"list_background_tasks","rpc":"list_background_tasks","label":"List background tasks","description":"Returns the caller''s tasks that are still running, and those that started in the last two days, newest first, with the same fields as `get_background_task` except `failures`. Acts as the person who started it, with their permissions, and only they can see it. A token acts as the person it belongs to. Changes nothing.","arguments":[{"name":"p_limit","type":"integer","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint

INSERT INTO internal.webhook_event_names (name) VALUES
  ('background_task.started'), ('background_task.finished')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO internal.pipeline_trigger_events (name) VALUES
  ('background_task.started'), ('background_task.finished')
ON CONFLICT DO NOTHING;
