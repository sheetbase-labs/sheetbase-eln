-- Milestone editing: remove a condition, set a plan item's owner, and take an
-- instrument off a plan item. Renaming, deleting and moving milestones, and
-- adding or removing "waits for" links, already had their writes.

CREATE FUNCTION api.delete_study_deliverable(p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_row api.study_deliverables;
BEGIN
  IF p_id IS NULL THEN
    RAISE EXCEPTION 'a condition is required' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_row FROM api.study_deliverables
   WHERE id = p_id AND workspace_id = api.current_workspace_id()
   FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'condition not found in active workspace' USING ERRCODE = 'SB036';
  END IF;
  PERFORM internal.assert_object_access('task', v_row.task_id, 'edit');
  IF NOT api.has_write_actor() THEN
    RAISE EXCEPTION 'condition change denied' USING ERRCODE = '42501';
  END IF;

  DELETE FROM api.study_deliverables WHERE id = v_row.id;

  RETURN jsonb_build_object('id', v_row.id, 'taskId', v_row.task_id, 'name', v_row.name);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.delete_study_deliverable(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.delete_study_deliverable(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.delete_study_deliverable(uuid) TO authenticated, api_client;
--> statement-breakpoint

CREATE FUNCTION api.set_study_task_owner(p_task_id uuid, p_user_id text DEFAULT NULL) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_task api.study_tasks;
  v_name text;
BEGIN
  IF p_task_id IS NULL THEN
    RAISE EXCEPTION 'a plan item is required' USING ERRCODE = '22023';
  END IF;
  PERFORM internal.assert_object_access('task', p_task_id, 'edit');
  IF NOT api.has_write_actor() THEN
    RAISE EXCEPTION 'owner change denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_task FROM api.study_tasks
   WHERE id = p_task_id AND workspace_id = api.current_workspace_id()
   FOR UPDATE;
  IF v_task.id IS NULL THEN
    RAISE EXCEPTION 'task not found in active workspace' USING ERRCODE = 'SB026';
  END IF;

  IF p_user_id IS NOT NULL THEN
    SELECT u.name INTO v_name
      FROM api.workspace_memberships m
      JOIN internal."user" u ON u.id = m.user_id
     WHERE m.workspace_id = v_task.workspace_id AND m.user_id = p_user_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'the owner must be a member of the workspace' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF EXISTS (
       SELECT 1 FROM api.study_task_assignments a
        WHERE a.task_id = v_task.id AND a.role = 'assignee'
          AND a.user_id IS NOT DISTINCT FROM p_user_id)
     AND (SELECT count(*) FROM api.study_task_assignments a
           WHERE a.task_id = v_task.id AND a.role = 'assignee') = 1 THEN
    RETURN jsonb_build_object('taskId', v_task.id, 'userId', p_user_id, 'name', v_name, 'changed', false);
  END IF;

  DELETE FROM api.study_task_assignments
   WHERE task_id = v_task.id AND role = 'assignee';

  IF p_user_id IS NOT NULL THEN
    INSERT INTO api.study_task_assignments (workspace_id, task_id, user_id, display_name, role)
    VALUES (v_task.workspace_id, v_task.id, p_user_id, v_name, 'assignee');
  END IF;

  RETURN jsonb_build_object('taskId', v_task.id, 'userId', p_user_id, 'name', v_name, 'changed', true);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.set_study_task_owner(uuid, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.set_study_task_owner(uuid, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.set_study_task_owner(uuid, text) TO authenticated, api_client;
--> statement-breakpoint

CREATE FUNCTION api.unassign_task_resource(p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_row api.study_task_resources;
BEGIN
  IF p_id IS NULL THEN
    RAISE EXCEPTION 'a booking is required' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_row FROM api.study_task_resources
   WHERE id = p_id AND workspace_id = api.current_workspace_id()
   FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'booking not found in active workspace' USING ERRCODE = 'SB021';
  END IF;
  PERFORM internal.assert_object_access('task', v_row.task_id, 'edit');
  IF NOT api.has_write_actor() THEN
    RAISE EXCEPTION 'booking change denied' USING ERRCODE = '42501';
  END IF;

  DELETE FROM api.study_task_resources WHERE id = v_row.id;

  RETURN jsonb_build_object('id', v_row.id, 'taskId', v_row.task_id,
    'resourceId', v_row.calendar_resource_id);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.unassign_task_resource(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.unassign_task_resource(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.unassign_task_resource(uuid) TO authenticated, api_client;
--> statement-breakpoint

INSERT INTO internal.webhook_event_names (name) VALUES
  ('study.task.owner_changed'), ('study.task.resource_booked'), ('study.task.resource_released')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO internal.pipeline_trigger_events (name) VALUES
  ('study.task.owner_changed'), ('study.task.resource_booked'), ('study.task.resource_released')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO internal.agent_allowed_deletes (action_key) VALUES
  ('delete_study_deliverable'), ('unassign_task_resource')
ON CONFLICT DO NOTHING;
--> statement-breakpoint

-- Pipeline actions (must match PIPELINE_ACTIONS).
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('delete_study_deliverable', '{"operation":"delete_study_deliverable","rpc":"delete_study_deliverable","label":"Remove a deliverable","description":"Removes a deliverable from a task, or a condition from a milestone. Needs to edit the task’s project. Returns `{ id, taskId, name }`. Sends `study.deliverable.deleted`.","arguments":[{"name":"p_id","type":"uuid","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('set_study_task_owner', '{"operation":"set_study_task_owner","rpc":"set_study_task_owner","label":"Set who owns a task or milestone","description":"Makes a workspace member the owner (assignee) of a planner task or milestone, replacing any owner it had. Leave `p_user_id` out to clear the owner. Needs to edit the task’s project. Returns `{ taskId, userId, name, changed }`. Sends `study.task.owner_changed`.","arguments":[{"name":"p_task_id","type":"uuid","required":true,"nullable":false},{"name":"p_user_id","type":"text","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('unassign_task_resource', '{"operation":"unassign_task_resource","rpc":"unassign_task_resource","label":"Take an instrument or room off a task","description":"Removes a booking of an instrument or room from a planner task or milestone (a `study_task_resources` row). Needs to edit the task’s project. Returns `{ id, taskId, resourceId }`. Sends `study.task.resource_released`.","arguments":[{"name":"p_id","type":"uuid","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
