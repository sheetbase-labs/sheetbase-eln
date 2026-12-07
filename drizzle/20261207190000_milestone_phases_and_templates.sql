-- Phases and milestone templates for project plans.
--
-- 1. Phases (the `study_workstreams` of a project) can be renamed, put in
--    order and deleted. Deleting one keeps its milestones; they lose the phase.
-- 2. Milestone templates: a saved plan (phases, milestones with their day
--    offsets, client visibility and conditions) kept in the workspace and
--    applied to any project from a start date. A template can be written by
--    hand or saved from a project's plan.
--
-- Every workspace member reads templates; anyone who can write in the
-- workspace may make, change or delete them. Applying one needs edit access
-- to the project.

-- Change events about templates.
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
  IF position('''milestone_template''' IN v_def) = 0 THEN
    v_def := replace(v_def, '::text]', '::text, ''milestone_template''::text]');
    EXECUTE 'ALTER TABLE api.change_events DROP CONSTRAINT chk_change_events_entity_type';
    EXECUTE 'ALTER TABLE api.change_events ADD CONSTRAINT chk_change_events_entity_type ' || v_def;
  END IF;
END $$;
--> statement-breakpoint

-- 1. Phases.
CREATE FUNCTION api.update_study_workstream(
    p_workstream_id uuid,
    p_name text DEFAULT NULL,
    p_color text DEFAULT NULL
) RETURNS api.study_workstreams
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_row api.study_workstreams;
BEGIN
  IF p_workstream_id IS NULL THEN
    RAISE EXCEPTION 'a phase is required' USING ERRCODE = '22023';
  END IF;
  PERFORM internal.assert_object_access('workstream', p_workstream_id, 'edit');
  IF NOT api.has_write_actor() THEN
    RAISE EXCEPTION 'phase change denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_row FROM api.study_workstreams
   WHERE id = p_workstream_id AND workspace_id = api.current_workspace_id()
   FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'phase not found in active workspace' USING ERRCODE = 'SB026';
  END IF;
  IF p_name IS NOT NULL AND (btrim(p_name) = '' OR length(btrim(p_name)) > 200) THEN
    RAISE EXCEPTION 'phase name must be 1–200 characters' USING ERRCODE = 'SB005';
  END IF;
  IF p_name IS NOT NULL AND v_row.project_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM api.study_workstreams w
        WHERE w.project_id = v_row.project_id AND w.id <> v_row.id
          AND lower(w.name) = lower(btrim(p_name))) THEN
    RAISE EXCEPTION 'this project already has a phase with that name' USING ERRCODE = '23505';
  END IF;
  IF p_color IS NOT NULL AND length(p_color) > 32 THEN
    RAISE EXCEPTION 'colour must be at most 32 characters' USING ERRCODE = '22023';
  END IF;

  UPDATE api.study_workstreams SET
    name = coalesce(btrim(p_name), name),
    color = CASE WHEN p_color IS NULL THEN color WHEN btrim(p_color) = '' THEN NULL ELSE btrim(p_color) END,
    updated_at = now(),
    updated_by_user_id = api.current_user_id()
  WHERE id = v_row.id
  RETURNING * INTO v_row;
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.update_study_workstream(uuid, text, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.update_study_workstream(uuid, text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.update_study_workstream(uuid, text, text) TO authenticated, api_client;
--> statement-breakpoint

CREATE FUNCTION api.reorder_study_workstreams(
    p_project_id uuid,
    p_workstream_ids uuid[]
) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_count integer;
BEGIN
  IF p_project_id IS NULL OR p_workstream_ids IS NULL OR cardinality(p_workstream_ids) = 0 THEN
    RAISE EXCEPTION 'a project and its phases in order are required' USING ERRCODE = '22023';
  END IF;
  PERFORM internal.assert_object_access('project', p_project_id, 'edit');
  IF NOT api.has_write_actor() THEN
    RAISE EXCEPTION 'phase change denied' USING ERRCODE = '42501';
  END IF;
  IF cardinality(p_workstream_ids) <> (SELECT count(DISTINCT x) FROM unnest(p_workstream_ids) x) THEN
    RAISE EXCEPTION 'a phase is listed twice' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
       SELECT 1 FROM unnest(p_workstream_ids) x
        WHERE NOT EXISTS (SELECT 1 FROM api.study_workstreams w
                           WHERE w.id = x AND w.project_id = p_project_id AND w.workspace_id = v_ws)) THEN
    RAISE EXCEPTION 'every phase must belong to the project' USING ERRCODE = '22023';
  END IF;

  -- The phases listed come first, in the order given; any left out keep their
  -- order after them.
  WITH wanted AS (
    SELECT x AS id, o::integer - 1 AS pos
      FROM unnest(p_workstream_ids) WITH ORDINALITY AS u(x, o)
  ), rest AS (
    SELECT w.id, cardinality(p_workstream_ids) + row_number() OVER (ORDER BY w.position, w.name, w.id) - 1 AS pos
      FROM api.study_workstreams w
     WHERE w.project_id = p_project_id AND w.workspace_id = v_ws
       AND w.id <> ALL (p_workstream_ids)
  ), target AS (
    SELECT id, pos FROM wanted UNION ALL SELECT id, pos FROM rest
  )
  UPDATE api.study_workstreams w SET
    position = target.pos,
    updated_at = now(),
    updated_by_user_id = api.current_user_id()
  FROM target
  WHERE w.id = target.id AND w.position IS DISTINCT FROM target.pos;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.reorder_study_workstreams(uuid, uuid[]) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.reorder_study_workstreams(uuid, uuid[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.reorder_study_workstreams(uuid, uuid[]) TO authenticated, api_client;
--> statement-breakpoint

CREATE FUNCTION api.delete_study_workstream(p_workstream_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_row api.study_workstreams;
  v_tasks integer;
BEGIN
  IF p_workstream_id IS NULL THEN
    RAISE EXCEPTION 'a phase is required' USING ERRCODE = '22023';
  END IF;
  PERFORM internal.assert_object_access('workstream', p_workstream_id, 'edit');
  IF NOT api.has_write_actor() THEN
    RAISE EXCEPTION 'phase change denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_row FROM api.study_workstreams
   WHERE id = p_workstream_id AND workspace_id = api.current_workspace_id()
   FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'phase not found in active workspace' USING ERRCODE = 'SB026';
  END IF;
  SELECT count(*) INTO v_tasks FROM api.study_tasks WHERE workstream_id = v_row.id;
  -- Its milestones and tasks stay; the foreign key clears their phase.
  DELETE FROM api.study_workstreams WHERE id = v_row.id;
  RETURN jsonb_build_object('id', v_row.id, 'name', v_row.name, 'projectId', v_row.project_id, 'tasksKept', v_tasks);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.delete_study_workstream(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.delete_study_workstream(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.delete_study_workstream(uuid) TO authenticated, api_client;
--> statement-breakpoint

-- 2. Milestone templates.
CREATE TABLE api.milestone_templates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    name text NOT NULL,
    description text,
    -- [{"name", "color"?}] in timeline order.
    phases jsonb DEFAULT '[]'::jsonb NOT NULL,
    -- [{"title", "phase" (a phase name or null), "offsetDays", "clientVisible",
    --   "description"?, "conditions": ["…"]}], offsets counted from the start date.
    milestones jsonb DEFAULT '[]'::jsonb NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_by_user_id text,
    updated_by_user_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT milestone_templates_pkey PRIMARY KEY (id),
    CONSTRAINT milestone_templates_workspace_fk FOREIGN KEY (workspace_id) REFERENCES api.workspaces(id) ON DELETE CASCADE,
    CONSTRAINT milestone_templates_created_by_fk FOREIGN KEY (created_by_user_id) REFERENCES internal."user"(id) ON DELETE SET NULL,
    CONSTRAINT milestone_templates_updated_by_fk FOREIGN KEY (updated_by_user_id) REFERENCES internal."user"(id) ON DELETE SET NULL,
    CONSTRAINT chk_milestone_templates_name CHECK (length(btrim(name)) BETWEEN 1 AND 120),
    CONSTRAINT chk_milestone_templates_description CHECK (description IS NULL OR length(description) <= 2000),
    CONSTRAINT chk_milestone_templates_phases CHECK (jsonb_typeof(phases) = 'array'),
    CONSTRAINT chk_milestone_templates_milestones CHECK (jsonb_typeof(milestones) = 'array'),
    CONSTRAINT chk_milestone_templates_version CHECK (version > 0)
);
--> statement-breakpoint
ALTER TABLE api.milestone_templates OWNER TO migrator;
--> statement-breakpoint
CREATE UNIQUE INDEX uq_milestone_templates_name ON api.milestone_templates (workspace_id, lower(btrim(name)));
--> statement-breakpoint
ALTER TABLE api.milestone_templates ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY milestone_templates_select ON api.milestone_templates FOR SELECT TO authenticated, api_client
    USING (workspace_id = api.current_workspace_id());
--> statement-breakpoint
-- Read only here. Changes go through the template RPCs.
GRANT SELECT ON TABLE api.milestone_templates TO authenticated, api_client;
--> statement-breakpoint
CREATE TRIGGER change_event_milestone_templates AFTER INSERT OR DELETE OR UPDATE ON api.milestone_templates
    FOR EACH ROW EXECUTE FUNCTION internal.trg_change_event_study('milestone_template');
--> statement-breakpoint

-- Checks a template's phases and milestones and returns them in the stored
-- shape. A phase may be given as its name alone; a condition as its name or
-- as {"name"}. A milestone's phase must be one of the phases (matched without
-- regard to case) or null.
CREATE FUNCTION internal.milestone_template_normalise(p_phases jsonb, p_milestones jsonb) RETURNS jsonb
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
DECLARE
  v_phases jsonb := '[]'::jsonb;
  v_milestones jsonb := '[]'::jsonb;
  v_names jsonb := '{}'::jsonb;
  v_item jsonb;
  v_name text;
  v_color text;
  v_title text;
  v_phase text;
  v_offset numeric;
  v_visible boolean;
  v_description text;
  v_conditions jsonb;
  v_condition jsonb;
  v_condition_name text;
BEGIN
  IF p_phases IS NULL OR p_phases = 'null'::jsonb THEN p_phases := '[]'::jsonb; END IF;
  IF jsonb_typeof(p_phases) <> 'array' THEN
    RAISE EXCEPTION 'phases must be a list' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_phases) > 50 THEN
    RAISE EXCEPTION 'a template has at most 50 phases' USING ERRCODE = '22023';
  END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_phases) LOOP
    IF jsonb_typeof(v_item) = 'string' THEN
      v_name := btrim(v_item #>> '{}');
      v_color := NULL;
    ELSIF jsonb_typeof(v_item) = 'object' THEN
      v_name := btrim(coalesce(v_item->>'name', ''));
      v_color := nullif(btrim(coalesce(v_item->>'color', '')), '');
    ELSE
      RAISE EXCEPTION 'each phase is a name or {"name", "color"}' USING ERRCODE = '22023';
    END IF;
    IF v_name = '' OR length(v_name) > 200 THEN
      RAISE EXCEPTION 'phase names must be 1–200 characters' USING ERRCODE = '22023';
    END IF;
    IF v_color IS NOT NULL AND length(v_color) > 32 THEN
      RAISE EXCEPTION 'a phase colour is at most 32 characters' USING ERRCODE = '22023';
    END IF;
    IF v_names ? lower(v_name) THEN
      RAISE EXCEPTION 'phase "%" is listed twice', v_name USING ERRCODE = '22023';
    END IF;
    v_names := v_names || jsonb_build_object(lower(v_name), v_name);
    v_phases := v_phases || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('name', v_name, 'color', v_color)));
  END LOOP;

  IF p_milestones IS NULL OR jsonb_typeof(p_milestones) <> 'array' THEN
    RAISE EXCEPTION 'milestones must be a list' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_milestones) = 0 THEN
    RAISE EXCEPTION 'a template needs at least one milestone' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_milestones) > 200 THEN
    RAISE EXCEPTION 'a template has at most 200 milestones' USING ERRCODE = '22023';
  END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_milestones) LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'each milestone is an object with a title and offsetDays' USING ERRCODE = '22023';
    END IF;
    v_title := btrim(coalesce(v_item->>'title', ''));
    IF v_title = '' OR length(v_title) > 200 THEN
      RAISE EXCEPTION 'milestone titles must be 1–200 characters' USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(v_item->'offsetDays') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'milestone "%" needs offsetDays, the days after the start', v_title USING ERRCODE = '22023';
    END IF;
    v_offset := (v_item->>'offsetDays')::numeric;
    IF v_offset <> trunc(v_offset) OR v_offset < 0 OR v_offset > 3650 THEN
      RAISE EXCEPTION 'offsetDays of "%" must be a whole number from 0 to 3650', v_title USING ERRCODE = '22023';
    END IF;
    v_phase := nullif(btrim(coalesce(v_item->>'phase', '')), '');
    IF v_phase IS NOT NULL THEN
      IF NOT v_names ? lower(v_phase) THEN
        RAISE EXCEPTION 'milestone "%" names phase "%", which the template does not have', v_title, v_phase USING ERRCODE = '22023';
      END IF;
      v_phase := v_names->>lower(v_phase);
    END IF;
    IF v_item ? 'clientVisible' AND jsonb_typeof(v_item->'clientVisible') NOT IN ('boolean', 'null') THEN
      RAISE EXCEPTION 'clientVisible must be true or false' USING ERRCODE = '22023';
    END IF;
    v_visible := coalesce((v_item->>'clientVisible')::boolean, false);
    v_description := nullif(btrim(coalesce(v_item->>'description', '')), '');
    IF v_description IS NOT NULL AND length(v_description) > 2000 THEN
      RAISE EXCEPTION 'a milestone description is at most 2000 characters' USING ERRCODE = '22023';
    END IF;
    v_conditions := '[]'::jsonb;
    IF v_item ? 'conditions' AND jsonb_typeof(v_item->'conditions') <> 'null' THEN
      IF jsonb_typeof(v_item->'conditions') <> 'array' THEN
        RAISE EXCEPTION 'conditions must be a list' USING ERRCODE = '22023';
      END IF;
      IF jsonb_array_length(v_item->'conditions') > 50 THEN
        RAISE EXCEPTION 'a milestone has at most 50 conditions' USING ERRCODE = '22023';
      END IF;
      FOR v_condition IN SELECT value FROM jsonb_array_elements(v_item->'conditions') LOOP
        v_condition_name := btrim(CASE jsonb_typeof(v_condition)
          WHEN 'string' THEN v_condition #>> '{}'
          WHEN 'object' THEN coalesce(v_condition->>'name', '')
          ELSE '' END);
        IF v_condition_name = '' OR length(v_condition_name) > 200 THEN
          RAISE EXCEPTION 'condition names must be 1–200 characters' USING ERRCODE = '22023';
        END IF;
        v_conditions := v_conditions || to_jsonb(v_condition_name);
      END LOOP;
    END IF;
    v_milestones := v_milestones || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'title', v_title,
      'phase', v_phase,
      'offsetDays', v_offset::integer,
      'clientVisible', v_visible,
      'description', v_description)) || jsonb_build_object('conditions', v_conditions, 'phase', v_phase));
  END LOOP;

  RETURN jsonb_build_object('phases', v_phases, 'milestones', v_milestones);
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.milestone_template_normalise(jsonb, jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.milestone_template_normalise(jsonb, jsonb) FROM PUBLIC;
--> statement-breakpoint

-- Who may write templates: anyone who can write in the workspace.
CREATE FUNCTION internal.assert_milestone_template_writer(p_workspace_id uuid) RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
  IF p_workspace_id IS NULL OR p_workspace_id IS DISTINCT FROM api.current_workspace_id()
     OR NOT api.is_workspace_writer(p_workspace_id) OR NOT api.has_write_actor() THEN
    RAISE EXCEPTION 'milestone template change denied' USING ERRCODE = '42501';
  END IF;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.assert_milestone_template_writer(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.assert_milestone_template_writer(uuid) FROM PUBLIC;
--> statement-breakpoint

CREATE FUNCTION internal.check_milestone_template_name(p_workspace_id uuid, p_name text, p_except uuid) RETURNS text
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_name text := btrim(coalesce(p_name, ''));
BEGIN
  IF v_name = '' OR length(v_name) > 120 THEN
    RAISE EXCEPTION 'template name must be 1–120 characters' USING ERRCODE = 'SB005';
  END IF;
  IF EXISTS (SELECT 1 FROM api.milestone_templates t
              WHERE t.workspace_id = p_workspace_id
                AND lower(btrim(t.name)) = lower(v_name)
                AND t.id IS DISTINCT FROM p_except) THEN
    RAISE EXCEPTION 'a milestone template called "%" already exists', v_name USING ERRCODE = '23505';
  END IF;
  RETURN v_name;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.check_milestone_template_name(uuid, text, uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.check_milestone_template_name(uuid, text, uuid) FROM PUBLIC;
--> statement-breakpoint

CREATE FUNCTION api.create_milestone_template(
    p_workspace_id uuid,
    p_name text,
    p_milestones jsonb,
    p_phases jsonb DEFAULT '[]'::jsonb,
    p_description text DEFAULT NULL
) RETURNS api.milestone_templates
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_name text;
  v_norm jsonb;
  v_row api.milestone_templates;
BEGIN
  PERFORM internal.assert_milestone_template_writer(p_workspace_id);
  v_name := internal.check_milestone_template_name(p_workspace_id, p_name, NULL);
  IF p_description IS NOT NULL AND length(p_description) > 2000 THEN
    RAISE EXCEPTION 'a description is at most 2000 characters' USING ERRCODE = '22023';
  END IF;
  v_norm := internal.milestone_template_normalise(p_phases, p_milestones);
  INSERT INTO api.milestone_templates
    (workspace_id, name, description, phases, milestones, created_by_user_id, updated_by_user_id)
  VALUES
    (p_workspace_id, v_name, nullif(btrim(coalesce(p_description, '')), ''),
     v_norm->'phases', v_norm->'milestones', api.current_user_id(), api.current_user_id())
  RETURNING * INTO v_row;
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.create_milestone_template(uuid, text, jsonb, jsonb, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.create_milestone_template(uuid, text, jsonb, jsonb, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.create_milestone_template(uuid, text, jsonb, jsonb, text) TO authenticated, api_client;
--> statement-breakpoint

CREATE FUNCTION api.update_milestone_template(
    p_template_id uuid,
    p_expected_version integer,
    p_name text DEFAULT NULL,
    p_description text DEFAULT NULL,
    p_phases jsonb DEFAULT NULL,
    p_milestones jsonb DEFAULT NULL
) RETURNS api.milestone_templates
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_row api.milestone_templates;
  v_name text;
  v_norm jsonb;
BEGIN
  SELECT * INTO v_row FROM api.milestone_templates
   WHERE id = p_template_id AND workspace_id = api.current_workspace_id()
   FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'milestone template not found in active workspace' USING ERRCODE = 'SB026';
  END IF;
  PERFORM internal.assert_milestone_template_writer(v_row.workspace_id);
  IF p_expected_version IS NULL OR p_expected_version <> v_row.version THEN
    RAISE EXCEPTION 'the template changed since it was read' USING ERRCODE = 'SB001';
  END IF;
  v_name := CASE WHEN p_name IS NULL THEN v_row.name
                 ELSE internal.check_milestone_template_name(v_row.workspace_id, p_name, v_row.id) END;
  IF p_description IS NOT NULL AND length(p_description) > 2000 THEN
    RAISE EXCEPTION 'a description is at most 2000 characters' USING ERRCODE = '22023';
  END IF;
  v_norm := internal.milestone_template_normalise(
    coalesce(p_phases, v_row.phases), coalesce(p_milestones, v_row.milestones));
  UPDATE api.milestone_templates SET
    name = v_name,
    description = CASE WHEN p_description IS NULL THEN description
                       ELSE nullif(btrim(p_description), '') END,
    phases = v_norm->'phases',
    milestones = v_norm->'milestones',
    version = version + 1,
    updated_by_user_id = api.current_user_id(),
    updated_at = now()
  WHERE id = v_row.id
  RETURNING * INTO v_row;
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.update_milestone_template(uuid, integer, text, text, jsonb, jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.update_milestone_template(uuid, integer, text, text, jsonb, jsonb) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.update_milestone_template(uuid, integer, text, text, jsonb, jsonb) TO authenticated, api_client;
--> statement-breakpoint

CREATE FUNCTION api.delete_milestone_template(p_template_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_row api.milestone_templates;
BEGIN
  SELECT * INTO v_row FROM api.milestone_templates
   WHERE id = p_template_id AND workspace_id = api.current_workspace_id()
   FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'milestone template not found in active workspace' USING ERRCODE = 'SB026';
  END IF;
  PERFORM internal.assert_milestone_template_writer(v_row.workspace_id);
  -- Plans already made from it stay as they are.
  DELETE FROM api.milestone_templates WHERE id = v_row.id;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.delete_milestone_template(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.delete_milestone_template(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.delete_milestone_template(uuid) TO authenticated, api_client;
--> statement-breakpoint

-- Saves a project's plan as a template: all its phases in order, and each
-- milestone with its days after the plan's first milestone, its client
-- visibility and its conditions.
CREATE FUNCTION api.save_project_plan_as_milestone_template(
    p_project_id uuid,
    p_name text,
    p_description text DEFAULT NULL
) RETURNS api.milestone_templates
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_first date;
  v_phases jsonb;
  v_milestones jsonb;
BEGIN
  IF p_project_id IS NULL THEN
    RAISE EXCEPTION 'a project is required' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM api.projects WHERE id = p_project_id AND workspace_id = v_ws)
     OR NOT internal.can_view_project(p_project_id) THEN
    RAISE EXCEPTION 'project not found in active workspace' USING ERRCODE = 'SB026';
  END IF;
  SELECT min(t.due_at::date) INTO v_first
    FROM api.study_tasks t
   WHERE t.project_id = p_project_id AND t.task_type = 'milestone';
  IF NOT EXISTS (SELECT 1 FROM api.study_tasks t
                  WHERE t.project_id = p_project_id AND t.task_type = 'milestone') THEN
    RAISE EXCEPTION 'the project has no milestones to save' USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name', w.name, 'color', w.color))
                            ORDER BY w.position, w.name, w.id), '[]'::jsonb)
    INTO v_phases
    FROM api.study_workstreams w
   WHERE w.project_id = p_project_id AND w.workspace_id = v_ws;

  SELECT jsonb_agg(jsonb_build_object(
           'title', t.title,
           'phase', w.name,
           'offsetDays', CASE WHEN t.due_at IS NULL OR v_first IS NULL THEN 0
                              ELSE t.due_at::date - v_first END,
           'clientVisible', t.client_visible,
           'description', t.description,
           'conditions', coalesce((
             SELECT jsonb_agg(d.name ORDER BY d.position NULLS LAST, d.created_at, d.id)
               FROM api.study_deliverables d WHERE d.task_id = t.id), '[]'::jsonb))
         ORDER BY t.due_at NULLS LAST, t.position, t.created_at, t.id)
    INTO v_milestones
    FROM api.study_tasks t
    LEFT JOIN api.study_workstreams w ON w.id = t.workstream_id AND w.project_id = p_project_id
   WHERE t.project_id = p_project_id AND t.task_type = 'milestone';

  RETURN api.create_milestone_template(v_ws, p_name, v_milestones, v_phases, p_description);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.save_project_plan_as_milestone_template(uuid, text, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.save_project_plan_as_milestone_template(uuid, text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.save_project_plan_as_milestone_template(uuid, text, text) TO authenticated, api_client;
--> statement-breakpoint

-- Adds a template's phases and milestones to a project. A phase the project
-- already has (same name, any case) is reused; the others are added after it.
-- Milestones are due the start date plus their offset, not started, with
-- their client visibility and their conditions as planned.
CREATE FUNCTION api.apply_milestone_template(
    p_project_id uuid,
    p_template_id uuid,
    p_start_date date
) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_template api.milestone_templates;
  v_phase jsonb;
  v_phase_map jsonb := '{}'::jsonb;
  v_phase_id uuid;
  v_next_position integer;
  v_item jsonb;
  v_condition jsonb;
  v_task uuid;
  v_position integer;
  v_phases_added integer := 0;
  v_phases_reused integer := 0;
  v_milestones integer := 0;
  v_conditions integer := 0;
BEGIN
  IF p_project_id IS NULL OR p_template_id IS NULL OR p_start_date IS NULL THEN
    RAISE EXCEPTION 'project, template and start date are required' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM api.projects WHERE id = p_project_id AND workspace_id = v_ws) THEN
    RAISE EXCEPTION 'project not found in active workspace' USING ERRCODE = 'SB026';
  END IF;
  PERFORM internal.assert_object_access('project', p_project_id, 'edit');
  IF NOT api.is_workspace_writer(v_ws) OR NOT api.has_write_actor() THEN
    RAISE EXCEPTION 'plan creation denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_template FROM api.milestone_templates
   WHERE id = p_template_id AND workspace_id = v_ws;
  IF v_template.id IS NULL THEN
    RAISE EXCEPTION 'milestone template not found in active workspace' USING ERRCODE = 'SB026';
  END IF;

  SELECT coalesce(max(w.position) + 1, 0) INTO v_next_position
    FROM api.study_workstreams w WHERE w.project_id = p_project_id;

  FOR v_phase IN SELECT value FROM jsonb_array_elements(v_template.phases) LOOP
    SELECT w.id INTO v_phase_id FROM api.study_workstreams w
     WHERE w.project_id = p_project_id AND lower(w.name) = lower(v_phase->>'name')
     ORDER BY w.position, w.id LIMIT 1;
    IF v_phase_id IS NULL THEN
      v_phase_id := (api.create_study_workstream(
        v_ws, v_phase->>'name', p_project_id, v_phase->>'color', v_next_position)).id;
      v_next_position := v_next_position + 1;
      v_phases_added := v_phases_added + 1;
    ELSE
      v_phases_reused := v_phases_reused + 1;
    END IF;
    v_phase_map := v_phase_map || jsonb_build_object(lower(v_phase->>'name'), v_phase_id);
  END LOOP;

  SELECT coalesce(max(t.position) + 1, 0) INTO v_position
    FROM api.study_tasks t WHERE t.project_id = p_project_id AND t.task_type = 'milestone';

  FOR v_item IN SELECT value FROM jsonb_array_elements(v_template.milestones) LOOP
    v_task := (api.create_study_task(
      p_workspace_id => v_ws,
      p_title => v_item->>'title',
      p_task_type => 'milestone',
      p_workstream_id => CASE WHEN v_item->>'phase' IS NULL THEN NULL
                              ELSE (v_phase_map ->> lower(v_item->>'phase'))::uuid END,
      p_project_id => p_project_id,
      p_description => v_item->>'description',
      p_status => 'not_started',
      p_due_at => (p_start_date + (v_item->>'offsetDays')::integer)::timestamptz,
      p_timezone => 'UTC',
      p_position => v_position)).id;
    v_position := v_position + 1;
    v_milestones := v_milestones + 1;

    IF coalesce((v_item->>'clientVisible')::boolean, false) THEN
      PERFORM api.set_study_task_client_visible(v_task, NULL, true, NULL);
    END IF;

    FOR v_condition IN SELECT value FROM jsonb_array_elements(coalesce(v_item->'conditions', '[]'::jsonb)) LOOP
      PERFORM api.create_study_deliverable(v_task, v_condition #>> '{}', NULL, 'planned', NULL);
      v_conditions := v_conditions + 1;
    END LOOP;
  END LOOP;

  PERFORM internal.emit_change_event(v_ws, 'milestone_template', v_template.id, 'link', NULL, p_project_id,
    jsonb_build_object(
      'name', v_template.name,
      'projectId', p_project_id,
      'startDate', p_start_date,
      'phasesAdded', v_phases_added,
      'phasesReused', v_phases_reused,
      'milestones', v_milestones,
      'conditions', v_conditions));

  RETURN jsonb_build_object(
    'templateId', v_template.id,
    'projectId', p_project_id,
    'startDate', p_start_date,
    'phases', v_phases_added,
    'phasesReused', v_phases_reused,
    'milestones', v_milestones,
    'conditions', v_conditions);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.apply_milestone_template(uuid, uuid, date) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.apply_milestone_template(uuid, uuid, date) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.apply_milestone_template(uuid, uuid, date) TO authenticated, api_client;
--> statement-breakpoint

-- Steward SQL view.
SELECT internal.register_reporting_view(
  'milestone_templates', 'milestone_templates', 'Milestone templates',
  'Saved project plans: phases and milestones with their days after the start, applied to projects from a start date.',
  'milestone_templates',
  ARRAY['id', 'name', 'description', 'phases', 'milestones', 'version', 'created_by_user_id', 'updated_by_user_id', 'created_at', 'updated_at']);
--> statement-breakpoint

-- Webhooks and pipeline starts.
INSERT INTO internal.webhook_event_names (name) VALUES
  ('milestone_template.created'), ('milestone_template.updated'),
  ('milestone_template.deleted'), ('milestone_template.applied')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO internal.pipeline_trigger_events (name) VALUES
  ('milestone_template.created'), ('milestone_template.updated'),
  ('milestone_template.deleted'), ('milestone_template.applied'),
  ('study.workstream.created'), ('study.workstream.updated'), ('study.workstream.deleted')
ON CONFLICT DO NOTHING;
--> statement-breakpoint

-- A phase made without a position goes after the project's other phases.
CREATE OR REPLACE FUNCTION api.create_study_workstream(p_workspace_id uuid, p_name text, p_project_id uuid DEFAULT NULL::uuid, p_color text DEFAULT NULL::text, p_position integer DEFAULT NULL::integer) RETURNS api.study_workstreams
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_row "api"."study_workstreams";
  v_ws_id uuid;
  v_position integer := p_position;
BEGIN
 IF p_project_id IS NOT NULL THEN PERFORM internal.assert_object_access('project',p_project_id,'edit'); END IF;
  v_ws_id := "api"."current_workspace_id"();
  IF v_ws_id IS NULL OR v_ws_id <> p_workspace_id THEN
    RAISE EXCEPTION 'not a member of the target workspace' USING ERRCODE = '42501';
  END IF;
  IF btrim(p_name) = '' OR length(p_name) > 200 THEN
    RAISE EXCEPTION 'workstream name must be 1–200 characters' USING ERRCODE = 'SB005';
  END IF;
  IF v_position IS NULL THEN
    SELECT coalesce(max(w.position) + 1, 0) INTO v_position
      FROM "api"."study_workstreams" w
     WHERE w.workspace_id = v_ws_id
       AND w.project_id IS NOT DISTINCT FROM p_project_id;
  END IF;
  INSERT INTO "api"."study_workstreams"
    (workspace_id, project_id, name, color, position, created_by_user_id, updated_by_user_id)
  VALUES
    (v_ws_id, p_project_id, btrim(p_name), p_color, v_position,
     "api"."current_user_id"(), "api"."current_user_id"())
  RETURNING * INTO v_row;
  RETURN v_row;
END;
$$;
--> statement-breakpoint

-- Pipeline actions for the new operations (must match PIPELINE_ACTIONS).
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('update_study_workstream', '{"operation":"update_study_workstream","rpc":"update_study_workstream","label":"Rename or recolour a phase","description":"Changes a phase of a project plan (a `study_workstreams` row, also a lane of the study planner): its name, unique within the project, or its colour (an empty colour clears it). Leave a field out to keep it. Needs to edit the project. Returns the phase. Sends `study.workstream.updated`.","arguments":[{"name":"p_workstream_id","type":"uuid","required":true,"nullable":false},{"name":"p_name","type":"text","required":false,"nullable":true},{"name":"p_color","type":"text","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('reorder_study_workstreams', '{"operation":"reorder_study_workstreams","rpc":"reorder_study_workstreams","label":"Put a project’s phases in order","description":"Sets the order of a project’s phases on its timeline. The phases listed come first, in the order given; any left out keep their order after them. Every phase listed must belong to the project. Needs to edit the project. Returns how many phases moved. Sends `study.workstream.updated` for each.","arguments":[{"name":"p_project_id","type":"uuid","required":true,"nullable":false},{"name":"p_workstream_ids","type":"uuid[]","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('delete_study_workstream', '{"operation":"delete_study_workstream","rpc":"delete_study_workstream","label":"Delete a phase","description":"Deletes a phase of a project plan. Its milestones and tasks stay, without a phase. Needs to edit the project. Returns the phase’s id, name, project and `tasksKept`. Sends `study.workstream.deleted`.","arguments":[{"name":"p_workstream_id","type":"uuid","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('create_milestone_template', '{"operation":"create_milestone_template","rpc":"create_milestone_template","label":"Make a milestone template","description":"Saves a plan the workspace can start projects from: phases, and milestones due a number of days after a start date, each with its client visibility and conditions. Names are unique in the workspace. Anyone who can write in the workspace may do it. A token acts as the person it belongs to. Returns the template. Sends `milestone_template.created`.","arguments":[{"name":"p_workspace_id","type":"uuid","required":true,"nullable":false,"server":"workspace"},{"name":"p_name","type":"text","required":true,"nullable":false},{"name":"p_milestones","type":"jsonb","required":true,"nullable":false},{"name":"p_phases","type":"jsonb","required":false,"nullable":false},{"name":"p_description","type":"text","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('update_milestone_template', '{"operation":"update_milestone_template","rpc":"update_milestone_template","label":"Change a milestone template","description":"Changes a template’s name, description, phases or milestones. Leave a field out to keep it; an empty description clears it. Phases and milestones are replaced whole, and every milestone’s phase must still be one of the phases. Plans already made from it do not change. Anyone who can write in the workspace may do it. A token acts as the person it belongs to. Returns the template. Sends `milestone_template.updated`.","arguments":[{"name":"p_template_id","type":"uuid","required":true,"nullable":false},{"name":"p_expected_version","type":"integer","required":true,"nullable":false},{"name":"p_name","type":"text","required":false,"nullable":true},{"name":"p_description","type":"text","required":false,"nullable":true},{"name":"p_phases","type":"jsonb","required":false,"nullable":true},{"name":"p_milestones","type":"jsonb","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('delete_milestone_template', '{"operation":"delete_milestone_template","rpc":"delete_milestone_template","label":"Delete a milestone template","description":"Deletes a template. Plans already made from it stay as they are. Anyone who can write in the workspace may do it. A token acts as the person it belongs to. Sends `milestone_template.deleted`.","arguments":[{"name":"p_template_id","type":"uuid","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('save_project_plan_as_milestone_template', '{"operation":"save_project_plan_as_milestone_template","rpc":"save_project_plan_as_milestone_template","label":"Save a project’s plan as a template","description":"Makes a template from a project’s plan: all its phases in order, and each milestone with the days after the plan’s first milestone, its client visibility and its conditions. Dates, completion, records and evidence are not kept. Needs to see the project. Anyone who can write in the workspace may do it. A token acts as the person it belongs to. Returns the template. Sends `milestone_template.created`.","arguments":[{"name":"p_project_id","type":"uuid","required":true,"nullable":false},{"name":"p_name","type":"text","required":true,"nullable":false},{"name":"p_description","type":"text","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('apply_milestone_template', '{"operation":"apply_milestone_template","rpc":"apply_milestone_template","label":"Start a project plan from a template","description":"Adds a template’s phases and milestones to a project. A phase the project already has (same name) is reused; the others are added after its phases. Each milestone is due the start date plus its `offsetDays`, not started, shared with the client when the template says so, with its conditions planned. Milestones already in the project stay. Needs to edit the project. Returns the counts of what was added (`phases`, `phasesReused`, `milestones`, `conditions`). Sends `milestone_template.applied`, and `study.task.created` for each milestone.","arguments":[{"name":"p_project_id","type":"uuid","required":true,"nullable":false},{"name":"p_template_id","type":"uuid","required":true,"nullable":false},{"name":"p_start_date","type":"date","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint

-- Deletes an agent may propose (confirm card first).
INSERT INTO internal.agent_allowed_deletes (action_key) VALUES ('delete_study_workstream'), ('delete_milestone_template')
  ON CONFLICT DO NOTHING;
--> statement-breakpoint

-- Moving a milestone to another phase passed the phase id as text to the
-- access check, which takes a uuid, so it always failed.
CREATE OR REPLACE FUNCTION api.edit_study_task(p_task_id uuid, p_title text DEFAULT NULL::text, p_description text DEFAULT NULL::text, p_task_type text DEFAULT NULL::text, p_status text DEFAULT NULL::text, p_priority text DEFAULT NULL::text, p_starts_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_ends_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_due_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_timezone text DEFAULT NULL::text, p_workstream_id text DEFAULT NULL::text, p_project_id uuid DEFAULT NULL::uuid, p_position integer DEFAULT NULL::integer, p_color text DEFAULT NULL::text, p_progress_percent integer DEFAULT NULL::integer, p_linked_experiment_record_id uuid DEFAULT NULL::uuid, p_linked_protocol_record_id uuid DEFAULT NULL::uuid, p_approval_required boolean DEFAULT NULL::boolean, p_approval_status text DEFAULT NULL::text, p_tags text[] DEFAULT NULL::text[], p_expected_metadata_version integer DEFAULT NULL::integer)
 RETURNS api.study_tasks
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_ws_id uuid;
  v_row "api"."study_tasks";
  v_new_start timestamp with time zone;
  v_new_end timestamp with time zone;
  v_exp_rec "api"."records";
  v_proto_rec "api"."records";
BEGIN
 IF p_task_id IS NOT NULL THEN PERFORM internal.assert_object_access('task',p_task_id,'edit'); END IF;
 IF p_workstream_id IS NOT NULL AND p_workstream_id <> '__clear__' THEN PERFORM internal.assert_object_access('workstream',p_workstream_id::uuid,'edit'); END IF;
 IF p_project_id IS NOT NULL THEN PERFORM internal.assert_object_access('project',p_project_id,'edit'); END IF;
 IF p_linked_experiment_record_id IS NOT NULL THEN PERFORM internal.assert_object_access('record',p_linked_experiment_record_id,'view'); END IF;
 IF p_linked_protocol_record_id IS NOT NULL THEN PERFORM internal.assert_object_access('record',p_linked_protocol_record_id,'view'); END IF;
  v_ws_id := "api"."current_workspace_id"();
  SELECT * INTO v_row FROM "api"."study_tasks"
    WHERE id = p_task_id AND workspace_id = v_ws_id FOR UPDATE;
  IF v_row IS NULL THEN
    RAISE EXCEPTION 'task not found in active workspace' USING ERRCODE = 'SB026';
  END IF;
  IF p_expected_metadata_version IS NOT NULL
     AND v_row.metadata_version <> p_expected_metadata_version THEN
    RAISE EXCEPTION 'metadata version mismatch: expected %, got %',
      p_expected_metadata_version, v_row.metadata_version USING ERRCODE = 'SB001';
  END IF;
  IF p_status IS NOT NULL AND p_status NOT IN ('not_started','in_progress','review','completed','blocked','cancelled') THEN
    RAISE EXCEPTION 'invalid status: %', p_status USING ERRCODE = 'SB005';
  END IF;
  IF p_priority IS NOT NULL AND p_priority NOT IN ('low','medium','high','critical') THEN
    RAISE EXCEPTION 'invalid priority: %', p_priority USING ERRCODE = 'SB005';
  END IF;

  v_new_start := COALESCE(p_starts_at, v_row.starts_at);
  v_new_end := COALESCE(p_ends_at, v_row.ends_at);
  IF v_new_start IS NOT NULL AND v_new_end IS NOT NULL AND v_new_end <= v_new_start THEN
    RAISE EXCEPTION 'ends_at must be after starts_at' USING ERRCODE = 'SB032';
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

  UPDATE "api"."study_tasks"
    SET title = COALESCE(btrim(p_title), title),
        description = COALESCE(p_description, description),
        task_type = COALESCE(p_task_type, task_type),
        status = COALESCE(p_status, status),
        priority = COALESCE(p_priority, priority),
        starts_at = v_new_start,
        ends_at = v_new_end,
        due_at = COALESCE(p_due_at, due_at),
        timezone = COALESCE(p_timezone, timezone),
        workstream_id = CASE
          WHEN p_workstream_id = '__clear__' THEN NULL
          WHEN p_workstream_id IS NOT NULL THEN p_workstream_id::uuid
          ELSE workstream_id END,
        project_id = COALESCE(p_project_id, project_id),
        position = COALESCE(p_position, position),
        color = COALESCE(p_color, color),
        progress_percent = CASE
          WHEN p_progress_percent IS NOT NULL THEN LEAST(GREATEST(p_progress_percent, 0), 100)
          ELSE progress_percent END,
        linked_experiment_record_id = COALESCE(p_linked_experiment_record_id, linked_experiment_record_id),
        linked_experiment_identifier = CASE
          WHEN p_linked_experiment_record_id IS NOT NULL THEN v_exp_rec.identifier
          ELSE linked_experiment_identifier END,
        linked_experiment_title = CASE
          WHEN p_linked_experiment_record_id IS NOT NULL THEN v_exp_rec.title
          ELSE linked_experiment_title END,
        linked_protocol_record_id = COALESCE(p_linked_protocol_record_id, linked_protocol_record_id),
        linked_protocol_identifier = CASE
          WHEN p_linked_protocol_record_id IS NOT NULL THEN v_proto_rec.identifier
          ELSE linked_protocol_identifier END,
        approval_required = COALESCE(p_approval_required, approval_required),
        approval_status = COALESCE(p_approval_status, approval_status),
        tags = COALESCE(p_tags, tags),
        metadata_version = metadata_version + 1,
        updated_by_user_id = "api"."current_user_id"(),
        updated_at = now()
    WHERE id = p_task_id
    RETURNING * INTO v_row;

  RETURN v_row;
END;
$function$;
--> statement-breakpoint
