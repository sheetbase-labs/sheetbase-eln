-- Study milestones and study results.
-- A study can have its own milestones: `create_study_task` takes `p_study_record_id`
-- and files the task under that study (project optional). Its results are the
-- results of its experiments, read in one call with `study_results`.

DROP FUNCTION api.create_study_task(p_workspace_id uuid, p_title text, p_task_type text, p_workstream_id uuid, p_project_id uuid, p_description text, p_status text, p_priority text, p_starts_at timestamp with time zone, p_ends_at timestamp with time zone, p_due_at timestamp with time zone, p_timezone text, p_position integer, p_color text, p_progress_percent integer, p_linked_experiment_record_id uuid, p_linked_protocol_record_id uuid, p_approval_required boolean, p_tags text[], p_assignments jsonb, p_resources jsonb);
--> statement-breakpoint
CREATE FUNCTION api.create_study_task(p_workspace_id uuid, p_title text, p_task_type text DEFAULT 'task'::text, p_workstream_id uuid DEFAULT NULL::uuid, p_project_id uuid DEFAULT NULL::uuid, p_description text DEFAULT NULL::text, p_status text DEFAULT 'not_started'::text, p_priority text DEFAULT 'medium'::text, p_starts_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_ends_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_due_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_timezone text DEFAULT 'UTC'::text, p_position integer DEFAULT 0, p_color text DEFAULT NULL::text, p_progress_percent integer DEFAULT 0, p_linked_experiment_record_id uuid DEFAULT NULL::uuid, p_linked_protocol_record_id uuid DEFAULT NULL::uuid, p_approval_required boolean DEFAULT false, p_tags text[] DEFAULT '{}'::text[], p_assignments jsonb DEFAULT '[]'::jsonb, p_resources jsonb DEFAULT '[]'::jsonb, p_study_record_id uuid DEFAULT NULL::uuid) RETURNS api.study_tasks
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws_id uuid;
  v_row "api"."study_tasks";
  v_ws "api"."study_workstreams";
  v_exp_rec "api"."records";
  v_proto_rec "api"."records";
  v_assign jsonb;
  v_res jsonb;
  v_resource "api"."calendar_resources";
  v_conflict "api"."study_task_resources";
  v_cal_conflict "api"."calendar_bookings";
  v_user_id text;
  v_study "api"."records";
