-- A project can say what it is for. The description is plain text with light
-- Markdown, kept on the project itself and edited in place on its Overview.
--
-- 1. The column.
-- 2. `set_project_description`: change only the description, as the person who
--    may manage the project. It does not move `revision`, so saving a
--    description never makes a person's open Settings form stale.
-- 3. `project_list_summary` carries the description, which is the project
--    read for the API, MCP and the SDKs.
ALTER TABLE api.projects ADD COLUMN description text;
--> statement-breakpoint
ALTER TABLE api.projects ADD CONSTRAINT chk_projects_description
  CHECK (description IS NULL OR length(description) <= 20000);
--> statement-breakpoint
CREATE FUNCTION api.set_project_description(p_project_id uuid, p_description text)
 RETURNS api.projects
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
DECLARE
  v_row api.projects;
  v_text text := nullif(btrim(coalesce(p_description, '')), '');
BEGIN
  IF p_project_id IS NOT NULL THEN
    PERFORM internal.assert_object_access('project', p_project_id, 'manage');
  END IF;
  SELECT * INTO v_row FROM api.projects WHERE id = p_project_id FOR UPDATE;
  IF v_row.id IS NULL
     OR v_row.workspace_id IS DISTINCT FROM api.current_workspace_id()
     OR NOT api.is_workspace_writer(v_row.workspace_id) THEN
    RAISE EXCEPTION 'project not found in active workspace' USING ERRCODE = '42501';
  END IF;
  IF v_text IS NOT NULL AND length(v_text) > 20000 THEN
    RAISE EXCEPTION 'project description must be 20000 characters or fewer' USING ERRCODE = '22023';
  END IF;
  UPDATE api.projects
    SET description = v_text, updated_at = now()
    WHERE id = p_project_id
    RETURNING * INTO v_row;
  RETURN v_row;
END;
$$;
--> statement-breakpoint
ALTER FUNCTION api.set_project_description(uuid, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.set_project_description(uuid, text) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.set_project_description(uuid, text) TO authenticated;
--> statement-breakpoint
DROP FUNCTION api.project_list_summary();
--> statement-breakpoint
CREATE FUNCTION api.project_list_summary()
 RETURNS TABLE(id uuid, workspace_id uuid, key text, title text, status text, display_id text, client_id uuid, client_code text, client_name text, modality text, stage text, lead_user_id text, lead_name text, default_reviewer_user_id text, agreement_reference text, started_on date, revision bigint, created_at timestamp with time zone, updated_at timestamp with time zone, archived_at timestamp with time zone, record_count bigint, experiment_count bigint, last_activity_at timestamp with time zone, description text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'api'
AS $function$
  SELECT p.id, p.workspace_id, p.key, p.title, p.status,
    p.display_id, p.client_id, c.code, c.name,
    p.modality, p.stage, p.lead_user_id,
    api.workspace_member_label(p.lead_user_id),
    p.default_reviewer_user_id, p.agreement_reference, p.started_on, p.revision,
    p.created_at, p.updated_at, p.archived_at,
    coalesce(r.record_count, 0), coalesce(r.experiment_count, 0), a.last_activity_at,
    p.description
  FROM api.projects p
  LEFT JOIN api.clients c ON c.id = p.client_id
  LEFT JOIN (
    SELECT project_id, count(*) AS record_count,
      count(*) FILTER (WHERE kind = 'experiment') AS experiment_count
    FROM api.records WHERE archived_at IS NULL GROUP BY project_id
  ) r ON r.project_id = p.id
  LEFT JOIN LATERAL (
    SELECT e.created_at AS last_activity_at
    FROM api.change_events e
    WHERE e.project_id = p.id
    ORDER BY e.created_at DESC
    LIMIT 1
  ) a ON true
$function$;
--> statement-breakpoint
ALTER FUNCTION api.project_list_summary() OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.project_list_summary() FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.project_list_summary() TO authenticated;
--> statement-breakpoint
-- 4. Webhooks and live feed say the description in `project.created` and
--    `project.updated`, beside the name and status.
CREATE OR REPLACE FUNCTION internal.trg_change_event_projects() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_op text;
  v_payload jsonb;
BEGIN
  IF (TG_OP = 'INSERT') THEN
    v_op := 'create';
    v_payload := jsonb_build_object('key', NEW.key, 'title', NEW.title, 'status', NEW.status, 'archivedAt', NEW.archived_at, 'description', NEW.description);
  ELSIF (TG_OP = 'UPDATE') THEN
    v_op := 'update';
    v_payload := jsonb_build_object('key', NEW.key, 'title', NEW.title, 'status', NEW.status, 'archivedAt', NEW.archived_at, 'description', NEW.description);
  ELSIF (TG_OP = 'DELETE') THEN
    PERFORM internal.emit_change_event(
      OLD.workspace_id, 'project', OLD.id, 'delete', NULL, OLD.id,
      jsonb_build_object('key', OLD.key, 'title', OLD.title)
    );
    RETURN NULL;
  END IF;
  PERFORM internal.emit_change_event(
    NEW.workspace_id, 'project', NEW.id, v_op, NULL, NEW.id, v_payload
  );
  RETURN NULL;
END;
$$;
--> statement-breakpoint
-- 5. The pipeline step action, as src/features/projects/operations.ts declares it.
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('set_project_description', '{"operation":"set_project_description","rpc":"set_project_description","label":"Describe a project","description":"Plain text with light Markdown (headings, lists, bold, links). Send an empty `p_description` to clear it. Only the description changes, so it never clashes with an edit to the project’s other details. Needs to manage the project. Returns the project. Sends `project.updated`.","arguments":[{"name":"p_project_id","type":"uuid","required":true,"nullable":false},{"name":"p_description","type":"text","required":true,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
