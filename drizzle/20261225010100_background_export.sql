-- A background task can also be an export: a project's .eln archive built on
-- the worker as the person who asked, kept as a file they download from the bell.

ALTER TABLE api.background_tasks
  ADD COLUMN result_key text,
  ADD COLUMN result_name text,
  ADD COLUMN result_bytes bigint,
  ADD COLUMN result_error text,
  ADD COLUMN result_expires_at timestamp with time zone,
  ADD COLUMN result_deleted_at timestamp with time zone;
--> statement-breakpoint
ALTER TABLE api.background_tasks DROP CONSTRAINT chk_background_tasks_kind;
--> statement-breakpoint
ALTER TABLE api.background_tasks ADD CONSTRAINT chk_background_tasks_kind CHECK (kind IN ('archive', 'restore', 'move_project', 'assign', 'set_field', 'move_location', 'revert', 'export_project'));
--> statement-breakpoint

CREATE FUNCTION internal.bg_task_result(p_task api.background_tasks)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN p_task.result_key IS NULL AND p_task.result_error IS NULL AND p_task.result_deleted_at IS NULL THEN NULL
    ELSE jsonb_build_object('name', p_task.result_name, 'bytes', p_task.result_bytes,
      'ready', p_task.result_key IS NOT NULL AND p_task.result_expires_at > now(),
      'expired', p_task.result_deleted_at IS NOT NULL OR (p_task.result_key IS NOT NULL AND p_task.result_expires_at <= now()),
      'expiresAt', p_task.result_expires_at, 'error', p_task.result_error) END
$function$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION api.get_background_task(p_task_id uuid)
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
    'result', internal.bg_task_result(v_task),
    'createdAt', v_task.created_at, 'startedAt', v_task.started_at, 'finishedAt', v_task.finished_at,
    'failures', coalesce((
      SELECT json_agg(json_build_object('recordId', f.record_id, 'identifier', r.identifier, 'recordKind', r.kind, 'category', f.category,
               'message', f.message, 'canRetry', f.category = 'stale_version') ORDER BY f.seq)
        FROM (SELECT * FROM api.background_task_items WHERE task_id = v_task.id AND state = 'failed' ORDER BY seq LIMIT 500) f
        LEFT JOIN api.records r ON r.id = f.record_id), '[]'::json));
END $function$;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION api.list_background_tasks(p_limit integer DEFAULT 20)
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT coalesce(json_agg(json_build_object(
      'id', t.id, 'kind', t.kind, 'subject', t.subject, 'state', t.state, 'params', t.params,
      'total', t.total, 'done', t.done_count, 'failed', t.failed_count,
      'undoOfTaskId', t.undo_of_task_id, 'undone', t.undone_at IS NOT NULL,
      'result', internal.bg_task_result(t),
      'createdAt', t.created_at, 'finishedAt', t.finished_at) ORDER BY t.created_at DESC), '[]'::json)
    FROM (
      SELECT * FROM api.background_tasks
       WHERE workspace_id = api.current_workspace_id() AND started_by_user_id = api.current_user_id()
         AND (state IN ('queued', 'running', 'stopping') OR created_at > now() - interval '2 days')
       ORDER BY created_at DESC LIMIT greatest(1, least(coalesce(p_limit, 20), 100))
    ) t
$function$;

--> statement-breakpoint