BEGIN
 IF p_workstream_id IS NOT NULL THEN PERFORM internal.assert_object_access('workstream',p_workstream_id,'edit'); END IF;
 IF p_project_id IS NOT NULL THEN PERFORM internal.assert_object_access('project',p_project_id,'edit'); END IF;
 IF p_study_record_id IS NOT NULL THEN PERFORM internal.assert_object_access('record',p_study_record_id,'edit'); END IF;
 IF p_linked_experiment_record_id IS NOT NULL THEN PERFORM internal.assert_object_access('record',p_linked_experiment_record_id,'view'); END IF;
 IF p_linked_protocol_record_id IS NOT NULL THEN PERFORM internal.assert_object_access('record',p_linked_protocol_record_id,'view'); END IF;
  v_ws_id := "api"."current_workspace_id"();
  IF v_ws_id IS NULL OR v_ws_id <> p_workspace_id THEN
    RAISE EXCEPTION 'not a member of the target workspace' USING ERRCODE = '42501';
  END IF;
  IF btrim(p_title) = '' OR length(p_title) > 200 THEN
    RAISE EXCEPTION 'task title must be 1–200 characters' USING ERRCODE = 'SB005';
  END IF;
  IF p_task_type NOT IN ('task','milestone') THEN
    RAISE EXCEPTION 'invalid task type: %', p_task_type USING ERRCODE = 'SB005';
  END IF;
  IF p_status NOT IN ('not_started','in_progress','review','completed','blocked','cancelled') THEN
    RAISE EXCEPTION 'invalid status: %', p_status USING ERRCODE = 'SB005';
  END IF;
  IF p_priority NOT IN ('low','medium','high','critical') THEN
    RAISE EXCEPTION 'invalid priority: %', p_priority USING ERRCODE = 'SB005';
  END IF;

  -- Milestones require due_at; tasks require starts_at and ends_at.
  IF p_task_type = 'milestone' AND p_due_at IS NULL THEN
    RAISE EXCEPTION 'milestones require a due_at date' USING ERRCODE = 'SB005';
  END IF;
  IF p_task_type = 'task' THEN
    IF p_starts_at IS NULL OR p_ends_at IS NULL THEN
      RAISE EXCEPTION 'tasks require starts_at and ends_at' USING ERRCODE = 'SB005';
    END IF;
    IF p_ends_at <= p_starts_at THEN
      RAISE EXCEPTION 'ends_at must be after starts_at' USING ERRCODE = 'SB032';
    END IF;
  END IF;

  -- Validate workstream belongs to workspace.
  IF p_workstream_id IS NOT NULL THEN
    SELECT * INTO v_ws FROM "api"."study_workstreams"
      WHERE id = p_workstream_id AND workspace_id = v_ws_id;
    IF v_ws IS NULL THEN
      RAISE EXCEPTION 'workstream not found in active workspace' USING ERRCODE = 'SB027';
    END IF;
  END IF;

  -- Validate linked experiment.
  IF p_linked_experiment_record_id IS NOT NULL THEN
    SELECT * INTO v_exp_rec FROM "api"."records" WHERE id = p_linked_experiment_record_id;
    IF v_exp_rec IS NULL OR v_exp_rec.workspace_id <> v_ws_id THEN
      RAISE EXCEPTION 'linked experiment not found in active workspace' USING ERRCODE = 'SB016';
    END IF;
    IF v_exp_rec.kind <> 'experiment' THEN
      RAISE EXCEPTION 'linked record % is not an experiment', p_linked_experiment_record_id
        USING ERRCODE = 'SB005';
    END IF;
  END IF;

  -- Validate linked protocol.
  IF p_linked_protocol_record_id IS NOT NULL THEN
    SELECT * INTO v_proto_rec FROM "api"."records" WHERE id = p_linked_protocol_record_id;
    IF v_proto_rec IS NULL OR v_proto_rec.workspace_id <> v_ws_id THEN
      RAISE EXCEPTION 'linked protocol not found in active workspace' USING ERRCODE = 'SB016';
    END IF;
    IF v_proto_rec.kind <> 'protocol' THEN
      RAISE EXCEPTION 'linked record % is not a protocol', p_linked_protocol_record_id
        USING ERRCODE = 'SB005';
    END IF;
  END IF;

  -- A study's own milestone: the study must be a study record in this workspace.
  IF p_study_record_id IS NOT NULL THEN
    SELECT * INTO v_study FROM "api"."records"
      WHERE id = p_study_record_id AND workspace_id = v_ws_id AND deleted_at IS NULL;
    IF v_study IS NULL OR v_study.kind <> 'study' THEN
      RAISE EXCEPTION 'study not found in active workspace' USING ERRCODE = 'SB016';
    END IF;
  END IF;

  v_user_id := "api"."current_user_id"();

  INSERT INTO "api"."study_tasks"
    (workspace_id, workstream_id, project_id, title, description, task_type,
     status, priority, starts_at, ends_at, due_at, timezone, position, color,
     progress_percent, linked_experiment_record_id, linked_experiment_identifier,
     linked_experiment_title, linked_protocol_record_id, linked_protocol_identifier,
     approval_required, approval_status, tags, created_by_user_id, updated_by_user_id, study_record_id)
  VALUES
    (v_ws_id, p_workstream_id, p_project_id, btrim(p_title), p_description, p_task_type,
     p_status, p_priority, p_starts_at, p_ends_at, p_due_at, COALESCE(p_timezone, 'UTC'),
     p_position, p_color, LEAST(GREATEST(p_progress_percent, 0), 100),
     p_linked_experiment_record_id,
     CASE WHEN p_linked_experiment_record_id IS NOT NULL THEN v_exp_rec.identifier ELSE NULL END,
     CASE WHEN p_linked_experiment_record_id IS NOT NULL THEN v_exp_rec.title ELSE NULL END,
     p_linked_protocol_record_id,
     CASE WHEN p_linked_protocol_record_id IS NOT NULL THEN v_proto_rec.identifier ELSE NULL END,
     p_approval_required,
     CASE WHEN p_approval_required THEN 'pending' ELSE 'not_required' END,
     COALESCE(p_tags, '{}'::text[]), v_user_id, v_user_id, p_study_record_id)
  RETURNING * INTO v_row;

  -- Insert assignments.
  IF jsonb_typeof(p_assignments) = 'array' THEN
    FOR v_assign IN SELECT * FROM jsonb_array_elements(p_assignments) LOOP
      INSERT INTO "api"."study_task_assignments"
        (workspace_id, task_id, user_id, display_name, role, effort_percent)
      VALUES
        (v_ws_id, v_row.id,
         NULLIF(v_assign ->> 'userId', ''),
         v_assign ->> 'displayName',
         COALESCE(v_assign ->> 'role', 'assignee'),
         COALESCE((v_assign ->> 'effortPercent')::integer, 100))
      ON CONFLICT DO NOTHING;
    END LOOP;
  END IF;

  -- Insert resource bookings with overbooking detection.
  IF jsonb_typeof(p_resources) = 'array' THEN
    FOR v_res IN SELECT * FROM jsonb_array_elements(p_resources) LOOP
      SELECT * INTO v_resource FROM "api"."calendar_resources"
        WHERE id = (v_res ->> 'calendarResourceId')::uuid
          AND workspace_id = v_ws_id FOR UPDATE;
      IF v_resource IS NULL THEN
        RAISE EXCEPTION 'calendar resource not found in active workspace' USING ERRCODE = 'SB021';
      END IF;
      -- Check overbooking against other study task resources.
      SELECT * INTO v_conflict FROM "api"."study_task_resources"
        WHERE calendar_resource_id = v_resource.id
          AND workspace_id = v_ws_id
          AND tstzrange(starts_at, ends_at) && tstzrange(
              (v_res ->> 'startsAt')::timestamptz,
              (v_res ->> 'endsAt')::timestamptz)
        LIMIT 1;
      IF v_conflict.id IS NOT NULL THEN
        RAISE EXCEPTION 'resource % is overbooked in the requested time range',
          v_resource.name USING ERRCODE = 'SB030';
      END IF;
      -- Also check against calendar bookings.
      SELECT * INTO v_cal_conflict FROM "api"."calendar_bookings"
        WHERE resource_id = v_resource.id
          AND workspace_id = v_ws_id
          AND status <> 'cancelled'
          AND tstzrange(starts_at, ends_at) && tstzrange(
              (v_res ->> 'startsAt')::timestamptz,
              (v_res ->> 'endsAt')::timestamptz)
        LIMIT 1;
      IF v_cal_conflict.id IS NOT NULL THEN
        RAISE EXCEPTION 'resource % is booked by calendar booking %',
          v_resource.name, v_cal_conflict.id USING ERRCODE = 'SB030';
      END IF;
      INSERT INTO "api"."study_task_resources"
        (workspace_id, task_id, calendar_resource_id, starts_at, ends_at,
         notes, created_by_user_id)
      VALUES
        (v_ws_id, v_row.id, v_resource.id,
         (v_res ->> 'startsAt')::timestamptz,
         (v_res ->> 'endsAt')::timestamptz,
         v_res ->> 'notes', v_user_id);
    END LOOP;
  END IF;

  RETURN v_row;
