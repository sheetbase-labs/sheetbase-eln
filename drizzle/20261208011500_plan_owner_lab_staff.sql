-- A plan item's owner is lab staff: client-portal people and suspended
-- members are refused, as the owner pickers already leave them out.

CREATE OR REPLACE FUNCTION api.set_study_task_owner(p_task_id uuid, p_user_id text DEFAULT NULL) RETURNS jsonb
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
     WHERE m.workspace_id = v_task.workspace_id AND m.user_id = p_user_id
       AND m.suspended_at IS NULL
       AND m.client_id IS NULL
       AND m.role <> 'client_viewer';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'the owner must be lab staff in the workspace' USING ERRCODE = '22023';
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