-- Starts a project export in the background. The worker builds the archive as
-- the caller (row security applies to every experiment it reads).
CREATE FUNCTION api.start_background_export(p_project_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_user text := api.current_user_id();
  v_project api.projects;
  v_count integer;
  v_task api.background_tasks;
BEGIN
  IF v_ws IS NULL OR v_user IS NULL OR NOT api.is_workspace_writer(v_ws) THEN
    RAISE EXCEPTION 'no active workspace membership' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_project FROM api.projects WHERE id = p_project_id AND workspace_id = v_ws;
  IF v_project.id IS NULL THEN
    RAISE EXCEPTION 'project not found' USING ERRCODE = 'SB036';
  END IF;
  SELECT count(*) INTO v_count FROM api.records
   WHERE project_id = p_project_id AND kind = 'experiment' AND archived_at IS NULL AND deleted_at IS NULL;
  IF v_count = 0 THEN
    RAISE EXCEPTION 'this project has no experiments to export' USING ERRCODE = '22023';
  END IF;

  INSERT INTO api.background_tasks (workspace_id, kind, params, subject, started_by_user_id, total)
  VALUES (v_ws, 'export_project', jsonb_build_object('project_id', p_project_id, 'name', v_project.key || ' ' || v_project.title),
          'experiment', v_user, v_count)
  RETURNING * INTO v_task;
  PERFORM internal.bg_task_event(v_task, 'started');

  RETURN json_build_object('id', v_task.id, 'total', v_task.total, 'state', v_task.state);
END $function$;
--> statement-breakpoint

-- The worker reports how many experiments it has read. The answer is the
-- task's state, so a stop shows up between experiments.
CREATE FUNCTION api.report_background_export(p_task_id uuid, p_done integer)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_task api.background_tasks := internal.bg_task_mine(p_task_id, true);
BEGIN
  IF v_task.kind <> 'export_project' THEN
    RAISE EXCEPTION 'not an export' USING ERRCODE = '22023';
  END IF;
  IF v_task.state IN ('queued', 'running') THEN
    UPDATE api.background_tasks
       SET state = 'running', started_at = coalesce(started_at, now()), touched_at = now(),
           done_count = greatest(done_count, least(coalesce(p_done, 0), total))
     WHERE id = v_task.id RETURNING * INTO v_task;
  END IF;
  RETURN json_build_object('state', v_task.state, 'done', v_task.done_count, 'total', v_task.total);
END $function$;
--> statement-breakpoint

-- Ends an export: with the stored file, with an error, or (stopped) with neither.
CREATE FUNCTION api.finish_background_export(
  p_task_id uuid, p_key text DEFAULT NULL, p_name text DEFAULT NULL, p_bytes bigint DEFAULT NULL, p_error text DEFAULT NULL)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_task api.background_tasks := internal.bg_task_mine(p_task_id, true);
BEGIN
  IF v_task.kind <> 'export_project' OR v_task.state NOT IN ('queued', 'running', 'stopping') THEN
    RAISE EXCEPTION 'this export has already ended' USING ERRCODE = 'SB004';
  END IF;
  IF v_task.state = 'stopping' OR (p_key IS NULL AND p_error IS NULL) THEN
    UPDATE api.background_tasks SET state = 'stopped', finished_at = now() WHERE id = v_task.id RETURNING * INTO v_task;
  ELSIF p_error IS NOT NULL THEN
    UPDATE api.background_tasks
       SET state = 'done', finished_at = now(), failed_count = total - done_count,
           result_error = left(p_error, 500)
     WHERE id = v_task.id RETURNING * INTO v_task;
  ELSE
    UPDATE api.background_tasks
       SET state = 'done', finished_at = now(), done_count = total,
           result_key = p_key, result_name = left(p_name, 200), result_bytes = p_bytes,
           result_expires_at = now() + interval '7 days'
     WHERE id = v_task.id RETURNING * INTO v_task;
  END IF;
  PERFORM internal.bg_task_event(v_task, 'finished');

  RETURN json_build_object('state', v_task.state);
END $function$;
--> statement-breakpoint

-- Where a finished export's file is kept, for its starter only.
CREATE FUNCTION api.background_export_file(p_task_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_task api.background_tasks := internal.bg_task_mine(p_task_id);
BEGIN
  IF v_task.result_key IS NULL OR v_task.result_expires_at <= now() THEN
    RAISE EXCEPTION 'there is no file for this task, or it has expired' USING ERRCODE = 'SB036';
  END IF;
  RETURN json_build_object('key', v_task.result_key, 'name', v_task.result_name, 'bytes', v_task.result_bytes,
                           'projectId', v_task.params->>'project_id');
END $function$;
--> statement-breakpoint

-- Exports kept for a week, then the file goes. The task and its record stay.
-- Only a task's own result key is ever listed, and never one that a stored
-- file also uses.
CREATE FUNCTION internal.expired_background_export_files(p_limit integer DEFAULT 50)
 RETURNS TABLE(task_id uuid, storage_key text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT t.id, t.result_key
    FROM api.background_tasks t
   WHERE t.kind = 'export_project' AND t.result_key IS NOT NULL AND t.result_expires_at <= now()
     AND NOT EXISTS (SELECT 1 FROM api.file_objects fo WHERE fo.storage_key = t.result_key)
   ORDER BY t.result_expires_at
   LIMIT greatest(1, least(coalesce(p_limit, 50), 500))
$function$;
--> statement-breakpoint

CREATE FUNCTION internal.mark_background_export_deleted(p_task_id uuid, p_key text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_task api.background_tasks;
BEGIN
  UPDATE api.background_tasks
     SET result_key = NULL, result_deleted_at = now()
   WHERE id = p_task_id AND kind = 'export_project' AND result_key = p_key
   RETURNING * INTO v_task;
  IF v_task.id IS NULL THEN
    RETURN false;
  END IF;
  PERFORM internal.bg_task_event(v_task, 'expired');
  RETURN true;
END $function$;
--> statement-breakpoint

DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'internal.expired_background_export_files(integer)',
    'internal.mark_background_export_deleted(uuid, text)'
  ] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO migrator', f);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
  END LOOP;
END $$;
--> statement-breakpoint

DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'internal.bg_task_result(api.background_tasks)',
    'api.start_background_export(uuid)', 'api.report_background_export(uuid, integer)',
    'api.finish_background_export(uuid, text, text, bigint, text)', 'api.background_export_file(uuid)'
  ] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO migrator', f);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, api_client', f);
  END LOOP;
END $$;
--> statement-breakpoint

INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('start_background_export', '{"operation":"start_background_export","rpc":"start_background_export","label":"Export a project in the background","description":"Queues an `.eln` archive of every live experiment in a project, however many, and returns `{ id, total, state }` at once. The background worker reads them one at a time as the person who asked (so only what they can see is exported) and keeps the file; `get_background_task` then reports `result.ready` and the file is downloaded from `GET /api/background-tasks/{id}/file`. The same project''s download route still refuses above 200 experiments. Acts as the person who started it, with their permissions, and only they can see it. A token acts as the person it belongs to. Sends `background_task.started`.","arguments":[{"name":"p_project_id","type":"uuid","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;

INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('report_background_export', '{"operation":"report_background_export","rpc":"report_background_export","label":"Report how far a background export is","description":"Used by the background worker while it builds an export: records how many experiments are read and returns `{ state, done, total }`, so a stop shows up between experiments. Acts as the person who started it, with their permissions, and only they can see it. A token acts as the person it belongs to.","arguments":[{"name":"p_task_id","type":"uuid","required":true,"nullable":false},{"name":"p_done","type":"integer","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;

INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('finish_background_export', '{"operation":"finish_background_export","rpc":"finish_background_export","label":"End a background export","description":"Used by the background worker to end an export with the stored file (`p_key`, `p_name`, `p_bytes`), with an error (`p_error`), or, after a stop, with neither. Sends `background_task.finished`. Acts as the person who started it, with their permissions, and only they can see it. A token acts as the person it belongs to.","arguments":[{"name":"p_task_id","type":"uuid","required":true,"nullable":false},{"name":"p_key","type":"text","required":false,"nullable":true},{"name":"p_name","type":"text","required":false,"nullable":true},{"name":"p_bytes","type":"integer","required":false,"nullable":true},{"name":"p_error","type":"text","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;

INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('background_export_file', '{"operation":"background_export_file","rpc":"background_export_file","label":"Find a finished export''s file","description":"Returns `{ key, name, bytes }` for a finished export. The download route uses it; people download from the bell. Acts as the person who started it, with their permissions, and only they can see it. A token acts as the person it belongs to.","arguments":[{"name":"p_task_id","type":"uuid","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