END;
$$;
--> statement-breakpoint
ALTER FUNCTION api.create_study_task(p_workspace_id uuid, p_title text, p_task_type text, p_workstream_id uuid, p_project_id uuid, p_description text, p_status text, p_priority text, p_starts_at timestamp with time zone, p_ends_at timestamp with time zone, p_due_at timestamp with time zone, p_timezone text, p_position integer, p_color text, p_progress_percent integer, p_linked_experiment_record_id uuid, p_linked_protocol_record_id uuid, p_approval_required boolean, p_tags text[], p_assignments jsonb, p_resources jsonb, p_study_record_id uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.create_study_task(p_workspace_id uuid, p_title text, p_task_type text, p_workstream_id uuid, p_project_id uuid, p_description text, p_status text, p_priority text, p_starts_at timestamp with time zone, p_ends_at timestamp with time zone, p_due_at timestamp with time zone, p_timezone text, p_position integer, p_color text, p_progress_percent integer, p_linked_experiment_record_id uuid, p_linked_protocol_record_id uuid, p_approval_required boolean, p_tags text[], p_assignments jsonb, p_resources jsonb, p_study_record_id uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.create_study_task(p_workspace_id uuid, p_title text, p_task_type text, p_workstream_id uuid, p_project_id uuid, p_description text, p_status text, p_priority text, p_starts_at timestamp with time zone, p_ends_at timestamp with time zone, p_due_at timestamp with time zone, p_timezone text, p_position integer, p_color text, p_progress_percent integer, p_linked_experiment_record_id uuid, p_linked_protocol_record_id uuid, p_approval_required boolean, p_tags text[], p_assignments jsonb, p_resources jsonb, p_study_record_id uuid) TO authenticated;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.create_study_task(p_workspace_id uuid, p_title text, p_task_type text, p_workstream_id uuid, p_project_id uuid, p_description text, p_status text, p_priority text, p_starts_at timestamp with time zone, p_ends_at timestamp with time zone, p_due_at timestamp with time zone, p_timezone text, p_position integer, p_color text, p_progress_percent integer, p_linked_experiment_record_id uuid, p_linked_protocol_record_id uuid, p_approval_required boolean, p_tags text[], p_assignments jsonb, p_resources jsonb, p_study_record_id uuid) TO api_client;
--> statement-breakpoint

CREATE FUNCTION api.study_results(p_study_record_id uuid, p_include_snapshots boolean DEFAULT false, p_limit integer DEFAULT 500)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_workspace uuid;
  v_experiment record;
  v_part jsonb;
  v_experiments jsonb := '[]'::jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_total bigint := 0;
BEGIN
  PERFORM internal.assert_object_access('record', p_study_record_id, 'view');
  v_workspace := api.current_workspace_id();
  IF v_workspace IS NULL OR NOT EXISTS (
    SELECT 1 FROM api.records
     WHERE id = p_study_record_id AND kind = 'study' AND workspace_id = v_workspace AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'study denied' USING ERRCODE = '42501';
  END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'invalid results window' USING ERRCODE = '22023';
  END IF;

  FOR v_experiment IN
    SELECT r.id, r.identifier, r.title, r.status
      FROM api.study_experiments se
      JOIN api.records r ON r.id = se.experiment_record_id
     WHERE se.study_record_id = p_study_record_id
       AND r.deleted_at IS NULL
       AND internal.can_access_object('record', r.id, 'view')
     ORDER BY se.created_at, r.identifier
  LOOP
    v_part := api.record_results(v_experiment.id, p_include_snapshots, p_limit, 0);
    v_total := v_total + (v_part->>'total')::bigint;
    v_experiments := v_experiments || jsonb_build_object(
      'experimentId', v_experiment.id,
      'identifier', v_experiment.identifier,
      'title', v_experiment.title,
      'status', v_experiment.status,
      'total', (v_part->>'total')::bigint);
    v_rows := v_rows || coalesce((
      SELECT jsonb_agg(x || jsonb_build_object(
               'experimentId', v_experiment.id,
               'experimentIdentifier', v_experiment.identifier))
        FROM jsonb_array_elements(v_part->'rows') x), '[]'::jsonb);
  END LOOP;

  RETURN jsonb_build_object(
    'total', v_total,
    'experiments', v_experiments,
    'rows', coalesce((
      SELECT jsonb_agg(x ORDER BY x->>'recordedAt' DESC NULLS LAST, x->>'rowId')
        FROM (SELECT x FROM jsonb_array_elements(v_rows) x
               ORDER BY x->>'recordedAt' DESC NULLS LAST, x->>'rowId' LIMIT p_limit) q), '[]'::jsonb));
END
$function$;
--> statement-breakpoint
COMMENT ON FUNCTION api.study_results(uuid, boolean, integer) IS 'Every result of a study: the results of each of its experiments, with the experiment on each row, and a count per experiment. Read-only.';
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.study_results(uuid, boolean, integer) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.study_results(uuid, boolean, integer) TO authenticated;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.study_results(uuid, boolean, integer) TO api_client;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('create_study_task', '{"operation":"create_study_task","rpc":"create_study_task","label":"Add a task or milestone to the planner","description":"Adds a task or milestone to the study planner. `p_task_type` is `task` (default) or `milestone`; `p_status` is `not_started` by default (or `in_progress`, `review`, `completed`, `blocked`, `cancelled`) and `p_priority` is `low`, `medium` (default), `high` or `critical`. Returns the task. Sends `study.task.created`.","arguments":[{"name":"p_workspace_id","type":"uuid","required":true,"nullable":false,"server":"workspace"},{"name":"p_title","type":"text","required":true,"nullable":false},{"name":"p_task_type","type":"text","required":false,"nullable":false},{"name":"p_workstream_id","type":"uuid","required":false,"nullable":true},{"name":"p_project_id","type":"uuid","required":false,"nullable":true},{"name":"p_description","type":"text","required":false,"nullable":true},{"name":"p_status","type":"text","required":false,"nullable":false},{"name":"p_priority","type":"text","required":false,"nullable":false},{"name":"p_starts_at","type":"timestamptz","required":false,"nullable":true},{"name":"p_ends_at","type":"timestamptz","required":false,"nullable":true},{"name":"p_due_at","type":"timestamptz","required":false,"nullable":true},{"name":"p_linked_experiment_record_id","type":"uuid","required":false,"nullable":true},{"name":"p_linked_protocol_record_id","type":"uuid","required":false,"nullable":true},{"name":"p_tags","type":"text[]","required":false,"nullable":false},{"name":"p_study_record_id","type":"uuid","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('study_results', '{"operation":"study_results","rpc":"study_results","label":"Read every result of a study","description":"Returns `{ total, experiments, rows }`: the results of every experiment in the study, newest first. `experiments` lists each experiment (`experimentId`, `identifier`, `title`, `status`) with its own `total`. Each row is the same as `record_results` returns, plus `experimentId` and `experimentIdentifier` for the experiment it came from. Only experiments and datasets you may see are included. Changes nothing.","arguments":[{"name":"p_study_record_id","type":"uuid","required":true,"nullable":false},{"name":"p_include_snapshots","type":"boolean","required":false,"nullable":false},{"name":"p_limit","type":"integer","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
